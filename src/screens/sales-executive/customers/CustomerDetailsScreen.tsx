import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Calendar, CheckCircle2, Edit3, FileText, Mail, MapPin, Phone, PhoneCall, Plus, Tag, UserCheck } from 'lucide-react-native';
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
import { isValidIsoDate } from '@/services/targets';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import {
  hasDuplicateCustomerFollowUp,
  isStrictHHMMTime,
  resolveCustomerBranchName,
} from '@/utils/customer';
import { getTodayIsoDate } from '@/utils/date';

type ProfileTab = 'timeline' | 'sales' | 'notes';

export const CustomerDetailsScreen: React.FC<{ customerId: string }> = ({ customerId }) => {
  const router = useRouter();
  const { user, tenant, accent, scopeOf, directReportIds, can } = usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);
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
  const customer = useCrmStore((s) => s.customers.find((c) => c.id === customerId));
  const allCalls = useCrmStore((s) => s.calls);
  const allActivities = useCrmStore((s) => s.activities);
  const allVisits = useCrmStore((s) => s.visits);
  const allTasks = useCrmStore((s) => s.tasks);
  const addCustomerNote = useCrmStore((s) => s.addCustomerNote);
  const addActivity = useCrmStore((s) => s.addActivity);
  const updateActivityStatus = useCrmStore((s) => s.updateActivityStatus);
  const reassignOwner = useCrmStore((s) => s.reassignCustomerOwner);
  const allQuotes = useSalesStore((s) => s.quotations);
  const allOrders = useSalesStore((s) => s.orders);

  const calls = useMemo(
    () =>
      filterByDataScope(allCalls, user, scopeOf('calls'), directReportIds).filter(
        (c) => c.customerId === customerId
      ),
    [allCalls, user, scopeOf, directReportIds, customerId]
  );
  const activities = useMemo(
    () =>
      filterByDataScope(allActivities, user, scopeOf('calendar'), directReportIds).filter(
        (a) => a.customerId === customerId
      ),
    [allActivities, user, scopeOf, directReportIds, customerId]
  );
  const visits = useMemo(
    () =>
      filterByDataScope(allVisits, user, scopeOf('visits'), directReportIds).filter(
        (v) => v.customerId === customerId
      ),
    [allVisits, user, scopeOf, directReportIds, customerId]
  );
  const tasks = useMemo(
    () =>
      filterByDataScope(allTasks, user, scopeOf('tasks'), directReportIds).filter(
        (t) => t.customerId === customerId
      ),
    [allTasks, user, scopeOf, directReportIds, customerId]
  );
  const quotes = useMemo(
    () =>
      filterByDataScope(allQuotes, user, scopeOf('quotations'), directReportIds).filter(
        (q) => q.customerId === customerId
      ),
    [allQuotes, user, scopeOf, directReportIds, customerId]
  );
  const orders = useMemo(
    () =>
      filterByDataScope(allOrders, user, scopeOf('sales_orders'), directReportIds).filter(
        (o) => o.customerId === customerId
      ),
    [allOrders, user, scopeOf, directReportIds, customerId]
  );

  const [tab, setTab] = useState<ProfileTab>('timeline');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDate, setFollowUpDate] = useState(getTodayIsoDate(tenant?.timezone));
  const [followUpTime, setFollowUpTime] = useState('11:00');
  const [followUpDesc, setFollowUpDesc] = useState('');
  const [savingFollowUp, setSavingFollowUp] = useState(false);

  if (!customer) {
    return (
      <View style={styles.root}>
        <AppHeader title="Customer Profile" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState title="Customer not found" description="Account unavailable in your scope." />
          </Card>
        </View>
      </View>
    );
  }

  if (!isRecordInScope(customer, user, scopeOf('customers'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Customer Record" />;
  }

  const canEdit = can('customers', 'edit');
  const canLogCall = can('calls', 'create');
  const canScheduleFollowUp = can('calendar', 'create');
  const canReassign = canEdit && scopeOf('customers') === 'direct_reports';
  const branchName = resolveCustomerBranchName(tenant?.branches, customer.branchId);

  return (
    <View style={styles.root}>
      <AppHeader
        title={customer.businessName}
        subtitle={`${customer.code} • ${customer.category}`}
        showBack
        rightAction={
          canEdit ? (
            <Button
              label="Edit"
              size="sm"
              variant="outline"
              icon={<Edit3 size={13} color={COLORS.textPrimary} />}
              onPress={() => router.push(`/(app)/customers/create?id=${customer.id}`)}
            />
          ) : undefined
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{customer.businessName}</Text>
              <Text style={styles.contact}>{customer.contactPerson}</Text>
            </View>
            <StatusPill label={customer.status} tone={mapStatusToTone(customer.status)} />
          </View>
          <View style={styles.details}>
            <View style={styles.detailRow}>
              <Phone size={14} color={COLORS.textMuted} />
              <Text style={styles.detailText}>{customer.phone}</Text>
            </View>
            {customer.email ? (
              <View style={styles.detailRow}>
                <Mail size={14} color={COLORS.textMuted} />
                <Text style={styles.detailText}>{customer.email}</Text>
              </View>
            ) : null}
            <View style={styles.detailRow}>
              <MapPin size={14} color={COLORS.textMuted} />
              <Text style={styles.detailText}>
                {customer.address ? `${customer.address}, ` : ''}
                {customer.city}
                {customer.state ? `, ${customer.state}` : ''}
              </Text>
            </View>
            {customer.taxId ? (
              <Text style={styles.owner}>GSTIN / Tax ID: {customer.taxId}</Text>
            ) : null}
            {customer.convertedFromLeadCode ? (
              <View style={styles.detailRow}>
                <UserCheck size={13} color={COLORS.successFg} />
                <Text style={[styles.detailText, { color: COLORS.successFg }]}>
                  Converted from {customer.convertedFromLeadCode}
                  {customer.leadSource ? ` • ${customer.leadSource}` : ''}
                  {customer.leadConvertedAt ? ` (${customer.leadConvertedAt})` : ''}
                </Text>
              </View>
            ) : null}
            <Text style={styles.owner}>
              Owner: {customer.assignedEmployeeName}
              {branchName ? ` • Branch: ${branchName}` : ''}
              {customer.leadSource?.trim() ? ` • Source: ${customer.leadSource.trim()}` : ''}
            </Text>
            {customer.tags.length > 0 ? (
              <View style={styles.tagRow}>
                <Tag size={12} color={COLORS.textMuted} />
                {customer.tags.map((t) => (
                  <View key={t} style={styles.tagBadge}>
                    <Text style={styles.tagText}>{t}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          <View style={styles.actionsRow}>
            <Button
              label="Call"
              size="sm"
              variant="outline"
              icon={<PhoneCall size={14} color={COLORS.textPrimary} />}
              onPress={() => Linking.openURL(`tel:${customer.phone.replace(/\s+/g, '')}`)}
            />
            {canLogCall ? (
              <Button
                label="Log Call"
                size="sm"
                variant="outline"
                onPress={() => {
                  if (!canLogCall) return;
                  router.push(`/(app)/calls?customerId=${customer.id}`);
                }}
              />
            ) : null}
            {canScheduleFollowUp ? (
              <Button
                label="Follow-up"
                size="sm"
                variant="outline"
                icon={<Calendar size={14} color={COLORS.textPrimary} />}
                onPress={() => {
                  if (!canScheduleFollowUp) return;
                  setFollowUpTitle(`Follow-up: ${customer.businessName}`);
                  setFollowUpDate(getTodayIsoDate(tenant?.timezone));
                  setFollowUpOpen(true);
                }}
              />
            ) : null}
            {canEdit ? (
              <Button
                label="Add Note"
                size="sm"
                variant="outline"
                icon={<Plus size={14} color={COLORS.textPrimary} />}
                onPress={() => {
                  if (!canEdit) return;
                  setNoteOpen(true);
                }}
              />
            ) : null}
            {can('quotations', 'create') ? (
              <Button
                label="New Quote"
                size="sm"
                accentColor={accent}
                icon={<FileText size={14} color={COLORS.white} />}
                onPress={() => router.push(`/(app)/quotations/create?customerId=${customer.id}` as any)}
              />
            ) : null}
          </View>
        </Card>

        {customer.additionalContacts && customer.additionalContacts.length > 0 ? (
          <Card>
            <CardHeader title="Additional Contacts" />
            <View style={{ gap: 8 }}>
              {customer.additionalContacts.map((cc) => (
                <View key={cc.id} style={styles.item}>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{cc.name} • {cc.designation}</Text>
                      <Text style={styles.itemDesc}>{cc.phone}{cc.email ? ` • ${cc.email}` : ''}</Text>
                    </View>
                    <Button
                      label="Call"
                      size="sm"
                      variant="outline"
                      onPress={() => Linking.openURL(`tel:${cc.phone.replace(/\s+/g, '')}`)}
                    />
                  </View>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {canReassign ? (
          <Card>
            <CardHeader title="Reassign Account Owner" />
            <View style={styles.chips}>
              {employees
                .filter((e) => e.reportingManagerId === user?.id)
                .map((emp) => {
                  const active = customer.assignedEmployeeId === emp.id;
                  return (
                    <Pressable
                      key={emp.id}
                      onPress={() => {
                        reassignOwner(customer.id, emp.id, emp.name);
                        addToast({ title: `Reassigned to ${emp.name}`, tone: 'success' });
                      }}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{emp.name}</Text>
                    </Pressable>
                  );
                })}
            </View>
          </Card>
        ) : null}

        <View style={styles.tabRow}>
          {(['timeline', 'sales', 'notes'] as ProfileTab[]).map((t) => {
            const active = tab === t;
            return (
              <Pressable
                key={t}
                onPress={() => setTab(t)}
                style={[styles.tabBtn, active && { borderBottomColor: accent, borderBottomWidth: 2 }]}
              >
                <Text style={[styles.tabText, active && { color: accent }]}>
                  {t === 'timeline'
                    ? `Timeline (${calls.length + activities.length + visits.length + tasks.length})`
                    : t === 'sales'
                      ? `Sales (${quotes.length + orders.length})`
                      : 'Notes'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'timeline' ? (
          <Card>
            <View style={{ gap: 10 }}>
              {visits.map((v) => (
                <View key={v.id} style={styles.item}>
                  <View style={styles.topRow}>
                    <Text style={styles.itemTitle}>Field Visit • {v.purpose}</Text>
                    <StatusPill label={v.status} tone={mapStatusToTone(v.status)} />
                  </View>
                  <Text style={styles.itemDesc}>{v.outcome || v.instructions || v.employeeName}</Text>
                  <Text style={styles.itemTime}>{v.plannedDate} {v.plannedTime}</Text>
                </View>
              ))}
              {tasks.map((t) => (
                <View key={t.id} style={styles.item}>
                  <View style={styles.topRow}>
                    <Text style={styles.itemTitle}>Task • {t.title}</Text>
                    <StatusPill label={t.status} tone={mapStatusToTone(t.status)} />
                  </View>
                  <Text style={styles.itemDesc}>{t.description || t.assigneeName}</Text>
                  <Text style={styles.itemTime}>Due {t.dueDate} {t.dueTime ?? ''}</Text>
                </View>
              ))}
              {calls.map((c) => (
                <View key={c.id} style={styles.item}>
                  <Text style={styles.itemTitle}>Call • {c.outcome} ({c.durationLabel})</Text>
                  <Text style={styles.itemDesc}>{c.remarks}</Text>
                  <Text style={styles.itemTime}>{c.timestamp}</Text>
                </View>
              ))}
              {activities.map((a) => {
                const isOpenFollowUp =
                  a.type === 'follow_up' &&
                  a.status !== 'Completed' &&
                  a.status !== 'Cancelled';
                return (
                  <View key={a.id} style={styles.item}>
                    <View style={styles.topRow}>
                      <Text style={styles.itemTitle}>
                        {(a.eventCategory ?? a.type).toUpperCase()} • {a.title}
                      </Text>
                      {a.type === 'follow_up' && a.status ? (
                        <StatusPill label={a.status} tone={mapStatusToTone(a.status)} hideDot />
                      ) : null}
                    </View>
                    <Text style={styles.itemDesc}>{a.description}</Text>
                    <Text style={styles.itemTime}>{a.date} {a.time ?? ''}</Text>
                    {isOpenFollowUp && canScheduleFollowUp ? (
                      <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                        <Button
                          label="Complete"
                          size="sm"
                          variant="success"
                          icon={<CheckCircle2 size={12} color={COLORS.white} />}
                          onPress={() => {
                            if (!canScheduleFollowUp) return;
                            if (a.status === 'Completed' || a.status === 'Cancelled') return;
                            const res = updateActivityStatus(
                              a.id,
                              'Completed',
                              'Completed from Customer Profile',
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
                          }}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
              {calls.length === 0 && activities.length === 0 && visits.length === 0 && tasks.length === 0 ? (
                <Text style={styles.muted}>No interactions recorded yet.</Text>
              ) : null}
            </View>
          </Card>
        ) : null}

        {tab === 'sales' ? (
          <Card>
            <View style={{ gap: 10 }}>
              {quotes.map((q) => (
                <Pressable key={q.id} onPress={() => router.push(`/(app)/quotations/${q.id}`)} style={styles.item}>
                  <View style={styles.topRow}>
                    <Text style={styles.itemTitle}>{q.quoteNumber}</Text>
                    <StatusPill label={q.status} tone={mapStatusToTone(q.status)} />
                  </View>
                  <Text style={styles.itemDesc}>Total: {formatTenantCurrency(tenant, q.grandTotal)}</Text>
                </Pressable>
              ))}
              {orders.map((o) => (
                <Pressable key={o.id} onPress={() => router.push(`/(app)/sales-orders/${o.id}`)} style={styles.item}>
                  <View style={styles.topRow}>
                    <Text style={styles.itemTitle}>{o.orderNumber}</Text>
                    <StatusPill label={o.status} tone={mapStatusToTone(o.status)} />
                  </View>
                  <Text style={styles.itemDesc}>Total: {formatTenantCurrency(tenant, o.grandTotal)}</Text>
                </Pressable>
              ))}
              {quotes.length === 0 && orders.length === 0 ? (
                <Text style={styles.muted}>No quotations or orders yet.</Text>
              ) : null}
            </View>
          </Card>
        ) : null}

        {tab === 'notes' ? (
          <Card>
            <Text style={styles.itemDesc}>{customer.notes || 'No account notes yet.'}</Text>
            {activities
              .filter((a) => a.type === 'note')
              .map((n) => (
                <View key={n.id} style={[styles.item, { marginTop: 10 }]}>
                  <Text style={styles.itemTitle}>{n.title}</Text>
                  <Text style={styles.itemDesc}>{n.description}</Text>
                  <Text style={styles.itemTime}>{n.timestamp}</Text>
                </View>
              ))}
          </Card>
        ) : null}
      </ScrollView>

      <BottomSheet visible={noteOpen} title="Add Account Note" onClose={() => setNoteOpen(false)}>
        <Input label="Note Title" value={noteTitle} onChangeText={setNoteTitle} placeholder="e.g. Sizing preference" />
        <Input label="Details" value={noteBody} onChangeText={setNoteBody} placeholder="Write note..." multiline containerStyle={{ marginTop: 12 }} />
        <Button
          label="Save Note"
          fullWidth
          accentColor={accent}
          style={{ marginTop: 18 }}
          onPress={() => {
            if (!canEdit) {
              addToast({ title: 'Permission denied', tone: 'error' });
              return;
            }
            if (!noteTitle.trim() || !user) return;
            addCustomerNote(customer.id, customer.businessName, user.id, user.name, noteTitle.trim(), noteBody.trim());
            setNoteTitle('');
            setNoteBody('');
            setNoteOpen(false);
            addToast({ title: 'Note added', tone: 'success' });
          }}
        />
      </BottomSheet>

      <BottomSheet
        visible={followUpOpen}
        title="Schedule Follow-up"
        onClose={() => {
          if (savingFollowUp) return;
          setFollowUpOpen(false);
        }}
      >
        <Input label="Title *" value={followUpTitle} onChangeText={setFollowUpTitle} />
        <Text style={[styles.muted, { fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 }]}>
          Follow-up Date *
        </Text>
        <DatePickerField
          value={followUpDate}
          onChange={setFollowUpDate}
          placeholder="Select date"
          accentColor={accent}
          allowClear={false}
          timeZone={tenant?.timezone}
          accessibilityLabel="Customer follow-up date"
        />
        <Input
          label="Time (HH:MM) *"
          value={followUpTime}
          onChangeText={setFollowUpTime}
          placeholder="e.g. 11:00"
          containerStyle={{ marginTop: 12 }}
        />
        <Input
          label="Notes"
          value={followUpDesc}
          onChangeText={setFollowUpDesc}
          multiline
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label={savingFollowUp ? 'Scheduling…' : 'Schedule Follow-up'}
          fullWidth
          accentColor={accent}
          disabled={savingFollowUp}
          style={{ marginTop: 18 }}
          onPress={() => {
            if (!canScheduleFollowUp) {
              addToast({ title: 'Permission denied', tone: 'error' });
              return;
            }
            if (!followUpTitle.trim() || !user) {
              addToast({ title: 'Follow-up title is required', tone: 'warning' });
              return;
            }
            if (!isValidIsoDate(followUpDate.trim())) {
              addToast({ title: 'Select a valid follow-up date', tone: 'error' });
              return;
            }
            if (!isStrictHHMMTime(followUpTime)) {
              addToast({ title: 'Enter a valid zero-padded time (HH:MM)', tone: 'error' });
              return;
            }
            if (
              hasDuplicateCustomerFollowUp(
                allActivities,
                customer.id,
                followUpDate,
                followUpTime,
                followUpTitle
              )
            ) {
              addToast({ title: 'Duplicate follow-up already scheduled for this time', tone: 'warning' });
              return;
            }
            setSavingFollowUp(true);
            try {
              addActivity({
                type: 'follow_up',
                eventCategory: 'Follow-up',
                targetType: 'customer',
                customerId: customer.id,
                customerName: customer.businessName,
                employeeId: user.id,
                employeeName: user.name,
                branchId: customer.branchId,
                title: followUpTitle.trim(),
                description: followUpDesc.trim() || `Follow-up scheduled for ${customer.businessName}`,
                date: followUpDate.trim(),
                time: followUpTime.trim(),
                status: 'Scheduled',
              });
              setFollowUpDesc('');
              setFollowUpOpen(false);
              addToast({ title: 'Follow-up scheduled', description: `${followUpDate} ${followUpTime}`, tone: 'success' });
            } catch {
              addToast({ title: 'Failed to schedule follow-up', tone: 'error' });
            } finally {
              setSavingFollowUp(false);
            }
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
  contact: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary, marginTop: 2 },
  details: { gap: 6, marginTop: SPACING.md },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, flex: 1 },
  owner: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600', marginTop: 2 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 4 },
  tagBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tagText: { fontSize: 10, fontWeight: '600', color: COLORS.textSecondary },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.lg },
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
  tabRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tabBtn: { flex: 1, paddingVertical: 10, alignItems: 'center' },
  tabText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textMuted },
  item: { padding: SPACING.md, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, gap: 3 },
  itemTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, flex: 1 },
  itemDesc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 18 },
  itemTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  muted: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
});
