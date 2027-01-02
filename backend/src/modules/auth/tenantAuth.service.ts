import crypto from "node:crypto";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  getRefreshExpiryDate,
  hashPassword,
  hashToken,
  signTenantTokenPair,
  verifyPassword,
  verifyTenantRefreshToken,
} from "../../lib/security.js";
import { issuePlatformSession, type ClientMeta } from "../platform/platformAuth.service.js";
import { resolveUserAuthorization } from "../rbac/rbac.service.js";

const tenantSummaryInclude = {
  profile: {
    select: {
      displayName: true,
      legalName: true,
      sectorDescriptor: true,
      currency: true,
      currencySymbol: true,
      timezone: true,
      dateFormat: true,
      locale: true,
    },
  },
  branding: {
    select: {
      logoVariant: true,
      primaryColor: true,
      secondaryColor: true,
      accentColor: true,
      themeConfig: true,
      logoFileId: true,
      faviconFileId: true,
    },
  },
  subscription: {
    select: {
      planName: true,
      billingCycle: true,
      seatsLimit: true,
      storageLimitGb: true,
      enabledModules: true,
      renewalDate: true,
      status: true,
    },
  },
} as const;

async function issueTenantSession(
  user: {
    id: string;
    tenantId: string;
    employeeCode: string | null;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    designation: string | null;
    branchId: string | null;
    storeId: string | null;
    status: string;
  },
  tenant: {
    id: string;
    slug: string;
    workspaceCode: string;
    region: string | null;
    status: string;
    profile: {
      displayName: string;
      legalName: string | null;
      sectorDescriptor: string | null;
      currency: string;
      currencySymbol: string;
      timezone: string;
      dateFormat: string;
      locale: string;
    } | null;
    branding: {
      logoVariant: string | null;
      primaryColor: string | null;
      secondaryColor: string | null;
      accentColor: string | null;
      themeConfig: unknown;
      logoFileId: string | null;
      faviconFileId: string | null;
    } | null;
    subscription: {
      planName: string;
      billingCycle: string;
      seatsLimit: number;
      storageLimitGb: number;
      enabledModules: unknown;
      renewalDate: Date | null;
      status: string;
    } | null;
  },
  meta: ClientMeta
) {
  const sessionId = crypto.randomUUID();
  const tokens = await signTenantTokenPair(user.id, tenant.id, sessionId);
  const refreshTokenHash = hashToken(tokens.refreshToken);

  await prisma.$transaction(async (tx) => {
    await tx.userSession.create({
      data: {
        id: sessionId,
        tenantId: tenant.id,
        userId: user.id,
        refreshTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: getRefreshExpiryDate(),
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        action: "USER_LOGIN",
        module: "auth",
        entityType: "User",
        entityId: user.id,
        ipAddress: meta.ipAddress,
      },
    });
  });

  const [authz, userSalesConfig] = await Promise.all([
    resolveUserAuthorization(tenant.id, user.id),
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        authorizedWorkingModes: true,
        defaultWorkingMode: true,
        storeAssignments: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          select: { storeId: true, isDefault: true },
        },
      },
    }),
  ]);
  const fullName = `${user.firstName} ${user.lastName}`.trim();

  const authorizedStoreIds = userSalesConfig?.storeAssignments.map((a) => a.storeId) ?? [];
  if (user.storeId && !authorizedStoreIds.includes(user.storeId)) {
    authorizedStoreIds.unshift(user.storeId);
  }
  const authorizedWorkingModes =
    userSalesConfig && userSalesConfig.authorizedWorkingModes.length > 0
      ? userSalesConfig.authorizedWorkingModes
      : authz.roleCodes.includes("STORE_EXECUTIVE")
        ? ["IN_HOUSE"]
        : authz.roleCodes.includes("SALES_EXECUTIVE")
          ? ["FIELD"]
          : [];

  const enabledModules = Array.isArray(tenant.subscription?.enabledModules)
    ? (tenant.subscription.enabledModules as string[])
    : [];

  return {
    environment: "tenant" as const,
    redirectTo: "/dashboard" as const,
    dashboardView: authz.roleCodes[0] ?? "EMPLOYEE",
    tokens,
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      workspaceCode: tenant.workspaceCode,
      region: tenant.region,
      status: tenant.status,
      profile: tenant.profile,
      branding: tenant.branding,
      subscription: tenant.subscription
        ? {
            planName: tenant.subscription.planName,
            billingCycle: tenant.subscription.billingCycle,
            seatsLimit: tenant.subscription.seatsLimit,
            storageLimitGb: tenant.subscription.storageLimitGb,
            enabledModules,
            renewalDate: tenant.subscription.renewalDate,
            status: tenant.subscription.status,
          }
        : null,
    },
    user: {
      id: user.id,
      tenantId: user.tenantId,
      employeeCode: user.employeeCode,
      firstName: user.firstName,
      lastName: user.lastName,
      fullName,
      email: user.email,
      phone: user.phone,
      designation: user.designation,
      branchId: user.branchId,
      storeId: user.storeId ?? authorizedStoreIds[0] ?? null,
      authorizedStoreIds,
      authorizedWorkingModes,
      defaultWorkingMode: userSalesConfig?.defaultWorkingMode ?? null,
      status: user.status,
    },
    roles: authz.roleCodes,
    permissions: Array.from(authz.permissions),
    fieldPermissions: authz.fieldPermissions,
    dataScopes: authz.dataScopes,
  };
}

