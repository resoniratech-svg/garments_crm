import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { env } from "../config/env.js";

const BCRYPT_ROUNDS = 12;
const JWT_ISSUER = "garments-crm-api";

export const PLATFORM_AUDIENCE = "garments-crm:platform";
export const TENANT_AUDIENCE = "garments-crm:tenant";

const encoder = new TextEncoder();

export interface PlatformAccessClaims extends JWTPayload {
  sub: string;
  actorType: "PLATFORM_ADMIN";
  sessionId: string;
}

export interface TenantAccessClaims extends JWTPayload {
  sub: string;
  actorType: "TENANT_USER";
  tenantId: string;
  sessionId: string;
}

export interface RefreshClaims extends JWTPayload {
  sub: string;
  actorType: "PLATFORM_ADMIN" | "TENANT_USER";
  tenantId?: string;
  sessionId: string;
  tokenType: "refresh";
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, BCRYPT_ROUNDS);
}

export async function verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

/** Computes a deterministic SHA-256 hex digest for storing refresh/invitation tokens safely. */
export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function getRefreshExpiryDate(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export async function signPlatformTokenPair(platformAdminId: string, sessionId: string) {
  const accessKey = encoder.encode(env.PLATFORM_JWT_ACCESS_SECRET);
  const refreshKey = encoder.encode(env.PLATFORM_JWT_REFRESH_SECRET);
  const jti = crypto.randomUUID();

  const [accessToken, refreshToken] = await Promise.all([
    new SignJWT({ actorType: "PLATFORM_ADMIN", sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(JWT_ISSUER)
      .setAudience(PLATFORM_AUDIENCE)
      .setSubject(platformAdminId)
      .setIssuedAt()
      .setExpirationTime(env.ACCESS_TOKEN_TTL)
      .sign(accessKey),
    new SignJWT({ actorType: "PLATFORM_ADMIN", sessionId, tokenType: "refresh" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(JWT_ISSUER)
      .setAudience(PLATFORM_AUDIENCE)
      .setSubject(platformAdminId)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(`${env.REFRESH_TOKEN_TTL_DAYS}d`)
      .sign(refreshKey),
  ]);

  return { accessToken, refreshToken };
}

export async function verifyPlatformAccessToken(token: string): Promise<PlatformAccessClaims> {
  const key = encoder.encode(env.PLATFORM_JWT_ACCESS_SECRET);
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
    audience: PLATFORM_AUDIENCE,
  });
  if (payload.actorType !== "PLATFORM_ADMIN" || !payload.sub || typeof payload.sessionId !== "string") {
    throw new Error("Invalid platform access token claims");
  }
  return payload as PlatformAccessClaims;
}

export async function verifyPlatformRefreshToken(token: string): Promise<RefreshClaims> {
  const key = encoder.encode(env.PLATFORM_JWT_REFRESH_SECRET);
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
    audience: PLATFORM_AUDIENCE,
  });
  if (
    payload.actorType !== "PLATFORM_ADMIN" ||
    payload.tokenType !== "refresh" ||
    !payload.sub ||
    typeof payload.sessionId !== "string"
  ) {
    throw new Error("Invalid platform refresh token claims");
  }
  return payload as RefreshClaims;
}

export async function signTenantTokenPair(userId: string, tenantId: string, sessionId: string) {
  const accessKey = encoder.encode(env.TENANT_JWT_ACCESS_SECRET);
  const refreshKey = encoder.encode(env.TENANT_JWT_REFRESH_SECRET);
  const jti = crypto.randomUUID();

  const [accessToken, refreshToken] = await Promise.all([
    new SignJWT({ actorType: "TENANT_USER", tenantId, sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(JWT_ISSUER)
      .setAudience(TENANT_AUDIENCE)
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(env.ACCESS_TOKEN_TTL)
      .sign(accessKey),
    new SignJWT({ actorType: "TENANT_USER", tenantId, sessionId, tokenType: "refresh" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(JWT_ISSUER)
      .setAudience(TENANT_AUDIENCE)
      .setSubject(userId)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(`${env.REFRESH_TOKEN_TTL_DAYS}d`)
      .sign(refreshKey),
  ]);

  return { accessToken, refreshToken };
}

export async function verifyTenantAccessToken(token: string): Promise<TenantAccessClaims> {
  const key = encoder.encode(env.TENANT_JWT_ACCESS_SECRET);
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
    audience: TENANT_AUDIENCE,
  });
  if (
    payload.actorType !== "TENANT_USER" ||
    !payload.sub ||
    typeof payload.tenantId !== "string" ||
    typeof payload.sessionId !== "string"
  ) {
    throw new Error("Invalid tenant access token claims");
  }
  return payload as TenantAccessClaims;
}

export async function verifyTenantRefreshToken(token: string): Promise<RefreshClaims> {
  const key = encoder.encode(env.TENANT_JWT_REFRESH_SECRET);
  const { payload } = await jwtVerify(token, key, {
    issuer: JWT_ISSUER,
    audience: TENANT_AUDIENCE,
  });
  if (
    payload.actorType !== "TENANT_USER" ||
    payload.tokenType !== "refresh" ||
    !payload.sub ||
    typeof payload.tenantId !== "string" ||
    typeof payload.sessionId !== "string"
  ) {
    throw new Error("Invalid tenant refresh token claims");
  }
  return payload as RefreshClaims;
}
