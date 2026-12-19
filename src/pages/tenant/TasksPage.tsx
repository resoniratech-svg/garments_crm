import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  Lock,
  Paperclip,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, deriveTaskStatus } from '@/data/crmOpsData';
import { TaskPriority, TaskStatus } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  SearchableSelect,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

const TASK_STATUSES: TaskStatus[] = ['Pending', 'In Progress', 'Completed', 'Overdue'];

export const TasksPage: React.FC = () => {
  const navigate = useNavigate();
  const allTasks = useAppStore((s) => s.tenantTasks[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const teams = useAppStore((s) => s.tenantTeams[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);

  const createTask = useAppStore((s) => s.createTask);
  const updateTaskProgress = useAppStore((s) => s.updateTaskProgress);
  const reviewTaskCompletion = useAppStore((s) => s.reviewTaskCompletion);

  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');

  // Short Create Task Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [assignMode, setAssignMode] = useState<'individual' | 'team'>('individual');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    priority: 'High' as TaskPriority,
    dueDate: '2026-12-11',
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
  const [reportDate, setReportDate] = useState(CRM_TODAY_DATE);

  // Detail / Progress / Review Drawer
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<TaskStatus>('In Progress');
  const [progressNote, setProgressNote] = useState('');
  const [completionRemarks, setCompletionRemarks] = useState('');

  const taskScope = scopeOf('tasks');
  const rawScopedTasks = useMemo(
    () => filterByDataScope(allTasks, user, taskScope, directReportIds),
    [allTasks, user, taskScope, directReportIds]
  );

  // Derive Overdue dynamically from dueDate
  const scopedTasks = useMemo(
    () =>
      rawScopedTasks.map((t) => ({
        ...t,
        derivedStatus: deriveTaskStatus(t, CRM_TODAY_DATE),
      })),
    [rawScopedTasks]
  );

  const canMonitor =
    user?.roleCategory === 'company_super_admin' ||
    hasCapability('monitorActivity') ||
    can('tasks', 'approve');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedTasks.filter((t) => {
      if (statusFilter !== 'all' && t.derivedStatus !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.assigneeName} ${t.customerName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedTasks, statusFilter, priorityFilter, assigneeFilter, search]);

  const workloadRows = useMemo(() => {
    const map = new Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        roleLabel: string;
        open: number;
        overdue: number;
        completed: number;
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
            open: 0,
            overdue: 0,
            completed: 0,
          });
        }
      });
    scopedTasks.forEach((t) => {
      const row = map.get(t.assigneeId) ?? {
        employeeId: t.assigneeId,
        employeeName: t.assigneeName,
        roleLabel: 'Staff',
        open: 0,
        overdue: 0,
        completed: 0,
      };
      if (t.derivedStatus === 'Completed') row.completed += 1;
      else if (t.derivedStatus === 'Overdue') row.overdue += 1;
      else row.open += 1;
      map.set(t.assigneeId, row);
    });
    return Array.from(map.values()).sort(
      (a, b) => b.overdue - a.overdue || b.open - a.open || a.employeeName.localeCompare(b.employeeName)
    );
  }, [employees, scopedTasks, user, taskScope, directReportIds]);

  const dailyReportRows = useMemo(
    () => scopedTasks.filter((t) => t.dueDate === reportDate),
    [scopedTasks, reportDate]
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

  const myTeams = useMemo(
    () => teams.filter((tm) => tm.status === 'Active' && tm.memberIds.includes(user?.id ?? '')),
    [teams, user?.id]
  );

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

  const openCreate = () => {
    setShowMoreOptions(false);
    setAssignMode('individual');
    setSelectedTeamId(teamOptions[0]?.id ?? '');
    setNewTask({
      title: '',
      description: '',
      priority: 'High',
      dueDate: '2026-12-11',
      dueTime: '17:00',
      assigneeId: defaultStaff.id,
      customerId: '',
      attachmentName: '',
      reminderSet: true,
    });
    setCreateOpen(true);
  };

  const openTaskDetail = (task: (typeof scopedTasks)[number]) => {
    setSelectedTaskId(task.id);
    setEditStatus(task.derivedStatus);
    setProgressNote(task.progressNote ?? '');
    setCompletionRemarks(task.completionRemarks ?? '');
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTask.title.trim()) return;
    const cust = customers.find((c) => c.id === newTask.customerId);
    const basePayload = {
      title: newTask.title.trim(),
      description: newTask.description.trim() || 'Follow up and update progress before due time.',
      priority: newTask.priority,
      status: 'Pending' as const,
      dueDate: newTask.dueDate,
      dueTime: newTask.dueTime,
      createdById: user.id,
      createdByName: user.name,
      customerId: cust?.id,
      customerName: cust?.businessName,
      attachments: newTask.attachmentName.trim() ? [newTask.attachmentName.trim()] : [],
      reminderSet: newTask.reminderSet,
    };

    if (assignMode === 'team') {
      const team = teamOptions.find((t) => t.id === selectedTeamId);
      if (!team || team.memberIds.length === 0) return;
      team.memberIds.forEach((memberId) => {
        const emp = employees.find((x) => x.id === memberId);
        if (!emp) return;
        createTask({
          ...basePayload,
          assigneeType: 'direct_reports',
          assigneeId: emp.id,
          assigneeName: emp.name,
          teamId: team.teamId,
          teamName: team.teamName ?? team.label,
          branchId: emp.branchId ?? user.branchId ?? tenant.branches[0]?.id ?? '',
        });
      });
    } else {
      const emp = employees.find((x) => x.id === newTask.assigneeId);
      createTask({
        ...basePayload,
        assigneeType: 'employee',
        assigneeId: newTask.assigneeId || user.id,
        assigneeName: emp?.name ?? user.name,
        branchId: emp?.branchId ?? user.branchId ?? tenant.branches[0]?.id ?? '',
      });
    }
    setCreateOpen(false);
  };

  const handleProgressSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask) return;
    updateTaskProgress({
      taskId: selectedTask.id,
      status: editStatus,
      progressNote,
      completionRemarks,
    });
    setSelectedTaskId(null);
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
        description={
          myTeams.length > 0
            ? `Assign work, update completion remarks, and track deadlines (synced with Calendar). • My Team: ${myTeams.map((t) => t.name).join(', ')}`
            : 'Assign work, update completion remarks, and track deadlines (synced with Calendar).'
        }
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
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-3.5 h-3.5" />
                Create & Assign Task
              </Button>
            )}
          </div>
        }
      />

      {/* Admin / Manager Monitoring KPIs */}
      {canMonitor && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard
            label="Monitored Tasks"
            value={scopedTasks.length}
            subtitle={`Scope: ${taskScope === 'direct_reports' ? 'Direct Reports' : taskScope ?? 'company'}`}
            icon={<ClipboardList className="w-4 h-4" />}
          />
          <StatCard
            label="In Progress"
            value={scopedTasks.filter((t) => t.derivedStatus === 'In Progress').length}
            deltaTone="info"
            subtitle="Active execution"
            icon={<ShieldCheck className="w-4 h-4" />}
          />
          <StatCard
            label="Overdue Alerts"
            value={scopedTasks.filter((t) => t.derivedStatus === 'Overdue').length}
            deltaTone="negative"
            subtitle="Past due date"
            icon={<AlertCircle className="w-4 h-4" />}
          />
          <StatCard
            label="Completed (Awaiting Review)"
            value={
              scopedTasks.filter(
                (t) => t.derivedStatus === 'Completed' && t.reviewStatus === 'Not Reviewed'
              ).length
            }
            deltaTone="positive"
            subtitle="Ready for Admin verification"
            icon={<CheckCircle2 className="w-4 h-4" />}
          />
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search task title, assignee, or customer..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter tasks by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              {TASK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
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
            {canMonitor && (
              <SearchableSelect
                value={assigneeFilter}
                onChange={setAssigneeFilter}
                allLabel="All Assignees"
                searchPlaceholder="Search employee..."
                ariaLabel="Filter tasks by assignee"
                options={employees
                  .filter((e) => e.status === 'active')
                  .map((e) => ({
                    value: e.id,
                    label: e.name,
                    sublabel: e.roleLabel,
                  }))}
              />
            )}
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
                  <th className="py-3 px-4">Task & Customer</th>
                  <th className="py-3 px-4">Assignee</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Due</th>
                  <th className="py-3 px-4">Status & Review</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button type="button" onClick={() => openTaskDetail(t)} className="text-left group">
                        <p className="font-semibold text-slate-900 group-hover:text-accent">{t.title}</p>
                        <p className="text-[13px] text-slate-600">
                          {t.customerName ? `${t.customerName} • ` : ''}Created by {t.createdByName}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">
                      <p>{t.assigneeName}</p>
                      {t.teamName && (
                        <StatusPill tone="accent" hideIcon className="mt-1">
                          Team: {t.teamName}
                        </StatusPill>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusPill
                        tone={t.priority === 'High' ? 'danger' : t.priority === 'Medium' ? 'warning' : 'neutral'}
                        hideIcon
                      >
                        {t.priority}
                      </StatusPill>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {t.dueDate} {t.dueTime}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <StatusPill tone={statusTone(t.derivedStatus)}>{t.derivedStatus}</StatusPill>
                        {t.reviewStatus !== 'Not Reviewed' && (
                          <StatusPill
                            tone={t.reviewStatus === 'Verified' ? 'success' : 'warning'}
                            hideIcon
                          >
                            {t.reviewStatus}
                          </StatusPill>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button variant="outline" size="sm" onClick={() => openTaskDetail(t)}>
                        Update / Inspect
                      </Button>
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

          <button
            type="button"
            data-ignore-dirty="true"
            onClick={() => setShowMoreOptions((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            {showMoreOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            More options (Description & Instructions, Attachment, Reminder)
          </button>

          {showMoreOptions && (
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
                <label className="block font-semibold text-slate-700 mb-1">Mock Attachment Filename</label>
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
          )}

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Assign Task</Button>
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
        {selectedTask && (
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
              {selectedTask.attachments.length > 0 && (
                <p className="text-slate-500 flex items-center gap-1 pt-1">
                  <Paperclip className="w-3.5 h-3.5" /> {selectedTask.attachments.join(', ')}
                </p>
              )}
            </div>

            <form onSubmit={handleProgressSave} className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Update Task Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  {TASK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Progress Note</label>
                <textarea
                  rows={2}
                  value={progressNote}
                  onChange={(e) => setProgressNote(e.target.value)}
                  placeholder="Add status update for supervisor..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Completion Remarks</label>
                <textarea
                  rows={2}
                  value={completionRemarks}
                  onChange={(e) => setCompletionRemarks(e.target.value)}
                  placeholder="Summary when task is completed..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>
              <Button type="submit" className="w-full">
                Save Progress Update
              </Button>
            </form>

            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="font-bold text-slate-900">Admin / Manager Completion Review</p>
                <StatusPill tone={selectedTask.reviewStatus === 'Verified' ? 'success' : 'neutral'} hideIcon>
                  {selectedTask.reviewStatus}
                </StatusPill>
              </div>
              {canMonitor && selectedTask.assigneeId !== user.id ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        reviewTaskCompletion(selectedTask.id, 'Follow-up Requested');
                        setSelectedTaskId(null);
                      }}
                    >
                      Request Follow-up
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={selectedTask.derivedStatus !== 'Completed'}
                      onClick={() => {
                        reviewTaskCompletion(selectedTask.id, 'Verified');
                        setSelectedTaskId(null);
                      }}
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
              ) : (
                <p className="text-xs text-slate-500">
                  {selectedTask.assigneeId === user.id
                    ? 'Only a manager or creator other than the assignee can verify completion.'
                    : 'Awaiting manager or admin verification.'}
                </p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Team Workload Modal */}
      <Drawer
        open={workloadOpen && canMonitor}
        onClose={() => setWorkloadOpen(false)}
        title="Team Workload Monitor"
        subtitle="Open, overdue, and completed task counts per employee in your scope"
        size="md"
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
              <span>Only employees with tasks</span>
            </label>
          </div>

          {(() => {
            const q = workloadSearch.trim().toLowerCase();
            const visibleRows = workloadRows.filter((row) => {
              const total = row.open + row.overdue + row.completed;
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

            return (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white max-h-[55vh] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12px] font-semibold text-slate-700">
                      <th className="py-2.5 px-3">Employee</th>
                      <th className="py-2.5 px-3 text-center">Open</th>
                      <th className="py-2.5 px-3 text-center">Overdue</th>
                      <th className="py-2.5 px-3 text-center">Completed</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRows.map((row) => {
                      const total = row.open + row.overdue + row.completed;
                      return (
                        <tr key={row.employeeId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-slate-900">{row.employeeName}</p>
                            <p className="text-[11px] text-slate-500">{row.roleLabel}</p>
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-amber-700 tabular-nums">
                            {row.open}
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-rose-700 tabular-nums">
                            {row.overdue}
                          </td>
                          <td className="py-2.5 px-3 text-center font-semibold text-emerald-700 tabular-nums">
                            {row.completed}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={total === 0}
                              onClick={() => {
                                setAssigneeFilter(row.employeeId);
                                setWorkloadOpen(false);
                              }}
                            >
                              Filter Tasks
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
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
        subtitle={`${tenant.name} • Select date to review & print daily task execution`}
        size="md"
        warnOnUnsavedChanges={false}
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-700">Report Date:</label>
              <input
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 font-mono bg-white"
              />
            </div>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              Print Summary
            </Button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {tenant.name} — Daily Work Summary ({reportDate})
                </h4>
                <p className="text-[13px] text-slate-600">
                  Generated by {user.name} ({user.roleLabel}) • Scope: {taskScope ?? 'company'}
                </p>
              </div>
              <StatusPill tone="accent" hideIcon>
                {dailyReportRows.length} Due Tasks
              </StatusPill>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] text-slate-500 uppercase">Total Due</p>
                <p className="text-base font-bold text-slate-900 tabular-nums">{dailyReportRows.length}</p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] text-slate-500 uppercase">Completed</p>
                <p className="text-base font-bold text-emerald-700 tabular-nums">
                  {dailyReportRows.filter((t) => t.derivedStatus === 'Completed').length}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] text-slate-500 uppercase">Open</p>
                <p className="text-base font-bold text-amber-700 tabular-nums">
                  {
                    dailyReportRows.filter(
                      (t) => t.derivedStatus === 'Pending' || t.derivedStatus === 'In Progress'
                    ).length
                  }
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] text-slate-500 uppercase">Overdue</p>
                <p className="text-base font-bold text-rose-700 tabular-nums">
                  {dailyReportRows.filter((t) => t.derivedStatus === 'Overdue').length}
                </p>
              </div>
            </div>

            {dailyReportRows.length === 0 ? (
              <p className="text-slate-500 py-4 text-center">No tasks due on {reportDate}.</p>
            ) : (
              <div className="overflow-x-auto bg-white rounded-lg border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                      <th className="py-2 px-3">Task</th>
                      <th className="py-2 px-3">Assignee</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Review / Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyReportRows.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 px-3 font-medium text-slate-900">
                          {t.title}
                          {t.customerName && (
                            <span className="block text-[10px] text-slate-500">{t.customerName}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{t.assigneeName}</td>
                        <td className="py-2 px-3">
                          <StatusPill tone={statusTone(t.derivedStatus)} hideIcon>
                            {t.derivedStatus}
                          </StatusPill>
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {t.reviewStatus}
                          {t.completionRemarks ? ` — ${t.completionRemarks}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Drawer>
    </div>
  );
};
