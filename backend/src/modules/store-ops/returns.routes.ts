import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import type {
  ReturnInspectionOutcome,
  ReturnResolution,
} from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import { nextTenantDocumentSequence, toIsoDateString } from "../crm/crmShared.js";

const router: Router = Router();

const RESOLUTION_MAP: Record<string, ReturnResolution> = {
  REFUND: "REFUND",
  "STORE CREDIT": "STORE_CREDIT",
  STORE_CREDIT: "STORE_CREDIT",
  EXCHANGE: "EXCHANGE",
};

const OUTCOME_MAP: Record<string, ReturnInspectionOutcome> = {
  ACCEPTED_FOR_RESTOCK: "ACCEPTED_FOR_RESTOCK",
  "ACCEPTED FOR RESTOCK": "ACCEPTED_FOR_RESTOCK",
  DAMAGED_NON_SELLABLE: "DAMAGED_NON_SELLABLE",
  "DAMAGED / NON-SELLABLE": "DAMAGED_NON_SELLABLE",
  REJECTED: "REJECTED",
};

const resolutionSchema = z.preprocess(
  (v) => (typeof v === "string" ? RESOLUTION_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["REFUND", "STORE_CREDIT", "EXCHANGE"])
);

const outcomeSchema = z.preprocess(
  (v) => (typeof v === "string" ? OUTCOME_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["ACCEPTED_FOR_RESTOCK", "DAMAGED_NON_SELLABLE", "REJECTED"])
);

const createReturnItemSchema = z.object({
  storeSaleLineId: uuidSchema.optional(),
  productVariantId: uuidSchema,
  quantity: z.number().positive("Return quantity must be positive").max(99999),
  exchangeVariantId: uuidSchema.nullable().optional(),
});

const createReturnSchema = z
  .object({
    storeSaleId: uuidSchema,
    storeSaleLineId: uuidSchema.optional(),
    productVariantId: uuidSchema.optional(),
    quantity: z.number().positive("Return quantity must be positive").max(99999).optional(),
    returnReason: z.string().trim().min(2, "Return reason is required").max(1000),
    resolution: resolutionSchema,
    exchangeVariantId: uuidSchema.nullable().optional(),
    items: z.array(createReturnItemSchema).min(1).max(100).optional(),
  })
  .refine(
    (d) => Boolean((d.items && d.items.length > 0) || (d.productVariantId && d.quantity)),
    { message: "At least one return item is required" }
  );

const inspectReturnSchema = z.object({
  outcome: outcomeSchema,
  notes: z.string().trim().max(2000).optional(),
});

const returnSelectFields = {
  id: true,
  tenantId: true,
  returnNumber: true,
  customerId: true,
  walkInCustomerName: true,
  walkInCustomerPhone: true,
  invoiceId: true,
  salesOrderId: true,
  storeSaleId: true,
  branchId: true,
  storeId: true,
  returnDate: true,
  returnReason: true,
  resolution: true,
  inspectionStatus: true,
  inspectionOutcome: true,
  inspectionNotes: true,
  inspectedByUserId: true,
  inspectedAt: true,
  refundMethod: true,
  refundAmount: true,
  storeCreditAmount: true,
  stockRestored: true,
  status: true,
  requestedByUserId: true,
  approvedByUserId: true,
  approvedAt: true,
  remarks: true,
  createdAt: true,
  customer: { select: { id: true, customerCode: true, businessName: true, phone: true } },
  storeSale: { select: { id: true, saleNumber: true } },
  store: { select: { id: true, storeName: true } },
  requestedByUser: { select: { id: true, firstName: true, lastName: true } },
  inspectedByUser: { select: { id: true, firstName: true, lastName: true } },
  approvedByUser: { select: { id: true, firstName: true, lastName: true } },
  lines: {
    select: {
      id: true,
      storeSaleLineId: true,
      productVariantId: true,
      returnedQuantity: true,
      acceptedQuantity: true,
      damagedQuantity: true,
      unitPrice: true,
      refundAmount: true,
      productVariant: {
        select: {
          id: true,
          sku: true,
          variantName: true,
          product: { select: { id: true, productName: true } },
        },
      },
    },
  },
  exchanges: {
    select: {
      id: true,
      replacementProductVariantId: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      replacementProductVariant: {
        select: {
          id: true,
          sku: true,
          variantName: true,
          product: { select: { id: true, productName: true } },
        },
      },
    },
  },
  creditNotes: {
    select: {
      id: true,
      creditNoteNumber: true,
      totalAmount: true,
      resolution: true,
      issueDate: true,
      issuedAt: true,
    },
  },
} satisfies Prisma.ReturnSelect;

