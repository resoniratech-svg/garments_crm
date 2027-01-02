import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Download,
  Eye,
  FileText,
  Lock,
  Paperclip,
  Plus,
  Printer,
  Search,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCustomerPayload,
  type BackendTaskPayload,
  backendCustomerToFrontend,
  backendTaskToFrontend,
  userAccountToEmployeeFallback,
} from '@/services/crmMapper';
import {
  type BackendTeamPayload,
  type UsersListResponse,
  backendTeamToTeamRecord,
  backendUserToEmployeeRecord,
  unwrapUsersList,
} from '@/services/rbacMapper';
import { getTodayIsoDate } from '@/utils/gps';
import {
  CustomerRecord,
  EmployeeRecord,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TeamRecord,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

const TASK_STATUSES: TaskStatus[] = ['Pending', 'In Progress', 'Completed', 'Overdue'];
const EDITABLE_TASK_STATUSES: TaskStatus[] = ['Pending', 'In Progress', 'Completed'];

export const TasksPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const requireActiveShift = useAppStore((s) => s.requireActiveShift);
  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();
  const canViewTasks = can('tasks', 'view');

  const [rawTasks, setRawTasks] = useState<
    Array<TaskRecord & { derivedBackendStatus?: TaskStatus }>
  >([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'mine' | 'team'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');

  // Short Create Task Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [assignMode, setAssignMode] = useState<'individual' | 'team'>('individual');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    priority: 'High' as TaskPriority,
    dueDate: getTodayIsoDate(),
    dueTime: '17:00',
    assigneeId: '',
    customerId: '',
    attachmentName: '',
    reminderSet: true,
  });

  // Workload & Daily Report Drawers
  const [workloadOpen, setWorkloadOpen] = useState(false);
  const [workloadSearch, setWorkloadSearch] = useState('');
  const [workloadOnlyWithTasks, setWorkloadOnlyWithTasks] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportDate, setReportDate] = useState(getTodayIsoDate);
  const [reportEmployeeFilter, setReportEmployeeFilter] = useState<string>('all');

  // Detail / Progress / Review Drawer
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<TaskStatus>('In Progress');
  const [progressNote, setProgressNote] = useState('');
  const [completionRemarks, setCompletionRemarks] = useState('');

  const loadTasksData = useCallback(async () => {
    if (!canViewTasks) return;
    try {
      const [taskRes, userRes, teamRes, custRes] = await Promise.all([
        apiRequest<{ items: BackendTaskPayload[] }>('/tasks?pageSize=100'),
        apiRequest<UsersListResponse>('/users?pageSize=100').catch(() => []),
        apiRequest<{ items: BackendTeamPayload[] }>('/teams').catch(() => ({
          items: [] as BackendTeamPayload[],
        })),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
          items: [] as BackendCustomerPayload[],
        })),
      ]);

      const seenTaskIds = new Set<string>();
      const seenTaskSignatures = new Set<string>();
      setRawTasks(
        (taskRes.items ?? [])
          .map((t) => ({
            ...backendTaskToFrontend(t),
            derivedBackendStatus:
              t.derivedStatus === 'OVERDUE'
                ? ('Overdue' as const)
                : t.derivedStatus === 'COMPLETED'
                ? ('Completed' as const)
                : t.derivedStatus === 'IN_PROGRESS'
                ? ('In Progress' as const)
                : ('Pending' as const),
          }))
          .filter((t) => {
            if (seenTaskIds.has(t.id)) return false;
            seenTaskIds.add(t.id);
            const signature = [
              t.title.trim().toLowerCase(),
              t.assigneeId,
              t.dueDate,
              t.dueTime ?? '',
              t.priority,
              t.status,
              t.customerId ?? '',
            ].join('|');
            if (seenTaskSignatures.has(signature)) return false;
            seenTaskSignatures.add(signature);
            return true;
          })
      );

      const mappedEmps = unwrapUsersList(userRes).map((u) => backendUserToEmployeeRecord(u));
      if (mappedEmps.length === 0 && user) {
        mappedEmps.push(userAccountToEmployeeFallback(user));
      }
      setEmployees(mappedEmps);
      setTeams((teamRes.items ?? []).map(backendTeamToTeamRecord));
      setCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load tasks',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canViewTasks, addToast, user]);

  useEffect(() => {
    loadTasksData();
  }, [loadTasksData]);

  const taskScope = scopeOf('tasks');

  // Derive Overdue dynamically from dueDate or backend status
  const scopedTasks = useMemo(() => {
    const todayIso = getTodayIsoDate();
    return rawTasks.map((t) => ({
      ...t,
      derivedStatus:
        t.derivedBackendStatus ??
        (t.status === 'Completed'
          ? ('Completed' as const)
          : t.dueDate < todayIso
          ? ('Overdue' as const)
          : t.status),
    }));
  }, [rawTasks]);

  const canMonitor =
    user?.roleCategory === 'company_super_admin' ||
    hasCapability('monitorActivity') ||
    can('tasks', 'approve');

  const ownershipFilteredTasks = useMemo(() => {
    if (!canMonitor || ownershipFilter === 'all') return scopedTasks;
    if (ownershipFilter === 'mine') return scopedTasks.filter((t) => t.assigneeId === user?.id);
    return scopedTasks.filter((t) => t.assigneeId !== user?.id);
  }, [scopedTasks, canMonitor, ownershipFilter, user?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ownershipFilteredTasks.filter((t) => {
      if (statusFilter !== 'all' && t.derivedStatus !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.assigneeName} ${t.customerName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ownershipFilteredTasks, statusFilter, priorityFilter, search]);

  const workloadRows = useMemo(() => {
    const map = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        roleLabel: string;
        active: number;
        dueToday: number;
        overdue: number;
        awaitingReview: number;
      }
    >();
    employees
      .filter((e) => e.status === 'active')
      .forEach((e) => {
        if (
          user?.roleCategory === 'company_super_admin' ||
          taskScope === 'company' ||
          (taskScope === 'branch' && e.branchId === user?.branchId) ||
          (taskScope === 'direct_reports' &&
            (e.id === user?.id || directReportIds.includes(e.id))) ||
          e.id === user?.id
        ) {
          map.set(e.id, {
            employeeId: e.id,
            employeeName: e.name,
            roleLabel: e.roleLabel,
            active: 0,
            dueToday: 0,
            overdue: 0,
            awaitingReview: 0,
          });
        }
      });
    scopedTasks.forEach((t) => {
      const row = map.get(t.assigneeId) ?? {
        employeeId: t.assigneeId,
        employeeName: t.assigneeName,
        roleLabel: 'Staff',
        active: 0,
        dueToday: 0,
        overdue: 0,
        awaitingReview: 0,
      };
      if (t.derivedStatus === 'Completed') {
        if (t.reviewStatus === 'Not Reviewed') row.awaitingReview += 1;
      } else if (t.derivedStatus === 'Overdue') {
        row.overdue += 1;
      } else {
        row.active += 1;
        if (t.dueDate === getTodayIsoDate()) row.dueToday += 1;
      }
      map.set(t.assigneeId, row);
    });
    return Array.from(map.values()).sort(
      (a, b) =>
        b.overdue - a.overdue ||
        b.active - a.active ||
        b.awaitingReview - a.awaitingReview ||
        a.employeeName.localeCompare(b.employeeName)
    );
  }, [employees, scopedTasks, user, taskScope, directReportIds]);

  const dailyReportScoped = useMemo(
    () =>
      scopedTasks.filter(
        (t) => reportEmployeeFilter === 'all' || t.assigneeId === reportEmployeeFilter
      ),
    [scopedTasks, reportEmployeeFilter]
  );

  const dailyDueTasks = useMemo(
    () => dailyReportScoped.filter((t) => t.dueDate === reportDate),
    [dailyReportScoped, reportDate]
  );

  const dailyOverdueBacklog = useMemo(
    () =>
      dailyReportScoped.filter(
        (t) => t.derivedStatus === 'Overdue' && t.dueDate < reportDate
      ),
    [dailyReportScoped, reportDate]
  );

  const dailyReportRows = useMemo(
    () => [...dailyDueTasks, ...dailyOverdueBacklog],
    [dailyDueTasks, dailyOverdueBacklog]
  );

  const selectedTask = useMemo(
    () => scopedTasks.find((t) => t.id === selectedTaskId) ?? null,
    [scopedTasks, selectedTaskId]
  );

  if (!tenant || !user) return null;

  if (!can('tasks', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Tasks' }]}
          title="Tasks & Follow-Ups"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Tasks Restricted"
              description="Your role does not permit viewing tasks."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const canCreateTask = can('tasks', 'create') || hasCapability('createAssignTasks');
  const assignableEmployees = employees.filter((e) => {
    if (e.status !== 'active') return false;
    if (user.roleCategory === 'company_super_admin' || taskScope === 'company') return true;
    if (taskScope === 'branch') return e.branchId === user.branchId;
    if (taskScope === 'direct_reports') return e.id === user.id || directReportIds.includes(e.id);
    return e.id === user.id;
  });

  const teamOptions = useMemo(() => {
    const groups: Array<{
      id: string;
      label: string;
      memberIds: string[];
      teamId?: string;
      teamName?: string;
    }> = [];
    const assignableSet = new Set(assignableEmployees.map((e) => e.id));

    teams
      .filter((tm) => tm.status === 'Active')
      .forEach((tm) => {
        const permittedMembers = tm.memberIds.filter((id) => assignableSet.has(id));
        if (permittedMembers.length > 0) {
          groups.push({
            id: `team:${tm.id}`,
            label: tm.name,
            memberIds: permittedMembers,
            teamId: tm.id,
            teamName: tm.name,
          });
        }
      });

    if (directReportIds.length > 0) {
      const drMembers = assignableEmployees
        .filter((e) => directReportIds.includes(e.id))
        .map((e) => e.id);
      if (drMembers.length > 0) {
        groups.push({ id: 'direct_reports', label: 'My Direct Reports', memberIds: drMembers });
      }
    }
    const salesMembers = assignableEmployees
      .filter((e) => e.roleCategory === 'sales_manager' || e.roleCategory === 'field_sales_executive')
      .map((e) => e.id);
    if (salesMembers.length > 0) {
      groups.push({ id: 'sales_team', label: 'Sales Team', memberIds: salesMembers });
    }
    tenant.branches.forEach((b) => {
      const bMembers = assignableEmployees.filter((e) => e.branchId === b.id).map((e) => e.id);
      if (bMembers.length > 1) {
        groups.push({ id: `branch:${b.id}`, label: `${b.name} Team`, memberIds: bMembers });
      }
    });
    return groups;
  }, [teams, assignableEmployees, directReportIds, tenant.branches]);

  const defaultStaff =
    assignableEmployees.find((e) => e.roleCategory === 'field_sales_executive') ??
    assignableEmployees[0] ??
    user;

  const openCreate = (presetAssigneeId?: string) => {
    if (!requireActiveShift()) return;
    setAssignMode('individual');
    setSelectedTeamId(teamOptions[0]?.id ?? '');
    setNewTask({
      title: '',
      description: '',
      priority: 'High',
      dueDate: getTodayIsoDate(),
      dueTime: '17:00',
      assigneeId: presetAssigneeId || defaultStaff.id,
      customerId: '',
      attachmentName: '',
      reminderSet: true,
    });
    setCreateOpen(true);
  };

  const openTaskDetail = (task: (typeof scopedTasks)[number]) => {
    setSelectedTaskId(task.id);
    setEditStatus(task.derivedStatus === 'Overdue' ? 'In Progress' : task.derivedStatus);
    setProgressNote(task.progressNote ?? '');
    setCompletionRemarks(task.completionRemarks ?? '');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !newTask.title.trim()) return;

    const assigneeIds =
      assignMode === 'team'
        ? teamOptions.find((t) => t.id === selectedTeamId)?.memberIds ?? []
        : [newTask.assigneeId || user.id];
    if (assigneeIds.length === 0) return;

    setSaving(true);
    try {
      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title: newTask.title.trim(),
          description:
            newTask.description.trim() || 'Follow up and update progress before due time.',
          priority: newTask.priority,
          dueDate: newTask.dueDate,
          dueTime: newTask.dueTime || null,
          assigneeIds,
          customerId: newTask.customerId || null,
          attachmentName: newTask.attachmentName.trim() || null,
          reminderSet: newTask.reminderSet,
        },
      });
      await loadTasksData();
      setCreateOpen(false);
      addToast({
        title: `Task${assigneeIds.length > 1 ? 's' : ''} created`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Failed to create task',
        description: err instanceof ApiError ? err.message : 'Unable to save task.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleProgressSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask) return;
    setSaving(true);
    try {
      await apiRequest(`/tasks/${selectedTask.id}/progress`, {
        method: 'PATCH',
        body: {
          status: editStatus,
          progressNote: progressNote.trim() || null,
          completionRemarks: completionRemarks.trim() || null,
        },
      });
      await loadTasksData();
      setSelectedTaskId(null);
      addToast({ title: 'Task progress updated', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to update task',
        description: err instanceof ApiError ? err.message : 'Unable to update task.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReviewTask = async (
    taskId: string,
    reviewStatus: 'VERIFIED' | 'FOLLOW_UP_REQUESTED'
  ) => {
    setSaving(true);
    try {
      await apiRequest(`/tasks/${taskId}/review`, {
        method: 'POST',
        body: { reviewStatus },
      });
      await loadTasksData();
      setSelectedTaskId(null);
      addToast({
        title:
          reviewStatus === 'VERIFIED' ? 'Task completion verified' : 'Follow-up requested',
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Review action failed',
        description: err instanceof ApiError ? err.message : 'Unable to review task.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const statusTone = (st: TaskStatus) => {
    if (st === 'Completed') return 'success';
    if (st === 'In Progress') return 'info';
    if (st === 'Overdue') return 'danger';
    return 'warning';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'CRM & Activities' },
          { label: 'Tasks' },
        ]}
        title="Tasks"
        description="Assign tasks, track deadlines, and monitor team execution."
        badge={<StatusPill tone="accent">{scopedTasks.length} Tasks</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canMonitor && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setWorkloadSearch('');
                  setWorkloadOpen(true);
                }}
              >
                <Users className="w-3.5 h-3.5" />
                Team Workload
              </Button>
            )}
            {canMonitor && (
              <Button size="sm" variant="outline" onClick={() => setReportOpen(true)}>
                <FileText className="w-3.5 h-3.5" />
                Daily report
              </Button>
            )}
            {canCreateTask && (
              <Button size="sm" onClick={() => openCreate()}>
                <Plus className="w-3.5 h-3.5" />
                Create & Assign Task
              </Button>
            )}
          </div>
        }
      />

      {/* Search & Filter Toolbar */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search task title, assigned to, or customer..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {canMonitor && (
              <select
                value={ownershipFilter}
                onChange={(e) => setOwnershipFilter(e.target.value as 'all' | 'mine' | 'team')}
                aria-label="Filter tasks by ownership"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Tasks ({scopedTasks.length})</option>
                <option value="mine">
                  My Tasks ({scopedTasks.filter((t) => t.assigneeId === user.id).length})
                </option>
                <option value="team">
                  {user.roleCategory === 'company_super_admin' || taskScope === 'company'
                    ? 'Company Tasks'
                    : taskScope === 'branch'
                    ? 'Branch Tasks'
                    : 'Team Tasks'}{' '}
                  ({scopedTasks.filter((t) => t.assigneeId !== user.id).length})
                </option>
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter tasks by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses ({ownershipFilteredTasks.length})</option>
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st} ({ownershipFilteredTasks.filter((t) => t.derivedStatus === st).length})
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label="Filter tasks by priority"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Tasks List View */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<ClipboardList className="w-6 h-6" />}
              title="No tasks in view"
              description="Create a task or adjust your filters."
            />
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Task</th>
                  <th className="py-3 px-4">Assigned To</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Due</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button type="button" onClick={() => openTaskDetail(t)} className="text-left group">
                        <p className="font-semibold text-slate-900 group-hover:text-accent">{t.title}</p>
                        {t.customerName && (
                          <p className="text-xs text-slate-500 mt-0.5">{t.customerName}</p>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {t.assigneeName}
                      {t.assigneeId === user.id && (
                        <span className="ml-1 text-xs font-normal text-slate-400">(You)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={
                          t.priority === 'High'
                            ? 'text-[13px] font-semibold text-rose-600'
                            : t.priority === 'Medium'
                            ? 'text-[13px] font-semibold text-amber-600'
                            : 'text-[13px] font-medium text-slate-600'
                        }
                      >
                        {t.priority}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap font-mono">
                      {t.dueDate} {t.dueTime}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill tone={statusTone(t.derivedStatus)}>{t.derivedStatus}</StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openTaskDetail(t)}
                        title="View & Update Task"
                        aria-label={`View task ${t.title}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Short Create & Assign Task Modal */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create & Assign Task"
        subtitle="Fires assignee notification & syncs deadline directly to Calendar"
        size="md"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Task Title *</label>
            <input
              required
              type="text"
              value={newTask.title}
              onChange={(e) => setNewTask({ ...newTask, title: e.target.value })}
              placeholder="e.g. Confirm Q1 dispatch schedule with Vertex Logistics"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>

          {teamOptions.length > 0 && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">Assignment Type</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAssignMode('individual')}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    assignMode === 'individual'
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Individual Employee
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignMode('team');
                    if (!selectedTeamId && teamOptions[0]) setSelectedTeamId(teamOptions[0].id);
                  }}
                  className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                    assignMode === 'team'
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Team / Group
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              {assignMode === 'team' && teamOptions.length > 0 ? (
                <>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Assign To (Team) *
                  </label>
                  <select
                    value={selectedTeamId}
                    onChange={(e) => setSelectedTeamId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {teamOptions.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.label} ({tm.memberIds.length} members)
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Assign To (Employee) *
                  </label>
                  <select
                    value={newTask.assigneeId}
                    onChange={(e) => setNewTask({ ...newTask, assigneeId: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {assignableEmployees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.roleLabel})
                      </option>
                    ))}
                  </select>
                </>
              )}
              <p className="text-[11px] text-slate-500 mt-1">
                Assigned by: <strong className="text-slate-700">{user.name}</strong>
              </p>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Priority</label>
              <select
                value={newTask.priority}
                onChange={(e) => setNewTask({ ...newTask, priority: e.target.value as TaskPriority })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Due Date *</label>
              <input
                required
                type="date"
                value={newTask.dueDate}
                onChange={(e) => setNewTask({ ...newTask, dueDate: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Due Time</label>
              <input
                type="time"
                value={newTask.dueTime}
                onChange={(e) => setNewTask({ ...newTask, dueTime: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Related Customer (Optional)</label>
            <select
              value={newTask.customerId}
              onChange={(e) => setNewTask({ ...newTask, customerId: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">None</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Description & Instructions</label>
              <textarea
                rows={3}
                value={newTask.description}
                onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                placeholder="Step-by-step instructions or acceptance context..."
                className="w-full p-2.5 rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Attachment Filename</label>
              <input
                type="text"
                value={newTask.attachmentName}
                onChange={(e) => setNewTask({ ...newTask, attachmentName: e.target.value })}
                placeholder="e.g. Account-Brief-Q1.pdf"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={newTask.reminderSet}
                onChange={(e) => setNewTask({ ...newTask, reminderSet: e.target.checked })}
                className="rounded border-slate-300 text-accent"
              />
              <span>Send due / overdue reminder notification</span>
            </label>
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={saving}>
              {saving ? 'Assigning...' : 'Assign Task'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Task Progress & Admin Review Drawer */}
      <Drawer
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTaskId(null)}
        title={selectedTask?.title ?? ''}
        subtitle={
          selectedTask
            ? `Assigned to ${selectedTask.assigneeName} • Created by ${selectedTask.createdByName}`
            : undefined
        }
        size="md"
      >
        {selectedTask &&
          (() => {
            const isAssignee = selectedTask.assigneeId === user.id;
            const isLocked =
              selectedTask.derivedStatus === 'Completed' ||
              selectedTask.reviewStatus === 'Verified';
            return (
              <div className="space-y-5 text-sm">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <StatusPill tone={statusTone(selectedTask.derivedStatus)}>
                      {selectedTask.derivedStatus}
                    </StatusPill>
                    <span className="text-slate-500">
                      Due {selectedTask.dueDate} {selectedTask.dueTime}
                    </span>
                  </div>
                  <p className="text-slate-700 pt-1">{selectedTask.description}</p>
                  {selectedTask.customerName && (
                    <p className="text-slate-500">
                      Customer: <strong className="text-slate-800">{selectedTask.customerName}</strong>
                    </p>
                  )}
                  {selectedTask.progressNote && (
                    <p className="text-slate-500">
                      Progress Note: <span className="text-slate-800">{selectedTask.progressNote}</span>
                    </p>
                  )}
                  {selectedTask.completionRemarks && (
                    <p className="text-slate-500">
                      Completion Remarks:{' '}
                      <span className="text-slate-800">{selectedTask.completionRemarks}</span>
                    </p>
                  )}
                  {selectedTask.attachments.length > 0 && (
                    <p className="text-slate-500 flex items-center gap-1 pt-1">
                      <Paperclip className="w-3.5 h-3.5" /> {selectedTask.attachments.join(', ')}
                    </p>
                  )}
                </div>

                {isAssignee && !isLocked && (
                  <form onSubmit={handleProgressSave} className="space-y-3.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Update Task Status
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {EDITABLE_TASK_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    {editStatus !== 'Completed' ? (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Progress Note
                        </label>
                        <textarea
                          rows={2}
                          value={progressNote}
                          onChange={(e) => setProgressNote(e.target.value)}
                          placeholder="Add status update for supervisor..."
                          className="w-full p-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Completion Remarks
                        </label>
                        <textarea
                          rows={2}
                          value={completionRemarks}
                          onChange={(e) => setCompletionRemarks(e.target.value)}
                          placeholder="Summary when task is completed..."
                          className="w-full p-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                    )}
                    <Button type="submit" className="w-full" disabled={saving}>
                      {saving ? 'Saving...' : 'Save Progress Update'}
                    </Button>
                  </form>
                )}

                {isAssignee && isLocked && (
                  <p className="text-xs text-slate-500">
                    {selectedTask.reviewStatus === 'Verified'
                      ? 'This task is completed and verified.'
                      : 'Marked completed — awaiting manager or creator verification.'}
                  </p>
                )}

                <div className="pt-4 border-t border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-900">Admin / Manager Completion Review</p>
                    <StatusPill
                      tone={selectedTask.reviewStatus === 'Verified' ? 'success' : 'neutral'}
                      hideIcon
                    >
                      {selectedTask.reviewStatus}
                    </StatusPill>
                  </div>
                  {canMonitor && !isAssignee ? (
                    selectedTask.reviewStatus === 'Verified' ? (
                      <p className="text-xs text-slate-500">
                        Completion verified. No further action needed.
                      </p>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={saving}
                            onClick={() =>
                              handleReviewTask(selectedTask.id, 'FOLLOW_UP_REQUESTED')
                            }
                          >
                            Request Follow-up
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={saving || selectedTask.derivedStatus !== 'Completed'}
                            onClick={() => handleReviewTask(selectedTask.id, 'VERIFIED')}
                          >
                            Verify Completion
                          </Button>
                        </div>
                        {selectedTask.derivedStatus !== 'Completed' && (
                          <p className="text-[11px] text-slate-500">
                            Verify Completion is enabled once the assignee marks the task Completed.
                          </p>
                        )}
                      </>
                    )
                  ) : (
                    <p className="text-xs text-slate-500">
                      {isAssignee
                        ? 'Only a manager or creator other than the assignee can verify completion.'
                        : 'Awaiting manager or admin verification.'}
                    </p>
                  )}
                </div>
              </div>
            );
          })()}
      </Drawer>

      {/* Team Workload Modal */}
      <Drawer
        open={workloadOpen && canMonitor}
        onClose={() => setWorkloadOpen(false)}
        title="Team Workload Monitor"
        subtitle="Active load, due today, overdue, and awaiting-review counts per employee — click any count to filter or assign directly"
        size="lg"
        warnOnUnsavedChanges={false}
      >
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={workloadSearch}
                onChange={(e) => setWorkloadSearch(e.target.value)}
                placeholder="Search employee or role..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={workloadOnlyWithTasks}
                onChange={(e) => setWorkloadOnlyWithTasks(e.target.checked)}
                className="rounded border-slate-300 text-accent"
              />
              <span>Only employees with active/review tasks</span>
            </label>
          </div>

          {(() => {
            const q = workloadSearch.trim().toLowerCase();
            const visibleRows = workloadRows.filter((row) => {
              const total = row.active + row.overdue + row.awaitingReview;
              if (workloadOnlyWithTasks && total === 0) return false;
              if (q && !`${row.employeeName} ${row.roleLabel}`.toLowerCase().includes(q)) {
                return false;
              }
              return true;
            });

            if (visibleRows.length === 0) {
              return (
                <p className="text-xs text-slate-500 py-6 text-center border border-slate-200 rounded-lg bg-slate-50/60">
                  No matching employees found.
                </p>
              );
            }

            const jumpToEmployeeTasks = (employeeName: string, status: string) => {
              setOwnershipFilter('all');
              setStatusFilter(status);
              setSearch(employeeName);
              setWorkloadOpen(false);
            };

            return (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white max-h-[55vh] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12px] font-semibold text-slate-700">
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-3 text-center">Active</th>
                      <th className="py-2.5 px-3 text-center">Due Today</th>
                      <th className="py-2.5 px-3 text-center">Overdue</th>
                      <th className="py-2.5 px-3 text-center">Awaiting Review</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRows.map((row) => (
                      <tr key={row.employeeId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => jumpToEmployeeTasks(row.employeeName, 'all')}
                            className="text-left group"
                          >
                            <p className="font-semibold text-slate-900 group-hover:text-accent">
                              {row.employeeName}
                            </p>
                            <p className="text-[11px] text-slate-500">{row.roleLabel}</p>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {row.active > 0 ? (
                            <button
                              type="button"
                              onClick={() => jumpToEmployeeTasks(row.employeeName, 'all')}
                              className="font-semibold text-amber-700 hover:underline"
                            >
                              {row.active}
                            </button>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          <span
                            className={
                              row.dueToday > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'
                            }
                          >
                            {row.dueToday}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {row.overdue > 0 ? (
                            <button
                              type="button"
                              onClick={() => jumpToEmployeeTasks(row.employeeName, 'Overdue')}
                              className="font-semibold text-rose-700 hover:underline"
                            >
                              {row.overdue}
                            </button>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {row.awaitingReview > 0 ? (
                            <button
                              type="button"
                              onClick={() => jumpToEmployeeTasks(row.employeeName, 'Completed')}
                              className="font-semibold text-emerald-700 hover:underline"
                            >
                              {row.awaitingReview}
                            </button>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {canCreateTask && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setWorkloadOpen(false);
                                openCreate(row.employeeId);
                              }}
                            >
                              <Plus className="w-3 h-3" />
                              Assign
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      </Drawer>

      {/* Printable Daily Task Summary Report Modal */}
      <Drawer
        open={reportOpen && canMonitor}
        onClose={() => setReportOpen(false)}
        title="Daily Task Summary Report"
        subtitle={`${tenant.name} • Review, export, or print daily task execution`}
        size="lg"
        warnOnUnsavedChanges={false}
      >
        {(() => {
          const scopeLabel =
            user.roleCategory === 'company_super_admin' || taskScope === 'company'
              ? 'Company'
              : taskScope === 'branch'
              ? 'Branch'
              : 'Direct Reports';

          const handleExportCsv = () => {
            const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
            const headers = [
              'Task',
              'Customer',
              'Assigned To',
              'Priority',
              'Due Date',
              'Due Time',
              'Status',
              'Review Status',
              'Remarks',
            ];
            const lines = [
              headers.map(esc).join(','),
              ...dailyReportRows.map((t) =>
                [
                  t.title,
                  t.customerName ?? '',
                  t.assigneeName,
                  t.priority,
                  t.dueDate,
                  t.dueTime,
                  t.derivedStatus,
                  t.reviewStatus,
                  t.completionRemarks || t.progressNote || '',
                ]
                  .map(esc)
                  .join(',')
              ),
            ];
            const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `daily-task-report-${reportDate}.csv`;
            a.click();
            URL.revokeObjectURL(url);
          };

          const handlePrintReport = () => {
            const rowsHtml = dailyReportRows
              .map(
                (t) => `<tr>
                  <td><strong>${t.title}</strong>${t.customerName ? `<div class="sub">${t.customerName}</div>` : ''}</td>
                  <td class="nowrap">${t.assigneeName}</td>
                  <td class="nowrap">${t.dueDate} ${t.dueTime}</td>
                  <td class="nowrap">${t.derivedStatus}</td>
                  <td>${t.reviewStatus}${t.completionRemarks ? ` — ${t.completionRemarks}` : t.progressNote ? ` — ${t.progressNote}` : ''}</td>
                </tr>`
              )
              .join('');
            const html = `<!doctype html><html><head><title>Daily Task Report - ${reportDate}</title>
              <style>
                body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#0f172a;font-size:13px}
                h2{margin:0 0 4px} .meta{color:#475569;margin-bottom:16px}
                table{width:100%;border-collapse:collapse}
                th,td{border:1px solid #e2e8f0;padding:8px 10px;text-align:left;vertical-align:top}
                th{background:#f8fafc;font-weight:600}
                .nowrap{white-space:nowrap}
                .sub{font-size:11px;color:#64748b;margin-top:2px}
              </style></head><body>
              <h2>${tenant.name} — Daily Work Summary (${reportDate})</h2>
              <div class="meta">Generated by ${user.name} (${user.roleLabel}) • Scope: ${scopeLabel}</div>
              <table><thead><tr><th>Task</th><th>Assigned To</th><th>Due</th><th>Status</th><th>Review / Remarks</th></tr></thead>
              <tbody>${rowsHtml || '<tr><td colspan="5">No tasks for this selection.</td></tr>'}</tbody></table>
              </body></html>`;

            const iframe = document.createElement('iframe');
            iframe.style.position = 'fixed';
            iframe.style.right = '0';
            iframe.style.bottom = '0';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = '0';
            document.body.appendChild(iframe);
            const doc = iframe.contentWindow?.document;
            if (!doc || !iframe.contentWindow) {
              document.body.removeChild(iframe);
              return;
            }
            doc.open();
            doc.write(html);
            doc.close();
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
            setTimeout(() => {
              if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            }, 1000);
          };

          return (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between gap-2.5 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    aria-label="Report date"
                    className="h-9 px-3 rounded-lg border border-slate-200 font-mono text-sm bg-white"
                  />
                  <select
                    value={reportEmployeeFilter}
                    onChange={(e) => setReportEmployeeFilter(e.target.value)}
                    aria-label="Filter report by employee"
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
                  >
                    <option value="all">All Employees</option>
                    {workloadRows.map((row) => (
                      <option key={row.employeeId} value={row.employeeId}>
                        {row.employeeName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={dailyReportRows.length === 0}
                    onClick={handleExportCsv}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </Button>
                  <Button size="sm" onClick={handlePrintReport}>
                    <Printer className="w-3.5 h-3.5" />
                    Print Report
                  </Button>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="border-b border-slate-200 pb-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    {tenant.name} — Daily Work Summary ({reportDate})
                  </h4>
                  <p className="text-[13px] text-slate-600">
                    Generated by {user.name} ({user.roleLabel}) • Scope: {scopeLabel}
                  </p>
                </div>

                {dailyReportRows.length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">
                    No tasks due or overdue for {reportDate}.
                  </p>
                ) : (
                  <div className="overflow-x-auto bg-white rounded-lg border border-slate-200">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/90 text-[12px] font-semibold text-slate-700">
                          <th className="py-2 px-3">Task</th>
                          <th className="py-2 px-3">Assigned To</th>
                          <th className="py-2 px-3">Due</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Review / Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dailyReportRows.map((t) => {
                          const note = t.completionRemarks || t.progressNote;
                          return (
                            <tr key={t.id}>
                              <td className="py-2 px-3 font-medium text-slate-900">
                                {t.title}
                                {t.customerName && (
                                  <span className="block text-[11px] text-slate-500 font-normal">
                                    {t.customerName}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                                {t.assigneeName}
                              </td>
                              <td className="py-2 px-3 text-slate-600 whitespace-nowrap font-mono">
                                {t.dueDate}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <StatusPill tone={statusTone(t.derivedStatus)} hideIcon>
                                  {t.derivedStatus}
                                </StatusPill>
                              </td>
                              <td className="py-2 px-3 text-slate-600">
                                {t.reviewStatus}
                                {note ? ` — ${note}` : ''}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
