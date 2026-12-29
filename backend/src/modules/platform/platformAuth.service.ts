import crypto from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import type { PlatformAdminRole, TenantStatus } from "../../generated/prisma/enums.js";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  getRefreshExpiryDate,
  hashPassword,
  hashToken,
  signPlatformTokenPair,
  verifyPassword,
  verifyPlatformRefreshToken,
} from "../../lib/security.js";

export interface ClientMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

export const PLATFORM_ROLE_LABELS: Record<PlatformAdminRole, string> = {
  PLATFORM_SUPER_ADMIN: "Platform Super Admin",
  PLATFORM_OPERATIONS: "Platform Operations",
  BILLING_OPERATOR: "Billing Operator",
};

export async function issuePlatformSession(
  admin: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: PlatformAdminRole;
    status: string;
    mfaEnabled: boolean;
  },
  meta: ClientMeta
) {
  const sessionId = crypto.randomUUID();
  const tokens = await signPlatformTokenPair(admin.id, sessionId);
  const refreshTokenHash = hashToken(tokens.refreshToken);

  await prisma.$transaction(async (tx) => {
    await tx.platformSession.create({
      data: {
        id: sessionId,
        platformAdminId: admin.id,
        refreshTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: getRefreshExpiryDate(),
      },
    });

    await tx.platformAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: admin.id,
        category: "Auth",
        outcome: "Success",
        action: "PLATFORM_ADMIN_LOGIN",
        entityType: "PlatformAdmin",
        entityId: admin.id,
        ipAddress: meta.ipAddress,
      },
    });
  });

  return {
    environment: "platform" as const,
    redirectTo: "/platform/dashboard" as const,
    dashboardView: "PLATFORM_SUPER_ADMIN" as const,
    tokens,
    platformAdmin: {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      phone: admin.phone,
      role: admin.role,
      roleLabel: PLATFORM_ROLE_LABELS[admin.role],
      status: admin.status,
      mfaEnabled: admin.mfaEnabled,
      actorType: "PLATFORM_ADMIN" as const,
    },
  };
}

export async function loginPlatformAdmin(
  input: { email: string; password: string },
  meta: ClientMeta
) {
  const admin = await prisma.platformAdmin.findUnique({
    where: { email: input.email },
  });

  if (!admin) {
    throw new UnauthorizedError("Invalid email or password");
  }

  if (admin.status !== "ACTIVE") {
    throw new ForbiddenError("Platform administrator account is not active");
  }

  const valid = await verifyPassword(input.password, admin.passwordHash);
  if (!valid) {
    throw new UnauthorizedError("Invalid email or password");
  }

  return issuePlatformSession(admin, meta);
}

export async function refreshPlatformSession(refreshToken: string) {
  const claims = await verifyPlatformRefreshToken(refreshToken).catch(() => {
    throw new UnauthorizedError("Invalid or expired platform refresh token");
  });

  const incomingHash = hashToken(refreshToken);
  const session = await prisma.platformSession.findUnique({
    where: { id: claims.sessionId },
    include: { platformAdmin: { select: { id: true, status: true } } },
  });

  if (
    !session ||
    session.platformAdminId !== claims.sub ||
    session.refreshTokenHash !== incomingHash ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  ) {
    throw new UnauthorizedError("Platform refresh session is invalid or revoked");
  }

  if (session.platformAdmin.status !== "ACTIVE") {
    throw new ForbiddenError("Platform administrator account is not active");
  }

  const tokens = await signPlatformTokenPair(session.platformAdminId, session.id);

  await prisma.platformSession.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(tokens.refreshToken),
      expiresAt: getRefreshExpiryDate(),
    },
  });

  return { tokens };
}

export async function logoutPlatformSession(sessionId: string, platformAdminId: string, ipAddress: string | null) {
  await prisma.$transaction(async (tx) => {
    await tx.platformSession.updateMany({
      where: { id: sessionId, platformAdminId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId,
        action: "PLATFORM_ADMIN_LOGOUT",
        entityType: "PlatformSession",
        entityId: sessionId,
        ipAddress,
      },
    });
  });
}

