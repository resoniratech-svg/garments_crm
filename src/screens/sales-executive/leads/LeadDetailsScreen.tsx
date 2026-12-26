import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, ArrowRight, CheckCircle2, Edit3, Mail, Phone, PhoneCall, UserCheck } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { CrmActivityRecord, DEFAULT_CUSTOMER_CATEGORIES, LeadStatus } from '@/types/erp';
import { mergeUniqueOptions } from '@/utils/customer';
import { getTodayIsoDate } from '@/utils/date';
import {
  canConvertLeadStatus,
  formatDialablePhone,
  hasDuplicateOpenFollowUp,
  isValidFollowUpTime,
  resolveLeadBranchName,
  validateLostReason,
} from '@/utils/leads';

const NEXT_STATUSES: LeadStatus[] = ['New', 'Interested', 'Qualified', 'Lost'];

export const LeadDetailsScreen: React.FC<{ leadId: string }> = ({ leadId }) => {
  const router = useRouter();
  const { user, tenant, accent, scopeOf, directReportIds, can } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const activeEmployeeIds = useMemo(
    () => employees.filter((e) => e.status === 'active').map((e) => e.id),
    [employees]
  );
  const taskActor: TaskActionActor = useMemo(
    () => ({
      user,
      directReportIds,
      tenant,
      activeEmployeeIds,
    }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );
  const lead = useCrmStore((s) => s.leads.find((l) => l.id === leadId));
  const allCustomers = useCrmStore((s) => s.customers);
  const allCalls = useCrmStore((s) => s.calls);
  const allActivities = useCrmStore((s) => s.activities);
  const allVisits = useCrmStore((s) => s.visits);
  const updateLeadStatus = useCrmStore((s) => s.updateLeadStatus);
  const convertLead = useCrmStore((s) => s.convertLeadToCustomer);
  const addActivity = useCrmStore((s) => s.addActivity);
  const updateActivityStatus = useCrmStore((s) => s.updateActivityStatus);

  const calls = useMemo(
    () =>
      filterByDataScope(allCalls, user, scopeOf('calls'), directReportIds).filter(
        (c) => c.leadId === leadId
      ),
    [allCalls, user, scopeOf, directReportIds, leadId]
  );
  const followUps = useMemo(
    () =>
      filterByDataScope(allActivities, user, scopeOf('calendar'), directReportIds).filter(
        (a) => a.leadId === leadId
      ),
    [allActivities, user, scopeOf, directReportIds, leadId]
  );
  const visits = useMemo(
    () =>
      filterByDataScope(allVisits, user, scopeOf('visits'), directReportIds).filter(
        (v) => v.leadId === leadId
      ),
    [allVisits, user, scopeOf, directReportIds, leadId]
  );

  const existingCustomerMatch = useMemo(() => {
    if (!lead) return null;
    const digits = lead.mobileNumber.replace(/\D/g, '');
    const emailLower = (lead.email ?? '').trim().toLowerCase();
    return (
      allCustomers.find((c) => {
        const cDigits = c.phone.replace(/\D/g, '');
        const phoneHit = digits.length >= 7 && cDigits.endsWith(digits.slice(-10));
        const emailHit = emailLower.length > 4 && c.email.trim().toLowerCase() === emailLower;
        return phoneHit || emailHit;
      }) ?? null
    );
  }, [lead, allCustomers]);

  const [convertOpen, setConvertOpen] = useState(false);
  const [bizName, setBizName] = useState('');
  const [category, setCategory] = useState<string>(DEFAULT_CUSTOMER_CATEGORIES[2]);
  const [customCategory, setCustomCategory] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [address, setAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [convNotes, setConvNotes] = useState('');

  const availableCategories = useMemo(
    () =>
      mergeUniqueOptions(
        DEFAULT_CUSTOMER_CATEGORIES,
        allCustomers.map((c) => c.category)
      ),
    [allCustomers]
  );

  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');

  const [fuOpen, setFuOpen] = useState(false);
  const [fuTitle, setFuTitle] = useState('');
  const [fuDate, setFuDate] = useState(getTodayIsoDate());
  const [fuTime, setFuTime] = useState('10:00');
  const [fuDesc, setFuDesc] = useState('');
  const [completeFuTarget, setCompleteFuTarget] = useState<CrmActivityRecord | null>(null);
  const [completeFuNote, setCompleteFuNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  if (!lead) {
    return (
      <View style={styles.root}>
        <AppHeader title="Lead Details" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState
              title="Lead not found"
              description="This lead may have been removed or is outside your access scope."
            />
          </Card>
        </View>
      </View>
    );
  }

  if (!isRecordInScope(lead, user, scopeOf('leads'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Lead Record" />;
  }

  const canLogCall = can('calls', 'create');
  const canEditLead = can('leads', 'edit');
  const canCreateFollowUp = can('calendar', 'create');
  const canConvertLead = can('customers', 'create');
  const isConvertible = canConvertLead && canConvertLeadStatus(lead.status);

  const openConvert = () => {
    if (!canConvertLead) {
      addToast({ title: 'Permission denied', description: 'You cannot create customers.', tone: 'error' });
      return;
    }
    if (!canConvertLeadStatus(lead.status)) {
      addToast({
        title: 'Lead not qualified',
        description: 'Only Qualified leads can be converted to customers.',
        tone: 'warning',
      });
      return;
    }
    const branch = tenant?.branches?.find((b) => b.id === lead.branchId);
    setBizName(lead.companyName?.trim() || lead.leadName);
    setOwnerId(lead.assignedEmployeeId);
    setCity(branch?.city ?? '');
    setStateName(branch?.state ?? '');
    setCustomCategory('');
    setConvNotes(lead.notes);
    setConvertOpen(true);
  };

  const canAssignOwner = scopeOf('leads') === 'direct_reports' || scopeOf('leads') === 'company';
  const assignableOwners = useMemo(
    () => employees.filter((e) => e.id === user?.id || directReportIds.includes(e.id)),
    [employees, user?.id, directReportIds]
  );

  const handleConvert = () => {
    if (!canConvertLead) {
      addToast({ title: 'Permission denied', description: 'You cannot convert leads to customers.', tone: 'error' });
      return;
    }
    if (!canConvertLeadStatus(lead.status)) {
      addToast({
        title: 'Only Qualified leads can be converted',
        tone: 'warning',
      });
      return;
    }
    if (existingCustomerMatch) {
      addToast({
        title: 'Duplicate customer detected',
        description: `${existingCustomerMatch.businessName} already uses this phone/email.`,
        tone: 'error',
      });
      return;
    }
    const finalCategory = category === 'Custom' ? customCategory.trim() : category;
    if (!bizName.trim() || !finalCategory) {
      addToast({
        title: 'Enter business name and category',
        tone: 'warning',
      });
      return;
    }
    const owner = assignableOwners.find((e) => e.id === ownerId) ?? employees.find((e) => e.id === lead.assignedEmployeeId);
    const cust = convertLead(lead.id, {
      businessName: bizName,
      category: finalCategory,
      city,
      state: stateName,
      address,
      taxId,
      assignedEmployeeId: owner?.id ?? lead.assignedEmployeeId,
      assignedEmployeeName: owner?.name ?? lead.assignedEmployeeName,
      notes: convNotes,
    });
    setConvertOpen(false);
    if (cust) {
      addToast({
        title: 'Lead converted to Customer',
        description: `${cust.businessName} (${cust.code}) is now active.`,
        tone: 'success',
      });
      router.replace(`/(app)/customers/${cust.id}`);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={lead.leadName}
        subtitle={`${lead.code} • ${lead.leadSource}`}
        showBack
        rightAction={
          can('leads', 'edit') ? (
            <Button
              label="Edit"
              size="sm"
              variant="outline"
              icon={<Edit3 size={13} color={COLORS.textPrimary} />}
              onPress={() => router.push(`/(app)/leads/create?id=${lead.id}` as any)}
            />
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{lead.leadName}</Text>
              {lead.companyName ? <Text style={styles.company}>{lead.companyName}</Text> : null}
            </View>
            <StatusPill label={lead.status} tone={mapStatusToTone(lead.status)} />
          </View>

          <View style={styles.contactList}>
            <View style={styles.contactRow}>
              <Phone size={15} color={COLORS.textMuted} />
              <Text style={styles.contactText}>{lead.mobileNumber}</Text>
            </View>
            {lead.email ? (
              <View style={styles.contactRow}>
                <Mail size={15} color={COLORS.textMuted} />
                <Text style={styles.contactText}>{lead.email}</Text>
              </View>
            ) : null}
            <Text style={styles.owner}>
              Assigned to: {lead.assignedEmployeeName} • Created: {lead.createdAt}
              {resolveLeadBranchName(tenant?.branches, lead.branchId)
                ? ` • Branch: ${resolveLeadBranchName(tenant?.branches, lead.branchId)}`
                : ''}
            </Text>
          </View>

          <View style={styles.actionsRow}>
            <Button
              label="Call"
              size="sm"
              variant="outline"
              icon={<PhoneCall size={14} color={COLORS.textPrimary} />}
              onPress={() => {
                const url = formatDialablePhone(lead.mobileNumber);
                if (!url) {
                  addToast({ title: 'Invalid phone number', tone: 'error' });
                  return;
                }
                Linking.openURL(url).catch(() => {
                  addToast({ title: 'Unable to open dialler', tone: 'error' });
                });
              }}
            />
            {canLogCall ? (
              <Button
                label="Log Call"
                size="sm"
                variant="outline"
                onPress={() => router.push(`/(app)/calls?leadId=${lead.id}` as any)}
              />
            ) : null}
            {canCreateFollowUp ? (
              <Button
                label="Follow-up"
                size="sm"
                variant="outline"
                onPress={() => setFuOpen(true)}
              />
            ) : null}
            {canEditLead ? (
              <Button
                label="Add Note"
                size="sm"
                variant="outline"
                onPress={() => {
                  setNoteText('');
                  setNoteOpen(true);
                }}
              />
            ) : null}
            {isConvertible ? (
              <Button
                label="Convert"
                size="sm"
                accentColor={accent}
                icon={<UserCheck size={14} color={COLORS.white} />}
                onPress={openConvert}
              />
            ) : lead.convertedCustomerId ? (
              <Button
                label="View Customer"
                size="sm"
                variant="success"
                trailingIcon={<ArrowRight size={14} color={COLORS.white} />}
                onPress={() => router.push(`/(app)/customers/${lead.convertedCustomerId}`)}
              />
            ) : null}
          </View>
        </Card>

        {lead.status !== 'Converted' && canEditLead ? (
          <Card>
            <CardHeader title="Update Pipeline Stage" />
            <View style={styles.stageRow}>
              {NEXT_STATUSES.map((st) => (
                <Button
                  key={st}
                  label={st}
                  size="sm"
                  variant={lead.status === st ? 'primary' : 'outline'}
                  accentColor={st === 'Lost' ? COLORS.danger : accent}
                  onPress={() => {
                    if (!canEditLead) return;
                    if (st === 'Lost') {
                      setLostOpen(true);
                    } else {
                      updateLeadStatus(lead.id, st);
                      addToast({ title: `Stage updated to ${st}`, tone: 'info' });
                    }
                  }}
                />
              ))}
            </View>
          </Card>
        ) : null}

        <Card>
          <CardHeader title="Notes & Requirements" />
          <Text style={styles.notes}>{lead.notes || 'No notes recorded yet.'}</Text>
          {lead.lostReason ? (
            <Text style={[styles.notes, { color: COLORS.dangerFg, marginTop: 8 }]}>
              Lost Reason: {lead.lostReason}
            </Text>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Follow-ups & Notes" subtitle={`${followUps.length} linked activities`} />
          {followUps.length === 0 ? (
            <Text style={styles.muted}>No follow-ups scheduled for this lead yet.</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {followUps.map((f) => {
                const isOpen = f.status !== 'Completed' && f.status !== 'Cancelled';
                return (
                  <View key={f.id} style={styles.callItem}>
                    <View style={styles.topRow}>
                      <Text style={styles.callTitle}>{f.title}</Text>
                      <StatusPill label={f.status ?? 'Pending'} tone={mapStatusToTone(f.status ?? 'Pending')} />
                    </View>
                    <Text style={styles.muted}>
                      {f.date} {f.time ?? ''} • {f.description}
                    </Text>
                    {isOpen && canEditLead && f.type === 'follow_up' ? (
                      <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                        <Button
                          label="Complete"
                          size="sm"
                          variant="success"
                          icon={<CheckCircle2 size={12} color={COLORS.white} />}
                          onPress={() => {
                            setCompleteFuNote('');
                            setCompleteFuTarget(f);
                          }}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </Card>

        <Card>
          <CardHeader title="Field Visits" subtitle={`${visits.length} linked visits`} />
          {visits.length === 0 ? (
            <Text style={styles.muted}>No visits planned for this lead yet.</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {visits.map((v) => (
                <View key={v.id} style={styles.callItem}>
                  <View style={styles.topRow}>
                    <Text style={styles.callTitle}>{v.purpose}</Text>
                    <StatusPill label={v.status} tone={mapStatusToTone(v.status)} />
                  </View>
                  <Text style={styles.muted}>{v.plannedDate} {v.plannedTime}</Text>
                </View>
              ))}
            </View>
          )}
        </Card>

        <Card>
          <CardHeader title="Call History" subtitle={`${calls.length} linked calls`} />
          {calls.length === 0 ? (
            <Text style={styles.muted}>No calls logged for this lead yet.</Text>
          ) : (
            <View style={{ gap: 10 }}>
              {calls.map((c) => (
                <View key={c.id} style={styles.callItem}>
                  <View style={styles.topRow}>
                    <Text style={styles.callTitle}>{c.outcome} ({c.durationLabel})</Text>
                    <Text style={styles.muted}>{c.timestamp}</Text>
                  </View>
                  <Text style={styles.contactText}>{c.remarks}</Text>
                </View>
              ))}
            </View>
          )}
        </Card>
      </ScrollView>

      <BottomSheet
        visible={convertOpen}
        title="Convert Lead to Customer"
        subtitle="Creates an active customer account preserving history."
        onClose={() => setConvertOpen(false)}
      >
        {existingCustomerMatch ? (
          <View style={styles.dupBox}>
            <AlertTriangle size={16} color={COLORS.danger} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.dupText}>
                Existing customer match: {existingCustomerMatch.businessName} ({existingCustomerMatch.code}).
              </Text>
              <View style={{ alignSelf: 'flex-start' }}>
                <Button
                  label="View Customer"
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    setConvertOpen(false);
                    router.push(`/(app)/customers/${existingCustomerMatch.id}`);
                  }}
                />
              </View>
            </View>
          </View>
        ) : null}
        <Input label="Business Name *" value={bizName} onChangeText={setBizName} />
        <Text style={styles.label}>Category</Text>
        <View style={styles.stageRow}>
          {[...availableCategories, 'Custom'].map((cat) => (
            <Pressable
              key={cat}
              onPress={() => setCategory(cat)}
              style={[styles.chip, category === cat && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, category === cat && { color: COLORS.white }]}>{cat}</Text>
            </Pressable>
          ))}
        </View>
        {category === 'Custom' ? (
          <Input
            label="Custom Category *"
            value={customCategory}
            onChangeText={setCustomCategory}
            placeholder="e.g. Institutional Buyer"
            containerStyle={{ marginTop: 10 }}
          />
        ) : null}
        {canAssignOwner && assignableOwners.length > 0 ? (
          <>
            <Text style={styles.label}>Assign Account Owner</Text>
            <View style={styles.stageRow}>
              {assignableOwners.map((emp) => (
                <Pressable
                  key={emp.id}
                  onPress={() => setOwnerId(emp.id)}
                  style={[styles.chip, ownerId === emp.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.chipText, ownerId === emp.id && { color: COLORS.white }]}>{emp.name}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        <Input label="Street Address" value={address} onChangeText={setAddress} containerStyle={{ marginTop: 10 }} />
        <Input label="City" value={city} onChangeText={setCity} containerStyle={{ marginTop: 10 }} />
        <Input label="State" value={stateName} onChangeText={setStateName} containerStyle={{ marginTop: 10 }} />
        <Input label="GSTIN / Tax ID" value={taxId} onChangeText={setTaxId} autoCapitalize="characters" containerStyle={{ marginTop: 10 }} />
        <Input label="Notes" value={convNotes} onChangeText={setConvNotes} multiline containerStyle={{ marginTop: 10 }} />
        <Button label="Confirm Conversion" fullWidth accentColor={accent} style={{ marginTop: 18 }} onPress={handleConvert} />
      </BottomSheet>

      <BottomSheet visible={fuOpen} title="Schedule Follow-up" onClose={() => setFuOpen(false)}>
        <Input label="Title *" value={fuTitle} onChangeText={setFuTitle} placeholder="e.g. Share kurta catalogue" />
        <Text style={styles.label}>Follow-up Date *</Text>
        <DatePickerField
          value={fuDate}
          onChange={setFuDate}
          placeholder="Select date"
          accentColor={accent}
          allowClear={false}
          accessibilityLabel="Follow-up date"
        />
        <Input
          label="Time (HH:MM) *"
          value={fuTime}
          onChangeText={setFuTime}
          placeholder="e.g. 10:00"
          containerStyle={{ marginTop: 12 }}
        />
        <Input
          label="Notes / Description"
          value={fuDesc}
          onChangeText={setFuDesc}
          placeholder="Agenda or next action notes..."
          multiline
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label="Save Follow-up"
          fullWidth
          accentColor={accent}
          style={{ marginTop: 18 }}
          onPress={() => {
            if (!canCreateFollowUp) {
              addToast({ title: 'Permission denied', description: 'You cannot schedule follow-ups.', tone: 'error' });
              return;
            }
            if (!fuTitle.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(fuDate.trim()) || !user) {
              addToast({ title: 'Enter title and valid follow-up date', tone: 'error' });
              return;
            }
            if (!isValidFollowUpTime(fuTime)) {
              addToast({ title: 'Enter a valid 24-hour time (HH:MM)', tone: 'error' });
              return;
            }
            if (hasDuplicateOpenFollowUp(allActivities, lead.id, fuDate, fuTime, fuTitle)) {
              addToast({ title: 'Duplicate follow-up already scheduled for this time', tone: 'warning' });
              return;
            }
            addActivity({
              type: 'follow_up',
              eventCategory: 'Follow-up',
              targetType: 'lead',
              leadId: lead.id,
              leadName: lead.leadName,
              customerId: '',
              customerName: lead.companyName || lead.leadName,
              employeeId: user.id,
              employeeName: user.name,
              branchId: user.branchId,
              title: fuTitle.trim(),
              description: fuDesc.trim() || `Follow-up scheduled for ${lead.leadName}`,
              date: fuDate.trim(),
              time: fuTime.trim(),
              status: 'Pending',
            });
            setFuTitle('');
            setFuDesc('');
            setFuDate(getTodayIsoDate());
            setFuTime('10:00');
            setFuOpen(false);
            addToast({ title: 'Follow-up scheduled', tone: 'success' });
          }}
        />
      </BottomSheet>

      <BottomSheet
        visible={!!completeFuTarget}
        title="Complete Follow-up"
        subtitle={completeFuTarget?.title}
        onClose={() => setCompleteFuTarget(null)}
      >
        <Input
          label="Completion Note"
          placeholder="Summary of outcome..."
          value={completeFuNote}
          onChangeText={setCompleteFuNote}
          multiline
        />
        <Button
          label="Mark Completed"
          variant="success"
          fullWidth
          style={{ marginTop: 16 }}
          onPress={() => {
            if (!completeFuTarget || !canEditLead) return;
            if (completeFuTarget.status === 'Completed' || completeFuTarget.status === 'Cancelled') {
              setCompleteFuTarget(null);
              return;
            }
            const res = updateActivityStatus(
              completeFuTarget.id,
              'Completed',
              completeFuNote.trim() || 'Completed',
              'Completed',
              taskActor
            );
            if (!res.ok) {
              addToast({
                title: res.error ?? 'Unable to complete follow-up',
                tone: 'error',
              });
              return;
            }
            setCompleteFuTarget(null);
            setCompleteFuNote('');
            addToast({ title: 'Follow-up completed', tone: 'success' });
          }}
        />
        {canCreateFollowUp ? (
          <Button
            label="Complete & Schedule Next"
            variant="outline"
            fullWidth
            style={{ marginTop: 10 }}
            onPress={() => {
              if (!completeFuTarget || !canEditLead) return;
              if (completeFuTarget.status !== 'Completed' && completeFuTarget.status !== 'Cancelled') {
                const res = updateActivityStatus(
                  completeFuTarget.id,
                  'Completed',
                  completeFuNote.trim() || 'Completed',
                  'Completed',
                  taskActor
                );
                if (!res.ok) {
                  addToast({
                    title: res.error ?? 'Unable to complete follow-up',
                    tone: 'error',
                  });
                  return;
                }
              }
              setCompleteFuTarget(null);
              setCompleteFuNote('');
              setFuDate(getTodayIsoDate());
              setFuOpen(true);
            }}
          />
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={noteOpen}
        title="Add Note"
        subtitle="Append a timestamped note to this lead's activity timeline."
        onClose={() => {
          if (savingNote) return;
          setNoteOpen(false);
          setNoteText('');
        }}
      >
        <Input
          label="Note *"
          placeholder="Enter discussion notes or next context..."
          value={noteText}
          onChangeText={setNoteText}
          multiline
        />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
          <Button
            label="Cancel"
            variant="outline"
            style={{ flex: 1 }}
            disabled={savingNote}
            onPress={() => {
              setNoteOpen(false);
              setNoteText('');
            }}
          />
          <Button
            label={savingNote ? 'Saving…' : 'Save Note'}
            accentColor={accent}
            style={{ flex: 1 }}
            disabled={savingNote}
            onPress={() => {
              const cleanNote = noteText.trim();
              if (!cleanNote) {
                addToast({ title: 'Please enter a note', tone: 'warning' });
                return;
              }
              if (!user) return;
              setSavingNote(true);
              try {
                addActivity({
                  type: 'note',
                  targetType: 'lead',
                  leadId: lead.id,
                  leadName: lead.leadName,
                  customerId: '',
                  customerName: lead.companyName || lead.leadName,
                  employeeId: user.id,
                  employeeName: user.name,
                  branchId: user.branchId,
                  title: 'Lead Note',
                  description: cleanNote,
                  date: getTodayIsoDate(tenant?.timezone),
                  status: 'Completed',
                });
                setNoteText('');
                setNoteOpen(false);
                addToast({ title: 'Note added to timeline', tone: 'success' });
              } catch {
                addToast({ title: 'Failed to save note', tone: 'error' });
              } finally {
                setSavingNote(false);
              }
            }}
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={lostOpen}
        title="Mark Lead as Lost"
        subtitle="Capture why this opportunity did not convert."
        onClose={() => setLostOpen(false)}
      >
        <Input
          label="Lost Reason *"
          placeholder="e.g. Price mismatch, competitor selected..."
          value={lostReason}
          onChangeText={setLostReason}
          multiline
        />
        <Button
          label="Save as Lost"
          variant="danger"
          fullWidth
          style={{ marginTop: 18 }}
          onPress={() => {
            const validReason = validateLostReason(lostReason);
            if (!validReason) {
              addToast({ title: 'Lost Reason is required', tone: 'error' });
              return;
            }
            updateLeadStatus(lead.id, 'Lost', validReason);
            setLostReason('');
            setLostOpen(false);
            addToast({ title: 'Lead marked as Lost', tone: 'warning' });
          }}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.textPrimary },
  company: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
  contactList: { gap: 8, marginTop: SPACING.md },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  contactText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  owner: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600', marginTop: 4 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.lg },
  stageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  notes: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, lineHeight: 20 },
  muted: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  callItem: {
    padding: SPACING.md,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceSubtle,
    gap: 4,
  },
  callTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, flex: 1 },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  dupBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    marginBottom: 12,
  },
  dupText: { flex: 1, fontSize: FONT_SIZE.xs, color: COLORS.dangerFg },
});
