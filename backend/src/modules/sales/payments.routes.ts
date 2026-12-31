import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import type { PaymentMethod, PaymentStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { BadRequestError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission } from "../../middleware/auth.js";
import {
  buildScopedWhere,
  nextTenantDocumentSequence,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateOptionalTenantBranch,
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

const createPaymentSchema = z.object({
  customerId: uuidSchema,
  branchId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  amount: z.number().positive("Payment amount must be positive").max(999999999),
  paymentMethod: paymentMethodSchema,
  transactionReference: z.string().trim().max(150).nullable().optional(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
  allocations: z
    .array(
      z.object({
        invoiceId: uuidSchema,
        allocatedAmount: z.number().positive("Allocation amount must be positive").max(999999999),
      })
    )
    .max(100)
    .optional(),
});

const paymentSelectFields = {
  id: true,
  tenantId: true,
  paymentNumber: true,
  customerId: true,
  branchId: true,
  storeId: true,
  amount: true,
  currency: true,
  paymentDate: true,
  paymentMethod: true,
  transactionReference: true,
  paymentStatus: true,
  remarks: true,
  receivedByUserId: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, customerCode: true, businessName: true } },
  branch: { select: { id: true, branchName: true } },
  receivedByUser: { select: { id: true, firstName: true, lastName: true } },
  allocations: {
    select: {
      id: true,
      invoiceId: true,
      allocatedAmount: true,
      allocatedAt: true,
      invoice: { select: { id: true, invoiceNumber: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

type SelectedPayment = Prisma.PaymentGetPayload<{ select: typeof paymentSelectFields }>;

function formatPayment(p: SelectedPayment) {
  return {
    id: p.id,
    tenantId: p.tenantId,
    paymentNumber: p.paymentNumber,
    customerId: p.customerId,
    customerName: p.customer.businessName,
    customerCode: p.customer.customerCode,
    branchId: p.branchId,
    branchName: p.branch?.branchName ?? null,
    storeId: p.storeId,
    amount: Number(p.amount),
    currency: p.currency,
    date: toIsoDateString(p.paymentDate),
    paymentDate: p.paymentDate,
    paymentMethod: p.paymentMethod,
    transactionReference: p.transactionReference,
    paymentStatus: p.paymentStatus,
    remarks: p.remarks,
    receivedByUserId: p.receivedByUserId,
    receivedByName: `${p.receivedByUser.firstName} ${p.receivedByUser.lastName}`.trim(),
    allocations: p.allocations.map((a) => ({
      id: a.id,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoice.invoiceNumber,
      allocatedAmount: Number(a.allocatedAmount),
    })),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

router.use(authenticateTenant);

router.get("/", requireAnyPermission(["billing:read", "payments:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "billing", ["payments", "sales"]);
    const scopeWhere = buildScopedWhere(scope, "receivedByUserId", "branchId", ctx);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
    const customerId =
      typeof req.query.customerId === "string"
        ? uuidSchema.parse(req.query.customerId)
        : undefined;
    const paymentStatus =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum(["PENDING", "COMPLETED", "FAILED", "REVERSED"])
            .parse(req.query.status.toUpperCase()) as PaymentStatus)
        : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));

    const where: Prisma.PaymentWhereInput = {
      tenantId: ctx.tenantId,
      ...(scopeWhere as Prisma.PaymentWhereInput),
      ...(customerId ? { customerId } : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(q
        ? {
            OR: [
              { paymentNumber: { contains: q, mode: "insensitive" } },
              { transactionReference: { contains: q, mode: "insensitive" } },
              { customer: { businessName: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: paymentSelectFields,
      }),
      prisma.payment.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatPayment),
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
  requireAnyPermission(["billing:create", "payments:create"]),
  validateBody(createPaymentSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createPaymentSchema>;

      const customer = await prisma.customer.findUnique({
        where: { tenantId_id: { tenantId, id: body.customerId } },
        select: { id: true, branchId: true },
      });
      if (!customer) {
        throw new BadRequestError("Referenced customer does not belong to this tenant");
      }

      const tenantProfile = await prisma.tenantProfile.findUnique({
        where: { tenantId },
        select: { currency: true },
      });

      let branchId = body.branchId ?? customer.branchId;
      await validateOptionalTenantBranch(tenantId, branchId);
      if (!branchId) {
        const fallbackBranch = await prisma.branch.findFirst({
          where: { tenantId, status: "ACTIVE" },
          orderBy: [{ isHeadOffice: "desc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        if (!fallbackBranch) {
          throw new BadRequestError("An active branch is required to record a payment");
        }
        branchId = fallbackBranch.id;
      }

      const allocations = body.allocations ?? [];
      const totalAllocated = allocations.reduce((s, a) => s + a.allocatedAmount, 0);
      if (totalAllocated > body.amount + 0.01) {
        throw new BadRequestError("Total allocated amount cannot exceed payment amount");
      }

      const paymentDate = body.paymentDate
        ? new Date(`${body.paymentDate}T00:00:00.000Z`)
        : new Date();

      const created = await prisma.$transaction(async (tx) => {
        const paymentNumber = await nextTenantDocumentSequence(tx, tenantId, "PAYMENT", "PAY-");

        for (const alloc of allocations) {
          const inv = await tx.invoice.findFirst({
            where: { tenantId, id: alloc.invoiceId, customerId: customer.id },
          });
          if (!inv) {
            throw new BadRequestError("Allocated invoice not found for this customer");
          }
          const outstanding = Number(inv.balanceAmount);
          if (alloc.allocatedAmount > outstanding + 0.01) {
            throw new BadRequestError(
              `Allocation (${alloc.allocatedAmount}) exceeds outstanding balance (${outstanding}) on ${inv.invoiceNumber}`
            );
          }

          const newPaid = Math.round((Number(inv.amountPaid) + alloc.allocatedAmount + Number.EPSILON) * 100) / 100;
          const newBal = Math.max(
            0,
            Math.round((Number(inv.totalAmount) - newPaid + Number.EPSILON) * 100) / 100
          );
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              amountPaid: newPaid,
              balanceAmount: newBal,
              status: newBal <= 0.01 ? "PAID" : "PARTIALLY_PAID",
              version: { increment: 1 },
            },
          });
        }

        const createdPayment = await tx.payment.create({
          data: {
            tenantId,
            paymentNumber,
            customerId: customer.id,
            branchId: branchId!,
            storeId: body.storeId ?? null,
            amount: body.amount,
            currency: tenantProfile?.currency ?? "INR",
            paymentDate,
            paymentMethod: body.paymentMethod,
            transactionReference: body.transactionReference?.trim() || null,
            paymentStatus: "COMPLETED",
            remarks: body.remarks?.trim() || null,
            receivedByUserId: userId,
          },
          select: { id: true },
        });

        if (allocations.length > 0) {
          await tx.paymentAllocation.createMany({
            data: allocations.map((a) => ({
              tenantId,
              paymentId: createdPayment.id,
              invoiceId: a.invoiceId,
              allocatedAmount: a.allocatedAmount,
            })),
          });
        }

        const payment = await tx.payment.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: createdPayment.id } },
          select: paymentSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "PAYMENT_RECORDED",
            module: "billing",
            entityType: "Payment",
            entityId: payment.id,
            newValues: {
              paymentNumber,
              customerId: customer.id,
              amount: body.amount,
              allocationsCount: allocations.length,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return payment;
      });

      res.status(201).json({ success: true, data: formatPayment(created) });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