type SelectedReturn = Prisma.ReturnGetPayload<{ select: typeof returnSelectFields }>;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function formatReturn(r: SelectedReturn) {
  const firstLine = r.lines[0];
  const exchange = r.exchanges[0];
  const cn = r.creditNotes[0];
  const totalQuantity = r.lines.reduce((sum, l) => sum + Number(l.returnedQuantity ?? 0), 0);

  return {
    id: r.id,
    tenantId: r.tenantId,
    returnNumber: r.returnNumber,
    sourceBillNumber: r.storeSale?.saleNumber ?? r.returnNumber,
    storeSaleId: r.storeSaleId,
    customerId: r.customerId,
    customerName: r.customer?.businessName ?? r.walkInCustomerName ?? "Walk-in Customer",
    customerPhone: r.customer?.phone ?? r.walkInCustomerPhone ?? null,
    branchId: r.branchId,
    storeId: r.storeId,
    storeName: r.store?.storeName ?? null,
    variantId: firstLine?.productVariantId ?? "",
    sku: firstLine?.productVariant.sku ?? "",
    productName: firstLine?.productVariant.product.productName ?? "",
    quantity: totalQuantity,
    unitPrice: Number(firstLine?.unitPrice ?? 0),
    lines: r.lines.map((l) => ({
      id: l.id,
      storeSaleLineId: l.storeSaleLineId,
      variantId: l.productVariantId,
      sku: l.productVariant.sku,
      productName: l.productVariant.product.productName,
      quantity: Number(l.returnedQuantity),
      unitPrice: Number(l.unitPrice),
      refundAmount: Number(l.refundAmount),
    })),
    exchanges: r.exchanges.map((ex) => ({
      id: ex.id,
      variantId: ex.replacementProductVariantId,
      sku: ex.replacementProductVariant.sku,
      productName: ex.replacementProductVariant.product.productName,
      quantity: Number(ex.quantity),
      unitPrice: Number(ex.unitPrice),
    })),
    refundAmount: Number(r.refundAmount),
    storeCreditAmount: Number(r.storeCreditAmount),
    returnReason: r.returnReason,
    resolution: r.resolution,
    exchangeVariantId: exchange?.replacementProductVariantId ?? null,
    exchangeSku: exchange?.replacementProductVariant.sku ?? null,
    exchangeProductName: exchange?.replacementProductVariant.product.productName ?? null,
    inspectionStatus: r.inspectionStatus,
    inspectionOutcome: r.inspectionOutcome,
    inspectionNotes: r.inspectionNotes,
    inspectedByName: r.inspectedByUser
      ? `${r.inspectedByUser.firstName} ${r.inspectedByUser.lastName}`.trim()
      : null,
    approvedByName: r.approvedByUser
      ? `${r.approvedByUser.firstName} ${r.approvedByUser.lastName}`.trim()
      : null,
    creditNoteNumber: cn?.creditNoteNumber ?? null,
    stockRestored: r.stockRestored,
    status: r.status,
    returnDate: toIsoDateString(r.returnDate),
    approvedAt: r.approvedAt,
    createdAt: r.createdAt,
  };
}

router.use(authenticateTenant);

