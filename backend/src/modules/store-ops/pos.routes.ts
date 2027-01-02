import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import type { PaymentMethod, StoreSaleStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { phoneSchema, uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  buildScopedWhere,
  nextTenantDocumentSequence,
  resolveModuleScopeAccess,
  toIsoDateString,
} from "../crm/crmShared.js";

const router: Router = Router();

const PAYMENT_METHOD_MAP: Record<string, PaymentMethod> = {
  CASH: "CASH",
  BANK_TRANSFER: "BANK_TRANSFER",
  "BANK TRANSFER": "BANK_TRANSFER",
  CARD: "CARD",
  UPI: "UPI",
  CHEQUE: "CHEQUE",
  STORE_CREDIT: "STORE_CREDIT",
  "STORE CREDIT": "STORE_CREDIT",
  OTHER: "OTHER",
};

const paymentMethodSchema = z.preprocess(
  (v) => (typeof v === "string" ? PAYMENT_METHOD_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["CASH", "BANK_TRANSFER", "CARD", "UPI", "CHEQUE", "STORE_CREDIT", "OTHER"])
);

const posLineInputSchema = z.object({
  productId: uuidSchema.optional(),
  productVariantId: uuidSchema,
  quantity: z.number().positive("Quantity must be positive").max(99999),
  unitPrice: z.number().min(0).max(999999999).optional(),
  discountPct: z.number().min(0).max(100).optional(),
  taxPct: z.number().min(0).max(100).optional(),
});

const createPosSaleSchema = z.object({
  storeId: uuidSchema,
  holdId: uuidSchema.nullable().optional(),
  customerId: uuidSchema.nullable().optional(),
  walkInCustomerName: z.string().trim().max(150).nullable().optional(),
  walkInCustomerPhone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    phoneSchema.nullable().optional()
  ),
  orderDiscountPct: z.number().min(0).max(100).optional(),
  applyStoreCredit: z.boolean().optional(),
  paymentMethod: paymentMethodSchema,
  cashTendered: z.number().min(0).max(999999999).nullable().optional(),
  referenceNumber: z.string().trim().max(150).nullable().optional(),
  lines: z.array(posLineInputSchema).min(1, "Cart must have at least one item").max(200),
});

const createPosHoldSchema = z.object({
  storeId: uuidSchema,
  holdId: uuidSchema.nullable().optional(),
  customerId: uuidSchema.nullable().optional(),
  walkInCustomerName: z.string().trim().max(150).nullable().optional(),
  walkInCustomerPhone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    phoneSchema.nullable().optional()
  ),
  orderDiscountPct: z.number().min(0).max(100).optional(),
  lines: z.array(posLineInputSchema).min(1, "Hold bill must have at least one item").max(200),
});

const storeSaleSelectFields = {
  id: true,
  tenantId: true,
  saleNumber: true,
  storeId: true,
  branchId: true,
  warehouseId: true,
  customerId: true,
  walkInCustomerName: true,
  walkInCustomerPhone: true,
  employeeId: true,
  saleDate: true,
  subtotal: true,
  orderDiscountPct: true,
  discountAmount: true,
  taxAmount: true,
  storeCreditApplied: true,
  totalAmount: true,
  paymentMethod: true,
  cashTendered: true,
  changeAmount: true,
  paymentStatus: true,
  status: true,
  createdAt: true,
  store: { select: { id: true, storeName: true } },
  customer: { select: { id: true, customerCode: true, businessName: true, phone: true } },
  employee: { select: { id: true, firstName: true, lastName: true } },
  lines: {
    select: {
      id: true,
      productId: true,
      productVariantId: true,
      quantity: true,
      unitPrice: true,
      discountPct: true,
      discountAmount: true,
      taxPct: true,
      taxAmount: true,
      lineTotal: true,
      product: { select: { id: true, productName: true, baseUnit: true } },
      productVariant: { select: { id: true, sku: true, variantName: true } },
    },
  },
  payments: {
    select: {
      id: true,
      paymentMethod: true,
      amount: true,
      cashTendered: true,
      changeAmount: true,
      referenceNumber: true,
      paidAt: true,
    },
  },
} satisfies Prisma.StoreSaleSelect;

