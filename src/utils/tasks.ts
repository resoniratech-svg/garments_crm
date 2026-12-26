import { EmployeeRecord, TaskRecord, TaskStatus, TenantBranch } from '@/types/erp';
import { deriveTaskStatus, getTodayIsoDate } from '@/utils/date';

export const DUE_TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Validates strict 24-hour HH:MM time (00:00..23:59).
 */
export function isValidDueTime(value: string): boolean {
  return DUE_TIME_HHMM_REGEX.test(value.trim());
}

/**
 * Mirrors Web creation behaviour: when created with a dueDate strictly earlier
 * than referenceDate (Asia/Kolkata today) and not Completed, persist 'Overdue'.
 */
export function resolveTaskStatusOnCreate(
  status: TaskStatus,
  dueDate: string,
  referenceDate = getTodayIsoDate()
): TaskStatus {
  if (status !== 'Completed' && dueDate && dueDate < referenceDate) {
    return 'Overdue';
  }
  return status;
}

/**
 * Recalculates task status when dueDate is edited:
 * - Never modifies Completed or Verified tasks.
 * - Moves non-completed tasks to 'Overdue' when dueDate < referenceDate.
 * - Restores 'Overdue' tasks moved to today/future back to 'In Progress'
 *   (if progress notes or follow-up review exist) or 'Pending'.
 */
export function resolveTaskStatusOnDueDateChange(
  task: Pick<TaskRecord, 'status' | 'dueDate' | 'progressNote' | 'reviewStatus'>,
  nextDueDate: string,
  referenceDate = getTodayIsoDate()
): TaskStatus {
  if (task.status === 'Completed' || task.reviewStatus === 'Verified') {
    return task.status;
  }
  if (nextDueDate && nextDueDate < referenceDate) {
    return 'Overdue';
  }
  if (task.status === 'Overdue' && nextDueDate >= referenceDate) {
    const hasPriorProgress =
      Boolean(task.progressNote?.trim()) || task.reviewStatus === 'Follow-up Requested';
    return hasPriorProgress ? 'In Progress' : 'Pending';
  }
  return task.status;
}

export interface DynamicTaskGroup {
  id: string;
  label: string;
  memberIds: string[];
  teamId?: string;
  teamName?: string;
}

/**
 * Generates dynamic Web-equivalent assignment groups purely from the viewer's
 * active, scoped assignable employees. Does not introduce an Admin team store.
 */
export function buildDynamicTaskGroups(
  assignableActiveEmployees: EmployeeRecord[],
  directReportIds: string[],
  branches: TenantBranch[] = []
): DynamicTaskGroup[] {
  const active = assignableActiveEmployees.filter((e) => e.status === 'active');
  const groups: DynamicTaskGroup[] = [];

  if (directReportIds.length > 0) {
    const drSet = new Set(directReportIds);
    const drMembers = active.filter((e) => drSet.has(e.id)).map((e) => e.id);
    if (drMembers.length > 0) {
      groups.push({
        id: 'direct_reports',
        label: 'My Direct Reports',
        memberIds: drMembers,
        teamId: 'direct_reports',
        teamName: 'My Direct Reports',
      });
    }
  }

  const salesMembers = active
    .filter(
      (e) =>
        e.roleCategory === 'sales_manager' ||
        e.roleCategory === 'field_sales_executive' ||
        e.roleCategory === 'field_sales_manager' ||
        e.roleCategory === 'store_sales_executive'
    )
    .map((e) => e.id);
  if (salesMembers.length > 1) {
    groups.push({
      id: 'sales_team',
      label: 'Sales Team',
      memberIds: salesMembers,
      teamId: 'sales_team',
      teamName: 'Sales Team',
    });
  }

  branches.forEach((branch) => {
    const bMembers = active.filter((e) => e.branchId === branch.id).map((e) => e.id);
    if (bMembers.length > 1) {
      groups.push({
        id: `branch:${branch.id}`,
        label: `${branch.name} Team`,
        memberIds: bMembers,
        teamId: `branch:${branch.id}`,
        teamName: `${branch.name} Team`,
      });
    }
  });

  return groups;
}

