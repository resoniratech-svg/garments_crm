import type { Prisma } from "../../generated/prisma/client.js";
import type { SalesOrderStatus } from "../../generated/prisma/enums.js";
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

export interface SalesOrderLineInput {
  productId?: string;
  productVariantId?: string | null;
  description?: string;
  orderedQuantity: number;
  unitPrice?: number;
  discountAmount?: number;
  taxAmount?: number;
}

export interface CreateSalesOrderInput {
  customerId: string;
  branchId?: string | null;
  warehouseId?: string | null;
  storeId?: string | null;
  orderDate?: string;
  expectedDeliveryDate?: string | null;
  paymentTerms?: string | null;
  confirmImmediately?: boolean;
  lines: SalesOrderLineInput[];
}

export interface ListSalesOrdersFilters {
  q?: string;
  status?: SalesOrderStatus | "all";
  customerId?: string;
  page?: number;
  pageSize?: number;
}

export const salesOrderSelectFields = {
  id: true,
  tenantId: true,
  orderNumber: true,
  quotationId: true,
  customerId: true,
  branchId: true,
  warehouseId: true,
  storeId: true,
  createdByUserId: true,
  orderDate: true,
  expectedDeliveryDate: true,
  paymentTerms: true,
  subtotal: true,
  discountAmount: true,
  taxAmount: true,
  totalAmount: true,
  currency: true,
  status: true,
  approvedByUserId: true,
  approvedAt: true,
  cancellationReason: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: { id: true, customerCode: true, businessName: true, phone: true },
  },
  quotation: { select: { id: true, quotationNumber: true } },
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
      orderedQuantity: true,
      fulfilledQuantity: true,
      unitPrice: true,
      discountAmount: true,
      taxAmount: true,
      lineTotal: true,
      product: { select: { id: true, productCode: true, productName: true } },
      productVariant: { select: { id: true, sku: true, variantName: true } },
    },
  },
  stockReservations: {
    select: {
      id: true,
      productVariantId: true,
      warehouseId: true,
      storeId: true,
      reservedQuantity: true,
      status: true,
      reservedAt: true,
      releasedAt: true,
    },
  },
  invoices: {
    where: { status: { notIn: ["CANCELLED", "VOID"] } },
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: { id: true, invoiceNumber: true, status: true },
  },
} satisfies Prisma.SalesOrderSelect;

type SelectedOrder = Prisma.SalesOrderGetPayload<{ select: typeof salesOrderSelectFields }>;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatSalesOrderResponse(o: SelectedOrder) {
  return {
    id: o.id,
    tenantId: o.tenantId,
    orderNumber: o.orderNumber,
    quotationId: o.quotationId,
    quotationNumber: o.quotation?.quotationNumber ?? null,
    customerId: o.customerId,
    customerName: o.customer.businessName,
    customerCode: o.customer.customerCode,
    customerPhone: o.customer.phone,
    branchId: o.branchId,
    branchName: o.branch?.branchName ?? null,
    warehouseId: o.warehouseId,
    warehouseName: o.warehouse?.warehouseName ?? null,
    storeId: o.storeId,
    storeName: o.store?.storeName ?? null,
    createdByUserId: o.createdByUserId,
    createdByName: `${o.createdByUser.firstName} ${o.createdByUser.lastName}`.trim(),
    orderDate: toIsoDateString(o.orderDate),
    expectedDeliveryDate: o.expectedDeliveryDate
      ? toIsoDateString(o.expectedDeliveryDate)
      : null,
    paymentTerms: o.paymentTerms,
    subtotal: Number(o.subtotal),
    discountAmount: Number(o.discountAmount),
    taxAmount: Number(o.taxAmount),
    totalAmount: Number(o.totalAmount),
    currency: o.currency,
    status: o.status,
    approvedByUserId: o.approvedByUserId,
    approvedByName: o.approvedByUser
      ? `${o.approvedByUser.firstName} ${o.approvedByUser.lastName}`.trim()
      : null,
    approvedAt: o.approvedAt,
    cancellationReason: o.cancellationReason,
    version: o.version,
    invoicedId: o.invoices[0]?.id ?? null,
    invoiceNumber: o.invoices[0]?.invoiceNumber ?? null,
    invoiceStatus: o.invoices[0]?.status ?? null,
    lines: o.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productCode: l.product.productCode,
      productName: l.product.productName,
      productVariantId: l.productVariantId,
      sku: l.productVariant?.sku ?? null,
      variantName: l.productVariant?.variantName ?? null,
      description: l.description,
      orderedQuantity: Number(l.orderedQuantity),
      fulfilledQuantity: Number(l.fulfilledQuantity),
      unitPrice: Number(l.unitPrice),
      discountAmount: Number(l.discountAmount),
      taxAmount: Number(l.taxAmount),
      lineTotal: Number(l.lineTotal),
    })),
    stockReservations: o.stockReservations.map((r) => ({
      id: r.id,
      productVariantId: r.productVariantId,
      warehouseId: r.warehouseId,
      storeId: r.storeId,
      reservedQuantity: Number(r.reservedQuantity),
      status: r.status,
      reservedAt: r.reservedAt,
      releasedAt: r.releasedAt,
    })),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

