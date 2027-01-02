import {
  AttendanceAddressStatus,
  AttendanceLocationSnapshot,
  AttendanceRecord,
  AttendanceStatus,
  DataScope,
  ModuleKey,
  NotificationItem,
  PermissionAction,
  SpecialCapability,
  TenantConfig,
  UserAccount,
} from '@/types/erp';
import {
  canAccessModule,
  getModuleScope,
  isSalesManagerRole,
} from '@/services/permissions';
import { getGoogleMapsPointUrl, isValidGeoPoint } from '@/services/gps';
import { shiftIsoDate } from '@/utils/date';
import { zonedWallTimeToUtcMs } from '@/utils/routeMap';
import { isValidDueTime } from '@/utils/tasks';

/**
 * Shared guard for personal shift check-in / check-out / correction requests.
 * Allows:
 * - Active roles explicitly granted `attendance:create` (e.g. Sales Executive), OR
 * - Active Sales Managers with `attendance:approve` and non-company scope (matching Web).
 * Explicitly rejects view-only users, company-wide/super-admin roles, and inactive employees.
 */
export function canPerformPersonalAttendanceShift(
  user: UserAccount | null,
  tenant?: TenantConfig | null
): boolean {
  if (!user || user.status !== 'active') return false;
  if (
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'platform_super_admin'
  ) {
    return false;
  }
  // Mandatory field-sales roles (SE, SM, FSM) must always be able to perform
  // their own personal check-in / check-out without requiring attendance:approve
  // or non-company manager approval scope.
  if (isMandatoryAttendanceRole(user)) return true;
  const attScope = getModuleScope(user, 'attendance');
  if (attScope === 'company') return false;
  if (canAccessModule(user, 'attendance', 'create', tenant)) return true;
  if (
    isSalesManagerRole(user.roleCategory) &&
    canAccessModule(user, 'attendance', 'approve', tenant)
  ) {
    return true;
  }
  return false;
}

/**
 * Filters notifications by module permission, optional requiredAction (e.g. 'approve'),
 * and optional recipientId so approval alerts reach only permitted managers and review
 * outcome alerts reach only the targeted employee.
 */
export function isNotificationVisibleToUser(
  notification: NotificationItem,
  user: UserAccount | null,
  can: (module: ModuleKey, action?: PermissionAction) => boolean
): boolean {
  if (notification.requiredModule) {
    if (!can(notification.requiredModule, notification.requiredAction ?? 'view')) {
      return false;
    }
  }
  if (notification.recipientId && user?.id !== notification.recipientId) {
    return false;
  }
  return true;
}

/**
 * Validates strict 24-hour HH:MM time (00:00..23:59).
 */
export function isValidAttendanceTime(value: string): boolean {
  return isValidDueTime(value);
}

/**
 * Web threshold: strictly after 09:30 is Late Arrival; 09:30 is on-time.
 */
export function isLateCheckIn(timeHHMM: string): boolean {
  if (!isValidAttendanceTime(timeHHMM)) return false;
  const [hh, mm] = timeHHMM.trim().split(':').map(Number);
  return hh > 9 || (hh === 9 && mm > 30);
}

/**
 * Web threshold: strictly before 17:00 is Early Check-Out; 17:00 is normal.
 */
export function isEarlyCheckOut(timeHHMM: string): boolean {
  if (!isValidAttendanceTime(timeHHMM)) return false;
  const [hh] = timeHHMM.trim().split(':').map(Number);
  return hh < 17;
}

export const DEFAULT_ATTENDANCE_TIMEZONE = 'Asia/Kolkata';

export const ATTENDANCE_REQUIRED_MESSAGE =
  'Attendance check-in is required. Please check in before performing business activities.';

export const ATTENDANCE_CHECKED_OUT_MESSAGE =
  'You have already checked out for today. Business activities are locked for the remainder of the day.';

export const ATTENDANCE_AUTO_CLOSED_MESSAGE =
  'Attendance automatically closed at midnight.';

export type MandatoryAttendanceStatus =
  | 'exempt'
  | 'not_checked_in'
  | 'checked_in'
  | 'checked_out';

/**
 * Mandatory daily attendance applies strictly to Sales Executive and Sales Manager roles.
 */
export function isMandatoryAttendanceRole(
  user: UserAccount | null | undefined
): boolean {
  if (!user || user.status !== 'active') return false;
  return (
    user.roleCategory === 'field_sales_executive' ||
    isSalesManagerRole(user.roleCategory)
  );
}

