/// <reference types="vite/client" />

import { getTodayIsoDate } from '@/utils/gps';

export type AuthEnvironment = 'platform' | 'tenant';

export interface StoredAuthTokens {
  accessToken: string;
  refreshToken: string;
  environment: AuthEnvironment;
}

const TOKEN_STORAGE_KEY = 'resonira_auth_tokens_v1';
const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredTokens(): StoredAuthTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuthTokens>;
    if (!parsed.accessToken || !parsed.refreshToken || !parsed.environment) return null;
    return parsed as StoredAuthTokens;
  } catch {
    return null;
  }
}

export function saveStoredTokens(tokens: StoredAuthTokens): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export function clearStoredTokens(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

let onSessionExpiredCallback: (() => void) | null = null;
export function setOnSessionExpired(cb: () => void): void {
  onSessionExpiredCallback = cb;
}

let onShiftGateErrorCallback:
  | ((code: 'CHECK_IN_REQUIRED' | 'SHIFT_CHECKED_OUT', message: string) => void)
  | null = null;
export function setOnShiftGateError(
  cb: (code: 'CHECK_IN_REQUIRED' | 'SHIFT_CHECKED_OUT', message: string) => void
): void {
  onShiftGateErrorCallback = cb;
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const stored = getStoredTokens();
    if (!stored) return null;

    const endpoint =
      stored.environment === 'platform' ? '/platform/auth/refresh' : '/auth/refresh';

    try {
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: stored.refreshToken }),
      });
      if (!res.ok) {
        clearStoredTokens();
        onSessionExpiredCallback?.();
        return null;
      }
      const json = (await res.json()) as {
        success: boolean;
        data?: { tokens?: { accessToken: string; refreshToken: string } };
      };
      const nextTokens = json.data?.tokens;
      if (!nextTokens?.accessToken || !nextTokens?.refreshToken) {
        clearStoredTokens();
        onSessionExpiredCallback?.();
        return null;
      }
      saveStoredTokens({
        accessToken: nextTokens.accessToken,
        refreshToken: nextTokens.refreshToken,
        environment: stored.environment,
      });
      return nextTokens.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
  retryOnAuthError?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { body, skipAuth = false, retryOnAuthError = true, headers, ...rest } = options;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${API_BASE}${normalizedPath}`;

  const reqHeaders = new Headers(headers);
  if (body !== undefined && !(body instanceof FormData) && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const stored = getStoredTokens();
    if (stored?.accessToken) {
      reqHeaders.set('Authorization', `Bearer ${stored.accessToken}`);
    }
    if (!reqHeaders.has('X-Client-Date')) {
      reqHeaders.set('X-Client-Date', getTodayIsoDate());
    }
  }

  const res = await fetch(url, {
    ...rest,
    headers: reqHeaders,
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
        ? body
        : JSON.stringify(body),
  });

  if (res.status === 401 && !skipAuth && retryOnAuthError) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      return apiRequest<T>(path, { ...options, retryOnAuthError: false });
    }
  }

  const contentType = res.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    const errObj = payload?.error ?? {};
    const errCode = typeof errObj.code === 'string' ? errObj.code : 'REQUEST_FAILED';
    const errMsg =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Request failed with status ${res.status}`;
    if (
      res.status === 403 &&
      (errCode === 'CHECK_IN_REQUIRED' || errCode === 'SHIFT_CHECKED_OUT')
    ) {
      onShiftGateErrorCallback?.(errCode, errMsg);
    }
    throw new ApiError(res.status, errCode, errMsg, errObj.details);
  }

  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

/**
 * Fetches an authenticated binary/image asset (such as a private company logo
 * or product image) and returns an object URL usable by <img> tags.
 */
export async function fetchAuthorizedAssetBlobUrl(
  path: string,
  retryOnAuthError = true
): Promise<string | null> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${API_BASE}${normalizedPath}`;
  const stored = getStoredTokens();
  const headers = new Headers();
  if (stored?.accessToken) {
    headers.set('Authorization', `Bearer ${stored.accessToken}`);
  }

  const res = await fetch(url, { method: 'GET', headers });
  if (res.status === 401 && retryOnAuthError) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      return fetchAuthorizedAssetBlobUrl(path, false);
    }
  }
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