async function reserveOrderStockTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actorUserId: string,
  order: {
    id: string;
    warehouseId: string | null;
    storeId: string | null;
    lines: Array<{ productVariantId: string | null; orderedQuantity: Prisma.Decimal }>;
  }
) {
  for (const line of order.lines) {
    if (!line.productVariantId) continue;
    const qty = Number(line.orderedQuantity);
    if (qty <= 0) continue;

    const balance = await tx.stockBalance.findFirst({
      where: {
        tenantId,
        productVariantId: line.productVariantId,
        ...(order.warehouseId ? { warehouseId: order.warehouseId } : {}),
        ...(order.storeId && !order.warehouseId ? { storeId: order.storeId } : {}),
        availableQuantity: { gte: qty },
      },
      orderBy: { availableQuantity: "desc" },
    });

    if (!balance) {
      throw new BadRequestError(
        `Insufficient available stock to reserve variant ${line.productVariantId}`
      );
    }

    const updatedBal = await tx.stockBalance.updateMany({
      where: {
        tenantId,
        id: balance.id,
        version: balance.version,
        availableQuantity: { gte: qty },
      },
      data: {
        reservedQuantity: { increment: qty },
        availableQuantity: { decrement: qty },
        version: { increment: 1 },
      },
    });
    if (updatedBal.count === 0) {
      throw new ConflictError("Concurrent stock update detected; please retry confirmation");
    }

    await tx.stockReservation.create({
      data: {
        tenantId,
        productVariantId: line.productVariantId,
        warehouseId: balance.warehouseId,
        storeId: balance.storeId,
        salesOrderId: order.id,
        reservedQuantity: qty,
        status: "ACTIVE",
        reservedByUserId: actorUserId,
      },
    });
  }
}

