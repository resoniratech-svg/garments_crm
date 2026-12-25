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

/**
 * Captures current browser GPS coordinates with a short timeout.
 * Distinguishes real GPS verification from permission denied or unavailable hardware/browser GPS.
 */
export function captureBrowserGps(timeoutMs = 4000): Promise<GpsCaptureResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      coordinates: undefined,
      permissionDenied: false,
      unavailable: true,
    });
  }
  const toResult = (pos: GeolocationPosition): GpsCaptureResult => ({
    coordinates: {
      lat: Number(pos.coords.latitude.toFixed(5)),
      lng: Number(pos.coords.longitude.toFixed(5)),
    },
    permissionDenied: false,
    unavailable: false,
  });

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toResult(pos)),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          resolve({
            coordinates: undefined,
            permissionDenied: true,
            unavailable: false,
          });
          return;
        }
        // Fallback to network/Wi-Fi location when high-accuracy GPS times out on desktop/indoor
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(toResult(pos)),
          (fallbackErr) => {
            const denied = fallbackErr.code === fallbackErr.PERMISSION_DENIED;
            resolve({
              coordinates: undefined,
              permissionDenied: denied,
              unavailable: !denied,
            });
          },
          { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 }
        );
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 120000 }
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