type SelectedStoreSale = Prisma.StoreSaleGetPayload<{ select: typeof storeSaleSelectFields }>;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

async function preparePosCart(
  tenantId: string,
  roleCodes: string[],
  input: {
    storeId: string;
    customerId?: string | null;
    orderDiscountPct?: number;
    lines: Array<z.infer<typeof posLineInputSchema>>;
  }
) {
  const store = await prisma.store.findUnique({
    where: { tenantId_id: { tenantId, id: input.storeId } },
    select: { id: true, branchId: true, storeName: true },
  });
  if (!store) {
    throw new BadRequestError("Referenced store does not belong to this tenant");
  }

  if (input.customerId) {
    const cust = await prisma.customer.findUnique({
      where: { tenantId_id: { tenantId, id: input.customerId } },
      select: { id: true },
    });
    if (!cust) {
      throw new BadRequestError("Referenced customer does not belong to this tenant");
    }
  }

  const maxAllowedDisc = roleCodes.some((r) =>
    ["COMPANY_SUPER_ADMIN", "COMPANY_ADMIN", "SALES_MANAGER", "ACCOUNTANT"].includes(r)
  )
    ? 30
    : 15;
  const orderDiscountPct = Math.min(maxAllowedDisc, input.orderDiscountPct ?? 0);
  if ((input.orderDiscountPct ?? 0) > maxAllowedDisc) {
    throw new BadRequestError(`Discount cannot exceed ${maxAllowedDisc}% for your role`);
  }

  let subtotal = 0;
  let totalDiscount = 0;
  let totalTax = 0;

  const resolvedLines: Array<{
    productId: string;
    productVariantId: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    discountPct: number;
    discountAmount: number;
    taxPct: number;
    taxAmount: number;
    lineTotal: number;
  }> = [];

  for (const item of input.lines) {
    const variant = await prisma.productVariant.findUnique({
      where: { tenantId_id: { tenantId, id: item.productVariantId } },
      include: { product: { select: { id: true, productName: true } } },
    });
    if (!variant) {
      throw new BadRequestError("Referenced product variant does not belong to this tenant");
    }

    const unitPrice = item.unitPrice ?? Number(variant.sellingPrice);
    const effDiscPct = Math.min(maxAllowedDisc, Math.max(item.discountPct ?? 0, orderDiscountPct));
    const taxPct = item.taxPct ?? 5;

    const gross = round2(item.quantity * unitPrice);
    const discAmt = round2((gross * effDiscPct) / 100);
    const net = gross - discAmt;
    const taxAmt = round2((net * taxPct) / 100);
    const lineTotal = round2(net + taxAmt);

    subtotal += gross;
    totalDiscount += discAmt;
    totalTax += taxAmt;

    resolvedLines.push({
      productId: variant.productId,
      productVariantId: variant.id,
      sku: variant.sku,
      quantity: item.quantity,
      unitPrice,
      discountPct: effDiscPct,
      discountAmount: discAmt,
      taxPct,
      taxAmount: taxAmt,
      lineTotal,
    });
  }

  subtotal = round2(subtotal);
  totalDiscount = round2(totalDiscount);
  totalTax = round2(totalTax);
  const grossTotal = round2(subtotal - totalDiscount + totalTax);

  return {
    store,
    orderDiscountPct,
    subtotal,
    totalDiscount,
    totalTax,
    grossTotal,
    resolvedLines,
  };
}

