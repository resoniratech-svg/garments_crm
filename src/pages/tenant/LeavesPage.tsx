import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  Lock,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendLeavePayload,
  type BackendTaskPayload,
  backendLeaveToFrontend,
  backendTaskToFrontend,
  userAccountToEmployeeFallback,
} from '@/services/crmMapper';
import {
  type BackendUserPayload,
  backendUserToEmployeeRecord,
} from '@/services/rbacMapper';
import { getTodayIsoDate } from '@/utils/gps';
import {
  EmployeeRecord,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
  TaskRecord,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

type TaskAdjChoice = {
  action: 'reschedule' | 'reassign' | 'keep';
  newDueDate: string;
  newAssigneeId: string;
};

const STATUS_TONE: Record<LeaveStatus, 'warning' | 'success' | 'danger' | 'neutral'> = {
  Pending: 'warning',
  Approved: 'success',
  Rejected: 'danger',
  Cancelled: 'neutral',
};

export const LeavesPage: React.FC = () => {
  const addToast = useAppStore((s) => s.addToast);
  const { user, can, scopeOf } = usePermissions();

  const canView = can('leaves', 'view');
  const canCreate = can('leaves', 'create') || can('leaves', 'manage');
  const canApprove = can('leaves', 'approve') || can('leaves', 'manage');
  const leaveScope = scopeOf('leaves');

  const [scopedLeaves, setScopedLeaves] = useState<LeaveRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [allTasks, setAllTasks] = useState<TaskRecord[]>([]);
  const [saving, setSaving] = useState(false);

  const [scopeTab, setScopeTab] = useState<'mine' | 'approvals' | 'all'>(
    user?.roleCategory === 'company_super_admin' && canApprove ? 'approvals' : 'mine'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  // Request Leave Drawer
  const [requestOpen, setRequestOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>('Casual');
  const [customLeaveType, setCustomLeaveType] = useState('');
  const [fromDate, setFromDate] = useState(getTodayIsoDate);
  const [toDate, setToDate] = useState(getTodayIsoDate);
  const [reason, setReason] = useState('');

  // View / Review Details Drawer
  const [viewTarget, setViewTarget] = useState<LeaveRecord | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [taskAdjMap, setTaskAdjMap] = useState<Record<string, TaskAdjChoice>>({});

  const loadLeavesData = useCallback(async () => {
    if (!canView) return;
    try {
      const [leaveRes, userRes, taskRes] = await Promise.all([
        apiRequest<{ items: BackendLeavePayload[] }>('/leaves?pageSize=100'),
        apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
          items: [] as BackendUserPayload[],
        })),
        apiRequest<{ items: BackendTaskPayload[] }>('/tasks?pageSize=100').catch(() => ({
          items: [] as BackendTaskPayload[],
        })),
      ]);
      setScopedLeaves((leaveRes.items ?? []).map(backendLeaveToFrontend));
      const emps = (userRes.items ?? []).map((u) => backendUserToEmployeeRecord(u));
      if (emps.length === 0 && user) emps.push(userAccountToEmployeeFallback(user));
      setEmployees(emps);
      setAllTasks((taskRes.items ?? []).map(backendTaskToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load leaves',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canView, addToast, user]);

  useEffect(() => {
    loadLeavesData();
  }, [loadLeavesData]);

  const getConflictingTasks = (employeeId: string, start: string, end: string): TaskRecord[] => {
    if (!start || !end) return [];
    return allTasks.filter(
      (t) =>
        t.assigneeId === employeeId &&
        t.status !== 'Completed' &&
        t.dueDate >= start &&
        t.dueDate <= end
    );
  };

  const requestConflicts = useMemo(() => {
    if (!user) return [];
    return getConflictingTasks(user.id, fromDate, toDate);
  }, [user, fromDate, toDate, allTasks]);

  const computedDaysCount = useMemo(() => {
    if (!fromDate || !toDate || toDate < fromDate) return 0;
    const startMs = new Date(`${fromDate}T00:00:00`).getTime();
    const endMs = new Date(`${toDate}T00:00:00`).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
    return Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
  }, [fromDate, toDate]);

  const pendingApprovalsCount = useMemo(
    () =>
      scopedLeaves.filter(
        (l) => l.status === 'Pending' && l.employeeId !== user?.id
      ).length,
    [scopedLeaves, user]
  );

  const visibleLeaves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedLeaves.filter((l) => {
      if (scopeTab === 'mine' && l.employeeId !== user?.id) return false;
      if (scopeTab === 'approvals' && (l.employeeId === user?.id || l.status !== 'Pending')) {
        return false;
      }
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (typeFilter !== 'all') {
        if (typeFilter === 'Other') {
          if (['Casual', 'Sick', 'Earned', 'Unpaid'].includes(l.leaveType)) return false;
        } else if (l.leaveType !== typeFilter) {
          return false;
        }
      }
      if (
        q &&
        !l.employeeName.toLowerCase().includes(q) &&
        !l.reason.toLowerCase().includes(q) &&
        !l.leaveType.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [scopedLeaves, scopeTab, statusFilter, typeFilter, searchQuery, user]);

  const openViewDrawer = (leave: LeaveRecord) => {
    const conflicts = getConflictingTasks(leave.employeeId, leave.fromDate, leave.toDate);
    const defaultNextDate = addDaysIso(leave.toDate, 1);
    const fallbackTeammate =
      employees.find((e) => e.id !== leave.employeeId && e.status === 'active')?.id ?? '';
    const initialMap: Record<string, TaskAdjChoice> = {};
    for (const t of conflicts) {
      initialMap[t.id] = {
        action: 'reschedule',
        newDueDate: defaultNextDate,
        newAssigneeId: fallbackTeammate,
      };
    }
    setTaskAdjMap(initialMap);
    setReviewRemarks('');
    setViewTarget(leave);
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const isStandard = ['Casual', 'Sick', 'Earned', 'Unpaid'].includes(leaveType);
    setSaving(true);
    try {
      await apiRequest('/leaves', {
        method: 'POST',
        body: {
          leaveType: isStandard ? leaveType.toUpperCase() : 'OTHER',
          customLeaveType: isStandard ? null : customLeaveType.trim() || leaveType,
          dayMode: 'FULL_DAY',
          fromDate,
          toDate,
          reason: reason.trim(),
        },
      });
      setReason('');
      setCustomLeaveType('');
      setRequestOpen(false);
      await loadLeavesData();
      addToast({ title: 'Leave request submitted', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Leave request failed',
        description: err instanceof ApiError ? err.message : 'Unable to submit leave request.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReviewDecision = async (decision: 'Approved' | 'Rejected') => {
    if (!viewTarget) return;
    if (decision === 'Rejected' && !reviewRemarks.trim()) {
      addToast({
        title: 'Remarks required',
        description: 'Please enter manager remarks when rejecting a leave request.',
        tone: 'warning',
      });
      return;
    }
    const conflicts = getConflictingTasks(
      viewTarget.employeeId,
      viewTarget.fromDate,
      viewTarget.toDate
    );
    const taskAdjustments =
      decision === 'Approved'
        ? conflicts.map((t) => {
            const adj = taskAdjMap[t.id];
            return {
              taskId: t.id,
              action: adj?.action ?? 'keep',
              newDueDate: adj?.action === 'reschedule' ? adj?.newDueDate : undefined,
              newAssigneeId: adj?.action === 'reassign' ? adj?.newAssigneeId : undefined,
            };
          })
        : [];

    setSaving(true);
    try {
      await apiRequest(`/leaves/${viewTarget.id}/review`, {
        method: 'POST',
        body: {
          decision: decision === 'Approved' ? 'APPROVED' : 'REJECTED',
          reviewRemarks: reviewRemarks.trim() || null,
          taskAdjustments,
        },
      });
      setViewTarget(null);
      setReviewRemarks('');
      await loadLeavesData();
      addToast({
        title: `Leave request ${decision.toLowerCase()}`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Review failed',
        description: err instanceof ApiError ? err.message : 'Unable to review leave request.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCancelLeave = async (leaveId: string) => {
    setSaving(true);
    try {
      await apiRequest(`/leaves/${leaveId}/cancel`, { method: 'POST' });
      setViewTarget(null);
      await loadLeavesData();
      addToast({ title: 'Leave request cancelled', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Cancel failed',
        description: err instanceof ApiError ? err.message : 'Unable to cancel leave.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!canView) {
    return (
      <div className="space-y-4">
        <PageHeader
          breadcrumbs={[{ label: 'CRM & Activities' }, { label: 'Leave Management' }]}
          title="Leave Management"
        />
        <Card>
          <CardContent className="py-12">
            <EmptyState
              icon={<Lock className="w-6 h-6" />}
              title="Leave Management Restricted"
              description="Your role does not permit viewing leave records."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: 'CRM & Activities' }, { label: 'Leave Management' }]}
        title="Leave Management"
        description="Apply for leave, track balances, review team requests, and reschedule overlapping tasks."
        actions={
          canCreate &&
          user?.roleCategory !== 'company_super_admin' && (
            <Button
              size="sm"
              onClick={() => {
                setFromDate(getTodayIsoDate());
                setToDate(getTodayIsoDate());
                setLeaveType('Casual');
                setCustomLeaveType('');
                setRequestOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" /> Request Leave
            </Button>
          )
        }
      />

      {/* Main Card */}
      <Card>
        <CardHeader className="flex-col sm:flex-row sm:items-center gap-3">
          <div>
            <CardTitle>Leave Requests & Approvals</CardTitle>
            <CardDescription>
              {leaveScope === 'own'
                ? 'Your submitted leave requests and approval status.'
                : 'Review team leave requests and reschedule conflicting tasks before approving.'}
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setScopeTab('mine')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                scopeTab === 'mine'
                  ? 'bg-accent text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              My Leaves
            </button>
            {canApprove && leaveScope !== 'own' && (
              <button
                type="button"
                onClick={() => setScopeTab('approvals')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  scopeTab === 'approvals'
                    ? 'bg-accent text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Team Approvals ({pendingApprovalsCount})
              </button>
            )}
            {leaveScope !== 'own' && (
              <button
                type="button"
                onClick={() => setScopeTab('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  scopeTab === 'all'
                    ? 'bg-accent text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All Requests
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employee, leave type, or reason..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Leave Types</option>
              <option value="Casual">Casual</option>
              <option value="Sick">Sick</option>
              <option value="Earned">Earned</option>
              <option value="Unpaid">Unpaid</option>
              <option value="Other">Other</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          {/* Table */}
          {visibleLeaves.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-6 h-6" />}
              title="No leave requests found"
              description={
                scopeTab === 'approvals'
                  ? 'No pending leave approvals in your scope.'
                  : 'Click Request Leave to apply for leave.'
              }
            />
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Employee</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Dates</th>
                    <th className="py-2.5 px-3">Task Conflicts</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleLeaves.map((lv) => {
                    const conflicts = getConflictingTasks(lv.employeeId, lv.fromDate, lv.toDate);

                    return (
                      <tr key={lv.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{lv.employeeName}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-800">{lv.leaveType}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                          {lv.fromDate}
                          {lv.toDate !== lv.fromDate ? ` → ${lv.toDate}` : ''}
                        </td>
                        <td className="py-2.5 px-3">
                          {conflicts.length > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              {conflicts.length} task{conflicts.length === 1 ? '' : 's'} due
                            </span>
                          ) : lv.rescheduledTaskIds && lv.rescheduledTaskIds.length > 0 ? (
                            <span className="text-emerald-700 font-medium">
                              {lv.rescheduledTaskIds.length} task(s) rescheduled
                            </span>
                          ) : (
                            <span className="text-slate-400">None</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusPill tone={STATUS_TONE[lv.status]} hideIcon>
                            {lv.status}
                          </StatusPill>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openViewDrawer(lv)}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Request Leave Drawer */}
      <Drawer
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Request Leave"
        subtitle="Submit a leave request to your reporting manager for approval."
      >
        <form onSubmit={handleRequestSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Leave Type</label>
            <select
              value={leaveType}
              onChange={(e) => {
                const next = e.target.value as LeaveType;
                setLeaveType(next);
                if (next !== 'Other') setCustomLeaveType('');
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Casual">Casual Leave</option>
              <option value="Sick">Sick Leave</option>
              <option value="Earned">Earned Leave</option>
              <option value="Unpaid">Loss of Pay (Unpaid)</option>
              <option value="Other">Other</option>
            </select>
            {leaveType === 'Other' && (
              <input
                type="text"
                value={customLeaveType}
                onChange={(e) => setCustomLeaveType(e.target.value)}
                placeholder="Enter leave type manually (e.g. Marriage, Bereavement)..."
                required
                className="mt-2 w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            )}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">From Date *</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    if (toDate < e.target.value) setToDate(e.target.value);
                  }}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">To Date *</label>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate}
                  onChange={(e) => setToDate(e.target.value)}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
            </div>
            {computedDaysCount > 0 && (
              <p className="text-[11px] font-medium text-slate-600">
                No. of Days:{' '}
                <strong className="text-slate-900">
                  {computedDaysCount} day{computedDaysCount === 1 ? '' : 's'}
                </strong>
              </p>
            )}
          </div>

          {requestConflicts.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                {requestConflicts.length} Open Task{requestConflicts.length === 1 ? '' : 's'} Due During Leave
              </div>
              <p className="text-[11px] text-amber-800">
                Your manager will be able to reschedule or reassign these tasks while approving your leave:
              </p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900">
                {requestConflicts.map((t) => (
                  <li key={t.id}>
                    <strong>{t.title}</strong> (Due {t.dueDate})
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly explain the reason for leave..."
              required
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <ModalActions>
            <ModalCancelButton onClick={() => setRequestOpen(false)} />
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? 'Submitting...' : 'Submit Leave Request'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* View & Approve/Reject Leave Details Drawer */}
      <Drawer
        open={Boolean(viewTarget)}
        onClose={() => setViewTarget(null)}
        title="Leave Request Details"
        subtitle={viewTarget ? `${viewTarget.id} • ${viewTarget.employeeName}` : undefined}
      >
        {viewTarget && (() => {
          const canReviewThis =
            canApprove && viewTarget.status === 'Pending' && viewTarget.employeeId !== user?.id;
          const canCancelThis =
            (viewTarget.employeeId === user?.id || canApprove) &&
            (viewTarget.status === 'Pending' || viewTarget.status === 'Approved');
          const conflicts = getConflictingTasks(
            viewTarget.employeeId,
            viewTarget.fromDate,
            viewTarget.toDate
          );
          const activeTeammates = employees.filter(
            (e) => e.id !== viewTarget.employeeId && e.status === 'active'
          );

          return (
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Status</span>
                  <StatusPill tone={STATUS_TONE[viewTarget.status]} hideIcon>
                    {viewTarget.status}
                  </StatusPill>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Leave Type</span>
                  <span className="font-semibold text-slate-800">{viewTarget.leaveType}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Duration</span>
                  <span className="font-semibold text-slate-800">
                    {viewTarget.daysCount} day{viewTarget.daysCount === 1 ? '' : 's'} ({viewTarget.dayMode})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Dates</span>
                  <span className="font-mono text-slate-800">
                    {viewTarget.fromDate}
                    {viewTarget.toDate !== viewTarget.fromDate ? ` → ${viewTarget.toDate}` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Applied At</span>
                  <span className="text-slate-700">{viewTarget.appliedAt}</span>
                </div>
                <div className="pt-1 border-t border-slate-200">
                  <span className="text-slate-500 block mb-0.5">Reason</span>
                  <p className="text-slate-800">{viewTarget.reason}</p>
                </div>
                {viewTarget.handoverNote && (
                  <div>
                    <span className="text-slate-500 block mb-0.5">Handover Note</span>
                    <p className="text-slate-700">{viewTarget.handoverNote}</p>
                  </div>
                )}
                {viewTarget.reviewedByName && (
                  <div className="pt-1 border-t border-slate-200">
                    <span className="text-slate-500 block mb-0.5">
                      Reviewed By {viewTarget.reviewedByName} ({viewTarget.reviewedAt})
                    </span>
                    {viewTarget.reviewRemarks && (
                      <p className="text-slate-700">{viewTarget.reviewRemarks}</p>
                    )}
                  </div>
                )}
              </div>

              {canReviewThis && (
                <>
                  {conflicts.length === 0 ? (
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60 text-emerald-800">
                      No open tasks are due during these leave dates.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        Conflicting Tasks ({conflicts.length}) — Reschedule or Reassign
                      </div>
                      <div className="space-y-2.5 max-h-[240px] overflow-y-auto pr-1">
                        {conflicts.map((t) => {
                          const adj = taskAdjMap[t.id] ?? {
                            action: 'reschedule',
                            newDueDate: addDaysIso(viewTarget.toDate, 1),
                            newAssigneeId: activeTeammates[0]?.id ?? '',
                          };
                          return (
                            <div
                              key={t.id}
                              className="p-3 rounded-xl border border-slate-200 bg-white space-y-2"
                            >
                              <div>
                                <p className="font-semibold text-slate-900">{t.title}</p>
                                <p className="text-[11px] text-slate-500">
                                  Current Due: <span className="font-mono">{t.dueDate}</span> • Priority:{' '}
                                  {t.priority}
                                </p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <select
                                  value={adj.action}
                                  onChange={(e) =>
                                    setTaskAdjMap((prev) => ({
                                      ...prev,
                                      [t.id]: {
                                        ...adj,
                                        action: e.target.value as TaskAdjChoice['action'],
                                      },
                                    }))
                                  }
                                  className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                                >
                                  <option value="reschedule">Reschedule Due Date</option>
                                  <option value="reassign">Reassign to Teammate</option>
                                  <option value="keep">Keep As-Is</option>
                                </select>
                                {adj.action === 'reschedule' && (
                                  <input
                                    type="date"
                                    value={adj.newDueDate}
                                    onChange={(e) =>
                                      setTaskAdjMap((prev) => ({
                                        ...prev,
                                        [t.id]: { ...adj, newDueDate: e.target.value },
                                      }))
                                    }
                                    className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs"
                                  />
                                )}
                                {adj.action === 'reassign' && (
                                  <select
                                    value={adj.newAssigneeId}
                                    onChange={(e) =>
                                      setTaskAdjMap((prev) => ({
                                        ...prev,
                                        [t.id]: { ...adj, newAssigneeId: e.target.value },
                                      }))
                                    }
                                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                                  >
                                    {activeTeammates.map((emp) => (
                                      <option key={emp.id} value={emp.id}>
                                        {emp.name} ({emp.roleLabel})
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Manager Remarks (Required if rejecting)
                    </label>
                    <textarea
                      rows={2}
                      value={reviewRemarks}
                      onChange={(e) => setReviewRemarks(e.target.value)}
                      placeholder="Optional approval note or mandatory rejection reason..."
                      className="w-full p-2.5 rounded-lg border border-slate-200"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewTarget(null)}
                >
                  Close
                </Button>
                {canCancelThis && !canReviewThis && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => handleCancelLeave(viewTarget.id)}
                    className="border-rose-200 text-rose-700 hover:bg-rose-50"
                  >
                    Cancel Leave
                  </Button>
                )}
                {canReviewThis && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleReviewDecision('Rejected')}
                      className="border-rose-200 text-rose-700 hover:bg-rose-50"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleReviewDecision('Approved')}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve Leave
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