export async function createSalesOrder(
  actor: TenantRequestContext,
  input: CreateSalesOrderInput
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
      throw new BadRequestError("An active branch is required to create a sales order");
    }
    branchId = fallbackBranch.id;
  }
  const resolvedBranchId = branchId;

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
  if (input.lines.length === 0) {
    throw new BadRequestError("At least one order line is required");
  }

  let subtotal = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  const resolvedLines: Array<{
    productId: string;
    productVariantId: string;
    description: string;
    orderedQuantity: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
  }> = [];

  for (const l of input.lines) {
    let productId = l.productId;
    let productVariantId = l.productVariantId ?? undefined;
    let unitPrice = l.unitPrice;
    let description = l.description?.trim();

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
      productId = variant.productId;
      if (unitPrice === undefined) unitPrice = Number(variant.sellingPrice);
      if (!description) description = variant.variantName || variant.product.productName;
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
      if (unitPrice === undefined) unitPrice = Number(variant.sellingPrice);
      if (!description) description = variant.variantName || variant.product.productName;
    }

    if (!productId || !productVariantId || unitPrice === undefined) {
      throw new BadRequestError("Each order line requires productVariantId (or productId) and unitPrice");
    }

    const gross = round2(l.orderedQuantity * unitPrice);
    const discAmt = round2(l.discountAmount ?? 0);
    const taxAmt = round2(l.taxAmount ?? 0);
    const lineTotal = round2(gross - discAmt + taxAmt);

    subtotal += gross;
    totalDiscount += discAmt;
    totalTax += taxAmt;
    resolvedLines.push({
      productId,
      productVariantId,
      description: description || "Garment Item",
      orderedQuantity: l.orderedQuantity,
      unitPrice,
      discountAmount: discAmt,
      taxAmount: taxAmt,
      lineTotal,
    });
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const orderDate = parseIsoDateOnly(input.orderDate ?? todayIso, "orderDate");
  const expectedDeliveryDate = input.expectedDeliveryDate
    ? parseIsoDateOnly(input.expectedDeliveryDate, "expectedDeliveryDate")
    : null;
  const profile = await prisma.tenantProfile.findUnique({
    where: { tenantId },
    select: { currency: true },
  });

  const targetStatus: SalesOrderStatus = input.confirmImmediately ? "CONFIRMED" : "DRAFT";

  const created = await prisma.$transaction(async (tx) => {
    const orderNumber = await nextTenantDocumentSequence(tx, tenantId, "SALES_ORDER", "SO-");
    const order = await tx.salesOrder.create({
      data: {
        tenantId,
        orderNumber,
        customerId: customer.id,
        branchId: resolvedBranchId,
        warehouseId: input.warehouseId ?? null,
        storeId: input.storeId ?? null,
        createdByUserId: actor.userId,
        orderDate,
        expectedDeliveryDate,
        paymentTerms: input.paymentTerms?.trim() || null,
        subtotal: round2(subtotal),
        discountAmount: round2(totalDiscount),
        taxAmount: round2(totalTax),
        totalAmount: round2(subtotal - totalDiscount + totalTax),
        currency: profile?.currency ?? "INR",
        status: targetStatus,
        ...(targetStatus === "CONFIRMED"
          ? { approvedByUserId: actor.userId, approvedAt: new Date() }
          : {}),
      },
      select: { id: true, totalAmount: true, warehouseId: true, storeId: true },
    });

    await tx.salesOrderLine.createMany({
      data: resolvedLines.map((l) => ({
        tenantId,
        salesOrderId: order.id,
        ...l,
      })),
    });

    const createdWithLines = await tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: order.id } },
      include: { lines: true },
    });

    if (targetStatus === "CONFIRMED") {
      await reserveOrderStockTx(tx, tenantId, actor.userId, createdWithLines);
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_ORDER_CREATED",
        module: "sales",
        entityType: "SalesOrder",
        entityId: order.id,
        newValues: {
          orderNumber,
          customerId: customer.id,
          totalAmount: Number(order.totalAmount),
          status: targetStatus,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: order.id } },
      select: salesOrderSelectFields,
    });
  });

  return formatSalesOrderResponse(created);
}

export async function convertQuotationToSalesOrder(
  actor: TenantRequestContext,
  quotationId: string,
  input?: {
    expectedDeliveryDate?: string | null;
    paymentTerms?: string | null;
    warehouseId?: string | null;
    confirmImmediately?: boolean;
  }
) {
  const { tenantId } = actor;
  const quote = await prisma.quotation.findUnique({
    where: { tenantId_id: { tenantId, id: quotationId } },
    include: { lines: true },
  });
  if (!quote) throw new NotFoundError("Quotation not found");
  if (quote.status === "CONVERTED") {
    throw new BadRequestError("Quotation has already been converted to a sales order");
  }
  if (quote.status === "REJECTED" || quote.status === "EXPIRED") {
    throw new BadRequestError(`Cannot convert a ${quote.status.toLowerCase()} quotation`);
  }
  if (quote.status === "PENDING_APPROVAL") {
    throw new BadRequestError("Quotation is pending approval and cannot be converted yet");
  }

  const targetWarehouseId =
    input?.warehouseId !== undefined ? input.warehouseId : quote.warehouseId;
  if (targetWarehouseId) {
    const wh = await prisma.warehouse.findUnique({
      where: { tenantId_id: { tenantId, id: targetWarehouseId } },
      select: { id: true },
    });
    if (!wh) throw new BadRequestError("Referenced warehouse does not belong to this tenant");
  }

  const targetStatus: SalesOrderStatus = input?.confirmImmediately ? "CONFIRMED" : "DRAFT";

  const created = await prisma.$transaction(async (tx) => {
    const qUpdated = await tx.quotation.updateMany({
      where: { tenantId, id: quotationId, version: quote.version },
      data: {
        status: "CONVERTED",
        acceptedAt: quote.acceptedAt ?? new Date(),
        version: { increment: 1 },
      },
    });
    if (qUpdated.count === 0) {
      throw new ConflictError("Quotation modified concurrently; please retry");
    }

    await tx.quotationStatusHistory.create({
      data: {
        tenantId,
        quotationId,
        previousStatus: quote.status,
        newStatus: "CONVERTED",
        changedByUserId: actor.userId,
        remarks: "Converted to Sales Order",
      },
    });

    const orderNumber = await nextTenantDocumentSequence(tx, tenantId, "SALES_ORDER", "SO-");
    const createdOrder = await tx.salesOrder.create({
      data: {
        tenantId,
        orderNumber,
        quotationId: quote.id,
        customerId: quote.customerId,
        branchId: quote.branchId,
        warehouseId: targetWarehouseId,
        storeId: quote.storeId,
        createdByUserId: actor.userId,
        orderDate: parseIsoDateOnly(new Date().toISOString().slice(0, 10), "orderDate"),
        expectedDeliveryDate: input?.expectedDeliveryDate
          ? parseIsoDateOnly(input.expectedDeliveryDate, "expectedDeliveryDate")
          : null,
        paymentTerms: input?.paymentTerms?.trim() || null,
        subtotal: quote.subtotal,
        discountAmount: quote.discountAmount,
        taxAmount: quote.taxAmount,
        totalAmount: quote.totalAmount,
        currency: quote.currency,
        status: targetStatus,
        ...(targetStatus === "CONFIRMED"
          ? { approvedByUserId: actor.userId, approvedAt: new Date() }
          : {}),
      },
      select: { id: true },
    });

    await tx.salesOrderLine.createMany({
      data: quote.lines.map((l) => ({
        tenantId,
        salesOrderId: createdOrder.id,
        productId: l.productId,
        productVariantId: l.productVariantId,
        description: l.description,
        orderedQuantity: l.quantity,
        unitPrice: l.unitPrice,
        discountAmount: l.discountAmount,
        taxAmount: l.taxAmount,
        lineTotal: l.lineTotal,
      })),
    });

    const order = await tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: createdOrder.id } },
      include: { lines: true },
    });

    if (targetStatus === "CONFIRMED") {
      await reserveOrderStockTx(tx, tenantId, actor.userId, order);
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "QUOTATION_CONVERTED_TO_ORDER",
        module: "sales",
        entityType: "SalesOrder",
        entityId: order.id,
        newValues: { quotationId: quote.id, orderNumber, status: targetStatus } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: order.id } },
      select: salesOrderSelectFields,
    });
  });

  return formatSalesOrderResponse(created);
}