/**
 * Routes that remain accessible even before check-in or after check-out.
 */
export function isAttendanceExemptRoute(pathname?: string | null): boolean {
  if (!pathname) return true;
  const clean = pathname.trim().toLowerCase();
  if (!clean || clean === '/' || clean.startsWith('/(auth)') || clean.startsWith('/login') || clean.startsWith('/forgot-password')) {
    return true;
  }
  const normalized = clean.replace(/^\/\(app\)/, '').replace(/^\/\(tabs\)/, '');
  return (
    normalized === '/attendance' ||
    normalized.startsWith('/attendance/') ||
    normalized === '/profile' ||
    normalized.startsWith('/profile/') ||
    normalized === '/more' ||
    normalized.startsWith('/more/') ||
    normalized === '/access-denied'
  );
}

/**
 * Computes the employee's attendance status for a specific tenant business date (YYYY-MM-DD).
 */
export function getEmployeeAttendanceStatusForDate(params: {
  attendance: AttendanceRecord[];
  employeeId: string;
  businessDate: string;
}): {
  status: Exclude<MandatoryAttendanceStatus, 'exempt'>;
  record?: AttendanceRecord;
} {
  const record = params.attendance.find(
    (a) => a.employeeId === params.employeeId && a.date === params.businessDate
  );
  if (!record) return { status: 'not_checked_in' };
  if (record.checkOutTime) return { status: 'checked_out', record };
  return { status: 'checked_in', record };
}

/**
 * Centralized guard for mandatory attendance enforcement across routes and business actions.
 */
export function evaluateMandatoryAttendanceAccess(params: {
  user: UserAccount | null | undefined;
  tenant: TenantConfig | null | undefined;
  crmTenantId: string | null | undefined;
  attendance: AttendanceRecord[];
  nowIso?: string;
}): {
  allowed: boolean;
  status: MandatoryAttendanceStatus;
  businessDate: string;
  record?: AttendanceRecord;
  reason?: string;
} {
  const tz = resolveSafeTimeZone(params.tenant?.timezone);
  const nowDate = params.nowIso ? new Date(params.nowIso) : new Date();
  const businessDate = Number.isNaN(nowDate.getTime())
    ? getTodayIsoDateInTimeZone(new Date(), tz)
    : getTodayIsoDateInTimeZone(nowDate, tz);

  if (!isMandatoryAttendanceRole(params.user)) {
    return { allowed: true, status: 'exempt', businessDate };
  }
  if (!params.tenant?.id || params.crmTenantId !== params.tenant.id) {
    return {
      allowed: false,
      status: 'not_checked_in',
      businessDate,
      reason: ATTENDANCE_REQUIRED_MESSAGE,
    };
  }
  const res = getEmployeeAttendanceStatusForDate({
    attendance: params.attendance,
    employeeId: params.user!.id,
    businessDate,
  });
  if (res.status === 'checked_in') {
    return { allowed: true, status: 'checked_in', businessDate, record: res.record };
  }
  if (res.status === 'checked_out') {
    return {
      allowed: false,
      status: 'checked_out',
      businessDate,
      record: res.record,
      reason: ATTENDANCE_CHECKED_OUT_MESSAGE,
    };
  }
  return {
    allowed: false,
    status: 'not_checked_in',
    businessDate,
    reason: ATTENDANCE_REQUIRED_MESSAGE,
  };
}

/**
 * Returns YYYY-MM-DD for a specific instant inside the given IANA timezone.
 */