/** Authenticates a tenant user (logins #2–#8) within an explicit tenantSlug (email or employeeCode). */
export async function loginTenantUser(
  input: { tenantSlug: string; identifier: string; password: string },
  meta: ClientMeta
) {
  const rawTenantKey = input.tenantSlug.trim();
  const tenant = await prisma.tenant.findFirst({
    where: {
      OR: [
        { slug: rawTenantKey.toLowerCase() },
        { workspaceCode: rawTenantKey.toUpperCase() },
      ],
    },
    include: tenantSummaryInclude,
  });

  if (!tenant) {
    throw new UnauthorizedError("Invalid credentials");
  }

  if (tenant.status !== "ACTIVE" && tenant.status !== "TRIAL") {
    throw new ForbiddenError("Tenant account is suspended or inactive");
  }

  const rawId = input.identifier.trim();
  const lowerId = rawId.toLowerCase();

  const user = await prisma.user.findFirst({
    where: {
      tenantId: tenant.id,
      OR: [
        { email: { equals: lowerId, mode: "insensitive" } },
        { employeeCode: { equals: rawId, mode: "insensitive" } },
      ],
    },
  });

  if (!user) {
    throw new UnauthorizedError("Invalid credentials");
  }

  if (user.status === "INVITED") {
    throw new ForbiddenError("Account invitation has not been accepted yet");
  }

  if (user.status !== "ACTIVE") {
    throw new ForbiddenError("User account is not active");
  }

  if (!user.passwordHash) {
    throw new UnauthorizedError("Password login is not configured for this account");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError("Invalid credentials");
  }

  return issueTenantSession(user, tenant, meta);
}

/**
 * Unified credential sign-in for the Web UI (Email/Employee Code + Password, optional tenantSlug).
 * Automatically routes Platform Super Admin (#1) to /platform/dashboard and Tenant Users (#2–#8) to /dashboard.
 */
