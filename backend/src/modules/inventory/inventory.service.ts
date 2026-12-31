import { Prisma } from "../../generated/prisma/client.js";
import type {
  DispatchMode,
  DocumentType,
  StockMovementType,
  StockTransferStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

export interface InventoryCostAccess {
  canViewUnitCost: boolean;
  canEditUnitCost: boolean;
}

export function resolveInventoryCostAccess(ctx: TenantRequestContext): InventoryCostAccess {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return { canViewUnitCost: true, canEditUnitCost: true };
  }
  const canViewUnitCost = ctx.fieldPermissions.some(
    (fp) =>
      fp.canView &&
      ((fp.module === "inventory" && fp.fieldCode === "unitCost") ||
        (fp.module === "catalog" && fp.fieldCode === "purchasePrice"))
  );
  const canEditUnitCost = ctx.fieldPermissions.some(
    (fp) => fp.canEdit && fp.module === "inventory" && fp.fieldCode === "unitCost"
  );
  return { canViewUnitCost, canEditUnitCost };
}

interface ScopedLocations {
  isCompanyWide: boolean;
  warehouseIds: Set<string>;
  storeIds: Set<string>;
}

async function resolveScopedLocations(ctx: TenantRequestContext): Promise<ScopedLocations> {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return { isCompanyWide: true, warehouseIds: new Set(), storeIds: new Set() };
  }

  const isStoreExec = ctx.roleCodes.includes("STORE_EXECUTIVE");
  if (isStoreExec) {
    const [actor, storeAssignments] = await Promise.all([
      prisma.user.findUnique({
        where: { tenantId_id: { tenantId: ctx.tenantId, id: ctx.userId } },
        select: { storeId: true },
      }),
      prisma.userStoreAssignment.findMany({
        where: { tenantId: ctx.tenantId, userId: ctx.userId },
        select: { storeId: true },
      }),
    ]);
    const storeIds = new Set<string>();
    storeAssignments.forEach((sa) => storeIds.add(sa.storeId));
    if (actor?.storeId) storeIds.add(actor.storeId);
    for (const sc of ctx.dataScopes) {
      if (sc.scopeType === "STORE" && sc.scopeReferenceId) {
        storeIds.add(sc.scopeReferenceId);
      }
    }
    return { isCompanyWide: false, warehouseIds: new Set(), storeIds };
  }

  const relevantScopes = ctx.dataScopes.filter(
    (s) => s.module === "*" || s.module === "inventory"
  );
  if (relevantScopes.some((s) => s.scopeType === "COMPANY")) {
    return { isCompanyWide: true, warehouseIds: new Set(), storeIds: new Set() };
  }

  const warehouseIds = new Set<string>();
  const storeIds = new Set<string>();
  const branchIds = new Set<string>();

  for (const sc of relevantScopes) {
    if (sc.scopeType === "WAREHOUSE" && sc.scopeReferenceId) {
      warehouseIds.add(sc.scopeReferenceId);
    } else if (sc.scopeType === "STORE" && sc.scopeReferenceId) {
      storeIds.add(sc.scopeReferenceId);
    } else if (sc.scopeType === "BRANCH" && sc.scopeReferenceId) {
      branchIds.add(sc.scopeReferenceId);
    }
  }

  const [actor, storeAssignments] = await Promise.all([
    prisma.user.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: ctx.userId } },
      select: { branchId: true, storeId: true },
    }),
    prisma.userStoreAssignment.findMany({
      where: { tenantId: ctx.tenantId, userId: ctx.userId },
      select: { storeId: true },
    }),
  ]);
  storeAssignments.forEach((sa) => storeIds.add(sa.storeId));
  if (actor?.storeId) storeIds.add(actor.storeId);

  if (warehouseIds.size === 0 && storeIds.size === 0 && branchIds.size === 0) {
    if (actor?.branchId) branchIds.add(actor.branchId);
  }

  if (branchIds.size > 0) {
    const [whs, sts] = await Promise.all([
      prisma.warehouse.findMany({
        where: { tenantId: ctx.tenantId, branchId: { in: Array.from(branchIds) } },
        select: { id: true },
      }),
      prisma.store.findMany({
        where: { tenantId: ctx.tenantId, branchId: { in: Array.from(branchIds) } },
        select: { id: true },
      }),
    ]);
    whs.forEach((w) => warehouseIds.add(w.id));
    sts.forEach((s) => storeIds.add(s.id));
  }

  return { isCompanyWide: false, warehouseIds, storeIds };
}

function isLocationAllowed(
  scope: ScopedLocations,
  warehouseId: string | null,
  storeId: string | null
): boolean {
  if (scope.isCompanyWide) return true;
  if (warehouseId && scope.warehouseIds.has(warehouseId)) return true;
  if (storeId && scope.storeIds.has(storeId)) return true;
  return false;
}

export interface LocationTargetInput {
  warehouseId?: string | null;
  storeId?: string | null;
}

async function resolveValidatedLocation(
  tx: Prisma.TransactionClient,
  tenantId: string,
  loc: LocationTargetInput
): Promise<{ warehouseId: string | null; storeId: string | null; name: string }> {
  const warehouseId = loc.warehouseId || null;
  const storeId = loc.storeId || null;
  if (!warehouseId && !storeId) {
    throw new BadRequestError("Select a warehouseId or storeId");
  }
  if (warehouseId && storeId) {
    throw new BadRequestError("Provide either warehouseId or storeId, not both");
  }
  if (warehouseId) {
    const wh = await tx.warehouse.findUnique({
      where: { tenantId_id: { tenantId, id: warehouseId } },
      select: { id: true, warehouseName: true, status: true },
    });
    if (!wh) throw new BadRequestError("Warehouse does not belong to this company");
    if (wh.status !== "ACTIVE") throw new BadRequestError("Selected warehouse is not active");
    return { warehouseId: wh.id, storeId: null, name: wh.warehouseName };
  }
  const st = await tx.store.findUnique({
    where: { tenantId_id: { tenantId, id: storeId! } },
    select: { id: true, storeName: true, status: true },
  });
  if (!st) throw new BadRequestError("Store does not belong to this company");
  if (st.status !== "ACTIVE") throw new BadRequestError("Selected store is not active");
  return { warehouseId: null, storeId: st.id, name: st.storeName };
}

async function nextSequenceNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
  documentType: DocumentType,
  defaultPrefix: string
): Promise<string> {
  const existing = await tx.documentSequence.findFirst({
    where: { tenantId, documentType, branchId: null, financialYear: null },
  });

  if (!existing) {
    await tx.documentSequence.create({
      data: {
        tenantId,
        documentType,
        prefix: defaultPrefix,
        nextNumber: 2,
        numberPadding: 5,
        resetPolicy: "NEVER",
      },
    });
    return `${defaultPrefix}${String(1).padStart(5, "0")}`;
  }

  const assigned = existing.nextNumber;
  const updated = await tx.documentSequence.updateMany({
    where: { id: existing.id, version: existing.version },
    data: {
      nextNumber: assigned + 1,
      version: { increment: 1 },
    },
  });
  if (updated.count === 0) {
    throw new ConflictError("Concurrent document sequence conflict; please retry");
  }

  const suffix = existing.suffix ?? "";
  return `${existing.prefix}${String(assigned).padStart(existing.numberPadding, "0")}${suffix}`;
}

async function getOrCreateStockBalance(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productVariantId: string,
  warehouseId: string | null,
  storeId: string | null
) {
  const existing = await tx.stockBalance.findFirst({
    where: { tenantId, productVariantId, warehouseId, storeId },
  });
  if (existing) return existing;

  return tx.stockBalance.create({
    data: {
      tenantId,
      productVariantId,
      warehouseId,
      storeId,
      onHandQuantity: 0,
      reservedQuantity: 0,
      damagedQuantity: 0,
      availableQuantity: 0,
    },
  });
}

function computeAvailable(onHand: number, reserved: number, damaged: number): number {
  return Math.max(0, Number((onHand - reserved - damaged).toFixed(3)));
}

function effectiveReorderLevel(
  balanceReorder: Prisma.Decimal | null,
  variantReorder: Prisma.Decimal
): number {
  return balanceReorder !== null ? Number(balanceReorder) : Number(variantReorder);
}

// ============================================================================
// STOCK BALANCES & REORDER LEVEL
// ============================================================================