export interface TaskMonitorKpis {
  monitored: number;
  inProgress: number;
  overdue: number;
  awaitingReview: number;
}

/**
 * Web-equivalent KPI calculations on dynamically status-derived scoped tasks.
 */
export function computeTaskMonitorKpis(
  tasks: Array<Pick<TaskRecord, 'status' | 'dueDate' | 'reviewStatus'>>,
  referenceDate = getTodayIsoDate()
): TaskMonitorKpis {
  let inProgress = 0;
  let overdue = 0;
  let awaitingReview = 0;

  for (const t of tasks) {
    const derived = deriveTaskStatus(t, referenceDate);
    if (derived === 'In Progress') inProgress += 1;
    if (derived === 'Overdue') overdue += 1;
    if (derived === 'Completed' && t.reviewStatus === 'Not Reviewed') awaitingReview += 1;
  }

  return {
    monitored: tasks.length,
    inProgress,
    overdue,
    awaitingReview,
  };
}

export type TaskOwnershipFilter = 'all' | 'mine' | 'team';

/**
 * Strictly filters active employees belonging to `tenantId`.
 * Rejects cross-tenant records and records missing `tenantId`.
 */
export function filterActiveSameTenantEmployees<
  T extends { status: string; tenantId?: string | null }
>(employees: ReadonlyArray<T>, tenantId: string | undefined | null): T[] {
  if (!tenantId) return [];
  return employees.filter((e) => e.status === 'active' && e.tenantId === tenantId);
}

/**
 * Mirrors Web TasksPage ownership filter (`all` | `mine` | `team`).
 * Non-monitoring users always receive the full scoped list (their own tasks).
 */
export function filterTasksByOwnership<T extends Pick<TaskRecord, 'assigneeId'>>(
  scopedTasks: ReadonlyArray<T>,
  ownershipFilter: TaskOwnershipFilter,
  userId: string | undefined,
  canMonitor: boolean
): T[] {
  if (!canMonitor || ownershipFilter === 'all' || !userId) return [...scopedTasks];
  if (ownershipFilter === 'mine') return scopedTasks.filter((t) => t.assigneeId === userId);
  return scopedTasks.filter((t) => t.assigneeId !== userId);
}

/**
 * Live status counts computed via `deriveTaskStatus` without double counting.
 */
export function computeTaskStatusCounts(
  tasks: ReadonlyArray<Pick<TaskRecord, 'status' | 'dueDate'>>,
  referenceDate = getTodayIsoDate()
): Record<'All' | TaskStatus, number> {
  const counts: Record<'All' | TaskStatus, number> = {
    All: tasks.length,
    Pending: 0,
    'In Progress': 0,
    Overdue: 0,
    Completed: 0,
  };
  for (const t of tasks) {
    const derived = deriveTaskStatus(t, referenceDate);
    counts[derived] += 1;
  }
  return counts;
}

export interface TaskWorkloadRow {
  employeeId: string;
  employeeName: string;
  roleLabel: string;
  active: number;
  dueToday: number;
  open: number;
  overdue: number;
  awaitingReview: number;
  completed: number;
}

/**
 * Builds Web-equivalent Team Workload Monitor rows sorted by:
 * overdue desc → active desc → awaitingReview desc → employeeName asc.
 * Excludes inactive employees from the baseline roster.
 */