export async function signInWithCredentials(
  input: { identifier: string; password: string; tenantSlug?: string },
  meta: ClientMeta
) {
  if (input.tenantSlug) {
    return loginTenantUser(
      {
        tenantSlug: input.tenantSlug,
        identifier: input.identifier,
        password: input.password,
      },
      meta
    );
  }

  const rawId = input.identifier.trim();
  const lowerId = rawId.toLowerCase();

  // 1. Check Platform Super Admin (#1) first
  const platformAdmin = await prisma.platformAdmin.findFirst({
    where: { email: { equals: lowerId, mode: "insensitive" } },
  });

  if (platformAdmin) {
    if (platformAdmin.status !== "ACTIVE") {
      throw new ForbiddenError("Platform administrator account is not active");
    }
    const valid = await verifyPassword(input.password, platformAdmin.passwordHash);
    if (!valid) {
      throw new UnauthorizedError("Invalid credentials");
    }
    return issuePlatformSession(platformAdmin, meta);
  }

  // 2. Otherwise search matching tenant user accounts by email or employeeCode
  const candidates = await prisma.user.findMany({
    where: {
      OR: [
        { email: { equals: lowerId, mode: "insensitive" } },
        { employeeCode: { equals: rawId, mode: "insensitive" } },
      ],
    },
    include: {
      tenant: {
        include: tenantSummaryInclude,
      },
    },
  });

  if (candidates.length === 0) {
    throw new UnauthorizedError("Invalid credentials");
  }

  // Verify password against candidates first so invalid passwords never disclose tenant names
  const passwordMatched: typeof candidates = [];
  for (const candidate of candidates) {
    if (!candidate.passwordHash) continue;
    const ok = await verifyPassword(input.password, candidate.passwordHash);
    if (ok) {
      passwordMatched.push(candidate);
    }
  }

  if (passwordMatched.length === 0) {
    throw new UnauthorizedError("Invalid credentials");
  }

  const activeMatches = passwordMatched.filter(
    (c) =>
      c.status === "ACTIVE" &&
      (c.tenant.status === "ACTIVE" || c.tenant.status === "TRIAL")
  );

  if (activeMatches.length === 0) {
    const first = passwordMatched[0];
    if (first.tenant.status !== "ACTIVE" && first.tenant.status !== "TRIAL") {
      throw new ForbiddenError("Tenant account is suspended or inactive");
    }
    throw new ForbiddenError("User account is not active");
  }

  if (activeMatches.length > 1) {
    throw new ConflictError(
      "Multiple companies match these credentials; select a company to continue",
      {
        requiresTenantSelection: true,
        tenants: activeMatches.map((m) => ({
          id: m.tenant.id,
          slug: m.tenant.slug,
          displayName: m.tenant.profile?.displayName ?? m.tenant.slug,
        })),
      }
    );
  }

  const matched = activeMatches[0];
  return issueTenantSession(matched, matched.tenant, meta);
}

export async function refreshTenantSession(refreshToken: string) {
  const claims = await verifyTenantRefreshToken(refreshToken).catch(() => {
    throw new UnauthorizedError("Invalid or expired refresh token");
  });

  const incomingHash = hashToken(refreshToken);
  const session = await prisma.userSession.findUnique({
    where: { id: claims.sessionId },
    include: {
      tenant: { select: { id: true, status: true } },
      user: { select: { id: true, status: true } },
    },
  });

  if (
    !session ||
    session.userId !== claims.sub ||
    session.tenantId !== claims.tenantId ||
    session.refreshTokenHash !== incomingHash ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  ) {
    throw new UnauthorizedError("Refresh session is invalid or revoked");
  }

  if (session.tenant.status !== "ACTIVE" && session.tenant.status !== "TRIAL") {
    throw new ForbiddenError("Tenant account is not active");
  }

  if (session.user.status !== "ACTIVE") {
    throw new ForbiddenError("User account is not active");
  }

  const tokens = await signTenantTokenPair(session.userId, session.tenantId, session.id);

  await prisma.userSession.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getRefreshExpiryDate(),
    },
  });

  return { tokens };
}

export async function logoutTenantSession(
  tenantId: string,
  userId: string,
  sessionId: string,
  ipAddress: string | null
) {
  await prisma.$transaction(async (tx) => {
    await tx.userSession.updateMany({
      where: { id: sessionId, tenantId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "USER_LOGOUT",
        module: "auth",
        entityType: "UserSession",
        entityId: sessionId,
        ipAddress,
      },
    });
  });
}

