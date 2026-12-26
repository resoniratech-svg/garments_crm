import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, Check, Eye, Plus, Search, X } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { LeaveDayMode, LeaveRecord, LeaveStatus, LeaveType, TaskRecord } from '@/types/erp';
import { resolveSafeTimeZone } from '@/utils/attendance';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';
import {
  calculateLeaveDays,
  filterSameTenantColleagues,
  getConflictingTasksForLeave,
  getLeaveBalanceWithFallback,
  isValidLeaveIsoDate,
  matchesLeaveTypeFilter,
} from '@/utils/leaves';

const LEAVE_TYPES: LeaveType[] = ['Casual', 'Sick', 'Earned', 'Unpaid', 'Other'];
const TYPE_FILTERS = ['All', 'Casual', 'Sick', 'Earned', 'Unpaid', 'Other'] as const;
const STATUS_FILTERS: Array<'All' | LeaveStatus> = ['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'];
const DAY_MODES: LeaveDayMode[] = ['Full Day', 'First Half', 'Second Half'];
type ScopeTab = 'mine' | 'approvals' | 'all';

type TaskChoice = {
  action: 'keep' | 'reschedule' | 'reassign';
  newDueDate?: string;
  newAssigneeId?: string;
};

interface LeaveRequestsScreenProps {
  initialReviewLeaveId?: string;
}

