import type { Prisma } from "../../generated/prisma/client.js";
import type { QuotationStatus } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertNotSelfApproval,
  buildScopedWhere,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateOptionalTenantBranch,
} from "../crm/crmShared.js";

export interface QuotationLineInput {
  productId?: string;
  productVariantId?: string | null;
  description?: string;
  quantity: number;
  unitPrice?: number;
  discountPercentage?: number;
  taxRate?: number;
}

export interface CreateQuotationInput {
  customerId: string;
  branchId?: string | null;
  warehouseId?: string | null;
  storeId?: string | null;
  quotationDate?: string;
  validUntil: string;
  deliveryTimeline?: string | null;
  termsAndConditions?: string | null;
  notes?: string | null;
  submitForApproval?: boolean;
  lines: QuotationLineInput[];
}

export interface ListQuotationsFilters {
  q?: string;
  status?: QuotationStatus | "all";
  customerId?: string;
  page?: number;
  pageSize?: number;
}

export const quotationSelectFields = {
  id: true,
  tenantId: true,
  quotationNumber: true,
  customerId: true,
  branchId: true,
  warehouseId: true,
  storeId: true,
  createdByUserId: true,
  quotationDate: true,
  validUntil: true,
  subtotal: true,
  discountAmount: true,
  taxAmount: true,
  totalAmount: true,
  currency: true,
  deliveryTimeline: true,
  termsAndConditions: true,
  notes: true,
  status: true,
  approvedByUserId: true,
  approvedAt: true,
  acceptedAt: true,
  rejectedAt: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: {
      id: true,
      customerCode: true,
      businessName: true,
      contactPerson: true,
      phone: true,
    },
  },
  branch: { select: { id: true, branchName: true } },
  warehouse: { select: { id: true, warehouseName: true } },
  store: { select: { id: true, storeName: true } },
  createdByUser: { select: { id: true, firstName: true, lastName: true } },
  approvedByUser: { select: { id: true, firstName: true, lastName: true } },
  lines: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      productId: true,
      productVariantId: true,
      description: true,
      quantity: true,
      unitPrice: true,
      discountPercentage: true,
      discountAmount: true,
      taxRate: true,
      taxAmount: true,
      lineTotal: true,
      product: { select: { id: true, productCode: true, productName: true } },
      productVariant: {
        select: { id: true, sku: true, variantName: true, size: true, colour: true },
      },
    },
  },
  statusHistory: {
    orderBy: { changedAt: "desc" as const },
    select: {
      id: true,
      previousStatus: true,
      newStatus: true,
      changedByUserId: true,
      remarks: true,
      changedAt: true,
      changedByUser: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.QuotationSelect;

type SelectedQuotation = Prisma.QuotationGetPayload<{ select: typeof quotationSelectFields }>;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatQuotationResponse(q: SelectedQuotation) {
  return {
    id: q.id,
    tenantId: q.tenantId,
    quotationNumber: q.quotationNumber,
    customerId: q.customerId,
    customerName: q.customer.businessName,
    customerCode: q.customer.customerCode,
    customerContact: q.customer.contactPerson,
    customerPhone: q.customer.phone,
    branchId: q.branchId,
    branchName: q.branch?.branchName ?? null,
    warehouseId: q.warehouseId,
    warehouseName: q.warehouse?.warehouseName ?? null,
    storeId: q.storeId,
    storeName: q.store?.storeName ?? null,
    createdByUserId: q.createdByUserId,
    createdByName: `${q.createdByUser.firstName} ${q.createdByUser.lastName}`.trim(),
    quotationDate: toIsoDateString(q.quotationDate),
    validUntil: toIsoDateString(q.validUntil),
    subtotal: Number(q.subtotal),
    discountAmount: Number(q.discountAmount),
    taxAmount: Number(q.taxAmount),
    totalAmount: Number(q.totalAmount),
    currency: q.currency,
    deliveryTimeline: q.deliveryTimeline,
    termsAndConditions: q.termsAndConditions,
    notes: q.notes,
    status: q.status,
    approvedByUserId: q.approvedByUserId,
    approvedByName: q.approvedByUser
      ? `${q.approvedByUser.firstName} ${q.approvedByUser.lastName}`.trim()
      : null,
    approvedAt: q.approvedAt,
    acceptedAt: q.acceptedAt,
    rejectedAt: q.rejectedAt,
    version: q.version,
    lines: q.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productCode: l.product.productCode,
      productName: l.product.productName,
      productVariantId: l.productVariantId,
      sku: l.productVariant?.sku ?? null,
      variantName: l.productVariant?.variantName ?? null,
      description: l.description,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      discountPercentage: Number(l.discountPercentage),
      discountAmount: Number(l.discountAmount),
      taxRate: Number(l.taxRate),
      taxAmount: Number(l.taxAmount),
      lineTotal: Number(l.lineTotal),
    })),
    statusHistory: q.statusHistory.map((h) => ({
      id: h.id,
      previousStatus: h.previousStatus,
      newStatus: h.newStatus,
      changedByUserId: h.changedByUserId,
      changedByName: `${h.changedByUser.firstName} ${h.changedByUser.lastName}`.trim(),
      remarks: h.remarks,
      changedAt: h.changedAt,
    })),
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
}

