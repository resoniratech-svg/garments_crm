import React, { useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Edit3,
  Phone,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { LeadStatus } from '@/types/erp';
import { getTodayIsoDate } from '@/utils/date';
import {
  computeLeadStatusCounts,
  FollowUpBucket,
  formatDialablePhone,
  getNextFollowUpByLead,
  getScopedOpenLeadFollowUps,
  matchesLeadSearch,
} from '@/utils/leads';

type LeadTab = 'all' | 'follow_ups' | 'converted';
const STATUS_FILTERS: Array<'All' | LeadStatus> = [
  'All',
  'New',
  'Interested',
  'Qualified',
  'Converted',
  'Lost',
];
const BUCKET_FILTERS: Array<'All' | FollowUpBucket> = [
  'All',
  'Overdue',
  'Due Today',
  'Upcoming',
];

export const LeadsListScreen: React.FC<{ title?: string; showBack?: boolean }> = ({
  title = 'Leads',
  showBack = false,
}) => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, accent, can } = usePermissions();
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
  const allLeads = useCrmStore((s) => s.leads);
  const allActivities = useCrmStore((s) => s.activities);
  const updateActivityStatus = useCrmStore((s) => s.updateActivityStatus);

  const [tab, setTab] = useState<LeadTab>('all');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | LeadStatus>('All');
  const [bucketFilter, setBucketFilter] = useState<'All' | FollowUpBucket>('All');
  const [ownerFilter, setOwnerFilter] = useState('all');

  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);
  const leadScope = scopeOf('leads');
  const scopedLeads = useMemo(
    () => filterByDataScope(allLeads, user, leadScope, directReportIds),
    [allLeads, user, leadScope, directReportIds]
  );

  // Scoped strictly to authorized leads — never exposes other reps' follow-up counts
  const openFollowUps = useMemo(
    () => getScopedOpenLeadFollowUps(allActivities, scopedLeads, today),
    [allActivities, scopedLeads, today]
  );

  const nextFollowUpByLead = useMemo(
    () => getNextFollowUpByLead(openFollowUps),
    [openFollowUps]
  );

  const counts = useMemo(
    () => computeLeadStatusCounts(scopedLeads, openFollowUps),
    [scopedLeads, openFollowUps]
  );

  const leadById = useMemo(
    () => new Map(scopedLeads.map((l) => [l.id, l])),
    [scopedLeads]
  );

  const ownerOptions = useMemo(() => {
    if (leadScope !== 'direct_reports' && leadScope !== 'company') return [];
    const allowed = new Set([user?.id, ...directReportIds]);
    return employees.filter(
      (e) =>
        e.status === 'active' &&
        (!tenant?.id || !e.tenantId || e.tenantId === tenant.id) &&
        (leadScope === 'company' || allowed.has(e.id))
    );
  }, [employees, user?.id, directReportIds, leadScope, tenant?.id]);

  const filteredLeads = useMemo(() => {
    return scopedLeads.filter((l) => {
      if (tab === 'converted' && l.status !== 'Converted') return false;
      if (statusFilter !== 'All' && l.status !== statusFilter) return false;
      if (ownerFilter !== 'all' && l.assignedEmployeeId !== ownerFilter) return false;
      return matchesLeadSearch(l, query);
    });
  }, [scopedLeads, tab, statusFilter, ownerFilter, query]);

  const filteredFollowUps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return openFollowUps.filter((fu) => {
      if (bucketFilter !== 'All' && fu.bucket !== bucketFilter) return false;
      const lead = fu.leadId ? leadById.get(fu.leadId) : undefined;
      if (ownerFilter !== 'all' && fu.employeeId !== ownerFilter && lead?.assignedEmployeeId !== ownerFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${fu.title} ${fu.description} ${fu.leadName ?? ''} ${fu.employeeName} ${lead?.companyName ?? ''} ${lead?.code ?? ''} ${lead?.mobileNumber ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [openFollowUps, bucketFilter, ownerFilter, query, leadById]);

  const canCreate = can('leads', 'create');
  const canEdit = can('leads', 'edit');
  const canLogCall = can('calls', 'create');

  const handleDial = (phone: string | undefined) => {
    const url = formatDialablePhone(phone);
    if (!url) {
      addToast({
        title: 'Invalid phone number',
        description: 'This lead does not have a valid dialable number.',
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

  const handleCompleteFollowUp = (activityId: string, currentStatus?: string) => {
    if (!canEdit) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    if (currentStatus === 'Completed' || currentStatus === 'Cancelled') {
      return;
    }
    const res = updateActivityStatus(
      activityId,
      'Completed',
      'Completed from Leads queue',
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
    addToast({ title: 'Follow-up completed', tone: 'success' });
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={title}
        subtitle={`${counts.all} leads • ${counts.followUpsDue} open follow-ups`}
        showBack={showBack}
        rightAction={
          canCreate ? (
            <Button
              label="Add"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={() => router.push('/(app)/leads/create')}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.tabBar}>
          {([
            ['all', `All (${counts.all})`],
            ['follow_ups', `Follow-ups Due (${counts.followUpsDue})`],
            ['converted', `Converted (${counts.Converted})`],
          ] as Array<[LeadTab, string]>).map(([k, label]) => {
            const active = tab === k;
            const isOverdueTab = k === 'follow_ups' && counts.overdue > 0 && !active;
            return (
              <Pressable
                key={k}
                onPress={() => setTab(k)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={label}
                style={[
                  styles.tabBtn,
                  active && { borderBottomColor: accent, borderBottomWidth: 2 },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    active && { color: accent },
                    isOverdueTab && { color: COLORS.dangerFg },
                  ]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Input
          placeholder={
            tab === 'follow_ups'
              ? 'Search due follow-ups by lead, subject, code...'
              : 'Search name, company, code, phone, source, rep...'
          }
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {tab === 'follow_ups' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {BUCKET_FILTERS.map((bk) => {
              const active = bucketFilter === bk;
              const bCount =
                bk === 'All'
                  ? counts.followUpsDue
                  : bk === 'Overdue'
                  ? counts.overdue
                  : bk === 'Due Today'
                  ? counts.dueToday
                  : counts.upcoming;
              return (
                <Pressable
                  key={bk}
                  onPress={() => setBucketFilter(bk)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    active && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {bk} ({bCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {STATUS_FILTERS.map((st) => {
              const active = statusFilter === st;
              const sCount = st === 'All' ? counts.all : counts[st];
              return (
                <Pressable
                  key={st}
                  onPress={() => setStatusFilter(st)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    active && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {st} ({sCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {ownerOptions.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable
              onPress={() => setOwnerFilter('all')}
              style={[
                styles.chip,
                ownerFilter === 'all' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.chipText, ownerFilter === 'all' && { color: COLORS.white }]}>
                All Reps
              </Text>
            </Pressable>
            {ownerOptions.map((emp) => {
              const active = ownerFilter === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setOwnerFilter(emp.id)}
                  style={[
                    styles.chip,
                    active && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {emp.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {tab === 'follow_ups' ? (
          filteredFollowUps.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Calendar size={24} color={COLORS.textMuted} />}
                title="No follow-ups due"
                description="All follow-ups matching this filter are completed."
              />
            </Card>
          ) : (
            filteredFollowUps.map((fu) => {
              const lead = fu.leadId ? leadById.get(fu.leadId) : undefined;
              const isOverdue = fu.bucket === 'Overdue';
              const tone =
                fu.bucket === 'Overdue'
                  ? 'danger'
                  : fu.bucket === 'Due Today'
                  ? 'warning'
                  : 'info';
              return (
                <Card
                  key={fu.id}
                  style={isOverdue ? { borderColor: COLORS.dangerBorder } : undefined}
                >
                  <View style={styles.topRow}>
                    <StatusPill label={fu.bucket} tone={tone} hideDot />
                    <Text style={[styles.code, isOverdue && { color: COLORS.dangerFg }]}>
                      Due {fu.date}
                      {fu.time ? ` • ${fu.time}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => fu.leadId && router.push(`/(app)/leads/${fu.leadId}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open lead ${fu.leadName ?? ''}`}
                  >
                    <Text style={styles.name}>{fu.leadName || fu.customerName}</Text>
                    <Text style={styles.company}>{fu.title}</Text>
                    {fu.description ? (
                      <Text style={styles.metaText}>{fu.description}</Text>
                    ) : null}
                  </Pressable>
                  <View style={styles.metaRow}>
                    <Text style={styles.ownerText}>
                      {lead ? `${lead.code} • ` : ''}
                      {fu.employeeName}
                    </Text>
                    {lead ? (
                      <StatusPill label={lead.status} tone={mapStatusToTone(lead.status)} hideDot />
                    ) : null}
                  </View>
                  <View style={styles.quickActions}>
                    {lead ? (
                      <Button
                        label="Call"
                        size="sm"
                        variant="outline"
                        icon={<Phone size={12} color={COLORS.textPrimary} />}
                        onPress={() => handleDial(lead.mobileNumber)}
                      />
                    ) : null}
                    {canEdit ? (
                      <Button
                        label="Complete"
                        size="sm"
                        variant="success"
                        icon={<CheckCircle2 size={12} color={COLORS.white} />}
                        onPress={() => handleCompleteFollowUp(fu.id, fu.status)}
                      />
                    ) : null}
                  </View>
                </Card>
              );
            })
          )
        ) : filteredLeads.length === 0 ? (
          <Card>
            <EmptyState
              icon={<UserPlus size={24} color={COLORS.textMuted} />}
              title="No matching leads"
              description="Adjust your filters or add a new lead to start your pipeline."
              action={
                canCreate ? (
                  <Button
                    label="Create Lead"
                    size="sm"
                    accentColor={accent}
                    onPress={() => router.push('/(app)/leads/create')}
                  />
                ) : undefined
              }
            />
          </Card>
        ) : (
          filteredLeads.map((lead) => {
            const nextFu = nextFollowUpByLead.get(lead.id);
            return (
              <Card key={lead.id}>
                <Pressable
                  onPress={() => router.push(`/(app)/leads/${lead.id}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open lead ${lead.leadName}, status ${lead.status}`}
                >
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.code}>
                        {lead.code} • {lead.leadSource}
                      </Text>
                      <Text style={styles.name}>{lead.leadName}</Text>
                      {lead.companyName ? (
                        <Text style={styles.company}>{lead.companyName}</Text>
                      ) : null}
                    </View>
                    <StatusPill label={lead.status} tone={mapStatusToTone(lead.status)} />
                  </View>

                  {nextFu ? (
                    <View style={styles.fuStrip}>
                      {nextFu.bucket === 'Overdue' ? (
                        <AlertTriangle size={12} color={COLORS.dangerFg} />
                      ) : (
                        <Calendar size={12} color={COLORS.warningFg} />
                      )}
                      <Text
                        style={[
                          styles.fuStripText,
                          nextFu.bucket === 'Overdue' && { color: COLORS.dangerFg },
                        ]}
                        numberOfLines={1}
                      >
                        Next F/U: {nextFu.date}
                        {nextFu.time ? ` ${nextFu.time}` : ''}
                      </Text>
                      <StatusPill
                        label={nextFu.bucket === 'Upcoming' ? 'Pending' : nextFu.bucket}
                        tone={
                          nextFu.bucket === 'Overdue'
                            ? 'danger'
                            : nextFu.bucket === 'Due Today'
                            ? 'warning'
                            : 'info'
                        }
                        hideDot
                      />
                    </View>
                  ) : null}

                  <View style={styles.metaRow}>
                    <View style={styles.phoneWrap}>
                      <Phone size={13} color={COLORS.textMuted} />
                      <Text style={styles.metaText}>{lead.mobileNumber}</Text>
                    </View>
                    <Text style={styles.ownerText}>{lead.assignedEmployeeName}</Text>
                  </View>
                </Pressable>

                <View style={styles.quickActions}>
                  <Button
                    label="Call"
                    size="sm"
                    variant="outline"
                    icon={<Phone size={12} color={COLORS.textPrimary} />}
                    onPress={() => handleDial(lead.mobileNumber)}
                  />
                  {canEdit ? (
                    <Button
                      label="Edit"
                      size="sm"
                      variant="outline"
                      icon={<Edit3 size={12} color={COLORS.textPrimary} />}
                      onPress={() => router.push(`/(app)/leads/create?id=${lead.id}` as any)}
                    />
                  ) : null}
                  {canLogCall ? (
                    <Button
                      label="Log Call"
                      size="sm"
                      variant="ghost"
                      onPress={() => router.push(`/(app)/calls?leadId=${lead.id}` as any)}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  tabBar: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tabBtn: { flex: 1, paddingVertical: 10, paddingHorizontal: 4, alignItems: 'center' },
  tabText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  chips: { gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  code: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  company: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 1 },
  fuStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
  },
  fuStripText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  phoneWrap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  ownerText: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.sm },
});