export const LeaveRequestsScreen: React.FC<LeaveRequestsScreenProps> = ({
  initialReviewLeaveId,
}) => {
  const handledInitialReviewRef = useRef<string | null>(null);
  const { user, tenant, scopeOf, directReportIds, isManager, can, accent } = usePermissions();
  const tenantTimeZone = resolveSafeTimeZone(tenant?.timezone);
  const activeTenantId = tenant?.id ?? '';
  const leaveScope = scopeOf('leaves');
  const canCreateLeaves =
    (can('leaves', 'create') || can('leaves', 'manage')) &&
    user?.status === 'active' &&
    user?.roleCategory !== 'company_super_admin';
  const canApproveLeaves = can('leaves', 'approve') || can('leaves', 'manage');
  const showTeamTabs = leaveScope !== 'own';

  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allLeaves = useCrmStore((s) => s.leaves);
  const allTasks = useCrmStore((s) => s.tasks);
  const balances = useCrmStore((s) => s.leaveBalances);
  const applyLeave = useCrmStore((s) => s.applyLeave);
  const reviewLeave = useCrmStore((s) => s.reviewLeave);
  const cancelLeave = useCrmStore((s) => s.cancelLeave);

  const [scopeTab, setScopeTab] = useState<ScopeTab>(
    canApproveLeaves && showTeamTabs ? 'approvals' : 'mine'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | LeaveStatus>('All');
  const [typeFilter, setTypeFilter] = useState<string>('All');

  // Apply modal
  const [open, setOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>('Casual');
  const [customLeaveType, setCustomLeaveType] = useState('');
  const [dayMode, setDayMode] = useState<LeaveDayMode>('Full Day');
  const [fromDate, setFromDate] = useState(() => getTodayIsoDate(tenantTimeZone));
  const [toDate, setToDate] = useState(() => getTodayIsoDate(tenantTimeZone));
  const [reason, setReason] = useState('');
  const [handover, setHandover] = useState('');
  const [formError, setFormError] = useState('');

  // Details sheet
  const [detailsTarget, setDetailsTarget] = useState<LeaveRecord | null>(null);

  // Cancel confirm dialog
  const [cancelTarget, setCancelTarget] = useState<LeaveRecord | null>(null);

  // Manager Review Sheet (with remarks + overlapping task resolution)
  const [reviewTarget, setReviewTarget] = useState<LeaveRecord | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'Approved' | 'Rejected'>('Approved');
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [taskChoices, setTaskChoices] = useState<Record<string, TaskChoice>>({});

  // UI double-tap / submission guard
  const [submitting, setSubmitting] = useState<'apply' | 'review' | 'cancel' | null>(null);

  // Reset tenant-specific local UI state ONLY when the active tenant identity actually changes
  const prevTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current === activeTenantId) return;
    prevTenantIdRef.current = activeTenantId;
    const tenantToday = getTodayIsoDate(resolveSafeTimeZone(tenant?.timezone));
    handledInitialReviewRef.current = null;
    setScopeTab(canApproveLeaves && showTeamTabs ? 'approvals' : 'mine');
    setSearchQuery('');
    setStatusFilter('All');
    setTypeFilter('All');
    setOpen(false);
    setLeaveType('Casual');
    setCustomLeaveType('');
    setDayMode('Full Day');
    setFromDate(tenantToday);
    setToDate(tenantToday);
    setReason('');
    setHandover('');
    setFormError('');
    setDetailsTarget(null);
    setCancelTarget(null);
    setReviewTarget(null);
    setReviewDecision('Approved');
    setReviewRemarks('');
    setReviewError('');
    setTaskChoices({});
    setSubmitting(null);
  }, [activeTenantId, tenant?.timezone, canApproveLeaves, showTeamTabs]);

  const activeEmployeeIds = useMemo(
    () => employees.filter((e) => e.status === 'active').map((e) => e.id),
    [employees]
  );

  const actor: TaskActionActor = useMemo(
    () => ({ user, directReportIds, tenant, activeEmployeeIds }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );

  const effectiveTab: ScopeTab = useMemo(() => {
    if (!showTeamTabs) return 'mine';
    if (scopeTab === 'approvals' && !canApproveLeaves) return 'mine';
    return scopeTab;
  }, [showTeamTabs, scopeTab, canApproveLeaves]);

  const myBal = useMemo(
    () => (user ? getLeaveBalanceWithFallback(balances, user.id) : null),
    [balances, user]
  );

  const scoped = useMemo(
    () => filterByDataScope(allLeaves, user, leaveScope, directReportIds),
    [allLeaves, user, leaveScope, directReportIds]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      canApproveLeaves && showTeamTabs
        ? scoped.filter((lv) => lv.status === 'Pending' && lv.employeeId !== user?.id).length
        : 0,
    [canApproveLeaves, showTeamTabs, scoped, user]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scoped.filter((lv) => {
      if (effectiveTab === 'mine' && lv.employeeId !== user?.id) return false;
      if (effectiveTab === 'approvals' && !(lv.status === 'Pending' && lv.employeeId !== user?.id)) {
        return false;
      }
      if (statusFilter !== 'All' && lv.status !== statusFilter) return false;
      if (!matchesLeaveTypeFilter(lv.leaveType, typeFilter)) return false;
      if (q) {
        const hay = `${lv.employeeName} ${lv.reason} ${lv.leaveType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scoped, effectiveTab, statusFilter, typeFilter, searchQuery, user]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || statusFilter !== 'All' || typeFilter !== 'All'
  );

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('All');
    setTypeFilter('All');
  };

  const resetApplyForm = () => {
    const today = getTodayIsoDate(tenantTimeZone);
    setLeaveType('Casual');
    setCustomLeaveType('');
    setDayMode('Full Day');
    setFromDate(today);
    setToDate(today);
    setReason('');
    setHandover('');
    setFormError('');
  };

  const openApplySheet = () => {
    resetApplyForm();
    setOpen(true);
  };

  const closeApplySheet = () => {
    setOpen(false);
    resetApplyForm();
  };

  const handleFromDateChange = (nextFrom: string) => {
    setFromDate(nextFrom);
    if (dayMode !== 'Full Day' || !toDate || toDate < nextFrom) {
      setToDate(nextFrom);
    }
    if (formError) setFormError('');
  };

  const handleDayModeChange = (nextMode: LeaveDayMode) => {
    setDayMode(nextMode);
    if (nextMode !== 'Full Day') {
      setToDate(fromDate);
    }
    if (formError) setFormError('');
  };

  const requestedDays = useMemo(() => {
    const effectiveTo = dayMode === 'Full Day' ? toDate : fromDate;
    return calculateLeaveDays(fromDate, effectiveTo, dayMode);
  }, [fromDate, toDate, dayMode]);

  const balanceWarning = useMemo(() => {
    if (!myBal || requestedDays === null || requestedDays <= 0) return null;
    if (leaveType === 'Casual' && requestedDays > myBal.casualTotal - myBal.casualUsed) {
      return `Exceeds available Casual balance (${Math.max(0, myBal.casualTotal - myBal.casualUsed)}d left).`;
    }
    if (leaveType === 'Sick' && requestedDays > myBal.sickTotal - myBal.sickUsed) {
      return `Exceeds available Sick balance (${Math.max(0, myBal.sickTotal - myBal.sickUsed)}d left).`;
    }
    if (leaveType === 'Earned' && requestedDays > myBal.earnedTotal - myBal.earnedUsed) {
      return `Exceeds available Earned balance (${Math.max(0, myBal.earnedTotal - myBal.earnedUsed)}d left).`;
    }
    return null;
  }, [myBal, leaveType, requestedDays]);

  const conflictingTasksForApply = useMemo(() => {
    if (!user) return [];
    const effectiveTo = dayMode === 'Full Day' ? toDate : fromDate;
    return getConflictingTasksForLeave(allTasks, user.id, fromDate, effectiveTo);
  }, [allTasks, user, fromDate, toDate, dayMode]);

  const conflictingTasksForReview = useMemo<TaskRecord[]>(() => {
    if (!reviewTarget) return [];
    return getConflictingTasksForLeave(
      allTasks,
      reviewTarget.employeeId,
      reviewTarget.fromDate,
      reviewTarget.toDate
    );
  }, [allTasks, reviewTarget]);

  const colleagueOptions = useMemo(
    () =>
      filterSameTenantColleagues(
        employees,
        user,
        activeTenantId,
        reviewTarget?.employeeId,
        leaveScope,
        directReportIds
      ),
    [employees, user, activeTenantId, reviewTarget?.employeeId, leaveScope, directReportIds]
  );

  const openReview = (lv: LeaveRecord, decision: 'Approved' | 'Rejected') => {
    setReviewTarget(lv);
    setReviewDecision(decision);
    setReviewRemarks('');
    setReviewError('');
    const fallbackNextDate = shiftIsoDate(lv.toDate, 1);
    const defaultColleague = filterSameTenantColleagues(
      employees,
      user,
      activeTenantId,
      lv.employeeId,
      leaveScope,
      directReportIds
    )[0]?.id;

    const init: Record<string, TaskChoice> = {};
    getConflictingTasksForLeave(allTasks, lv.employeeId, lv.fromDate, lv.toDate).forEach((t) => {
      init[t.id] = {
        action: 'reschedule',
        newDueDate: fallbackNextDate,
        newAssigneeId: defaultColleague,
      };
    });
    setTaskChoices(init);
  };

  useEffect(() => {
    if (!initialReviewLeaveId || handledInitialReviewRef.current === initialReviewLeaveId) {
      return;
    }
    const target = scoped.find((lv) => lv.id === initialReviewLeaveId);
    if (!target || !user) return;
    handledInitialReviewRef.current = initialReviewLeaveId;
    if (
      !canApproveLeaves ||
      !showTeamTabs ||
      target.status !== 'Pending' ||
      target.employeeId === user.id ||
      !isRecordInScope(target, user, leaveScope, directReportIds)
    ) {
      return;
    }
    setScopeTab('approvals');
    openReview(target, 'Approved');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReviewLeaveId, scoped, user, canApproveLeaves, showTeamTabs, leaveScope, directReportIds]);

  const handleApply = () => {
    if (!user || submitting) return;
    if (!canCreateLeaves) {
      setFormError('Your role cannot submit leave requests.');
      return;
    }
    const effectiveTo = dayMode === 'Full Day' ? toDate : fromDate;
    if (!isValidLeaveIsoDate(fromDate) || !isValidLeaveIsoDate(effectiveTo)) {
      setFormError('Please select valid calendar dates.');
      return;
    }
    if (effectiveTo < fromDate) {
      setFormError('To Date cannot be earlier than From Date.');
      return;
    }
    const finalType = leaveType === 'Other' ? customLeaveType.trim() : leaveType;
    if (!finalType) {
      setFormError('Please enter a custom leave type.');
      return;
    }
    if (!reason.trim()) {
      setFormError('Please enter a reason for leave.');
      return;
    }

    setSubmitting('apply');
    try {
      const res = applyLeave(
        {
          tenantId: tenant?.id ?? 'alpha',
          employeeId: user.id,
          employeeName: user.name,
          reportingManagerId: user.reportingManagerId,
          branchId: user.branchId,
          leaveType: finalType,
          dayMode,
          fromDate,
          toDate: effectiveTo,
          reason: reason.trim(),
          handoverNote: handover.trim() || undefined,
        },
        actor
      );
      if (!res.ok) {
        setFormError(res.error ?? 'Could not submit leave request.');
        return;
      }
      closeApplySheet();
      addToast({
        title: 'Leave request submitted',
        description: `${res.leave?.daysCount ?? requestedDays ?? 0} day(s) sent for manager approval.`,
        tone: 'success',
      });
    } finally {
      setSubmitting(null);
    }
  };

  const handleConfirmReview = () => {
    if (!reviewTarget || !user || submitting) return;
    if (!scoped.some((l) => l.id === reviewTarget.id)) {
      setReviewTarget(null);
      setReviewError('');
      addToast({
        title: 'Leave request unavailable',
        description: 'This request is no longer available in the active workspace.',
        tone: 'warning',
      });
      return;
    }
    if (reviewDecision === 'Rejected' && !reviewRemarks.trim()) {
      setReviewError('Rejection remarks are required.');
      return;
    }
    setReviewError('');

    const adjustments =
      reviewDecision === 'Approved'
        ? conflictingTasksForReview.map((t) => {
            const cfg = taskChoices[t.id] ?? {
              action: 'reschedule' as const,
              newDueDate: shiftIsoDate(reviewTarget.toDate, 1),
            };
            const targetEmp =
              cfg.action === 'reassign' && cfg.newAssigneeId
                ? colleagueOptions.find((e) => e.id === cfg.newAssigneeId)
                : undefined;
            return {
              taskId: t.id,
              action: cfg.action,
              newDueDate: cfg.action === 'reschedule' ? cfg.newDueDate : undefined,
              newAssigneeId: cfg.action === 'reassign' ? targetEmp?.id : undefined,
              newAssigneeName: cfg.action === 'reassign' ? targetEmp?.name : undefined,
            };
          })
        : undefined;

    setSubmitting('review');
    try {
      const res = reviewLeave(
        reviewTarget.id,
        reviewDecision,
        actor,
        reviewRemarks.trim() || undefined,
        adjustments
      );
      if (!res.ok) {
        setReviewError(res.error ?? 'Unable to complete review.');
        return;
      }
      if (detailsTarget?.id === res.leave?.id && res.leave) {
        setDetailsTarget(res.leave);
      }
      setReviewTarget(null);
      setReviewRemarks('');
      setReviewError('');
      addToast({
        title: `Leave ${reviewDecision.toLowerCase()}`,
        description:
          reviewDecision === 'Approved' && (res.leave?.rescheduledTaskIds?.length ?? 0) > 0
            ? `Updated ${res.leave?.rescheduledTaskIds?.length} conflicting task(s).`
            : undefined,
        tone: reviewDecision === 'Approved' ? 'success' : 'warning',
      });
    } finally {
      setSubmitting(null);
    }
  };

  const handleConfirmCancel = () => {
    if (!cancelTarget || submitting) return;
    if (!scoped.some((l) => l.id === cancelTarget.id)) {
      setCancelTarget(null);
      addToast({
        title: 'Leave request unavailable',
        description: 'This request is no longer available in the active workspace.',
        tone: 'warning',
      });
      return;
    }
    const wasApproved = cancelTarget.status === 'Approved';
    setSubmitting('cancel');
    try {
      const res = cancelLeave(cancelTarget.id, actor);
      setCancelTarget(null);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Unable to cancel leave', tone: 'error' });
        return;
      }
      if (detailsTarget?.id === res.leave?.id && res.leave) {
        setDetailsTarget(res.leave);
      }
      addToast({
        title: 'Leave cancelled',
        description: wasApproved ? 'Approved leave balance has been refunded.' : undefined,
        tone: 'info',
      });
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isManager ? 'Leaves & Approvals' : 'Leave Management'}
        subtitle="Balances, requests & approvals"
        showBack
        rightAction={
          canCreateLeaves ? (
            <Button
              label="Apply"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={openApplySheet}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {myBal ? (
          <Card>
            <CardHeader title="My Leave Balances" />
            <View style={styles.balRow}>
              <View style={styles.balBox}>
                <Text style={styles.balLabel}>Casual</Text>
                <Text style={styles.balVal}>
                  {Math.max(0, myBal.casualTotal - myBal.casualUsed)}/{myBal.casualTotal}
                </Text>
              </View>
              <View style={styles.balBox}>
                <Text style={styles.balLabel}>Sick</Text>
                <Text style={styles.balVal}>
                  {Math.max(0, myBal.sickTotal - myBal.sickUsed)}/{myBal.sickTotal}
                </Text>
              </View>
              <View style={styles.balBox}>
                <Text style={styles.balLabel}>Earned</Text>
                <Text style={styles.balVal}>
                  {Math.max(0, myBal.earnedTotal - myBal.earnedUsed)}/{myBal.earnedTotal}
                </Text>
              </View>
            </View>
          </Card>
        ) : null}

        {/* Scope tabs — Sales Executive sees My Leaves only */}
        {showTeamTabs ? (
          <View style={styles.tabBar}>
            {(canApproveLeaves
              ? ([
                  { id: 'approvals', label: `Team Approvals (${pendingApprovalsCount})` },
                  { id: 'mine', label: 'My Leaves' },
                  { id: 'all', label: 'All Requests' },
                ] as const)
              : ([
                  { id: 'mine', label: 'My Leaves' },
                  { id: 'all', label: 'All Requests' },
                ] as const)
            ).map((tab) => {
              const active = effectiveTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setScopeTab(tab.id)}
                  style={[styles.tabBtn, active && { backgroundColor: accent }]}
                >
                  <Text
                    style={[styles.tabText, active && { color: COLORS.white }]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* Search */}
        <Input
          placeholder="Search employee, leave type, reason..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Status & Leave Type filters + Reset */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <Pressable
                key={st}
                onPress={() => setStatusFilter(st)}
                style={[styles.smallChip, active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{st}</Text>
              </Pressable>
            );
          })}
          {TYPE_FILTERS.map((t) => {
            const active = typeFilter === t;
            return (
              <Pressable
                key={t}
                onPress={() => setTypeFilter(active ? 'All' : t)}
                style={[styles.smallChip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{t}</Text>
              </Pressable>
            );
          })}
          {hasActiveFilters ? (
            <Pressable onPress={resetFilters} style={styles.resetChip}>
              <Text style={styles.resetChipText}>Reset Filters</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              title="No leave requests"
              description={
                effectiveTab === 'approvals'
                  ? 'No pending leave approvals in your scope.'
                  : 'No requests match the selected tab and filters.'
              }
            />
          </Card>
        ) : (
          filtered.map((lv) => {
            const canReviewThis =
              canApproveLeaves &&
              user &&
              lv.status === 'Pending' &&
              lv.employeeId !== user.id &&
              isRecordInScope(lv, user, leaveScope, directReportIds);
            const canCancelThis =
              user &&
              (lv.status === 'Pending' || lv.status === 'Approved') &&
              (lv.employeeId === user.id ||
                (canApproveLeaves && isRecordInScope(lv, user, leaveScope, directReportIds)));
            const cardConflicts = getConflictingTasksForLeave(
              allTasks,
              lv.employeeId,
              lv.fromDate,
              lv.toDate
            );

            return (
              <Card key={lv.id}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{lv.employeeName}</Text>
                    <Text style={styles.meta}>
                      {lv.leaveType} • {lv.dayMode} ({lv.daysCount}d) • {lv.fromDate}
                      {lv.toDate !== lv.fromDate ? ` → ${lv.toDate}` : ''}
                    </Text>
                  </View>
                  <StatusPill label={lv.status} tone={mapStatusToTone(lv.status)} />
                </View>
                <Text style={styles.reason}>{lv.reason}</Text>
                {lv.handoverNote ? <Text style={styles.meta}>Handover: {lv.handoverNote}</Text> : null}
                {lv.reviewRemarks ? (
                  <Text style={styles.meta}>Review remarks: {lv.reviewRemarks}</Text>
                ) : null}
                {cardConflicts.length > 0 ? (
                  <View style={styles.conflictPill}>
                    <AlertTriangle size={12} color={COLORS.warningFg} />
                    <Text style={styles.conflictPillText}>
                      {cardConflicts.length} conflicting task{cardConflicts.length === 1 ? '' : 's'}
                    </Text>
                  </View>
                ) : lv.rescheduledTaskIds && lv.rescheduledTaskIds.length > 0 ? (
                  <Text style={[styles.meta, { color: COLORS.infoFg }]}>
                    Adjusted {lv.rescheduledTaskIds.length} overlapping task(s)
                  </Text>
                ) : null}

                <View style={styles.btnRow}>
                  <Button
                    label="Details"
                    size="sm"
                    variant="outline"
                    icon={<Eye size={13} color={COLORS.textPrimary} />}
                    onPress={() => setDetailsTarget(lv)}
                  />
                  {canReviewThis ? (
                    <>
                      <Button
                        label="Approve"
                        size="sm"
                        variant="success"
                        icon={<Check size={14} color={COLORS.white} />}
                        onPress={() => openReview(lv, 'Approved')}
                      />
                      <Button
                        label="Reject"
                        size="sm"
                        variant="danger"
                        icon={<X size={14} color={COLORS.white} />}
                        onPress={() => openReview(lv, 'Rejected')}
                      />
                    </>
                  ) : canCancelThis ? (
                    <Button
                      label="Cancel Leave"
                      size="sm"
                      variant="outline"
                      onPress={() => setCancelTarget(lv)}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Apply Leave Sheet */}
      <BottomSheet visible={open} title="Apply for Leave" onClose={closeApplySheet}>
        {formError ? <Text style={styles.error}>{formError}</Text> : null}
        <Text style={styles.label}>Leave Type</Text>
        <View style={styles.chips}>
          {LEAVE_TYPES.map((t) => (
            <Pressable
              key={t}
              onPress={() => {
                setLeaveType(t);
                if (t !== 'Other') setCustomLeaveType('');
                if (formError) setFormError('');
              }}
              style={[styles.chip, leaveType === t && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, leaveType === t && { color: COLORS.white }]}>{t}</Text>
            </Pressable>
          ))}
        </View>
        {leaveType === 'Other' ? (
          <Input
            label="Custom Leave Type *"
            value={customLeaveType}
            onChangeText={(val) => {
              setCustomLeaveType(val);
              if (formError) setFormError('');
            }}
            placeholder="e.g. Marriage Leave, Bereavement"
            containerStyle={{ marginTop: 10 }}
          />
        ) : null}

        <Text style={styles.label}>Day Mode</Text>
        <View style={styles.chips}>
          {DAY_MODES.map((m) => (
            <Pressable
              key={m}
              onPress={() => handleDayModeChange(m)}
              style={[styles.chip, dayMode === m && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, dayMode === m && { color: COLORS.white }]}>{m}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.dateLabel}>From Date *</Text>
            <DatePickerField
              value={fromDate}
              onChange={handleFromDateChange}
              placeholder="Select date"
              accentColor={accent}
              allowClear={false}
              timeZone={tenantTimeZone}
              accessibilityLabel="Leave From Date"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dateLabel}>To Date *</Text>
            <DatePickerField
              value={dayMode === 'Full Day' ? toDate : fromDate}
              onChange={(val) => {
                if (dayMode !== 'Full Day') return;
                setToDate(val);
                if (formError) setFormError('');
              }}
              placeholder="Select date"
              accentColor={accent}
              allowClear={false}
              disabled={dayMode !== 'Full Day'}
              timeZone={tenantTimeZone}
              accessibilityLabel="Leave To Date"
            />
          </View>
        </View>

        {balanceWarning ? (
          <View style={styles.warnBox}>
            <AlertTriangle size={14} color={COLORS.warningFg} />
            <Text style={styles.warnText}>{balanceWarning}</Text>
          </View>
        ) : null}

        {conflictingTasksForApply.length > 0 ? (
          <View style={styles.warnBoxCol}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color={COLORS.warningFg} />
              <Text style={styles.warnText}>
                {conflictingTasksForApply.length} open task(s) due during this leave period:
              </Text>
            </View>
            {conflictingTasksForApply.map((t) => (
              <Text key={t.id} style={styles.conflictListItem}>
                • {t.title} — Due {t.dueDate} ({t.priority})
              </Text>
            ))}
          </View>
        ) : null}

        <Input
          label="Reason *"
          value={reason}
          onChangeText={(val) => {
            setReason(val);
            if (formError) setFormError('');
          }}
          multiline
          placeholder="Briefly explain the reason for leave..."
          containerStyle={{ marginTop: 12 }}
        />
        <Input
          label="Handover Note"
          value={handover}
          onChangeText={setHandover}
          placeholder="Optional coverage or handover instructions..."
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label={
            requestedDays !== null && requestedDays > 0
              ? `Submit Request (${requestedDays}d)`
              : 'Submit Request'
          }
          fullWidth
          accentColor={accent}
          loading={submitting === 'apply'}
          disabled={Boolean(submitting)}
          style={{ marginTop: 18 }}
          onPress={handleApply}
        />
      </BottomSheet>

      {/* Leave Details Sheet */}
      <BottomSheet
        visible={Boolean(detailsTarget)}
        title="Leave Request Details"
        onClose={() => setDetailsTarget(null)}
      >
        {detailsTarget ? (() => {
          const detConflicts = getConflictingTasksForLeave(
            allTasks,
            detailsTarget.employeeId,
            detailsTarget.fromDate,
            detailsTarget.toDate
          );
          const canReviewDet =
            canApproveLeaves &&
            user &&
            detailsTarget.status === 'Pending' &&
            detailsTarget.employeeId !== user.id &&
            isRecordInScope(detailsTarget, user, leaveScope, directReportIds);
          const canCancelDet =
            user &&
            (detailsTarget.status === 'Pending' || detailsTarget.status === 'Approved') &&
            (detailsTarget.employeeId === user.id ||
              (canApproveLeaves &&
                isRecordInScope(detailsTarget, user, leaveScope, directReportIds)));
          return (
            <View style={{ gap: 8 }}>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Leave ID</Text>
                <Text style={styles.detailVal}>{detailsTarget.id}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Employee</Text>
                <Text style={styles.detailVal}>{detailsTarget.employeeName}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Status</Text>
                <StatusPill label={detailsTarget.status} tone={mapStatusToTone(detailsTarget.status)} />
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Leave Type</Text>
                <Text style={styles.detailVal}>{detailsTarget.leaveType}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Day Mode & Days</Text>
                <Text style={styles.detailVal}>
                  {detailsTarget.dayMode} ({detailsTarget.daysCount} day
                  {detailsTarget.daysCount === 1 ? '' : 's'})
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Dates</Text>
                <Text style={styles.detailVal}>
                  {detailsTarget.fromDate}
                  {detailsTarget.toDate !== detailsTarget.fromDate ? ` → ${detailsTarget.toDate}` : ''}
                </Text>
              </View>
              {detailsTarget.appliedAt ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Applied At</Text>
                  <Text style={styles.detailVal}>{detailsTarget.appliedAt}</Text>
                </View>
              ) : null}
              <View style={styles.detailBlock}>
                <Text style={styles.detailKey}>Reason</Text>
                <Text style={styles.reason}>{detailsTarget.reason}</Text>
              </View>
              {detailsTarget.handoverNote ? (
                <View style={styles.detailBlock}>
                  <Text style={styles.detailKey}>Handover Note</Text>
                  <Text style={styles.reason}>{detailsTarget.handoverNote}</Text>
                </View>
              ) : null}
              {detailsTarget.reviewedByName ? (
                <View style={styles.detailBlock}>
                  <Text style={styles.detailKey}>
                    Reviewed By {detailsTarget.reviewedByName}
                    {detailsTarget.reviewedAt ? ` (${detailsTarget.reviewedAt})` : ''}
                  </Text>
                  {detailsTarget.reviewRemarks ? (
                    <Text style={styles.reason}>{detailsTarget.reviewRemarks}</Text>
                  ) : null}
                </View>
              ) : null}
              {detConflicts.length > 0 ? (
                <View style={styles.warnBoxCol}>
                  <Text style={styles.warnText}>
                    Open Conflicting Tasks ({detConflicts.length})
                  </Text>
                  {detConflicts.map((t) => (
                    <Text key={t.id} style={styles.conflictListItem}>
                      • {t.title} — Due {t.dueDate} ({t.priority}, {t.status})
                    </Text>
                  ))}
                </View>
              ) : null}
              {canReviewDet ? (
                <View style={styles.btnRow}>
                  <Button
                    label="Approve"
                    size="sm"
                    variant="success"
                    style={{ flex: 1 }}
                    disabled={Boolean(submitting)}
                    icon={<Check size={14} color={COLORS.white} />}
                    onPress={() => {
                      const target = detailsTarget;
                      setDetailsTarget(null);
                      openReview(target, 'Approved');
                    }}
                  />
                  <Button
                    label="Reject"
                    size="sm"
                    variant="danger"
                    style={{ flex: 1 }}
                    disabled={Boolean(submitting)}
                    icon={<X size={14} color={COLORS.white} />}
                    onPress={() => {
                      const target = detailsTarget;
                      setDetailsTarget(null);
                      openReview(target, 'Rejected');
                    }}
                  />
                </View>
              ) : canCancelDet ? (
                <Button
                  label="Cancel Leave"
                  variant="danger"
                  fullWidth
                  disabled={Boolean(submitting)}
                  loading={submitting === 'cancel'}
                  style={{ marginTop: 8 }}
                  onPress={() => setCancelTarget(detailsTarget)}
                />
              ) : null}
            </View>
          );
        })() : null}
      </BottomSheet>

      {/* Manager Review Sheet */}
      <BottomSheet
        visible={!!reviewTarget}
        title={`${reviewDecision} Leave Request`}
        onClose={() => {
          setReviewTarget(null);
          setReviewError('');
        }}
      >
        {reviewTarget ? (
          <View style={{ gap: 10 }}>
            {reviewError ? <Text style={styles.error}>{reviewError}</Text> : null}
            <Text style={styles.meta}>
              {reviewTarget.employeeName} • {reviewTarget.leaveType} ({reviewTarget.dayMode},{' '}
              {reviewTarget.daysCount}d) • {reviewTarget.fromDate}
              {reviewTarget.toDate !== reviewTarget.fromDate ? ` → ${reviewTarget.toDate}` : ''}
            </Text>
            {reviewDecision === 'Approved' && conflictingTasksForReview.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={styles.label}>
                  Conflicting Tasks ({conflictingTasksForReview.length}) — Reschedule or Reassign
                </Text>
                {conflictingTasksForReview.map((t) => {
                  const cfg = taskChoices[t.id] ?? {
                    action: 'reschedule',
                    newDueDate: shiftIsoDate(reviewTarget.toDate, 1),
                  };
                  return (
                    <View key={t.id} style={styles.conflictCard}>
                      <Text style={styles.conflictTitle}>{t.title}</Text>
                      <Text style={styles.meta}>
                        Due {t.dueDate} • {t.priority} • {t.status} • {t.assigneeName}
                      </Text>
                      <View style={styles.chips}>
                        {(['reschedule', 'reassign', 'keep'] as const).map((act) => (
                          <Pressable
                            key={act}
                            onPress={() =>
                              setTaskChoices((prev) => ({
                                ...prev,
                                [t.id]: {
                                  ...prev[t.id],
                                  action: act,
                                  newDueDate:
                                    prev[t.id]?.newDueDate || shiftIsoDate(reviewTarget.toDate, 1),
                                  newAssigneeId:
                                    prev[t.id]?.newAssigneeId || colleagueOptions[0]?.id,
                                },
                              }))
                            }
                            style={[
                              styles.smallChip,
                              cfg.action === act && { backgroundColor: accent, borderColor: accent },
                            ]}
                          >
                            <Text
                              style={[
                                styles.smallChipText,
                                cfg.action === act && { color: COLORS.white },
                              ]}
                            >
                              {act === 'reschedule'
                                ? 'Reschedule'
                                : act === 'reassign'
                                  ? 'Reassign'
                                  : 'Keep As-Is'}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      {cfg.action === 'reschedule' ? (
                        <DatePickerField
                          value={cfg.newDueDate ?? ''}
                          onChange={(val) => {
                            setTaskChoices((prev) => ({
                              ...prev,
                              [t.id]: { ...prev[t.id], action: 'reschedule', newDueDate: val },
                            }));
                            if (reviewError) setReviewError('');
                          }}
                          placeholder="Select new due date"
                          accentColor={accent}
                          allowClear={false}
                          timeZone={tenantTimeZone}
                          accessibilityLabel={`New due date for ${t.title}`}
                        />
                      ) : null}
                      {cfg.action === 'reassign' ? (
                        colleagueOptions.length > 0 ? (
                          <View style={styles.chips}>
                            {colleagueOptions.map((c) => (
                              <Pressable
                                key={c.id}
                                onPress={() =>
                                  setTaskChoices((prev) => ({
                                    ...prev,
                                    [t.id]: { ...prev[t.id], action: 'reassign', newAssigneeId: c.id },
                                  }))
                                }
                                style={[
                                  styles.smallChip,
                                  cfg.newAssigneeId === c.id && {
                                    backgroundColor: COLORS.textPrimary,
                                    borderColor: COLORS.textPrimary,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.smallChipText,
                                    cfg.newAssigneeId === c.id && { color: COLORS.white },
                                  ]}
                                >
                                  {c.name} ({c.roleLabel})
                                </Text>
                              </Pressable>
                            ))}
                          </View>
                        ) : (
                          <Text style={styles.meta}>No active teammates available in scope.</Text>
                        )
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
            <Input
              label={reviewDecision === 'Rejected' ? 'Rejection Remarks *' : 'Review Remarks'}
              value={reviewRemarks}
              onChangeText={(val) => {
                setReviewRemarks(val);
                if (reviewError) setReviewError('');
              }}
              multiline
              placeholder={
                reviewDecision === 'Rejected'
                  ? 'Reason for declining...'
                  : 'Optional approval note...'
              }
            />
            <Button
              label={`Confirm ${reviewDecision}`}
              variant={reviewDecision === 'Approved' ? 'success' : 'danger'}
              fullWidth
              loading={submitting === 'review'}
              disabled={Boolean(submitting)}
              onPress={handleConfirmReview}
            />
          </View>
        ) : null}
      </BottomSheet>

      <ConfirmDialog
        visible={Boolean(cancelTarget)}
        title="Cancel Leave Request?"
        description={
          cancelTarget?.status === 'Approved'
            ? `This will cancel the approved ${cancelTarget.leaveType} leave (${cancelTarget.daysCount}d) and refund the balance back to the employee.`
            : `This will cancel the pending ${cancelTarget?.leaveType ?? ''} leave request.`
        }
        confirmLabel="Cancel Leave"
        cancelLabel="Keep Leave"
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  balRow: { flexDirection: 'row', gap: 10 },
  balBox: {
    flex: 1,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
  },
  balLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  balVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.lg,
    padding: 4,
    gap: 4,
  },
  tabBtn: { flex: 1, paddingVertical: 8, paddingHorizontal: 4, borderRadius: RADIUS.md, alignItems: 'center' },
  tabText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  reason: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 6, lineHeight: 18 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
  dateLabel: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading, marginBottom: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  resetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  resetChipText: { fontSize: 11, fontWeight: '700', color: COLORS.dangerFg },
  error: {
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 10,
    borderRadius: RADIUS.md,
    fontSize: FONT_SIZE.xs,
    marginBottom: 8,
  },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    padding: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
  },
  warnBoxCol: {
    marginTop: 10,
    padding: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    gap: 4,
  },
  warnText: { fontSize: 11, fontWeight: '600', color: COLORS.warningFg, flex: 1 },
  conflictListItem: { fontSize: 11, color: COLORS.warningFg, paddingLeft: 4 },
  conflictPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.warningSoft,
  },
  conflictPillText: { fontSize: 11, fontWeight: '600', color: COLORS.warningFg },
  conflictCard: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 8,
  },
  conflictTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  detailBlock: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  detailKey: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  detailVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, flexShrink: 1, textAlign: 'right' },
});