export function getTodayIsoDateInTimeZone(date: Date, timeZone?: string): string {
  const tz = resolveSafeTimeZone(timeZone);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Resolves the exact tenant-local midnight boundary (`attendanceDate + 1 day 00:00:00`)
 * converted accurately to a UTC ISO-8601 timestamp using `zonedWallTimeToUtcMs`.
 */
export function resolveTenantMidnightCheckoutUtcIso(
  attendanceDate: string,
  timeZone?: string
): { checkOutDate: string; checkOutTimestamp: string } {
  const tz = resolveSafeTimeZone(timeZone);
  const checkOutDate = shiftIsoDate(attendanceDate, 1);
  const exactMs = zonedWallTimeToUtcMs(checkOutDate, '00:00', tz);
  if (typeof exactMs === 'number' && Number.isFinite(exactMs)) {
    return {
      checkOutDate,
      checkOutTimestamp: new Date(exactMs).toISOString(),
    };
  }
  // Rare DST spring-forward where 00:00 does not exist locally (fall back to 01:00 or UTC midnight).
  const dstFallbackMs = zonedWallTimeToUtcMs(checkOutDate, '01:00', tz);
  return {
    checkOutDate,
    checkOutTimestamp:
      typeof dstFallbackMs === 'number' && Number.isFinite(dstFallbackMs)
        ? new Date(dstFallbackMs).toISOString()
        : `${checkOutDate}T00:00:00.000Z`,
  };
}

/**
 * Store-level guard helper returning an ActionResult-compatible error when a mandatory
 * attendance role attempts a protected business write without an active check-in.
 */
export function assertMandatoryAttendanceForActor(params: {
  user: UserAccount | null | undefined;
  tenant: TenantConfig | null | undefined;
  crmTenantId: string | null | undefined;
  attendance: AttendanceRecord[];
  nowIso?: string;
}): { ok: true } | { ok: false; error: string } {
  const res = evaluateMandatoryAttendanceAccess(params);
  if (res.allowed) return { ok: true };
  return {
    ok: false,
    error: res.reason ?? ATTENDANCE_REQUIRED_MESSAGE,
  };
}

/**
 * Reconciles open attendance records from previous tenant-local business days
 * by closing them at the exact 12:00 AM midnight boundary (`00:00`) with:
 * - `checkOutTime`: `'00:00'`
 * - `checkOutDate`: next calendar day (`attendanceDate + 1`)
 * - `checkOutTimestamp`: exact UTC ISO instant of tenant-local midnight
 * - `checkOutSource`: `'AUTO_MIDNIGHT'`
 * - `autoClosedAt`: reconciliation execution timestamp (distinct from checkout instant)
 * Never overwrites manual check-outs and is completely idempotent.
 */
export function reconcileMidnightAutoCheckOutRecords(params: {
  attendance: AttendanceRecord[];
  timeZone?: string;
  nowIso?: string;
}): {
  updated: AttendanceRecord[];
  closedCount: number;
} {
  const nowDate = params.nowIso ? new Date(params.nowIso) : new Date();
  const effectiveNow = Number.isNaN(nowDate.getTime()) ? new Date() : nowDate;
  const effectiveIso = effectiveNow.toISOString();
  const todayInTenantTz = getTodayIsoDateInTimeZone(effectiveNow, params.timeZone);

  let closedCount = 0;
  const updated = params.attendance.map((rec) => {
    if (rec.checkOutTime || rec.checkOutSource === 'AUTO_MIDNIGHT') {
      return rec;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date) || rec.date >= todayInTenantTz) {
      return rec;
    }
    closedCount += 1;
    const { checkOutDate, checkOutTimestamp } = resolveTenantMidnightCheckoutUtcIso(
      rec.date,
      params.timeZone
    );
    return {
      ...rec,
      checkOutTime: '00:00',
      checkOutDate,
      checkOutTimestamp,
      checkOutSource: 'AUTO_MIDNIGHT' as const,
      autoClosedAt: effectiveIso,
      status: 'Missed Check-Out' as const,
    };
  });

  return { updated, closedCount };
}

export type AttendanceOwnershipFilter = 'all' | 'mine' | 'team';

export interface AttendanceOwnershipOption {
  key: AttendanceOwnershipFilter;
  label: string;
  count: number;
}

export type AttendanceStatusCounts = Record<'All' | AttendanceStatus, number>;

/**
 * Matches Web AttendancePage.tsx:57-60 — blocks company_admin lacking both
 * monitorActivity and viewAttendanceVisits.
 */
export function isUnpermittedCompanyAdminForAttendance(
  user: UserAccount | null,
  hasCapability: (cap: SpecialCapability) => boolean
): boolean {
  return (
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits')
  );
}

/**
 * Validates an IANA timezone string using Intl.DateTimeFormat.
 * Falls back to DEFAULT_ATTENDANCE_TIMEZONE ('Asia/Kolkata') when missing or invalid.
 */
export function resolveSafeTimeZone(timeZone?: string | null): string {
  const candidate = timeZone?.trim();
  if (!candidate) return DEFAULT_ATTENDANCE_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_ATTENDANCE_TIMEZONE;
  }
}

/**
 * Formats an ISO timestamp into 24-hour HH:MM in the specified tenant timezone.
 * Returns null for missing or invalid timestamps without fabricating a time.
 */
