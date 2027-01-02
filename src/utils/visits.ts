import {
  FieldVisitRecord,
  FieldVisitStop,
  LocationVerificationStatus,
  RoleCategory,
  TravelSegmentRecord,
} from '@/types/erp';
import { ATTENDANCE_MAX_ACCURACY_METERS } from '@/services/gps';
import { isSalesManagerRole } from '@/services/permissions';
import { getTodayIsoDate } from '@/utils/date';
import { calculateDistanceKm, isValidCoordinate } from '@/utils/routeMap';
import { isValidDueTime } from '@/utils/tasks';

/** Configurable proximity threshold (meters) for customer-location verification. */
export const CUSTOMER_PROXIMITY_THRESHOLD_METERS = 200;

/** Reuses the existing attendance GPS accuracy threshold (meters). */
export const VISIT_MAX_GPS_ACCURACY_METERS = ATTENDANCE_MAX_ACCURACY_METERS;

export const VISIT_PURPOSE_OPTIONS = [
  'Product Demonstration',
  'New Business Discussion',
  'Order Follow-up',
  'Payment Collection',
  'Customer Relationship Visit',
  'Complaint Resolution',
  'Other',
] as const;

export const VISIT_OUTCOME_OPTIONS = [
  'Order Discussed',
  'Product Demo',
  'Payment Follow-up',
  'Issue Resolved',
  'Rescheduled',
] as const;

export type VisitOutcomeOption = (typeof VISIT_OUTCOME_OPTIONS)[number];

export const SALES_ELIGIBLE_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'field_sales_manager',
  'sales_manager',
  'store_sales_executive',
  'store_manager',
];

export const FIELD_STAFF_CHECKIN_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'sales_manager',
  'field_sales_manager',
];

export function isFieldStaffCheckInRole(roleCategory?: RoleCategory | null): boolean {
  return Boolean(
    roleCategory &&
      (FIELD_STAFF_CHECKIN_ROLES.includes(roleCategory) || isSalesManagerRole(roleCategory))
  );
}

export function isValidIsoDate(iso?: string): boolean {
  if (!iso) return false;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= maxDay;
}

export function isValidVisitTime(value: string): boolean {
  return isValidDueTime(value);
}

/**
 * Dynamically marks past-due Planned visits as Missed without mutating storage.
 */
export function getEffectiveVisitStatus(
  visit: Pick<FieldVisitRecord, 'status' | 'plannedDate'>,
  referenceDate = getTodayIsoDate()
): FieldVisitRecord['status'] {
  if (visit.status === 'Planned' && visit.plannedDate < referenceDate) {
    return 'Missed';
  }
  return visit.status;
}

export function formatVisitAuditTimestamp(dateIso: string, timeHHMM: string): string {
  return `${dateIso} ${timeHHMM}`;
}

export interface VisitKpiSummary {
  todayCount: number;
  totalCount: number;
  planned: number;
  inProgress: number;
  completed: number;
  missed: number;
  cancelled: number;
}

