import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Edit3,
  FileText,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Users,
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
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import { isValidIsoDate } from '@/services/targets';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { TaskPriority, TaskRecord, TaskStatus } from '@/types/erp';
import { deriveTaskStatus, getTodayIsoDate } from '@/utils/date';
import {
  buildDailyReportData,
  buildDynamicTaskGroups,
  computeTaskMonitorKpis,
  computeTaskStatusCounts,
  computeTaskWorkloadRows,
  filterActiveSameTenantEmployees,
  filterTasksByOwnership,
  formatDailyReportShareText,
  isValidDueTime,
  TaskOwnershipFilter,
} from '@/utils/tasks';

const FILTERS: Array<'All' | TaskStatus> = ['All', 'Pending', 'In Progress', 'Overdue', 'Completed'];
const TASK_STATUSES: TaskStatus[] = ['Pending', 'In Progress', 'Completed', 'Overdue'];
const PRIORITIES: TaskPriority[] = ['High', 'Medium', 'Low'];

export const TasksScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, can, hasCapability, accent, accentSoft } = usePermissions();
  const canApprove = can('tasks', 'approve');
  const canCreate = can('tasks', 'create') || hasCapability('createAssignTasks');
  const canEdit = can('tasks', 'edit');
  const canMonitor =
    user?.roleCategory === 'company_super_admin' ||
    hasCapability('monitorActivity') ||
    canApprove;

  const taskScope = scopeOf('tasks');
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allTasks = useCrmStore((s) => s.tasks);
  const allCustomers = useCrmStore((s) => s.customers);
  const createTask = useCrmStore((s) => s.createTask);
  const createTasksBatch = useCrmStore((s) => s.createTasksBatch);
  const updateTask = useCrmStore((s) => s.updateTask);
  const updateTaskStatus = useCrmStore((s) => s.updateTaskStatus);
  const reviewTask = useCrmStore((s) => s.reviewTask);

  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);

  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const allowedCustomerIds = useMemo(
    () => new Set(customers.map((c) => c.id)),
    [customers]
  );

  // Strictly active same-tenant employees within the viewer's task data scope
  const assignableEmployees = useMemo(() => {
    if (!user) return [];
    const activeSameTenant = filterActiveSameTenantEmployees(employees, tenant?.id);
    return activeSameTenant.filter((e) => {
      if (user.roleCategory === 'company_super_admin' || taskScope === 'company') return true;
      if (taskScope === 'branch') return Boolean(user.branchId) && e.branchId === user.branchId;
      if (taskScope === 'direct_reports') {
        return e.id === user.id || directReportIds.includes(e.id);
      }
      return e.id === user.id;
    });
  }, [employees, tenant?.id, user, taskScope, directReportIds]);

  const activeEmployeeIds = useMemo(
    () => assignableEmployees.map((e) => e.id),
    [assignableEmployees]
  );

  const actor: TaskActionActor = useMemo(
    () => ({
      user,
      directReportIds,
      tenant,
      activeEmployeeIds,
    }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );

  const teamGroups = useMemo(
    () => buildDynamicTaskGroups(assignableEmployees, directReportIds, tenant?.branches ?? []),
    [assignableEmployees, directReportIds, tenant?.branches]
  );

  const scoped = useMemo(
    () =>
      filterByDataScope(allTasks, user, taskScope, directReportIds).map((t) => ({
        ...t,
        derivedStatus: deriveTaskStatus(t, today),
      })),
    [allTasks, user, taskScope, directReportIds, today]
  );

  const kpis = useMemo(() => computeTaskMonitorKpis(scoped, today), [scoped, today]);

  const canEditTaskRecord = (t: TaskRecord): boolean => {
    if (!canEdit || !user) return false;
    if (!isRecordInScope(t, user, taskScope, directReportIds)) return false;
    if (t.reviewStatus === 'Verified' && !canApprove) return false;
    return true;
  };

  const canReviewTaskRecord = (t: TaskRecord): boolean => {
    if (!canApprove || !user) return false;
    if (!isRecordInScope(t, user, taskScope, directReportIds)) return false;
    return t.assigneeId !== user.id;
  };

  // Filters
  const [query, setQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<TaskOwnershipFilter>('all');
  const [filter, setFilter] = useState<'All' | TaskStatus>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | TaskPriority>('All');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('All');
  const [savingTask, setSavingTask] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [assignMode, setAssignMode] = useState<'individual' | 'team'>('individual');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('High');
  const [dueDate, setDueDate] = useState(today);
  const [dueTime, setDueTime] = useState('17:00');
  const [dueTimeError, setDueTimeError] = useState('');
  const [assigneeId, setAssigneeId] = useState(user?.id ?? '');
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerTouched, setCustomerTouched] = useState(false);
  const [reminderSet, setReminderSet] = useState(true);
  const [attachmentLabel, setAttachmentLabel] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);

  // Complete-with-remarks sheet state
  const [completeTaskId, setCompleteTaskId] = useState<string | null>(null);
  const [completeRemarks, setCompleteRemarks] = useState('');

  // Task Details, Progress & Review sheet state
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [detailStatus, setDetailStatus] = useState<TaskStatus>('Pending');
  const [progressNote, setProgressNote] = useState('');
  const [detailCompletionRemarks, setDetailCompletionRemarks] = useState('');
  const [reviewNote, setReviewNote] = useState('');

  // Workload & Daily Report sheet state
  const [workloadOpen, setWorkloadOpen] = useState(false);
  const [workloadSearch, setWorkloadSearch] = useState('');
  const [workloadOnlyWithTasks, setWorkloadOnlyWithTasks] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportDate, setReportDate] = useState(today);
  const [reportEmployeeFilter, setReportEmployeeFilter] = useState<string>('all');

  // Scoped lookups so unauthorized or stale IDs can never leak out-of-scope tasks
  const liveDetailTask = useMemo(
    () => (detailTaskId ? scoped.find((t) => t.id === detailTaskId) ?? null : null),
    [detailTaskId, scoped]
  );

  const liveCompleteTask = useMemo(
    () => (completeTaskId ? scoped.find((t) => t.id === completeTaskId) ?? null : null),
    [completeTaskId, scoped]
  );

  const workloadRows = useMemo(
    () => computeTaskWorkloadRows(assignableEmployees, scoped, today),
    [assignableEmployees, scoped, today]
  );

  const visibleWorkloadRows = useMemo(() => {
    const q = workloadSearch.trim().toLowerCase();
    return workloadRows.filter((row) => {
      const total = row.active + row.overdue + row.awaitingReview;
      if (workloadOnlyWithTasks && total === 0) return false;
      if (q && !`${row.employeeName} ${row.roleLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [workloadRows, workloadSearch, workloadOnlyWithTasks]);

  const dailyReport = useMemo(
    () => buildDailyReportData(scoped, reportDate, today, reportEmployeeFilter),
    [scoped, reportDate, today, reportEmployeeFilter]
  );

  const todayDueCount = useMemo(
    () => scoped.filter((t) => t.dueDate === today).length,
    [scoped, today]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        (c.code ?? '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const ownershipFilteredTasks = useMemo(
    () => filterTasksByOwnership(scoped, ownershipFilter, user?.id, canMonitor),
    [scoped, ownershipFilter, user?.id, canMonitor]
  );

  const statusCounts = useMemo(
    () => computeTaskStatusCounts(ownershipFilteredTasks, today),
    [ownershipFilteredTasks, today]
  );

  const hasActiveFilters =
    Boolean(query.trim()) ||
    ownershipFilter !== 'all' ||
    filter !== 'All' ||
    priorityFilter !== 'All' ||
    assigneeFilter !== 'All';

  const clearFilters = () => {
    setQuery('');
    setOwnershipFilter('all');
    setFilter('All');
    setPriorityFilter('All');
    setAssigneeFilter('All');
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ownershipFilteredTasks.filter((t) => {
      if (filter !== 'All' && t.derivedStatus !== filter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'All' && t.assigneeId !== assigneeFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.assigneeName.toLowerCase().includes(q) ||
        (t.customerName ?? '').toLowerCase().includes(q)
      );
    });
  }, [ownershipFilteredTasks, query, filter, priorityFilter, assigneeFilter]);

  const openCreate = (presetAssigneeId?: string) => {
    setEditingTaskId(null);
    setAssignMode('individual');
    setSelectedTeamId(teamGroups[0]?.id ?? '');
    setTitle('');
    setDesc('');
    setPriority('High');
    setDueDate(today);
    setDueTime('17:00');
    setDueTimeError('');
    const presetValid =
      presetAssigneeId && assignableEmployees.some((e) => e.id === presetAssigneeId)
        ? presetAssigneeId
        : undefined;
    const defaultEmp =
      assignableEmployees.find((e) => e.id !== user?.id) ?? assignableEmployees[0];
    setAssigneeId(presetValid ?? defaultEmp?.id ?? user?.id ?? '');
    setCustomerId('');
    setCustomerSearch('');
    setCustomerTouched(false);
    setReminderSet(true);
    setAttachments([]);
    setAttachmentLabel('');
    setEditorOpen(true);
  };

  const openEdit = (t: (typeof scoped)[number]) => {
    if (!canEditTaskRecord(t)) {
      addToast({ title: 'Permission denied', description: 'You cannot edit this task.', tone: 'error' });
      return;
    }
    setEditingTaskId(t.id);
    setAssignMode('individual');
    setTitle(t.title);
    setDesc(t.description);
    setPriority(t.priority);
    setDueDate(t.dueDate);
    setDueTime(t.dueTime);
    setDueTimeError('');
    setAssigneeId(t.assigneeId);
    setCustomerId(t.customerId ?? '');
    setCustomerSearch('');
    setCustomerTouched(false);
    setReminderSet(t.reminderSet ?? true);
    setAttachments(t.attachments ?? []);
    setAttachmentLabel('');
    setEditorOpen(true);
  };

  const openDetail = (t: (typeof scoped)[number]) => {
    setDetailTaskId(t.id);
    setDetailStatus(t.derivedStatus);
    setProgressNote(t.progressNote ?? '');
    setDetailCompletionRemarks(t.completionRemarks ?? '');
    setReviewNote('');
  };

  const openCompleteSheet = (t: (typeof scoped)[number]) => {
    if (!canEditTaskRecord(t)) {
      addToast({ title: 'Permission denied', description: 'You cannot complete this task.', tone: 'error' });
      return;
    }
    setCompleteTaskId(t.id);
    setCompleteRemarks(t.completionRemarks ?? '');
  };

  const handleSaveTask = () => {
    if (!user || savingTask) return;
    if (!title.trim()) {
      addToast({ title: 'Task title is required', tone: 'warning' });
      return;
    }
    const finalDueDate = dueDate.trim();
    if (!isValidIsoDate(finalDueDate)) {
      addToast({ title: 'Please select a valid due date', tone: 'warning' });
      return;
    }
    const timeTrimmed = dueTime.trim();
    if (!isValidDueTime(timeTrimmed)) {
      setDueTimeError('Enter a valid 24-hour time (HH:MM, e.g. 09:30 or 17:00).');
      return;
    }
    setDueTimeError('');

    setSavingTask(true);
    try {
      const cust = customers.find((c) => c.id === customerId);

      if (editingTaskId) {
        const emp = assignableEmployees.find((e) => e.id === assigneeId);
        const existing = scoped.find((t) => t.id === editingTaskId);
        if (!existing) {
          addToast({ title: 'Task is outside your permitted scope', tone: 'error' });
          setEditorOpen(false);
          return;
        }
        const customerPatch = customerTouched
          ? { customerId: cust?.id, customerName: cust?.businessName }
          : {};
        const res = updateTask(
          editingTaskId,
          {
            title: title.trim(),
            description: desc.trim(),
            priority,
            dueDate: finalDueDate,
            dueTime: timeTrimmed,
            assigneeId: emp?.id ?? existing.assigneeId,
            assigneeName: emp?.name ?? existing.assigneeName,
            ...customerPatch,
            reminderSet,
            attachments,
          },
          actor
        );
        if (!res.ok) {
          addToast({ title: res.error ?? 'Could not update task', tone: 'error' });
          return;
        }
        addToast({ title: 'Task updated', tone: 'success' });
        setEditorOpen(false);
        return;
      }

      if (!canCreate) {
        addToast({ title: 'Permission denied', description: 'You cannot create tasks.', tone: 'error' });
        return;
      }

      const basePayload = {
        title: title.trim(),
        description: desc.trim() || 'Follow up and update progress before due time.',
        priority,
        status: 'Pending' as const,
        dueDate: finalDueDate,
        dueTime: timeTrimmed,
        createdById: user.id,
        createdByName: user.name,
        customerId: cust?.id,
        customerName: cust?.businessName,
        attachments,
        reminderSet,
      };

      if (assignMode === 'team' && teamGroups.length > 0) {
        const group = teamGroups.find((g) => g.id === selectedTeamId);
        if (!group || group.memberIds.length === 0) {
          addToast({ title: 'Select an eligible team / group', tone: 'warning' });
          return;
        }
        const payloads = group.memberIds
          .map((memberId) => assignableEmployees.find((e) => e.id === memberId))
          .filter((e): e is NonNullable<typeof e> => Boolean(e && e.status === 'active'))
          .map((emp) => ({
            ...basePayload,
            assigneeType: 'direct_reports' as const,
            assigneeId: emp.id,
            assigneeName: emp.name,
            teamId: group.teamId,
            teamName: group.teamName ?? group.label,
            branchId: emp.branchId ?? user.branchId ?? tenant?.branches[0]?.id ?? '',
          }));

        const res = createTasksBatch(payloads, actor);
        if (!res.ok) {
          addToast({ title: res.error ?? 'Could not assign group tasks', tone: 'warning' });
          return;
        }
        addToast({
          title: `Assigned to ${res.created.length} member${res.created.length === 1 ? '' : 's'}`,
          description:
            res.skippedDuplicates > 0
              ? `${group.label} (${res.skippedDuplicates} duplicate skipped)`
              : group.label,
          tone: 'success',
        });
        setEditorOpen(false);
        return;
      }

      const emp = assignableEmployees.find((e) => e.id === assigneeId);
      if (!emp) {
        addToast({
          title: 'Select an active employee within your scope',
          tone: 'warning',
        });
        return;
      }
      const res = createTask(
        {
          ...basePayload,
          assigneeType: 'employee',
          assigneeId: emp.id,
          assigneeName: emp.name,
          branchId: emp.branchId ?? user.branchId ?? tenant?.branches[0]?.id ?? '',
        },
        actor
      );
      if (!res.ok || !res.task) {
        addToast({ title: res.error ?? 'Could not create task', tone: 'error' });
        return;
      }
      addToast({
        title: 'Task created',
        description: `${emp.name}${res.task.status === 'Overdue' ? ' • Marked Overdue' : ''}`,
        tone: 'success',
      });
      setEditorOpen(false);
    } finally {
      setSavingTask(false);
    }
  };

  const handleConfirmComplete = () => {
    if (!liveCompleteTask || busyTaskId === liveCompleteTask.id) return;
    setBusyTaskId(liveCompleteTask.id);
    try {
      const res = updateTaskStatus(
        liveCompleteTask.id,
        'Completed',
        completeRemarks.trim() || undefined,
        actor,
        { completionRemarks: completeRemarks.trim() || undefined }
      );
      if (!res.ok) {
        addToast({ title: res.error ?? 'Could not complete task', tone: 'error' });
        return;
      }
      addToast({ title: 'Task completed', tone: 'success' });
      setCompleteTaskId(null);
      setCompleteRemarks('');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSaveDetailProgress = () => {
    if (!liveDetailTask || busyTaskId === liveDetailTask.id) return;
    if (!canEditTaskRecord(liveDetailTask)) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    setBusyTaskId(liveDetailTask.id);
    try {
      const trimmedProgress = progressNote.trim();
      const trimmedRemarks = detailCompletionRemarks.trim();

      if (detailStatus !== liveDetailTask.derivedStatus) {
        const res = updateTaskStatus(liveDetailTask.id, detailStatus, undefined, actor, {
          progressNote: trimmedProgress || liveDetailTask.progressNote,
          completionRemarks: trimmedRemarks || undefined,
        });
        if (!res.ok) {
          addToast({ title: res.error ?? 'Could not update task status', tone: 'error' });
          return;
        }
      } else {
        const res = updateTask(
          liveDetailTask.id,
          {
            progressNote: trimmedProgress,
            completionRemarks: trimmedRemarks || undefined,
          },
          actor
        );
        if (!res.ok) {
          addToast({ title: res.error ?? 'Could not save progress update', tone: 'error' });
          return;
        }
      }
      addToast({ title: 'Progress update saved', tone: 'success' });
      setDetailTaskId(null);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleReviewAction = (
    taskId: string,
    decision: 'Verified' | 'Follow-up Requested',
    note?: string
  ) => {
    if (busyTaskId === taskId) return;
    setBusyTaskId(taskId);
    try {
      const res = reviewTask(taskId, decision, actor, note);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Review action rejected', tone: 'warning' });
        return;
      }
      addToast({
        title: decision === 'Verified' ? 'Task verified' : 'Follow-up requested',
        tone: decision === 'Verified' ? 'success' : 'warning',
      });
      if (detailTaskId === taskId) {
        setDetailTaskId(null);
        setReviewNote('');
      }
    } finally {
      setBusyTaskId(null);
    }
  };

  const scopeLabel =
    taskScope === 'direct_reports' ? 'Direct Reports' : taskScope ?? 'own';

  const handleShareDailyReport = async () => {
    if (!tenant || !user) return;
    const message = formatDailyReportShareText({
      tenantName: tenant.name,
      authorName: user.name,
      authorRole: user.roleLabel,
      scopeLabel,
      report: dailyReport,
    });
    try {
      await Share.share({
        title: `Daily Task Summary (${dailyReport.date})`,
        message,
      });
    } catch {
      addToast({ title: 'Unable to open share sheet', tone: 'warning' });
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={canMonitor ? 'Team Tasks' : 'My Tasks'}
        subtitle={`${scoped.length} tasks • ${scoped.filter((t) => t.derivedStatus !== 'Completed').length} open`}
        showBack
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {canMonitor ? (
              <Button
                label="Workload"
                size="sm"
                variant="outline"
                icon={<Users size={13} color={COLORS.textPrimary} />}
                onPress={() => {
                  setWorkloadSearch('');
                  setWorkloadOpen(true);
                }}
              />
            ) : null}
            {canCreate ? (
              <Button
                label={canApprove ? 'Assign' : 'New'}
                size="sm"
                accentColor={accent}
                icon={<Plus size={14} color={COLORS.white} />}
                onPress={() => openCreate()}
              />
            ) : undefined}
          </View>
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Manager Monitoring KPI Cards (hidden from Sales Executive) */}
        {canMonitor ? (
          <>
            <View style={styles.kpiRow}>
              <StatCard
                label="Monitored Tasks"
                value={kpis.monitored}
                subtitle={`Scope: ${scopeLabel}`}
                icon={<ClipboardList size={15} color={accent} />}
                accentSoft={accentSoft}
              />
              <StatCard
                label="In Progress"
                value={kpis.inProgress}
                delta="Active"
                deltaTone="neutral"
                subtitle="Active execution"
                icon={<ShieldCheck size={15} color={COLORS.infoFg} />}
                accentSoft={COLORS.infoSoft}
              />
            </View>
            <View style={styles.kpiRow}>
              <StatCard
                label="Overdue Alerts"
                value={kpis.overdue}
                deltaTone={kpis.overdue > 0 ? 'danger' : 'neutral'}
                subtitle="Past due date"
                icon={<AlertCircle size={15} color={COLORS.dangerFg} />}
                accentSoft={COLORS.dangerSoft}
              />
              <StatCard
                label="Awaiting Review"
                value={kpis.awaitingReview}
                deltaTone="positive"
                subtitle="Completed • Ready to verify"
                icon={<CheckCircle2 size={15} color={COLORS.successFg} />}
                accentSoft={COLORS.successSoft}
              />
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Button
                label={`Daily Report (${todayDueCount})`}
                size="sm"
                variant="outline"
                icon={<FileText size={13} color={COLORS.textPrimary} />}
                onPress={() => setReportOpen(true)}
              />
            </View>
          </>
        ) : null}

        <Input
          placeholder="Search task title, customer, assignee..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Ownership Filter (Web parity — monitoring roles only) */}
        {canMonitor && user ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {([
              ['all', `All Tasks (${scoped.length})`],
              ['mine', `My Tasks (${scoped.filter((t) => t.assigneeId === user.id).length})`],
              [
                'team',
                `${
                  user.roleCategory === 'company_super_admin' || taskScope === 'company'
                    ? 'Company Tasks'
                    : taskScope === 'branch'
                    ? 'Branch Tasks'
                    : 'Team Tasks'
                } (${scoped.filter((t) => t.assigneeId !== user.id).length})`,
              ],
            ] as const).map(([key, label]) => {
              const active = ownershipFilter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setOwnershipFilter(key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.smallChip, active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => {
            const active = filter === f;
            return (
              <Pressable
                key={f}
                onPress={() => setFilter(f)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {f} ({statusCounts[f]})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {(['All', ...PRIORITIES] as const).map((p) => {
            const active = priorityFilter === p;
            return (
              <Pressable
                key={p}
                onPress={() => setPriorityFilter(p)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.smallChip,
                  active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                ]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                  {p === 'All' ? 'All Priorities' : p}
                </Text>
              </Pressable>
            );
          })}
          {hasActiveFilters ? (
            <Pressable
              onPress={clearFilters}
              accessibilityRole="button"
              accessibilityLabel="Clear all task filters"
              style={[
                styles.smallChip,
                { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder, flexDirection: 'row', alignItems: 'center', gap: 4 },
              ]}
            >
              <X size={12} color={COLORS.dangerFg} />
              <Text style={[styles.smallChipText, { color: COLORS.dangerFg }]}>Clear Filters</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {/* Scoped Active Assignee Filter with explicit All Assignees + full names */}
        {assignableEmployees.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable
              onPress={() => setAssigneeFilter('All')}
              style={[
                styles.smallChip,
                assigneeFilter === 'All' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.smallChipText, assigneeFilter === 'All' && { color: COLORS.white }]}>
                All Assignees
              </Text>
            </Pressable>
            {assignableEmployees.map((emp) => {
              const active = assigneeFilter === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setAssigneeFilter(active ? 'All' : emp.id)}
                  style={[
                    styles.smallChip,
                    active && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {emp.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<CheckSquare size={24} color={COLORS.textMuted} />}
              title="No tasks here"
              description="Everything in this filter is clear."
            />
          </Card>
        ) : (
          filtered.map((t) => {
            const editable = canEditTaskRecord(t);
            const reviewable = canReviewTaskRecord(t);
            return (
              <Pressable key={t.id} onPress={() => openDetail(t)}>
                <Card>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.title}>{t.title}</Text>
                      <Text style={styles.meta}>
                        {t.assigneeName}
                        {t.customerName ? ` • ${t.customerName}` : ''} • Due {t.dueDate} {t.dueTime}
                      </Text>
                      <Text style={styles.meta}>Created by {t.createdByName}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <StatusPill label={t.derivedStatus} tone={mapStatusToTone(t.derivedStatus)} />
                      {t.reviewStatus !== 'Not Reviewed' ? (
                        <StatusPill
                          label={t.reviewStatus}
                          tone={
                            t.reviewStatus === 'Verified'
                              ? 'success'
                              : t.reviewStatus === 'Follow-up Requested'
                              ? 'warning'
                              : 'neutral'
                          }
                          hideDot
                        />
                      ) : null}
                    </View>
                  </View>

                  {t.teamName ? (
                    <View style={{ marginTop: 6, flexDirection: 'row' }}>
                      <StatusPill label={`Team: ${t.teamName}`} tone="info" hideDot />
                    </View>
                  ) : null}

                  <Text style={styles.desc} numberOfLines={2}>
                    {t.description}
                  </Text>
                  {t.progressNote ? (
                    <Text style={styles.noteText} numberOfLines={2}>
                      Progress: {t.progressNote}
                    </Text>
                  ) : null}
                  {t.completionRemarks ? (
                    <Text style={styles.remarksText} numberOfLines={2}>
                      Remarks: {t.completionRemarks}
                    </Text>
                  ) : null}

                  <View style={styles.actionsRow}>
                    <StatusPill
                      label={`${t.priority} Priority`}
                      tone={
                        t.priority === 'High'
                          ? 'danger'
                          : t.priority === 'Medium'
                          ? 'warning'
                          : 'neutral'
                      }
                      hideDot
                    />
                    <View style={styles.btnGroup}>
                      {editable ? (
                        <Button
                          label="Edit"
                          size="sm"
                          variant="outline"
                          icon={<Edit3 size={12} color={COLORS.textPrimary} />}
                          onPress={() => openEdit(t)}
                        />
                      ) : null}
                      {t.derivedStatus !== 'Completed' ? (
                        editable ? (
                          <>
                            {t.derivedStatus === 'Pending' ? (
                              <Button
                                label={busyTaskId === t.id ? 'Starting…' : 'Start'}
                                size="sm"
                                variant="outline"
                                disabled={busyTaskId === t.id}
                                onPress={() => {
                                  if (busyTaskId === t.id) return;
                                  setBusyTaskId(t.id);
                                  try {
                                    const res = updateTaskStatus(t.id, 'In Progress', undefined, actor);
                                    if (!res.ok) {
                                      addToast({ title: res.error ?? 'Action failed', tone: 'error' });
                                      return;
                                    }
                                    addToast({ title: 'Task started', tone: 'info' });
                                  } finally {
                                    setBusyTaskId(null);
                                  }
                                }}
                              />
                            ) : null}
                            <Button
                              label="Done"
                              size="sm"
                              variant="success"
                              icon={<Check size={13} color={COLORS.white} />}
                              onPress={() => openCompleteSheet(t)}
                            />
                          </>
                        ) : null
                      ) : reviewable && t.reviewStatus !== 'Verified' ? (
                        <>
                          <Button
                            label="Follow-up"
                            size="sm"
                            variant="outline"
                            disabled={busyTaskId === t.id}
                            icon={<RotateCcw size={12} color={COLORS.textPrimary} />}
                            onPress={() => handleReviewAction(t.id, 'Follow-up Requested')}
                          />
                          <Button
                            label={busyTaskId === t.id ? 'Saving…' : 'Verify'}
                            size="sm"
                            variant="success"
                            disabled={busyTaskId === t.id}
                            onPress={() => handleReviewAction(t.id, 'Verified')}
                          />
                        </>
                      ) : null}
                    </View>
                  </View>
                </Card>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* Complete Task Sheet (captures completion remarks) */}
      <BottomSheet
        visible={!!liveCompleteTask}
        title="Complete Task"
        onClose={() => {
          setCompleteTaskId(null);
          setCompleteRemarks('');
        }}
      >
        {liveCompleteTask ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.title}>{liveCompleteTask.title}</Text>
            <Text style={styles.meta}>
              Assignee: {liveCompleteTask.assigneeName} • Due {liveCompleteTask.dueDate}{' '}
              {liveCompleteTask.dueTime}
            </Text>
            <Input
              label="Completion Remarks"
              value={completeRemarks}
              onChangeText={setCompleteRemarks}
              multiline
              placeholder="Summarize work completed, order reference, or customer feedback..."
            />
            <Button
              label={busyTaskId === liveCompleteTask.id ? 'Saving…' : 'Mark Completed'}
              variant="success"
              fullWidth
              disabled={busyTaskId === liveCompleteTask.id}
              icon={<Check size={14} color={COLORS.white} />}
              onPress={handleConfirmComplete}
            />
          </View>
        ) : null}
      </BottomSheet>

      {/* Task Details, Status, Progress, Completion Remarks & Review Sheet */}
      <BottomSheet
        visible={!!liveDetailTask}
        title={liveDetailTask?.title ?? 'Task Details'}
        onClose={() => setDetailTaskId(null)}
      >
        {liveDetailTask ? (
          <View style={{ gap: 10 }}>
            <View style={styles.topRow}>
              <StatusPill
                label={liveDetailTask.derivedStatus}
                tone={mapStatusToTone(liveDetailTask.derivedStatus)}
              />
              <StatusPill
                label={liveDetailTask.reviewStatus}
                tone={
                  liveDetailTask.reviewStatus === 'Verified'
                    ? 'success'
                    : liveDetailTask.reviewStatus === 'Follow-up Requested'
                    ? 'warning'
                    : 'neutral'
                }
                hideDot
              />
            </View>
            <Text style={styles.meta}>
              Assignee: {liveDetailTask.assigneeName} • Created by: {liveDetailTask.createdByName}
            </Text>
            <Text style={styles.meta}>
              Due: {liveDetailTask.dueDate} at {liveDetailTask.dueTime}
              {liveDetailTask.customerName ? ` • Customer: ${liveDetailTask.customerName}` : ''}
            </Text>
            {liveDetailTask.teamName ? (
              <Text style={styles.meta}>Team: {liveDetailTask.teamName}</Text>
            ) : null}
            <Text style={styles.desc}>{liveDetailTask.description}</Text>

            {liveDetailTask.customerId && allowedCustomerIds.has(liveDetailTask.customerId) ? (
              <View style={{ alignSelf: 'flex-start' }}>
                <Button
                  label="Open Customer"
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    const cid = liveDetailTask.customerId!;
                    setDetailTaskId(null);
                    router.push(`/(app)/customers/${cid}`);
                  }}
                />
              </View>
            ) : null}

            {liveDetailTask.attachments && liveDetailTask.attachments.length > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={styles.label}>Attachments</Text>
                {liveDetailTask.attachments.map((att, idx) => (
                  <View key={`${att}-${idx}`} style={styles.attachRow}>
                    <Paperclip size={13} color={COLORS.textMuted} />
                    <Text style={styles.meta}>{att}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {liveDetailTask.completionRemarks ? (
              <View style={styles.infoBox}>
                <Text style={styles.infoBoxLabel}>Saved Completion Remarks</Text>
                <Text style={styles.infoBoxText}>{liveDetailTask.completionRemarks}</Text>
              </View>
            ) : null}

            {canEditTaskRecord(liveDetailTask) ? (
              <>
                <Text style={styles.label}>Update Task Status</Text>
                <View style={styles.chips}>
                  {TASK_STATUSES.map((st) => {
                    const isOverdueDisabled =
                      st === 'Overdue' && liveDetailTask.dueDate >= today;
                    const active = detailStatus === st;
                    return (
                      <Pressable
                        key={st}
                        disabled={isOverdueDisabled}
                        onPress={() => setDetailStatus(st)}
                        style={[
                          styles.smallChip,
                          active && { backgroundColor: accent, borderColor: accent },
                          isOverdueDisabled && { opacity: 0.45 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            active && { color: COLORS.white },
                          ]}
                        >
                          {st}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {liveDetailTask.dueDate >= today ? (
                  <Text style={styles.helperText}>
                    Overdue is automatically derived when a task passes its due date.
                  </Text>
                ) : null}

                <Input
                  label="Progress / Update Note"
                  value={progressNote}
                  onChangeText={setProgressNote}
                  multiline
                  placeholder="Add latest status update for supervisor..."
                />
                <Input
                  label="Completion Remarks"
                  value={detailCompletionRemarks}
                  onChangeText={setDetailCompletionRemarks}
                  multiline
                  placeholder="Summary when task is completed (existing remarks are preserved)..."
                />
                <Button
                  label={busyTaskId === liveDetailTask.id ? 'Saving…' : 'Save Progress Update'}
                  fullWidth
                  disabled={busyTaskId === liveDetailTask.id}
                  accentColor={accent}
                  onPress={handleSaveDetailProgress}
                />
              </>
            ) : (
              <Text style={styles.helperText}>
                You have read-only access to this task.
              </Text>
            )}

            {/* Completion Review Section */}
            <View style={styles.reviewSection}>
              <View style={styles.topRow}>
                <Text style={styles.sectionTitle}>Completion Review</Text>
                <StatusPill
                  label={liveDetailTask.reviewStatus}
                  tone={
                    liveDetailTask.reviewStatus === 'Verified'
                      ? 'success'
                      : liveDetailTask.reviewStatus === 'Follow-up Requested'
                      ? 'warning'
                      : 'neutral'
                  }
                  hideDot
                />
              </View>

              {canMonitor && canApprove && liveDetailTask.assigneeId !== user?.id ? (
                <>
                  <Input
                    label="Review Note (optional)"
                    value={reviewNote}
                    onChangeText={setReviewNote}
                    placeholder="Add review or follow-up reason..."
                  />
                  <View style={styles.reviewBtns}>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Request Follow-up"
                        size="sm"
                        variant="outline"
                        fullWidth
                        disabled={liveDetailTask.reviewStatus === 'Follow-up Requested'}
                        onPress={() =>
                          handleReviewAction(
                            liveDetailTask.id,
                            'Follow-up Requested',
                            reviewNote
                          )
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Verify Completion"
                        size="sm"
                        variant="success"
                        fullWidth
                        disabled={
                          liveDetailTask.derivedStatus !== 'Completed' ||
                          liveDetailTask.reviewStatus === 'Verified'
                        }
                        onPress={() =>
                          handleReviewAction(liveDetailTask.id, 'Verified', reviewNote)
                        }
                      />
                    </View>
                  </View>
                  {liveDetailTask.derivedStatus !== 'Completed' ? (
                    <Text style={styles.helperText}>
                      Verify Completion is enabled once the assignee marks the task Completed.
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text style={styles.helperText}>
                  {liveDetailTask.assigneeId === user?.id
                    ? 'Only a manager or creator other than the assignee can verify completion.'
                    : 'Awaiting authorized manager verification.'}
                </Text>
              )}
            </View>
          </View>
        ) : null}
      </BottomSheet>

      {/* Create / Edit Task Sheet */}
      <BottomSheet
        visible={editorOpen}
        title={editingTaskId ? 'Edit Task' : 'Create & Assign Task'}
        onClose={() => {
          if (savingTask) return;
          setEditorOpen(false);
        }}
      >
        <Input
          label="Task Title *"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Confirm bridal kurta order"
        />
        <Input
          label="Instructions"
          value={desc}
          onChangeText={setDesc}
          multiline
          placeholder="Step-by-step instructions or acceptance context..."
          containerStyle={{ marginTop: 10 }}
        />

        {!editingTaskId && teamGroups.length > 0 ? (
          <>
            <Text style={styles.label}>Assignment Type</Text>
            <View style={styles.segmentRow}>
              <Pressable
                onPress={() => setAssignMode('individual')}
                style={[
                  styles.segmentBtn,
                  assignMode === 'individual' && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    assignMode === 'individual' && { color: COLORS.white },
                  ]}
                >
                  Individual Employee
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setAssignMode('team');
                  if (!selectedTeamId && teamGroups[0]) setSelectedTeamId(teamGroups[0].id);
                }}
                style={[
                  styles.segmentBtn,
                  assignMode === 'team' && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    assignMode === 'team' && { color: COLORS.white },
                  ]}
                >
                  Team / Group
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { marginTop: 0 }]}>Due Date *</Text>
            <DatePickerField
              value={dueDate}
              onChange={setDueDate}
              accentColor={accent}
              timeZone={tenant?.timezone}
              placeholder="Select date"
              allowClear={false}
              accessibilityLabel="Task due date"
            />
          </View>
          <Input
            label="Due Time (HH:MM)"
            value={dueTime}
            onChangeText={(val) => {
              setDueTime(val);
              if (dueTimeError) setDueTimeError('');
            }}
            placeholder="17:00"
            error={dueTimeError || undefined}
            containerStyle={{ flex: 1 }}
          />
        </View>

        <Text style={styles.label}>Priority</Text>
        <View style={styles.chips}>
          {PRIORITIES.map((p) => (
            <Pressable
              key={p}
              onPress={() => setPriority(p)}
              style={[styles.chip, priority === p && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, priority === p && { color: COLORS.white }]}>{p}</Text>
            </Pressable>
          ))}
        </View>

        {!editingTaskId && assignMode === 'team' && teamGroups.length > 0 ? (
          <>
            <Text style={styles.label}>Assign To (Team / Group) *</Text>
            <View style={styles.chips}>
              {teamGroups.map((g) => (
                <Pressable
                  key={g.id}
                  onPress={() => setSelectedTeamId(g.id)}
                  style={[
                    styles.smallChip,
                    selectedTeamId === g.id && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallChipText,
                      selectedTeamId === g.id && { color: COLORS.white },
                    ]}
                  >
                    {g.label} ({g.memberIds.length})
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : assignableEmployees.length > 1 ? (
          <>
            <Text style={styles.label}>Assign To (Employee) *</Text>
            <View style={styles.chips}>
              {assignableEmployees.map((e) => (
                <Pressable
                  key={e.id}
                  onPress={() => setAssigneeId(e.id)}
                  style={[
                    styles.smallChip,
                    assigneeId === e.id && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallChipText,
                      assigneeId === e.id && { color: COLORS.white },
                    ]}
                  >
                    {e.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.label}>Assign To (Employee)</Text>
            <View style={[styles.workloadRow, { borderWidth: 1, borderColor: COLORS.border }]}>
              <Text style={styles.meta}>
                {assignableEmployees[0]?.name ?? user?.name ?? 'Unassigned'} (Read-only)
              </Text>
            </View>
          </>
        )}

        {!editingTaskId && user ? (
          <Text style={[styles.helperText, { marginTop: 6 }]}>
            Assigned by: <Text style={{ fontWeight: '700', color: COLORS.textPrimary }}>{user.name}</Text>
          </Text>
        ) : null}

        <Text style={styles.label}>Related Customer (optional)</Text>
        <Input
          placeholder="Search customer..."
          value={customerSearch}
          onChangeText={setCustomerSearch}
          leftIcon={<Search size={15} color={COLORS.textPlaceholder} />}
          containerStyle={{ marginBottom: 8 }}
        />
        <View style={styles.chips}>
          <Pressable
            onPress={() => {
              setCustomerId('');
              setCustomerTouched(true);
            }}
            style={[
              styles.smallChip,
              !customerId && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
            ]}
          >
            <Text style={[styles.smallChipText, !customerId && { color: COLORS.white }]}>None</Text>
          </Pressable>
          {filteredCustomers.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => {
                setCustomerId(c.id);
                setCustomerTouched(true);
              }}
              style={[
                styles.smallChip,
                customerId === c.id && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text
                style={[
                  styles.smallChipText,
                  customerId === c.id && { color: COLORS.white },
                ]}
              >
                {c.businessName}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Attachment References (optional)</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Input
            placeholder="e.g. swatch-sheet.pdf"
            value={attachmentLabel}
            onChangeText={setAttachmentLabel}
            containerStyle={{ flex: 1 }}
          />
          <Button
            label="Add"
            size="sm"
            variant="outline"
            onPress={() => {
              if (!attachmentLabel.trim()) return;
              setAttachments((prev) => [...prev, attachmentLabel.trim()]);
              setAttachmentLabel('');
            }}
          />
        </View>
        {attachments.length > 0 ? (
          <View style={styles.attachList}>
            {attachments.map((att, idx) => (
              <View key={`${att}-${idx}`} style={styles.attachChip}>
                <Paperclip size={12} color={COLORS.textMuted} />
                <Text style={styles.attachChipText} numberOfLines={1}>
                  {att}
                </Text>
                <Pressable
                  onPress={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${att}`}
                  hitSlop={6}
                >
                  <X size={13} color={COLORS.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Send due / overdue reminder notification</Text>
          <Switch
            value={reminderSet}
            onValueChange={setReminderSet}
            trackColor={{ false: COLORS.border, true: accent }}
          />
        </View>

        <Button
          label={
            savingTask
              ? 'Saving…'
              : editingTaskId
              ? 'Save Changes'
              : assignMode === 'team'
              ? 'Assign Group Tasks'
              : 'Assign Task'
          }
          fullWidth
          disabled={savingTask}
          accentColor={accent}
          style={{ marginTop: 14 }}
          onPress={handleSaveTask}
        />
      </BottomSheet>

      {/* Manager Team Workload Sheet */}
      <BottomSheet
        visible={workloadOpen && canMonitor}
        title="Team Workload Monitor"
        onClose={() => setWorkloadOpen(false)}
      >
        <View style={{ gap: 10 }}>
          <Input
            placeholder="Search employee or role..."
            value={workloadSearch}
            onChangeText={setWorkloadSearch}
            leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
          />
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Only employees with tasks</Text>
            <Switch
              value={workloadOnlyWithTasks}
              onValueChange={setWorkloadOnlyWithTasks}
              trackColor={{ false: COLORS.border, true: accent }}
            />
          </View>

          {visibleWorkloadRows.length === 0 ? (
            <Text style={[styles.meta, { textAlign: 'center', paddingVertical: 16 }]}>
              No matching employees found.
            </Text>
          ) : (
            visibleWorkloadRows.map((row) => {
              const total = row.open + row.overdue + row.completed;
              return (
                <View key={row.employeeId} style={styles.workloadRow}>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.title}>{row.employeeName}</Text>
                      <Text style={styles.meta}>{row.roleLabel}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {canCreate ? (
                        <Button
                          label="Assign"
                          size="sm"
                          variant="outline"
                          icon={<Plus size={12} color={COLORS.textPrimary} />}
                          onPress={() => {
                            setWorkloadOpen(false);
                            openCreate(row.employeeId);
                          }}
                        />
                      ) : null}
                      <Button
                        label="Filter"
                        size="sm"
                        variant="outline"
                        disabled={total === 0}
                        onPress={() => {
                          setOwnershipFilter('all');
                          setAssigneeFilter(row.employeeId);
                          setWorkloadOpen(false);
                        }}
                      />
                    </View>
                  </View>
                  <Text style={styles.meta}>
                    Active: {row.active} • Due Today: {row.dueToday} • Overdue: {row.overdue} • Awaiting Review: {row.awaitingReview}
                  </Text>
                  <View style={styles.chips}>
                    {row.overdue > 0 ? (
                      <Pressable
                        onPress={() => {
                          setOwnershipFilter('all');
                          setAssigneeFilter(row.employeeId);
                          setFilter('Overdue');
                          setWorkloadOpen(false);
                        }}
                        style={[styles.smallChip, { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder }]}
                      >
                        <Text style={[styles.smallChipText, { color: COLORS.dangerFg }]}>
                          View Overdue ({row.overdue})
                        </Text>
                      </Pressable>
                    ) : null}
                    {row.awaitingReview > 0 ? (
                      <Pressable
                        onPress={() => {
                          setOwnershipFilter('all');
                          setAssigneeFilter(row.employeeId);
                          setFilter('Completed');
                          setWorkloadOpen(false);
                        }}
                        style={[styles.smallChip, { backgroundColor: COLORS.successSoft, borderColor: COLORS.successFg }]}
                      >
                        <Text style={[styles.smallChipText, { color: COLORS.successFg }]}>
                          View Completed ({row.awaitingReview})
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      </BottomSheet>

      {/* Manager Daily Task Report Sheet */}
      <BottomSheet
        visible={reportOpen && canMonitor}
        title="Daily Task Summary Report"
        onClose={() => setReportOpen(false)}
      >
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { marginTop: 0 }]}>Report Date</Text>
              <DatePickerField
                value={reportDate}
                onChange={setReportDate}
                accentColor={accent}
                timeZone={tenant?.timezone}
                allowClear={false}
                accessibilityLabel="Daily report date"
              />
            </View>
            <Button
              label="Share"
              size="sm"
              accentColor={accent}
              icon={<Share2 size={13} color={COLORS.white} />}
              onPress={handleShareDailyReport}
            />
          </View>

          {workloadRows.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Pressable
                onPress={() => setReportEmployeeFilter('all')}
                style={[
                  styles.smallChip,
                  reportEmployeeFilter === 'all' && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text style={[styles.smallChipText, reportEmployeeFilter === 'all' && { color: COLORS.white }]}>
                  All Employees
                </Text>
              </Pressable>
              {workloadRows.map((row) => {
                const active = reportEmployeeFilter === row.employeeId;
                return (
                  <Pressable
                    key={row.employeeId}
                    onPress={() => setReportEmployeeFilter(active ? 'all' : row.employeeId)}
                    style={[styles.smallChip, active && { backgroundColor: accent, borderColor: accent }]}
                  >
                    <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                      {row.employeeName}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.reportHeader}>
            <Text style={styles.title}>
              {tenant?.name} — {dailyReport.date}
            </Text>
            <Text style={styles.meta}>
              Generated by {user?.name} ({user?.roleLabel}) • Scope: {scopeLabel}
            </Text>
          </View>

          <View style={styles.reportKpiRow}>
            <View style={styles.reportKpiBox}>
              <Text style={styles.reportKpiLabel}>Total Due</Text>
              <Text style={styles.reportKpiValue}>{dailyReport.totalDue}</Text>
            </View>
            <View style={styles.reportKpiBox}>
              <Text style={styles.reportKpiLabel}>Completed</Text>
              <Text style={[styles.reportKpiValue, { color: COLORS.successFg }]}>
                {dailyReport.completed}
              </Text>
            </View>
            <View style={styles.reportKpiBox}>
              <Text style={styles.reportKpiLabel}>Open</Text>
              <Text style={[styles.reportKpiValue, { color: COLORS.warningFg }]}>
                {dailyReport.open}
              </Text>
            </View>
            <View style={styles.reportKpiBox}>
              <Text style={styles.reportKpiLabel}>Overdue</Text>
              <Text style={[styles.reportKpiValue, { color: COLORS.dangerFg }]}>
                {dailyReport.overdue}
              </Text>
            </View>
          </View>

          {dailyReport.rows.length === 0 ? (
            <Text style={[styles.meta, { textAlign: 'center', paddingVertical: 12 }]}>
              No tasks due or overdue for {dailyReport.date}.
            </Text>
          ) : (
            dailyReport.rows.map((t) => (
              <View key={t.id} style={styles.workloadRow}>
                <View style={styles.topRow}>
                  <Text style={[styles.title, { flex: 1 }]}>{t.title}</Text>
                  <StatusPill label={t.derivedStatus} tone={mapStatusToTone(t.derivedStatus)} />
                </View>
                <Text style={styles.meta}>
                  {t.assigneeName}
                  {t.customerName ? ` • ${t.customerName}` : ''} • Due {t.dueTime}
                </Text>
                <Text style={styles.meta}>
                  Review: {t.reviewStatus}
                  {t.completionRemarks ? ` — ${t.completionRemarks}` : ''}
                </Text>
              </View>
            ))
          )}
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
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
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  title: { fontSize: FONT_SIZE.sm + 1, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  desc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 6, lineHeight: 18 },
  noteText: { fontSize: 11, color: COLORS.infoFg, marginTop: 4, fontStyle: 'italic' },
  remarksText: { fontSize: 11, color: COLORS.successFg, marginTop: 3 },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  attachList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  attachChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: '100%',
  },
  attachChipText: { fontSize: 11, color: COLORS.textPrimary, fontWeight: '500', flexShrink: 1 },
  infoBox: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.successSoft,
    gap: 2,
  },
  infoBoxLabel: { fontSize: 11, fontWeight: '700', color: COLORS.successFg },
  infoBoxText: { fontSize: FONT_SIZE.xs, color: COLORS.textPrimary },
  reviewSection: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: 8,
  },
  sectionTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  reviewBtns: { flexDirection: 'row', gap: 8 },
  helperText: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  segmentText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 8,
  },
  switchLabel: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading },
  workloadRow: { padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, gap: 4 },
  reportHeader: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  reportKpiRow: { flexDirection: 'row', gap: 6 },
  reportKpiBox: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  reportKpiLabel: { fontSize: 9, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  reportKpiValue: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  btnGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
});