function formatStoreSale(s: SelectedStoreSale) {
  return {
    id: s.id,
    tenantId: s.tenantId,
    saleNumber: s.saleNumber,
    storeId: s.storeId,
    storeName: s.store.storeName,
    branchId: s.branchId,
    customerId: s.customerId,
    customerName: s.customer?.businessName ?? s.walkInCustomerName ?? "Walk-in Customer",
    customerPhone: s.customer?.phone ?? s.walkInCustomerPhone ?? null,
    employeeId: s.employeeId,
    employeeName: `${s.employee.firstName} ${s.employee.lastName}`.trim(),
    saleDate: s.saleDate,
    date: toIsoDateString(s.saleDate),
    subtotal: Number(s.subtotal),
    orderDiscountPct: Number(s.orderDiscountPct),
    discountAmount: Number(s.discountAmount),
    taxAmount: Number(s.taxAmount),
    storeCreditApplied: Number(s.storeCreditApplied),
    totalAmount: Number(s.totalAmount),
    paymentMethod: s.paymentMethod,
    cashTendered: s.cashTendered !== null ? Number(s.cashTendered) : null,
    changeAmount: s.changeAmount !== null ? Number(s.changeAmount) : null,
    paymentStatus: s.paymentStatus,
    status: s.status,
    lines: s.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productName: l.product.productName,
      unit: l.product.baseUnit || "Pcs",
      productVariantId: l.productVariantId,
      sku: l.productVariant.sku,
      variantName: l.productVariant.variantName,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      discountPct: Number(l.discountPct),
      discountAmount: Number(l.discountAmount),
      taxPct: Number(l.taxPct),
      taxAmount: Number(l.taxAmount),
      lineTotal: Number(l.lineTotal),
    })),
    payments: s.payments.map((p) => ({
      id: p.id,
      paymentMethod: p.paymentMethod,
      amount: Number(p.amount),
      cashTendered: p.cashTendered !== null ? Number(p.cashTendered) : null,
      changeAmount: p.changeAmount !== null ? Number(p.changeAmount) : null,
      referenceNumber: p.referenceNumber,
      paidAt: p.paidAt,
    })),
    createdAt: s.createdAt,
  };
}

router.use(authenticateTenant);

