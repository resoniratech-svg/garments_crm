import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Download,
  ExternalLink,
  Eye,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendAttendancePayload,
  type BackendLeavePayload,
  backendAttendanceToFrontend,
  backendLeaveToFrontend,
} from '@/services/crmMapper';
import { AttendanceRecord, LeaveRecord } from '@/types/erp';
import {
  captureBrowserGps,
  getGoogleMapsPointUrl,
  getTodayIsoDate,
  isFieldStaffCheckInRole,
  isShiftRestrictedExecutiveRole,
} from '@/utils/gps';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const AttendancePage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const storeCheckInAttendance = useAppStore((s) => s.checkInAttendance);
  const storeCheckOutAttendance = useAppStore((s) => s.checkOutAttendance);
  const { user, tenant, can, scopeOf, hasCapability } = usePermissions();
  const todayStoreKey = getTodayIsoDate();
  const storeTodayShift = useAppStore((s) =>
    (s.tenantAttendance[s.activeTenantId] ?? []).find(
      (a) => a.employeeId === user?.id && a.date === todayStoreKey
    )
  );

  const [scopedRecords, setScopedRecords] = useState<AttendanceRecord[]>([]);
  const [allLeaves, setAllLeaves] = useState<LeaveRecord[]>([]);
  const [checkingGps, setCheckingGps] = useState(false);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'mine' | 'team'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewingRecordId, setViewingRecordId] = useState<string | null>(null);
  const [reqTime, setReqTime] = useState('18:30');
  const [reqReason, setReqReason] = useState('');

  const isUnpermittedAdmin =
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  const canViewAttendance = can('attendance', 'view') && !isUnpermittedAdmin;
  const attScope = scopeOf('attendance');

  const loadAttendanceData = useCallback(async () => {
    if (!canViewAttendance) return;
    try {
      const [attRes, leaveRes] = await Promise.all([
        apiRequest<{ items: BackendAttendancePayload[] }>('/attendance?pageSize=100'),
        apiRequest<{ items: BackendLeavePayload[] }>('/leaves?pageSize=100').catch(() => ({
          items: [],
        })),
      ]);
      setScopedRecords((attRes.items ?? []).map(backendAttendanceToFrontend));
      setAllLeaves((leaveRes.items ?? []).map(backendLeaveToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load attendance',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canViewAttendance, addToast]);

  useEffect(() => {
    loadAttendanceData();
  }, [loadAttendanceData, storeTodayShift?.checkInTime, storeTodayShift?.checkOutTime]);

  const ownershipFilteredRecords = useMemo(() => {
    if (attScope === 'own' || ownershipFilter === 'all') return scopedRecords;
    if (ownershipFilter === 'mine') return scopedRecords.filter((r) => r.employeeId === user?.id);
    return scopedRecords.filter((r) => r.employeeId !== user?.id);
  }, [scopedRecords, attScope, ownershipFilter, user?.id]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ownershipFilteredRecords.filter((r) => {
      if (dateFilter && r.date !== dateFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const match =
          r.employeeName.toLowerCase().includes(q) ||
          r.branchName.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [ownershipFilteredRecords, dateFilter, statusFilter, searchQuery]);

  if (!tenant || !user) return null;

  if (!can('attendance', 'view') || isUnpermittedAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Attendance' }]} title="Attendance" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Attendance Restricted" description="Your role or monitoring permission does not permit viewing attendance records." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const todayDate = getTodayIsoDate();
  const todayMyRecord = scopedRecords.find(
    (a) => a.employeeId === user.id && a.date === todayDate
  );
  const todayApprovedLeave = allLeaves.find(
    (l) =>
      l.employeeId === user.id &&
      l.status === 'Approved' &&
      l.dayMode === 'Full Day' &&
      l.fromDate <= todayDate &&
      l.toDate >= todayDate
  );
  const canApprove = can('attendance', 'approve') || hasCapability('viewAttendanceVisits');

  const isAdminView =
    attScope === 'company' || user.roleCategory === 'company_super_admin';
  const isFieldStaff = isFieldStaffCheckInRole(user.roleCategory);
  const isOwnView = !isAdminView && attScope === 'own';
  const showPersonalShiftControls = isFieldStaff;

  const statusTone = (st: AttendanceRecord['status']) => {
    if (st === 'Present' || st === 'Checked Out') return 'success';
    if (st === 'Late Arrival' || st === 'Early Check-Out') return 'warning';
    return 'danger';
  };

  const handleCheckIn = async () => {
    setCheckingGps(true);
    try {
      const gps = await captureBrowserGps();
      const res = await storeCheckInAttendance(
        gps.permissionDenied,
        undefined,
        gps.coordinates,
        gps.unavailable,
        {
          accuracyMeters: gps.accuracyMeters,
          capturedAddress: gps.capturedAddress,
        }
      );
      if (res.ok) {
        await loadAttendanceData();
      }
    } finally {
      setCheckingGps(false);
    }
  };

  const performCheckOut = async () => {
    if (!todayMyRecord) return;
    setCheckingGps(true);
    try {
      const gps = await captureBrowserGps();
      const res = await storeCheckOutAttendance(
        todayMyRecord.id,
        undefined,
        gps.coordinates,
        {
          accuracyMeters: gps.accuracyMeters,
          capturedAddress: gps.capturedAddress,
        }
      );
      if (res.ok) {
        await loadAttendanceData();
      }
    } finally {
      setCheckingGps(false);
    }
  };

  const handleCheckOut = async () => {
    if (!todayMyRecord) return;
    if (isShiftRestrictedExecutiveRole(user.roleCategory)) {
      setConfirmCheckOutOpen(true);
      return;
    }
    await performCheckOut();
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Employee',
      'Branch',
      'Check-In',
      'Check-Out',
      'Location Status',
      'Coordinates',
      'Status',
      'Correction',
    ];
    const rows = filteredRecords.map((r) => [
      r.date,
      r.employeeName,
      r.branchName,
      r.checkInTime,
      r.checkOutTime ?? '',
      r.locationStatus,
      r.coordinates ? `${r.coordinates.lat}, ${r.coordinates.lng}` : '',
      r.status,
      r.correctionRequested
        ? `${r.correctionRequested.requestedCheckOut} (${r.correctionRequested.approvalStatus})`
        : '',
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-report-${dateFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const viewingRecord = useMemo(
    () => scopedRecords.find((r) => r.id === viewingRecordId) ?? null,
    [scopedRecords, viewingRecordId]
  );

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewingRecord || !reqReason.trim()) return;
    setSavingAction(true);
    try {
      const requestedIso = new Date(`${viewingRecord.date}T${reqTime}:00`).toISOString();
      await apiRequest(`/attendance/${viewingRecord.id}/correction`, {
        method: 'POST',
        body: {
          requestedCheckOutAt: requestedIso,
          reason: reqReason.trim(),
        },
      });
      await loadAttendanceData();
      setViewingRecordId(null);
      setReqReason('');
      addToast({ title: 'Correction request submitted', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Correction failed',
        description: err instanceof ApiError ? err.message : 'Unable to request correction.',
        tone: 'error',
      });
    } finally {
      setSavingAction(false);
    }
  };

  const handleReviewCorrection = async (
    recordId: string,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    setSavingAction(true);
    try {
      await apiRequest(`/attendance/${recordId}/correction/review`, {
        method: 'POST',
        body: { decision },
      });
      await loadAttendanceData();
      setViewingRecordId(null);
      addToast({
        title: `Correction ${decision === 'APPROVED' ? 'approved' : 'rejected'}`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Review failed',
        description: err instanceof ApiError ? err.message : 'Unable to review correction.',
        tone: 'error',
      });
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'CRM & Activities' }, { label: 'Attendance' }]}
        title={isOwnView ? 'My Attendance & Shift' : 'Workforce Attendance & Corrections'}
        description={
          isOwnView
            ? 'Your daily shift check-in/out, GPS status, and attendance correction requests.'
            : 'Team attendance overview, correction approvals, and attendance reports.'
        }
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {!isOwnView && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleExportCsv}
                disabled={filteredRecords.length === 0}
              >
                <Download className="w-3.5 h-3.5" />
                Export Report
              </Button>
            )}
            {showPersonalShiftControls && (
              !todayMyRecord ? (
                todayApprovedLeave ? (
                  <StatusPill tone="info">On Approved Leave ({todayApprovedLeave.leaveType})</StatusPill>
                ) : (
                  <Button size="sm" onClick={handleCheckIn} disabled={checkingGps}>
                    <LogIn className="w-3.5 h-3.5" />
                    {checkingGps ? 'Capturing GPS...' : 'Check In'}
                  </Button>
                )
              ) : !todayMyRecord.checkOutTime ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleCheckOut}
                  disabled={checkingGps}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {checkingGps ? 'Capturing GPS...' : 'Check Out'}
                </Button>
              ) : (
                <StatusPill tone="success">Shift Completed Today</StatusPill>
              )
            )}
          </div>
        }
      />

      {/* Personal Shift Status Card for Field Staff / Own Scope */}
      {isOwnView && (
        <Card className="border-indigo-200/80 bg-indigo-50/40">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                My Shift Today • {todayDate}
              </p>
              {!todayMyRecord ? (
                todayApprovedLeave ? (
                  <p className="text-sm text-indigo-800 font-medium">
                    You are on approved {todayApprovedLeave.leaveType} leave today ({todayApprovedLeave.fromDate}). Shift check-in is disabled.
                  </p>
                ) : (
                  <p className="text-sm text-slate-700">
                    You have not checked in yet today ({user.branchName ?? 'HQ'}).{' '}
                    {user.roleCategory === 'store_sales_executive'
                      ? 'Check in with GPS to record your store shift attendance.'
                      : 'Check in with GPS to start field work.'}
                  </p>
                )
              ) : (
                <div className="flex flex-wrap items-center gap-3 text-sm text-slate-800">
                  <span className="font-mono font-semibold">
                    In: {todayMyRecord.checkInTime}
                    {todayMyRecord.checkOutTime ? ` → Out: ${todayMyRecord.checkOutTime}` : ''}
                  </span>
                  <StatusPill tone={statusTone(todayMyRecord.status)}>{todayMyRecord.status}</StatusPill>
                  {todayApprovedLeave && (
                    <StatusPill tone="info">
                      On Approved Leave ({todayApprovedLeave.leaveType})
                    </StatusPill>
                  )}
                  <StatusPill
                    tone={
                      todayMyRecord.locationStatus === 'Permission Denied' ||
                      todayMyRecord.locationStatus === 'GPS Unavailable'
                        ? 'warning'
                        : 'neutral'
                    }
                    hideIcon
                  >
                    {todayMyRecord.locationStatus}
                  </StatusPill>
                  {todayMyRecord.coordinates && (
                    <a
                      href={getGoogleMapsPointUrl(todayMyRecord.coordinates)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-mono text-indigo-600 hover:underline"
                    >
                      <MapPin className="w-3 h-3" />
                      {todayMyRecord.coordinates.lat.toFixed(5)}, {todayMyRecord.coordinates.lng.toFixed(5)}
                      {todayMyRecord.accuracyMeters ? ` (±${todayMyRecord.accuracyMeters}m)` : ''}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  )}
                  {todayMyRecord.capturedAddress && (
                    <span className="text-xs text-slate-600">
                      • {todayMyRecord.capturedAddress}
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="shrink-0">
              {!todayMyRecord ? (
                <Button size="sm" onClick={handleCheckIn} disabled={checkingGps}>
                  <LogIn className="w-3.5 h-3.5" />
                  {checkingGps ? 'Capturing GPS...' : 'Check In Now'}
                </Button>
              ) : !todayMyRecord.checkOutTime ? (
                <Button size="sm" variant="secondary" onClick={handleCheckOut} disabled={checkingGps}>
                  <LogOut className="w-3.5 h-3.5" />
                  {checkingGps ? 'Capturing GPS...' : 'Check Out'}
                </Button>
              ) : (
                <StatusPill tone="success">Shift Completed</StatusPill>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee or branch..."
              aria-label="Search attendance records"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {attScope !== 'own' && (
              <select
                value={ownershipFilter}
                onChange={(e) => setOwnershipFilter(e.target.value as 'all' | 'mine' | 'team')}
                aria-label="Filter attendance by ownership"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Attendance ({scopedRecords.length})</option>
                {isFieldStaff && (
                  <option value="mine">
                    My Attendance ({scopedRecords.filter((r) => r.employeeId === user.id).length})
                  </option>
                )}
                <option value="team">
                  {user.roleCategory === 'company_super_admin' || attScope === 'company'
                    ? 'Company Attendance'
                    : attScope === 'branch'
                    ? 'Branch Attendance'
                    : 'Team Attendance'}{' '}
                  ({scopedRecords.filter((r) => r.employeeId !== user.id).length})
                </option>
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter attendance by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses ({ownershipFilteredRecords.length})</option>
              {(['Present', 'Late Arrival', 'Early Check-Out', 'Missed Check-Out', 'Checked Out'] as AttendanceRecord['status'][]).map((st) => (
                <option key={st} value={st}>
                  {st} ({ownershipFilteredRecords.filter((r) => r.status === st).length})
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter attendance by date"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-mono"
            />
            {(searchQuery || ownershipFilter !== 'all' || dateFilter || statusFilter !== 'all') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearchQuery('');
                  setOwnershipFilter('all');
                  setDateFilter('');
                  setStatusFilter('all');
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Attendance Table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Attendance Log & Correction Requests</CardTitle>
            <CardDescription>View shift logs, GPS details, and review correction requests</CardDescription>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Branch</th>
                <th className="py-3 px-4">Check-In / Out</th>
                <th className="py-3 px-4">GPS</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-sm text-slate-500">
                    No attendance records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {rec.employeeName}
                      {rec.employeeId === user.id && (
                        <span className="ml-1 text-xs font-normal text-slate-400">(You)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                      {rec.date}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-700 whitespace-nowrap">
                      {rec.branchName}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                      {rec.checkInTime} → {rec.checkOutTime ?? '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-[13px]">
                      {rec.coordinates ? (
                        <a
                          href={getGoogleMapsPointUrl(rec.coordinates)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                          title={`${rec.coordinates.lat.toFixed(4)}, ${rec.coordinates.lng.toFixed(4)}`}
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          {rec.locationStatus}
                        </a>
                      ) : (
                        <span
                          className={
                            rec.locationStatus === 'Permission Denied' ||
                            rec.locationStatus === 'GPS Unavailable'
                              ? 'font-medium text-amber-700'
                              : 'text-slate-600'
                          }
                        >
                          {rec.locationStatus}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill tone={statusTone(rec.status)}>{rec.status}</StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setViewingRecordId(rec.id);
                          setReqTime('18:30');
                          setReqReason('');
                        }}
                        title="View Attendance Details"
                        aria-label={`View attendance for ${rec.employeeName} on ${rec.date}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={Boolean(viewingRecord)}
        onClose={() => setViewingRecordId(null)}
        title={viewingRecord ? `${viewingRecord.employeeName} — Attendance` : 'Attendance Details'}
        subtitle={viewingRecord ? `${viewingRecord.date} • ${viewingRecord.branchName}` : undefined}
        size="md"
      >
        {viewingRecord && (
          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Date</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">{viewingRecord.date}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Branch</p>
                <p className="font-medium text-slate-800 mt-0.5">{viewingRecord.branchName}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Status</p>
                <div className="mt-0.5">
                  <StatusPill tone={statusTone(viewingRecord.status)}>{viewingRecord.status}</StatusPill>
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Check-In</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">{viewingRecord.checkInTime}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Check-Out</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {viewingRecord.checkOutTime ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">GPS</p>
                <div className="mt-0.5">
                  {viewingRecord.coordinates ? (
                    <a
                      href={getGoogleMapsPointUrl(viewingRecord.coordinates)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {viewingRecord.locationStatus}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="font-medium text-amber-700">{viewingRecord.locationStatus}</span>
                  )}
                </div>
              </div>
            </div>

            {viewingRecord.correctionRequested && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-900">Correction Request</p>
                  <StatusPill
                    tone={
                      viewingRecord.correctionRequested.approvalStatus === 'Approved'
                        ? 'success'
                        : viewingRecord.correctionRequested.approvalStatus === 'Rejected'
                        ? 'danger'
                        : 'warning'
                    }
                    hideIcon
                  >
                    {viewingRecord.correctionRequested.approvalStatus}
                  </StatusPill>
                </div>
                <p className="text-slate-700">
                  Requested Check-Out:{' '}
                  <strong className="font-mono">{viewingRecord.correctionRequested.requestedCheckOut}</strong>
                </p>
                <p className="text-slate-600">Reason: {viewingRecord.correctionRequested.reason}</p>
              </div>
            )}

            {viewingRecord.employeeId === user.id &&
              (!viewingRecord.checkOutTime || viewingRecord.status === 'Missed Check-Out') &&
              !viewingRecord.correctionRequested && (
                <form onSubmit={handleSubmitCorrection} className="space-y-3 pt-2 border-t border-slate-200">
                  <p className="font-semibold text-slate-900">Request Attendance Correction</p>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Actual Check-Out Time</label>
                    <input
                      type="time"
                      required
                      value={reqTime}
                      onChange={(e) => setReqTime(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
                    <textarea
                      rows={3}
                      required
                      value={reqReason}
                      onChange={(e) => setReqReason(e.target.value)}
                      placeholder="Explain missed check-out or timing adjustment..."
                      className="w-full p-2.5 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setViewingRecordId(null)}>
                      Close
                    </Button>
                    <Button type="submit" disabled={savingAction}>
                      {savingAction ? 'Submitting...' : 'Submit Request'}
                    </Button>
                  </div>
                </form>
              )}

            {canApprove &&
              viewingRecord.correctionRequested?.approvalStatus === 'Pending' &&
              viewingRecord.employeeId !== user.id && (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingAction}
                    onClick={() => handleReviewCorrection(viewingRecord.id, 'REJECTED')}
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </Button>
                  <Button
                    type="button"
                    disabled={savingAction}
                    onClick={() => handleReviewCorrection(viewingRecord.id, 'APPROVED')}
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </Button>
                </div>
              )}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={confirmCheckOutOpen}
        onClose={() => setConfirmCheckOutOpen(false)}
        onConfirm={() => {
          setConfirmCheckOutOpen(false);
          void performCheckOut();
        }}
        title="Check Out & End Shift?"
        description="Once you check out, creating, editing, or deleting records will be locked in read-only mode until your next shift check-in."
        confirmLabel="Check Out Now"
        tone="danger"
      />
    </div>
  );
};