export function formatCapturedTimeInTimeZone(
  iso?: string,
  timeZone?: string | null
): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const tz = resolveSafeTimeZone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '';
    const rawMin = parts.find((p) => p.type === 'minute')?.value ?? '';
    if (!/^\d{2}$/.test(rawHour) || !/^\d{2}$/.test(rawMin)) return null;
    const hour = rawHour === '24' ? '00' : rawHour;
    return `${hour}:${rawMin}`;
  } catch {
    return null;
  }
}

/**
 * Mirrors Web AttendancePage.tsx:342-364 ownership options for non-own scopes.
 * Returns an empty list for own-only roles (e.g. Sales Executive).
 */
export function getAttendanceOwnershipOptions(
  scopedRecords: AttendanceRecord[],
  user: UserAccount | null,
  attScope: DataScope | null,
  showPersonalShiftControls: boolean
): AttendanceOwnershipOption[] {
  if (!user || !attScope || attScope === 'own') return [];
  const mineCount = scopedRecords.filter((r) => r.employeeId === user.id).length;
  const teamCount = scopedRecords.length - mineCount;
  const teamLabel =
    user.roleCategory === 'company_super_admin' || attScope === 'company'
      ? 'Company Attendance'
      : attScope === 'branch'
        ? 'Branch Attendance'
        : 'Team Attendance';

  const options: AttendanceOwnershipOption[] = [
    { key: 'all', label: 'All Attendance', count: scopedRecords.length },
  ];
  if (showPersonalShiftControls) {
    options.push({ key: 'mine', label: 'My Attendance', count: mineCount });
  }
  options.push({ key: 'team', label: teamLabel, count: teamCount });
  return options;
}

/**
 * Applies the selected ownership filter strictly within already data-scoped records.
 */
export function filterAttendanceByOwnership(
  scopedRecords: AttendanceRecord[],
  user: UserAccount | null,
  attScope: DataScope | null,
  ownershipFilter: AttendanceOwnershipFilter
): AttendanceRecord[] {
  if (!attScope || attScope === 'own' || ownershipFilter === 'all') return scopedRecords;
  if (ownershipFilter === 'mine') {
    return user ? scopedRecords.filter((r) => r.employeeId === user.id) : [];
  }
  return user ? scopedRecords.filter((r) => r.employeeId !== user.id) : scopedRecords;
}

/**
 * Computes live status counts across the given filtered attendance records without double-counting.
 */
export function computeAttendanceStatusCounts(
  records: AttendanceRecord[]
): AttendanceStatusCounts {
  const counts: AttendanceStatusCounts = {
    All: records.length,
    Present: 0,
    'Late Arrival': 0,
    'Early Check-Out': 0,
    'Missed Check-Out': 0,
    'Checked Out': 0,
  };
  for (const r of records) {
    if (r.status in counts) {
      counts[r.status] += 1;
    }
  }
  return counts;
}

export function getCheckInStatus(timeHHMM: string): AttendanceStatus {
  return isLateCheckIn(timeHHMM) ? 'Late Arrival' : 'Present';
}

export function getCheckOutStatus(timeHHMM: string): AttendanceStatus {
  return isEarlyCheckOut(timeHHMM) ? 'Early Check-Out' : 'Checked Out';
}

export interface AttendanceKpiSummary {
  recordsInScope: number;
  onTimeCheckIns: number;
  exceptions: number; // Late Arrival | Early Check-Out | Missed Check-Out
  pendingCorrections: number;
}

/**
 * Mirrors Web AttendancePage.tsx KPI calculations without double-counting.
 */