router.get("/store-credits", requirePermission("pos:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const wallets = await prisma.customerStoreCredit.findMany({
      where: { tenantId: ctx.tenantId },
      select: {
        id: true,
        customerId: true,
        balance: true,
        updatedAt: true,
        customer: { select: { id: true, customerCode: true, businessName: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    const balances: Record<string, number> = {};
    for (const w of wallets) {
      balances[w.customerId] = Number(w.balance);
    }

    res.status(200).json({
      success: true,
      data: {
        items: wallets.map((w) => ({
          id: w.id,
          customerId: w.customerId,
          customerCode: w.customer.customerCode,
          customerName: w.customer.businessName,
          balance: Number(w.balance),
          updatedAt: w.updatedAt,
        })),
        balances,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/sales", requirePermission("pos:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "pos");
    const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", ctx);

    const storeId = typeof req.query.storeId === "string" ? req.query.storeId : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 50)));

    const where: Prisma.StoreSaleWhereInput = {
      tenantId: ctx.tenantId,
      AND: [
        scopeWhere,
        ...(storeId ? [{ storeId }] : []),
        ...(status
          ? [{ status: status as StoreSaleStatus }]
          : [{ status: { not: "DRAFT" as StoreSaleStatus } }]),
        ...(q
          ? [
              {
                OR: [
                  { saleNumber: { contains: q, mode: "insensitive" as const } },
                  { walkInCustomerName: { contains: q, mode: "insensitive" as const } },
                  { customer: { businessName: { contains: q, mode: "insensitive" as const } } },
                ],
              },
            ]
          : []),
      ],
    };

    const [items, total] = await Promise.all([
      prisma.storeSale.findMany({
        where,
        orderBy: [{ saleDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: storeSaleSelectFields,
      }),
      prisma.storeSale.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatStoreSale),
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

router.get("/holds", requirePermission("pos:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "pos");
    const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", ctx);
    const storeId = typeof req.query.storeId === "string" ? req.query.storeId : undefined;

    const holds = await prisma.storeSale.findMany({
      where: {
        tenantId: ctx.tenantId,
        AND: [
          scopeWhere,
          { status: "DRAFT" },
          ...(storeId ? [{ storeId }] : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: storeSaleSelectFields,
    });

    res.status(200).json({
      success: true,
      data: {
        items: holds.map(formatStoreSale),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/holds",
  requirePermission("pos:create"),
  validateBody(createPosHoldSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createPosHoldSchema>;

      const { store, orderDiscountPct, subtotal, totalDiscount, totalTax, grossTotal, resolvedLines } =
        await preparePosCart(tenantId, ctx.roleCodes, body);

      const now = new Date();
      const savedHold = await prisma.$transaction(async (tx) => {
        if (body.holdId) {
          const existingHold = await tx.storeSale.findUnique({
            where: { tenantId_id: { tenantId, id: body.holdId } },
            select: { id: true, status: true },
          });
          if (existingHold && existingHold.status === "DRAFT") {
            await tx.storeSaleLine.deleteMany({
              where: { tenantId, storeSaleId: existingHold.id },
            });
            await tx.storeSale.update({
              where: { id: existingHold.id },
              data: {
                storeId: store.id,
                branchId: store.branchId,
                customerId: body.customerId ?? null,
                walkInCustomerName: body.customerId
                  ? null
                  : body.walkInCustomerName?.trim() || "Walk-in Customer",
                walkInCustomerPhone: body.customerId ? null : body.walkInCustomerPhone ?? null,
                employeeId: userId,
                saleDate: now,
                subtotal,
                orderDiscountPct,
                discountAmount: totalDiscount,
                taxAmount: totalTax,
                storeCreditApplied: 0,
                totalAmount: grossTotal,
              },
            });
            await tx.storeSaleLine.createMany({
              data: resolvedLines.map((l) => ({
                tenantId,
                storeSaleId: existingHold.id,
                productId: l.productId,
                productVariantId: l.productVariantId,
                quantity: l.quantity,
                unitPrice: l.unitPrice,
                discountPct: l.discountPct,
                discountAmount: l.discountAmount,
                taxPct: l.taxPct,
                taxAmount: l.taxAmount,
                lineTotal: l.lineTotal,
              })),
            });
            return tx.storeSale.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: existingHold.id } },
              select: storeSaleSelectFields,
            });
          }
        }

        const holdNumber = `HOLD-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
        const createdHold = await tx.storeSale.create({
          data: {
            tenantId,
            saleNumber: holdNumber,
            storeId: store.id,
            branchId: store.branchId,
            customerId: body.customerId ?? null,
            walkInCustomerName: body.customerId
              ? null
              : body.walkInCustomerName?.trim() || "Walk-in Customer",
            walkInCustomerPhone: body.customerId ? null : body.walkInCustomerPhone ?? null,
            employeeId: userId,
            saleDate: now,
            subtotal,
            orderDiscountPct,
            discountAmount: totalDiscount,
            taxAmount: totalTax,
            storeCreditApplied: 0,
            totalAmount: grossTotal,
            paymentMethod: null,
            cashTendered: null,
            changeAmount: null,
            paymentStatus: "PENDING",
            status: "DRAFT",
          },
          select: { id: true },
        });

        await tx.storeSaleLine.createMany({
          data: resolvedLines.map((l) => ({
            tenantId,
            storeSaleId: createdHold.id,
            productId: l.productId,
            productVariantId: l.productVariantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            discountAmount: l.discountAmount,
            taxPct: l.taxPct,
            taxAmount: l.taxAmount,
            lineTotal: l.lineTotal,
          })),
        });

        return tx.storeSale.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: createdHold.id } },
          select: storeSaleSelectFields,
        });
      });

      res.status(201).json({ success: true, data: formatStoreSale(savedHold) });
    } catch (err) {
      next(err);
    }
  }
);

router.delete("/holds/:holdId", requirePermission("pos:create"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const holdId = uuidSchema.parse(req.params.holdId);
    const existing = await prisma.storeSale.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: holdId } },
      select: { id: true, status: true },
    });
    if (!existing || existing.status !== "DRAFT") {
      throw new NotFoundError("Held bill not found");
    }
    await prisma.storeSale.delete({ where: { id: existing.id } });
    res.status(200).json({ success: true, data: { deleted: true, id: holdId } });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/sales",
  requirePermission("pos:create"),
  validateBody(createPosSaleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createPosSaleSchema>;

      const { store, orderDiscountPct, subtotal, totalDiscount, totalTax, grossTotal, resolvedLines } =
        await preparePosCart(tenantId, ctx.roleCodes, body);

      const created = await prisma.$transaction(async (tx) => {
        if (body.holdId) {
          await tx.storeSale.deleteMany({
            where: { tenantId, id: body.holdId, status: "DRAFT" },
          });
        }
        let storeCreditApplied = 0;
        let walletRecord: { id: string; balance: Prisma.Decimal; version: number } | null = null;

        if (body.applyStoreCredit && body.customerId) {
          walletRecord = await tx.customerStoreCredit.findUnique({
            where: { tenantId_customerId: { tenantId, customerId: body.customerId } },
            select: { id: true, balance: true, version: true },
          });
          if (walletRecord && Number(walletRecord.balance) > 0) {
            storeCreditApplied = round2(Math.min(Number(walletRecord.balance), grossTotal));
          }
        }

        const payableTotal = round2(Math.max(0, grossTotal - storeCreditApplied));
        const cashTendered =
          body.paymentMethod === "CASH" ? (body.cashTendered ?? payableTotal) : null;
        const changeAmount =
          body.paymentMethod === "CASH" && cashTendered !== null
            ? round2(Math.max(0, cashTendered - payableTotal))
            : null;

        const saleNumber = await nextTenantDocumentSequence(tx, tenantId, "STORE_SALE", "POS-");
        const now = new Date();

        const createdSale = await tx.storeSale.create({
          data: {
            tenantId,
            saleNumber,
            storeId: store.id,
            branchId: store.branchId,
            customerId: body.customerId ?? null,
            walkInCustomerName: body.customerId ? null : body.walkInCustomerName?.trim() || "Walk-in Customer",
            walkInCustomerPhone: body.customerId ? null : body.walkInCustomerPhone ?? null,
            employeeId: userId,
            saleDate: now,
            subtotal,
            orderDiscountPct,
            discountAmount: totalDiscount,
            taxAmount: totalTax,
            storeCreditApplied,
            totalAmount: payableTotal,
            paymentMethod: body.paymentMethod,
            cashTendered,
            changeAmount,
            paymentStatus: "COMPLETED",
            status: "COMPLETED",
          },
          select: { id: true },
        });

        // Deduct sellable stock per variant (store balance preferred, fallback to any tenant location with available stock)
        for (const line of resolvedLines) {
          let remainingToDeduct = line.quantity;

          const candidateBalances = await tx.stockBalance.findMany({
            where: {
              tenantId,
              productVariantId: line.productVariantId,
              availableQuantity: { gt: 0 },
            },
            orderBy: { availableQuantity: "desc" },
          });

          // Prioritize exact store match first
          candidateBalances.sort((a, b) => {
            if (a.storeId === store.id && b.storeId !== store.id) return -1;
            if (b.storeId === store.id && a.storeId !== store.id) return 1;
            return Number(b.availableQuantity) - Number(a.availableQuantity);
          });

          const totalAvailable = candidateBalances.reduce(
            (sum, b) => sum + Number(b.availableQuantity),
            0
          );
          if (totalAvailable + 0.0001 < remainingToDeduct) {
            throw new BadRequestError(
              `Insufficient unreserved stock for SKU ${line.sku} (available ${totalAvailable}, requested ${remainingToDeduct})`
            );
          }

          for (const bal of candidateBalances) {
            if (remainingToDeduct <= 0) break;
            const take = Math.min(Number(bal.availableQuantity), remainingToDeduct);
            remainingToDeduct -= take;

            const beforeQty = Number(bal.onHandQuantity);
            const afterQty = Math.max(0, beforeQty - take);
            const nextAvail = Math.max(0, Number(bal.availableQuantity) - take);

            const upd = await tx.stockBalance.updateMany({
              where: {
                tenantId,
                id: bal.id,
                version: bal.version,
                availableQuantity: { gte: take },
              },
              data: {
                onHandQuantity: afterQty,
                availableQuantity: nextAvail,
                version: { increment: 1 },
              },
            });
            if (upd.count === 0) {
              throw new ConflictError("Concurrent stock update during POS checkout; please retry");
            }

            await tx.stockMovement.create({
              data: {
                tenantId,
                productVariantId: line.productVariantId,
                warehouseId: bal.warehouseId,
                storeId: bal.storeId,
                movementType: "POS_SALE_OUT",
                quantity: take,
                quantityBefore: beforeQty,
                quantityAfter: afterQty,
                sourceDocumentType: "STORE_SALE",
                sourceDocumentId: createdSale.id,
                referenceNumber: saleNumber,
                reason: `POS bill at ${store.storeName}`,
                occurredAt: now,
                performedByUserId: userId,
              },
            });
          }
        }

        await tx.storeSaleLine.createMany({
          data: resolvedLines.map((l) => ({
            tenantId,
            storeSaleId: createdSale.id,
            productId: l.productId,
            productVariantId: l.productVariantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            discountAmount: l.discountAmount,
            taxPct: l.taxPct,
            taxAmount: l.taxAmount,
            lineTotal: l.lineTotal,
          })),
        });

        await tx.storeSalePayment.create({
          data: {
            tenantId,
            storeSaleId: createdSale.id,
            paymentMethod: body.paymentMethod,
            amount: payableTotal,
            cashTendered,
            changeAmount,
            referenceNumber: body.referenceNumber?.trim() || saleNumber,
            receivedByUserId: userId,
            paidAt: now,
          },
        });

        if (storeCreditApplied > 0 && walletRecord && body.customerId) {
          const newWalletBal = round2(Math.max(0, Number(walletRecord.balance) - storeCreditApplied));
          const updWallet = await tx.customerStoreCredit.updateMany({
            where: {
              tenantId,
              id: walletRecord.id,
              version: walletRecord.version,
              balance: { gte: storeCreditApplied },
            },
            data: { balance: newWalletBal, version: { increment: 1 } },
          });
          if (updWallet.count === 0) {
            throw new ConflictError("Concurrent store credit wallet update; please retry");
          }
          await tx.storeCreditTransaction.create({
            data: {
              tenantId,
              walletId: walletRecord.id,
              customerId: body.customerId,
              transactionType: "REDEEMED",
              amount: storeCreditApplied,
              balanceAfter: newWalletBal,
              storeSaleId: createdSale.id,
              remarks: `Redeemed against ${saleNumber}`,
              createdByUserId: userId,
            },
          });
        }

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "POS_SALE_COMPLETED",
            module: "pos",
            entityType: "StoreSale",
            entityId: createdSale.id,
            newValues: {
              saleNumber,
              storeId: store.id,
              totalAmount: payableTotal,
              storeCreditApplied,
              paymentMethod: body.paymentMethod,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return tx.storeSale.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: createdSale.id } },
          select: storeSaleSelectFields,
        });
      });

      res.status(201).json({ success: true, data: formatStoreSale(created) });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/sales/:saleId", requirePermission("pos:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const saleId = uuidSchema.parse(req.params.saleId);
    const sale = await prisma.storeSale.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: saleId } },
      select: storeSaleSelectFields,
    });
    if (!sale) throw new NotFoundError("POS sale record not found");
    res.status(200).json({ success: true, data: formatStoreSale(sale) });
  } catch (err) {
    next(err);
  }
});

export default router;
