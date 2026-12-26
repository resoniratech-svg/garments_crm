import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  PhoneCall,
  Plus,
  Search,
  X,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { isValidIsoDate } from '@/services/targets';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { CallLogRecord, CallOutcome } from '@/types/erp';
import {
  computeCallKpiMetrics,
  formatDialableCallPhone,
  getCallEntityRoute,
  getCallFollowUpDisplayStatus,
  getSelectableLeadsForCall,
  isValidCallDuration,
  isValidCallTimeHHMM,
  matchesCallSearch,
} from '@/utils/calls';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';

const OUTCOMES: CallOutcome[] = [
  'Connected',
  'Not Connected',
  'Busy',
  'Not Reachable',
  'Call Back Required',
];

interface CallsScreenProps {
  initialLeadId?: string;
  initialCustomerId?: string;
}

export const CallsScreen: React.FC<CallsScreenProps> = ({
  initialLeadId,
  initialCustomerId,
}) => {
  const router = useRouter();
  const { user, tenant, can, scopeOf, directReportIds, isManager, accent, accentSoft } =
    usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);
  const allCalls = useCrmStore((s) => s.calls);
  const allCustomers = useCrmStore((s) => s.customers);
  const allLeads = useCrmStore((s) => s.leads);
  const addCallLog = useCrmStore((s) => s.addCallLog);
  const completeCallFollowUp = useCrmStore((s) => s.completeCallFollowUp);

  const canCreateCall = can('calls', 'create');
  const canEditCall = can('calls', 'edit');
  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);

  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const leads = useMemo(
    () => filterByDataScope(allLeads, user, scopeOf('leads'), directReportIds),
    [allLeads, user, scopeOf, directReportIds]
  );
  const scoped = useMemo(
    () => filterByDataScope(allCalls, user, scopeOf('calls'), directReportIds),
    [allCalls, user, scopeOf, directReportIds]
  );

  const allowedCustomerIds = useMemo(
    () => new Set(customers.map((c) => c.id)),
    [customers]
  );
  const allowedLeadIds = useMemo(
    () => new Set(leads.map((l) => l.id)),
    [leads]
  );

  // Filters
  const [query, setQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'All' | CallOutcome>('All');
  const [targetFilter, setTargetFilter] = useState<'all' | 'customer' | 'lead'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('All');

  // Log Call sheet state
  const [open, setOpen] = useState(false);
  const [targetType, setTargetType] = useState<'customer' | 'lead'>(
    initialLeadId ? 'lead' : 'customer'
  );
  const [custId, setCustId] = useState(initialCustomerId || customers[0]?.id || '');
  const [leadId, setLeadId] = useState(initialLeadId || leads[0]?.id || '');
  const [callDate, setCallDate] = useState(today);
  const [outcome, setOutcome] = useState<CallOutcome>('Connected');
  const [duration, setDuration] = useState('03:15');
  const [remarks, setRemarks] = useState('');
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpDate, setFollowUpDate] = useState(shiftIsoDate(today, 1));
  const [followUpTime, setFollowUpTime] = useState('11:00');
  const [followUpEmployeeId, setFollowUpEmployeeId] = useState(user?.id ?? '');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [reminderSet, setReminderSet] = useState(true);
  const [savingCall, setSavingCall] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  // Auto-open prefilled sheet when navigated from Lead/Customer Details
  useEffect(() => {
    if (!canCreateCall) return;
    if (initialLeadId) {
      setTargetType('lead');
      setLeadId(initialLeadId);
      setOpen(true);
    } else if (initialCustomerId) {
      setTargetType('customer');
      setCustId(initialCustomerId);
      setOpen(true);
    }
  }, [initialLeadId, initialCustomerId, canCreateCall]);

  const selectableLeads = useMemo(
    () => getSelectableLeadsForCall(leads, initialLeadId ?? leadId),
    [leads, initialLeadId, leadId]
  );

  useEffect(() => {
    if (targetType === 'customer' && !customers.some((c) => c.id === custId)) {
      setCustId(customers[0]?.id ?? '');
    }
  }, [customers, custId, targetType]);

  useEffect(() => {
    if (targetType === 'lead' && !selectableLeads.some((l) => l.id === leadId)) {
      setLeadId(selectableLeads[0]?.id ?? '');
    }
  }, [selectableLeads, leadId, targetType]);

  const ownerOptions = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.status === 'active' &&
          (!tenant?.id || !e.tenantId || e.tenantId === tenant.id) &&
          (e.id === user?.id || directReportIds.includes(e.id))
      ),
    [employees, user?.id, directReportIds, tenant?.id]
  );

  const filtered = useMemo(() => {
    return scoped.filter((c) => {
      const effectiveTarget =
        c.targetType ?? (c.leadId && !c.customerId ? 'lead' : 'customer');
      if (outcomeFilter !== 'All' && c.outcome !== outcomeFilter) return false;
      if (targetFilter !== 'all' && effectiveTarget !== targetFilter) return false;
      if (dateFilter.trim() && (c.callDate ?? '') !== dateFilter.trim()) return false;
      if (employeeFilter !== 'All' && c.employeeId !== employeeFilter) return false;
      return matchesCallSearch(c, query);
    });
  }, [scoped, query, outcomeFilter, targetFilter, dateFilter, employeeFilter]);

  const kpis = useMemo(() => computeCallKpiMetrics(filtered), [filtered]);

  const hasActiveFilters =
    Boolean(query.trim()) ||
    targetFilter !== 'all' ||
    outcomeFilter !== 'All' ||
    Boolean(dateFilter) ||
    employeeFilter !== 'All';

  const clearFilters = () => {
    setQuery('');
    setTargetFilter('all');
    setOutcomeFilter('All');
    setDateFilter('');
    setEmployeeFilter('All');
  };

  const handleDial = (phone: string | undefined) => {
    const url = formatDialableCallPhone(phone);
    if (!url) {
      addToast({
        title: 'Invalid phone number',
        description: 'No dialable phone number is available for this call.',
        tone: 'error',
      });
      return;
    }
    Linking.openURL(url).catch(() => {
      addToast({
        title: 'Unable to open dialler',
        description: 'Please check device calling support.',
        tone: 'error',
      });
    });
  };

  const handleCompleteFollowUp = (callId: string, alreadyCompleted?: boolean) => {
    if (!canEditCall) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    if (alreadyCompleted || completingId === callId) return;
    setCompletingId(callId);
    try {
      completeCallFollowUp(callId);
      addToast({ title: 'Follow-up completed', tone: 'success' });
    } finally {
      setCompletingId(null);
    }
  };

  const handleScheduleNext = (call: CallLogRecord) => {
    if (!canCreateCall) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    setFormError('');
    if (call.leadId) {
      setTargetType('lead');
      setLeadId(call.leadId);
    } else {
      setTargetType('customer');
      setCustId(call.customerId);
    }
    setCallDate(today);
    setOutcome('Call Back Required');
    setScheduleFollowUp(true);
    setFollowUpDate(shiftIsoDate(today, 1));
    setFollowUpTime('11:00');
    setFollowUpNotes(`Follow-up to call on ${call.callDate ?? call.timestamp}`);
    setRemarks('');
    setOpen(true);
  };

  const handleSave = () => {
    if (!canCreateCall) {
      setFormError('You do not have permission to log calls.');
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    if (!user || savingCall) return;

    if (!isValidIsoDate(callDate.trim())) {
      setFormError('Please select a valid Call Date.');
      return;
    }
    if (!isValidCallDuration(duration)) {
      setFormError('Enter a valid duration in MM:SS format (00:00–59:59).');
      return;
    }
    if (scheduleFollowUp) {
      if (!isValidIsoDate(followUpDate.trim())) {
        setFormError('Please select a valid Follow-up Date.');
        return;
      }
      if (!isValidCallTimeHHMM(followUpTime)) {
        setFormError('Enter a valid zero-padded Follow-up Time (HH:MM).');
        return;
      }
    }

    setFormError('');
    setSavingCall(true);
    try {
      const fuEmp = ownerOptions.find((e) => e.id === followUpEmployeeId) ?? user;
      if (targetType === 'customer') {
        const c = customers.find((x) => x.id === custId);
        if (!c) {
          setFormError('Select an authorized customer.');
          return;
        }
        addCallLog(
          {
            targetType: 'customer',
            customerId: c.id,
            customerName: c.businessName,
            contactPerson: c.contactPerson,
            phone: c.phone,
            employeeId: user.id,
            employeeName: user.name,
            branchId: user.branchId,
            outcome,
            durationLabel: duration.trim(),
            remarks: remarks.trim() || outcome,
            callDate: callDate.trim(),
            followUpDate: scheduleFollowUp ? followUpDate.trim() : undefined,
            followUpTime: scheduleFollowUp ? followUpTime.trim() : undefined,
            followUpEmployeeId: scheduleFollowUp ? fuEmp.id : undefined,
            followUpEmployeeName: scheduleFollowUp ? fuEmp.name : undefined,
            followUpNotes: scheduleFollowUp ? followUpNotes.trim() : undefined,
            reminderSet: scheduleFollowUp ? reminderSet : false,
          },
          scheduleFollowUp
        );
      } else {
        const l = selectableLeads.find((x) => x.id === leadId);
        if (!l) {
          setFormError('Select an authorized lead.');
          return;
        }
        addCallLog(
          {
            targetType: 'lead',
            leadId: l.id,
            leadName: l.companyName || l.leadName,
            customerId: '',
            customerName: '',
            contactPerson: l.leadName,
            phone: l.mobileNumber,
            employeeId: user.id,
            employeeName: user.name,
            branchId: l.branchId || user.branchId,
            outcome,
            durationLabel: duration.trim(),
            remarks: remarks.trim() || outcome,
            callDate: callDate.trim(),
            followUpDate: scheduleFollowUp ? followUpDate.trim() : undefined,
            followUpTime: scheduleFollowUp ? followUpTime.trim() : undefined,
            followUpEmployeeId: scheduleFollowUp ? fuEmp.id : undefined,
            followUpEmployeeName: scheduleFollowUp ? fuEmp.name : undefined,
            followUpNotes: scheduleFollowUp ? followUpNotes.trim() : undefined,
            reminderSet: scheduleFollowUp ? reminderSet : false,
          },
          scheduleFollowUp
        );
      }

      setRemarks('');
      setFollowUpNotes('');
      setFormError('');
      setOpen(false);
      addToast({
        title: 'Call logged',
        description: scheduleFollowUp ? `Follow-up set for ${followUpDate}` : undefined,
        tone: 'success',
      });
    } catch {
      setFormError('Failed to save call log. Please try again.');
    } finally {
      setSavingCall(false);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isManager ? 'Team Calls' : 'Call Logs'}
        subtitle={`${filtered.length} of ${scoped.length} calls`}
        showBack
        rightAction={
          canCreateCall ? (
            <Button
              label="Log Call"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={() => {
                setFormError('');
                setCallDate(today);
                setOpen(true);
              }}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* 2×2 Live Call Analytics KPI Grid */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiRow}>
            <StatCard
              label="Total Calls Logged"
              value={String(kpis.total)}
              accentSoft={accentSoft}
            />
            <StatCard
              label="Connected Calls"
              value={String(kpis.connected)}
              accentSoft={accentSoft}
            />
          </View>
          <View style={styles.kpiRow}>
            <StatCard
              label="Not Connected / Missed"
              value={String(kpis.missed)}
              accentSoft={accentSoft}
            />
            <StatCard
              label="Call Back Required"
              value={String(kpis.callback)}
              accentSoft={accentSoft}
            />
          </View>
        </View>

        <Input
          placeholder="Search account, lead, contact, employee, phone, remarks..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Target & Date filters */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {(['all', 'customer', 'lead'] as const).map((t) => {
            const active = targetFilter === t;
            return (
              <Pressable
                key={t}
                onPress={() => setTargetFilter(t)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {t === 'all' ? 'All' : t === 'customer' ? 'Customers' : 'Leads'}
                </Text>
              </Pressable>
            );
          })}
          <DatePickerField
            value={dateFilter}
            onChange={setDateFilter}
            placeholder="Select date"
            accentColor={accent}
            timeZone={tenant?.timezone}
            containerStyle={{ flex: 1, minWidth: 132 }}
            accessibilityLabel="Filter calls by date"
          />
        </View>

        {/* Outcome filter + Clear Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {(['All', ...OUTCOMES] as const).map((o) => {
            const active = outcomeFilter === o;
            return (
              <Pressable
                key={o}
                onPress={() => setOutcomeFilter(o)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.smallChip,
                  active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                ]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{o}</Text>
              </Pressable>
            );
          })}
          {hasActiveFilters ? (
            <Pressable
              onPress={clearFilters}
              accessibilityRole="button"
              accessibilityLabel="Clear all call filters"
              style={[styles.smallChip, styles.clearChip]}
            >
              <X size={12} color={COLORS.dangerFg} />
              <Text style={[styles.smallChipText, { color: COLORS.dangerFg }]}>
                Clear Filters
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {/* Manager employee filter */}
        {isManager && ownerOptions.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Pressable
              onPress={() => setEmployeeFilter('All')}
              style={[
                styles.smallChip,
                employeeFilter === 'All' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.smallChipText, employeeFilter === 'All' && { color: COLORS.white }]}>
                All Reps
              </Text>
            </Pressable>
            {ownerOptions.map((emp) => {
              const active = employeeFilter === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setEmployeeFilter(emp.id)}
                  style={[styles.smallChip, active && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {emp.name.split(' ')[0]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<PhoneCall size={24} color={COLORS.textMuted} />}
              title="No calls found"
              description="Record lead or customer call outcomes and schedule callbacks."
            />
          </Card>
        ) : (
          filtered.map((c) => {
            const isLeadCall = c.targetType === 'lead' || (!!c.leadId && !c.customerId);
            const entityRoute = getCallEntityRoute(c, allowedCustomerIds, allowedLeadIds);
            const fuStatus = getCallFollowUpDisplayStatus(c, today);
            const isOverdue = fuStatus === 'Overdue';
            const isBusy = completingId === c.id;
            return (
              <Card key={c.id}>
                <View style={styles.topRow}>
                  <Pressable
                    disabled={!entityRoute}
                    onPress={() => entityRoute && router.push(entityRoute as any)}
                    style={{ flex: 1 }}
                    accessibilityRole={entityRoute ? 'button' : 'text'}
                    accessibilityLabel={
                      entityRoute
                        ? `Open ${isLeadCall ? 'lead' : 'customer'} ${c.customerName || c.leadName}`
                        : undefined
                    }
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={styles.targetTag}>{isLeadCall ? 'LEAD' : 'CUSTOMER'}</Text>
                      {entityRoute ? <ChevronRight size={12} color={COLORS.textMuted} /> : null}
                    </View>
                    <Text style={styles.name}>{c.customerName || c.leadName}</Text>
                    <Text style={styles.meta}>
                      {c.contactPerson} • {c.employeeName} • {c.durationLabel}
                    </Text>
                  </Pressable>
                  <StatusPill label={c.outcome} tone={mapStatusToTone(c.outcome)} />
                </View>
                <Text style={styles.remarks}>{c.remarks}</Text>
                {c.followUpDate ? (
                  <View
                    style={[
                      styles.followUpBox,
                      isOverdue && styles.followUpBoxOverdue,
                    ]}
                  >
                    {isOverdue ? (
                      <AlertTriangle size={12} color={COLORS.dangerFg} />
                    ) : (
                      <Calendar
                        size={12}
                        color={fuStatus === 'Completed' ? COLORS.successFg : accent}
                      />
                    )}
                    <Text
                      style={[
                        styles.followUpText,
                        {
                          color:
                            fuStatus === 'Completed'
                              ? COLORS.successFg
                              : isOverdue
                              ? COLORS.dangerFg
                              : COLORS.textPrimary,
                        },
                      ]}
                    >
                      {fuStatus === 'Completed'
                        ? 'Follow-up Completed'
                        : isOverdue
                        ? 'Overdue'
                        : 'Follow-up Due'}
                      : {c.followUpDate}
                      {c.followUpTime ? ` ${c.followUpTime}` : ''}
                      {c.followUpNotes ? ` • ${c.followUpNotes}` : ''}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.bottomRow}>
                  <Text style={styles.meta}>{c.callDate || c.timestamp}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {c.followUpDate && !c.followUpCompleted && canEditCall ? (
                      <Button
                        label={isBusy ? 'Saving…' : 'Done'}
                        size="sm"
                        variant="success"
                        disabled={isBusy}
                        icon={<CheckCircle2 size={13} color={COLORS.white} />}
                        onPress={() => handleCompleteFollowUp(c.id, c.followUpCompleted)}
                      />
                    ) : null}
                    {canCreateCall ? (
                      <Button
                        label="Next F/U"
                        size="sm"
                        variant="outline"
                        onPress={() => handleScheduleNext(c)}
                      />
                    ) : null}
                    <Button
                      label="Redial"
                      size="sm"
                      variant="outline"
                      icon={<PhoneCall size={13} color={COLORS.textPrimary} />}
                      onPress={() => handleDial(c.phone)}
                    />
                  </View>
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      <BottomSheet
        visible={open}
        title="Log Call"
        onClose={() => {
          if (savingCall) return;
          setOpen(false);
        }}
      >
        {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

        <Text style={styles.label}>Call Target</Text>
        <View style={styles.chips}>
          {(['customer', 'lead'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => setTargetType(t)}
              style={[styles.chip, targetType === t && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, targetType === t && { color: COLORS.white }]}>
                {t === 'customer' ? 'Customer' : 'Lead'}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>{targetType === 'customer' ? 'Customer' : 'Lead'}</Text>
        <View style={styles.chips}>
          {targetType === 'customer'
            ? customers.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setCustId(c.id)}
                  style={[styles.chip, custId === c.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.chipText, custId === c.id && { color: COLORS.white }]}>
                    {c.businessName}
                  </Text>
                </Pressable>
              ))
            : selectableLeads.map((l) => (
                <Pressable
                  key={l.id}
                  onPress={() => setLeadId(l.id)}
                  style={[styles.chip, leadId === l.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.chipText, leadId === l.id && { color: COLORS.white }]}>
                    {l.companyName || l.leadName}
                  </Text>
                </Pressable>
              ))}
        </View>

        <Text style={styles.label}>Outcome</Text>
        <View style={styles.chips}>
          {OUTCOMES.map((o) => (
            <Pressable
              key={o}
              onPress={() => setOutcome(o)}
              style={[styles.chip, outcome === o && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, outcome === o && { color: COLORS.white }]}>{o}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Call Date *</Text>
        <DatePickerField
          value={callDate}
          onChange={setCallDate}
          placeholder="Select call date"
          accentColor={accent}
          allowClear={false}
          timeZone={tenant?.timezone}
          accessibilityLabel="Call date"
        />

        <Input
          label="Duration (MM:SS) *"
          value={duration}
          onChangeText={(val) => {
            setDuration(val);
            if (formError) setFormError('');
          }}
          placeholder="e.g. 03:15"
          containerStyle={{ marginTop: 12 }}
        />

        <Input
          label="Remarks"
          value={remarks}
          onChangeText={setRemarks}
          multiline
          placeholder="Discussion summary..."
          containerStyle={{ marginTop: 12 }}
        />

        <Pressable onPress={() => setScheduleFollowUp((s) => !s)} style={styles.toggleRow}>
          <Text style={styles.toggleText}>
            {scheduleFollowUp ? '☑' : '☐'} Schedule follow-up & create task
          </Text>
        </Pressable>

        {scheduleFollowUp ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.label}>Follow-up Date *</Text>
            <DatePickerField
              value={followUpDate}
              onChange={setFollowUpDate}
              placeholder="Select follow-up date"
              accentColor={accent}
              allowClear={false}
              timeZone={tenant?.timezone}
              accessibilityLabel="Follow-up date"
            />
            <Input
              label="Time (HH:MM) *"
              value={followUpTime}
              onChangeText={(val) => {
                setFollowUpTime(val);
                if (formError) setFormError('');
              }}
              placeholder="e.g. 11:00"
            />
            {isManager && ownerOptions.length > 1 ? (
              <View>
                <Text style={styles.label}>Assign Follow-up To</Text>
                <View style={styles.chips}>
                  {ownerOptions.map((emp) => (
                    <Pressable
                      key={emp.id}
                      onPress={() => setFollowUpEmployeeId(emp.id)}
                      style={[
                        styles.smallChip,
                        followUpEmployeeId === emp.id && { backgroundColor: accent, borderColor: accent },
                      ]}
                    >
                      <Text
                        style={[
                          styles.smallChipText,
                          followUpEmployeeId === emp.id && { color: COLORS.white },
                        ]}
                      >
                        {emp.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <Pressable onPress={() => setReminderSet((r) => !r)} style={styles.toggleRow}>
              <Text style={styles.toggleText}>
                {reminderSet ? '☑' : '☐'} Enable reminder notification for this follow-up
              </Text>
            </Pressable>
            <Input
              label="Follow-up Notes"
              value={followUpNotes}
              onChangeText={setFollowUpNotes}
              placeholder="Next talking point or commitment..."
            />
          </View>
        ) : null}

        <Button
          label={savingCall ? 'Saving…' : 'Save Call Log'}
          fullWidth
          disabled={savingCall}
          accentColor={accent}
          style={{ marginTop: 14 }}
          onPress={handleSave}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  kpiGrid: { gap: SPACING.sm },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  targetTag: { fontSize: 10, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 0.4 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  remarks: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 8, lineHeight: 18 },
  followUpBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
  },
  followUpBoxOverdue: {
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  followUpText: { flex: 1, fontSize: 11, fontWeight: '600' },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  label: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textHeading, marginTop: 10, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  clearChip: {
    backgroundColor: COLORS.dangerSoft,
    borderColor: COLORS.dangerBorder,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  toggleRow: { paddingVertical: 10 },
  toggleText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary },
  errorText: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 8,
    borderRadius: RADIUS.sm,
    marginBottom: 8,
  },
});
