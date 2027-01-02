import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import { toIsoDateString } from "../crm/crmShared.js";

const router: Router = Router();

const createClosingSchema = z.object({
  storeId: uuidSchema,
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "businessDate must be YYYY-MM-DD").optional(),
  openingCash: z.number().min(0).max(999999999),
  actualClosingCash: z.number().min(0).max(999999999),
  remarks: z.string().trim().max(2000).nullable().optional(),
});

const closingSelectFields = {
  id: true,
  tenantId: true,
  closingNumber: true,
  storeId: true,
  businessDate: true,
  openedByUserId: true,
  closedByUserId: true,
  approvedByUserId: true,
  transactionsCount: true,
  openingCash: true,
  totalCashSales: true,
  cardTotal: true,
  upiTotal: true,
  otherNonCashTotal: true,
  totalNonCashSales: true,
  grossSales: true,
  totalRefunds: true,
  expectedClosingCash: true,
  actualClosingCash: true,
  cashDifference: true,
  status: true,
  openedAt: true,
  closedAt: true,
  approvedAt: true,
  remarks: true,
  store: { select: { id: true, storeName: true } },
  openedByUser: { select: { id: true, firstName: true, lastName: true } },
  closedByUser: { select: { id: true, firstName: true, lastName: true } },
  approvedByUser: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.StoreDailyClosingSelect;

type SelectedClosing = Prisma.StoreDailyClosingGetPayload<{ select: typeof closingSelectFields }>;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function formatClosing(c: SelectedClosing) {
  const actorUser = c.closedByUser ?? c.openedByUser;
  return {
    id: c.id,
    tenantId: c.tenantId,
    closingNumber: c.closingNumber ?? c.id.slice(0, 8).toUpperCase(),
    storeId: c.storeId,
    storeName: c.store.storeName,
    date: toIsoDateString(c.businessDate),
    cashierName: `${actorUser.firstName} ${actorUser.lastName}`.trim(),
    approvedByName: c.approvedByUser
      ? `${c.approvedByUser.firstName} ${c.approvedByUser.lastName}`.trim()
      : null,
    transactionsCount: c.transactionsCount,
    openingFloat: Number(c.openingCash),
    cashTotal: Number(c.totalCashSales),
    cardTotal: Number(c.cardTotal),
    upiTotal: Number(c.upiTotal),
    otherTotal: Number(c.otherNonCashTotal),
    grossSales: Number(c.grossSales),
    refundsTotal: Number(c.totalRefunds),
    expectedCash: Number(c.expectedClosingCash),
    countedCash:
      c.actualClosingCash !== null
        ? Number(c.actualClosingCash)
        : Number(c.expectedClosingCash),
    variance: c.cashDifference !== null ? Number(c.cashDifference) : 0,
    notes: c.remarks ?? "",
    status: c.status,
    closedAt: c.closedAt ? c.closedAt.toISOString() : c.openedAt.toISOString(),
    approvedAt: c.approvedAt,
  };
}

async function computeShiftTotals(
  tenantId: string,
  storeId: string,
  dateIso: string
) {
  const start = new Date(`${dateIso}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 86400_000);

  const [sales, cashReturns] = await Promise.all([
    prisma.storeSale.findMany({
      where: {
        tenantId,
        storeId,
        saleDate: { gte: start, lt: end },
        status: { notIn: ["VOID", "DRAFT"] },
      },
      select: {
        id: true,
        paymentMethod: true,
        totalAmount: true,
      },
    }),
    prisma.return.findMany({
      where: {
        tenantId,
        storeId,
        status: "COMPLETED",
        resolution: "REFUND",
        approvedAt: { gte: start, lt: end },
      },
      select: {
        refundAmount: true,
      },
    }),
  ]);

  let cashTotal = 0;
  let cardTotal = 0;
  let upiTotal = 0;
  let otherTotal = 0;

  for (const s of sales) {
    const amt = Number(s.totalAmount);
    if (s.paymentMethod === "CASH") cashTotal += amt;
    else if (s.paymentMethod === "CARD") cardTotal += amt;
    else if (s.paymentMethod === "UPI") upiTotal += amt;
    else otherTotal += amt;
  }

  cashTotal = round2(cashTotal);
  cardTotal = round2(cardTotal);
  upiTotal = round2(upiTotal);
  otherTotal = round2(otherTotal);
  const totalNonCashSales = round2(cardTotal + upiTotal + otherTotal);
  const grossSales = round2(cashTotal + totalNonCashSales);
  const totalRefunds = round2(cashReturns.reduce((s, r) => s + Number(r.refundAmount), 0));

  return {
    transactionsCount: sales.length,
    cashTotal,
    cardTotal,
    upiTotal,
    otherTotal,
    totalNonCashSales,
    grossSales,
    totalRefunds,
  };
}

router.use(authenticateTenant);

router.get("/summary", requirePermission("pos:daily_closing"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const storeId = uuidSchema.parse(req.query.storeId);
    const dateIso =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);

    const store = await prisma.store.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: storeId } },
      select: { id: true, storeName: true },
    });
    if (!store) throw new BadRequestError("Referenced store does not belong to this tenant");

    const totals = await computeShiftTotals(ctx.tenantId, storeId, dateIso);
    res.status(200).json({
      success: true,
      data: {
        storeId: store.id,
        storeName: store.storeName,
        date: dateIso,
        ...totals,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", requirePermission("pos:daily_closing"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const storeId = typeof req.query.storeId === "string" ? req.query.storeId : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 50)));

    const where: Prisma.StoreDailyClosingWhereInput = {
      tenantId: ctx.tenantId,
      ...(storeId ? { storeId } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.storeDailyClosing.findMany({
        where,
        orderBy: [{ businessDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: closingSelectFields,
      }),
      prisma.storeDailyClosing.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatClosing),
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

router.post(
  "/",
  requirePermission("pos:daily_closing"),
  validateBody(createClosingSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createClosingSchema>;
      const dateIso = body.businessDate ?? new Date().toISOString().slice(0, 10);
      const businessDate = new Date(`${dateIso}T00:00:00.000Z`);

      const store = await prisma.store.findUnique({
        where: { tenantId_id: { tenantId, id: body.storeId } },
        select: { id: true, storeName: true },
      });
      if (!store) throw new BadRequestError("Referenced store does not belong to this tenant");

      const existing = await prisma.storeDailyClosing.findUnique({
        where: { tenantId_storeId_businessDate: { tenantId, storeId: store.id, businessDate } },
      });
      if (existing && (existing.status === "APPROVED" || existing.status === "CLOSED")) {
        throw new BadRequestError(`Shift closing for ${dateIso} at ${store.storeName} is already ${existing.status}`);
      }

      const totals = await computeShiftTotals(tenantId, store.id, dateIso);
      const expectedClosingCash = round2(
        body.openingCash + totals.cashTotal - totals.totalRefunds
      );
      const cashDifference = round2(body.actualClosingCash - expectedClosingCash);
      const now = new Date();

      const saved = await prisma.$transaction(async (tx) => {
        if (existing) {
          return tx.storeDailyClosing.update({
            where: { id: existing.id },
            data: {
              closedByUserId: userId,
              transactionsCount: totals.transactionsCount,
              openingCash: body.openingCash,
              totalCashSales: totals.cashTotal,
              cardTotal: totals.cardTotal,
              upiTotal: totals.upiTotal,
              otherNonCashTotal: totals.otherTotal,
              totalNonCashSales: totals.totalNonCashSales,
              grossSales: totals.grossSales,
              totalRefunds: totals.totalRefunds,
              expectedClosingCash,
              actualClosingCash: body.actualClosingCash,
              cashDifference,
              status: "SUBMITTED",
              closedAt: now,
              remarks: body.remarks?.trim() || null,
              version: { increment: 1 },
            },
            select: closingSelectFields,
          });
        }

        const closingNumber = `EOD-${dateIso.replace(/-/g, "")}-${store.id.slice(0, 6).toUpperCase()}`;
        const closing = await tx.storeDailyClosing.create({
          data: {
            tenantId,
            closingNumber,
            storeId: store.id,
            businessDate,
            openedByUserId: userId,
            closedByUserId: userId,
            transactionsCount: totals.transactionsCount,
            openingCash: body.openingCash,
            totalCashSales: totals.cashTotal,
            cardTotal: totals.cardTotal,
            upiTotal: totals.upiTotal,
            otherNonCashTotal: totals.otherTotal,
            totalNonCashSales: totals.totalNonCashSales,
            grossSales: totals.grossSales,
            totalRefunds: totals.totalRefunds,
            expectedClosingCash,
            actualClosingCash: body.actualClosingCash,
            cashDifference,
            status: "SUBMITTED",
            closedAt: now,
            remarks: body.remarks?.trim() || null,
          },
          select: closingSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "DAILY_CLOSING_SUBMITTED",
            module: "pos",
            entityType: "StoreDailyClosing",
            entityId: closing.id,
            newValues: {
              closingNumber,
              storeId: store.id,
              businessDate: dateIso,
              grossSales: totals.grossSales,
              cashDifference,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return closing;
      });

      res.status(existing ? 200 : 201).json({ success: true, data: formatClosing(saved) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:closingId/approve",
  requirePermission("pos:daily_closing"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const closingId = uuidSchema.parse(req.params.closingId);

      const existing = await prisma.storeDailyClosing.findUnique({
        where: { tenantId_id: { tenantId, id: closingId } },
      });
      if (!existing) throw new NotFoundError("Daily closing record not found");
      if (existing.status === "APPROVED") {
        throw new BadRequestError("Daily closing is already approved");
      }

      const now = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        const c = await tx.storeDailyClosing.update({
          where: { id: closingId },
          data: {
            status: "APPROVED",
            approvedByUserId: userId,
            approvedAt: now,
            version: { increment: 1 },
          },
          select: closingSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "DAILY_CLOSING_APPROVED",
            module: "pos",
            entityType: "StoreDailyClosing",
            entityId: closingId,
            ipAddress: ctx.ipAddress,
          },
        });

        return c;
      });

      res.status(200).json({ success: true, data: formatClosing(updated) });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