export function computeTaskWorkloadRows(
  activeScopedEmployees: EmployeeRecord[],
  scopedTasks: TaskRecord[],
  referenceDate = getTodayIsoDate()
): TaskWorkloadRow[] {
  const map = new Map<string, TaskWorkloadRow>();

  activeScopedEmployees
    .filter((e) => e.status === 'active')
    .forEach((e) => {
      map.set(e.id, {
        employeeId: e.id,
        employeeName: e.name,
        roleLabel: e.roleLabel,
        active: 0,
        dueToday: 0,
        open: 0,
        overdue: 0,
        awaitingReview: 0,
        completed: 0,
      });
    });

  scopedTasks.forEach((t) => {
    const row = map.get(t.assigneeId) ?? {
      employeeId: t.assigneeId,
      employeeName: t.assigneeName,
      roleLabel: 'Staff',
      active: 0,
      dueToday: 0,
      open: 0,
      overdue: 0,
      awaitingReview: 0,
      completed: 0,
    };
    const derived = deriveTaskStatus(t, referenceDate);
    if (derived === 'Completed') {
      row.completed += 1;
      if (t.reviewStatus === 'Not Reviewed') row.awaitingReview += 1;
    } else if (derived === 'Overdue') {
      row.overdue += 1;
    } else {
      row.open += 1;
      row.active += 1;
      if (t.dueDate === referenceDate) row.dueToday += 1;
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
}

export interface DailyTaskReportData {
  date: string;
  rows: Array<TaskRecord & { derivedStatus: TaskStatus }>;
  totalDue: number;
  dueCount: number;
  overdueBacklogCount: number;
  completed: number;
  open: number;
  overdue: number;
}

/**
 * Mirrors Web Daily Task Summary Report:
 * - Optional employee filter (`'all'` or employeeId).
 * - Tasks due on `reportDate` (`dueDate === reportDate`).
 * - Plus overdue backlog strictly before `reportDate` (excludes Completed).
 */
export function buildDailyReportData(
  scopedTasks: TaskRecord[],
  reportDate: string,
  referenceDate = getTodayIsoDate(),
  employeeFilter = 'all'
): DailyTaskReportData {
  const empScoped = scopedTasks
    .filter((t) => !employeeFilter || employeeFilter === 'all' || t.assigneeId === employeeFilter)
    .map((t) => ({
      ...t,
      derivedStatus: deriveTaskStatus(t, referenceDate),
    }));

  const dueRows = empScoped.filter((t) => t.dueDate === reportDate);
  const overdueBacklog = empScoped.filter(
    (t) => t.derivedStatus === 'Overdue' && t.dueDate < reportDate
  );
  const rows = [...dueRows, ...overdueBacklog];

  const completed = rows.filter((t) => t.derivedStatus === 'Completed').length;
  const overdue = rows.filter((t) => t.derivedStatus === 'Overdue').length;
  const open = rows.filter(
    (t) => t.derivedStatus === 'Pending' || t.derivedStatus === 'In Progress'
  ).length;

  return {
    date: reportDate,
    rows,
    totalDue: rows.length,
    dueCount: dueRows.length,
    overdueBacklogCount: overdueBacklog.length,
    completed,
    open,
    overdue,
  };
}

export function formatDailyReportShareText(params: {
  tenantName: string;
  authorName: string;
  authorRole: string;
  scopeLabel: string;
  report: DailyTaskReportData;
}): string {
  const { tenantName, authorName, authorRole, scopeLabel, report } = params;
  const lines: string[] = [
    `${tenantName} — Daily Work Summary (${report.date})`,
    `Generated by: ${authorName} (${authorRole})`,
    `Scope: ${scopeLabel}`,
    `Total: ${report.totalDue} (Due: ${report.dueCount} | Backlog Overdue: ${report.overdueBacklogCount}) | Completed: ${report.completed} | Open: ${report.open} | Overdue: ${report.overdue}`,
    '',
  ];

  if (report.rows.length === 0) {
    lines.push(`No tasks due or overdue for ${report.date}.`);
  } else {
    report.rows.forEach((t, idx) => {
      const cust = t.customerName ? ` (${t.customerName})` : '';
      const review = t.reviewStatus !== 'Not Reviewed' ? ` • Review: ${t.reviewStatus}` : '';
      const note = t.completionRemarks || t.progressNote;
      const remarks = note ? ` — ${note}` : '';
      lines.push(
        `${idx + 1}. ${t.title}${cust}\n   ${t.assigneeName} • ${t.priority} • ${t.dueDate} ${t.dueTime} • ${t.derivedStatus}${review}${remarks}`
      );
    });
  }

  return lines.join('\n');
}