export async function getTenantUserMe(tenantId: string, userId: string) {
  const [user, tenant, authz] = await Promise.all([
    prisma.user.findUnique({
      where: { tenantId_id: { tenantId, id: userId } },
      select: {
        id: true,
        tenantId: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        designation: true,
        branchId: true,
        branch: {
          select: { id: true, branchCode: true, branchName: true, city: true },
        },
        storeId: true,
        store: {
          select: { id: true, storeCode: true, storeName: true },
        },
        authorizedWorkingModes: true,
        defaultWorkingMode: true,
        storeAssignments: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          select: {
            storeId: true,
            isDefault: true,
            store: { select: { id: true, storeCode: true, storeName: true } },
          },
        },
        reportingManagerId: true,
        reportingManager: {
          select: { id: true, firstName: true, lastName: true, designation: true },
        },
        employmentType: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        region: true,
        status: true,
        profile: {
          select: {
            displayName: true,
            legalName: true,
            sectorDescriptor: true,
            currency: true,
            currencySymbol: true,
            timezone: true,
            dateFormat: true,
            locale: true,
          },
        },
        branding: {
          select: {
            logoVariant: true,
            primaryColor: true,
            secondaryColor: true,
            accentColor: true,
            themeConfig: true,
            logoFileId: true,
            faviconFileId: true,
          },
        },
        subscription: {
          select: {
            planName: true,
            billingCycle: true,
            seatsLimit: true,
            storageLimitGb: true,
            enabledModules: true,
            renewalDate: true,
            status: true,
          },
        },
      },
    }),
    resolveUserAuthorization(tenantId, userId),
  ]);

  if (!user || !tenant) {
    throw new NotFoundError("User not found");
  }

  const authorizedStoreIds = user.storeAssignments.map((a) => a.storeId);
  if (user.storeId && !authorizedStoreIds.includes(user.storeId)) {
    authorizedStoreIds.unshift(user.storeId);
  }
  const assignedStores = user.storeAssignments.map((a) => a.store);
  if (user.store && !assignedStores.some((st) => st.id === user.store!.id)) {
    assignedStores.unshift(user.store);
  }
  const authorizedWorkingModes =
    user.authorizedWorkingModes.length > 0
      ? user.authorizedWorkingModes
      : authz.roleCodes.includes("STORE_EXECUTIVE")
        ? ["IN_HOUSE"]
        : authz.roleCodes.includes("SALES_EXECUTIVE")
          ? ["FIELD"]
          : [];

  return {
    tenant,
    user: {
      id: user.id,
      tenantId: user.tenantId,
      employeeCode: user.employeeCode,
      firstName: user.firstName,
      lastName: user.lastName,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      phone: user.phone,
      designation: user.designation,
      branchId: user.branchId,
      branchName: user.branch?.branchName ?? null,
      branchCity: user.branch?.city ?? null,
      storeId: user.storeId ?? authorizedStoreIds[0] ?? null,
      storeName: user.store?.storeName ?? assignedStores[0]?.storeName ?? null,
      assignedStores,
      authorizedStoreIds,
      authorizedWorkingModes,
      defaultWorkingMode: user.defaultWorkingMode,
      reportingManagerId: user.reportingManagerId,
      reportingManagerName: user.reportingManager
        ? `${user.reportingManager.firstName} ${user.reportingManager.lastName}`.trim()
        : null,
      employmentType: user.employmentType,
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    },
    roles: authz.roleCodes,
    permissions: Array.from(authz.permissions),
    fieldPermissions: authz.fieldPermissions,
    dataScopes: authz.dataScopes,
  };
}

export async function updateTenantUserProfile(
  tenantId: string,
  userId: string,
  input: {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    designation?: string | null;
  },
  ipAddress: string | null
) {
  const existing = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: userId } },
    select: { id: true, firstName: true, lastName: true, phone: true, designation: true },
  });
  if (!existing) {
    throw new NotFoundError("User not found");
  }

  let nextFirst = existing.firstName;
  let nextLast = existing.lastName;
  if (input.fullName !== undefined) {
    const trimmed = input.fullName.trim();
    const parts = trimmed.split(/\s+/);
    nextFirst = parts[0] || existing.firstName;
    nextLast = parts.slice(1).join(" ");
  } else {
    if (input.firstName !== undefined) nextFirst = input.firstName.trim();
    if (input.lastName !== undefined) nextLast = input.lastName.trim();
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { tenantId_id: { tenantId, id: userId } },
      data: {
        firstName: nextFirst,
        lastName: nextLast,
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "USER_PROFILE_UPDATED",
        module: "auth",
        entityType: "User",
        entityId: userId,
        ipAddress,
      },
    });
  });

  return getTenantUserMe(tenantId, userId);
}

