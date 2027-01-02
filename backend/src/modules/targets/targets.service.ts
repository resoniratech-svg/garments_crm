import type { Prisma } from "../../generated/prisma/client.js";
import type {
  MeasurementBasis,
  TargetAssignmentScopeType,
  TargetPeriodType,
  TargetStatus,
  TargetType,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertNotSelfApproval,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
  validateOptionalTenantBranch,
} from "../crm/crmShared.js";
import { emitTenantNotifications } from "../notifications/notifications.service.js";

export interface CreateSalesTargetInput {
  name: string;
  description?: string | null;
  targetType?: TargetType;
  measurementBasis?: MeasurementBasis;
  targetAmount: number;
  targetQuantity?: number;
  currency?: string;
  periodType: TargetPeriodType;
  periodLabel?: string | null;
  startDate: string;
  endDate: string;
  assignmentScopeType?: TargetAssignmentScopeType;
  assignedUserId?: string | null;
  managerId?: string | null;
  branchId?: string | null;
  storeId?: string | null;
  status?: "DRAFT" | "PENDING_APPROVAL" | "ACTIVE";
}

export interface UpdateSalesTargetInput {
  name?: string;
  description?: string | null;
  targetAmount?: number;
  targetQuantity?: number;
  measurementBasis?: MeasurementBasis;
  periodLabel?: string | null;
  startDate?: string;
  endDate?: string;
  assignedUserId?: string | null;
  managerId?: string | null;
  branchId?: string | null;
  storeId?: string | null;
  reason?: string | null;
}

export interface ListSalesTargetsFilters {
  q?: string;
  status?: TargetStatus | "all";
  periodType?: TargetPeriodType | "all";
  assignedUserId?: string;
  branchId?: string;
  page?: number;
  pageSize?: number;
}

