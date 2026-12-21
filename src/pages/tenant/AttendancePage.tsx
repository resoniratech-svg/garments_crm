import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Clock,
  ClipboardCheck,
  Download,
  ExternalLink,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { AttendanceRecord } from '@/types/erp';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE } from '@/data/crmOpsData';
import {
  captureBrowserGps,
  getGoogleMapsPointUrl,
  isFieldStaffCheckInRole,
} from '@/utils/gps';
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
  SearchableSelect,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

export const AttendancePage: React.FC = () => {
  const navigate = useNavigate();
  const allAttendance = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const allLeaves = useAppStore((s) => s.tenantLeaves[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const checkInAttendance = useAppStore((s) => s.checkInAttendance);
  const checkOutAttendance = useAppStore((s) => s.checkOutAttendance);
  const requestAttendanceCorrection = useAppStore((s) => s.requestAttendanceCorrection);
  const reviewAttendanceCorrection = useAppStore((s) => s.reviewAttendanceCorrection);
  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const [checkingGps, setCheckingGps] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [empFilter, setEmpFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [correctionTarget, setCorrectionTarget] = useState<AttendanceRecord | null>(null);
  const [reqTime, setReqTime] = useState('18:30');
  const [reqReason, setReqReason] = useState('');

  const isUnpermittedAdmin =
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  const attScope = scopeOf('attendance');
  const scopedRecords = useMemo(
    () => (isUnpermittedAdmin ? [] : filterByDataScope(allAttendance, user, attScope, directReportIds)),
    [allAttendance, user, attScope, directReportIds, isUnpermittedAdmin]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      if (empFilter !== 'all' && r.employeeId !== empFilter) return false;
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
  }, [scopedRecords, empFilter, dateFilter, statusFilter, searchQuery]);

  const employeeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    scopedRecords.forEach((r) => seen.set(r.employeeId, r.employeeName));
    employees
      .filter((e) => e.status === 'active' && seen.has(e.id))
      .forEach((e) => seen.set(e.id, `${e.name} (${e.roleLabel})`));
    return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
  }, [scopedRecords, employees]);

  if (!tenant || !user) return null;

  if (!can('attendance', 'view') || isUnpermittedAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Attendance' }]} title="Attendance" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Attendance Restricted" description="Your role or monitoring permission does not permit viewing attendance records." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const todayMyRecord = allAttendance.find(
    (a) => a.employeeId === user.id && a.date === CRM_TODAY_DATE
  );
  const todayApprovedLeave = allLeaves.find(
    (l) =>
      l.employeeId === user.id &&
      l.status === 'Approved' &&
      l.dayMode === 'Full Day' &&
      l.fromDate <= CRM_TODAY_DATE &&
      l.toDate >= CRM_TODAY_DATE
  );
  const canApprove = can('attendance', 'approve') || hasCapability('viewAttendanceVisits');

  const isAdminView =
    attScope === 'company' || user.roleCategory === 'company_super_admin';
  const isFieldStaff = isFieldStaffCheckInRole(user.roleCategory);
  const isOwnView = !isAdminView && attScope === 'own';
  const showPersonalShiftControls = isFieldStaff || !isAdminView;

  const statusTone = (st: AttendanceRecord['status']) => {
    if (st === 'Present' || st === 'Checked Out') return 'success';
    if (st === 'Late Arrival' || st === 'Early Check-Out') return 'warning';
    return 'danger';
  };

  const handleCheckIn = async () => {
    setCheckingGps(true);
    try {
      const gps = await captureBrowserGps();
      checkInAttendance(gps.permissionDenied, undefined, gps.coordinates, gps.unavailable);
    } finally {
      setCheckingGps(false);
    }
  };

  const handleCheckOut = async () => {
    if (!todayMyRecord) return;
    setCheckingGps(true);
    try {
      const gps = await captureBrowserGps();
      checkOutAttendance(todayMyRecord.id, undefined, gps.coordinates);
    } finally {
      setCheckingGps(false);
    }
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

  const handleSubmitCorrection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctionTarget || !reqReason.trim()) return;
    requestAttendanceCorrection(correctionTarget.id, reqTime, reqReason.trim());
    setCorrectionTarget(null);
    setReqReason('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'CRM & Activities' }, { label: 'Attendance' }]}
        title={isOwnView ? 'My Attendance & Shift' : 'Workforce Attendance & Corrections'}
        description={
          isOwnView
            ? 'Your daily shift check-in/out, GPS status, and attendance correction requests.'
            : `Team attendance overview, correction approvals, and scoped attendance reports (${attScope ?? 'own'}).`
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
                My Shift Today • {CRM_TODAY_DATE}
              </p>
              {!todayMyRecord ? (
                todayApprovedLeave ? (
                  <p className="text-sm text-indigo-800 font-medium">
                    You are on approved {todayApprovedLeave.leaveType} leave today ({todayApprovedLeave.fromDate}). Shift check-in is disabled.
                  </p>
                ) : (
                  <p className="text-sm text-slate-700">
                    You have not checked in yet today ({user.branchName ?? 'HQ'}). Check in with GPS to start field work.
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
                      {todayMyRecord.coordinates.lat.toFixed(4)}, {todayMyRecord.coordinates.lng.toFixed(4)}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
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

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Records in Scope"
          value={filteredRecords.length}
          subtitle={`Scope: ${attScope ?? 'own'}`}
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <StatCard
          label="On-Time Check-Ins"
          value={filteredRecords.filter((r) => r.status === 'Present' || r.status === 'Checked Out').length}
          deltaTone="positive"
          icon={<Check className="w-4 h-4" />}
        />
        <StatCard
          label="Late / Early / Missed"
          value={filteredRecords.filter((r) => r.status === 'Late Arrival' || r.status === 'Early Check-Out' || r.status === 'Missed Check-Out').length}
          deltaTone="warning"
          icon={<Clock className="w-4 h-4" />}
        />
        <StatCard
          label="Pending Corrections"
          value={filteredRecords.filter((r) => r.correctionRequested?.approvalStatus === 'Pending').length}
          subtitle="Awaiting manager review"
          icon={<ShieldCheck className="w-4 h-4" />}
        />
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-3.5 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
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
          {employeeOptions.length > 1 && (
            <SearchableSelect
              value={empFilter}
              onChange={setEmpFilter}
              options={employeeOptions}
              allLabel="All Employees"
              searchPlaceholder="Search employee..."
              ariaLabel="Filter attendance by employee"
              className="w-52"
            />
          )}
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter attendance by date"
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-mono"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter attendance by status"
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
          >
            <option value="all">All Statuses</option>
            <option value="Present">Present</option>
            <option value="Late Arrival">Late Arrival</option>
            <option value="Early Check-Out">Early Check-Out</option>
            <option value="Missed Check-Out">Missed Check-Out</option>
            <option value="Checked Out">Checked Out</option>
          </select>
          {(searchQuery || empFilter !== 'all' || dateFilter || statusFilter !== 'all') && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSearchQuery('');
                setEmpFilter('all');
                setDateFilter('');
                setStatusFilter('all');
              }}
            >
              Reset
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Attendance Table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Attendance Log & Correction Requests</CardTitle>
            <CardDescription>Click Request Correction on missed check-outs or review pending requests</CardDescription>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Date & Branch</th>
                <th className="py-3 px-4">Check-In / Out</th>
                <th className="py-3 px-4">Location & GPS</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                    No attendance records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-semibold text-slate-900">{rec.employeeName}</td>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-800">{rec.date}</p>
                    <p className="text-[13px] text-slate-600">{rec.branchName}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700">
                    {rec.checkInTime} → {rec.checkOutTime ?? '—'}
                    {rec.correctionRequested && (
                      <p className="text-[11px] font-sans text-amber-700 mt-0.5">
                        Req: {rec.correctionRequested.requestedCheckOut} ({rec.correctionRequested.approvalStatus})
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-col items-start gap-1">
                      <StatusPill
                        tone={
                          rec.locationStatus === 'Permission Denied' ||
                          rec.locationStatus === 'GPS Unavailable'
                            ? 'warning'
                            : 'neutral'
                        }
                        hideIcon
                      >
                        {rec.locationStatus}
                      </StatusPill>
                      {rec.coordinates && (
                        <a
                          href={getGoogleMapsPointUrl(rec.coordinates)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-indigo-600 hover:underline"
                        >
                          <MapPin className="w-3 h-3" />
                          {rec.coordinates.lat.toFixed(4)}, {rec.coordinates.lng.toFixed(4)}
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <StatusPill tone={statusTone(rec.status)}>{rec.status}</StatusPill>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {rec.employeeId === user.id &&
                        (!rec.checkOutTime || rec.status === 'Missed Check-Out') &&
                        !rec.correctionRequested && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setCorrectionTarget(rec);
                              setReqTime('18:30');
                            }}
                          >
                            Request Correction
                          </Button>
                        )}
                      {canApprove && rec.correctionRequested?.approvalStatus === 'Pending' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => reviewAttendanceCorrection(rec.id, 'Rejected')}
                          >
                            <X className="w-3 h-3" /> Reject
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => reviewAttendanceCorrection(rec.id, 'Approved')}
                          >
                            <Check className="w-3 h-3" /> Approve
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title="Request Attendance Correction"
        subtitle={correctionTarget ? `${correctionTarget.date} • Check-In ${correctionTarget.checkInTime}` : undefined}
      >
        <form onSubmit={handleSubmitCorrection} className="space-y-4 text-sm">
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
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Submit Request</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