async function resolveAndValidateLines(tenantId: string, lines: QuotationLineInput[]) {
  if (lines.length === 0) {
    throw new BadRequestError("At least one line item is required");
  }

  let subtotal = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let maxDiscountPct = 0;

  const resolvedLines: Array<{
    productId: string;
    productVariantId: string;
    description: string;
    quantity: number;
    unitPrice: number;
    discountPercentage: number;
    discountAmount: number;
    taxRate: number;
    taxAmount: number;
    lineTotal: number;
  }> = [];

  for (const line of lines) {
    let productId = line.productId;
    let productVariantId = line.productVariantId ?? undefined;
    let defaultPrice = line.unitPrice;
    let defaultDesc = line.description?.trim();

    if (productVariantId) {
      const variant = await prisma.productVariant.findUnique({
        where: { tenantId_id: { tenantId, id: productVariantId } },
        select: {
          id: true,
          productId: true,
          variantName: true,
          sellingPrice: true,
          product: { select: { productName: true } },
        },
      });
      if (!variant) {
        throw new BadRequestError("Referenced product variant does not belong to this tenant");
      }
      if (productId && productId !== variant.productId) {
        throw new BadRequestError("Variant does not belong to the specified product");
      }
      productId = variant.productId;
      if (defaultPrice === undefined) defaultPrice = Number(variant.sellingPrice);
      if (!defaultDesc) {
        defaultDesc = variant.variantName || variant.product.productName;
      }
    } else if (productId) {
      const variant = await prisma.productVariant.findFirst({
        where: { tenantId, productId, status: "ACTIVE" },
        select: {
          id: true,
          variantName: true,
          sellingPrice: true,
          product: { select: { productName: true } },
        },
      });
      if (!variant) {
        throw new BadRequestError(
          "Referenced product has no active sellable variant in this tenant"
        );
      }
      productVariantId = variant.id;
      if (defaultPrice === undefined) defaultPrice = Number(variant.sellingPrice);
      if (!defaultDesc) defaultDesc = variant.variantName || variant.product.productName;
    }

    if (!productId || !productVariantId || defaultPrice === undefined) {
      throw new BadRequestError("Each line item requires productVariantId (or productId) and unitPrice");
    }

    const gross = round2(line.quantity * defaultPrice);
    const discPct = line.discountPercentage ?? 0;
    const discAmt = round2((gross * discPct) / 100);
    const taxable = round2(gross - discAmt);
    const taxRate = line.taxRate ?? 0;
    const taxAmt = round2((taxable * taxRate) / 100);
    const lineTotal = round2(taxable + taxAmt);

    subtotal += gross;
    totalDiscount += discAmt;
    totalTax += taxAmt;
    if (discPct > maxDiscountPct) maxDiscountPct = discPct;

    resolvedLines.push({
      productId,
      productVariantId,
      description: defaultDesc || "Garment Item",
      quantity: line.quantity,
      unitPrice: defaultPrice,
      discountPercentage: discPct,
      discountAmount: discAmt,
      taxRate,
      taxAmount: taxAmt,
      lineTotal,
    });
  }

  return {
    resolvedLines,
    subtotal: round2(subtotal),
    discountAmount: round2(totalDiscount),
    taxAmount: round2(totalTax),
    totalAmount: round2(subtotal - totalDiscount + totalTax),
    maxDiscountPct,
  };
}

