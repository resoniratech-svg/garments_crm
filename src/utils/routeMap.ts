import { GeoCoordinates, getGoogleMapsRouteUrl } from '@/services/gps';
import {
  AttendanceRecord,
  DataScope,
  EmployeeRecord,
  FieldVisitRecord,
  UserAccount,
} from '@/types/erp';
import { getTodayIsoDate, timeToMinutes } from '@/utils/date';
import { getEffectiveVisitStatus } from '@/utils/visits';

export type RouteTimelineKind = 'checkin' | 'visit' | 'checkout';
export type RouteStatusTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral';

export interface RouteTimelineStop {
  id: string;
  kind: RouteTimelineKind;
  time: string;
  title: string;
  subtitle: string;
  employeeName: string;
  branchName?: string;
  purpose?: string;
  outcome?: string;
  locationStatus?: string;
  accuracyMeters?: number;
  statusLabel: string;
  statusTone: RouteStatusTone;
  coords?: GeoCoordinates;
  mapX: number; // Schematic 0..100 ONLY — never sent to Google Maps
  mapY: number; // Schematic 0..100 ONLY — never sent to Google Maps
  usedSchematicFallback: boolean;
  timestampMs?: number;
  distanceFromPreviousKm?: number;
  minutesFromPrevious?: number;
}

export interface RouteCounts {
  totalPoints: number;
  gpsPoints: number;
}

export interface RouteMetrics extends RouteCounts {
  totalDistanceKm: number | null;
  elapsedMinutes: number | null;
}

const EARTH_RADIUS_KM = 6371;
const ROUTE_TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_EXPLICIT_TZ_REGEX = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

export function isValidRouteTimeHHMM(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  return ROUTE_TIME_HHMM_REGEX.test(raw.trim());
}

/**
 * Formats a UTC instant into its wall-clock components in `timeZone`,
 * returning those components expressed as a naive UTC epoch for offset arithmetic.
 */
function getZonedWallClockAsNaiveUtcMs(utcMs: number, formatter: Intl.DateTimeFormat): number {
  const parts = formatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second || 0);
}

/**
 * Converts a tenant-local wall-clock `YYYY-MM-DD` + `HH:MM` into its true UTC epoch ms
 * using `Intl.DateTimeFormat` with zero external packages.
 *
 * Policies:
 * - Missing or invalid IANA `timeZone`: returns `undefined` (never silently assumes UTC).
 * - Non-whole-hour offsets (e.g. Asia/Kolkata +05:30, Asia/Kathmandu +05:45): exact.
 * - DST spring-forward nonexistent local times (gap): returns `undefined` (never invents times).
 * - DST fall-back ambiguous local times: deterministically picks the resolved instant matching wall-clock time.
 */
export function zonedWallTimeToUtcMs(
  dateIso?: string | null,
  timeHHMM?: string | null,
  timeZone?: string | null
): number | undefined {
  if (
    typeof dateIso !== 'string' ||
    !ISO_DATE_REGEX.test(dateIso.trim()) ||
    !isValidRouteTimeHHMM(timeHHMM) ||
    typeof timeZone !== 'string' ||
    !timeZone.trim()
  ) {
    return undefined;
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone.trim(),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return undefined;
  }

  const [y, m, d] = dateIso.trim().split('-').map(Number);
  const [hh, mm] = timeHHMM!.trim().split(':').map(Number);
  const naiveUtc = Date.UTC(y, m - 1, d, hh, mm, 0);

  // Two-pass fixed-point refinement handles DST transitions accurately.
  const offset1 = getZonedWallClockAsNaiveUtcMs(naiveUtc, formatter) - naiveUtc;
  const candidate1 = naiveUtc - offset1;
  const offset2 = getZonedWallClockAsNaiveUtcMs(candidate1, formatter) - candidate1;
  const candidate2 = naiveUtc - offset2;

  // Verify round-trip matches the requested local wall-clock time (rejects DST spring-forward gaps).
  if (getZonedWallClockAsNaiveUtcMs(candidate2, formatter) !== naiveUtc) {
    return undefined;
  }
  return candidate2;
}