export async function getPlatformAdminProfile(platformAdminId: string) {
  const admin = await prisma.platformAdmin.findUnique({
    where: { id: platformAdminId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  if (!admin) {
    throw new NotFoundError("Platform administrator not found");
  }

  return {
    ...admin,
    roleLabel: PLATFORM_ROLE_LABELS[admin.role],
    actorType: "PLATFORM_ADMIN" as const,
  };
}

export async function createPlatformAdmin(
  actor: { platformAdminId: string; role: PlatformAdminRole },
  input: {
    fullName: string;
    email: string;
    password: string;
    phone?: string | null;
    role?: PlatformAdminRole;
  },
  ipAddress: string | null
) {
  if (actor.role !== "PLATFORM_SUPER_ADMIN") {
    throw new ForbiddenError("Only Platform Super Admins can create platform operators");
  }

  const existing = await prisma.platformAdmin.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError("A platform administrator with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const assignedRole: PlatformAdminRole = input.role ?? "PLATFORM_OPERATIONS";

  return prisma.$transaction(async (tx) => {
    const created = await tx.platformAdmin.create({
      data: {
        fullName: input.fullName,
        email: input.email,
        passwordHash,
        phone: input.phone ?? null,
        role: assignedRole,
        status: "ACTIVE",
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        category: "Governance",
        outcome: "Success",
        action: "PLATFORM_ADMIN_CREATED",
        entityType: "PlatformAdmin",
        entityId: created.id,
        newValues: {
          fullName: created.fullName,
          email: created.email,
          role: created.role,
          status: created.status,
        },
        ipAddress,
      },
    });

    return { ...created, roleLabel: PLATFORM_ROLE_LABELS[created.role] };
  });
}

function mapDisplayStatus(
  tenantStatus: TenantStatus,
  subscriptionStatus?: string | null
): "Active" | "Trial" | "Expiring Soon" | "Suspended" | "Closed" | "Pending" {
  if (tenantStatus === "SUSPENDED") return "Suspended";
  if (tenantStatus === "CLOSED") return "Closed";
  if (tenantStatus === "PENDING") return "Pending";
  if (subscriptionStatus === "EXPIRING_SOON") return "Expiring Soon";
  if (tenantStatus === "TRIAL" || subscriptionStatus === "TRIAL") return "Trial";
  return "Active";
}

function normalizeStatusFilter(raw?: string): string | undefined {
  if (!raw || raw.trim().toLowerCase() === "all") return undefined;
  return raw.trim().toUpperCase().replace(/\s+/g, "_");
}

/**
 * Lists tenant company workspaces for Platform Super Admin without exposing
 * any tenant business data (customers, leads, orders, invoices, or employee lists).
 */
export async function listPlatformCompanies(
  filters: {
    q?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const normalizedStatus = normalizeStatusFilter(filters.status);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.TenantWhereInput = {};

  if (normalizedStatus === "EXPIRING_SOON") {
    where.status = { in: ["ACTIVE", "TRIAL"] };
    where.subscription = { is: { status: "EXPIRING_SOON" } };
  } else if (
    normalizedStatus === "ACTIVE" ||
    normalizedStatus === "TRIAL" ||
    normalizedStatus === "SUSPENDED" ||
    normalizedStatus === "CLOSED" ||
    normalizedStatus === "PENDING"
  ) {
    where.status = normalizedStatus;
  }

  if (q) {
    where.OR = [
      { workspaceCode: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
      { region: { contains: q, mode: "insensitive" } },
      { profile: { is: { displayName: { contains: q, mode: "insensitive" } } } },
      { profile: { is: { legalName: { contains: q, mode: "insensitive" } } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.tenant.count({ where }),
    prisma.tenant.findMany({
      where,
      orderBy: { registeredAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        region: true,
        renewalDate: true,
        status: true,
        registeredAt: true,
        activatedAt: true,
        trialEndsAt: true,
        suspendedAt: true,
        closedAt: true,
        profile: {
          select: {
            displayName: true,
            legalName: true,
            currency: true,
            currencySymbol: true,
          },
        },
        subscription: {
          select: {
            planName: true,
            billingCycle: true,
            subscriptionPrice: true,
            currency: true,
            seatsLimit: true,
            storageLimitGb: true,
            enabledModules: true,
            renewalDate: true,
            status: true,
          },
        },
        _count: {
          select: {
            users: { where: { status: "ACTIVE" } },
          },
        },
      },
    }),
  ]);

  const items = rows.map((t) => {
    const enabledModules = Array.isArray(t.subscription?.enabledModules)
      ? (t.subscription.enabledModules as string[])
      : [];
    const price = t.subscription ? Number(t.subscription.subscriptionPrice) : 0;
    const displayStatus = mapDisplayStatus(t.status, t.subscription?.status);
    return {
      id: t.id,
      slug: t.slug,
      code: t.workspaceCode,
      workspaceCode: t.workspaceCode,
      name: t.profile?.displayName ?? t.slug,
      displayName: t.profile?.displayName ?? t.slug,
      legalName: t.profile?.legalName ?? null,
      region: t.region,
      status: t.status,
      displayStatus,
      registeredAt: t.registeredAt,
      activatedAt: t.activatedAt,
      renewalDate: t.subscription?.renewalDate ?? t.renewalDate,
      suspendedAt: t.suspendedAt,
      activeUsers: t._count.users,
      currency: t.profile?.currency ?? t.subscription?.currency ?? "USD",
      currencySymbol: t.profile?.currencySymbol ?? "$",
      mrr: price,
      enabledModulesCount: enabledModules.length,
      subscription: t.subscription
        ? {
            planName: t.subscription.planName,
            billingCycle: t.subscription.billingCycle,
            subscriptionPrice: price,
            currency: t.subscription.currency,
            seatsLimit: t.subscription.seatsLimit,
            storageLimitGb: t.subscription.storageLimitGb,
            enabledModules,
            renewalDate: t.subscription.renewalDate ?? t.renewalDate,
            status: t.subscription.status,
          }
        : null,
    };
  });

  return {
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

/**
 * Backward-compatible simple list helper used by `/api/v1/platform/tenants`.
 */
export async function listTenantsForPlatform() {
  const result = await listPlatformCompanies({ page: 1, pageSize: 100 });
  return result.items;
}

/**
 * Returns non-business metadata for the Platform Companies Metadata Drawer.
 */
export async function getPlatformCompanyMetadata(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      slug: true,
      workspaceCode: true,
      region: true,
      renewalDate: true,
      status: true,
      registeredAt: true,
      activatedAt: true,
      trialEndsAt: true,
      suspendedAt: true,
      closedAt: true,
      profile: {
        select: {
          displayName: true,
          legalName: true,
          sectorDescriptor: true,
          email: true,
          phone: true,
          website: true,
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
        },
      },
      subscription: {
        select: {
          planName: true,
          billingCycle: true,
          subscriptionPrice: true,
          currency: true,
          seatsLimit: true,
          storageLimitGb: true,
          enabledModules: true,
          renewalDate: true,
          status: true,
        },
      },
      _count: {
        select: {
          users: { where: { status: "ACTIVE" } },
        },
      },
    },
  });

  if (!tenant) {
    throw new NotFoundError("Tenant not found");
  }

  const superAdminRole = await prisma.userRole.findFirst({
    where: {
      tenantId,
      role: { code: "COMPANY_SUPER_ADMIN" },
    },
    orderBy: { assignedAt: "asc" },
    select: {
      user: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
        },
      },
    },
  });

  const enabledModules = Array.isArray(tenant.subscription?.enabledModules)
    ? (tenant.subscription.enabledModules as string[])
    : [];

  return {
    id: tenant.id,
    slug: tenant.slug,
    code: tenant.workspaceCode,
    workspaceCode: tenant.workspaceCode,
    name: tenant.profile?.displayName ?? tenant.slug,
    displayName: tenant.profile?.displayName ?? tenant.slug,
    legalName: tenant.profile?.legalName ?? null,
    sectorDescriptor: tenant.profile?.sectorDescriptor ?? null,
    region: tenant.region,
    status: tenant.status,
    displayStatus: mapDisplayStatus(tenant.status, tenant.subscription?.status),
    currency: tenant.profile?.currency ?? "USD",
    currencySymbol: tenant.profile?.currencySymbol ?? "$",
    timezone: tenant.profile?.timezone ?? "UTC",
    dateFormat: tenant.profile?.dateFormat ?? "MMM DD, YYYY",
    locale: tenant.profile?.locale ?? "en-US",
    registeredAt: tenant.registeredAt,
    activatedAt: tenant.activatedAt,
    trialEndsAt: tenant.trialEndsAt,
    renewalDate: tenant.subscription?.renewalDate ?? tenant.renewalDate,
    suspendedAt: tenant.suspendedAt,
    closedAt: tenant.closedAt,
    activeUsers: tenant._count.users,
    branding: tenant.branding,
    enabledModules,
    subscription: tenant.subscription
      ? {
          planName: tenant.subscription.planName,
          billingCycle: tenant.subscription.billingCycle,
          subscriptionPrice: Number(tenant.subscription.subscriptionPrice),
          currency: tenant.subscription.currency,
          seatsLimit: tenant.subscription.seatsLimit,
          storageLimitGb: tenant.subscription.storageLimitGb,
          enabledModules,
          renewalDate: tenant.subscription.renewalDate ?? tenant.renewalDate,
          status: tenant.subscription.status,
        }
      : null,
    companySuperAdmin: superAdminRole
      ? {
          name: `${superAdminRole.user.firstName} ${superAdminRole.user.lastName}`.trim(),
          email: superAdminRole.user.email,
        }
      : null,
  };
}

export async function updateTenantStatusByPlatform(
  actorId: string,
  tenantId: string,
  status: TenantStatus,
  reason: string | undefined,
  ipAddress: string | null
) {
  const existing = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { subscription: { select: { id: true, status: true } } },
  });
  if (!existing) {
    throw new NotFoundError("Tenant not found");
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.tenant.update({
      where: { id: tenantId },
      data: {
        status,
        ...(status === "ACTIVE"
          ? { suspendedAt: null, ...(!existing.activatedAt ? { activatedAt: now } : {}) }
          : {}),
        ...(status === "TRIAL" ? { suspendedAt: null } : {}),
        ...(status === "SUSPENDED" ? { suspendedAt: now } : {}),
        ...(status === "CLOSED" ? { closedAt: now } : {}),
      },
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        status: true,
        activatedAt: true,
        suspendedAt: true,
        closedAt: true,
      },
    });

    if (existing.subscription) {
      let nextSubStatus = existing.subscription.status;
      if (status === "SUSPENDED") nextSubStatus = "SUSPENDED";
      else if (status === "CLOSED") nextSubStatus = "CANCELLED";
      else if (status === "ACTIVE" && existing.subscription.status === "SUSPENDED") {
        nextSubStatus = "ACTIVE";
      } else if (status === "TRIAL" && existing.subscription.status === "SUSPENDED") {
        nextSubStatus = "TRIAL";
      }

      if (nextSubStatus !== existing.subscription.status) {
        await tx.tenantSubscription.update({
          where: { id: existing.subscription.id },
          data: { status: nextSubStatus },
        });
      }
    }

    let revokedSessionsCount = 0;
    if (status === "SUSPENDED" || status === "CLOSED") {
      const revoked = await tx.userSession.updateMany({
        where: { tenantId, revokedAt: null },
        data: { revokedAt: now },
      });
      revokedSessionsCount = revoked.count;
    }

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actorId,
        targetTenantId: tenantId,
        category: "Governance",
        outcome: status === "SUSPENDED" ? "Flagged" : "Success",
        action: "TENANT_STATUS_UPDATED",
        entityType: "Tenant",
        entityId: tenantId,
        oldValues: { status: existing.status },
        newValues: { status: updated.status, revokedSessionsCount },
        reason: reason ?? null,
        ipAddress,
      },
    });

    return {
      ...updated,
      displayStatus: mapDisplayStatus(updated.status),
      revokedSessionsCount,
    };
  });
}

