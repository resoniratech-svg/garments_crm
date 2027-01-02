import type { NextFunction, Request, RequestHandler, Response } from "express";
import {
  getRequiredTenantContext,
  runWithRequestContext,
  type RequestContext,
  type TenantRequestContext,
} from "../context/requestContext.js";
import { ForbiddenError, UnauthorizedError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { verifyPlatformAccessToken, verifyTenantAccessToken } from "../lib/security.js";
import { resolveUserAuthorization } from "../modules/rbac/rbac.service.js";
import { assertActiveShiftForRequest } from "../modules/attendance/shiftGate.js";

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing or malformed Authorization Bearer token");
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    throw new UnauthorizedError("Empty Authorization Bearer token");
  }
  return token;
}

export function extractClientMetadata(req: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const rawIp = req.ip || req.socket?.remoteAddress || null;
  const ipAddress = rawIp ? rawIp.slice(0, 45) : null;
  const rawUa = req.headers["user-agent"];
  const userAgent = typeof rawUa === "string" ? rawUa : null;
  return { ipAddress, userAgent };
}

/** Authenticates SaaS Platform Super Admins using the isolated Platform JWT secret and audience. */
export const authenticatePlatform: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = extractBearerToken(req);
    const claims = await verifyPlatformAccessToken(token).catch(() => {
      throw new UnauthorizedError("Invalid or expired platform access token");
    });

    const now = new Date();
    const session = await prisma.platformSession.findUnique({
      where: { id: claims.sessionId },
      include: {
        platformAdmin: {
          select: { id: true, status: true, role: true },
        },
      },
    });

    if (
      !session ||
      session.platformAdminId !== claims.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= now
    ) {
      throw new UnauthorizedError("Platform session has expired or been revoked");
    }

    if (session.platformAdmin.status !== "ACTIVE") {
      throw new ForbiddenError("Platform administrator account is not active");
    }

    const { ipAddress, userAgent } = extractClientMetadata(req);
    const ctx: RequestContext = {
      actorType: "PLATFORM_ADMIN",
      platformAdminId: session.platformAdminId,
      role: session.platformAdmin.role,
      sessionId: session.id,
      ipAddress,
      userAgent,
    };

    runWithRequestContext(ctx, () => next());
  } catch (err) {
    next(err);
  }
};

/**
 * Authenticates Tenant Users (logins #2–#8) using the isolated Tenant JWT secret and audience.
 * Derives tenantId strictly from the verified token—never from client headers, params, or body.
 */
export const authenticateTenant: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = extractBearerToken(req);
    const claims = await verifyTenantAccessToken(token).catch(() => {
      throw new UnauthorizedError("Invalid or expired tenant access token");
    });

    const now = new Date();
    const session = await prisma.userSession.findUnique({
      where: { id: claims.sessionId },
      include: {
        tenant: { select: { id: true, status: true } },
        user: { select: { id: true, tenantId: true, status: true } },
      },
    });

    if (
      !session ||
      session.userId !== claims.sub ||
      session.tenantId !== claims.tenantId ||
      session.revokedAt !== null ||
      session.expiresAt <= now
    ) {
      throw new UnauthorizedError("User session has expired or been revoked");
    }

    if (session.tenant.status !== "ACTIVE" && session.tenant.status !== "TRIAL") {
      throw new ForbiddenError("Tenant account is not active");
    }

    if (session.user.status !== "ACTIVE") {
      throw new ForbiddenError("User account is not active");
    }

    const authz = await resolveUserAuthorization(session.tenantId, session.userId);
    const { ipAddress, userAgent } = extractClientMetadata(req);

    const ctx: TenantRequestContext = {
      actorType: "TENANT_USER",
      tenantId: session.tenantId,
      userId: session.userId,
      sessionId: session.id,
      roleCodes: authz.roleCodes,
      permissions: authz.permissions,
      fieldPermissions: authz.fieldPermissions,
      dataScopes: authz.dataScopes,
      ipAddress,
      userAgent,
    };

    await assertActiveShiftForRequest(
      ctx,
      req.method,
      req.originalUrl,
      req.headers["x-client-date"]
    );

    runWithRequestContext(ctx, () => next());
  } catch (err) {
    next(err);
  }
};

/** Requires the authenticated tenant user to hold a specific permission code. */
export function requirePermission(permissionCode: string): RequestHandler {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    try {
      const ctx = getRequiredTenantContext();
      if (!ctx.permissions.has(permissionCode)) {
        throw new ForbiddenError(`Missing required permission: ${permissionCode}`);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Requires the authenticated tenant user to hold at least one of the listed permissions. */
export function requireAnyPermission(permissionCodes: readonly string[]): RequestHandler {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    try {
      const ctx = getRequiredTenantContext();
      const matched = permissionCodes.some((code) => ctx.permissions.has(code));
      if (!matched) {
        throw new ForbiddenError(
          `Missing one of required permissions: ${permissionCodes.join(", ")}`
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Requires the authenticated tenant user to hold at least one of the specified role codes. */
export function requireAnyRole(roleCodes: readonly string[]): RequestHandler {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    try {
      const ctx = getRequiredTenantContext();
      const matched = ctx.roleCodes.some((code) => roleCodes.includes(code));
      if (!matched) {
        throw new ForbiddenError("User role is not authorized for this action");
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