export async function listSalesOrders(
  actor: TenantRequestContext,
  filters: ListSalesOrdersFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["sales_orders", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.SalesOrderWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.SalesOrderWhereInput),
    ...(filters.status && filters.status !== "all" ? { status: filters.status } : {}),
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(q
      ? {
          OR: [
            { orderNumber: { contains: q, mode: "insensitive" } },
            { customer: { businessName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: salesOrderSelectFields,
    }),
    prisma.salesOrder.count({ where }),
  ]);

  return {
    items: items.map(formatSalesOrderResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getSalesOrderById(actor: TenantRequestContext, orderId: string) {
  const scope = await resolveModuleScopeAccess(actor, "sales", ["sales_orders", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);
  const order = await prisma.salesOrder.findFirst({
    where: {
      id: orderId,
      tenantId: actor.tenantId,
      ...(scopeWhere as Prisma.SalesOrderWhereInput),
    },
    select: salesOrderSelectFields,
  });
  if (!order) throw new NotFoundError("Sales order not found");
  return formatSalesOrderResponse(order);
}

export async function confirmSalesOrder(actor: TenantRequestContext, orderId: string) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["sales_orders", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);

  const existing = await prisma.salesOrder.findFirst({
    where: {
      id: orderId,
      tenantId,
      ...(scopeWhere as Prisma.SalesOrderWhereInput),
    },
    include: { lines: true },
  });
  if (!existing) throw new NotFoundError("Sales order not found");
  if (existing.status !== "DRAFT" && existing.status !== "PENDING_APPROVAL") {
    throw new BadRequestError(`Sales order is already ${existing.status.toLowerCase()}`);
  }
  if (existing.status === "PENDING_APPROVAL") {
    assertNotSelfApproval(actor, existing.createdByUserId, "sales order");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.salesOrder.updateMany({
      where: { tenantId, id: orderId, version: existing.version },
      data: {
        status: "CONFIRMED",
        approvedByUserId: actor.userId,
        approvedAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (res.count === 0) {
      throw new ConflictError("Sales order modified concurrently; please retry");
    }

    await reserveOrderStockTx(tx, tenantId, actor.userId, existing);

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_ORDER_CONFIRMED",
        module: "sales",
        entityType: "SalesOrder",
        entityId: orderId,
        newValues: { orderNumber: existing.orderNumber } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: orderId } },
      select: salesOrderSelectFields,
    });
  });

  return formatSalesOrderResponse(updated);
}

export async function reviewSalesOrder(
  actor: TenantRequestContext,
  orderId: string,
  input: { decision: "APPROVED" | "REJECTED"; reason?: string | null }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["sales_orders", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);

  const existing = await prisma.salesOrder.findFirst({
    where: {
      id: orderId,
      tenantId,
      ...(scopeWhere as Prisma.SalesOrderWhereInput),
    },
    include: { lines: true },
  });
  if (!existing) throw new NotFoundError("Sales order not found");
  if (existing.status !== "PENDING_APPROVAL") {
    throw new BadRequestError("Only sales orders pending approval can be reviewed");
  }

  assertNotSelfApproval(actor, existing.createdByUserId, "sales order");

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    if (input.decision === "APPROVED") {
      const res = await tx.salesOrder.updateMany({
        where: { tenantId, id: orderId, version: existing.version },
        data: {
          status: "CONFIRMED",
          approvedByUserId: actor.userId,
          approvedAt: now,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new ConflictError("Sales order modified concurrently; please retry");
      }

      await reserveOrderStockTx(tx, tenantId, actor.userId, existing);

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "SALES_ORDER_APPROVED",
          module: "sales",
          entityType: "SalesOrder",
          entityId: orderId,
          newValues: {
            orderNumber: existing.orderNumber,
            reason: input.reason?.trim() || null,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });
    } else {
      const res = await tx.salesOrder.updateMany({
        where: { tenantId, id: orderId, version: existing.version },
        data: {
          status: "CANCELLED",
          cancellationReason: input.reason?.trim() || "Rejected during approval review",
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new ConflictError("Sales order modified concurrently; please retry");
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "SALES_ORDER_REJECTED",
          module: "sales",
          entityType: "SalesOrder",
          entityId: orderId,
          newValues: {
            orderNumber: existing.orderNumber,
            reason: input.reason?.trim() || null,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });
    }

    return tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: orderId } },
      select: salesOrderSelectFields,
    });
  });

  return formatSalesOrderResponse(updated);
}

