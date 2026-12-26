import * as Location from 'expo-location';
import { Linking } from 'react-native';
import type { AttendanceAddressStatus, AttendanceLocationSnapshot } from '@/types/erp';

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface GpsCaptureResult {
  coordinates?: GeoCoordinates;
  accuracyMeters?: number;
  permissionDenied: boolean;
  unavailable: boolean;
}

export interface ReverseGeocodeResult {
  address?: string;
  status: AttendanceAddressStatus;
  error?: string;
}

export interface AttendanceGpsCaptureResult {
  coordinates?: GeoCoordinates;
  accuracyMeters?: number;
  address?: string;
  capturedAt: string;
  locationStatus: AttendanceLocationSnapshot['locationStatus'];
  addressStatus: AttendanceAddressStatus;
  permissionDenied: boolean;
  servicesDisabled: boolean;
  unavailable: boolean;
  isInaccurate: boolean;
  error?: string;
  snapshot: AttendanceLocationSnapshot;
}

export const ATTENDANCE_MAX_ACCURACY_METERS = 100;
const DEFAULT_GPS_TIMEOUT_MS = 12000;
const DEFAULT_GEOCODE_TIMEOUT_MS = 6000;

export function isValidGeoPoint(coords?: unknown): coords is GeoCoordinates {
  if (!coords || typeof coords !== 'object') return false;
  const { lat, lng } = coords as { lat?: unknown; lng?: unknown };
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  return true;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function cleanPart(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function pushUniquePart(parts: string[], candidate?: string) {
  if (!candidate) return;
  const lower = candidate.toLowerCase();
  const exists = parts.some(
    (p) => p.toLowerCase() === lower || p.toLowerCase().includes(lower)
  );
  if (!exists) parts.push(candidate);
}

/**
 * Formats an Expo reverse-geocode response into a readable physical address
 * using strictly the returned components. Never fabricates missing parts.
 */
export function formatGeocodedAddress(
  item?: Partial<Location.LocationGeocodedAddress> | null
): string | undefined {
  if (!item) return undefined;

  const streetNumber = cleanPart(item.streetNumber);
  const street = cleanPart(item.street);
  const name = cleanPart(item.name);
  const district = cleanPart(item.district);
  const city = cleanPart(item.city);
  const subregion = cleanPart(item.subregion);
  const region = cleanPart(item.region);
  const postalCode = cleanPart(item.postalCode);
  const country = cleanPart(item.country);

  const parts: string[] = [];

  if (streetNumber && street) {
    const combined = street.toLowerCase().startsWith(streetNumber.toLowerCase())
      ? street
      : `${streetNumber} ${street}`;
    if (name && !combined.toLowerCase().includes(name.toLowerCase())) {
      pushUniquePart(parts, name);
    }
    pushUniquePart(parts, combined);
  } else {
    pushUniquePart(parts, name);
    pushUniquePart(parts, street);
    pushUniquePart(parts, streetNumber);
  }

  pushUniquePart(parts, district);
  pushUniquePart(parts, city);
  if (subregion && subregion.toLowerCase() !== city?.toLowerCase()) {
    pushUniquePart(parts, subregion);
  }

  if (region && postalCode) {
    pushUniquePart(parts, `${region} ${postalCode}`);
  } else {
    pushUniquePart(parts, region);
    pushUniquePart(parts, postalCode);
  }

  pushUniquePart(parts, country);

  if (parts.length > 0) {
    return parts.join(', ');
  }

  return cleanPart(item.formattedAddress);
}

/**
 * Reverse-geocodes validated GPS coordinates to a readable physical address.
 * Never throws, never fabricates components, and never substitutes branch info.
 */
export async function reverseGeocodeCoordinates(
  coords: GeoCoordinates,
  timeoutMs = DEFAULT_GEOCODE_TIMEOUT_MS
): Promise<ReverseGeocodeResult> {
  if (!isValidGeoPoint(coords)) {
    return { status: 'failed', error: 'Invalid coordinates' };
  }
  try {
    if (typeof Location.reverseGeocodeAsync !== 'function') {
      return { status: 'unavailable', error: 'Reverse geocoding unavailable' };
    }
    const results = await withTimeout(
      Location.reverseGeocodeAsync({ latitude: coords.lat, longitude: coords.lng }),
      timeoutMs,
      'Reverse geocoding'
    );
    if (!Array.isArray(results) || results.length === 0) {
      return { status: 'unavailable' };
    }
    const address = formatGeocodedAddress(results[0]);
    if (!address) {
      return { status: 'unavailable' };
    }
    return { address, status: 'resolved' };
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'Reverse geocoding failed',
    };
  }
}

/**
 * Fresh attendance GPS capture with service check, accuracy evaluation,
 * capture timestamp, and reverse geocoding. Never uses stale last-known GPS.
 */
export async function captureAttendanceGps(options?: {
  timeoutMs?: number;
  geocodeTimeoutMs?: number;
}): Promise<AttendanceGpsCaptureResult> {
  const capturedAt = new Date().toISOString();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_GPS_TIMEOUT_MS;
  const geocodeTimeoutMs = options?.geocodeTimeoutMs ?? DEFAULT_GEOCODE_TIMEOUT_MS;

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== Location.PermissionStatus.GRANTED) {
      const snapshot: AttendanceLocationSnapshot = {
        capturedAt,
        locationStatus: 'Permission Denied',
        addressStatus: 'unavailable',
      };
      return {
        capturedAt,
        locationStatus: 'Permission Denied',
        addressStatus: 'unavailable',
        permissionDenied: true,
        servicesDisabled: false,
        unavailable: false,
        isInaccurate: false,
        error: 'Location permission denied.',
        snapshot,
      };
    }

    if (typeof Location.hasServicesEnabledAsync === 'function') {
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        const snapshot: AttendanceLocationSnapshot = {
          capturedAt,
          locationStatus: 'GPS Unavailable',
          addressStatus: 'unavailable',
        };
        return {
          capturedAt,
          locationStatus: 'GPS Unavailable',
          addressStatus: 'unavailable',
          permissionDenied: false,
          servicesDisabled: true,
          unavailable: true,
          isInaccurate: false,
          error: 'Device location services are turned off.',
          snapshot,
        };
      }
    }

    const accuracySetting =
      Location.Accuracy.High ?? Location.Accuracy.Balanced;
    const pos = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: accuracySetting }),
      timeoutMs,
      'GPS capture'
    );

    const coords: GeoCoordinates = {
      lat: Number(pos.coords.latitude.toFixed(6)),
      lng: Number(pos.coords.longitude.toFixed(6)),
    };

    if (!isValidGeoPoint(coords)) {
      const snapshot: AttendanceLocationSnapshot = {
        capturedAt,
        locationStatus: 'GPS Unavailable',
        addressStatus: 'failed',
      };
      return {
        capturedAt,
        locationStatus: 'GPS Unavailable',
        addressStatus: 'failed',
        permissionDenied: false,
        servicesDisabled: false,
        unavailable: true,
        isInaccurate: false,
        error: 'Received invalid GPS coordinates.',
        snapshot,
      };
    }

    const accuracyMeters =
      typeof pos.coords.accuracy === 'number' &&
      Number.isFinite(pos.coords.accuracy) &&
      pos.coords.accuracy >= 0
        ? Math.round(pos.coords.accuracy)
        : undefined;
    const isInaccurate =
      typeof accuracyMeters === 'number' &&
      accuracyMeters > ATTENDANCE_MAX_ACCURACY_METERS;

    const geo = await reverseGeocodeCoordinates(coords, geocodeTimeoutMs);

    const snapshot: AttendanceLocationSnapshot = {
      latitude: coords.lat,
      longitude: coords.lng,
      accuracyMeters,
      address: geo.address,
      capturedAt,
      locationStatus: 'Verified',
      addressStatus: geo.status,
    };

    return {
      coordinates: coords,
      accuracyMeters,
      address: geo.address,
      capturedAt,
      locationStatus: 'Verified',
      addressStatus: geo.status,
      permissionDenied: false,
      servicesDisabled: false,
      unavailable: false,
      isInaccurate,
      error: geo.error,
      snapshot,
    };
  } catch (err) {
    const snapshot: AttendanceLocationSnapshot = {
      capturedAt,
      locationStatus: 'GPS Unavailable',
      addressStatus: 'unavailable',
    };
    return {
      capturedAt,
      locationStatus: 'GPS Unavailable',
      addressStatus: 'unavailable',
      permissionDenied: false,
      servicesDisabled: false,
      unavailable: true,
      isInaccurate: false,
      error: err instanceof Error ? err.message : 'Unable to capture GPS location.',
      snapshot,
    };
  }
}

export async function captureDeviceGps(): Promise<GpsCaptureResult> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== Location.PermissionStatus.GRANTED) {
      return { permissionDenied: true, unavailable: false };
    }
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      coordinates: {
        lat: Number(pos.coords.latitude.toFixed(5)),
        lng: Number(pos.coords.longitude.toFixed(5)),
      },
      accuracyMeters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined,
      permissionDenied: false,
      unavailable: false,
    };
  } catch {
    return { permissionDenied: false, unavailable: true };
  }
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

export async function openExternalUrl(url: string): Promise<boolean> {
  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