export function computeVisitKpis(
  visits: FieldVisitRecord[],
  referenceDate = getTodayIsoDate()
): VisitKpiSummary {
  let todayCount = 0;
  let planned = 0;
  let inProgress = 0;
  let completed = 0;
  let missed = 0;
  let cancelled = 0;

  for (const v of visits) {
    if (v.plannedDate === referenceDate) todayCount += 1;
    const eff = getEffectiveVisitStatus(v, referenceDate);
    if (eff === 'Planned') planned += 1;
    else if (eff === 'In Progress') inProgress += 1;
    else if (eff === 'Completed') completed += 1;
    else if (eff === 'Missed') missed += 1;
    else if (eff === 'Cancelled') cancelled += 1;
  }

  return {
    todayCount,
    totalCount: visits.length,
    planned,
    inProgress,
    completed,
    missed,
    cancelled,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Builds the exact 14-column CSV report matching Web VisitsPage.tsx.
 */
export function buildVisitCsvContent(
  visits: FieldVisitRecord[],
  referenceDate = getTodayIsoDate()
): string {
  const headers = [
    'Date',
    'Customer / Lead',
    'Type',
    'Address',
    'Rep',
    'Purpose',
    'Planned Time',
    'Started At',
    'Completed At',
    'Zone',
    'GPS Status',
    'Coordinates',
    'Status',
    'Outcome / Cancel Reason',
  ];

  const rows = visits.map((v) => {
    const coords = v.coordinates ?? v.startCoordinates;
    const effStatus = getEffectiveVisitStatus(v, referenceDate);
    const outcomeOrCancel =
      v.status === 'Cancelled'
        ? v.cancelReason ?? ''
        : v.outcome
          ? `${v.outcome}${v.remarks ? ` - ${v.remarks}` : ''}`
          : v.remarks;

    return [
      v.plannedDate,
      v.customerName,
      v.entityType === 'lead' ? 'Lead' : 'Customer',
      v.customerAddress ?? '',
      v.employeeName,
      v.purpose,
      v.plannedTime,
      v.startedAt ?? '',
      v.actualTime ?? '',
      v.mapZone.label,
      v.locationStatus ?? (coords ? 'Verified' : ''),
      coords ? `${coords.lat}, ${coords.lng}` : '',
      effStatus,
      outcomeOrCancel,
    ];
  });

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

/**
 * Strictly filters active employees belonging to `tenantId`.
 * Rejects cross-tenant records, inactive records, and missing/null tenantIds.
 */
export function filterActiveSameTenantEmployees<
  T extends { status: string; tenantId?: string | null }
>(employees: ReadonlyArray<T>, tenantId: string | undefined | null): T[] {
  if (!tenantId) return [];
  return employees.filter((e) => e.status === 'active' && e.tenantId === tenantId);
}

/**
 * Normalizes and validates a visit phone number for safe `tel:` dialling.
 * Rejects empty values, unsupported characters, and digit counts outside 7..15.
 */
export function formatDialableVisitPhone(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?[\d\s\-().]+$/.test(trimmed)) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

/**
 * Resolves authorized navigation flags for a visit's linked Customer or Lead
 * strictly via stable IDs and scoped allow-lists.
 */
export function getVisitEntityAccess(
  visit: Pick<FieldVisitRecord, 'customerId' | 'leadId'>,
  allowedCustomerIds: ReadonlySet<string>,
  allowedLeadIds: ReadonlySet<string>
): { canOpenCustomer: boolean; canOpenLead: boolean } {
  return {
    canOpenCustomer: Boolean(visit.customerId && allowedCustomerIds.has(visit.customerId)),
    canOpenLead: Boolean(visit.leadId && allowedLeadIds.has(visit.leadId)),
  };
}

export interface LocationVerificationResult {
  status: LocationVerificationStatus;
  distanceFromCustomerMeters?: number;
  accuracyAccepted: boolean;
}

/**
 * Evaluates captured employee GPS against optional registered customer coordinates.
 * Never invents customer coordinates and never marks VERIFIED when accuracy is insufficient.
 */
export function evaluateVisitLocationVerification(params: {
  capturedCoordinates?: { lat: number; lng: number };
  accuracyMeters?: number;
  customerCoordinates?: { lat: number; lng: number };
  proximityThresholdMeters?: number;
  maxAccuracyMeters?: number;
}): LocationVerificationResult {
  const threshold = params.proximityThresholdMeters ?? CUSTOMER_PROXIMITY_THRESHOLD_METERS;
  const maxAccuracy = params.maxAccuracyMeters ?? VISIT_MAX_GPS_ACCURACY_METERS;

  if (!isValidCoordinate(params.capturedCoordinates)) {
    return { status: 'GPS_UNAVAILABLE', accuracyAccepted: false };
  }

  const accuracyAccepted =
    typeof params.accuracyMeters === 'number' &&
    Number.isFinite(params.accuracyMeters) &&
    params.accuracyMeters >= 0
      ? params.accuracyMeters <= maxAccuracy
      : false;

  if (!isValidCoordinate(params.customerCoordinates)) {
    return {
      status: 'PENDING_VERIFICATION',
      accuracyAccepted,
    };
  }

  const distanceKm = calculateDistanceKm(params.capturedCoordinates, params.customerCoordinates);
  const distanceMeters =
    typeof distanceKm === 'number' && Number.isFinite(distanceKm)
      ? Math.round(distanceKm * 1000)
      : undefined;

  if (!accuracyAccepted) {
    return {
      status: 'LOW_ACCURACY',
      distanceFromCustomerMeters: distanceMeters,
      accuracyAccepted: false,
    };
  }

  if (typeof distanceMeters === 'number' && distanceMeters <= threshold) {
    return {
      status: 'VERIFIED',
      distanceFromCustomerMeters: distanceMeters,
      accuracyAccepted: true,
    };
  }

  return {
    status: 'LOCATION_MISMATCH',
    distanceFromCustomerMeters: distanceMeters,
    accuracyAccepted: true,
  };
}

/**
 * Computes elapsed duration in whole minutes between two valid ISO UTC timestamps.
 * Returns undefined if either timestamp is missing, invalid, or end < start.
 */
export function calculateElapsedMinutesFromTimestamps(
  startTimestamp?: string,
  endTimestamp?: string
): number | undefined {
  if (!startTimestamp || !endTimestamp) return undefined;
  const startMs = Date.parse(startTimestamp);
  const endMs = Date.parse(endTimestamp);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return undefined;
  }
  return Math.round((endMs - startMs) / 60000);
}

/**
 * Computes exact elapsed whole seconds between two valid ISO UTC timestamps.
 * Uses Math.floor so 30s stays 30s and 1m 30s stays 90s without rounding up.
 * Returns undefined for missing, invalid, or negative durations.
 */
export function calculateElapsedSecondsFromTimestamps(
  startTimestamp?: string,
  endTimestamp?: string
): number | undefined {
  if (!startTimestamp || !endTimestamp) return undefined;
  const startMs = Date.parse(startTimestamp);
  const endMs = Date.parse(endTimestamp);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return undefined;
  }
  return Math.floor((endMs - startMs) / 1000);
}

/**
 * Formats an exact second count cleanly without rounding 30s up to 1 minute:
 * - 10 → `10 seconds`, 30 → `30 seconds`, 59 → `59 seconds`
 * - 60 → `1 minute`, 90 → `1 min 30 sec`, 300 → `5 minutes`
 * - 3600 → `1 hour`, 4500 → `1 hr 15 min`, 7200 → `2 hours`
 */
export function formatDurationFromSeconds(seconds?: number): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.floor(seconds);
  if (total < 60) {
    return `${total} ${total === 1 ? 'second' : 'seconds'}`;
  }
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const remSec = total % 60;
    if (remSec === 0) {
      return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
    }
    return `${mins} min ${remSec} sec`;
  }
  const hrs = Math.floor(total / 3600);
  const remMins = Math.floor((total % 3600) / 60);
  if (remMins === 0) {
    return `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  }
  return `${hrs} hr ${remMins} min`;
}

/**
 * Formats the exact elapsed duration between two ISO UTC timestamps.
 */
export function formatDurationBetweenTimestamps(
  startTimestamp?: string,
  endTimestamp?: string
): string | null {
  const secs = calculateElapsedSecondsFromTimestamps(startTimestamp, endTimestamp);
  return formatDurationFromSeconds(secs);
}

/**
 * Formats a minute duration cleanly (e.g. `45m`, `1h 20m`, `2h`).
 * Returns `null` when duration is unavailable so UI never fabricates `0m`.
 */
export function formatDurationMinutes(minutes?: number): string | null {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) return null;
  const total = Math.round(minutes);
  if (total < 60) return `${total}m`;
  const hrs = Math.floor(total / 60);
  const rem = total % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

/**
 * Formats a minute duration with readable wording (`45 minutes`, `1h 20m`, `2h`).
 * Returns `null` when unavailable so UI never fabricates `0 minutes`.
 */
export function formatDurationLabel(minutes?: number): string | null {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) return null;
  const total = Math.round(minutes);
  if (total < 60) return `${total} ${total === 1 ? 'minute' : 'minutes'}`;
  const hrs = Math.floor(total / 60);
  const rem = total % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

/**
 * Formats an ISO UTC timestamp as 12-hour tenant-local clock time (e.g. `10:15 AM`).
 * Returns `null` if timestamp is missing or invalid.
 */
export function formatTimestampTime12Hour(iso?: string, timeZone?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(ms));
  } catch {
    return null;
  }
}

/**
 * Formats a straight-line distance estimate without ever turning missing values into 0 km.
 */
export function formatStraightLineDistanceKm(distanceKm?: number): string | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return null;
  }
  return `${distanceKm.toFixed(2)} km`;
}

/** Human-readable label for a visit location verification status. */
export function getLocationVerificationLabel(status?: LocationVerificationStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'Verified';
    case 'LOW_ACCURACY':
      return 'Low GPS Accuracy';
    case 'LOCATION_MISMATCH':
      return 'Location Mismatch';
    case 'PENDING_VERIFICATION':
      return 'Pending Verification';
    case 'GPS_UNAVAILABLE':
      return 'GPS Unavailable';
    default:
      return 'Unverified';
  }
}

export interface DailyJourneySummary {
  date: string;
  completedVisits: number;
  totalCustomerStayMinutes: number | undefined;
  totalCustomerStaySeconds: number | undefined;
  totalTravelElapsedMinutes: number | undefined;
  totalTravelElapsedSeconds: number | undefined;
  totalStraightLineDistanceKm: number | undefined;
  segmentsWithDistance: number;
  completedSegments: number;
  activeTravel: TravelSegmentRecord | undefined;
}

/**
 * Computes a daily journey summary for the given visits, travel segments, and tenant-local date.
 * - Sums only recorded customer stay durations (never fabricates legacy stays).
 * - Sums only COMPLETED travel segments (prevents double-counting).
 * - Returns `undefined` for distance when no completed segment has valid GPS coordinates.
 */
export function computeDailyJourneySummary(params: {
  visits: FieldVisitRecord[];
  travelSegments: TravelSegmentRecord[];
  date: string;
  employeeId?: string;
}): DailyJourneySummary {
  const { date, employeeId } = params;
  const dayVisits = params.visits.filter(
    (v) => v.plannedDate === date && (!employeeId || v.employeeId === employeeId)
  );
  const daySegments = params.travelSegments.filter(
    (s) => s.date === date && (!employeeId || s.employeeId === employeeId)
  );

  let completedVisits = 0;
  let staySum = 0;
  let hasAnyStay = false;
  let staySecSum = 0;
  let hasAnyStaySec = false;

  for (const v of dayVisits) {
    if (v.status === 'Completed') {
      completedVisits += 1;
      if (typeof v.customerStayMinutes === 'number' && Number.isFinite(v.customerStayMinutes)) {
        staySum += v.customerStayMinutes;
        hasAnyStay = true;
      }
      const exactSec = calculateElapsedSecondsFromTimestamps(v.startTimestamp, v.endTimestamp);
      if (typeof exactSec === 'number') {
        staySecSum += exactSec;
        hasAnyStaySec = true;
      } else if (
        typeof v.customerStayMinutes === 'number' &&
        Number.isFinite(v.customerStayMinutes)
      ) {
        staySecSum += Math.max(0, Math.round(v.customerStayMinutes * 60));
        hasAnyStaySec = true;
      }
    }
  }

  let completedSegments = 0;
  let travelSum = 0;
  let hasAnyTravel = false;
  let travelSecSum = 0;
  let hasAnyTravelSec = false;
  let distSum = 0;
  let segmentsWithDistance = 0;

  for (const s of daySegments) {
    if (s.status === 'COMPLETED') {
      completedSegments += 1;
      if (typeof s.elapsedDurationMinutes === 'number' && Number.isFinite(s.elapsedDurationMinutes)) {
        travelSum += s.elapsedDurationMinutes;
        hasAnyTravel = true;
      }
      const exactSegSec = calculateElapsedSecondsFromTimestamps(
        s.startedAtTimestamp,
        s.endedAtTimestamp
      );
      if (typeof exactSegSec === 'number') {
        travelSecSum += exactSegSec;
        hasAnyTravelSec = true;
      } else if (
        typeof s.elapsedDurationMinutes === 'number' &&
        Number.isFinite(s.elapsedDurationMinutes)
      ) {
        travelSecSum += Math.max(0, Math.round(s.elapsedDurationMinutes * 60));
        hasAnyTravelSec = true;
      }
      if (
        typeof s.straightLineDistanceKm === 'number' &&
        Number.isFinite(s.straightLineDistanceKm)
      ) {
        distSum += s.straightLineDistanceKm;
        segmentsWithDistance += 1;
      }
    }
  }

  const activeTravel = daySegments.find((s) => s.status === 'IN_PROGRESS');

  return {
    date,
    completedVisits,
    totalCustomerStayMinutes: hasAnyStay ? staySum : undefined,
    totalCustomerStaySeconds: hasAnyStaySec ? staySecSum : undefined,
    totalTravelElapsedMinutes: hasAnyTravel ? travelSum : undefined,
    totalTravelElapsedSeconds: hasAnyTravelSec ? travelSecSum : undefined,
    totalStraightLineDistanceKm: segmentsWithDistance > 0 ? Number(distSum.toFixed(2)) : undefined,
    segmentsWithDistance,
    completedSegments,
    activeTravel,
  };
}

/** Checks if an employee already has another active (In Progress) visit. */
export function findActiveVisitForEmployee(
  visits: FieldVisitRecord[],
  employeeId: string,
  excludeVisitId?: string
): FieldVisitRecord | undefined {
  return visits.find(
    (v) => v.employeeId === employeeId && v.status === 'In Progress' && v.id !== excludeVisitId
  );
}

/** Checks if an employee already has an IN_PROGRESS travel segment. */
export function findActiveTravelForEmployee(
  travelSegments: TravelSegmentRecord[],
  employeeId: string
): TravelSegmentRecord | undefined {
  return travelSegments.find((s) => s.employeeId === employeeId && s.status === 'IN_PROGRESS');
}

/**
 * Cleans optional Multi-Stop Route inputs into Web-compatible FieldVisitStop records.
 * Drops blank location rows and assigns sequential 1-based numbering.
 */
export function buildPlannedVisitStops(
  stopInputs: Array<{ locationName: string; taskTitle?: string }>
): FieldVisitStop[] {
  return stopInputs
    .map((s) => ({
      locationName: s.locationName.trim(),
      taskTitle: (s.taskTitle ?? '').trim(),
    }))
    .filter((s) => Boolean(s.locationName))
    .map((s, idx) => ({
      id: `stop-${Date.now().toString(36)}-${idx + 1}`,
      sequence: idx + 1,
      locationName: s.locationName,
      taskTitle: s.taskTitle || undefined,
      status: 'Pending',
    }));
}