export async function updateTenantSubscriptionByPlatform(
  actorId: string,
  tenantId: string,
  input: { planName: string; billingCycle?: "MONTHLY" | "ANNUAL"; subscriptionPrice?: number },
  ipAddress: string | null
) {
  const existing = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { subscription: true },
  });
  if (!existing || !existing.subscription) {
    throw new NotFoundError("Tenant subscription not found");
  }

  const planCode = input.planName.trim().toUpperCase();
  const planDef = await prisma.platformPlan.findFirst({
    where: {
      OR: [{ code: planCode }, { name: { equals: input.planName.trim(), mode: "insensitive" } }],
    },
  });

  const resolvedName = planDef?.name ?? input.planName.trim();
  const resolvedSeats = planDef?.seatLimit ?? existing.subscription.seatsLimit;
  const resolvedStorage = planDef?.storageLimitGb ?? existing.subscription.storageLimitGb;
  const resolvedPrice =
    input.subscriptionPrice !== undefined
      ? input.subscriptionPrice
      : planDef
      ? Number(planDef.monthlyFee)
      : Number(existing.subscription.subscriptionPrice);

  const updated = await prisma.$transaction(async (tx) => {
    const sub = await tx.tenantSubscription.update({
      where: { id: existing.subscription!.id },
      data: {
        planName: resolvedName,
        seatsLimit: resolvedSeats,
        storageLimitGb: resolvedStorage,
        subscriptionPrice: resolvedPrice,
        ...(input.billingCycle ? { billingCycle: input.billingCycle } : {}),
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actorId,
        targetTenantId: tenantId,
        category: "Subscription",
        outcome: "Completed",
        action: "TENANT_SUBSCRIPTION_UPDATED",
        entityType: "TenantSubscription",
        entityId: sub.id,
        oldValues: {
          planName: existing.subscription!.planName,
          seatsLimit: existing.subscription!.seatsLimit,
        },
        newValues: {
          planName: sub.planName,
          seatsLimit: sub.seatsLimit,
        },
        ipAddress,
      },
    });

    return sub;
  });

  return {
    tenantId,
    planName: updated.planName,
    billingCycle: updated.billingCycle,
    subscriptionPrice: Number(updated.subscriptionPrice),
    seatsLimit: updated.seatsLimit,
    storageLimitGb: updated.storageLimitGb,
    status: updated.status,
  };
}