export async function changeTenantUserPassword(
  tenantId: string,
  userId: string,
  currentSessionId: string,
  input: { currentPassword: string; newPassword: string },
  ipAddress: string | null
) {
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: userId } },
    select: { id: true, passwordHash: true },
  });

  if (!user) {
    throw new NotFoundError("User not found");
  }

  if (!user.passwordHash) {
    throw new UnauthorizedError("Password is not set for this account; accept your invitation first");
  }

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  const newHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    // Revoke all other active sessions on password change
    await tx.userSession.updateMany({
      where: {
        tenantId,
        userId,
        id: { not: currentSessionId },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "USER_PASSWORD_CHANGED",
        module: "auth",
        entityType: "User",
        entityId: userId,
        ipAddress,
      },
    });
  });
}

/** Accepts an employee invitation token, sets the password, activates the user, and returns tokens. */
export async function acceptUserInvitation(
  input: { token: string; password: string },
  meta: ClientMeta
) {
  const tokenHash = hashToken(input.token);
  const now = new Date();

  const invitation = await prisma.userInvitation.findUnique({
    where: { invitationTokenHash: tokenHash },
    include: {
      tenant: {
        select: {
          id: true,
          slug: true,
          status: true,
          profile: {
            select: {
              displayName: true,
              legalName: true,
              currency: true,
              timezone: true,
              locale: true,
            },
          },
          branding: {
            select: {
              primaryColor: true,
              secondaryColor: true,
              accentColor: true,
              logoFileId: true,
              faviconFileId: true,
            },
          },
        },
      },
    },
  });

  if (!invitation || invitation.status !== "PENDING") {
    throw new UnauthorizedError("Invitation token is invalid or already used");
  }

  if (invitation.expiresAt <= now) {
    await prisma.userInvitation.update({
      where: { id: invitation.id },
      data: { status: "EXPIRED" },
    });
    throw new UnauthorizedError("Invitation token has expired");
  }

  if (invitation.tenant.status !== "ACTIVE" && invitation.tenant.status !== "TRIAL") {
    throw new ForbiddenError("Tenant account is suspended or inactive");
  }

  const user = await prisma.user.findUnique({
    where: {
      tenantId_email: {
        tenantId: invitation.tenantId,
        email: invitation.email,
      },
    },
  });

  if (!user) {
    throw new NotFoundError("Invited user record not found");
  }

  const passwordHash = await hashPassword(input.password);
  const sessionId = crypto.randomUUID();
  const tokens = await signTenantTokenPair(user.id, invitation.tenantId, sessionId);
  const refreshTokenHash = hashToken(tokens.refreshToken);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        status: "ACTIVE",
        lastLoginAt: now,
      },
    });

    await tx.userInvitation.update({
      where: { id: invitation.id },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
      },
    });

    await tx.userSession.create({
      data: {
        id: sessionId,
        tenantId: invitation.tenantId,
        userId: user.id,
        refreshTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: getRefreshExpiryDate(),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: invitation.tenantId,
        userId: user.id,
        action: "USER_INVITATION_ACCEPTED",
        module: "auth",
        entityType: "UserInvitation",
        entityId: invitation.id,
        ipAddress: meta.ipAddress,
      },
    });
  });

  const authz = await resolveUserAuthorization(invitation.tenantId, user.id);

  return {
    tokens,
    tenant: invitation.tenant,
    user: {
      id: user.id,
      tenantId: user.tenantId,
      employeeCode: user.employeeCode,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      designation: user.designation,
      status: "ACTIVE" as const,
    },
    roles: authz.roleCodes,
    permissions: Array.from(authz.permissions),
    fieldPermissions: authz.fieldPermissions,
    dataScopes: authz.dataScopes,
  };
}