export async function cancelSalesOrder(
  actor: TenantRequestContext,
  orderId: string,
  reason: string
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "sales", ["sales_orders", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);

  const existing = await prisma.salesOrder.findFirst({
    where: {
      id: orderId,
      tenantId,
      ...(scopeWhere as Prisma.SalesOrderWhereInput),
    },
    include: {
      stockReservations: { where: { status: "ACTIVE" } },
      invoices: {
        where: { status: { notIn: ["CANCELLED", "VOID"] } },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!existing) throw new NotFoundError("Sales order not found");
  if (existing.invoices.length > 0) {
    throw new BadRequestError("Cannot cancel a sales order that already has an active invoice");
  }
  if (existing.status === "CANCELLED" || existing.status === "FULFILLED") {
    throw new BadRequestError(`Cannot cancel a ${existing.status.toLowerCase()} sales order`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.salesOrder.updateMany({
      where: { tenantId, id: orderId, version: existing.version },
      data: {
        status: "CANCELLED",
        cancellationReason: reason.trim(),
        version: { increment: 1 },
      },
    });
    if (res.count === 0) {
      throw new ConflictError("Sales order modified concurrently; please retry");
    }

    const now = new Date();
    for (const rsv of existing.stockReservations) {
      const qty = Number(rsv.reservedQuantity);
      const bal = await tx.stockBalance.findFirst({
        where: {
          tenantId,
          productVariantId: rsv.productVariantId,
          warehouseId: rsv.warehouseId,
          storeId: rsv.storeId,
        },
      });
      if (bal) {
        const nextReserved = Math.max(0, Number(bal.reservedQuantity) - qty);
        await tx.stockBalance.updateMany({
          where: { id: bal.id, tenantId },
          data: {
            reservedQuantity: nextReserved,
            availableQuantity: { increment: qty },
            version: { increment: 1 },
          },
        });
      }
      await tx.stockReservation.updateMany({
        where: { id: rsv.id, tenantId },
        data: { status: "RELEASED", releasedAt: now, version: { increment: 1 } },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SALES_ORDER_CANCELLED",
        module: "sales",
        entityType: "SalesOrder",
        entityId: orderId,
        newValues: {
          cancellationReason: reason.trim(),
          releasedReservations: existing.stockReservations.length,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.salesOrder.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: orderId } },
      select: salesOrderSelectFields,
    });
  });

  return formatSalesOrderResponse(updated);
}
