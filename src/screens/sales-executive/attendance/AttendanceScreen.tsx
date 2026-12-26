import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  LogIn,
  LogOut,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ATTENDANCE_MAX_ACCURACY_METERS,
  AttendanceGpsCaptureResult,
  captureAttendanceGps,
  openExternalUrl,
} from '@/services/gps';
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { AttendanceStatus } from '@/types/erp';
import {
  AttendanceOwnershipFilter,
  buildAttendanceCsvContent,
  canPerformPersonalAttendanceShift,
  computeAttendanceKpis,
  computeAttendanceStatusCounts,
  filterAttendanceByOwnership,
  formatCapturedTimeInTimeZone,
  getAttendanceOwnershipOptions,
  getDisplayAddress,
  getResolvedCheckInLocation,
  getResolvedCheckOutLocation,
  getSafeLocationMapsUrl,
  isUnpermittedCompanyAdminForAttendance,
  isValidAttendanceTime,
  resolveSafeTimeZone,
} from '@/utils/attendance';
import { getTodayIsoDate } from '@/utils/date';

const ATT_STATUSES: Array<'All' | AttendanceStatus> = [
  'All',
  'Present',
  'Late Arrival',
  'Early Check-Out',
  'Missed Check-Out',
  'Checked Out',
];

export const AttendanceScreen: React.FC = () => {
  const { user, tenant, scopeOf, directReportIds, can, hasCapability, accent, accentSoft } =
    usePermissions();
  const attScope = scopeOf('attendance');
  const isAdminView = attScope === 'company' || user?.roleCategory === 'company_super_admin';
  const isUnpermittedAdmin = isUnpermittedCompanyAdminForAttendance(user, hasCapability);
  const isOwnView = !isAdminView && attScope === 'own';
  const showPersonalShiftControls = canPerformPersonalAttendanceShift(user, tenant);
  const canApproveAttendance =
    can('attendance', 'approve') || hasCapability('viewAttendanceVisits');
  const tenantTimeZone = resolveSafeTimeZone(tenant?.timezone);
  const activeTenantId = tenant?.id ?? '';

  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allAttendance = useCrmStore((s) => s.attendance);
  const allLeaves = useCrmStore((s) => s.leaves);
  const checkIn = useCrmStore((s) => s.checkIn);
  const checkOut = useCrmStore((s) => s.checkOut);
  const requestCorrection = useCrmStore((s) => s.requestAttendanceCorrection);
  const reviewCorrection = useCrmStore((s) => s.reviewAttendanceCorrection);

  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);
  const [capturingMode, setCapturingMode] = useState<'checkin' | 'checkout' | null>(null);
  const [gpsWarning, setGpsWarning] = useState<{
    mode: 'checkin' | 'checkout';
    gps: AttendanceGpsCaptureResult;
  } | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [corrId, setCorrId] = useState<string | null>(null);
  const [corrTime, setCorrTime] = useState('18:30');
  const [corrReason, setCorrReason] = useState('');
  const [corrTimeError, setCorrTimeError] = useState('');
  const [corrReasonError, setCorrReasonError] = useState('');

  // Filters
  const [query, setQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<AttendanceOwnershipFilter>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | AttendanceStatus>('All');
  const [dateFilter, setDateFilter] = useState('');
  const [empFilter, setEmpFilter] = useState('All');
  const [empPickerOpen, setEmpPickerOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');

  // Reset tenant-specific local UI state ONLY when the active tenant identity actually changes
  const prevTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current === activeTenantId) return;
    prevTenantIdRef.current = activeTenantId;
    setQuery('');
    setOwnershipFilter('all');
    setStatusFilter('All');
    setDateFilter('');
    setEmpFilter('All');
    setEmpPickerOpen(false);
    setEmpSearch('');
    setCorrId(null);
    setCorrTime('18:30');
    setCorrReason('');
    setCorrTimeError('');
    setCorrReasonError('');
    setGpsWarning(null);
    setConsentOpen(false);
  }, [activeTenantId]);

  const today = getTodayIsoDate(tenantTimeZone);

  const scoped = useMemo(
    () => (isUnpermittedAdmin ? [] : filterByDataScope(allAttendance, user, attScope, directReportIds)),
    [allAttendance, user, attScope, directReportIds, isUnpermittedAdmin]
  );

  const ownershipOptions = useMemo(
    () => getAttendanceOwnershipOptions(scoped, user, attScope, showPersonalShiftControls),
    [scoped, user, attScope, showPersonalShiftControls]
  );

  const ownershipFiltered = useMemo(
    () => filterAttendanceByOwnership(scoped, user, attScope, ownershipFilter),
    [scoped, user, attScope, ownershipFilter]
  );

  // Strictly active employees within permitted attendance scope
  const activeScopedEmployees = useMemo(() => {
    if (!user) return [];
    const active = employees.filter((e) => e.status === 'active');
    if (isAdminView) return active;
    if (attScope === 'branch' && user.branchId) {
      return active.filter((e) => e.id === user.id || e.branchId === user.branchId);
    }
    if (attScope === 'direct_reports' || hasCapability('viewAttendanceVisits')) {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    return active.filter((e) => e.id === user.id);
  }, [employees, user, isAdminView, attScope, directReportIds, hasCapability]);

  const activeEmployeeIds = useMemo(
    () => activeScopedEmployees.map((e) => e.id),
    [activeScopedEmployees]
  );

  const actor: TaskActionActor = useMemo(
    () => ({ user, directReportIds, tenant, activeEmployeeIds }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );

  const myToday = useMemo(
    () => (user ? allAttendance.find((a) => a.employeeId === user.id && a.date === today) : undefined),
    [allAttendance, user, today]
  );

  const todayApprovedLeave = useMemo(
    () =>
      user
        ? allLeaves.find(
            (l) =>
              l.employeeId === user.id &&
              l.status === 'Approved' &&
              l.dayMode === 'Full Day' &&
              l.fromDate <= today &&
              l.toDate >= today
          )
        : undefined,
    [allLeaves, user, today]
  );

  // Records after ownership, date, employee, and search filters (before status filter)
  // so status chip counts stay accurate and update live across all other filters.
  const baseFilteredForStatusCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ownershipFiltered.filter((a) => {
      if (dateFilter && a.date !== dateFilter) return false;
      if (empFilter !== 'All' && a.employeeId !== empFilter) return false;
      if (!q) return true;
      return (
        a.employeeName.toLowerCase().includes(q) ||
        a.branchName.toLowerCase().includes(q) ||
        a.status.toLowerCase().includes(q) ||
        a.date.includes(q)
      );
    });
  }, [ownershipFiltered, query, dateFilter, empFilter]);

  const statusCounts = useMemo(
    () => computeAttendanceStatusCounts(baseFilteredForStatusCounts),
    [baseFilteredForStatusCounts]
  );

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return baseFilteredForStatusCounts;
    return baseFilteredForStatusCounts.filter((a) => a.status === statusFilter);
  }, [baseFilteredForStatusCounts, statusFilter]);

  const kpis = useMemo(() => computeAttendanceKpis(filtered), [filtered]);

  const filteredEmployeeOptions = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return activeScopedEmployees.filter(
      (e) =>
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.roleLabel.toLowerCase().includes(q)
    );
  }, [activeScopedEmployees, empSearch]);

  const selectedEmpLabel =
    empFilter === 'All'
      ? 'All Employees'
      : activeScopedEmployees.find((e) => e.id === empFilter)?.name ?? 'Employee';

  const hasActiveFilters = Boolean(
    query.trim() ||
      ownershipFilter !== 'all' ||
      statusFilter !== 'All' ||
      dateFilter ||
      empFilter !== 'All'
  );

  const resetAllFilters = () => {
    setQuery('');
    setOwnershipFilter('all');
    setStatusFilter('All');
    setDateFilter('');
    setEmpFilter('All');
  };

  const resetCorrectionSheet = () => {
    setCorrId(null);
    setCorrTime('18:30');
    setCorrReason('');
    setCorrTimeError('');
    setCorrReasonError('');
  };

  const handleOpenMapUrl = async (url: string | null) => {
    if (!url) {
      addToast({
        title: 'Location coordinates unavailable',
        description: 'No valid GPS coordinates were recorded for this event.',
        tone: 'warning',
      });
      return;
    }
    const opened = await openExternalUrl(url);
    if (!opened) {
      addToast({
        title: 'Unable to open Google Maps',
        description: 'No compatible maps app or browser was found.',
        tone: 'warning',
      });
    }
  };

  const formatCapturedTime = (iso?: string) => formatCapturedTimeInTimeZone(iso, tenantTimeZone);

  const commitCheckIn = (gps: AttendanceGpsCaptureResult) => {
    if (!user) return;
    const branchId = user.branchId ?? tenant?.branches[0]?.id ?? '';
    const branchName = user.branchName ?? tenant?.branches[0]?.name ?? 'HQ';

    const res = checkIn(
      {
        employeeId: user.id,
        employeeName: user.name,
        branchId,
        branchName,
        locationStatus: gps.locationStatus,
        coordinates: gps.coordinates,
        accuracyMeters: gps.accuracyMeters,
        checkInLocation: gps.snapshot,
      },
      actor
    );
    setGpsWarning(null);
    if (!res.ok || !res.record) {
      addToast({ title: res.error ?? 'Could not check in', tone: 'warning' });
      return;
    }
    addToast({
      title: `Checked in at ${res.record.checkInTime} (${res.record.status})`,
      description:
        gps.locationStatus === 'Verified'
          ? gps.address ?? 'Coordinates saved. Address unavailable.'
          : `GPS status: ${gps.locationStatus}.`,
      tone:
        gps.locationStatus === 'Verified' &&
        !gps.isInaccurate &&
        res.record.status === 'Present'
          ? 'success'
          : 'warning',
    });
  };

  const commitCheckOut = (gps: AttendanceGpsCaptureResult) => {
    if (!myToday) return;
    const res = checkOut(myToday.id, gps.coordinates, actor, undefined, gps.snapshot);
    setGpsWarning(null);
    if (!res.ok || !res.record) {
      addToast({ title: res.error ?? 'Could not check out', tone: 'warning' });
      return;
    }
    const isEarly = res.record.status === 'Early Check-Out';
    addToast({
      title: `Checked out at ${res.record.checkOutTime} (${res.record.status})`,
      description: gps.coordinates
        ? gps.address ?? 'Check-out coordinates saved. Address unavailable.'
        : `Checked out with status: ${gps.locationStatus}.`,
      tone: isEarly || gps.locationStatus !== 'Verified' || gps.isInaccurate ? 'warning' : 'success',
    });
  };

  const performCheckIn = async (forceProceed = false) => {
    setConsentOpen(false);
    if (!user || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setCapturingMode('checkin');
    setGpsWarning(null);
    try {
      const gps = await captureAttendanceGps();
      if (!forceProceed && (gps.unavailable || gps.permissionDenied || gps.isInaccurate)) {
        setGpsWarning({ mode: 'checkin', gps });
        return;
      }
      commitCheckIn(gps);
    } finally {
      inFlightRef.current = false;
      setCapturingMode(null);
      setBusy(false);
    }
  };

  const handleCheckOut = async (forceProceed = false) => {
    if (!myToday || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setCapturingMode('checkout');
    setGpsWarning(null);
    try {
      const gps = await captureAttendanceGps();
      if (!forceProceed && (gps.unavailable || gps.permissionDenied || gps.isInaccurate)) {
        setGpsWarning({ mode: 'checkout', gps });
        return;
      }
      commitCheckOut(gps);
    } finally {
      inFlightRef.current = false;
      setCapturingMode(null);
      setBusy(false);
    }
  };

  const handleExportCsv = async () => {
    if (isOwnView) {
      addToast({ title: 'Export is available for team attendance view only', tone: 'warning' });
      return;
    }
    if (filtered.length === 0) {
      addToast({ title: 'No attendance records to export', tone: 'warning' });
      return;
    }
    const csv = buildAttendanceCsvContent(filtered);
    try {
      await Share.share({
        title: `attendance-report-${dateFilter || 'all'}.csv`,
        message: csv,
      });
    } catch {
      addToast({ title: 'Unable to share report', tone: 'warning' });
    }
  };

  const handleSubmitCorrection = () => {
    if (!corrId) return;
    // Prevent submitting a correction against a stale/out-of-scope record after a tenant switch.
    const targetRecord = scoped.find((r) => r.id === corrId);
    if (!targetRecord || targetRecord.employeeId !== user?.id) {
      resetCorrectionSheet();
      addToast({
        title: 'Attendance record unavailable',
        description: 'The selected record is no longer available in this workspace.',
        tone: 'warning',
      });
      return;
    }
    let hasErr = false;
    if (!isValidAttendanceTime(corrTime)) {
      setCorrTimeError('Enter valid 24-hour time (HH:MM, e.g. 18:30).');
      hasErr = true;
    } else {
      setCorrTimeError('');
    }
    if (!corrReason.trim()) {
      setCorrReasonError('Reason is required.');
      hasErr = true;
    } else {
      setCorrReasonError('');
    }
    if (hasErr) return;

    const res = requestCorrection(corrId, corrTime.trim(), corrReason.trim(), actor);
    if (!res.ok) {
      setCorrReasonError(res.error ?? 'Could not submit correction request.');
      return;
    }
    resetCorrectionSheet();
    addToast({
      title: 'Correction request submitted',
      description: 'Manager notified for approval.',
      tone: 'info',
    });
  };

  const handleReviewCorrection = (attendanceId: string, decision: 'Approved' | 'Rejected') => {
    const res = reviewCorrection(attendanceId, decision, actor);
    if (!res.ok) {
      addToast({ title: res.error ?? 'Action not permitted', tone: 'warning' });
      return;
    }
    addToast({
      title: `Attendance correction ${decision.toLowerCase()}`,
      tone: decision === 'Approved' ? 'success' : 'warning',
    });
  };

  const scopeLabel =
    attScope === 'company'
      ? 'company'
      : attScope === 'branch'
        ? 'branch'
        : attScope === 'direct_reports'
          ? 'direct_reports'
          : 'own';

  if (isUnpermittedAdmin) {
    return <AccessDeniedScreen moduleName="Attendance" />;
  }

  return (
    <View style={styles.root}>
      <AppHeader
        title={isOwnView ? 'My Attendance' : 'Team Attendance'}
        subtitle={`GPS check-in/out & corrections • ${scopeLabel} scope`}
        showBack
        rightAction={
          !isOwnView ? (
            <Button
              label="Export"
              size="sm"
              variant="outline"
              disabled={filtered.length === 0}
              icon={<Download size={13} color={COLORS.textPrimary} />}
              onPress={handleExportCsv}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Personal Today's Shift Card */}
        {showPersonalShiftControls ? (
          <Card>
            <CardHeader
              title={`Today's Shift • ${today}`}
              subtitle={`Assigned Branch: ${user?.branchName ?? tenant?.branches[0]?.name ?? 'HQ'} • GPS captured on Check In / Check Out only.`}
            />
            {capturingMode ? (
              <View style={styles.capturingRow}>
                <ActivityIndicator size="small" color={accent} />
                <Text style={styles.capturingText}>
                  Capturing GPS location{capturingMode === 'checkout' ? ' for check-out' : ''}...
                </Text>
              </View>
            ) : null}

            {gpsWarning ? (
              <View style={styles.corrBox}>
                <Text style={styles.corrTitle}>
                  {gpsWarning.gps.permissionDenied
                    ? 'Location permission denied'
                    : gpsWarning.gps.servicesDisabled
                      ? 'Location services disabled'
                      : gpsWarning.gps.isInaccurate
                        ? `Low GPS accuracy (±${gpsWarning.gps.accuracyMeters}m > ${ATTENDANCE_MAX_ACCURACY_METERS}m)`
                        : 'GPS location unavailable'}
                </Text>
                <Text style={styles.meta}>
                  {gpsWarning.gps.isInaccurate
                    ? `Current reading: ${getDisplayAddress(gpsWarning.gps.snapshot)}. You can retry for a clearer signal or proceed with this reading.`
                    : gpsWarning.gps.error ?? 'No live GPS coordinates were captured. You can retry or continue without live GPS.'}
                </Text>
                <View style={styles.btnRow}>
                  <Button
                    label="Retry GPS"
                    size="sm"
                    variant="outline"
                    loading={busy}
                    onPress={() =>
                      gpsWarning.mode === 'checkin' ? performCheckIn(false) : handleCheckOut(false)
                    }
                  />
                  <Button
                    label={
                      gpsWarning.gps.isInaccurate
                        ? 'Use Current Reading'
                        : 'Continue Without GPS'
                    }
                    size="sm"
                    accentColor={accent}
                    onPress={() =>
                      gpsWarning.mode === 'checkin'
                        ? commitCheckIn(gpsWarning.gps)
                        : commitCheckOut(gpsWarning.gps)
                    }
                  />
                </View>
              </View>
            ) : null}

            {todayApprovedLeave && !myToday ? (
              <View style={styles.corrBox}>
                <Text style={styles.corrTitle}>On Approved Full-Day Leave</Text>
                <Text style={styles.meta}>
                  {todayApprovedLeave.leaveType} ({todayApprovedLeave.fromDate} →{' '}
                  {todayApprovedLeave.toDate}). Check-in is blocked while on full-day leave.
                </Text>
              </View>
            ) : myToday ? (
              (() => {
                const inLoc = getResolvedCheckInLocation(myToday);
                const inMapUrl = getSafeLocationMapsUrl(inLoc);
                const outLoc = getResolvedCheckOutLocation(myToday);
                const outMapUrl = getSafeLocationMapsUrl(outLoc);
                const inCaptured = formatCapturedTime(inLoc.capturedAt);
                const outCaptured = formatCapturedTime(outLoc?.capturedAt);
                return (
                  <View style={{ gap: 8, marginTop: gpsWarning ? 10 : 0 }}>
                    <View style={styles.topRow}>
                      <StatusPill label={myToday.status} tone={mapStatusToTone(myToday.status)} />
                      {myToday.checkOutTime ? (
                        <StatusPill label="Shift Completed Today" tone="success" hideDot />
                      ) : null}
                    </View>

                    <View style={styles.locBox}>
                      <Text style={styles.locHeading}>Check In Location • {myToday.checkInTime}</Text>
                      <Text style={styles.locAddress}>{getDisplayAddress(inLoc)}</Text>
                      <Text style={styles.meta}>
                        GPS: {inLoc.locationStatus}
                        {typeof inLoc.accuracyMeters === 'number'
                          ? ` • ±${Math.round(inLoc.accuracyMeters)}m`
                          : ''}
                        {inCaptured ? ` • Captured ${inCaptured}` : ''}
                      </Text>
                      {inMapUrl &&
                      typeof inLoc.latitude === 'number' &&
                      typeof inLoc.longitude === 'number' ? (
                        <Pressable
                          onPress={() => handleOpenMapUrl(inMapUrl)}
                          style={styles.mapLinkRow}
                        >
                          <MapPin size={12} color={accent} />
                          <Text style={[styles.mapLinkText, { color: accent }]}>
                            View Location ({inLoc.latitude.toFixed(5)}, {inLoc.longitude.toFixed(5)})
                          </Text>
                          <ExternalLink size={11} color={accent} />
                        </Pressable>
                      ) : null}
                    </View>

                    {outLoc ? (
                      <View style={styles.locBox}>
                        <Text style={styles.locHeading}>
                          Check Out Location{myToday.checkOutTime ? ` • ${myToday.checkOutTime}` : ''}
                        </Text>
                        <Text style={styles.locAddress}>{getDisplayAddress(outLoc)}</Text>
                        <Text style={styles.meta}>
                          GPS: {outLoc.locationStatus}
                          {typeof outLoc.accuracyMeters === 'number'
                            ? ` • ±${Math.round(outLoc.accuracyMeters)}m`
                            : ''}
                          {outCaptured ? ` • Captured ${outCaptured}` : ''}
                        </Text>
                        {outMapUrl &&
                        typeof outLoc.latitude === 'number' &&
                        typeof outLoc.longitude === 'number' ? (
                          <Pressable
                            onPress={() => handleOpenMapUrl(outMapUrl)}
                            style={styles.mapLinkRow}
                          >
                            <MapPin size={12} color={accent} />
                            <Text style={[styles.mapLinkText, { color: accent }]}>
                              View Location ({outLoc.latitude.toFixed(5)}, {outLoc.longitude.toFixed(5)})
                            </Text>
                            <ExternalLink size={11} color={accent} />
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}

                    {!myToday.checkOutTime ? (
                      <Button
                        label="Check Out"
                        variant="danger"
                        loading={busy}
                        icon={<LogOut size={15} color={COLORS.white} />}
                        onPress={() => handleCheckOut(false)}
                      />
                    ) : null}
                  </View>
                );
              })()
            ) : (
              <Button
                label="Check In Now (GPS)"
                accentColor={accent}
                loading={busy}
                style={gpsWarning ? { marginTop: 10 } : undefined}
                icon={<LogIn size={15} color={COLORS.white} />}
                onPress={() => setConsentOpen(true)}
              />
            )}
          </Card>
        ) : null}

        {/* 4 Summary KPI Cards */}
        <View style={styles.kpiRow}>
          <StatCard
            label="Records in Scope"
            value={kpis.recordsInScope}
            subtitle={`Scope: ${scopeLabel}`}
            icon={<ClipboardCheck size={15} color={accent} />}
            accentSoft={accentSoft}
          />
          <StatCard
            label="On-Time Check-Ins"
            value={kpis.onTimeCheckIns}
            deltaTone="positive"
            icon={<Check size={15} color={COLORS.successFg} />}
            accentSoft={COLORS.successSoft}
          />
        </View>
        <View style={styles.kpiRow}>
          <StatCard
            label="Late / Early / Missed"
            value={kpis.exceptions}
            deltaTone="warning"
            icon={<Clock size={15} color={COLORS.warningFg} />}
            accentSoft={COLORS.warningSoft}
          />
          <StatCard
            label="Pending Corrections"
            value={kpis.pendingCorrections}
            subtitle="Awaiting manager review"
            icon={<ShieldCheck size={15} color={COLORS.infoFg} />}
            accentSoft={COLORS.infoSoft}
          />
        </View>

        {/* Search */}
        <Input
          placeholder="Search employee, branch, status, date..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Ownership Filter Chips (authorized non-own roles only) */}
        {attScope !== 'own' && ownershipOptions.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {ownershipOptions.map((opt) => {
              const active = ownershipFilter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setOwnershipFilter(opt.key)}
                  style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${opt.label} (${opt.count})`}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {opt.label} ({opt.count})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Status Chips with live counts */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {ATT_STATUSES.map((st) => {
            const active = statusFilter === st;
            const count = statusCounts[st];
            return (
              <Pressable
                key={st}
                onPress={() => setStatusFilter(st)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${st} (${count})`}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {st} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Date Picker, Employee Selector & Full Reset */}
        <View style={styles.filterRow}>
          <View style={{ flex: 1 }}>
            <DatePickerField
              value={dateFilter}
              onChange={setDateFilter}
              placeholder="Filter by date"
              accentColor={accent}
              timeZone={tenantTimeZone}
              accessibilityLabel="Filter attendance by date"
            />
          </View>
          {!isOwnView && activeScopedEmployees.length > 1 ? (
            <Pressable
              onPress={() => {
                setEmpSearch('');
                setEmpPickerOpen(true);
              }}
              style={styles.selectorBtn}
            >
              <Text style={styles.selectorText} numberOfLines={1}>
                {selectedEmpLabel}
              </Text>
              <ChevronDown size={14} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
          {hasActiveFilters ? (
            <Button label="Reset" size="sm" variant="outline" onPress={resetAllFilters} />
          ) : null}
        </View>

        {/* Attendance Log Cards */}
        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              title="No attendance records"
              description="No attendance records match the selected filters."
            />
          </Card>
        ) : (
          filtered.map((a) => {
            const canRequestCorr =
              a.employeeId === user?.id &&
              (!a.checkOutTime || a.status === 'Missed Check-Out') &&
              !a.correctionRequested;
            const canReviewThis =
              canApproveAttendance &&
              user &&
              a.employeeId !== user.id &&
              a.correctionRequested?.approvalStatus === 'Pending' &&
              isRecordInScope(a, user, attScope, directReportIds);
            const inLoc = getResolvedCheckInLocation(a);
            const inMapUrl = getSafeLocationMapsUrl(inLoc);
            const outLoc = getResolvedCheckOutLocation(a);
            const outMapUrl = getSafeLocationMapsUrl(outLoc);
            return (
              <Card key={a.id}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>
                      {a.employeeName}
                      {user?.id && a.employeeId === user.id ? (
                        <Text style={styles.youTag}> (You)</Text>
                      ) : null}
                    </Text>
                    <Text style={styles.meta}>
                      {a.date} • Branch: {a.branchName}
                    </Text>
                  </View>
                  <StatusPill label={a.status} tone={mapStatusToTone(a.status)} />
                </View>

                <View style={styles.locBox}>
                  <Text style={styles.locHeading}>Check In Location • {a.checkInTime}</Text>
                  <Text style={styles.locAddress}>{getDisplayAddress(inLoc)}</Text>
                  <Text style={styles.meta}>
                    GPS: {inLoc.locationStatus}
                    {typeof inLoc.accuracyMeters === 'number'
                      ? ` • ±${Math.round(inLoc.accuracyMeters)}m`
                      : ''}
                  </Text>
                  {inMapUrl ? (
                    <Pressable
                      onPress={() => handleOpenMapUrl(inMapUrl)}
                      style={styles.mapLinkRow}
                    >
                      <MapPin size={12} color={accent} />
                      <Text style={[styles.mapLinkText, { color: accent }]}>View on Map</Text>
                      <ExternalLink size={11} color={accent} />
                    </Pressable>
                  ) : null}
                </View>

                {outLoc ? (
                  <View style={styles.locBox}>
                    <Text style={styles.locHeading}>
                      Check Out Location{a.checkOutTime ? ` • ${a.checkOutTime}` : ''}
                    </Text>
                    <Text style={styles.locAddress}>{getDisplayAddress(outLoc)}</Text>
                    <Text style={styles.meta}>
                      GPS: {outLoc.locationStatus}
                      {typeof outLoc.accuracyMeters === 'number'
                        ? ` • ±${Math.round(outLoc.accuracyMeters)}m`
                        : ''}
                    </Text>
                    {outMapUrl ? (
                      <Pressable
                        onPress={() => handleOpenMapUrl(outMapUrl)}
                        style={styles.mapLinkRow}
                      >
                        <MapPin size={12} color={accent} />
                        <Text style={[styles.mapLinkText, { color: accent }]}>View on Map</Text>
                        <ExternalLink size={11} color={accent} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {a.correctionRequested ? (
                  <View style={styles.corrBox}>
                    <Text style={styles.corrTitle}>
                      Correction ({a.correctionRequested.approvalStatus}): Out{' '}
                      {a.correctionRequested.requestedCheckOut}
                    </Text>
                    <Text style={styles.meta}>{a.correctionRequested.reason}</Text>
                    {canReviewThis ? (
                      <View style={styles.btnRow}>
                        <Button
                          label="Approve"
                          size="sm"
                          variant="success"
                          icon={<Check size={14} color={COLORS.white} />}
                          onPress={() => handleReviewCorrection(a.id, 'Approved')}
                        />
                        <Button
                          label="Reject"
                          size="sm"
                          variant="danger"
                          icon={<X size={14} color={COLORS.white} />}
                          onPress={() => handleReviewCorrection(a.id, 'Rejected')}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : canRequestCorr ? (
                  <Button
                    label="Request Correction"
                    size="sm"
                    variant="outline"
                    style={{ marginTop: 10, alignSelf: 'flex-start' }}
                    onPress={() => {
                      setCorrId(a.id);
                      setCorrTime('18:30');
                      setCorrReason('');
                      setCorrTimeError('');
                      setCorrReasonError('');
                    }}
                  />
                ) : null}
              </Card>
            );
          })
        )}
      </ScrollView>

      <ConfirmDialog
        visible={consentOpen}
        title="Location Permission Notice"
        description="Garments CRM records your one-time GPS coordinates, accuracy, and readable street address only at the moment of Check In / Check Out to verify field attendance. No background tracking is performed."
        confirmLabel="Allow & Check In"
        cancelLabel="Cancel"
        onConfirm={() => performCheckIn(false)}
        onCancel={() => setConsentOpen(false)}
      />

      <BottomSheet
        visible={Boolean(corrId)}
        title="Request Attendance Correction"
        onClose={resetCorrectionSheet}
      >
        <Input
          label="Requested Check-Out (HH:MM) *"
          value={corrTime}
          onChangeText={(val) => {
            setCorrTime(val);
            if (corrTimeError) setCorrTimeError('');
          }}
          placeholder="18:30"
          error={corrTimeError || undefined}
        />
        <Input
          label="Reason *"
          value={corrReason}
          onChangeText={(val) => {
            setCorrReason(val);
            if (corrReasonError) setCorrReasonError('');
          }}
          multiline
          placeholder="Explain missed check-out or timing adjustment..."
          error={corrReasonError || undefined}
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label="Submit Request"
          fullWidth
          accentColor={accent}
          style={{ marginTop: 18 }}
          onPress={handleSubmitCorrection}
        />
      </BottomSheet>

      <BottomSheet
        visible={empPickerOpen}
        title="Filter by Employee"
        onClose={() => setEmpPickerOpen(false)}
      >
        <Input
          placeholder="Search employee or role..."
          value={empSearch}
          onChangeText={setEmpSearch}
          leftIcon={<Search size={15} color={COLORS.textPlaceholder} />}
          containerStyle={{ marginBottom: 10 }}
        />
        <View style={{ gap: 6 }}>
          <Pressable
            onPress={() => {
              setEmpFilter('All');
              setEmpPickerOpen(false);
            }}
            style={[
              styles.optionRow,
              empFilter === 'All' && { borderColor: accent, backgroundColor: accentSoft },
            ]}
          >
            <Text style={styles.optionTitle}>All Employees</Text>
          </Pressable>
          {filteredEmployeeOptions.map((emp) => (
            <Pressable
              key={emp.id}
              onPress={() => {
                setEmpFilter(emp.id);
                setEmpPickerOpen(false);
              }}
              style={[
                styles.optionRow,
                empFilter === emp.id && { borderColor: accent, backgroundColor: accentSoft },
              ]}
            >
              <Text style={styles.optionTitle}>{emp.name}</Text>
              <Text style={styles.meta}>{emp.roleLabel}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: '48%',
  },
  selectorText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, flexShrink: 1 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  youTag: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textMuted },
  meta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 4 },
  capturingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  capturingText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  locBox: {
    marginTop: 8,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 2,
  },
  locHeading: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary },
  locAddress: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 16 },
  mapLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  mapLinkText: { fontSize: 11, fontWeight: '600' },
  corrBox: {
    marginTop: 10,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    gap: 4,
  },
  corrTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.warningFg },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  optionRow: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  optionTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
});