/**
 * Parses a reliable epoch timestamp (ms) from:
 * 1) A complete ISO timestamp WITH explicit timezone (`Z` or `±HH:MM`) — preserved as a true instant.
 * 2) A valid `YYYY-MM-DD` date + strict `HH:MM` wall-clock time interpreted in `timeZone`.
 *
 * Never silently appends `Z` to tenant-local wall-clock values.
 */
export function parseRouteTimestampMs(
  fullIsoTimestamp?: string | null,
  timeHHMM?: string | null,
  dateIso?: string | null,
  timeZone?: string | null
): number | undefined {
  if (typeof fullIsoTimestamp === 'string' && fullIsoTimestamp.trim()) {
    const trimmed = fullIsoTimestamp.trim();
    if (trimmed.includes('T') && ISO_EXPLICIT_TZ_REGEX.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return zonedWallTimeToUtcMs(dateIso, timeHHMM, timeZone);
}

/**
 * Standard Haversine great-circle distance in kilometres between two valid GPS coordinates.
 * Returns null if either coordinate is invalid or missing.
 */
function calculateRawDistanceKm(a?: GeoCoordinates | null, b?: GeoCoordinates | null): number | null {
  if (!isValidCoordinate(a) || !isValidCoordinate(b)) return null;
  if (a.lat === b.lat && a.lng === b.lng) return 0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const clamped = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
}

export function calculateDistanceKm(
  a?: GeoCoordinates | null,
  b?: GeoCoordinates | null
): number | null {
  const km = calculateRawDistanceKm(a, b);
  return km === null ? null : Number(km.toFixed(2));
}

/**
 * Deduplicates ONLY consecutive identical valid GPS coordinates.
 * Preserves non-consecutive revisits and chronological order.
 */
export function dedupeConsecutiveCoordinates(
  points: ReadonlyArray<GeoCoordinates>
): GeoCoordinates[] {
  const result: GeoCoordinates[] = [];
  for (const pt of points) {
    if (!isValidCoordinate(pt)) continue;
    const prev = result[result.length - 1];
    if (prev && prev.lat === pt.lat && prev.lng === pt.lng) continue;
    result.push(pt);
  }
  return result;
}

/**
 * Formats elapsed minutes into concise human-readable duration (e.g. "45 min", "1 hr 20 min").
 */
export function formatElapsedDuration(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0) {
    return '—';
  }
  const rounded = Math.round(minutes);
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins} min`;
  return `${hrs} hr ${String(mins).padStart(2, '0')} min`;
}

/**
 * Validates real-world geographic coordinates strictly.
 * Rejects NaN, Infinity, non-numbers, missing values, and out-of-range lat/lng.
 */
export function isValidCoordinate(coords?: unknown): coords is GeoCoordinates {
  if (!coords || typeof coords !== 'object') return false;
  const { lat, lng } = coords as { lat?: unknown; lng?: unknown };
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  return true;
}

/**
 * Filters active employees permitted to appear in the Route Map selector
 * using the app's existing visit data scope, monitoring capabilities, and
 * explicit same-tenant restriction when `tenantId` is provided.
 */
export function getSelectableRouteEmployees(
  employees: EmployeeRecord[],
  user: UserAccount | null,
  visitScope: DataScope | null,
  directReportIds: string[],
  hasMonitoringCapability = false,
  tenantId?: string | null
): EmployeeRecord[] {
  if (!user) return [];
  const active = employees.filter((e) => {
    if (e.status !== 'active') return false;
    if (tenantId !== undefined) {
      if (!tenantId) return false;
      return e.tenantId === tenantId;
    }
    return true;
  });
  if (user.roleCategory === 'company_super_admin' || visitScope === 'company') {
    return active;
  }
  if (visitScope === 'branch' && user.branchId) {
    return active.filter((e) => e.id === user.id || e.branchId === user.branchId);
  }
  if (visitScope === 'direct_reports' || hasMonitoringCapability) {
    const drSet = new Set(directReportIds);
    return active.filter((e) => e.id === user.id || drSet.has(e.id));
  }
  return active.filter((e) => e.id === user.id);
}

/**
 * Smart default matching Web: pick the first active permitted employee who
 * has visits (or attendance) on selectedDate; otherwise fall back to [0].
 */
export function pickDefaultRouteEmployeeId(
  selectableEmployees: EmployeeRecord[],
  scopedVisits: FieldVisitRecord[],
  scopedAttendance: AttendanceRecord[],
  selectedDate: string
): string {
  if (selectableEmployees.length === 0) return '';
  const withVisits = selectableEmployees.find((e) =>
    scopedVisits.some(
      (v) => v.employeeId === e.id && v.plannedDate === selectedDate && v.status !== 'Cancelled'
    )
  );
  if (withVisits) return withVisits.id;
  const withAttendance = selectableEmployees.find((e) =>
    scopedAttendance.some((a) => a.employeeId === e.id && a.date === selectedDate)
  );
  return withAttendance?.id ?? selectableEmployees[0].id;
}

const KIND_ORDER: Record<RouteTimelineKind, number> = {
  checkin: 0,
  visit: 1,
  checkout: 2,
};

function clampSchematic(val: number): number {
  return Math.max(12, Math.min(88, val));
}

function hasValidZone(zone?: { x?: number; y?: number }): boolean {
  return Boolean(
    zone &&
      typeof zone.x === 'number' &&
      typeof zone.y === 'number' &&
      Number.isFinite(zone.x) &&
      Number.isFinite(zone.y)
  );
}

/**
 * Builds the deterministic chronological movement timeline from scoped
 * attendance and non-cancelled visit records for one employee & date.
 * NEVER fabricates real GPS coordinates.
 */
export function buildRouteTimeline(params: {
  attendance: AttendanceRecord[];
  visits: FieldVisitRecord[];
  employeeId: string;
  selectedDate: string;
  referenceDate?: string;
  timeZone?: string;
}): RouteTimelineStop[] {
  const { attendance, visits, employeeId, selectedDate, timeZone } = params;
  const referenceDate = params.referenceDate ?? getTodayIsoDate(timeZone);
  if (!employeeId || !selectedDate) return [];

  const stops: RouteTimelineStop[] = [];
  const seenIds = new Set<string>();

  const dayAttendance = attendance.find(
    (a) => a.employeeId === employeeId && a.date === selectedDate
  );

  if (dayAttendance) {
    const inId = `in-${dayAttendance.id}`;
    if (!seenIds.has(inId)) {
      seenIds.add(inId);
      const validInCoords = isValidCoordinate(dayAttendance.coordinates)
        ? dayAttendance.coordinates
        : undefined;
      stops.push({
        id: inId,
        kind: 'checkin',
        time: dayAttendance.checkInTime,
        title: 'Shift Check-In',
        subtitle: [dayAttendance.branchName, dayAttendance.locationStatus]
          .filter(Boolean)
          .join(' • '),
        employeeName: dayAttendance.employeeName,
        branchName: dayAttendance.branchName || undefined,
        locationStatus: dayAttendance.locationStatus,
        accuracyMeters:
          typeof dayAttendance.accuracyMeters === 'number' &&
          Number.isFinite(dayAttendance.accuracyMeters)
            ? dayAttendance.accuracyMeters
            : undefined,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Late Arrival' ? 'warning' : 'success',
        coords: validInCoords,
        mapX: 16,
        mapY: 24,
        usedSchematicFallback: true,
        timestampMs: parseRouteTimestampMs(
          dayAttendance.checkInLocation?.capturedAt,
          dayAttendance.checkInTime,
          dayAttendance.date,
          timeZone
        ),
      });
    }
  }

  visits
    .filter(
      (v) =>
        v.employeeId === employeeId &&
        v.plannedDate === selectedDate &&
        v.status !== 'Cancelled'
    )
    .forEach((v) => {
      if (seenIds.has(v.id)) return;
      seenIds.add(v.id);

      const effStatus = getEffectiveVisitStatus(v, referenceDate);
      const rawCoords = isValidCoordinate(v.coordinates)
        ? v.coordinates
        : isValidCoordinate(v.startCoordinates)
          ? v.startCoordinates
          : undefined;

      const statusTone: RouteStatusTone =
        effStatus === 'Completed'
          ? 'success'
          : effStatus === 'In Progress'
            ? 'warning'
            : effStatus === 'Missed'
              ? 'danger'
              : 'info';

      const zoneOk = hasValidZone(v.mapZone);
      const subtitleParts = [v.purpose];
      if (v.outcome) subtitleParts.push(v.outcome);
      else if (v.mapZone?.label) subtitleParts.push(v.mapZone.label);

      stops.push({
        id: v.id,
        kind: 'visit',
        time: v.actualTime ?? v.startedAt ?? v.plannedTime,
        title: v.customerName,
        subtitle: subtitleParts.filter(Boolean).join(' • '),
        employeeName: v.employeeName,
        purpose: v.purpose,
        outcome: v.outcome,
        locationStatus: v.locationStatus,
        statusLabel: effStatus,
        statusTone,
        coords: rawCoords,
        mapX: zoneOk ? clampSchematic(v.mapZone.x) : 50,
        mapY: zoneOk ? clampSchematic(v.mapZone.y) : 50,
        usedSchematicFallback: !zoneOk,
        timestampMs: parseRouteTimestampMs(
          undefined,
          v.actualTime ?? v.startedAt ?? v.plannedTime,
          v.plannedDate,
          timeZone
        ),
      });
    });

  if (dayAttendance?.checkOutTime) {
    const outId = `out-${dayAttendance.id}`;
    if (!seenIds.has(outId)) {
      seenIds.add(outId);
      const validOutCoords = isValidCoordinate(dayAttendance.checkOutCoordinates)
        ? dayAttendance.checkOutCoordinates
        : undefined;
      stops.push({
        id: outId,
        kind: 'checkout',
        time: dayAttendance.checkOutTime,
        title: 'Shift Check-Out',
        subtitle: [dayAttendance.branchName, 'End of Day'].filter(Boolean).join(' • '),
        employeeName: dayAttendance.employeeName,
        branchName: dayAttendance.branchName || undefined,
        locationStatus: dayAttendance.locationStatus,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Early Check-Out' ? 'warning' : 'success',
        coords: validOutCoords,
        mapX: 84,
        mapY: 76,
        usedSchematicFallback: true,
        timestampMs: parseRouteTimestampMs(
          dayAttendance.checkOutLocation?.capturedAt,
          dayAttendance.checkOutTime,
          dayAttendance.date,
          timeZone
        ),
      });
    }
  }

  // Deterministic chronological sort: complete timestampMs → time asc → checkin < visit < checkout → id asc
  stops.sort((a, b) => {
    if (
      typeof a.timestampMs === 'number' &&
      Number.isFinite(a.timestampMs) &&
      typeof b.timestampMs === 'number' &&
      Number.isFinite(b.timestampMs) &&
      a.timestampMs !== b.timestampMs
    ) {
      return a.timestampMs - b.timestampMs;
    }
    const diff = timeToMinutes(a.time) - timeToMinutes(b.time);
    if (diff !== 0) return diff;
    const kindDiff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (kindDiff !== 0) return kindDiff;
    return a.id.localeCompare(b.id);
  });

  // If any visit lacks schematic mapZone coordinates, spread fallback stops evenly
  const visitFallbackStops = stops.filter((s) => s.kind === 'visit' && s.usedSchematicFallback);
  if (visitFallbackStops.length > 0) {
    const count = visitFallbackStops.length;
    visitFallbackStops.forEach((s, idx) => {
      const t = (idx + 1) / (count + 1);
      s.mapX = clampSchematic(18 + t * 64);
      s.mapY = clampSchematic(32 + (idx % 2 === 0 ? 12 : 34));
    });
  }

  // Annotate per-point distance from previous valid GPS coordinate & elapsed minutes (supports cross-midnight)
  let prevGps: GeoCoordinates | null = null;
  let prevTimestampMs: number | null = null;
  for (const stop of stops) {
    if (isValidCoordinate(stop.coords)) {
      if (prevGps) {
        const km = calculateDistanceKm(prevGps, stop.coords);
        if (km !== null) stop.distanceFromPreviousKm = km;
      }
      prevGps = stop.coords;
    }
    if (typeof stop.timestampMs === 'number' && Number.isFinite(stop.timestampMs)) {
      if (prevTimestampMs !== null && stop.timestampMs >= prevTimestampMs) {
        stop.minutesFromPrevious = Math.round((stop.timestampMs - prevTimestampMs) / 60000);
      }
      prevTimestampMs = stop.timestampMs;
    }
  }

  return stops;
}

/**
 * Generates Google Maps URL from ONLY valid real GPS coordinates in timeline order,
 * deduplicating consecutive identical points while preserving non-consecutive revisits.
 * Never sends schematic mapZone x/y or fabricated fallback coordinates.
 */
export function getRouteGoogleMapsUrl(timeline: RouteTimelineStop[]): string | null {
  const validPoints: GeoCoordinates[] = [];
  for (const stop of timeline) {
    if (isValidCoordinate(stop.coords)) {
      validPoints.push(stop.coords);
    }
  }
  return getGoogleMapsRouteUrl(dedupeConsecutiveCoordinates(validPoints));
}

/**
 * Computes total movement points and count of events with valid real GPS coordinates.
 */
export function computeRouteCounts(timeline: RouteTimelineStop[]): RouteCounts {
  let gpsPoints = 0;
  for (const stop of timeline) {
    if (isValidCoordinate(stop.coords)) {
      gpsPoints += 1;
    }
  }
  return {
    totalPoints: timeline.length,
    gpsPoints,
  };
}

/**
 * Computes honest point-to-point route metrics across a chronologically ordered timeline:
 * - totalDistanceKm: sum of consecutive valid non-identical GPS distances (null if < 2 GPS pts)
 * - elapsedMinutes: span between first and last valid HH:MM timestamps (null if < 2 timestamps)
 */
export function computeRouteMetrics(timeline: ReadonlyArray<RouteTimelineStop>): RouteMetrics {
  const validCoords = dedupeConsecutiveCoordinates(
    timeline
      .map((s) => s.coords)
      .filter((c): c is GeoCoordinates => isValidCoordinate(c))
  );
  const rawGpsCount = timeline.filter((s) => isValidCoordinate(s.coords)).length;

  let totalDistanceKm: number | null = null;
  if (rawGpsCount >= 2) {
    let sum = 0;
    for (let i = 1; i < validCoords.length; i += 1) {
      const seg = calculateRawDistanceKm(validCoords[i - 1], validCoords[i]);
      if (seg !== null) sum += seg;
    }
    totalDistanceKm = Number(sum.toFixed(2));
  }

  const validTimestampMs = timeline
    .map((s) => s.timestampMs)
    .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms))
    .sort((a, b) => a - b);

  const elapsedMinutes =
    validTimestampMs.length >= 2
      ? Math.max(
          0,
          Math.round((validTimestampMs[validTimestampMs.length - 1] - validTimestampMs[0]) / 60000)
        )
      : null;

  return {
    totalPoints: timeline.length,
    gpsPoints: rawGpsCount,
    totalDistanceKm,
    elapsedMinutes,
  };
}