router.get("/", requireAnyPermission(["billing:read", "returns:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 50)));

    const where: Prisma.ReturnWhereInput = { tenantId: ctx.tenantId };
    const [items, total] = await Promise.all([
      prisma.return.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: returnSelectFields,
      }),
      prisma.return.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatReturn),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/credit-notes", requireAnyPermission(["billing:read", "returns:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const notes = await prisma.creditNote.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        creditNoteNumber: true,
        customerId: true,
        walkInCustomerName: true,
        walkInCustomerPhone: true,
        resolution: true,
        issueDate: true,
        issuedAt: true,
        totalAmount: true,
        customer: { select: { id: true, businessName: true, phone: true } },
        returnRecord: { select: { id: true, returnNumber: true } },
        createdByUser: { select: { id: true, firstName: true, lastName: true } },
        approvedByUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        items: notes.map((cn) => ({
          id: cn.id,
          creditNoteNumber: cn.creditNoteNumber,
          returnNumber: cn.returnRecord?.returnNumber ?? "",
          customerId: cn.customerId,
          customerName: cn.customer?.businessName ?? cn.walkInCustomerName ?? "Walk-in Customer",
          customerPhone: cn.customer?.phone ?? cn.walkInCustomerPhone ?? null,
          amount: Number(cn.totalAmount),
          resolution: cn.resolution ?? "STORE_CREDIT",
          issuedAt: cn.issuedAt ? toIsoDateString(cn.issuedAt) : toIsoDateString(cn.issueDate),
          issuedBy: cn.approvedByUser
            ? `${cn.approvedByUser.firstName} ${cn.approvedByUser.lastName}`.trim()
            : `${cn.createdByUser.firstName} ${cn.createdByUser.lastName}`.trim(),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requireAnyPermission(["billing:create", "returns:create"]),
  validateBody(createReturnSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createReturnSchema>;

      const sale = await prisma.storeSale.findUnique({
        where: { tenantId_id: { tenantId, id: body.storeSaleId } },
        include: {
          lines: true,
          returns: {
            where: { status: { notIn: ["REJECTED", "CANCELLED"] } },
            include: { lines: true },
          },
        },
      });
      if (!sale) throw new NotFoundError("Source store sale bill not found");
      if (sale.status === "DRAFT" || sale.status === "VOID") {
        throw new BadRequestError("Cannot initiate a return for a held or voided bill");
      }

      const requestedItems =
        body.items && body.items.length > 0
          ? body.items
          : [
              {
                storeSaleLineId: body.storeSaleLineId,
                productVariantId: body.productVariantId!,
                quantity: body.quantity!,
                exchangeVariantId: body.exchangeVariantId,
              },
            ];

      const seenSaleLineIds = new Set<string>();
      const preparedLines: Array<{
        saleLineId: string;
        productVariantId: string;
        quantity: number;
        unitPrice: number;
        lineRefundAmount: number;
        exchangeVariant: { id: string; sellingPrice: Prisma.Decimal } | null;
      }> = [];

      for (const item of requestedItems) {
        const saleLine =
          (item.storeSaleLineId
            ? sale.lines.find((l) => l.id === item.storeSaleLineId)
            : undefined) ??
          sale.lines.find((l) => l.productVariantId === item.productVariantId);
        if (!saleLine) {
          throw new BadRequestError("Returned product variant was not found on the source bill");
        }
        if (seenSaleLineIds.has(saleLine.id)) {
          throw new BadRequestError("Duplicate bill line item in return request");
        }
        seenSaleLineIds.add(saleLine.id);

        const alreadyReturnedQty = sale.returns.reduce(
          (sum, prevRet) =>
            sum +
            prevRet.lines
              .filter(
                (rl) =>
                  rl.storeSaleLineId === saleLine.id ||
                  (!rl.storeSaleLineId && rl.productVariantId === saleLine.productVariantId)
              )
              .reduce((s, rl) => s + Number(rl.returnedQuantity), 0),
          0
        );
        const maxReturnable = Math.max(0, Number(saleLine.quantity) - alreadyReturnedQty);
        if (item.quantity > maxReturnable) {
          throw new BadRequestError(
            `Return quantity (${item.quantity}) exceeds remaining returnable quantity (${maxReturnable})`
          );
        }

        let exchangeVariant: { id: string; sellingPrice: Prisma.Decimal } | null = null;
        if (body.resolution === "EXCHANGE") {
          const exId = item.exchangeVariantId ?? body.exchangeVariantId;
          if (!exId) {
            throw new BadRequestError("Replacement SKU is required for an exchange return");
          }
          exchangeVariant = await prisma.productVariant.findUnique({
            where: { tenantId_id: { tenantId, id: exId } },
            select: { id: true, sellingPrice: true },
          });
          if (!exchangeVariant) {
            throw new BadRequestError("Replacement SKU does not belong to this tenant");
          }
        }

        const unitPrice = round2(Number(saleLine.lineTotal) / Math.max(1, Number(saleLine.quantity)));
        const lineRefundAmount = round2(unitPrice * item.quantity);
        preparedLines.push({
          saleLineId: saleLine.id,
          productVariantId: saleLine.productVariantId,
          quantity: item.quantity,
          unitPrice,
          lineRefundAmount,
          exchangeVariant,
        });
      }

      const refundAmount = round2(
        preparedLines.reduce((sum, l) => sum + l.lineRefundAmount, 0)
      );
      const todayIso = new Date().toISOString().slice(0, 10);

      const created = await prisma.$transaction(async (tx) => {
        const returnNumber = await nextTenantDocumentSequence(tx, tenantId, "RETURN", "RET-");

        const ret = await tx.return.create({
          data: {
            tenantId,
            returnNumber,
            customerId: sale.customerId,
            walkInCustomerName: sale.walkInCustomerName,
            walkInCustomerPhone: sale.walkInCustomerPhone,
            storeSaleId: sale.id,
            branchId: sale.branchId,
            storeId: sale.storeId,
            returnDate: new Date(`${todayIso}T00:00:00.000Z`),
            returnReason: body.returnReason,
            resolution: body.resolution,
            inspectionStatus: "PENDING",
            refundMethod:
              body.resolution === "REFUND"
                ? "CASH"
                : body.resolution === "STORE_CREDIT"
                  ? "STORE_CREDIT"
                  : "NONE",
            refundAmount,
            storeCreditAmount: body.resolution === "STORE_CREDIT" ? refundAmount : 0,
            stockRestored: false,
            status: "REQUESTED",
            requestedByUserId: userId,
          },
          select: { id: true },
        });

        for (const pl of preparedLines) {
          await tx.returnLine.create({
            data: {
              tenantId,
              returnId: ret.id,
              storeSaleLineId: pl.saleLineId,
              productVariantId: pl.productVariantId,
              returnedQuantity: pl.quantity,
              unitPrice: pl.unitPrice,
              refundAmount: pl.lineRefundAmount,
              inspectionResult: "PENDING",
              reason: body.returnReason,
            },
          });

          if (pl.exchangeVariant) {
            const exPrice = Number(pl.exchangeVariant.sellingPrice);
            await tx.returnExchange.create({
              data: {
                tenantId,
                returnId: ret.id,
                replacementProductVariantId: pl.exchangeVariant.id,
                storeId: sale.storeId,
                quantity: pl.quantity,
                unitPrice: exPrice,
                taxAmount: 0,
                lineTotal: round2(exPrice * pl.quantity),
              },
            });
          }
        }

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "RETURN_REQUESTED",
            module: "billing",
            entityType: "Return",
            entityId: ret.id,
            newValues: {
              returnNumber,
              sourceSale: sale.saleNumber,
              resolution: body.resolution,
              refundAmount,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return tx.return.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: ret.id } },
          select: returnSelectFields,
        });
      });

      res.status(201).json({ success: true, data: formatReturn(created) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:returnId/inspect",
  requireAnyPermission(["billing:update", "returns:update"]),
  validateBody(inspectReturnSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const returnId = uuidSchema.parse(req.params.returnId);
      const body = req.body as z.infer<typeof inspectReturnSchema>;

      const existing = await prisma.return.findUnique({
        where: { tenantId_id: { tenantId, id: returnId } },
        include: { lines: true },
      });
      if (!existing) throw new NotFoundError("Return record not found");
      if (existing.status !== "REQUESTED") {
        throw new BadRequestError("Only returns pending inspection can be inspected");
      }

      const isRejected = body.outcome === "REJECTED";
      const isDamaged = body.outcome === "DAMAGED_NON_SELLABLE";
      const now = new Date();

      const updated = await prisma.$transaction(async (tx) => {
        for (const l of existing.lines) {
          const retQty = Number(l.returnedQuantity);
          await tx.returnLine.update({
            where: { id: l.id },
            data: {
              acceptedQuantity: body.outcome === "ACCEPTED_FOR_RESTOCK" ? retQty : 0,
              damagedQuantity: isDamaged ? retQty : 0,
              inspectionResult: isRejected ? "FAILED" : "PASSED",
            },
          });

          // If damaged/non-sellable, log quarantined damaged stock without increasing sellable availableQuantity
          if (isDamaged && existing.storeId) {
            const bal = await tx.stockBalance.findFirst({
              where: { tenantId, productVariantId: l.productVariantId, storeId: existing.storeId },
            });
            if (bal) {
              await tx.stockBalance.update({
                where: { id: bal.id },
                data: {
                  damagedQuantity: { increment: retQty },
                  version: { increment: 1 },
                },
              });
            }
            await tx.stockMovement.create({
              data: {
                tenantId,
                productVariantId: l.productVariantId,
                storeId: existing.storeId,
                movementType: "DAMAGE",
                quantity: retQty,
                quantityBefore: Number(bal?.onHandQuantity ?? 0),
                quantityAfter: Number(bal?.onHandQuantity ?? 0),
                sourceDocumentType: "RETURN",
                sourceDocumentId: existing.id,
                referenceNumber: existing.returnNumber,
                reason: "Returned item quarantined as damaged / non-sellable",
                remarks: body.notes ?? null,
                occurredAt: now,
                performedByUserId: userId,
              },
            });
          }
        }

        const ret = await tx.return.update({
          where: { id: returnId },
          data: {
            inspectionStatus: isRejected ? "FAILED" : "PASSED",
            inspectionOutcome: body.outcome,
            inspectionNotes: body.notes ?? null,
            inspectedByUserId: userId,
            inspectedAt: now,
            status: isRejected ? "REJECTED" : "INSPECTED",
            version: { increment: 1 },
          },
          select: returnSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "RETURN_INSPECTED",
            module: "billing",
            entityType: "Return",
            entityId: returnId,
            newValues: { outcome: body.outcome } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return ret;
      });

      res.status(200).json({ success: true, data: formatReturn(updated) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:returnId/approve",
  requireAnyPermission(["billing:approve", "returns:approve"]),
  async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const { tenantId, userId } = ctx;
    const returnId = uuidSchema.parse(req.params.returnId);

    const existing = await prisma.return.findUnique({
      where: { tenantId_id: { tenantId, id: returnId } },
      include: {
        lines: true,
        exchanges: true,
        storeSale: { include: { lines: true } },
      },
    });
    if (!existing) throw new NotFoundError("Return record not found");
    if (existing.status !== "INSPECTED") {
      throw new BadRequestError("Only inspected returns can be approved and settled");
    }

    const now = new Date();
    const issueDate = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);

    const updated = await prisma.$transaction(async (tx) => {
      let stockRestored = false;

      // Restore sellable stock only if inspection accepted items for restock
      if (existing.inspectionOutcome === "ACCEPTED_FOR_RESTOCK") {
        for (const l of existing.lines) {
          const restockQty = Number(l.acceptedQuantity || l.returnedQuantity);
          if (restockQty <= 0) continue;

          const existingBal = await tx.stockBalance.findFirst({
            where: {
              tenantId,
              productVariantId: l.productVariantId,
              ...(existing.storeId ? { storeId: existing.storeId } : {}),
            },
            orderBy: { availableQuantity: "desc" },
          });

          if (existingBal) {
            const beforeQty = Number(existingBal.onHandQuantity);
            const afterQty = beforeQty + restockQty;
            await tx.stockBalance.update({
              where: { id: existingBal.id },
              data: {
                onHandQuantity: afterQty,
                availableQuantity: { increment: restockQty },
                version: { increment: 1 },
              },
            });
            await tx.stockMovement.create({
              data: {
                tenantId,
                productVariantId: l.productVariantId,
                warehouseId: existingBal.warehouseId,
                storeId: existingBal.storeId,
                movementType: "RETURN_IN",
                quantity: restockQty,
                quantityBefore: beforeQty,
                quantityAfter: afterQty,
                sourceDocumentType: "RETURN",
                sourceDocumentId: existing.id,
                referenceNumber: existing.returnNumber,
                reason: "Return inspected & accepted for restock",
                occurredAt: now,
                performedByUserId: userId,
              },
            });
          } else if (existing.storeId) {
            await tx.stockBalance.create({
              data: {
                tenantId,
                productVariantId: l.productVariantId,
                storeId: existing.storeId,
                onHandQuantity: restockQty,
                availableQuantity: restockQty,
              },
            });
          }
        }
        stockRestored = true;
      }

      // If exchange resolution, deduct replacement SKU stock if available in store/tenant
      if (existing.resolution === "EXCHANGE") {
        for (const ex of existing.exchanges) {
          const exQty = Number(ex.quantity);
          const bal = await tx.stockBalance.findFirst({
            where: {
              tenantId,
              productVariantId: ex.replacementProductVariantId,
              availableQuantity: { gte: exQty },
            },
            orderBy: { availableQuantity: "desc" },
          });
          if (!bal) {
            throw new BadRequestError("Insufficient stock for replacement exchange SKU");
          }
          const beforeQty = Number(bal.onHandQuantity);
          await tx.stockBalance.update({
            where: { id: bal.id },
            data: {
              onHandQuantity: Math.max(0, beforeQty - exQty),
              availableQuantity: Math.max(0, Number(bal.availableQuantity) - exQty),
              version: { increment: 1 },
            },
          });
          await tx.stockMovement.create({
            data: {
              tenantId,
              productVariantId: ex.replacementProductVariantId,
              warehouseId: bal.warehouseId,
              storeId: bal.storeId,
              movementType: "POS_SALE_OUT",
              quantity: exQty,
              quantityBefore: beforeQty,
              quantityAfter: Math.max(0, beforeQty - exQty),
              sourceDocumentType: "RETURN_EXCHANGE",
              sourceDocumentId: existing.id,
              referenceNumber: existing.returnNumber,
              reason: `Exchange replacement issued for ${existing.returnNumber}`,
              occurredAt: now,
              performedByUserId: userId,
            },
          });
          await tx.returnExchange.update({
            where: { id: ex.id },
            data: { issuedByUserId: userId, issuedAt: now },
          });
        }
      }

      // Issue Credit Note
      const creditNoteNumber = await nextTenantDocumentSequence(tx, tenantId, "CREDIT_NOTE", "CN-");
      const cnAmount = Number(existing.refundAmount);
      const cn = await tx.creditNote.create({
        data: {
          tenantId,
          creditNoteNumber,
          returnId: existing.id,
          storeSaleId: existing.storeSaleId,
          customerId: existing.customerId,
          walkInCustomerName: existing.walkInCustomerName,
          walkInCustomerPhone: existing.walkInCustomerPhone,
          resolution: existing.resolution,
          issueDate,
          issuedAt: now,
          reason: existing.returnReason,
          subtotal: cnAmount,
          taxAmount: 0,
          totalAmount: cnAmount,
          status: "ISSUED",
          createdByUserId: existing.requestedByUserId,
          approvedByUserId: userId,
        },
        select: { id: true },
      });

      // Credit CustomerStoreCredit wallet when resolution is STORE_CREDIT
      if (existing.resolution === "STORE_CREDIT" && existing.customerId && cnAmount > 0) {
        const wallet = await tx.customerStoreCredit.upsert({
          where: { tenantId_customerId: { tenantId, customerId: existing.customerId } },
          create: { tenantId, customerId: existing.customerId, balance: cnAmount },
          update: { balance: { increment: cnAmount }, version: { increment: 1 } },
        });
        await tx.storeCreditTransaction.create({
          data: {
            tenantId,
            walletId: wallet.id,
            customerId: existing.customerId,
            transactionType: "ISSUED",
            amount: cnAmount,
            balanceAfter: wallet.balance,
            returnId: existing.id,
            creditNoteId: cn.id,
            storeSaleId: existing.storeSaleId,
            remarks: `Store credit issued from ${existing.returnNumber} (${creditNoteNumber})`,
            createdByUserId: userId,
          },
        });
      }

      // Update source StoreSale status to RETURNED or PARTIALLY_RETURNED
      if (existing.storeSaleId && existing.storeSale) {
        const soldTotalQty = existing.storeSale.lines.reduce(
          (s, l) => s + Number(l.quantity),
          0
        );
        const returnedQty = existing.lines.reduce(
          (s, l) => s + Number(l.returnedQuantity),
          0
        );
        await tx.storeSale.update({
          where: { id: existing.storeSaleId },
          data: {
            status: returnedQty >= soldTotalQty ? "RETURNED" : "PARTIALLY_RETURNED",
          },
        });
      }

      const ret = await tx.return.update({
        where: { id: returnId },
        data: {
          stockRestored,
          status: "COMPLETED",
          approvedByUserId: userId,
          approvedAt: now,
          version: { increment: 1 },
        },
        select: returnSelectFields,
      });

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId,
          action: "RETURN_APPROVED",
          module: "billing",
          entityType: "Return",
          entityId: returnId,
          newValues: {
            creditNoteNumber,
            stockRestored,
            resolution: existing.resolution,
            amount: cnAmount,
          } as Prisma.InputJsonValue,
          ipAddress: ctx.ipAddress,
        },
      });

      return ret;
    });

    res.status(200).json({ success: true, data: formatReturn(updated) });
  } catch (err) {
    next(err);
  }
});

export default router;