export function computeAttendanceKpis(records: AttendanceRecord[]): AttendanceKpiSummary {
  let onTimeCheckIns = 0;
  let exceptions = 0;
  let pendingCorrections = 0;

  for (const r of records) {
    if (r.status === 'Present' || r.status === 'Checked Out') {
      onTimeCheckIns += 1;
    } else if (
      r.status === 'Late Arrival' ||
      r.status === 'Early Check-Out' ||
      r.status === 'Missed Check-Out'
    ) {
      exceptions += 1;
    }
    if (r.correctionRequested?.approvalStatus === 'Pending') {
      pendingCorrections += 1;
    }
  }

  return {
    recordsInScope: records.length,
    onTimeCheckIns,
    exceptions,
    pendingCorrections,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Exact 9-column RFC-4180 CSV matching Web AttendancePage.tsx.
 */
export function buildAttendanceCsvContent(records: AttendanceRecord[]): string {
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

  const rows = records.map((r) => [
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

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

export function getDisplayAddress(
  location?: Pick<AttendanceLocationSnapshot, 'address'> | null
): string {
  const addr = location?.address?.trim();
  return addr ? addr : 'Address unavailable';
}

export function getSafeLocationMapsUrl(
  location?: Pick<AttendanceLocationSnapshot, 'latitude' | 'longitude'> | null
): string | null {
  if (
    !location ||
    typeof location.latitude !== 'number' ||
    typeof location.longitude !== 'number'
  ) {
    return null;
  }
  const coords = { lat: location.latitude, lng: location.longitude };
  if (!isValidGeoPoint(coords)) return null;
  return getGoogleMapsPointUrl(coords);
}

/**
 * Normalizes and validates an incoming attendance location snapshot before storing.
 * Never fabricates coordinates or addresses; never substitutes branch info.
 */
export function sanitizeAttendanceLocationSnapshot(
  input: AttendanceLocationSnapshot | undefined,
  fallbackLocationStatus: AttendanceRecord['locationStatus'],
  fallbackCoords?: { lat: number; lng: number },
  fallbackAccuracyMeters?: number
): AttendanceLocationSnapshot {
  const locationStatus = input?.locationStatus ?? fallbackLocationStatus;
  if (locationStatus === 'Permission Denied') {
    return {
      capturedAt: input?.capturedAt ?? new Date().toISOString(),
      locationStatus: 'Permission Denied',
      addressStatus: 'unavailable',
    };
  }

  const candidateCoords =
    typeof input?.latitude === 'number' && typeof input?.longitude === 'number'
      ? { lat: input.latitude, lng: input.longitude }
      : fallbackCoords;
  const validCoords = isValidGeoPoint(candidateCoords) ? candidateCoords : undefined;

  const rawAccuracy =
    typeof input?.accuracyMeters === 'number'
      ? input.accuracyMeters
      : fallbackAccuracyMeters;
  const accuracyMeters =
    typeof rawAccuracy === 'number' && Number.isFinite(rawAccuracy) && rawAccuracy >= 0
      ? Math.round(rawAccuracy)
      : undefined;

  const cleanAddress = validCoords ? input?.address?.trim() || undefined : undefined;
  const addressStatus: AttendanceAddressStatus = cleanAddress
    ? 'resolved'
    : input?.addressStatus === 'failed'
      ? 'failed'
      : 'unavailable';

  return {
    latitude: validCoords?.lat,
    longitude: validCoords?.lng,
    accuracyMeters: validCoords ? accuracyMeters : undefined,
    address: cleanAddress,
    capturedAt: input?.capturedAt ?? new Date().toISOString(),
    locationStatus: validCoords ? locationStatus : 'GPS Unavailable',
    addressStatus,
  };
}

/**
 * Read-only view helper for Check-In location.
 * Backward compatible with older AsyncStorage records that only have legacy fields.
 */
export function getResolvedCheckInLocation(
  record: AttendanceRecord
): AttendanceLocationSnapshot {
  if (record.checkInLocation) {
    return record.checkInLocation;
  }
  const validCoords = isValidGeoPoint(record.coordinates) ? record.coordinates : undefined;
  return {
    latitude: validCoords?.lat,
    longitude: validCoords?.lng,
    accuracyMeters: validCoords ? record.accuracyMeters : undefined,
    address: undefined,
    capturedAt: undefined,
    locationStatus: record.locationStatus,
    addressStatus: 'unavailable',
  };
}

/**
 * Read-only view helper for Check-Out location.
 * Never reuses Check-In coordinates or address for Check-Out.
 */
export function getResolvedCheckOutLocation(
  record: AttendanceRecord
): AttendanceLocationSnapshot | null {
  if (record.checkOutLocation) {
    return record.checkOutLocation;
  }
  if (!record.checkOutTime && !isValidGeoPoint(record.checkOutCoordinates)) {
    return null;
  }
  const validCoords = isValidGeoPoint(record.checkOutCoordinates)
    ? record.checkOutCoordinates
    : undefined;
  return {
    latitude: validCoords?.lat,
    longitude: validCoords?.lng,
    accuracyMeters: undefined,
    address: undefined,
    capturedAt: undefined,
    locationStatus: validCoords ? 'Verified' : 'GPS Unavailable',
    addressStatus: 'unavailable',
  };
}
