import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  PhoneCall,
  Shield,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { TargetProgressBar } from '@/components/charts/TargetProgressBar';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import {
  DATA_SCOPE_LABELS,
  PERMISSION_MATRIX_MODULES,
  SPECIAL_CAPABILITY_META,
} from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { computeAchieved, useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import { deriveTaskStatus, getTodayIsoDate, shiftIsoDate } from '@/utils/date';

type ActivitySectionKey = 'attendance' | 'tasks' | 'visits' | 'calls';

export const EmployeeDetailsScreen: React.FC<{ employeeId: string }> = ({ employeeId }) => {
  const {
    user,
    tenant,
    accent,
    accentSoft,
    can,
    canSeeSensitive,
    hasCapability,
    scopeOf,
    directReportIds,
  } = usePermissions();

  const emp = useAuthStore((s) => s.employees.find((e) => e.id === employeeId));
  const allLeads = useCrmStore((s) => s.leads);
  const allTasks = useCrmStore((s) => s.tasks);
  const allVisits = useCrmStore((s) => s.visits);
  const allCalls = useCrmStore((s) => s.calls);
  const allAttendance = useCrmStore((s) => s.attendance);
  const allActivities = useCrmStore((s) => s.activities);
  const target = useSalesStore((s) => s.targets.find((t) => t.entityType === 'employee' && t.entityId === employeeId));
  const settings = useSalesStore((s) => s.targetSettings);

  const today = getTodayIsoDate();
  const defaultFrom = useMemo(() => shiftIsoDate(today, -30), [today]);
  const defaultTo = useMemo(() => shiftIsoDate(today, 7), [today]);

  const [activityFrom, setActivityFrom] = useState(defaultFrom);
  const [activityTo, setActivityTo] = useState(defaultTo);
  const [expanded, setExpanded] = useState<Record<ActivitySectionKey, boolean>>({
    attendance: false,
    tasks: false,
    visits: false,
    calls: false,
  });

  const toggleSection = (key: ActivitySectionKey) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const leads = useMemo(
    () => allLeads.filter((l) => l.assignedEmployeeId === employeeId),
    [allLeads, employeeId]
  );
  const tasks = useMemo(
    () => allTasks.filter((t) => t.assigneeId === employeeId),
    [allTasks, employeeId]
  );
  const visits = useMemo(
    () => allVisits.filter((v) => v.employeeId === employeeId),
    [allVisits, employeeId]
  );
  const calls = useMemo(
    () => allCalls.filter((c) => c.employeeId === employeeId),
    [allCalls, employeeId]
  );

  // Activity History filtered strictly by date range & monitorActivity capability
  const canMonitorActivity =
    user?.roleCategory === 'company_super_admin' || hasCapability('monitorActivity');

  const hasDateRangeError = Boolean(
    activityFrom.trim() && activityTo.trim() && activityFrom.trim() > activityTo.trim()
  );

  const inRange = (dateStr?: string) => {
    if (hasDateRangeError) return false;
    const d = dateStr || today;
    return (!activityFrom.trim() || d >= activityFrom.trim()) && (!activityTo.trim() || d <= activityTo.trim());
  };

  const empAttendance = useMemo(
    () =>
      canMonitorActivity
        ? allAttendance.filter((a) => a.employeeId === employeeId && inRange(a.date))
        : [],
    [canMonitorActivity, allAttendance, employeeId, activityFrom, activityTo, today]
  );
  const empTasks = useMemo(
    () =>
      canMonitorActivity
        ? tasks
            .filter((t) => inRange(t.dueDate))
            .map((t) => ({ ...t, derivedStatus: deriveTaskStatus(t, today) }))
        : [],
    [canMonitorActivity, tasks, activityFrom, activityTo, today]
  );
  const empVisits = useMemo(
    () => (canMonitorActivity ? visits.filter((v) => inRange(v.plannedDate)) : []),
    [canMonitorActivity, visits, activityFrom, activityTo, today]
  );
  const empCalls = useMemo(
    () => (canMonitorActivity ? calls.filter((c) => inRange(c.callDate ?? today)) : []),
    [canMonitorActivity, calls, activityFrom, activityTo, today]
  );
  const empMeetings = useMemo(
    () =>
      canMonitorActivity
        ? allActivities.filter(
            (a) =>
              (a.type === 'meeting' || a.eventCategory === 'Customer meeting') &&
              a.employeeId === employeeId &&
              inRange(a.date)
          )
        : [],
    [canMonitorActivity, allActivities, employeeId, activityFrom, activityTo, today]
  );

  // Role & Access summary strictly filtered by VIEWER's own permissions
  const canViewFinancePerms =
    user?.roleCategory === 'company_super_admin' || hasCapability('viewFinancialInfo');
  const canViewSalesReportPerms =
    user?.roleCategory === 'company_super_admin' || hasCapability('viewSalesReports');

  const grantedModuleEntries = useMemo(() => {
    if (!emp || !user) return [];
    return PERMISSION_MATRIX_MODULES.map((meta) => ({
      meta,
      grant: emp.permissions.modules[meta.key],
    }))
      .filter((entry) => Boolean(entry.grant && entry.grant.actions.length > 0))
      .filter(({ meta }) => {
        if (user.roleCategory === 'company_super_admin') return true;
        if (!can(meta.key, 'view')) return false;
        if (meta.key === 'reports' && !canViewSalesReportPerms && !canViewFinancePerms) {
          return false;
        }
        if (meta.isSalesOrFinance && !canViewFinancePerms && !canViewSalesReportPerms) {
          return false;
        }
        return true;
      });
  }, [emp, user, can, canViewSalesReportPerms, canViewFinancePerms]);

  const uniqueScopes = useMemo(
    () =>
      Array.from(
        new Set(
          grantedModuleEntries
            .map((g) => g.grant?.scope)
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
        )
      ),
    [grantedModuleEntries]
  );

  const grantedCapabilities = useMemo(() => {
    if (!emp || !user) return [];
    return SPECIAL_CAPABILITY_META.filter((c) => {
      if (!emp.permissions.specialCapabilities[c.key]) return false;
      if (user.roleCategory === 'company_super_admin') return true;
      if (c.key === 'viewFinancialInfo' && !canViewFinancePerms) return false;
      if (c.key === 'viewSalesReports' && !canViewSalesReportPerms) return false;
      return true;
    });
  }, [emp, user, canViewFinancePerms, canViewSalesReportPerms]);

  if (!emp) {
    return (
      <View style={styles.root}>
        <AppHeader title="Employee Profile" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState title="Employee not found" description="Unable to locate this team member." />
          </Card>
        </View>
      </View>
    );
  }

  const empScope = scopeOf('employees');
  const allowedEmployee =
    empScope === 'company' ||
    emp.id === user?.id ||
    directReportIds.includes(emp.id) ||
    (empScope === 'branch' && emp.branchId === user?.branchId);

  if (!allowedEmployee) {
    return <AccessDeniedScreen moduleName="Employee Profile" />;
  }

  const achieved = target ? computeAchieved(target, settings) : 0;
  const pct = target ? Math.round((achieved / Math.max(1, target.targetAmount)) * 100) : 0;

  const invitationTone =
    emp.invitationStatus === 'Accepted'
      ? 'success'
      : emp.invitationStatus === 'Pending Invite'
      ? 'warning'
      : emp.invitationStatus === 'Expired'
      ? 'danger'
      : 'neutral';

  const invitationSentLabel =
    emp.invitationStatus === 'Not Sent'
      ? null
      : emp.invitationSentDate ?? (emp.invitationStatus === 'Accepted' ? emp.joiningDate || null : null);

  return (
    <View style={styles.root}>
      <AppHeader title={emp.name} subtitle={`${emp.roleLabel} • ${emp.employeeCode}`} showBack />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Hero & Contact Info */}
        <Card>
          <View style={styles.hero}>
            <View style={[styles.avatar, { backgroundColor: accentSoft }]}>
              <Text style={[styles.avatarText, { color: accent }]}>{emp.avatarInitials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{emp.name}</Text>
              <Text style={styles.meta}>{emp.designation}</Text>
              <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                <StatusPill
                  label={emp.status === 'active' ? 'Active' : 'Inactive'}
                  tone={emp.status === 'active' ? 'success' : 'danger'}
                />
              </View>
            </View>
          </View>
          <View style={styles.contact}>
            <View style={styles.cRow}>
              <Phone size={14} color={COLORS.textMuted} />
              <Text style={styles.cText}>{emp.phone || 'Not provided'}</Text>
            </View>
            <View style={styles.cRow}>
              <Mail size={14} color={COLORS.textMuted} />
              <Text style={styles.cText}>{emp.email || 'Not provided'}</Text>
            </View>
            <View style={styles.cRow}>
              <MapPin size={14} color={COLORS.textMuted} />
              <Text style={styles.cText}>
                {emp.branchName ?? 'HQ'}
                {emp.storeName ? ` • ${emp.storeName}` : ''}
                {emp.address ? ` • ${emp.address}` : ''}
              </Text>
            </View>
            <Text style={styles.extraMeta}>
              Joined: {emp.joiningDate} • {emp.employmentStatus}
            </Text>
            {emp.reportingManagerName ? (
              <Text style={styles.extraMeta}>Reports to: {emp.reportingManagerName}</Text>
            ) : null}
            {emp.notes ? <Text style={styles.extraMeta}>Notes: {emp.notes}</Text> : null}
          </View>
          <Button
            label="Call Representative"
            variant="outline"
            size="sm"
            icon={<PhoneCall size={14} color={COLORS.textPrimary} />}
            style={{ marginTop: 12, alignSelf: 'flex-start' }}
            onPress={() => Linking.openURL(`tel:${emp.phone.replace(/\s+/g, '')}`)}
          />
        </Card>

        {/* A. Account Setup (read-only) */}
        <Card>
          <CardHeader
            title="Account Setup"
            subtitle="Login identity and invitation status"
            right={<KeyRound size={16} color={COLORS.textMuted} />}
          />
          <View style={styles.infoGrid}>
            <View style={styles.infoCell}>
              <Text style={styles.infoLabel}>Login Username</Text>
              <Text style={styles.infoValue}>@{emp.username}</Text>
            </View>
            <View style={styles.infoCell}>
              <Text style={styles.infoLabel}>Account Status</Text>
              <View style={{ marginTop: 4, alignSelf: 'flex-start' }}>
                <StatusPill
                  label={emp.status === 'active' ? 'Active' : 'Inactive'}
                  tone={emp.status === 'active' ? 'success' : 'danger'}
                />
              </View>
            </View>
            <View style={styles.infoCell}>
              <Text style={styles.infoLabel}>Invitation Status</Text>
              <View style={{ marginTop: 4, alignSelf: 'flex-start' }}>
                <StatusPill label={emp.invitationStatus} tone={invitationTone} />
              </View>
            </View>
            {invitationSentLabel ? (
              <View style={styles.infoCell}>
                <Text style={styles.infoLabel}>Invitation Sent</Text>
                <Text style={styles.infoValue}>{invitationSentLabel}</Text>
              </View>
            ) : null}
          </View>
        </Card>

        {/* Monthly Target Progress (preserved Mobile strength) */}
        {target ? (
          <Card>
            <CardHeader title="Monthly Target Progress" />
            <TargetProgressBar
              label={`Goal: ${canSeeSensitive('revenue') ? formatTenantCurrency(tenant, target.targetAmount) : 'Restricted'}`}
              rightText={canSeeSensitive('revenue') ? `${formatTenantCurrency(tenant, achieved)} (${pct}%)` : `${pct}%`}
              percent={pct}
              color={accent}
            />
          </Card>
        ) : null}

        {/* Existing Mobile Activity Snapshot */}
        <Card>
          <CardHeader title="Activity Snapshot" subtitle="All-time assigned summary" />
          <View style={styles.grid}>
            <View style={styles.box}>
              <Text style={styles.bVal}>{leads.length}</Text>
              <Text style={styles.bLab}>Leads</Text>
            </View>
            <View style={styles.box}>
              <Text style={styles.bVal}>{calls.length}</Text>
              <Text style={styles.bLab}>Calls</Text>
            </View>
            <View style={styles.box}>
              <Text style={styles.bVal}>{visits.length}</Text>
              <Text style={styles.bLab}>Visits</Text>
            </View>
            <View style={styles.box}>
              <Text style={styles.bVal}>
                {tasks.filter((t) => t.status === 'Completed').length}/{tasks.length}
              </Text>
              <Text style={styles.bLab}>Tasks Done</Text>
            </View>
          </View>
        </Card>

        {/* B. Role & Access (read-only, strictly filtered by viewer's permissions) */}
        <Card>
          <CardHeader
            title="Role & Access"
            subtitle="Visible modules & scopes within your authority"
            right={<Shield size={16} color={COLORS.textMuted} />}
          />
          <View style={styles.infoGrid}>
            <View style={styles.infoCell}>
              <Text style={styles.infoLabel}>Assigned Role</Text>
              <Text style={styles.infoValue}>{emp.roleLabel}</Text>
            </View>
            <View style={styles.infoCell}>
              <Text style={styles.infoLabel}>Authorized Modules</Text>
              <Text style={styles.infoValue}>{grantedModuleEntries.length}</Text>
            </View>
            <View style={[styles.infoCell, { width: '100%' }]}>
              <Text style={styles.infoLabel}>Data Scopes</Text>
              <Text style={styles.infoValue}>
                {uniqueScopes.length > 0
                  ? uniqueScopes.map((s) => DATA_SCOPE_LABELS[s]).join(', ')
                  : 'Own Records'}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 12, gap: 6 }}>
            <Text style={styles.subHeading}>Accessible Modules</Text>
            {grantedModuleEntries.length === 0 ? (
              <Text style={styles.mutedText}>No visible module permissions for your role.</Text>
            ) : (
              grantedModuleEntries.map(({ meta, grant }) => (
                <View key={meta.key} style={styles.modRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modName}>{meta.label}</Text>
                    <Text style={styles.modActions}>
                      Actions: {grant?.actions.join(', ')}
                    </Text>
                  </View>
                  <StatusPill
                    label={DATA_SCOPE_LABELS[grant?.scope ?? 'own']}
                    tone="neutral"
                    hideDot
                  />
                </View>
              ))
            )}
          </View>

          {grantedCapabilities.length > 0 ? (
            <View style={{ marginTop: 12, gap: 6 }}>
              <Text style={styles.subHeading}>Special Capabilities</Text>
              <View style={styles.capWrap}>
                {grantedCapabilities.map((cap) => (
                  <StatusPill key={cap.key} label={cap.label} tone="info" hideDot />
                ))}
              </View>
            </View>
          ) : null}
        </Card>

        {/* C. Activity History (permission-gated + date range + expandable lists) */}
        <Card>
          <CardHeader
            title="Activity History"
            subtitle="Date-filtered work & field interactions"
          />
          {!canMonitorActivity ? (
            <View style={styles.lockedRow}>
              <Lock size={15} color={COLORS.textMuted} />
              <Text style={styles.mutedText}>
                Your role does not have permission to monitor employee activity history.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              <View style={styles.dateRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.dateLabel}>Date From</Text>
                  <DatePickerField
                    value={activityFrom}
                    onChange={(iso) => {
                      if (iso && activityTo && iso > activityTo) return;
                      setActivityFrom(iso);
                    }}
                    placeholder="Select start"
                    maxDate={activityTo || undefined}
                    timeZone={tenant?.timezone}
                    accentColor={accent}
                    accessibilityLabel="Date From"
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.dateLabel}>Date To</Text>
                  <DatePickerField
                    value={activityTo}
                    onChange={(iso) => {
                      if (iso && activityFrom && iso < activityFrom) return;
                      setActivityTo(iso);
                    }}
                    placeholder="Select end"
                    minDate={activityFrom || undefined}
                    timeZone={tenant?.timezone}
                    accentColor={accent}
                    accessibilityLabel="Date To"
                  />
                </View>
              </View>
              {hasDateRangeError ? (
                <Text style={{ fontSize: 11, color: COLORS.dangerFg, fontWeight: '600' }}>
                  Date From cannot be later than Date To.
                </Text>
              ) : null}
              <Button
                label="Reset Date Range"
                size="sm"
                variant="outline"
                style={{ alignSelf: 'flex-start' }}
                onPress={() => {
                  setActivityFrom(defaultFrom);
                  setActivityTo(defaultTo);
                }}
              />

              {/* 5 permission-gated count KPI tiles */}
              <View style={styles.kpiWrap}>
                {can('attendance', 'view') ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.bVal}>{empAttendance.length}</Text>
                    <Text style={styles.bLab}>Attendance</Text>
                  </View>
                ) : null}
                {can('tasks', 'view') ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.bVal}>{empTasks.length}</Text>
                    <Text style={styles.bLab}>Tasks</Text>
                  </View>
                ) : null}
                {can('visits', 'view') ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.bVal}>{empVisits.length}</Text>
                    <Text style={styles.bLab}>Field Visits</Text>
                  </View>
                ) : null}
                {can('calls', 'view') ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.bVal}>{empCalls.length}</Text>
                    <Text style={styles.bLab}>Calls</Text>
                  </View>
                ) : null}
                {can('calendar', 'view') ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.bVal}>{empMeetings.length}</Text>
                    <Text style={styles.bLab}>Meetings</Text>
                  </View>
                ) : null}
              </View>

              {/* Expandable 1: Attendance Records */}
              {can('attendance', 'view') ? (
                <View style={styles.accordion}>
                  <Pressable onPress={() => toggleSection('attendance')} style={styles.accordionHead}>
                    <Text style={styles.accordionTitle}>Attendance Records ({empAttendance.length})</Text>
                    {expanded.attendance ? (
                      <ChevronUp size={16} color={COLORS.textMuted} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.textMuted} />
                    )}
                  </Pressable>
                  {expanded.attendance ? (
                    <View style={styles.accordionBody}>
                      {empAttendance.length === 0 ? (
                        <Text style={styles.mutedText}>No attendance records in selected date range.</Text>
                      ) : (
                        empAttendance.map((a) => (
                          <View key={a.id} style={styles.itemCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemTitle}>
                                {a.date} • {a.checkInTime} → {a.checkOutTime ?? 'Active'}
                              </Text>
                              <Text style={styles.itemSub}>
                                {a.branchName} • {a.locationStatus}
                              </Text>
                            </View>
                            <StatusPill label={a.status} tone={mapStatusToTone(a.status)} hideDot />
                          </View>
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Expandable 2: Assigned Tasks (using deriveTaskStatus) */}
              {can('tasks', 'view') ? (
                <View style={styles.accordion}>
                  <Pressable onPress={() => toggleSection('tasks')} style={styles.accordionHead}>
                    <Text style={styles.accordionTitle}>Assigned Tasks ({empTasks.length})</Text>
                    {expanded.tasks ? (
                      <ChevronUp size={16} color={COLORS.textMuted} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.textMuted} />
                    )}
                  </Pressable>
                  {expanded.tasks ? (
                    <View style={styles.accordionBody}>
                      {empTasks.length === 0 ? (
                        <Text style={styles.mutedText}>No assigned tasks in selected date range.</Text>
                      ) : (
                        empTasks.map((t) => (
                          <View key={t.id} style={styles.itemCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemTitle}>{t.title}</Text>
                              <Text style={styles.itemSub}>
                                Due {t.dueDate} {t.dueTime} • {t.priority}
                              </Text>
                            </View>
                            <StatusPill
                              label={t.derivedStatus}
                              tone={
                                t.derivedStatus === 'Overdue'
                                  ? 'danger'
                                  : t.derivedStatus === 'Completed'
                                  ? 'success'
                                  : 'info'
                              }
                              hideDot
                            />
                          </View>
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Expandable 3: Field Visits */}
              {can('visits', 'view') ? (
                <View style={styles.accordion}>
                  <Pressable onPress={() => toggleSection('visits')} style={styles.accordionHead}>
                    <Text style={styles.accordionTitle}>Field Visits ({empVisits.length})</Text>
                    {expanded.visits ? (
                      <ChevronUp size={16} color={COLORS.textMuted} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.textMuted} />
                    )}
                  </Pressable>
                  {expanded.visits ? (
                    <View style={styles.accordionBody}>
                      {empVisits.length === 0 ? (
                        <Text style={styles.mutedText}>No field visits in selected date range.</Text>
                      ) : (
                        empVisits.map((v) => (
                          <View key={v.id} style={styles.itemCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemTitle}>
                                {v.customerName} — {v.purpose}
                              </Text>
                              <Text style={styles.itemSub}>
                                {v.plannedDate} {v.plannedTime}
                                {v.outcome ? ` • ${v.outcome}` : ''}
                              </Text>
                            </View>
                            <StatusPill label={v.status} tone={mapStatusToTone(v.status)} hideDot />
                          </View>
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Expandable 4: Logged Calls */}
              {can('calls', 'view') ? (
                <View style={styles.accordion}>
                  <Pressable onPress={() => toggleSection('calls')} style={styles.accordionHead}>
                    <Text style={styles.accordionTitle}>Logged Calls ({empCalls.length})</Text>
                    {expanded.calls ? (
                      <ChevronUp size={16} color={COLORS.textMuted} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.textMuted} />
                    )}
                  </Pressable>
                  {expanded.calls ? (
                    <View style={styles.accordionBody}>
                      {empCalls.length === 0 ? (
                        <Text style={styles.mutedText}>No call logs in selected date range.</Text>
                      ) : (
                        empCalls.map((c) => (
                          <View key={c.id} style={styles.itemCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemTitle}>
                                {c.customerName || c.leadName} ({c.durationLabel})
                              </Text>
                              <Text style={styles.itemSub}>
                                {c.callDate ?? today} • {c.remarks}
                              </Text>
                            </View>
                            <StatusPill
                              label={c.outcome}
                              tone={c.outcome === 'Connected' ? 'success' : 'warning'}
                              hideDot
                            />
                          </View>
                        ))
                      )}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 36 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 54, height: 54, borderRadius: RADIUS.full, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: FONT_SIZE.lg, fontWeight: '800' },
  name: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.textPrimary },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  contact: { gap: 6, marginTop: SPACING.md },
  cRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, flex: 1 },
  extraMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  grid: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, padding: 10, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, alignItems: 'center' },
  bVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  bLab: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600', marginTop: 2, textAlign: 'center' },
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  infoCell: {
    width: '48%',
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  infoLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted, textTransform: 'uppercase' },
  infoValue: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, marginTop: 3 },
  subHeading: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  modRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surface,
  },
  modName: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  modActions: { fontSize: 10, color: COLORS.textSecondary, marginTop: 2, textTransform: 'capitalize' },
  capWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  lockedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  mutedText: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, flex: 1 },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateLabel: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading },
  kpiWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: {
    minWidth: '30%',
    flexGrow: 1,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
  },
  accordion: {
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  accordionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.surfaceSubtle,
  },
  accordionTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  accordionBody: { padding: 10, gap: 8 },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surface,
  },
  itemTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  itemSub: { fontSize: 10, color: COLORS.textSecondary, marginTop: 2 },
});