export async function listStockBalances(
  ctx: TenantRequestContext,
  filters: {
    q?: string;
    locationId?: string;
    lowStockOnly?: boolean;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const costAccess = resolveInventoryCostAccess(ctx);
  const scope = await resolveScopedLocations(ctx);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(500, Math.max(1, filters.pageSize ?? 50));

  const where: Prisma.StockBalanceWhereInput = { tenantId: ctx.tenantId };

  if (!scope.isCompanyWide) {
    const orClauses: Prisma.StockBalanceWhereInput[] = [];
    if (scope.warehouseIds.size > 0) {
      orClauses.push({ warehouseId: { in: Array.from(scope.warehouseIds) } });
    }
    if (scope.storeIds.size > 0) {
      orClauses.push({ storeId: { in: Array.from(scope.storeIds) } });
    }
    if (orClauses.length === 0) {
      return {
        kpis: {
          totalOnHand: 0,
          totalReserved: 0,
          totalAvailable: 0,
          totalDamaged: 0,
          lowStockCount: 0,
          ...(costAccess.canViewUnitCost ? { totalValuation: 0 } : {}),
        },
        items: [],
        fieldAccess: costAccess,
        pagination: { page, pageSize, total: 0, totalPages: 1 },
      };
    }
    where.OR = orClauses;
  }

  if (filters.locationId && filters.locationId !== "all") {
    where.AND = [
      {
        OR: [{ warehouseId: filters.locationId }, { storeId: filters.locationId }],
      },
    ];
  }

  const q = filters.q?.trim();
  if (q) {
    const searchFilter: Prisma.StockBalanceWhereInput = {
      OR: [
        { warehouse: { is: { warehouseName: { contains: q, mode: "insensitive" } } } },
        { store: { is: { storeName: { contains: q, mode: "insensitive" } } } },
        {
          productVariant: {
            is: {
              OR: [
                { sku: { contains: q, mode: "insensitive" } },
                { colour: { contains: q, mode: "insensitive" } },
                { size: { contains: q, mode: "insensitive" } },
                { product: { is: { productName: { contains: q, mode: "insensitive" } } } },
                { product: { is: { productCode: { contains: q, mode: "insensitive" } } } },
              ],
            },
          },
        },
      ],
    };
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), searchFilter];
  }

  const rows = await prisma.stockBalance.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }],
    include: {
      warehouse: { select: { id: true, warehouseName: true, warehouseCode: true } },
      store: { select: { id: true, storeName: true, storeCode: true } },
      productVariant: {
        select: {
          id: true,
          sku: true,
          colour: true,
          size: true,
          purchasePrice: true,
          reorderLevel: true,
          product: {
            select: {
              id: true,
              productName: true,
              productCode: true,
            },
          },
        },
      },
    },
  });

  const formattedAll = rows.map((b) => {
    const onHand = Number(b.onHandQuantity);
    const reserved = Number(b.reservedQuantity);
    const damaged = Number(b.damagedQuantity);
    const available = Number(b.availableQuantity);
    const reorderLevel = effectiveReorderLevel(b.reorderLevel, b.productVariant.reorderLevel);
    const unitCost = Number(b.productVariant.purchasePrice);
    const locationId = b.warehouseId ?? b.storeId ?? "";
    const locationKind = b.warehouseId ? "Warehouse" : "Store";
    const locationName =
      b.warehouse?.warehouseName ?? b.store?.storeName ?? "Unknown Location";

    const isOut = available <= 0;
    const isLow = available < reorderLevel;
    const isCritical = available <= Math.floor(reorderLevel * 0.4);
    const stockStatus = isOut
      ? "Out of Stock"
      : isCritical && isLow
      ? "Critical"
      : isLow
      ? "Low Stock"
      : "In Stock";

    return {
      id: b.id,
      productId: b.productVariant.product.id,
      productName: b.productVariant.product.productName,
      productCode: b.productVariant.product.productCode,
      variantId: b.productVariant.id,
      sku: b.productVariant.sku,
      colour: b.productVariant.colour,
      size: b.productVariant.size,
      locationId,
      locationKind,
      warehouseId: b.warehouseId,
      storeId: b.storeId,
      locationName,
      onHand,
      reserved,
      damaged,
      available,
      reorderLevel,
      isLowStock: isLow,
      stockStatus,
      ...(costAccess.canViewUnitCost
        ? {
            unitCost,
            valuation: Number((onHand * unitCost).toFixed(2)),
          }
        : {}),
      updatedAt: b.updatedAt,
    };
  });

  const kpis = {
    totalOnHand: formattedAll.reduce((s, r) => s + r.onHand, 0),
    totalReserved: formattedAll.reduce((s, r) => s + r.reserved, 0),
    totalAvailable: formattedAll.reduce((s, r) => s + r.available, 0),
    totalDamaged: formattedAll.reduce((s, r) => s + r.damaged, 0),
    lowStockCount: formattedAll.filter((r) => r.isLowStock).length,
    ...(costAccess.canViewUnitCost
      ? {
          totalValuation: Number(
            formattedAll
              .reduce((s, r) => s + ("valuation" in r && r.valuation ? r.valuation : 0), 0)
              .toFixed(2)
          ),
        }
      : {}),
  };

  const filtered = filters.lowStockOnly
    ? formattedAll.filter((r) => r.isLowStock)
    : formattedAll;

  const total = filtered.length;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return {
    kpis,
    items: paged,
    fieldAccess: costAccess,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getStockBalanceById(ctx: TenantRequestContext, balanceId: string) {
  const costAccess = resolveInventoryCostAccess(ctx);
  const scope = await resolveScopedLocations(ctx);

  const b = await prisma.stockBalance.findUnique({
    where: { id: balanceId },
    include: {
      warehouse: { select: { id: true, warehouseName: true, warehouseCode: true } },
      store: { select: { id: true, storeName: true, storeCode: true } },
      productVariant: {
        select: {
          id: true,
          sku: true,
          colour: true,
          size: true,
          purchasePrice: true,
          reorderLevel: true,
          product: { select: { id: true, productName: true, productCode: true } },
        },
      },
    },
  });

  if (!b || b.tenantId !== ctx.tenantId) {
    throw new NotFoundError("Stock balance record not found");
  }
  if (!isLocationAllowed(scope, b.warehouseId, b.storeId)) {
    throw new ForbiddenError("You do not have access to this stock location");
  }

  const onHand = Number(b.onHandQuantity);
  const reserved = Number(b.reservedQuantity);
  const damaged = Number(b.damagedQuantity);
  const available = Number(b.availableQuantity);
  const reorderLevel = effectiveReorderLevel(b.reorderLevel, b.productVariant.reorderLevel);
  const unitCost = Number(b.productVariant.purchasePrice);

  return {
    id: b.id,
    productId: b.productVariant.product.id,
    productName: b.productVariant.product.productName,
    productCode: b.productVariant.product.productCode,
    variantId: b.productVariant.id,
    sku: b.productVariant.sku,
    colour: b.productVariant.colour,
    size: b.productVariant.size,
    locationId: b.warehouseId ?? b.storeId ?? "",
    locationKind: b.warehouseId ? "Warehouse" : "Store",
    warehouseId: b.warehouseId,
    storeId: b.storeId,
    locationName: b.warehouse?.warehouseName ?? b.store?.storeName ?? "Unknown Location",
    onHand,
    reserved,
    damaged,
    available,
    reorderLevel,
    ...(costAccess.canViewUnitCost
      ? { unitCost, valuation: Number((onHand * unitCost).toFixed(2)) }
      : {}),
    updatedAt: b.updatedAt,
  };
}

export async function updateBalanceReorderLevel(
  ctx: TenantRequestContext,
  balanceId: string,
  reorderLevel: number
) {
  const scope = await resolveScopedLocations(ctx);
  const existing = await prisma.stockBalance.findUnique({
    where: { id: balanceId },
    select: {
      id: true,
      tenantId: true,
      warehouseId: true,
      storeId: true,
      reorderLevel: true,
      version: true,
    },
  });
  if (!existing || existing.tenantId !== ctx.tenantId) {
    throw new NotFoundError("Stock balance record not found");
  }
  if (!isLocationAllowed(scope, existing.warehouseId, existing.storeId)) {
    throw new ForbiddenError("You do not have access to update reorder level at this location");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.stockBalance.update({
      where: { id: balanceId },
      data: { reorderLevel, version: { increment: 1 } },
      select: { id: true, reorderLevel: true, updatedAt: true },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_REORDER_LEVEL_UPDATED",
        module: "inventory",
        entityType: "StockBalance",
        entityId: balanceId,
        oldValues: { reorderLevel: existing.reorderLevel ? Number(existing.reorderLevel) : null },
        newValues: { reorderLevel: Number(updated.reorderLevel) },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: updated.id,
      reorderLevel: Number(updated.reorderLevel),
      updatedAt: updated.updatedAt,
    };
  });
}

// ============================================================================
// RECEIPTS, ISSUES, COUNTS & ADJUSTMENTS
// ============================================================================

export async function recordStockReceipt(
  ctx: TenantRequestContext,
  input: {
    productVariantId: string;
    warehouseId?: string | null;
    storeId?: string | null;
    quantity: number;
    unitCost?: number;
    supplierName?: string | null;
    referenceNumber?: string | null;
    occurredAt?: string;
    reason?: string;
    remarks?: string | null;
  }
) {
  const costAccess = resolveInventoryCostAccess(ctx);
  const scope = await resolveScopedLocations(ctx);

  if (input.unitCost !== undefined && !costAccess.canEditUnitCost) {
    throw new ForbiddenError("Your role does not have permission to set or edit receipt unit cost");
  }

  const variant = await prisma.productVariant.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: input.productVariantId } },
    select: { id: true, sku: true, purchasePrice: true },
  });
  if (!variant) {
    throw new NotFoundError("Product variant not found in this company");
  }

  const effectiveUnitCost =
    costAccess.canEditUnitCost && input.unitCost !== undefined
      ? input.unitCost
      : Number(variant.purchasePrice);

  return prisma.$transaction(async (tx) => {
    const loc = await resolveValidatedLocation(tx, ctx.tenantId, input);
    if (!isLocationAllowed(scope, loc.warehouseId, loc.storeId)) {
      throw new ForbiddenError("You do not have access to receive stock at this location");
    }

    const bal = await getOrCreateStockBalance(
      tx,
      ctx.tenantId,
      variant.id,
      loc.warehouseId,
      loc.storeId
    );
    const beforeOnHand = Number(bal.onHandQuantity);
    const afterOnHand = beforeOnHand + input.quantity;
    const afterAvailable = computeAvailable(
      afterOnHand,
      Number(bal.reservedQuantity),
      Number(bal.damagedQuantity)
    );

    const lockUpdate = await tx.stockBalance.updateMany({
      where: { id: bal.id, version: bal.version },
      data: {
        onHandQuantity: afterOnHand,
        availableQuantity: afterAvailable,
        version: { increment: 1 },
      },
    });
    if (lockUpdate.count === 0) {
      throw new ConflictError("Concurrent stock update detected; please retry");
    }

    const mv = await tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: variant.id,
        warehouseId: loc.warehouseId,
        storeId: loc.storeId,
        movementType: "RECEIPT",
        quantity: input.quantity,
        quantityBefore: beforeOnHand,
        quantityAfter: afterOnHand,
        unitCost: effectiveUnitCost,
        sourceDocumentType: "STOCK_RECEIPT",
        sourceDocumentId: bal.id,
        referenceNumber: input.referenceNumber?.trim() || null,
        reason: input.reason?.trim() || "Supplier stock receipt",
        remarks: input.remarks?.trim() || null,
        metadata: {
          ...(input.supplierName?.trim() ? { supplierName: input.supplierName.trim() } : {}),
          availableAfter: afterAvailable,
        },
        performedByUserId: ctx.userId,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_RECEIPT_POSTED",
        module: "inventory",
        entityType: "StockMovement",
        entityId: mv.id,
        newValues: {
          sku: variant.sku,
          location: loc.name,
          quantity: input.quantity,
          balanceAfter: afterOnHand,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      movementId: mv.id,
      balanceId: bal.id,
      sku: variant.sku,
      locationName: loc.name,
      quantity: input.quantity,
      balanceBefore: beforeOnHand,
      balanceAfter: afterOnHand,
      availableAfter: afterAvailable,
      ...(costAccess.canViewUnitCost ? { unitCost: effectiveUnitCost } : {}),
    };
  });
}