const targetSelectFields = {
  id: true,
  tenantId: true,
  name: true,
  description: true,
  targetType: true,
  measurementBasis: true,
  targetAmount: true,
  targetQuantity: true,
  currency: true,
  periodType: true,
  periodLabel: true,
  startDate: true,
  endDate: true,
  status: true,
  approvedByUserId: true,
  approvedAt: true,
  approvalNote: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  createdByUser: { select: { id: true, firstName: true, lastName: true } },
  approvedByUser: { select: { id: true, firstName: true, lastName: true } },
  assignments: {
    orderBy: { createdAt: "desc" as const },
    select: {
      id: true,
      assignmentScopeType: true,
      assignedUserId: true,
      managerId: true,
      branchId: true,
      storeId: true,
      assignedTargetAmount: true,
      assignedTargetQuantity: true,
      effectiveFrom: true,
      effectiveTo: true,
      status: true,
      assignedUser: { select: { id: true, firstName: true, lastName: true, designation: true } },
      manager: { select: { id: true, firstName: true, lastName: true } },
      branch: { select: { id: true, branchName: true } },
      store: { select: { id: true, storeName: true } },
    },
  },
  revisions: {
    orderBy: { changedAt: "desc" as const },
    take: 25,
    select: {
      id: true,
      action: true,
      previousStatus: true,
      newStatus: true,
      previousAmount: true,
      newAmount: true,
      previousOwnerId: true,
      newOwnerId: true,
      effectiveFrom: true,
      effectiveTo: true,
      reason: true,
      changedByUserId: true,
      changedAt: true,
      changedByUser: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.SalesTargetSelect;

type SelectedTarget = Prisma.SalesTargetGetPayload<{ select: typeof targetSelectFields }>;

async function validateOptionalStore(tenantId: string, storeId: string | null | undefined) {
  if (!storeId) return null;
  const store = await prisma.store.findUnique({
    where: { tenantId_id: { tenantId, id: storeId } },
    select: { id: true, storeName: true, branchId: true },
  });
  if (!store) throw new BadRequestError("Referenced store does not belong to this tenant");
  return store;
}

async function computeTargetAchievement(
  tenantId: string,
  target: SelectedTarget
): Promise<{
  achievedAmount: number;
  achievedQuantity: number;
  remainingAmount: number;
  achievementPercentage: number;
  quotationPipelineAmount: number;
}> {
  const primaryAssignment = target.assignments[0] ?? null;
  const ownerId = primaryAssignment?.assignedUserId ?? null;
  const branchId = primaryAssignment?.branchId ?? null;
  const storeId = primaryAssignment?.storeId ?? null;
  const managerId = primaryAssignment?.managerId ?? null;

  let ownerIds: string[] | undefined;
  if (ownerId) {
    ownerIds = [ownerId];
  } else if (primaryAssignment?.assignmentScopeType === "DIRECT_REPORTS" && managerId) {
    const reports = await prisma.user.findMany({
      where: { tenantId, OR: [{ id: managerId }, { managerId }] },
      select: { id: true },
    });
    ownerIds = reports.map((r) => r.id);
  }

  const startDate = target.startDate;
  const endDate = target.endDate;
  const endDateEndOfDay = new Date(
    Date.UTC(
      endDate.getUTCFullYear(),
      endDate.getUTCMonth(),
      endDate.getUTCDate(),
      23,
      59,
      59,
      999
    )
  );

  const posBaseWhere: Prisma.StoreSaleWhereInput = {
    tenantId,
    status: "COMPLETED",
    invoiceId: null,
    saleDate: { gte: startDate, lte: endDateEndOfDay },
    ...(ownerIds ? { employeeId: { in: ownerIds } } : {}),
    ...(branchId ? { branchId } : {}),
    ...(storeId ? { storeId } : {}),
  };

  let achievedAmount = 0;
  let achievedQuantity = 0;

  if (target.measurementBasis === "CONFIRMED_ORDER") {
    const [agg, qtyAgg, posAgg, posQtyAgg] = await Promise.all([
      prisma.salesOrder.aggregate({
        where: {
          tenantId,
          orderDate: { gte: startDate, lte: endDate },
          status: {
            in: ["CONFIRMED", "PARTIALLY_FULFILLED", "FULFILLED"],
          },
          ...(ownerIds ? { createdByUserId: { in: ownerIds } } : {}),
          ...(branchId ? { branchId } : {}),
          ...(storeId ? { storeId } : {}),
        },
        _sum: { totalAmount: true },
      }),
      prisma.salesOrderLine.aggregate({
        where: {
          tenantId,
          salesOrder: {
            tenantId,
            orderDate: { gte: startDate, lte: endDate },
            status: {
              in: ["CONFIRMED", "PARTIALLY_FULFILLED", "FULFILLED"],
            },
            ...(ownerIds ? { createdByUserId: { in: ownerIds } } : {}),
            ...(branchId ? { branchId } : {}),
            ...(storeId ? { storeId } : {}),
          },
        },
        _sum: { orderedQuantity: true },
      }),
      prisma.storeSale.aggregate({
        where: posBaseWhere,
        _sum: { totalAmount: true },
      }),
      prisma.storeSaleLine.aggregate({
        where: {
          tenantId,
          storeSale: posBaseWhere,
        },
        _sum: { quantity: true },
      }),
    ]);
    achievedAmount =
      Number(agg._sum.totalAmount ?? 0) + Number(posAgg._sum.totalAmount ?? 0);
    achievedQuantity =
      Number(qtyAgg._sum.orderedQuantity ?? 0) + Number(posQtyAgg._sum.quantity ?? 0);
  } else if (target.measurementBasis === "INVOICED") {
    const [agg, posAgg] = await Promise.all([
      prisma.invoice.aggregate({
        where: {
          tenantId,
          issueDate: { gte: startDate, lte: endDate },
          status: { notIn: ["CANCELLED", "VOID"] },
          ...(ownerIds ? { createdByUserId: { in: ownerIds } } : {}),
          ...(branchId ? { branchId } : {}),
          ...(storeId ? { storeId } : {}),
        },
        _sum: { totalAmount: true },
      }),
      prisma.storeSale.aggregate({
        where: posBaseWhere,
        _sum: { totalAmount: true },
      }),
    ]);
    achievedAmount =
      Number(agg._sum.totalAmount ?? 0) + Number(posAgg._sum.totalAmount ?? 0);
  } else if (target.measurementBasis === "COLLECTED_PAYMENT") {
    const [agg, posAgg] = await Promise.all([
      prisma.payment.aggregate({
        where: {
          tenantId,
          paymentDate: { gte: startDate, lte: endDate },
          paymentStatus: "COMPLETED",
          ...(ownerIds ? { receivedByUserId: { in: ownerIds } } : {}),
          ...(branchId ? { branchId } : {}),
          ...(storeId ? { storeId } : {}),
        },
        _sum: { amount: true },
      }),
      prisma.storeSale.aggregate({
        where: {
          ...posBaseWhere,
          paymentStatus: "COMPLETED",
        },
        _sum: { totalAmount: true },
      }),
    ]);
    achievedAmount =
      Number(agg._sum.amount ?? 0) + Number(posAgg._sum.totalAmount ?? 0);
  }

  // Quotations are strictly tracked as separate pipeline metric, never mixed into achievedAmount
  const quoteAgg = await prisma.quotation.aggregate({
    where: {
      tenantId,
      quotationDate: { gte: startDate, lte: endDate },
      status: { in: ["SENT", "ACCEPTED"] },
      ...(ownerIds ? { createdByUserId: { in: ownerIds } } : {}),
      ...(branchId ? { branchId } : {}),
      ...(storeId ? { storeId } : {}),
    },
    _sum: { totalAmount: true },
  });

  const targetAmt = Number(target.targetAmount);
  const remainingAmount = Math.max(0, Number((targetAmt - achievedAmount).toFixed(2)));
  const achievementPercentage =
    targetAmt > 0 ? Number(((achievedAmount / targetAmt) * 100).toFixed(2)) : 0;

  return {
    achievedAmount: Number(achievedAmount.toFixed(2)),
    achievedQuantity: Number(achievedQuantity.toFixed(3)),
    remainingAmount,
    achievementPercentage,
    quotationPipelineAmount: Number(quoteAgg._sum.totalAmount ?? 0),
  };
}

function formatTargetResponse(
  t: SelectedTarget,
  metrics: Awaited<ReturnType<typeof computeTargetAchievement>>
) {
  return {
    id: t.id,
    tenantId: t.tenantId,
    name: t.name,
    description: t.description,
    targetType: t.targetType,
    measurementBasis: t.measurementBasis,
    targetAmount: Number(t.targetAmount),
    targetQuantity: t.targetQuantity !== null ? Number(t.targetQuantity) : 0,
    currency: t.currency,
    periodType: t.periodType,
    periodLabel: t.periodLabel,
    startDate: toIsoDateString(t.startDate),
    endDate: toIsoDateString(t.endDate),
    status: t.status,
    approvedByUserId: t.approvedByUserId,
    approvedByName: t.approvedByUser
      ? `${t.approvedByUser.firstName} ${t.approvedByUser.lastName}`.trim()
      : null,
    approvedAt: t.approvedAt,
    approvalNote: t.approvalNote,
    createdByUserId: t.createdByUserId,
    createdByName: `${t.createdByUser.firstName} ${t.createdByUser.lastName}`.trim(),
    achievedAmount: metrics.achievedAmount,
    achievedQuantity: metrics.achievedQuantity,
    remainingAmount: metrics.remainingAmount,
    achievementPercentage: metrics.achievementPercentage,
    quotationPipelineAmount: metrics.quotationPipelineAmount,
    assignments: t.assignments.map((a) => ({
      id: a.id,
      assignmentScopeType: a.assignmentScopeType,
      assignedUserId: a.assignedUserId,
      assignedUserName: a.assignedUser
        ? `${a.assignedUser.firstName} ${a.assignedUser.lastName}`.trim()
        : null,
      managerId: a.managerId,
      managerName: a.manager
        ? `${a.manager.firstName} ${a.manager.lastName}`.trim()
        : null,
      branchId: a.branchId,
      branchName: a.branch?.branchName ?? null,
      storeId: a.storeId,
      storeName: a.store?.storeName ?? null,
      assignedTargetAmount: Number(a.assignedTargetAmount),
      assignedTargetQuantity:
        a.assignedTargetQuantity !== null ? Number(a.assignedTargetQuantity) : null,
      effectiveFrom: toIsoDateString(a.effectiveFrom),
      effectiveTo: toIsoDateString(a.effectiveTo),
      status: a.status,
    })),
    revisions: t.revisions.map((r) => ({
      id: r.id,
      action: r.action,
      previousStatus: r.previousStatus,
      newStatus: r.newStatus,
      previousAmount: r.previousAmount !== null ? Number(r.previousAmount) : null,
      newAmount: r.newAmount !== null ? Number(r.newAmount) : null,
      previousOwnerId: r.previousOwnerId,
      newOwnerId: r.newOwnerId,
      effectiveFrom: r.effectiveFrom ? toIsoDateString(r.effectiveFrom) : null,
      effectiveTo: r.effectiveTo ? toIsoDateString(r.effectiveTo) : null,
      reason: r.reason,
      changedByUserId: r.changedByUserId,
      changedByName: `${r.changedByUser.firstName} ${r.changedByUser.lastName}`.trim(),
      changedAt: r.changedAt,
    })),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

export async function getSalesTargetSettings(actor: TenantRequestContext) {
  const { tenantId } = actor;
  const existing = await prisma.salesTargetSetting.findUnique({
    where: { tenantId },
  });
  if (!existing) {
    return {
      basis: "CONFIRMED_ORDER" as MeasurementBasis,
      includeQuotations: false,
      quoteApprovalDiscountThreshold: 5,
      defaultAvgTravelSpeedKmh: 30,
      defaultVisitTaskMinutes: 10,
      updatedAt: null,
    };
  }
  return {
    basis: existing.basis,
    includeQuotations: existing.includeQuotations,
    quoteApprovalDiscountThreshold: Number(existing.quoteApprovalDiscountThreshold),
    defaultAvgTravelSpeedKmh: Number(existing.defaultAvgTravelSpeedKmh),
    defaultVisitTaskMinutes: existing.defaultVisitTaskMinutes,
    updatedAt: existing.updatedAt,
  };
}

export async function updateSalesTargetSettings(
  actor: TenantRequestContext,
  input: {
    basis?: MeasurementBasis;
    includeQuotations?: boolean;
    quoteApprovalDiscountThreshold?: number;
    defaultAvgTravelSpeedKmh?: number;
    defaultVisitTaskMinutes?: number;
  }
) {
  const { tenantId } = actor;
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.salesTargetSetting.upsert({
      where: { tenantId },
      create: {
        tenantId,
        basis: input.basis ?? "CONFIRMED_ORDER",
        includeQuotations: input.includeQuotations ?? false,
        quoteApprovalDiscountThreshold: input.quoteApprovalDiscountThreshold ?? 5,
        defaultAvgTravelSpeedKmh: input.defaultAvgTravelSpeedKmh ?? 30,
        defaultVisitTaskMinutes: input.defaultVisitTaskMinutes ?? 10,
      },
      update: {
        ...(input.basis !== undefined ? { basis: input.basis } : {}),
        ...(input.includeQuotations !== undefined
          ? { includeQuotations: input.includeQuotations }
          : {}),
        ...(input.quoteApprovalDiscountThreshold !== undefined
          ? { quoteApprovalDiscountThreshold: input.quoteApprovalDiscountThreshold }
          : {}),
        ...(input.defaultAvgTravelSpeedKmh !== undefined
          ? { defaultAvgTravelSpeedKmh: input.defaultAvgTravelSpeedKmh }
          : {}),
        ...(input.defaultVisitTaskMinutes !== undefined
          ? { defaultVisitTaskMinutes: input.defaultVisitTaskMinutes }
          : {}),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_TARGET_SETTINGS_UPDATED",
        module: "targets",
        entityType: "SalesTargetSetting",
        entityId: row.id,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return row;
  });

  return {
    basis: saved.basis,
    includeQuotations: saved.includeQuotations,
    quoteApprovalDiscountThreshold: Number(saved.quoteApprovalDiscountThreshold),
    defaultAvgTravelSpeedKmh: Number(saved.defaultAvgTravelSpeedKmh),
    defaultVisitTaskMinutes: saved.defaultVisitTaskMinutes,
    updatedAt: saved.updatedAt,
  };
}

export async function createSalesTarget(
  actor: TenantRequestContext,
  input: CreateSalesTargetInput
) {
  const { tenantId } = actor;
  const startDate = parseIsoDateOnly(input.startDate, "startDate");
  const endDate = parseIsoDateOnly(input.endDate, "endDate");
  if (endDate < startDate) {
    throw new BadRequestError("endDate cannot be earlier than startDate");
  }

  const assignmentScopeType: TargetAssignmentScopeType =
    input.assignmentScopeType ?? "EMPLOYEE";

  const assignedUser = input.assignedUserId
    ? await validateActiveTenantUser(tenantId, input.assignedUserId, "Assigned employee")
    : null;
  const manager = input.managerId
    ? await validateActiveTenantUser(tenantId, input.managerId, "Manager")
    : null;
  await validateOptionalTenantBranch(tenantId, input.branchId);
  await validateOptionalStore(tenantId, input.storeId);

  if (assignmentScopeType === "EMPLOYEE" && !assignedUser && !input.branchId && !input.storeId) {
    throw new BadRequestError("assignedUserId is required for EMPLOYEE target assignment");
  }
  if (assignmentScopeType === "DIRECT_REPORTS" && !manager && !input.assignedUserId) {
    throw new BadRequestError("managerId is required for DIRECT_REPORTS target assignment");
  }
  if (assignmentScopeType === "STORE" && !input.storeId && !input.branchId) {
    throw new BadRequestError("storeId or branchId is required for STORE target assignment");
  }

  const isTopAdmin =
    actor.roleCodes.includes("COMPANY_SUPER_ADMIN") ||
    actor.roleCodes.includes("COMPANY_ADMIN");

  const resolvedStatus: TargetStatus =
    input.status === "DRAFT"
      ? "DRAFT"
      : input.status === "ACTIVE" && isTopAdmin
      ? "ACTIVE"
      : isTopAdmin && !input.status
      ? "ACTIVE"
      : "PENDING_APPROVAL";

  const profile = await prisma.tenantProfile.findUnique({
    where: { tenantId },
    select: { currency: true },
  });
  const settings = await getSalesTargetSettings(actor);

  const created = await prisma.$transaction(async (tx) => {
    const target = await tx.salesTarget.create({
      data: {
        tenantId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        targetType: input.targetType ?? "REVENUE",
        measurementBasis: input.measurementBasis ?? settings.basis,
        targetAmount: input.targetAmount,
        targetQuantity: input.targetQuantity ?? null,
        currency: input.currency?.trim().toUpperCase() || profile?.currency || "INR",
        periodType: input.periodType,
        periodLabel: input.periodLabel?.trim() || null,
        startDate,
        endDate,
        status: resolvedStatus,
        approvedByUserId: resolvedStatus === "ACTIVE" ? actor.userId : null,
        approvedAt: resolvedStatus === "ACTIVE" ? new Date() : null,
        createdByUserId: actor.userId,
      },
      select: { id: true, name: true, periodType: true },
    });

    await tx.targetAssignment.create({
      data: {
        tenantId,
        salesTargetId: target.id,
        assignmentScopeType,
        assignedUserId: assignedUser?.id ?? null,
        managerId: manager?.id ?? null,
        branchId: input.branchId ?? assignedUser?.branchId ?? null,
        storeId: input.storeId ?? null,
        assignedTargetAmount: input.targetAmount,
        assignedTargetQuantity: input.targetQuantity ?? null,
        effectiveFrom: startDate,
        effectiveTo: endDate,
        status: resolvedStatus,
      },
    });

    await tx.salesTargetRevision.create({
      data: {
        tenantId,
        salesTargetId: target.id,
        action: "TARGET_CREATED",
        newStatus: resolvedStatus,
        newAmount: input.targetAmount,
        newOwnerId: assignedUser?.id ?? manager?.id ?? null,
        effectiveFrom: startDate,
        effectiveTo: endDate,
        reason: input.description?.trim() || "Initial target creation",
        changedByUserId: actor.userId,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_TARGET_CREATED",
        module: "targets",
        entityType: "SalesTarget",
        entityId: target.id,
        newValues: {
          name: target.name,
          periodType: target.periodType,
          targetAmount: input.targetAmount,
          status: resolvedStatus,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesTarget.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: target.id } },
      select: targetSelectFields,
    });
  });

  const metrics = await computeTargetAchievement(tenantId, created);
  return formatTargetResponse(created, metrics);
}

export async function listSalesTargets(
  actor: TenantRequestContext,
  filters: ListSalesTargetsFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "targets", ["sales"]);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  let storeIdsForScope: string[] = [];
  if (actor.roleCodes.includes("STORE_EXECUTIVE")) {
    const selfUser = await prisma.user.findUnique({
      where: { tenantId_id: { tenantId, id: actor.userId } },
      select: { storeId: true, storeAssignments: { select: { storeId: true } } },
    });
    storeIdsForScope = Array.from(
      new Set([
        ...(selfUser?.storeId ? [selfUser.storeId] : []),
        ...(selfUser?.storeAssignments.map((a) => a.storeId) ?? []),
      ])
    );
  }

  let scopeWhere: Prisma.SalesTargetWhereInput = {};
  if (scope.level === "OWN") {
    scopeWhere = {
      OR: [
        { createdByUserId: actor.userId },
        { assignments: { some: { assignedUserId: actor.userId } } },
        { assignments: { some: { managerId: actor.userId } } },
        ...(storeIdsForScope.length > 0
          ? [
              {
                assignments: {
                  some: {
                    assignmentScopeType: "STORE" as const,
                    storeId: { in: storeIdsForScope },
                  },
                },
              },
            ]
          : []),
      ],
    };
  } else if (scope.level === "BRANCH" && scope.branchIds.length > 0) {
    scopeWhere = {
      OR: [
        { createdByUserId: actor.userId },
        { assignments: { some: { assignedUserId: actor.userId } } },
        { assignments: { some: { managerId: actor.userId } } },
        { assignments: { some: { branchId: { in: scope.branchIds } } } },
      ],
    };
  }

  const where: Prisma.SalesTargetWhereInput = {
    tenantId,
    ...scopeWhere,
    ...(filters.status && filters.status !== "all" ? { status: filters.status } : {}),
    ...(filters.periodType && filters.periodType !== "all"
      ? { periodType: filters.periodType }
      : {}),
    ...(filters.assignedUserId
      ? { assignments: { some: { assignedUserId: filters.assignedUserId } } }
      : {}),
    ...(filters.branchId
      ? { assignments: { some: { branchId: filters.branchId } } }
      : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { periodLabel: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [items, total, settings] = await Promise.all([
    prisma.salesTarget.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: targetSelectFields,
    }),
    prisma.salesTarget.count({ where }),
    getSalesTargetSettings(actor),
  ]);

  const enriched = await Promise.all(
    items.map(async (t) => formatTargetResponse(t, await computeTargetAchievement(tenantId, t)))
  );

  return {
    items: enriched,
    settings,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function updateSalesTarget(
  actor: TenantRequestContext,
  targetId: string,
  input: UpdateSalesTargetInput
) {
  const { tenantId } = actor;
  const existing = await prisma.salesTarget.findUnique({
    where: { tenantId_id: { tenantId, id: targetId } },
    select: targetSelectFields,
  });
  if (!existing) throw new NotFoundError("Sales target not found");

  const startDate = input.startDate
    ? parseIsoDateOnly(input.startDate, "startDate")
    : existing.startDate;
  const endDate = input.endDate
    ? parseIsoDateOnly(input.endDate, "endDate")
    : existing.endDate;
  if (endDate < startDate) {
    throw new BadRequestError("endDate cannot be earlier than startDate");
  }

  if (input.assignedUserId) {
    await validateActiveTenantUser(tenantId, input.assignedUserId, "Assigned employee");
  }
  if (input.managerId) {
    await validateActiveTenantUser(tenantId, input.managerId, "Manager");
  }
  if (input.branchId !== undefined) {
    await validateOptionalTenantBranch(tenantId, input.branchId);
  }
  if (input.storeId !== undefined) {
    await validateOptionalStore(tenantId, input.storeId);
  }

  const prevAssignment = existing.assignments[0] ?? null;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.salesTarget.update({
      where: { tenantId_id: { tenantId, id: targetId } },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.targetAmount !== undefined ? { targetAmount: input.targetAmount } : {}),
        ...(input.targetQuantity !== undefined
          ? { targetQuantity: input.targetQuantity }
          : {}),
        ...(input.measurementBasis !== undefined
          ? { measurementBasis: input.measurementBasis }
          : {}),
        ...(input.periodLabel !== undefined
          ? { periodLabel: input.periodLabel?.trim() || null }
          : {}),
        startDate,
        endDate,
      },
    });

    if (prevAssignment) {
      await tx.targetAssignment.update({
        where: { tenantId_id: { tenantId, id: prevAssignment.id } },
        data: {
          ...(input.assignedUserId !== undefined
            ? { assignedUserId: input.assignedUserId }
            : {}),
          ...(input.managerId !== undefined ? { managerId: input.managerId } : {}),
          ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
          ...(input.storeId !== undefined ? { storeId: input.storeId } : {}),
          ...(input.targetAmount !== undefined
            ? { assignedTargetAmount: input.targetAmount }
            : {}),
          ...(input.targetQuantity !== undefined
            ? { assignedTargetQuantity: input.targetQuantity }
            : {}),
          effectiveFrom: startDate,
          effectiveTo: endDate,
        },
      });
    }

    await tx.salesTargetRevision.create({
      data: {
        tenantId,
        salesTargetId: targetId,
        action:
          input.assignedUserId !== undefined &&
          input.assignedUserId !== prevAssignment?.assignedUserId
            ? "TARGET_REASSIGNED"
            : "TARGET_UPDATED",
        previousAmount: existing.targetAmount,
        newAmount: input.targetAmount ?? existing.targetAmount,
        previousOwnerId: prevAssignment?.assignedUserId ?? null,
        newOwnerId:
          input.assignedUserId !== undefined
            ? input.assignedUserId
            : prevAssignment?.assignedUserId ?? null,
        effectiveFrom: startDate,
        effectiveTo: endDate,
        reason: input.reason?.trim() || "Target updated",
        changedByUserId: actor.userId,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_TARGET_UPDATED",
        module: "targets",
        entityType: "SalesTarget",
        entityId: targetId,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesTarget.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: targetId } },
      select: targetSelectFields,
    });
  });

  const metrics = await computeTargetAchievement(tenantId, updated);
  return formatTargetResponse(updated, metrics);
}

export async function reviewSalesTarget(
  actor: TenantRequestContext,
  targetId: string,
  input: { decision: "ACTIVE" | "REJECTED"; approvalNote?: string | null }
) {
  const { tenantId } = actor;
  const existing = await prisma.salesTarget.findUnique({
    where: { tenantId_id: { tenantId, id: targetId } },
    select: targetSelectFields,
  });
  if (!existing) throw new NotFoundError("Sales target not found");

  if (existing.status !== "PENDING_APPROVAL" && existing.status !== "DRAFT") {
    throw new BadRequestError(`Sales target is already ${existing.status.toLowerCase()}`);
  }

  assertNotSelfApproval(actor, existing.createdByUserId, "sales target");

  const updated = await prisma.$transaction(async (tx) => {
    await tx.salesTarget.update({
      where: { tenantId_id: { tenantId, id: targetId } },
      data: {
        status: input.decision,
        approvedByUserId: actor.userId,
        approvedAt: new Date(),
        approvalNote: input.approvalNote?.trim() || null,
      },
    });

    await tx.targetAssignment.updateMany({
      where: { tenantId, salesTargetId: targetId },
      data: { status: input.decision },
    });

    await tx.salesTargetRevision.create({
      data: {
        tenantId,
        salesTargetId: targetId,
        action: input.decision === "ACTIVE" ? "TARGET_APPROVED" : "TARGET_REJECTED",
        previousStatus: existing.status,
        newStatus: input.decision,
        effectiveFrom: existing.startDate,
        effectiveTo: existing.endDate,
        reason: input.approvalNote?.trim() || null,
        changedByUserId: actor.userId,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: `SALES_TARGET_${input.decision}`,
        module: "targets",
        entityType: "SalesTarget",
        entityId: targetId,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    await emitTenantNotifications(tx, {
      tenantId,
      userIds: [
        existing.createdByUserId,
        ...existing.assignments
          .map((a) => a.assignedUserId)
          .filter((id): id is string => Boolean(id)),
      ],
      title: `Sales Target ${input.decision === "ACTIVE" ? "Approved" : "Rejected"}: ${existing.name}`,
      message: `Sales target "${existing.name}" has been marked ${input.decision.toLowerCase()}.`,
      category: "APPROVAL",
      targetRoute: "/targets",
      requiredModule: "targets",
      relatedEntityType: "SalesTarget",
      relatedEntityId: targetId,
    });

    return tx.salesTarget.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: targetId } },
      select: targetSelectFields,
    });
  });

  const metrics = await computeTargetAchievement(tenantId, updated);
  return formatTargetResponse(updated, metrics);
}

export async function getSalesTargetComparison(actor: TenantRequestContext) {
  const { items, settings } = await listSalesTargets(actor, { pageSize: 100 });
  const totalTarget = items.reduce((acc, t) => acc + t.targetAmount, 0);
  const totalAchieved = items.reduce((acc, t) => acc + t.achievedAmount, 0);
  const totalPipeline = items.reduce((acc, t) => acc + t.quotationPipelineAmount, 0);

  return {
    settings,
    summary: {
      totalTargets: items.length,
      totalTargetAmount: Number(totalTarget.toFixed(2)),
      totalAchievedAmount: Number(totalAchieved.toFixed(2)),
      totalRemainingAmount: Math.max(0, Number((totalTarget - totalAchieved).toFixed(2))),
      overallAchievementPercentage:
        totalTarget > 0 ? Number(((totalAchieved / totalTarget) * 100).toFixed(2)) : 0,
      quotationPipelineAmount: Number(totalPipeline.toFixed(2)),
    },
    comparison: items.map((t) => ({
      targetId: t.id,
      name: t.name,
      periodType: t.periodType,
      periodLabel: t.periodLabel,
      measurementBasis: t.measurementBasis,
      targetAmount: t.targetAmount,
      achievedAmount: t.achievedAmount,
      remainingAmount: t.remainingAmount,
      achievementPercentage: t.achievementPercentage,
      quotationPipelineAmount: t.quotationPipelineAmount,
      status: t.status,
      ownerName: t.assignments[0]?.assignedUserName ?? t.assignments[0]?.branchName ?? t.createdByName,
    })),
  };
}
