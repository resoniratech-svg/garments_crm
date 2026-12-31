import type { Prisma } from "../../generated/prisma/client.js";
import type {
  PlatformAdminRole,
  PlatformAdminStatus,
  SupportAccessStatus,
} from "../../generated/prisma/enums.js";
import type { PlatformRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { PLATFORM_ROLE_LABELS } from "./platformAuth.service.js";

function assertPlatformSuperAdmin(actor: PlatformRequestContext, action: string) {
  if (actor.role !== "PLATFORM_SUPER_ADMIN") {
    throw new ForbiddenError(`Only Platform Super Admins can ${action}`);
  }
}

export async function listPlatformAdmins() {
  const admins = await prisma.platformAdmin.findMany({
    orderBy: [{ createdAt: "desc" }],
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
      updatedAt: true,
    },
  });

  return admins.map((a) => ({
    ...a,
    roleLabel: PLATFORM_ROLE_LABELS[a.role],
  }));
}

export async function updatePlatformAdmin(
  actor: PlatformRequestContext,
  adminId: string,
  input: {
    status?: PlatformAdminStatus;
    role?: PlatformAdminRole;
  }
) {
  assertPlatformSuperAdmin(actor, "modify platform operators");

  const existing = await prisma.platformAdmin.findUnique({
    where: { id: adminId },
    select: { id: true, fullName: true, email: true, role: true, status: true },
  });
  if (!existing) {
    throw new NotFoundError("Platform administrator not found");
  }

  if (actor.platformAdminId === adminId) {
    if (input.status && input.status !== "ACTIVE") {
      throw new ForbiddenError("You cannot deactivate or lock your own Platform Admin account");
    }
    if (input.role && input.role !== "PLATFORM_SUPER_ADMIN") {
      throw new ForbiddenError("You cannot demote your own Platform Super Admin role");
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.platformAdmin.update({
      where: { id: adminId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
      },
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

    if (input.status && input.status !== "ACTIVE") {
      await tx.platformSession.updateMany({
        where: { platformAdminId: adminId, revokedAt: null },
        data: { revokedAt: now },
      });
    }

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        category: "Governance",
        outcome: "Success",
        action: "PLATFORM_ADMIN_UPDATED",
        entityType: "PlatformAdmin",
        entityId: adminId,
        oldValues: { role: existing.role, status: existing.status } as Prisma.InputJsonValue,
        newValues: { role: next.role, status: next.status } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return next;
  });

  return {
    ...updated,
    roleLabel: PLATFORM_ROLE_LABELS[updated.role],
  };
}

export async function getPlatformSettings() {
  const existing = await prisma.platformSetting.findUnique({
    where: { singletonKey: "DEFAULT" },
    include: {
      updatedByPlatformAdmin: { select: { id: true, fullName: true, email: true } },
    },
  });

  if (existing) {
    return {
      id: existing.id,
      defaultTrialDays: existing.defaultTrialDays,
      maxSupportMinutes: existing.maxSupportMinutes,
      defaultRegion: existing.defaultRegion,
      enforceMfa: existing.enforceMfa,
      updatedByPlatformAdmin: existing.updatedByPlatformAdmin,
      updatedAt: existing.updatedAt,
    };
  }

  const created = await prisma.platformSetting.create({
    data: {
      singletonKey: "DEFAULT",
      defaultTrialDays: 14,
      maxSupportMinutes: 60,
      defaultRegion: "ap-south-1",
      enforceMfa: false,
    },
  });

  return {
    id: created.id,
    defaultTrialDays: created.defaultTrialDays,
    maxSupportMinutes: created.maxSupportMinutes,
    defaultRegion: created.defaultRegion,
    enforceMfa: created.enforceMfa,
    updatedByPlatformAdmin: null,
    updatedAt: created.updatedAt,
  };
}

export async function updatePlatformSettings(
  actor: PlatformRequestContext,
  input: {
    defaultTrialDays?: number;
    maxSupportMinutes?: number;
    defaultRegion?: string;
    enforceMfa?: boolean;
  }
) {
  assertPlatformSuperAdmin(actor, "update global platform settings");

  const current = await getPlatformSettings();

  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.platformSetting.upsert({
      where: { singletonKey: "DEFAULT" },
      create: {
        singletonKey: "DEFAULT",
        defaultTrialDays: input.defaultTrialDays ?? 14,
        maxSupportMinutes: input.maxSupportMinutes ?? 60,
        defaultRegion: input.defaultRegion?.trim() || "ap-south-1",
        enforceMfa: input.enforceMfa ?? false,
        updatedByPlatformAdminId: actor.platformAdminId,
      },
      update: {
        ...(input.defaultTrialDays !== undefined
          ? { defaultTrialDays: input.defaultTrialDays }
          : {}),
        ...(input.maxSupportMinutes !== undefined
          ? { maxSupportMinutes: input.maxSupportMinutes }
          : {}),
        ...(input.defaultRegion !== undefined
          ? { defaultRegion: input.defaultRegion.trim() }
          : {}),
        ...(input.enforceMfa !== undefined ? { enforceMfa: input.enforceMfa } : {}),
        updatedByPlatformAdminId: actor.platformAdminId,
      },
      include: {
        updatedByPlatformAdmin: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        category: "Governance",
        outcome: "Success",
        action: "PLATFORM_SETTINGS_UPDATED",
        entityType: "PlatformSetting",
        entityId: row.id,
        oldValues: {
          defaultTrialDays: current.defaultTrialDays,
          maxSupportMinutes: current.maxSupportMinutes,
          defaultRegion: current.defaultRegion,
          enforceMfa: current.enforceMfa,
        } as Prisma.InputJsonValue,
        newValues: {
          defaultTrialDays: row.defaultTrialDays,
          maxSupportMinutes: row.maxSupportMinutes,
          defaultRegion: row.defaultRegion,
          enforceMfa: row.enforceMfa,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return row;
  });

  return {
    id: saved.id,
    defaultTrialDays: saved.defaultTrialDays,
    maxSupportMinutes: saved.maxSupportMinutes,
    defaultRegion: saved.defaultRegion,
    enforceMfa: saved.enforceMfa,
    updatedByPlatformAdmin: saved.updatedByPlatformAdmin,
    updatedAt: saved.updatedAt,
  };
}

const supportSelectFields = {
  id: true,
  tenantId: true,
  requestedByPlatformAdminId: true,
  approverName: true,
  approvedByUserId: true,
  reason: true,
  durationMinutes: true,
  status: true,
  grantedAt: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
  tenant: {
    select: {
      id: true,
      workspaceCode: true,
      profile: { select: { displayName: true } },
    },
  },
  requestedByPlatformAdmin: {
    select: { id: true, fullName: true, email: true, role: true },
  },
  approvedByUser: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
} satisfies Prisma.SupportAccessRequestSelect;

type SelectedSupport = Prisma.SupportAccessRequestGetPayload<{
  select: typeof supportSelectFields;
}>;

function formatSupportRequest(r: SelectedSupport) {
  return {
    id: r.id,
    tenantId: r.tenantId,
    tenantName: r.tenant.profile?.displayName ?? r.tenant.workspaceCode,
    workspaceCode: r.tenant.workspaceCode,
    requestedByPlatformAdminId: r.requestedByPlatformAdminId,
    requestedBy: r.requestedByPlatformAdmin.fullName,
    requestedByEmail: r.requestedByPlatformAdmin.email,
    approverName: r.approvedByUser
      ? `${r.approvedByUser.firstName} ${r.approvedByUser.lastName}`.trim()
      : r.approverName,
    approvedByUserId: r.approvedByUserId,
    reason: r.reason,
    durationMinutes: r.durationMinutes,
    status: r.status,
    grantedAt: r.grantedAt,
    expiresAt: r.expiresAt,
    revokedAt: r.revokedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export async function listSupportAccessRequests(filters: {
  tenantId?: string;
  status?: SupportAccessStatus | "all";
  page?: number;
  pageSize?: number;
} = {}) {
  const now = new Date();
  await prisma.supportAccessRequest.updateMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lte: now },
    },
    data: { status: "EXPIRED" },
  });

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const where: Prisma.SupportAccessRequestWhereInput = {
    ...(filters.tenantId ? { tenantId: filters.tenantId } : {}),
    ...(filters.status && filters.status !== "all" ? { status: filters.status } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.supportAccessRequest.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: supportSelectFields,
    }),
    prisma.supportAccessRequest.count({ where }),
  ]);

  return {
    items: items.map(formatSupportRequest),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function createSupportAccessRequest(
  actor: PlatformRequestContext,
  input: {
    tenantId: string;
    reason: string;
    approverName?: string | null;
    durationMinutes?: number;
  }
) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    select: { id: true, workspaceCode: true, profile: { select: { displayName: true } } },
  });
  if (!tenant) {
    throw new NotFoundError("Target tenant not found");
  }

  const settings = await getPlatformSettings();
  const durationMinutes = input.durationMinutes ?? Math.min(45, settings.maxSupportMinutes);
  if (durationMinutes < 15 || durationMinutes > settings.maxSupportMinutes) {
    throw new BadRequestError(
      `Duration must be between 15 and ${settings.maxSupportMinutes} minutes per Platform Settings`
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const req = await tx.supportAccessRequest.create({
      data: {
        tenantId: tenant.id,
        requestedByPlatformAdminId: actor.platformAdminId,
        approverName: input.approverName?.trim() || "Tenant Company Super Admin",
        reason: input.reason.trim(),
        durationMinutes,
        status: "PENDING_APPROVAL",
      },
      select: supportSelectFields,
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        targetTenantId: tenant.id,
        category: "Support",
        outcome: "Success",
        action: "SUPPORT_ACCESS_REQUESTED",
        entityType: "SupportAccessRequest",
        entityId: req.id,
        reason: input.reason.trim(),
        newValues: { durationMinutes, status: "PENDING_APPROVAL" } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return req;
  });

  return formatSupportRequest(created);
}

export async function grantSupportAccessRequest(
  actor: PlatformRequestContext,
  requestId: string
) {
  assertPlatformSuperAdmin(actor, "grant support access sessions");

  const existing = await prisma.supportAccessRequest.findUnique({
    where: { id: requestId },
    select: { id: true, tenantId: true, status: true, durationMinutes: true },
  });
  if (!existing) {
    throw new NotFoundError("Support access request not found");
  }
  if (existing.status !== "PENDING_APPROVAL") {
    throw new BadRequestError(`Request is already ${existing.status.toLowerCase()}`);
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + existing.durationMinutes * 60_000);

  const updated = await prisma.$transaction(async (tx) => {
    const req = await tx.supportAccessRequest.update({
      where: { id: requestId },
      data: {
        status: "ACTIVE",
        grantedAt: now,
        expiresAt,
      },
      select: supportSelectFields,
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        targetTenantId: existing.tenantId,
        category: "Support",
        outcome: "Flagged",
        action: "SUPPORT_ACCESS_GRANTED",
        entityType: "SupportAccessRequest",
        entityId: requestId,
        newValues: { expiresAt, durationMinutes: existing.durationMinutes } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return req;
  });

  return formatSupportRequest(updated);
}

export async function revokeSupportAccessRequest(
  actor: PlatformRequestContext,
  requestId: string
) {
  const existing = await prisma.supportAccessRequest.findUnique({
    where: { id: requestId },
    select: { id: true, tenantId: true, status: true },
  });
  if (!existing) {
    throw new NotFoundError("Support access request not found");
  }
  if (existing.status !== "ACTIVE" && existing.status !== "PENDING_APPROVAL") {
    throw new BadRequestError(`Request is already ${existing.status.toLowerCase()}`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const req = await tx.supportAccessRequest.update({
      where: { id: requestId },
      data: {
        status: "REVOKED",
        revokedAt: now,
      },
      select: supportSelectFields,
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        targetTenantId: existing.tenantId,
        category: "Support",
        outcome: "Success",
        action: "SUPPORT_ACCESS_REVOKED",
        entityType: "SupportAccessRequest",
        entityId: requestId,
        ipAddress: actor.ipAddress,
      },
    });

    return req;
  });

  return formatSupportRequest(updated);
}

export async function listPlatformAuditLogs(filters: {
  q?: string;
  category?: string;
  outcome?: string;
  entityType?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.PlatformAuditLogWhereInput = {
    ...(filters.category && filters.category !== "all"
      ? { category: filters.category }
      : {}),
    ...(filters.outcome && filters.outcome !== "all"
      ? { outcome: filters.outcome }
      : {}),
    ...(filters.entityType && filters.entityType !== "all"
      ? { entityType: filters.entityType }
      : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { category: { contains: q, mode: "insensitive" } },
            { entityType: { contains: q, mode: "insensitive" } },
            { reason: { contains: q, mode: "insensitive" } },
            { platformAdmin: { is: { fullName: { contains: q, mode: "insensitive" } } } },
            {
              targetTenant: {
                is: {
                  OR: [
                    { workspaceCode: { contains: q, mode: "insensitive" } },
                    { profile: { is: { displayName: { contains: q, mode: "insensitive" } } } },
                  ],
                },
              },
            },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.platformAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        category: true,
        outcome: true,
        action: true,
        entityType: true,
        entityId: true,
        oldValues: true,
        newValues: true,
        reason: true,
        ipAddress: true,
        createdAt: true,
        platformAdmin: {
          select: { id: true, fullName: true, email: true, role: true },
        },
        targetTenant: {
          select: {
            id: true,
            workspaceCode: true,
            profile: { select: { displayName: true } },
          },
        },
      },
    }),
    prisma.platformAuditLog.count({ where }),
  ]);

  return {
    items: items.map((a) => ({
      id: a.id,
      timestamp: a.createdAt,
      actor: a.platformAdmin?.fullName ?? "System",
      actorEmail: a.platformAdmin?.email ?? null,
      category: a.category ?? "Governance",
      targetTenantId: a.targetTenant?.id ?? null,
      targetTenant: a.targetTenant?.profile?.displayName ?? a.targetTenant?.workspaceCode ?? "Platform",
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      outcome: a.outcome,
      reason: a.reason,
      oldValues: a.oldValues,
      newValues: a.newValues,
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

const DEFAULT_PLATFORM_PLANS = [
  {
    code: "STARTER",
    name: "Starter",
    seatLimit: 25,
    storageLimitGb: 15,
    monthlyFee: 199,
    monthlyFeeLabel: "Tier 1 (Placeholder)",
    highlights: ["Core CRM & Customers", "Catalogue & Inventory", "Standard Billing"],
    includesMultiBranch: false,
    includesAdvancedAnalytics: false,
  },
  {
    code: "GROWTH",
    name: "Growth",
    seatLimit: 50,
    storageLimitGb: 35,
    monthlyFee: 399,
    monthlyFeeLabel: "Tier 2 (Placeholder)",
    highlights: ["Field Visits & Calls", "Sales Targets", "Store POS & Returns"],
    includesMultiBranch: true,
    includesAdvancedAnalytics: false,
  },
  {
    code: "SCALE",
    name: "Scale",
    seatLimit: 100,
    storageLimitGb: 75,
    monthlyFee: 780,
    monthlyFeeLabel: "Tier 3 (Placeholder)",
    highlights: ["Multi-Branch Delegation", "Inter-Warehouse Transfers", "Reports & Analytics"],
    includesMultiBranch: true,
    includesAdvancedAnalytics: true,
  },
  {
    code: "ENTERPRISE",
    name: "Enterprise",
    seatLimit: 250,
    storageLimitGb: 200,
    monthlyFee: 1450,
    monthlyFeeLabel: "Tier 4 (Placeholder)",
    highlights: ["Custom Role Matrices", "Full Audit & Exports", "Dedicated Support SLA"],
    includesMultiBranch: true,
    includesAdvancedAnalytics: true,
  },
];

export async function ensureDefaultPlatformPlans() {
  const count = await prisma.platformPlan.count();
  if (count === 0) {
    for (const p of DEFAULT_PLATFORM_PLANS) {
      await prisma.platformPlan.upsert({
        where: { code: p.code },
        create: p,
        update: {},
      });
    }
  }
}

export async function listPlatformPlans() {
  await ensureDefaultPlatformPlans();
  const rows = await prisma.platformPlan.findMany({
    where: { isActive: true },
    orderBy: [{ seatLimit: "asc" }],
  });
  return rows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    seatLimit: p.seatLimit,
    storageLimitGb: p.storageLimitGb,
    monthlyFee: Number(p.monthlyFee),
    annualFee: p.annualFee !== null ? Number(p.annualFee) : null,
    monthlyFeePlaceholder: p.monthlyFeeLabel ?? `$${Number(p.monthlyFee)}/mo`,
    highlights: p.highlights,
    includesMultiBranch: p.includesMultiBranch,
    includesAdvancedAnalytics: p.includesAdvancedAnalytics,
    isActive: p.isActive,
    updatedAt: p.updatedAt,
  }));
}

export async function updatePlatformPlan(
  actor: PlatformRequestContext,
  planKey: string,
  input: {
    seatLimit?: number;
    storageLimitGb?: number;
    monthlyFee?: number;
    monthlyFeePlaceholder?: string;
    highlights?: string[];
    includesMultiBranch?: boolean;
    includesAdvancedAnalytics?: boolean;
  }
) {
  assertPlatformSuperAdmin(actor, "update subscription plan policies");
  await ensureDefaultPlatformPlans();

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planKey);
  const existing = await prisma.platformPlan.findFirst({
    where: isUuid ? { id: planKey } : { code: planKey.trim().toUpperCase() },
  });
  if (!existing) {
    throw new NotFoundError("Platform plan not found");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.platformPlan.update({
      where: { id: existing.id },
      data: {
        ...(input.seatLimit !== undefined ? { seatLimit: input.seatLimit } : {}),
        ...(input.storageLimitGb !== undefined ? { storageLimitGb: input.storageLimitGb } : {}),
        ...(input.monthlyFee !== undefined ? { monthlyFee: input.monthlyFee } : {}),
        ...(input.monthlyFeePlaceholder !== undefined
          ? { monthlyFeeLabel: input.monthlyFeePlaceholder.trim() }
          : {}),
        ...(input.highlights !== undefined ? { highlights: input.highlights } : {}),
        ...(input.includesMultiBranch !== undefined
          ? { includesMultiBranch: input.includesMultiBranch }
          : {}),
        ...(input.includesAdvancedAnalytics !== undefined
          ? { includesAdvancedAnalytics: input.includesAdvancedAnalytics }
          : {}),
        updatedByPlatformAdminId: actor.platformAdminId,
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: actor.platformAdminId,
        category: "Plan Policy",
        outcome: "Completed",
        action: "PLATFORM_PLAN_UPDATED",
        entityType: "PlatformPlan",
        entityId: next.id,
        oldValues: {
          seatLimit: existing.seatLimit,
          storageLimitGb: existing.storageLimitGb,
        } as Prisma.InputJsonValue,
        newValues: {
          seatLimit: next.seatLimit,
          storageLimitGb: next.storageLimitGb,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return next;
  });

  return {
    id: updated.id,
    code: updated.code,
    name: updated.name,
    seatLimit: updated.seatLimit,
    storageLimitGb: updated.storageLimitGb,
    monthlyFee: Number(updated.monthlyFee),
    annualFee: updated.annualFee !== null ? Number(updated.annualFee) : null,
    monthlyFeePlaceholder: updated.monthlyFeeLabel ?? `$${Number(updated.monthlyFee)}/mo`,
    highlights: updated.highlights,
    includesMultiBranch: updated.includesMultiBranch,
    includesAdvancedAnalytics: updated.includesAdvancedAnalytics,
    isActive: updated.isActive,
    updatedAt: updated.updatedAt,
  };
}