export async function recordStockIssue(
  ctx: TenantRequestContext,
  input: {
    productVariantId: string;
    warehouseId?: string | null;
    storeId?: string | null;
    quantity: number;
    reason: string;
    issueToType?: "Store" | "Branch" | "Department" | "Employee" | "Other";
    issueToTarget?: string | null;
    referenceNumber?: string | null;
    occurredAt?: string;
    remarks?: string | null;
    saveAsDraft?: boolean;
  }
) {
  const scope = await resolveScopedLocations(ctx);
  const variant = await prisma.productVariant.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: input.productVariantId } },
    select: { id: true, sku: true, purchasePrice: true },
  });
  if (!variant) {
    throw new NotFoundError("Product variant not found in this company");
  }

  return prisma.$transaction(async (tx) => {
    const loc = await resolveValidatedLocation(tx, ctx.tenantId, input);
    if (!isLocationAllowed(scope, loc.warehouseId, loc.storeId)) {
      throw new ForbiddenError("You do not have access to issue stock from this location");
    }

    const bal = await getOrCreateStockBalance(
      tx,
      ctx.tenantId,
      variant.id,
      loc.warehouseId,
      loc.storeId
    );
    const available = Number(bal.availableQuantity);
    if (input.quantity > available) {
      throw new BadRequestError(
        `Cannot issue ${input.quantity} unit(s); only ${available} available at ${loc.name}`
      );
    }

    if (input.saveAsDraft) {
      const adjNumber = await nextSequenceNumber(tx, ctx.tenantId, "STOCK_ADJUSTMENT", "ISS-");
      const draft = await tx.stockAdjustment.create({
        data: {
          tenantId: ctx.tenantId,
          adjustmentNumber: adjNumber,
          warehouseId: loc.warehouseId,
          storeId: loc.storeId,
          status: "DRAFT",
          adjustmentReason: input.reason.trim(),
          referenceNumber: input.referenceNumber?.trim() || null,
          metadata: {
            operationType: "ISSUE",
            issueToType: input.issueToType ?? "Other",
            issueToTarget: input.issueToTarget?.trim() || null,
            remarks: input.remarks?.trim() || null,
          },
          requestedByUserId: ctx.userId,
        },
        select: { id: true, adjustmentNumber: true, status: true },
      });

      await tx.stockAdjustmentLine.create({
        data: {
          tenantId: ctx.tenantId,
          stockAdjustmentId: draft.id,
          productVariantId: variant.id,
          quantityChange: -Math.abs(input.quantity),
          unitCost: Number(variant.purchasePrice),
          reason: input.reason.trim(),
          remarks: input.remarks?.trim() || null,
        },
      });

      return {
        status: "DRAFT" as const,
        adjustmentId: draft.id,
        reference: draft.adjustmentNumber,
      };
    }

    const beforeOnHand = Number(bal.onHandQuantity);
    const afterOnHand = beforeOnHand - input.quantity;
    const afterAvailable = computeAvailable(
      afterOnHand,
      Number(bal.reservedQuantity),
      Number(bal.damagedQuantity)
    );

    const lockUpdate = await tx.stockBalance.updateMany({
      where: { id: bal.id, version: bal.version },
      data: {
        onHandQuantity: afterOnHand,
        availableQuantity: afterAvailable,
        version: { increment: 1 },
      },
    });
    if (lockUpdate.count === 0) {
      throw new ConflictError("Concurrent stock update detected; please retry");
    }

    const mv = await tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: variant.id,
        warehouseId: loc.warehouseId,
        storeId: loc.storeId,
        movementType: "ISSUE",
        quantity: input.quantity,
        quantityBefore: beforeOnHand,
        quantityAfter: afterOnHand,
        unitCost: Number(variant.purchasePrice),
        sourceDocumentType: "STOCK_ISSUE",
        sourceDocumentId: bal.id,
        referenceNumber: input.referenceNumber?.trim() || null,
        reason: input.reason.trim(),
        remarks: input.remarks?.trim() || null,
        metadata: {
          issueToType: input.issueToType ?? "Other",
          issueToTarget: input.issueToTarget?.trim() || null,
          availableAfter: afterAvailable,
        },
        performedByUserId: ctx.userId,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_ISSUE_POSTED",
        module: "inventory",
        entityType: "StockMovement",
        entityId: mv.id,
        newValues: {
          sku: variant.sku,
          location: loc.name,
          quantityIssued: input.quantity,
          balanceAfter: afterOnHand,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      status: "POSTED" as const,
      movementId: mv.id,
      balanceId: bal.id,
      sku: variant.sku,
      locationName: loc.name,
      quantityIssued: input.quantity,
      balanceBefore: beforeOnHand,
      balanceAfter: afterOnHand,
      availableAfter: afterAvailable,
    };
  });
}

export async function submitStockCount(
  ctx: TenantRequestContext,
  input: {
    warehouseId?: string | null;
    storeId?: string | null;
    reason?: string;
    referenceNumber?: string | null;
    remarks?: string | null;
    items: Array<{ productVariantId: string; physicalQuantity: number }>;
  }
) {
  const scope = await resolveScopedLocations(ctx);
  if (input.items.length === 0) {
    throw new BadRequestError("Add at least one variant to the stock count");
  }

  const seenVars = new Set<string>();
  for (const item of input.items) {
    if (seenVars.has(item.productVariantId)) {
      throw new BadRequestError("Duplicate productVariantId in stock count items");
    }
    seenVars.add(item.productVariantId);
  }

  const variants = await prisma.productVariant.findMany({
    where: { tenantId: ctx.tenantId, id: { in: Array.from(seenVars) } },
    select: { id: true, sku: true },
  });
  if (variants.length !== seenVars.size) {
    throw new BadRequestError("One or more variants do not belong to this company");
  }
  const skuById = new Map(variants.map((v) => [v.id, v.sku]));

  return prisma.$transaction(async (tx) => {
    const loc = await resolveValidatedLocation(tx, ctx.tenantId, input);
    if (!isLocationAllowed(scope, loc.warehouseId, loc.storeId)) {
      throw new ForbiddenError("You do not have access to count stock at this location");
    }

    const linePayloads: Array<{
      productVariantId: string;
      systemQuantity: number;
      countedQuantity: number;
      varianceQuantity: number;
    }> = [];

    let hasVariance = false;

    for (const item of input.items) {
      const bal = await getOrCreateStockBalance(
        tx,
        ctx.tenantId,
        item.productVariantId,
        loc.warehouseId,
        loc.storeId
      );
      const systemOnHand = Number(bal.onHandQuantity);
      const locked = Number(bal.reservedQuantity) + Number(bal.damagedQuantity);
      if (item.physicalQuantity < locked) {
        throw new BadRequestError(
          `${skuById.get(item.productVariantId)}: physical count (${item.physicalQuantity}) cannot be less than reserved + damaged (${locked})`
        );
      }
      const variance = Number((item.physicalQuantity - systemOnHand).toFixed(3));
      if (variance !== 0) hasVariance = true;
      linePayloads.push({
        productVariantId: item.productVariantId,
        systemQuantity: systemOnHand,
        countedQuantity: item.physicalQuantity,
        varianceQuantity: variance,
      });
    }

    const countNumber = await nextSequenceNumber(tx, ctx.tenantId, "STOCK_COUNT", "CNT-");
    const now = new Date();
    const status = hasVariance ? "PENDING_APPROVAL" : "APPROVED";

    const countDoc = await tx.stockCount.create({
      data: {
        tenantId: ctx.tenantId,
        countNumber,
        warehouseId: loc.warehouseId,
        storeId: loc.storeId,
        status,
        reason: input.reason?.trim() || "Scheduled Cycle Count",
        referenceNumber: input.referenceNumber?.trim() || null,
        remarks: input.remarks?.trim() || null,
        createdByUserId: ctx.userId,
        startedAt: now,
        ...(status === "APPROVED" ? { completedAt: now, approvedByUserId: ctx.userId } : {}),
      },
      select: { id: true, countNumber: true, status: true },
    });

    await tx.stockCountLine.createMany({
      data: linePayloads.map((l) => ({
        tenantId: ctx.tenantId,
        stockCountId: countDoc.id,
        productVariantId: l.productVariantId,
        systemQuantity: l.systemQuantity,
        countedQuantity: l.countedQuantity,
        varianceQuantity: l.varianceQuantity,
      })),
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_COUNT_SUBMITTED",
        module: "inventory",
        entityType: "StockCount",
        entityId: countDoc.id,
        newValues: { countNumber, location: loc.name, status, linesCount: linePayloads.length },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: countDoc.id,
      countNumber: countDoc.countNumber,
      status: countDoc.status,
      hasVariance,
      lines: linePayloads,
    };
  });
}

export async function approveStockCount(
  ctx: TenantRequestContext,
  countId: string,
  decision: "APPROVED" | "CANCELLED",
  remarks?: string
) {
  const existing = await prisma.stockCount.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: countId } },
    include: { lines: true },
  });
  if (!existing) {
    throw new NotFoundError("Stock count not found");
  }
  if (existing.status !== "PENDING_APPROVAL") {
    throw new ConflictError(`Stock count is already ${existing.status}`);
  }

  // Rule 2: Non-Super-Admin cannot approve their own variance count if it contains negative variances
  const hasNegativeVariance = existing.lines.some((l) => Number(l.varianceQuantity) < 0);
  if (
    decision === "APPROVED" &&
    hasNegativeVariance &&
    existing.createdByUserId === ctx.userId &&
    !ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")
  ) {
    throw new ForbiddenError("You cannot approve your own negative stock count adjustment");
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const lockRes = await tx.stockCount.updateMany({
      where: { id: countId, version: existing.version },
      data: {
        status: decision,
        approvedByUserId: ctx.userId,
        completedAt: now,
        ...(remarks?.trim() ? { remarks: remarks.trim() } : {}),
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) {
      throw new ConflictError("Concurrent stock count update detected; please retry");
    }

    if (decision === "APPROVED") {
      for (const line of existing.lines) {
        const variance = Number(line.varianceQuantity);
        if (variance === 0) continue;

        const bal = await getOrCreateStockBalance(
          tx,
          ctx.tenantId,
          line.productVariantId,
          existing.warehouseId,
          existing.storeId
        );
        const beforeOnHand = Number(bal.onHandQuantity);
        const afterOnHand = beforeOnHand + variance;
        const locked = Number(bal.reservedQuantity) + Number(bal.damagedQuantity);
        if (afterOnHand < locked) {
          throw new BadRequestError(
            `Posting count variance would reduce stock below locked reserved + damaged (${locked})`
          );
        }
        const afterAvailable = computeAvailable(
          afterOnHand,
          Number(bal.reservedQuantity),
          Number(bal.damagedQuantity)
        );

        await tx.stockBalance.updateMany({
          where: { id: bal.id, version: bal.version },
          data: {
            onHandQuantity: afterOnHand,
            availableQuantity: afterAvailable,
            version: { increment: 1 },
          },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: ctx.tenantId,
            productVariantId: line.productVariantId,
            warehouseId: existing.warehouseId,
            storeId: existing.storeId,
            movementType: variance > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
            quantity: Math.abs(variance),
            quantityBefore: beforeOnHand,
            quantityAfter: afterOnHand,
            sourceDocumentType: "STOCK_COUNT",
            sourceDocumentId: existing.id,
            referenceNumber: existing.referenceNumber,
            reason: existing.reason ?? "Cycle Count Variance",
            remarks: remarks?.trim() || existing.remarks,
            metadata: { countNumber: existing.countNumber, availableAfter: afterAvailable },
            performedByUserId: ctx.userId,
            occurredAt: now,
          },
        });
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: decision === "APPROVED" ? "STOCK_COUNT_APPROVED" : "STOCK_COUNT_CANCELLED",
        module: "inventory",
        entityType: "StockCount",
        entityId: countId,
        newValues: { countNumber: existing.countNumber, status: decision },
        ipAddress: ctx.ipAddress,
      },
    });

    return { id: existing.id, countNumber: existing.countNumber, status: decision };
  });
}

