import {
  DataScope,
  LeaveBalanceRecord,
  LeaveDayMode,
  LeaveRecord,
  TaskRecord,
} from '@/types/erp';

export const BUILT_IN_LEAVE_TYPES = ['Casual', 'Sick', 'Earned', 'Unpaid'] as const;

export const DEFAULT_LEAVE_BALANCE: LeaveBalanceRecord = {
  casualTotal: 12,
  casualUsed: 0,
  sickTotal: 8,
  sickUsed: 0,
  earnedTotal: 15,
  earnedUsed: 0,
};

/**
 * Validates strict ISO calendar date strings (YYYY-MM-DD), rejecting
 * impossible dates like 2026-02-30 or 2026-13-01 while handling leap years.
 */
export function isValidLeaveIsoDate(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Timezone-safe leave day calculation matching Web ERP rules:
 * - Returns null on invalid or reversed date ranges (never silently returns 1).
 * - Returns 0.5 for First Half / Second Half.
 * - Returns inclusive calendar days for Full Day (weekends/holidays included).
 */
export function calculateLeaveDays(
  fromDate: string,
  toDate: string,
  dayMode: LeaveDayMode
): number | null {
  if (!isValidLeaveIsoDate(fromDate)) return null;
  if (dayMode !== 'Full Day') return 0.5;
  if (!isValidLeaveIsoDate(toDate)) return null;
  if (toDate < fromDate) return null;

  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const startUtc = Date.UTC(fy, fm - 1, fd);
  const endUtc = Date.UTC(ty, tm - 1, td);
  return Math.floor((endUtc - startUtc) / 86400000) + 1;
}

/**
 * Inclusive overlap detection for the same employee & tenant against
 * active leave requests (Pending or Approved). Rejected & Cancelled are excluded.
 */
export function hasOverlappingLeave(
  leaves: LeaveRecord[],
  employeeId: string,
  tenantId: string,
  fromDate: string,
  toDate: string,
  excludeId?: string
): boolean {
  return leaves.some(
    (lv) =>
      lv.id !== excludeId &&
      lv.tenantId === tenantId &&
      lv.employeeId === employeeId &&
      (lv.status === 'Pending' || lv.status === 'Approved') &&
      lv.fromDate <= toDate &&
      lv.toDate >= fromDate
  );
}

/**
 * Matches Web conflict detection: open (non-Completed) tasks assigned to
 * the employee whose dueDate falls inclusively inside [fromDate, toDate].
 */
export function getConflictingTasksForLeave(
  tasks: TaskRecord[],
  employeeId: string,
  fromDate: string,
  toDate: string
): TaskRecord[] {
  if (!isValidLeaveIsoDate(fromDate) || !isValidLeaveIsoDate(toDate) || toDate < fromDate) {
    return [];
  }
  return tasks.filter(
    (t) =>
      t.assigneeId === employeeId &&
      t.status !== 'Completed' &&
      Boolean(t.dueDate) &&
      t.dueDate >= fromDate &&
      t.dueDate <= toDate
  );
}

/**
 * Leave type filter matching Web ERP semantics:
 * 'Other' matches both literal 'Other' and custom types (e.g. Bereavement, Marriage Leave).
 */
export function matchesLeaveTypeFilter(leaveType: string, filter: string): boolean {
  if (!filter || filter === 'All' || filter === 'all') return true;
  if (filter === 'Other') {
    return !(BUILT_IN_LEAVE_TYPES as readonly string[]).includes(leaveType);
  }
  return leaveType === filter;
}

/**
 * Read-only balance getter returning safe Web defaults when an employee
 * has no persisted balance record yet (never mutates stored state).
 */
export function getLeaveBalanceWithFallback(
  balances: Record<string, LeaveBalanceRecord>,
  employeeId?: string | null
): LeaveBalanceRecord {
  if (!employeeId) return { ...DEFAULT_LEAVE_BALANCE };
  return balances[employeeId] ?? { ...DEFAULT_LEAVE_BALANCE };
}

function roundHalf(n: number): number {
  return Math.max(0, Math.round(n * 10) / 10);
}

/**
 * Pure balance updater for Casual / Sick / Earned leave types.
 * Positive delta deducts (adds to used); negative delta refunds (clamped >= 0).
 * Unpaid & custom/Other types do not alter Casual/Sick/Earned balances.
 */
export function adjustLeaveBalance(
  balance: LeaveBalanceRecord,
  leaveType: string,
  deltaUsed: number
): LeaveBalanceRecord {
  if (leaveType === 'Casual') {
    return { ...balance, casualUsed: roundHalf(balance.casualUsed + deltaUsed) };
  }
  if (leaveType === 'Sick') {
    return { ...balance, sickUsed: roundHalf(balance.sickUsed + deltaUsed) };
  }
  if (leaveType === 'Earned') {
    return { ...balance, earnedUsed: roundHalf(balance.earnedUsed + deltaUsed) };
  }
  return balance;
}

/**
 * Fail-closed tenant-safe colleague filter for leave task reassignment.
 * Returns [] if the user or activeTenantId is missing/empty/whitespace.
 * Includes only active employees whose tenantId matches activeTenantId exactly,
 * preserving existing company, branch, and direct-report scope restrictions.
 */
export function filterSameTenantColleagues<
  T extends { id: string; status: string; tenantId?: string | null; branchId?: string }
>(
  employees: T[],
  user: { id: string; branchId?: string; roleCategory: string } | null,
  activeTenantId: string | null | undefined,
  excludeEmployeeId: string | undefined,
  leaveScope: DataScope | null,
  directReportIds: string[]
): T[] {
  if (!user || !activeTenantId || !activeTenantId.trim()) return [];
  const tenantId = activeTenantId.trim();
  const active = employees.filter(
    (e) =>
      e.status === 'active' &&
      e.id !== excludeEmployeeId &&
      e.tenantId === tenantId
  );
  if (leaveScope === 'company' || user.roleCategory === 'company_super_admin') {
    return active;
  }
  if (leaveScope === 'branch' && user.branchId) {
    return active.filter((e) => e.id === user.id || e.branchId === user.branchId);
  }
  return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
}
