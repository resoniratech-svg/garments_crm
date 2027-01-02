import { GpsCaptureStatus, RoleCategory } from '@/types/erp';

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface GpsCaptureResult {
  coordinates?: GeoCoordinates;
  accuracyMeters?: number;
  capturedAtIso: string;
  captureStatus: GpsCaptureStatus;
  capturedAddress?: string;
  permissionDenied: boolean;
  unavailable: boolean;
}

/**
 * Field staff roles subject to mandatory shift Check-In prompts and field-visit gating.
 * Expand this list later to include store/office roles if required.
 */
export const FIELD_STAFF_CHECKIN_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'store_sales_executive',
  'sales_manager',
];

export function getTodayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function isShiftRestrictedExecutiveRole(roleCategory?: RoleCategory | null): boolean {
  return (
    roleCategory === 'field_sales_executive' || roleCategory === 'store_sales_executive'
  );
}

export function isFieldStaffCheckInRole(roleCategory?: RoleCategory | null): boolean {
  return Boolean(roleCategory && FIELD_STAFF_CHECKIN_ROLES.includes(roleCategory));
}

export function hasSalesExecutiveCheckedInToday(
  roleCategory?: RoleCategory | null,
  employeeId?: string | null,
  attendanceRecords: Array<{ employeeId: string; date: string; checkOutTime?: string }> = [],
  todayDate: string = getTodayIsoDate()
): boolean {
  if (!isShiftRestrictedExecutiveRole(roleCategory)) {
    return true;
  }
  if (!employeeId) return false;
  return attendanceRecords.some(
    (a) => a.employeeId === employeeId && a.date === todayDate && !a.checkOutTime
  );
}

export function calculateDistanceKm(
  a?: GeoCoordinates | null,
  b?: GeoCoordinates | null
): number {
  if (!a || !b) return 0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Number((2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))).toFixed(2));
}

export function diffMinutesHHMM(start?: string, end?: string): number {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  timeoutMs = 3000
): Promise<string | undefined> {
  if (typeof fetch === 'undefined') return undefined;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=17&addressdetails=1`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        suburb?: string;
        neighbourhood?: string;
        city?: string;
        town?: string;
        village?: string;
        state?: string;
      };
    };
    const a = data.address;
    if (a) {
      const shortParts = [
        a.road || a.neighbourhood || a.suburb,
        a.city || a.town || a.village,
        a.state,
      ].filter(Boolean);
      if (shortParts.length > 0) return shortParts.join(', ');
    }
    return data.display_name ? data.display_name.split(',').slice(0, 3).join(',').trim() : undefined;
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Captures fresh browser GPS coordinates (maximumAge: 0) using watchPosition to wait
 * for a tight GPS lock, then optionally resolves a short reverse-geocoded place name.
 */
export function captureBrowserGps(
  timeoutMs = 7000,
  resolveAddress = true
): Promise<GpsCaptureResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      coordinates: undefined,
      accuracyMeters: undefined,
      capturedAtIso: new Date().toISOString(),
      captureStatus: 'GPS Unavailable',
      capturedAddress: undefined,
      permissionDenied: false,
      unavailable: true,
    });
  }

  const toResult = async (pos: GeolocationPosition): Promise<GpsCaptureResult> => {
    const accuracyMeters = Number.isFinite(pos.coords.accuracy)
      ? Math.round(pos.coords.accuracy)
      : undefined;
    const captureStatus: GpsCaptureStatus =
      accuracyMeters !== undefined && accuracyMeters > 50 ? 'Low Accuracy' : 'Verified';
    const coordinates: GeoCoordinates = {
      lat: Number(pos.coords.latitude.toFixed(6)),
      lng: Number(pos.coords.longitude.toFixed(6)),
    };
    const capturedAddress = resolveAddress
      ? await reverseGeocodeCoords(coordinates.lat, coordinates.lng)
      : undefined;
    return {
      coordinates,
      accuracyMeters,
      capturedAtIso: new Date(pos.timestamp || Date.now()).toISOString(),
      captureStatus,
      capturedAddress,
      permissionDenied: false,
      unavailable: false,
    };
  };

  return new Promise((resolve) => {
    let settled = false;
    let bestPos: GeolocationPosition | null = null;
    let watchId: number | null = null;
    let timerId: number | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const finishWithPosition = (pos: GeolocationPosition) => {
      if (settled) return;
      settled = true;
      cleanup();
      void toResult(pos).then(resolve);
    };

    const finishUnavailable = (denied: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        coordinates: undefined,
        accuracyMeters: undefined,
        capturedAtIso: new Date().toISOString(),
        captureStatus: denied ? 'Permission Denied' : 'GPS Unavailable',
        capturedAddress: undefined,
        permissionDenied: denied,
        unavailable: !denied,
      });
    };

    timerId = window.setTimeout(() => {
      if (settled) return;
      if (bestPos) {
        finishWithPosition(bestPos);
        return;
      }
      cleanup();
      navigator.geolocation.getCurrentPosition(
        (pos) => finishWithPosition(pos),
        (fallbackErr) => finishUnavailable(fallbackErr.code === fallbackErr.PERMISSION_DENIED),
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 0 }
      );
    }, timeoutMs);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (
          !bestPos ||
          (Number.isFinite(pos.coords.accuracy) &&
            pos.coords.accuracy < (bestPos.coords.accuracy || Infinity))
        ) {
          bestPos = pos;
        }
        if (Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy <= 30) {
          finishWithPosition(pos);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          finishUnavailable(true);
        }
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}

export function getGoogleMapsPointUrl(coords: GeoCoordinates): string {
  return `https://maps.google.com/?q=${coords.lat},${coords.lng}`;
}

export function getGoogleMapsRouteUrl(points: GeoCoordinates[]): string | null {
  if (points.length === 0) return null;
  if (points.length === 1) return getGoogleMapsPointUrl(points[0]);
  const origin = `${points[0].lat},${points[0].lng}`;
  const destination = `${points[points.length - 1].lat},${points[points.length - 1].lng}`;
  const waypoints = points
    .slice(1, -1)
    .map((p) => `${p.lat},${p.lng}`)
    .join('|');
  const base = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`;
  return waypoints ? `${base}&waypoints=${encodeURIComponent(waypoints)}` : base;
}

/** Deterministic branch/territory fallback coordinates from mapZone percentages (for route plotting when raw GPS is absent). */
export function fallbackCoordsFromZone(x = 50, y = 50): GeoCoordinates {
  return {
    lat: Number((12.92 + (y / 100) * 0.1).toFixed(5)),
    lng: Number((77.54 + (x / 100) * 0.12).toFixed(5)),
  };
}