async function postAdjustmentDocumentTx(
  tx: Prisma.TransactionClient,
  ctx: TenantRequestContext,
  adj: {
    id: string;
    adjustmentNumber: string;
    warehouseId: string | null;
    storeId: string | null;
    adjustmentReason: string;
    referenceNumber: string | null;
    metadata: unknown;
    lines: Array<{
      productVariantId: string;
      quantityChange: Prisma.Decimal;
      unitCost: Prisma.Decimal | null;
      reason: string | null;
      remarks: string | null;
    }>;
  }
) {
  const meta = (adj.metadata as Record<string, unknown> | null) ?? {};
  const classifyAsDamaged = Boolean(meta.classifyAsDamaged);
  const now = new Date();

  for (const line of adj.lines) {
    const delta = Number(line.quantityChange);
    const bal = await getOrCreateStockBalance(
      tx,
      ctx.tenantId,
      line.productVariantId,
      adj.warehouseId,
      adj.storeId
    );

    const beforeOnHand = Number(bal.onHandQuantity);
    const beforeReserved = Number(bal.reservedQuantity);
    const beforeDamaged = Number(bal.damagedQuantity);
    const beforeAvailable = Number(bal.availableQuantity);

    let nextOnHand = beforeOnHand;
    let nextDamaged = beforeDamaged;
    let movementType: StockMovementType;

    if (classifyAsDamaged) {
      const dmgQty = Math.abs(delta);
      if (dmgQty > beforeAvailable) {
        throw new BadRequestError(
          `Cannot classify ${dmgQty} unit(s) as damaged; only ${beforeAvailable} available`
        );
      }
      nextDamaged = beforeDamaged + dmgQty;
      movementType = "DAMAGE";
    } else {
      nextOnHand = beforeOnHand + delta;
      if (nextOnHand < beforeReserved + beforeDamaged) {
        throw new BadRequestError(
          `Adjustment would reduce stock below reserved + damaged (${beforeReserved + beforeDamaged})`
        );
      }
      movementType =
        meta.operationType === "ISSUE"
          ? "ISSUE"
          : delta >= 0
          ? "ADJUSTMENT_IN"
          : "ADJUSTMENT_OUT";
    }

    const nextAvailable = computeAvailable(nextOnHand, beforeReserved, nextDamaged);

    const lockBal = await tx.stockBalance.updateMany({
      where: { id: bal.id, version: bal.version },
      data: {
        onHandQuantity: nextOnHand,
        damagedQuantity: nextDamaged,
        availableQuantity: nextAvailable,
        version: { increment: 1 },
      },
    });
    if (lockBal.count === 0) {
      throw new ConflictError("Concurrent stock update detected; please retry");
    }

    await tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: line.productVariantId,
        warehouseId: adj.warehouseId,
        storeId: adj.storeId,
        movementType,
        quantity: Math.abs(delta),
        quantityBefore: beforeOnHand,
        quantityAfter: nextOnHand,
        unitCost: line.unitCost ? Number(line.unitCost) : null,
        sourceDocumentType: "STOCK_ADJUSTMENT",
        sourceDocumentId: adj.id,
        referenceNumber: adj.referenceNumber,
        reason: line.reason ?? adj.adjustmentReason,
        remarks: line.remarks,
        metadata: {
          adjustmentNumber: adj.adjustmentNumber,
          classifyAsDamaged,
          damagedAfter: nextDamaged,
          availableAfter: nextAvailable,
        },
        performedByUserId: ctx.userId,
        occurredAt: now,
      },
    });
  }
}

