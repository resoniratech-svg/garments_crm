import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { DEFAULT_LEAD_SOURCES, LeadStatus } from '@/types/erp';
import { CUSTOMER_EMAIL_REGEX, mergeUniqueOptions } from '@/utils/customer';
import {
  extractLeadMobileTenDigits,
  formatLeadMobileNumber,
  generateLeadCode,
  resolveLeadAssignee,
} from '@/utils/leads';
import { getTodayIsoDate } from '@/utils/date';

const LEAD_STATUSES: LeadStatus[] = ['New', 'Interested', 'Qualified', 'Lost'];

export const CreateEditLeadScreen: React.FC<{ leadId?: string }> = ({ leadId }) => {
  const router = useRouter();
  const { user, tenant, accent, can, scopeOf, directReportIds } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const leads = useCrmStore((s) => s.leads);
  const upsertLead = useCrmStore((s) => s.upsertLead);

  const existing = leadId ? leads.find((l) => l.id === leadId) : undefined;
  const isEdit = Boolean(existing);

  const availableSources = mergeUniqueOptions(
    DEFAULT_LEAD_SOURCES,
    leads.map((l) => l.leadSource)
  );
  const initialSourceIsStandard =
    !existing?.leadSource ||
    availableSources.some(
      (s) => s.toLowerCase() === existing.leadSource.trim().toLowerCase()
    );

  const [leadName, setLeadName] = useState(existing?.leadName ?? '');
  const [companyName, setCompanyName] = useState(existing?.companyName ?? '');
  const [mobileNumber, setMobileNumber] = useState(() =>
    extractLeadMobileTenDigits(existing?.mobileNumber)
  );
  const [email, setEmail] = useState(existing?.email ?? '');
  const [leadSource, setLeadSource] = useState<string>(
    existing?.leadSource
      ? initialSourceIsStandard
        ? existing.leadSource.trim()
        : 'Custom'
      : DEFAULT_LEAD_SOURCES[0]
  );
  const [customLeadSource, setCustomLeadSource] = useState(
    existing?.leadSource && !initialSourceIsStandard ? existing.leadSource.trim() : ''
  );
  const [status, setStatus] = useState<LeadStatus>(existing?.status ?? 'New');
  const [lostReason, setLostReason] = useState(existing?.lostReason ?? '');
  const [assigneeId, setAssigneeId] = useState(existing?.assignedEmployeeId ?? user?.id ?? '');
  const [branchId, setBranchId] = useState(existing?.branchId ?? user?.branchId ?? tenant?.branches?.[0]?.id ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!existing) return;
    setLeadName(existing.leadName);
    setCompanyName(existing.companyName ?? '');
    setMobileNumber(extractLeadMobileTenDigits(existing.mobileNumber));
    setEmail(existing.email ?? '');
    const matchedStd = availableSources.some(
      (s) => s.toLowerCase() === existing.leadSource.trim().toLowerCase()
    );
    setLeadSource(matchedStd ? existing.leadSource.trim() : 'Custom');
    setCustomLeadSource(matchedStd ? '' : existing.leadSource.trim());
    setStatus(existing.status);
    setLostReason(existing.lostReason ?? '');
    setAssigneeId(existing.assignedEmployeeId);
    setBranchId(existing.branchId);
    setNotes(existing.notes);
  }, [existing?.id]);

  if (!leadId && !can('leads', 'create')) {
    return <AccessDeniedScreen moduleName="Create Lead" />;
  }
  if (leadId && !can('leads', 'edit')) {
    return <AccessDeniedScreen moduleName="Edit Lead" />;
  }
  if (leadId && existing && !isRecordInScope(existing, user, scopeOf('leads'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Edit Lead" />;
  }

  const leadScope = scopeOf('leads');
  const canAssign = leadScope === 'direct_reports' || leadScope === 'company';
  const assignableEmployees = employees.filter((e) => {
    if (e.status !== 'active') return false;
    if (tenant?.id && e.tenantId && e.tenantId !== tenant.id) return false;
    if (leadScope === 'company') return true;
    return e.reportingManagerId === user?.id || e.id === user?.id;
  });

  const handleSave = () => {
    if (!leadName.trim() || !mobileNumber.trim()) {
      setError('Lead Name and Mobile Number are required.');
      return;
    }
    const cleanPhone = mobileNumber.replace(/\D/g, '');
    const formattedMobile = formatLeadMobileNumber(cleanPhone);
    if (!formattedMobile) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !CUSTOMER_EMAIL_REGEX.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    const dup = leads.find(
      (l) =>
        l.id !== existing?.id &&
        l.mobileNumber.replace(/\D/g, '').endsWith(cleanPhone)
    );
    if (dup) {
      setError(`Duplicate lead found: ${dup.leadName} (${dup.code}).`);
      return;
    }
    if (status === 'Lost' && existing?.status !== 'Converted' && !lostReason.trim()) {
      setError('Please enter a Lost Reason when marking a lead as Lost.');
      return;
    }
    const finalLeadSource =
      leadSource === 'Custom' ? customLeadSource.trim() : leadSource.trim();
    if (!finalLeadSource) {
      setError('Please specify a Lead Source.');
      return;
    }
    const resolvedAssignee = resolveLeadAssignee({
      canAssign,
      selectedAssigneeId: assigneeId,
      assignableEmployees,
      existing,
      user,
      tenantEmployees: employees,
      tenantId: tenant?.id,
    });
    if (!resolvedAssignee) {
      setError('Unable to determine an authorized assigned employee.');
      return;
    }
    const record = {
      id: existing?.id ?? `ld-${Date.now()}`,
      code: existing?.code ?? generateLeadCode(tenant?.code ?? user?.tenantId, leads),
      leadName: leadName.trim(),
      companyName: companyName.trim() || undefined,
      mobileNumber: formattedMobile,
      email: cleanEmail || undefined,
      leadSource: finalLeadSource,
      assignedEmployeeId: resolvedAssignee.id,
      assignedEmployeeName: resolvedAssignee.name,
      branchId,
      status: existing?.status === 'Converted' ? 'Converted' : status,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? getTodayIsoDate(),
      convertedCustomerId: existing?.convertedCustomerId,
      convertedAt: existing?.convertedAt,
      lostReason: status === 'Lost' ? lostReason.trim() : existing?.lostReason,
    };
    upsertLead(record, !isEdit);
    addToast({
      title: isEdit ? 'Lead updated' : 'Lead created',
      description: record.leadName,
      tone: 'success',
    });
    router.back();
  };

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    },
    []
  );
  const scrollToEndOnFocus = () => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isEdit ? `Edit ${existing?.code}` : 'Create Lead'}
        subtitle={isEdit ? 'Update prospect details & pipeline status' : 'Add a prospective garments buyer'}
        showBack
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Card style={{ gap: 14 }}>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Input label="Contact Person Name *" value={leadName} onChangeText={setLeadName} placeholder="e.g. Rajesh Verma" />
            <Input label="Shop / Company Name" value={companyName} onChangeText={setCompanyName} placeholder="e.g. Heritage Apparel" />
            <View>
              <Text style={styles.label}>Mobile Number *</Text>
              <View style={styles.phoneInputWrap}>
                <View style={styles.phonePrefixBox}>
                  <Text style={styles.phonePrefixText}>+91</Text>
                </View>
                <TextInput
                  value={mobileNumber}
                  onChangeText={(val) => {
                    const digits = val.replace(/\D/g, '').slice(0, 10);
                    setMobileNumber(digits);
                    if (error) setError('');
                  }}
                  placeholder="9845000000"
                  placeholderTextColor={COLORS.textPlaceholder}
                  keyboardType="number-pad"
                  maxLength={10}
                  style={styles.phoneInput}
                  accessibilityLabel="Mobile number (10 digits)"
                />
              </View>
            </View>
            <Input label="Email" value={email} onChangeText={setEmail} placeholder="buyer@store.in" autoCapitalize="none" keyboardType="email-address" />

            <View>
              <Text style={styles.label}>Lead Source</Text>
              <View style={styles.chips}>
                {[...availableSources, 'Custom'].map((src) => {
                  const active = leadSource === src;
                  return (
                    <Pressable
                      key={src}
                      onPress={() => setLeadSource(src)}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{src}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {leadSource === 'Custom' ? (
                <Input
                  label="Custom Lead Source *"
                  value={customLeadSource}
                  onChangeText={setCustomLeadSource}
                  placeholder="e.g. Trade Expo 2026"
                  containerStyle={{ marginTop: 10 }}
                />
              ) : null}
            </View>

            {existing?.status !== 'Converted' ? (
              <View>
                <Text style={styles.label}>Pipeline Status</Text>
                <View style={styles.chips}>
                  {LEAD_STATUSES.map((st) => {
                    const active = status === st;
                    return (
                      <Pressable
                        key={st}
                        onPress={() => setStatus(st)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{st}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {status === 'Lost' ? (
                  <Input
                    label="Lost Reason *"
                    value={lostReason}
                    onChangeText={setLostReason}
                    placeholder="e.g. Price mismatch, competitor chosen..."
                    multiline
                    containerStyle={{ marginTop: 10 }}
                  />
                ) : null}
              </View>
            ) : null}

            {canAssign ? (
              <View>
                <Text style={styles.label}>Assign Sales Executive</Text>
                <View style={styles.chips}>
                  {assignableEmployees.map((emp) => {
                    const active = assigneeId === emp.id;
                    return (
                      <Pressable
                        key={emp.id}
                        onPress={() => setAssigneeId(emp.id)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{emp.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              <Input
                label="Assigned Employee"
                value={
                  resolveLeadAssignee({
                    canAssign: false,
                    assignableEmployees,
                    existing,
                    user,
                    tenantEmployees: employees,
                    tenantId: tenant?.id,
                  })?.name ?? ''
                }
                editable={false}
                placeholder="Not assigned"
                containerStyle={styles.readOnlyField}
                accessibilityLabel="Assigned Employee (read-only)"
              />
            )}

            {(tenant?.branches.length ?? 0) > 1 ? (
              <View>
                <Text style={styles.label}>Branch</Text>
                <View style={styles.chips}>
                  {(tenant?.branches ?? []).map((b) => {
                    const active = branchId === b.id;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setBranchId(b.id)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{b.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <Input
              label="Notes / Product Interest"
              value={notes}
              onChangeText={setNotes}
              onFocus={scrollToEndOnFocus}
              placeholder="e.g. Interested in shirts & denim..."
              multiline
            />

            <Button
              label={isEdit ? 'Save Changes' : 'Save Lead'}
              size="lg"
              fullWidth
              accentColor={accent}
              onPress={handleSave}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, paddingBottom: 40 },
  error: {
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 10,
    borderRadius: RADIUS.md,
    fontSize: FONT_SIZE.xs,
  },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  readOnlyField: { opacity: 0.8 },
  phoneInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  phonePrefixBox: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: COLORS.surfaceSubtle,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  phonePrefixText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: FONT_SIZE.sm,
    color: COLORS.textPrimary,
  },
});
