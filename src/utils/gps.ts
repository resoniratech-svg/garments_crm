import { RoleCategory } from '@/types/erp';

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface GpsCaptureResult {
  coordinates?: GeoCoordinates;
  permissionDenied: boolean;
  unavailable: boolean;
}

/**
 * Field staff roles subject to mandatory shift Check-In prompts and field-visit gating.
 * Expand this list later to include store/office roles if required.
 */
export const FIELD_STAFF_CHECKIN_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'sales_manager',
];

export function getTodayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function isFieldStaffCheckInRole(roleCategory?: RoleCategory | null): boolean {
  return Boolean(roleCategory && FIELD_STAFF_CHECKIN_ROLES.includes(roleCategory));
}

/**
 * Captures current browser GPS coordinates with a short timeout.
 * Distinguishes real GPS verification from permission denied or unavailable hardware/browser GPS.
 */
export function captureBrowserGps(timeoutMs = 3500): Promise<GpsCaptureResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      coordinates: undefined,
      permissionDenied: false,
      unavailable: true,
    });
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coordinates: {
            lat: Number(pos.coords.latitude.toFixed(5)),
            lng: Number(pos.coords.longitude.toFixed(5)),
          },
          permissionDenied: false,
          unavailable: false,
        });
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        resolve({
          coordinates: undefined,
          permissionDenied: denied,
          unavailable: !denied,
        });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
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