export async function createStockAdjustment(
  ctx: TenantRequestContext,
  input: {
    productVariantId: string;
    warehouseId?: string | null;
    storeId?: string | null;
    direction: "Increase" | "Decrease";
    quantity: number;
    reason: string;
    referenceNumber?: string | null;
    remarks?: string | null;
    saveAsDraft?: boolean;
  }
) {
  const scope = await resolveScopedLocations(ctx);
  const variant = await prisma.productVariant.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: input.productVariantId } },
    select: { id: true, sku: true, purchasePrice: true },
  });
  if (!variant) {
    throw new NotFoundError("Product variant not found in this company");
  }

  const isSuperAdmin = ctx.roleCodes.includes("COMPANY_SUPER_ADMIN");
  const isNegative = input.direction === "Decrease";
  const classifyAsDamaged = isNegative && input.reason.trim() === "Damaged Stock";
  const signedDelta = isNegative ? -Math.abs(input.quantity) : Math.abs(input.quantity);

  // Rule 2: Users cannot auto-approve their own negative stock adjustments (exception: COMPANY_SUPER_ADMIN)
  const shouldAutoPost =
    !input.saveAsDraft &&
    (isSuperAdmin || (!isNegative && ctx.permissions.has("inventory:approve")));

  const status = input.saveAsDraft
    ? "DRAFT"
    : shouldAutoPost
    ? "POSTED"
    : "PENDING_APPROVAL";

  return prisma.$transaction(async (tx) => {
    const loc = await resolveValidatedLocation(tx, ctx.tenantId, input);
    if (!isLocationAllowed(scope, loc.warehouseId, loc.storeId)) {
      throw new ForbiddenError("You do not have access to adjust stock at this location");
    }

    const bal = await getOrCreateStockBalance(
      tx,
      ctx.tenantId,
      variant.id,
      loc.warehouseId,
      loc.storeId
    );
    const available = Number(bal.availableQuantity);
    const onHand = Number(bal.onHandQuantity);
    const locked = Number(bal.reservedQuantity) + Number(bal.damagedQuantity);

    if (classifyAsDamaged && Math.abs(signedDelta) > available) {
      throw new BadRequestError(
        `Cannot classify ${Math.abs(signedDelta)} unit(s) as damaged; only ${available} available`
      );
    }
    if (!classifyAsDamaged && onHand + signedDelta < locked) {
      throw new BadRequestError(
        `Adjustment would reduce stock below locked reserved + damaged (${locked})`
      );
    }

    const adjNumber = await nextSequenceNumber(tx, ctx.tenantId, "STOCK_ADJUSTMENT", "ADJ-");
    const now = new Date();

    const doc = await tx.stockAdjustment.create({
      data: {
        tenantId: ctx.tenantId,
        adjustmentNumber: adjNumber,
        warehouseId: loc.warehouseId,
        storeId: loc.storeId,
        status,
        adjustmentReason: input.reason.trim(),
        referenceNumber: input.referenceNumber?.trim() || null,
        metadata: {
          direction: input.direction,
          classifyAsDamaged,
          remarks: input.remarks?.trim() || null,
        },
        requestedByUserId: ctx.userId,
        ...(status === "POSTED" ? { approvedByUserId: ctx.userId, postedAt: now } : {}),
      },
    });

    const line = await tx.stockAdjustmentLine.create({
      data: {
        tenantId: ctx.tenantId,
        stockAdjustmentId: doc.id,
        productVariantId: variant.id,
        quantityChange: signedDelta,
        unitCost: Number(variant.purchasePrice),
        reason: input.reason.trim(),
        remarks: input.remarks?.trim() || null,
      },
    });

    if (status === "POSTED") {
      await postAdjustmentDocumentTx(tx, ctx, {
        ...doc,
        lines: [line],
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: status === "POSTED" ? "STOCK_ADJUSTMENT_POSTED" : "STOCK_ADJUSTMENT_CREATED",
        module: "inventory",
        entityType: "StockAdjustment",
        entityId: doc.id,
        newValues: {
          adjustmentNumber: adjNumber,
          sku: variant.sku,
          quantityChange: signedDelta,
          status,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: doc.id,
      adjustmentNumber: doc.adjustmentNumber,
      status: doc.status,
      quantityChange: signedDelta,
      locationName: loc.name,
    };
  });
}

export async function updateDraftAdjustment(
  ctx: TenantRequestContext,
  adjustmentId: string,
  input: {
    quantityChange?: number;
    reason?: string;
    referenceNumber?: string | null;
    remarks?: string | null;
    submitForApproval?: boolean;
  }
) {
  const existing = await prisma.stockAdjustment.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: adjustmentId } },
    include: { lines: true },
  });
  if (!existing) {
    throw new NotFoundError("Stock adjustment not found");
  }
  if (existing.status !== "DRAFT" && existing.status !== "PENDING_APPROVAL") {
    throw new ConflictError(`Cannot edit adjustment in ${existing.status} status`);
  }

  return prisma.$transaction(async (tx) => {
    const nextReason = input.reason?.trim() ?? existing.adjustmentReason;
    const nextStatus = input.submitForApproval ? "PENDING_APPROVAL" : existing.status;

    const lockRes = await tx.stockAdjustment.updateMany({
      where: { id: adjustmentId, version: existing.version },
      data: {
        adjustmentReason: nextReason,
        ...(input.referenceNumber !== undefined
          ? { referenceNumber: input.referenceNumber?.trim() || null }
          : {}),
        status: nextStatus,
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) {
      throw new ConflictError("Concurrent update detected; please retry");
    }

    if (existing.lines[0] && (input.quantityChange !== undefined || input.remarks !== undefined || input.reason !== undefined)) {
      await tx.stockAdjustmentLine.update({
        where: { id: existing.lines[0].id },
        data: {
          ...(input.quantityChange !== undefined ? { quantityChange: input.quantityChange } : {}),
          reason: nextReason,
          ...(input.remarks !== undefined ? { remarks: input.remarks?.trim() || null } : {}),
        },
      });
    }

    return {
      id: adjustmentId,
      adjustmentNumber: existing.adjustmentNumber,
      status: nextStatus,
    };
  });
}

export async function approveStockAdjustment(
  ctx: TenantRequestContext,
  adjustmentId: string,
  decision: "APPROVED" | "REJECTED",
  remarks?: string
) {
  const existing = await prisma.stockAdjustment.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: adjustmentId } },
    include: { lines: true },
  });
  if (!existing) {
    throw new NotFoundError("Stock adjustment not found");
  }
  if (existing.status !== "PENDING_APPROVAL" && existing.status !== "DRAFT") {
    throw new ConflictError(`Stock adjustment is already ${existing.status}`);
  }

  const meta = (existing.metadata as Record<string, unknown> | null) ?? {};
  const isNegative =
    existing.lines.some((l) => Number(l.quantityChange) < 0) || Boolean(meta.classifyAsDamaged);

  // Rule 2: Users cannot approve their own negative stock adjustments (exception: COMPANY_SUPER_ADMIN)
  if (
    decision === "APPROVED" &&
    isNegative &&
    existing.requestedByUserId === ctx.userId &&
    !ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")
  ) {
    throw new ForbiddenError("You cannot approve your own negative stock adjustment");
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const nextStatus = decision === "APPROVED" ? "POSTED" : "REJECTED";
    const lockRes = await tx.stockAdjustment.updateMany({
      where: { id: adjustmentId, version: existing.version },
      data: {
        status: nextStatus,
        approvedByUserId: ctx.userId,
        ...(nextStatus === "POSTED" ? { postedAt: now } : {}),
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) {
      throw new ConflictError("Concurrent adjustment approval detected; please retry");
    }

    if (nextStatus === "POSTED") {
      await postAdjustmentDocumentTx(tx, ctx, existing);
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action:
          nextStatus === "POSTED"
            ? "STOCK_ADJUSTMENT_APPROVED_POSTED"
            : "STOCK_ADJUSTMENT_REJECTED",
        module: "inventory",
        entityType: "StockAdjustment",
        entityId: adjustmentId,
        newValues: {
          adjustmentNumber: existing.adjustmentNumber,
          status: nextStatus,
          remarks: remarks?.trim() || null,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: existing.id,
      adjustmentNumber: existing.adjustmentNumber,
      status: nextStatus,
    };
  });
}

// ============================================================================
// STOCK MOVEMENT LEDGER, REVERSAL & EXPORT
// ============================================================================

export async function listStockMovements(
  ctx: TenantRequestContext,
  filters: {
    q?: string;
    type?: string;
    locationId?: string;
    approvalStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const costAccess = resolveInventoryCostAccess(ctx);
  const scope = await resolveScopedLocations(ctx);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.StockMovementWhereInput = { tenantId: ctx.tenantId };
  if (!scope.isCompanyWide) {
    const orClauses: Prisma.StockMovementWhereInput[] = [];
    if (scope.warehouseIds.size > 0) {
      orClauses.push({ warehouseId: { in: Array.from(scope.warehouseIds) } });
    }
    if (scope.storeIds.size > 0) {
      orClauses.push({ storeId: { in: Array.from(scope.storeIds) } });
    }
    if (orClauses.length === 0) {
      return {
        items: [],
        pendingAdjustmentsCount: 0,
        fieldAccess: costAccess,
        pagination: { page, pageSize, total: 0, totalPages: 1 },
      };
    }
    where.OR = orClauses;
  }

  if (filters.locationId && filters.locationId !== "all") {
    where.AND = [
      { OR: [{ warehouseId: filters.locationId }, { storeId: filters.locationId }] },
    ];
  }

  if (filters.type && filters.type !== "all") {
    const normType = filters.type.trim().toUpperCase().replace(/\s+/g, "_");
    const typeAlias: Record<string, StockMovementType> = {
      RECEIPT: "RECEIPT",
      ISSUE: "ISSUE",
      TRANSFER_OUT: "TRANSFER_OUT",
      TRANSFER_IN: "TRANSFER_IN",
      ADJUSTMENT: "ADJUSTMENT_IN",
      ADJUSTMENT_IN: "ADJUSTMENT_IN",
      ADJUSTMENT_OUT: "ADJUSTMENT_OUT",
      DAMAGE: "DAMAGE",
      "DAMAGE_/_WRITE-OFF": "DAMAGE",
      RETURN_IN: "RETURN_IN",
      DISPATCH_OUT: "DISPATCH_OUT",
      POS_SALE_OUT: "POS_SALE_OUT",
    };
    if (typeAlias[normType]) {
      where.movementType = typeAlias[normType];
    }
  }

  if (filters.dateFrom || filters.dateTo) {
    const dateCond: Prisma.DateTimeFilter = {};
    if (filters.dateFrom) dateCond.gte = new Date(`${filters.dateFrom}T00:00:00.000Z`);
    if (filters.dateTo) dateCond.lte = new Date(`${filters.dateTo}T23:59:59.999Z`);
    where.occurredAt = dateCond;
  }

  const q = filters.q?.trim();
  if (q) {
    const qFilter: Prisma.StockMovementWhereInput = {
      OR: [
        { referenceNumber: { contains: q, mode: "insensitive" } },
        { reason: { contains: q, mode: "insensitive" } },
        { productVariant: { is: { sku: { contains: q, mode: "insensitive" } } } },
        {
          productVariant: {
            is: { product: { is: { productName: { contains: q, mode: "insensitive" } } } },
          },
        },
        { performedByUser: { is: { firstName: { contains: q, mode: "insensitive" } } } },
        { performedByUser: { is: { lastName: { contains: q, mode: "insensitive" } } } },
      ],
    };
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), qFilter];
  }

  const includePosted =
    !filters.approvalStatus ||
    filters.approvalStatus === "all" ||
    filters.approvalStatus.toLowerCase() === "approved";

  const [total, rows, pendingAdjustmentsCount] = await Promise.all([
    includePosted ? prisma.stockMovement.count({ where }) : Promise.resolve(0),
    includePosted
      ? prisma.stockMovement.findMany({
          where,
          orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            warehouse: { select: { id: true, warehouseName: true } },
            store: { select: { id: true, storeName: true } },
            performedByUser: { select: { id: true, firstName: true, lastName: true } },
            productVariant: {
              select: {
                id: true,
                sku: true,
                colour: true,
                size: true,
                product: { select: { id: true, productName: true, productCode: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
    prisma.stockAdjustment.count({
      where: { tenantId: ctx.tenantId, status: "PENDING_APPROVAL" },
    }),
  ]);

  const items = rows.map((m) => {
    const isOut =
      m.movementType === "ISSUE" ||
      m.movementType === "TRANSFER_OUT" ||
      m.movementType === "ADJUSTMENT_OUT" ||
      m.movementType === "DAMAGE" ||
      m.movementType === "DISPATCH_OUT" ||
      m.movementType === "POS_SALE_OUT";
    const qty = Number(m.quantity);
    const quantityDelta = isOut ? -qty : qty;

    return {
      id: m.id,
      movementType: m.movementType,
      sourceDocumentType: m.sourceDocumentType,
      sourceDocumentId: m.sourceDocumentId,
      referenceNumber: m.referenceNumber,
      productId: m.productVariant.product.id,
      productName: m.productVariant.product.productName,
      variantId: m.productVariant.id,
      sku: m.productVariant.sku,
      colour: m.productVariant.colour,
      size: m.productVariant.size,
      warehouseId: m.warehouseId,
      storeId: m.storeId,
      locationName: m.warehouse?.warehouseName ?? m.store?.storeName ?? "Location",
      quantity: qty,
      quantityDelta,
      quantityBefore: Number(m.quantityBefore),
      quantityAfter: Number(m.quantityAfter),
      ...(costAccess.canViewUnitCost && m.unitCost !== null
        ? { unitCost: Number(m.unitCost) }
        : {}),
      reason: m.reason,
      remarks: m.remarks,
      metadata: m.metadata,
      actorId: m.performedByUser.id,
      actorName: `${m.performedByUser.firstName} ${m.performedByUser.lastName}`.trim(),
      occurredAt: m.occurredAt,
      createdAt: m.createdAt,
      postedStatus: "Posted" as const,
    };
  });

  return {
    items,
    pendingAdjustmentsCount,
    fieldAccess: costAccess,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function listPendingAdjustmentsAndCounts(ctx: TenantRequestContext) {
  const [adjustments, counts] = await Promise.all([
    prisma.stockAdjustment.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: { in: ["DRAFT", "PENDING_APPROVAL", "REJECTED"] },
      },
      orderBy: { createdAt: "desc" },
      include: {
        warehouse: { select: { id: true, warehouseName: true } },
        store: { select: { id: true, storeName: true } },
        requestedByUser: { select: { id: true, firstName: true, lastName: true } },
        lines: {
          include: {
            productVariant: {
              select: {
                id: true,
                sku: true,
                colour: true,
                size: true,
                product: { select: { id: true, productName: true } },
              },
            },
          },
        },
      },
    }),
    prisma.stockCount.findMany({
      where: {
        tenantId: ctx.tenantId,
        status: { in: ["PENDING_APPROVAL", "SCHEDULED", "IN_PROGRESS"] },
      },
      orderBy: { createdAt: "desc" },
      include: {
        warehouse: { select: { id: true, warehouseName: true } },
        store: { select: { id: true, storeName: true } },
        createdByUser: { select: { id: true, firstName: true, lastName: true } },
        lines: {
          include: {
            productVariant: {
              select: {
                id: true,
                sku: true,
                product: { select: { id: true, productName: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  return { adjustments, counts };
}

export async function reversePostedMovement(
  ctx: TenantRequestContext,
  movementId: string,
  reason: string
) {
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new BadRequestError("Reversal reason is required");
  }

  const original = await prisma.stockMovement.findUnique({
    where: { id: movementId },
  });
  if (!original || original.tenantId !== ctx.tenantId) {
    throw new NotFoundError("Stock movement not found");
  }

  const origMeta = (original.metadata as Record<string, unknown> | null) ?? {};
  if (origMeta.reversedMovementId) {
    throw new ConflictError("A reversal movement cannot itself be reversed");
  }

  const alreadyReversed = await prisma.stockMovement.findFirst({
    where: {
      tenantId: ctx.tenantId,
      sourceDocumentType: "MOVEMENT_REVERSAL",
      sourceDocumentId: original.id,
    },
    select: { id: true },
  });
  if (alreadyReversed) {
    throw new ConflictError("This movement has already been reversed");
  }

  // Non-Super-Admin cannot reverse/self-approve a movement reversal if restricted, and reversal adjusts balance safely
  const wasOutgoing =
    original.movementType === "ISSUE" ||
    original.movementType === "TRANSFER_OUT" ||
    original.movementType === "ADJUSTMENT_OUT" ||
    original.movementType === "DAMAGE" ||
    original.movementType === "DISPATCH_OUT" ||
    original.movementType === "POS_SALE_OUT";

  const qty = Number(original.quantity);

  return prisma.$transaction(async (tx) => {
    const bal = await getOrCreateStockBalance(
      tx,
      ctx.tenantId,
      original.productVariantId,
      original.warehouseId,
      original.storeId
    );
    const beforeOnHand = Number(bal.onHandQuantity);
    const beforeReserved = Number(bal.reservedQuantity);
    const beforeDamaged = Number(bal.damagedQuantity);

    let nextOnHand = beforeOnHand;
    let nextDamaged = beforeDamaged;
    let reversalType: StockMovementType;

    if (original.movementType === "DAMAGE") {
      if (qty > beforeDamaged) {
        throw new BadRequestError("Cannot reverse damage beyond current damaged quantity");
      }
      nextDamaged = beforeDamaged - qty;
      reversalType = "ADJUSTMENT_IN";
    } else if (wasOutgoing) {
      nextOnHand = beforeOnHand + qty;
      reversalType = "ADJUSTMENT_IN";
    } else {
      nextOnHand = beforeOnHand - qty;
      if (nextOnHand < beforeReserved + beforeDamaged) {
        throw new BadRequestError(
          `Reversing this receipt would violate reserved + damaged stock (${beforeReserved + beforeDamaged})`
        );
      }
      reversalType = "ADJUSTMENT_OUT";
    }

    const nextAvailable = computeAvailable(nextOnHand, beforeReserved, nextDamaged);

    const lockRes = await tx.stockBalance.updateMany({
      where: { id: bal.id, version: bal.version },
      data: {
        onHandQuantity: nextOnHand,
        damagedQuantity: nextDamaged,
        availableQuantity: nextAvailable,
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) {
      throw new ConflictError("Concurrent stock update detected; please retry");
    }

    const rev = await tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: original.productVariantId,
        warehouseId: original.warehouseId,
        storeId: original.storeId,
        movementType: reversalType,
        quantity: qty,
        quantityBefore: beforeOnHand,
        quantityAfter: nextOnHand,
        unitCost: original.unitCost,
        sourceDocumentType: "MOVEMENT_REVERSAL",
        sourceDocumentId: original.id,
        referenceNumber: original.referenceNumber,
        reason: `Reversal: ${trimmedReason}`,
        remarks: `Offsetting reversal of movement ${original.id}`,
        metadata: {
          reversedMovementId: original.id,
          availableAfter: nextAvailable,
        },
        performedByUserId: ctx.userId,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_MOVEMENT_REVERSED",
        module: "inventory",
        entityType: "StockMovement",
        entityId: rev.id,
        oldValues: { originalMovementId: original.id, originalType: original.movementType },
        newValues: { reversalMovementId: rev.id, reason: trimmedReason, balanceAfter: nextOnHand },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      reversalMovementId: rev.id,
      originalMovementId: original.id,
      balanceAfter: nextOnHand,
      availableAfter: nextAvailable,
    };
  });
}

// ============================================================================
// INTER-WAREHOUSE & STORE TRANSFERS
// ============================================================================

export async function listStockTransfers(
  ctx: TenantRequestContext,
  filters: { q?: string; status?: string; locationId?: string; page?: number; pageSize?: number } = {}
) {
  const scope = await resolveScopedLocations(ctx);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.StockTransferWhereInput = { tenantId: ctx.tenantId };
  if (!scope.isCompanyWide) {
    const orClauses: Prisma.StockTransferWhereInput[] = [];
    if (scope.warehouseIds.size > 0) {
      const ids = Array.from(scope.warehouseIds);
      orClauses.push({ sourceWarehouseId: { in: ids } }, { destinationWarehouseId: { in: ids } });
    }
    if (scope.storeIds.size > 0) {
      const ids = Array.from(scope.storeIds);
      orClauses.push({ sourceStoreId: { in: ids } }, { destinationStoreId: { in: ids } });
    }
    if (orClauses.length === 0) {
      return { items: [], pagination: { page, pageSize, total: 0, totalPages: 1 } };
    }
    where.OR = orClauses;
  }

  if (filters.status && filters.status.toLowerCase() !== "all") {
    const norm = filters.status.trim().toUpperCase().replace(/\s+/g, "_");
    const statusMap: Record<string, StockTransferStatus> = {
      DRAFT: "DRAFT",
      REQUESTED: "REQUESTED",
      PENDING_APPROVAL: "REQUESTED",
      APPROVED: "APPROVED",
      IN_TRANSIT: "IN_TRANSIT",
      PARTIALLY_RECEIVED: "PARTIALLY_RECEIVED",
      RECEIVED: "RECEIVED",
      COMPLETED: "RECEIVED",
      CANCELLED: "CANCELLED",
    };
    if (statusMap[norm]) {
      where.status = statusMap[norm];
    }
  }

  if (filters.locationId && filters.locationId !== "all") {
    where.AND = [
      {
        OR: [
          { sourceWarehouseId: filters.locationId },
          { sourceStoreId: filters.locationId },
          { destinationWarehouseId: filters.locationId },
          { destinationStoreId: filters.locationId },
        ],
      },
    ];
  }

  const q = filters.q?.trim();
  if (q) {
    const qFilter: Prisma.StockTransferWhereInput = {
      OR: [
        { transferNumber: { contains: q, mode: "insensitive" } },
        { reason: { contains: q, mode: "insensitive" } },
        { sourceWarehouse: { is: { warehouseName: { contains: q, mode: "insensitive" } } } },
        { destinationWarehouse: { is: { warehouseName: { contains: q, mode: "insensitive" } } } },
        { sourceStore: { is: { storeName: { contains: q, mode: "insensitive" } } } },
        { destinationStore: { is: { storeName: { contains: q, mode: "insensitive" } } } },
        { lines: { some: { productVariant: { is: { sku: { contains: q, mode: "insensitive" } } } } } },
      ],
    };
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), qFilter];
  }

  const [total, rows] = await Promise.all([
    prisma.stockTransfer.count({ where }),
    prisma.stockTransfer.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        sourceWarehouse: { select: { id: true, warehouseName: true } },
        destinationWarehouse: { select: { id: true, warehouseName: true } },
        sourceStore: { select: { id: true, storeName: true } },
        destinationStore: { select: { id: true, storeName: true } },
        requestedByUser: { select: { id: true, firstName: true, lastName: true } },
        approvedByUser: { select: { id: true, firstName: true, lastName: true } },
        lines: {
          include: {
            productVariant: {
              select: {
                id: true,
                sku: true,
                colour: true,
                size: true,
                product: { select: { id: true, productName: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const items = rows.map((t) => ({
    id: t.id,
    transferNumber: t.transferNumber,
    status: t.status,
    sourceLocationId: t.sourceWarehouseId ?? t.sourceStoreId ?? "",
    sourceLocationName:
      t.sourceWarehouse?.warehouseName ?? t.sourceStore?.storeName ?? "Source",
    destinationLocationId: t.destinationWarehouseId ?? t.destinationStoreId ?? "",
    destinationLocationName:
      t.destinationWarehouse?.warehouseName ?? t.destinationStore?.storeName ?? "Destination",
    transferDate: t.transferDate,
    expectedArrivalDate: t.expectedArrivalDate,
    dispatchMode: t.dispatchMode,
    customDispatchMode: t.customDispatchMode,
    carrierName: t.carrierName,
    carrierRef: t.carrierRef,
    driverName: t.driverName,
    driverPhone: t.driverPhone,
    reason: t.reason,
    remarks: t.remarks,
    receiptRemarks: t.receiptRemarks,
    requestedByUserId: t.requestedByUser.id,
    requestedByName: `${t.requestedByUser.firstName} ${t.requestedByUser.lastName}`.trim(),
    approvedByUserId: t.approvedByUser?.id ?? null,
    approvedByName: t.approvedByUser
      ? `${t.approvedByUser.firstName} ${t.approvedByUser.lastName}`.trim()
      : null,
    dispatchedAt: t.dispatchedAt,
    receivedAt: t.receivedAt,
    createdAt: t.createdAt,
    items: t.lines.map((l) => ({
      id: l.id,
      productVariantId: l.productVariant.id,
      sku: l.productVariant.sku,
      productId: l.productVariant.product.id,
      productName: l.productVariant.product.productName,
      colour: l.productVariant.colour,
      size: l.productVariant.size,
      requestedQuantity: Number(l.requestedQuantity),
      dispatchedQuantity: Number(l.dispatchedQuantity),
      receivedQuantity: Number(l.receivedQuantity),
      rejectedQuantity: Number(l.rejectedQuantity),
    })),
  }));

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

export async function createStockTransfer(
  ctx: TenantRequestContext,
  input: {
    sourceWarehouseId?: string | null;
    sourceStoreId?: string | null;
    destinationWarehouseId?: string | null;
    destinationStoreId?: string | null;
    transferDate?: string;
    expectedArrivalDate?: string | null;
    dispatchMode?: DispatchMode | null;
    customDispatchMode?: string | null;
    carrierName?: string | null;
    carrierRef?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    reason?: string;
    remarks?: string | null;
    requiresApproval?: boolean;
    saveAsDraft?: boolean;
    completeImmediately?: boolean;
    items: Array<{ productVariantId: string; quantity: number }>;
  }
) {
  const scope = await resolveScopedLocations(ctx);
  if (input.items.length === 0) {
    throw new BadRequestError("Add at least one SKU variant to the transfer");
  }

  const seenVars = new Set<string>();
  for (const item of input.items) {
    if (seenVars.has(item.productVariantId)) {
      throw new BadRequestError("Duplicate variant in transfer lines");
    }
    seenVars.add(item.productVariantId);
  }

  const variants = await prisma.productVariant.findMany({
    where: { tenantId: ctx.tenantId, id: { in: Array.from(seenVars) } },
    select: { id: true, sku: true, purchasePrice: true },
  });
  if (variants.length !== seenVars.size) {
    throw new BadRequestError("One or more variants do not belong to this company");
  }
  const variantMap = new Map(variants.map((v) => [v.id, v]));

  return prisma.$transaction(async (tx) => {
    const src = await resolveValidatedLocation(tx, ctx.tenantId, {
      warehouseId: input.sourceWarehouseId,
      storeId: input.sourceStoreId,
    });
    const dst = await resolveValidatedLocation(tx, ctx.tenantId, {
      warehouseId: input.destinationWarehouseId,
      storeId: input.destinationStoreId,
    });

    if (
      src.warehouseId === dst.warehouseId &&
      src.storeId === dst.storeId
    ) {
      throw new BadRequestError("Source and destination locations must be different");
    }

    if (!isLocationAllowed(scope, src.warehouseId, src.storeId)) {
      throw new ForbiddenError("You do not have access to create transfers from this source location");
    }

    // Validate available stock at source
    const sourceBalances = new Map<
      string,
      { id: string; onHandQuantity: unknown; availableQuantity: unknown; reservedQuantity: unknown; damagedQuantity: unknown; version: number }
    >();
    for (const item of input.items) {
      const bal = await tx.stockBalance.findFirst({
        where: {
          tenantId: ctx.tenantId,
          productVariantId: item.productVariantId,
          warehouseId: src.warehouseId,
          storeId: src.storeId,
        },
        select: {
          id: true,
          onHandQuantity: true,
          availableQuantity: true,
          reservedQuantity: true,
          damagedQuantity: true,
          version: true,
        },
      });
      const available = bal ? Number(bal.availableQuantity) : 0;
      if (!bal || item.quantity > available) {
        const sku = variantMap.get(item.productVariantId)?.sku ?? item.productVariantId;
        throw new BadRequestError(
          `SKU ${sku}: requested ${item.quantity} exceeds available stock (${available}) at ${src.name}`
        );
      }
      sourceBalances.set(item.productVariantId, bal);
    }

    const now = new Date();
    const isDirectComplete = Boolean(input.completeImmediately) && !input.saveAsDraft;
    const isSuperAdmin = ctx.roleCodes.includes("COMPANY_SUPER_ADMIN");
    const needsApproval = input.requiresApproval ?? true;

    // Rule 2: Non-Super-Admin cannot auto-approve their own transfer when approval is required
    let status: StockTransferStatus = "DRAFT";
    if (isDirectComplete) {
      status = "RECEIVED";
    } else if (!input.saveAsDraft) {
      status = !needsApproval && (isSuperAdmin || ctx.permissions.has("inventory:approve"))
        ? "APPROVED"
        : "REQUESTED";
    }

    const transferNumber = await nextSequenceNumber(
      tx,
      ctx.tenantId,
      "STOCK_TRANSFER",
      "TRF-"
    );

    const created = await tx.stockTransfer.create({
      data: {
        tenantId: ctx.tenantId,
        transferNumber,
        sourceWarehouseId: src.warehouseId,
        sourceStoreId: src.storeId,
        destinationWarehouseId: dst.warehouseId,
        destinationStoreId: dst.storeId,
        status,
        transferDate: input.transferDate ? new Date(input.transferDate) : now,
        expectedArrivalDate: input.expectedArrivalDate ? new Date(input.expectedArrivalDate) : null,
        dispatchMode: input.dispatchMode ?? null,
        customDispatchMode: input.customDispatchMode?.trim() || null,
        carrierName: input.carrierName?.trim() || null,
        carrierRef: input.carrierRef?.trim() || null,
        driverName: input.driverName?.trim() || null,
        driverPhone: input.driverPhone?.trim() || null,
        reason: input.reason?.trim() || "Store Replenishment",
        remarks: input.remarks?.trim() || null,
        requestedByUserId: ctx.userId,
        ...(status === "APPROVED" || isDirectComplete ? { approvedByUserId: ctx.userId } : {}),
        ...(isDirectComplete
          ? {
              dispatchedByUserId: ctx.userId,
              dispatchedAt: now,
              receivedAt: now,
            }
          : {}),
      },
    });

    await tx.stockTransferLine.createMany({
      data: input.items.map((i) => ({
        tenantId: ctx.tenantId,
        stockTransferId: created.id,
        productVariantId: i.productVariantId,
        requestedQuantity: i.quantity,
        ...(isDirectComplete
          ? { dispatchedQuantity: i.quantity, receivedQuantity: i.quantity }
          : {}),
      })),
    });

    if (isDirectComplete) {
      for (const item of input.items) {
        const variant = variantMap.get(item.productVariantId)!;
        const unitCost = Number(variant.purchasePrice);
        const srcBal = sourceBalances.get(item.productVariantId)!;
        const srcBeforeOnHand = Number(srcBal.onHandQuantity);
        const srcAfterOnHand = srcBeforeOnHand - item.quantity;
        const srcAfterAvail = computeAvailable(
          srcAfterOnHand,
          Number(srcBal.reservedQuantity),
          Number(srcBal.damagedQuantity)
        );

        const srcLock = await tx.stockBalance.updateMany({
          where: { id: srcBal.id, version: srcBal.version },
          data: {
            onHandQuantity: srcAfterOnHand,
            availableQuantity: srcAfterAvail,
            version: { increment: 1 },
          },
        });
        if (srcLock.count === 0) {
          throw new ConflictError("Concurrent stock update detected; please retry");
        }

        await tx.stockMovement.create({
          data: {
            tenantId: ctx.tenantId,
            productVariantId: item.productVariantId,
            warehouseId: src.warehouseId,
            storeId: src.storeId,
            movementType: "TRANSFER_OUT",
            quantity: item.quantity,
            quantityBefore: srcBeforeOnHand,
            quantityAfter: srcAfterOnHand,
            unitCost,
            sourceDocumentType: "STOCK_TRANSFER",
            sourceDocumentId: created.id,
            referenceNumber: created.transferNumber,
            reason: created.reason ?? "Stock Transfer Out",
            remarks: created.remarks,
            metadata: { transferNumber: created.transferNumber, availableAfter: srcAfterAvail },
            performedByUserId: ctx.userId,
            occurredAt: now,
          },
        });

        const dstBal = await getOrCreateStockBalance(
          tx,
          ctx.tenantId,
          item.productVariantId,
          dst.warehouseId,
          dst.storeId
        );
        const dstBeforeOnHand = Number(dstBal.onHandQuantity);
        const dstAfterOnHand = dstBeforeOnHand + item.quantity;
        const dstAfterAvail = computeAvailable(
          dstAfterOnHand,
          Number(dstBal.reservedQuantity),
          Number(dstBal.damagedQuantity)
        );

        const dstLock = await tx.stockBalance.updateMany({
          where: { id: dstBal.id, version: dstBal.version },
          data: {
            onHandQuantity: dstAfterOnHand,
            availableQuantity: dstAfterAvail,
            version: { increment: 1 },
          },
        });
        if (dstLock.count === 0) {
          throw new ConflictError("Concurrent stock update detected; please retry");
        }

        await tx.stockMovement.create({
          data: {
            tenantId: ctx.tenantId,
            productVariantId: item.productVariantId,
            warehouseId: dst.warehouseId,
            storeId: dst.storeId,
            movementType: "TRANSFER_IN",
            quantity: item.quantity,
            quantityBefore: dstBeforeOnHand,
            quantityAfter: dstAfterOnHand,
            unitCost,
            sourceDocumentType: "STOCK_TRANSFER",
            sourceDocumentId: created.id,
            referenceNumber: created.transferNumber,
            reason: created.reason ?? "Stock Transfer Receipt",
            remarks: created.remarks,
            metadata: { transferNumber: created.transferNumber, availableAfter: dstAfterAvail },
            performedByUserId: ctx.userId,
            occurredAt: now,
          },
        });
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_TRANSFER_CREATED",
        module: "inventory",
        entityType: "StockTransfer",
        entityId: created.id,
        newValues: {
          transferNumber,
          source: src.name,
          destination: dst.name,
          status,
          itemsCount: input.items.length,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: created.id,
      transferNumber: created.transferNumber,
      status: created.status,
      sourceLocationName: src.name,
      destinationLocationName: dst.name,
    };
  });
}

export async function submitStockTransfer(ctx: TenantRequestContext, transferId: string) {
  const trf = await prisma.stockTransfer.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: transferId } },
  });
  if (!trf) throw new NotFoundError("Stock transfer not found");
  if (trf.status !== "DRAFT") {
    throw new ConflictError(`Only DRAFT transfers can be submitted (current: ${trf.status})`);
  }

  return prisma.$transaction(async (tx) => {
    const lockRes = await tx.stockTransfer.updateMany({
      where: { id: transferId, version: trf.version },
      data: { status: "REQUESTED", version: { increment: 1 } },
    });
    if (lockRes.count === 0) throw new ConflictError("Concurrent update detected; please retry");

    return { id: trf.id, transferNumber: trf.transferNumber, status: "REQUESTED" as const };
  });
}

export async function approveStockTransfer(ctx: TenantRequestContext, transferId: string) {
  const trf = await prisma.stockTransfer.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: transferId } },
  });
  if (!trf) throw new NotFoundError("Stock transfer not found");
  if (trf.status !== "REQUESTED") {
    throw new ConflictError(`Transfer must be REQUESTED to approve (current: ${trf.status})`);
  }

  // Rule 2: Users cannot approve their own stock transfers (exception: COMPANY_SUPER_ADMIN)
  if (
    trf.requestedByUserId === ctx.userId &&
    !ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")
  ) {
    throw new ForbiddenError("You cannot approve your own stock transfer request");
  }

  return prisma.$transaction(async (tx) => {
    const lockRes = await tx.stockTransfer.updateMany({
      where: { id: transferId, version: trf.version },
      data: {
        status: "APPROVED",
        approvedByUserId: ctx.userId,
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) throw new ConflictError("Concurrent approval detected; please retry");

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_TRANSFER_APPROVED",
        module: "inventory",
        entityType: "StockTransfer",
        entityId: trf.id,
        newValues: { transferNumber: trf.transferNumber, status: "APPROVED" },
        ipAddress: ctx.ipAddress,
      },
    });

    return { id: trf.id, transferNumber: trf.transferNumber, status: "APPROVED" as const };
  });
}

export async function dispatchStockTransfer(
  ctx: TenantRequestContext,
  transferId: string,
  transportOrCarrierRef?:
    | string
    | null
    | {
        dispatchMode?: DispatchMode | null;
        customDispatchMode?: string | null;
        carrierName?: string | null;
        carrierRef?: string | null;
        driverName?: string | null;
        driverPhone?: string | null;
      }
) {
  const scope = await resolveScopedLocations(ctx);
  const transport =
    typeof transportOrCarrierRef === "string" || transportOrCarrierRef == null
      ? { carrierRef: transportOrCarrierRef }
      : transportOrCarrierRef;
  const trf = await prisma.stockTransfer.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: transferId } },
    include: {
      lines: {
        include: { productVariant: { select: { id: true, sku: true, purchasePrice: true } } },
      },
    },
  });
  if (!trf) throw new NotFoundError("Stock transfer not found");
  if (trf.status !== "APPROVED") {
    throw new ConflictError(`Transfer must be APPROVED to dispatch (current: ${trf.status})`);
  }
  if (!isLocationAllowed(scope, trf.sourceWarehouseId, trf.sourceStoreId)) {
    throw new ForbiddenError("You are not authorized to dispatch from the source location");
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const lockRes = await tx.stockTransfer.updateMany({
      where: { id: transferId, version: trf.version },
      data: {
        status: "IN_TRANSIT",
        dispatchedAt: now,
        dispatchedByUserId: ctx.userId,
        ...(transport.dispatchMode !== undefined ? { dispatchMode: transport.dispatchMode } : {}),
        ...(transport.customDispatchMode !== undefined
          ? { customDispatchMode: transport.customDispatchMode?.trim() || null }
          : {}),
        ...(transport.carrierName !== undefined
          ? { carrierName: transport.carrierName?.trim() || null }
          : {}),
        ...(transport.carrierRef !== undefined
          ? { carrierRef: transport.carrierRef?.trim() || null }
          : {}),
        ...(transport.driverName !== undefined
          ? { driverName: transport.driverName?.trim() || null }
          : {}),
        ...(transport.driverPhone !== undefined
          ? { driverPhone: transport.driverPhone?.trim() || null }
          : {}),
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) throw new ConflictError("Concurrent dispatch detected; please retry");

    for (const line of trf.lines) {
      const qty = Number(line.requestedQuantity);
      const srcBal = await tx.stockBalance.findFirst({
        where: {
          tenantId: ctx.tenantId,
          productVariantId: line.productVariantId,
          warehouseId: trf.sourceWarehouseId,
          storeId: trf.sourceStoreId,
        },
      });
      const beforeOnHand = srcBal ? Number(srcBal.onHandQuantity) : 0;
      const beforeAvailable = srcBal ? Number(srcBal.availableQuantity) : 0;
      if (!srcBal || qty > beforeAvailable) {
        throw new BadRequestError(
          `Insufficient available stock for ${line.productVariant.sku} at source location (${beforeAvailable} available)`
        );
      }

      const nextOnHand = beforeOnHand - qty;
      const nextAvailable = computeAvailable(
        nextOnHand,
        Number(srcBal.reservedQuantity),
        Number(srcBal.damagedQuantity)
      );

      const lockBal = await tx.stockBalance.updateMany({
        where: { id: srcBal.id, version: srcBal.version },
        data: {
          onHandQuantity: nextOnHand,
          availableQuantity: nextAvailable,
          version: { increment: 1 },
        },
      });
      if (lockBal.count === 0) throw new ConflictError("Concurrent stock update detected; please retry");

      await tx.stockTransferLine.update({
        where: { id: line.id },
        data: { dispatchedQuantity: qty },
      });

      await tx.stockMovement.create({
        data: {
          tenantId: ctx.tenantId,
          productVariantId: line.productVariantId,
          warehouseId: trf.sourceWarehouseId,
          storeId: trf.sourceStoreId,
          movementType: "TRANSFER_OUT",
          quantity: qty,
          quantityBefore: beforeOnHand,
          quantityAfter: nextOnHand,
          unitCost: Number(line.productVariant.purchasePrice),
          sourceDocumentType: "STOCK_TRANSFER",
          sourceDocumentId: trf.id,
          referenceNumber: trf.transferNumber,
          reason: trf.reason ?? "Stock Transfer Out",
          remarks: transport.carrierRef?.trim()
            ? `Carrier: ${transport.carrierRef.trim()}`
            : trf.remarks,
          metadata: { transferNumber: trf.transferNumber, availableAfter: nextAvailable },
          performedByUserId: ctx.userId,
          occurredAt: now,
        },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_TRANSFER_DISPATCHED",
        module: "inventory",
        entityType: "StockTransfer",
        entityId: trf.id,
        newValues: {
          transferNumber: trf.transferNumber,
          status: "IN_TRANSIT",
          carrierRef: transport.carrierRef ?? null,
        },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: trf.id,
      transferNumber: trf.transferNumber,
      status: "IN_TRANSIT" as const,
      dispatchedAt: now,
    };
  });
}

export async function receiveStockTransfer(
  ctx: TenantRequestContext,
  transferId: string,
  input: {
    receiptRemarks?: string | null;
    items: Array<{
      productVariantId: string;
      receivedQuantity: number;
      rejectedQuantity?: number;
    }>;
  }
) {
  const scope = await resolveScopedLocations(ctx);
  const trf = await prisma.stockTransfer.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: transferId } },
    include: {
      lines: {
        include: { productVariant: { select: { id: true, sku: true, purchasePrice: true } } },
      },
    },
  });
  if (!trf) throw new NotFoundError("Stock transfer not found");
  if (trf.status !== "IN_TRANSIT" && trf.status !== "PARTIALLY_RECEIVED") {
    throw new ConflictError(`Transfer cannot be received in ${trf.status} status`);
  }
  if (!isLocationAllowed(scope, trf.destinationWarehouseId, trf.destinationStoreId)) {
    throw new ForbiddenError("You are not authorized to receive at the destination location");
  }

  const lineByVarId = new Map(trf.lines.map((l) => [l.productVariantId, l]));
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    for (const item of input.items) {
      const line = lineByVarId.get(item.productVariantId);
      if (!line) {
        throw new BadRequestError("Received item does not belong to this transfer");
      }
      const addRec = item.receivedQuantity;
      const addRej = item.rejectedQuantity ?? 0;
      const prevRec = Number(line.receivedQuantity);
      const prevRej = Number(line.rejectedQuantity);
      const dispatched = Number(line.dispatchedQuantity);

      if (prevRec + prevRej + addRec + addRej > dispatched) {
        throw new BadRequestError(
          `SKU ${line.productVariant.sku}: cumulative received + rejected (${prevRec + prevRej + addRec + addRej}) exceeds dispatched quantity (${dispatched})`
        );
      }

      await tx.stockTransferLine.update({
        where: { id: line.id },
        data: {
          receivedQuantity: prevRec + addRec,
          rejectedQuantity: prevRej + addRej,
        },
      });

      if (addRec > 0) {
        const dstBal = await getOrCreateStockBalance(
          tx,
          ctx.tenantId,
          line.productVariantId,
          trf.destinationWarehouseId,
          trf.destinationStoreId
        );
        const beforeOnHand = Number(dstBal.onHandQuantity);
        const afterOnHand = beforeOnHand + addRec;
        const afterAvailable = computeAvailable(
          afterOnHand,
          Number(dstBal.reservedQuantity),
          Number(dstBal.damagedQuantity)
        );

        const lockBal = await tx.stockBalance.updateMany({
          where: { id: dstBal.id, version: dstBal.version },
          data: {
            onHandQuantity: afterOnHand,
            availableQuantity: afterAvailable,
            version: { increment: 1 },
          },
        });
        if (lockBal.count === 0) throw new ConflictError("Concurrent stock update detected; please retry");

        await tx.stockMovement.create({
          data: {
            tenantId: ctx.tenantId,
            productVariantId: line.productVariantId,
            warehouseId: trf.destinationWarehouseId,
            storeId: trf.destinationStoreId,
            movementType: "TRANSFER_IN",
            quantity: addRec,
            quantityBefore: beforeOnHand,
            quantityAfter: afterOnHand,
            unitCost: Number(line.productVariant.purchasePrice),
            sourceDocumentType: "STOCK_TRANSFER",
            sourceDocumentId: trf.id,
            referenceNumber: trf.transferNumber,
            reason: trf.reason ?? "Stock Transfer Receipt",
            remarks: input.receiptRemarks?.trim() || trf.remarks,
            metadata: { transferNumber: trf.transferNumber, availableAfter: afterAvailable },
            performedByUserId: ctx.userId,
            occurredAt: now,
          },
        });
      }
    }

    const updatedLines = await tx.stockTransferLine.findMany({
      where: { stockTransferId: trf.id },
      select: { dispatchedQuantity: true, receivedQuantity: true, rejectedQuantity: true },
    });

    const allResolved = updatedLines.every(
      (l) =>
        Number(l.receivedQuantity) + Number(l.rejectedQuantity) >= Number(l.dispatchedQuantity)
    );
    const nextStatus: StockTransferStatus = allResolved ? "RECEIVED" : "PARTIALLY_RECEIVED";

    const lockRes = await tx.stockTransfer.updateMany({
      where: { id: trf.id, version: trf.version },
      data: {
        status: nextStatus,
        ...(allResolved ? { receivedAt: now } : {}),
        ...(input.receiptRemarks !== undefined
          ? { receiptRemarks: input.receiptRemarks?.trim() || null }
          : {}),
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) throw new ConflictError("Concurrent transfer update detected; please retry");

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_TRANSFER_RECEIVED",
        module: "inventory",
        entityType: "StockTransfer",
        entityId: trf.id,
        newValues: { transferNumber: trf.transferNumber, status: nextStatus },
        ipAddress: ctx.ipAddress,
      },
    });

    return {
      id: trf.id,
      transferNumber: trf.transferNumber,
      status: nextStatus,
      receivedAt: allResolved ? now : null,
    };
  });
}

export async function cancelStockTransfer(
  ctx: TenantRequestContext,
  transferId: string,
  reason?: string
) {
  const trf = await prisma.stockTransfer.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: transferId } },
  });
  if (!trf) throw new NotFoundError("Stock transfer not found");
  if (
    trf.status === "IN_TRANSIT" ||
    trf.status === "PARTIALLY_RECEIVED" ||
    trf.status === "RECEIVED" ||
    trf.status === "CANCELLED"
  ) {
    throw new ConflictError(`Cannot cancel a transfer in ${trf.status} status`);
  }

  return prisma.$transaction(async (tx) => {
    const lockRes = await tx.stockTransfer.updateMany({
      where: { id: transferId, version: trf.version },
      data: {
        status: "CANCELLED",
        ...(reason?.trim() ? { remarks: reason.trim() } : {}),
        version: { increment: 1 },
      },
    });
    if (lockRes.count === 0) throw new ConflictError("Concurrent update detected; please retry");

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_TRANSFER_CANCELLED",
        module: "inventory",
        entityType: "StockTransfer",
        entityId: trf.id,
        newValues: { transferNumber: trf.transferNumber, reason: reason?.trim() || null },
        ipAddress: ctx.ipAddress,
      },
    });

    return { id: trf.id, transferNumber: trf.transferNumber, status: "CANCELLED" as const };
  });
}