export async function createQuotation(
  actor: TenantRequestContext,
  input: CreateQuotationInput
) {
  const { tenantId } = actor;
  const customer = await prisma.customer.findUnique({
    where: { tenantId_id: { tenantId, id: input.customerId } },
    select: { id: true, branchId: true },
  });
  if (!customer) throw new BadRequestError("Referenced customer does not belong to this tenant");

  let branchId = input.branchId !== undefined ? input.branchId : customer.branchId;
  await validateOptionalTenantBranch(tenantId, branchId);
  if (!branchId) {
    const fallbackBranch = await prisma.branch.findFirst({
      where: { tenantId, status: "ACTIVE" },
      orderBy: [{ isHeadOffice: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    if (!fallbackBranch) {
      throw new BadRequestError("An active branch is required to issue a quotation");
    }
    branchId = fallbackBranch.id;
  }

  if (input.warehouseId) {
    const wh = await prisma.warehouse.findUnique({
      where: { tenantId_id: { tenantId, id: input.warehouseId } },
      select: { id: true },
    });
    if (!wh) throw new BadRequestError("Referenced warehouse does not belong to this tenant");
  }
  if (input.storeId) {
    const st = await prisma.store.findUnique({
      where: { tenantId_id: { tenantId, id: input.storeId } },
      select: { id: true },
    });
    if (!st) throw new BadRequestError("Referenced store does not belong to this tenant");
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const quotationDate = parseIsoDateOnly(input.quotationDate ?? todayIso, "quotationDate");
  const validUntil = parseIsoDateOnly(input.validUntil, "validUntil");
  if (validUntil < quotationDate) {
    throw new BadRequestError("validUntil cannot be earlier than quotationDate");
  }

  const calc = await resolveAndValidateLines(tenantId, input.lines);
  const [profile, settings] = await Promise.all([
    prisma.tenantProfile.findUnique({ where: { tenantId }, select: { currency: true } }),
    prisma.salesTargetSetting.findUnique({
      where: { tenantId },
      select: { quoteApprovalDiscountThreshold: true },
    }),
  ]);

  const threshold = settings ? Number(settings.quoteApprovalDiscountThreshold) : 5;
  const needsApproval =
    Boolean(input.submitForApproval) || calc.maxDiscountPct > threshold;
  const initialStatus: QuotationStatus = needsApproval ? "PENDING_APPROVAL" : "DRAFT";
  const resolvedBranchId = branchId;

  const created = await prisma.$transaction(async (tx) => {
    const quotationNumber = await nextTenantDocumentSequence(tx, tenantId, "QUOTATION", "QT-");

    const quote = await tx.quotation.create({
      data: {
        tenantId,
        quotationNumber,
        customerId: customer.id,
        branchId: resolvedBranchId,
        warehouseId: input.warehouseId ?? null,
        storeId: input.storeId ?? null,
        createdByUserId: actor.userId,
        quotationDate,
        validUntil,
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        taxAmount: calc.taxAmount,
        totalAmount: calc.totalAmount,
        currency: profile?.currency ?? "INR",
        deliveryTimeline: input.deliveryTimeline?.trim() || null,
        termsAndConditions: input.termsAndConditions?.trim() || null,
        notes: input.notes?.trim() || null,
        status: initialStatus,
      },
      select: { id: true },
    });

    await tx.quotationLine.createMany({
      data: calc.resolvedLines.map((l) => ({
        tenantId,
        quotationId: quote.id,
        productId: l.productId,
        productVariantId: l.productVariantId,
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPercentage: l.discountPercentage,
        discountAmount: l.discountAmount,
        taxRate: l.taxRate,
        taxAmount: l.taxAmount,
        lineTotal: l.lineTotal,
      })),
    });

    await tx.quotationStatusHistory.create({
      data: {
        tenantId,
        quotationId: quote.id,
        previousStatus: null,
        newStatus: initialStatus,
        changedByUserId: actor.userId,
        remarks: needsApproval
          ? `Pending discount approval (max line discount ${calc.maxDiscountPct}% > threshold ${threshold}%)`
          : "Quotation drafted",
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "QUOTATION_CREATED",
        module: "sales",
        entityType: "Quotation",
        entityId: quote.id,
        newValues: {
          quotationNumber,
          customerId: customer.id,
          totalAmount: calc.totalAmount,
          status: initialStatus,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.quotation.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: quote.id } },
      select: quotationSelectFields,
    });
  });

  return formatQuotationResponse(created);
}

export async function listQuotations(
  actor: TenantRequestContext,
  filters: ListQuotationsFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["quotations", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.QuotationWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.QuotationWhereInput),
    ...(filters.status && filters.status !== "all" ? { status: filters.status } : {}),
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(q
      ? {
          OR: [
            { quotationNumber: { contains: q, mode: "insensitive" } },
            { customer: { businessName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.quotation.findMany({
      where,
      orderBy: [{ quotationDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: quotationSelectFields,
    }),
    prisma.quotation.count({ where }),
  ]);

  return {
    items: items.map(formatQuotationResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getQuotationById(actor: TenantRequestContext, quotationId: string) {
  const scope = await resolveModuleScopeAccess(actor, "sales", ["quotations", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);
  const quote = await prisma.quotation.findFirst({
    where: {
      id: quotationId,
      tenantId: actor.tenantId,
      ...(scopeWhere as Prisma.QuotationWhereInput),
    },
    select: quotationSelectFields,
  });
  if (!quote) throw new NotFoundError("Quotation not found");
  return formatQuotationResponse(quote);
}

export async function updateQuotationStatus(
  actor: TenantRequestContext,
  quotationId: string,
  input: { status: QuotationStatus; remarks?: string | null; version?: number }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["quotations", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);

  const existing = await prisma.quotation.findFirst({
    where: {
      id: quotationId,
      tenantId,
      ...(scopeWhere as Prisma.QuotationWhereInput),
    },
    select: { id: true, status: true, version: true, createdByUserId: true },
  });
  if (!existing) throw new NotFoundError("Quotation not found");

  if (existing.status === "CONVERTED") {
    throw new BadRequestError("Converted quotation cannot change status");
  }
  if (input.version !== undefined && input.version !== existing.version) {
    throw new ConflictError("Quotation was modified by another request. Refresh and retry.");
  }

  if (existing.status === "PENDING_APPROVAL" && (input.status === "SENT" || input.status === "ACCEPTED" || input.status === "REJECTED")) {
    assertNotSelfApproval(actor, existing.createdByUserId, "quotation");
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.quotation.updateMany({
      where: { tenantId, id: quotationId, version: existing.version },
      data: {
        status: input.status,
        version: { increment: 1 },
        ...(existing.status === "PENDING_APPROVAL" && input.status !== "REJECTED"
          ? { approvedByUserId: actor.userId, approvedAt: now }
          : {}),
        ...(input.status === "ACCEPTED" ? { acceptedAt: now } : {}),
        ...(input.status === "REJECTED" ? { rejectedAt: now } : {}),
      },
    });
    if (res.count === 0) {
      throw new ConflictError("Quotation version conflict; please retry");
    }

    await tx.quotationStatusHistory.create({
      data: {
        tenantId,
        quotationId,
        previousStatus: existing.status,
        newStatus: input.status,
        changedByUserId: actor.userId,
        remarks: input.remarks?.trim() || null,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: `QUOTATION_${input.status}`,
        module: "sales",
        entityType: "Quotation",
        entityId: quotationId,
        newValues: { status: input.status, remarks: input.remarks ?? null } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.quotation.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: quotationId } },
      select: quotationSelectFields,
    });
  });

  return formatQuotationResponse(updated);
}
