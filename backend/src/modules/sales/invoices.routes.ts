import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import type { InvoiceStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import {
  buildScopedWhere,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateOptionalTenantBranch,
} from "../crm/crmShared.js";

const router: Router = Router();

const createInvoiceLineSchema = z
  .object({
    productId: uuidSchema.optional(),
    productVariantId: uuidSchema.nullable().optional(),
    description: z.string().trim().max(255).optional(),
    quantity: z.number().positive().max(9999999),
    unitPrice: z.number().min(0).max(999999999).optional(),
    discountPercentage: z.number().min(0).max(100).optional(),
    taxRate: z.number().min(0).max(100).optional(),
  })
  .refine((l) => Boolean(l.productId || l.productVariantId), {
    message: "productId or productVariantId is required",
  });

const createInvoiceSchema = z.object({
  customerId: uuidSchema.optional(),
  salesOrderId: uuidSchema.nullable().optional(),
  quotationId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
  paymentTerms: z.string().trim().max(150).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  lines: z.array(createInvoiceLineSchema).max(200).optional(),
});

const invoiceSelectFields = {
  id: true,
  tenantId: true,
  invoiceNumber: true,
  customerId: true,
  salesOrderId: true,
  quotationId: true,
  branchId: true,
  storeId: true,
  issueDate: true,
  dueDate: true,
  subtotal: true,
  discountAmount: true,
  taxAmount: true,
  totalAmount: true,
  amountPaid: true,
  balanceAmount: true,
  currency: true,
  paymentTerms: true,
  status: true,
  sellerSnapshot: true,
  customerSnapshot: true,
  notes: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, customerCode: true, businessName: true, phone: true } },
  salesOrder: { select: { id: true, orderNumber: true } },
  branch: { select: { id: true, branchName: true } },
  store: { select: { id: true, storeName: true } },
  createdByUser: { select: { id: true, firstName: true, lastName: true } },
  lines: {
    select: {
      id: true,
      productId: true,
      productVariantId: true,
      description: true,
      quantity: true,
      unitPrice: true,
      discountAmount: true,
      taxRate: true,
      taxAmount: true,
      lineTotal: true,
      product: { select: { id: true, productCode: true, productName: true } },
      productVariant: { select: { id: true, sku: true, variantName: true } },
    },
  },
} satisfies Prisma.InvoiceSelect;

type SelectedInvoice = Prisma.InvoiceGetPayload<{ select: typeof invoiceSelectFields }>;

function formatInvoice(inv: SelectedInvoice) {
  return {
    id: inv.id,
    tenantId: inv.tenantId,
    invoiceNumber: inv.invoiceNumber,
    customerId: inv.customerId,
    customerName: inv.customer.businessName,
    customerCode: inv.customer.customerCode,
    salesOrderId: inv.salesOrderId,
    orderNumber: inv.salesOrder?.orderNumber ?? null,
    quotationId: inv.quotationId,
    branchId: inv.branchId,
    branchName: inv.branch?.branchName ?? null,
    storeId: inv.storeId,
    storeName: inv.store?.storeName ?? null,
    issueDate: toIsoDateString(inv.issueDate),
    dueDate: toIsoDateString(inv.dueDate),
    subtotal: Number(inv.subtotal),
    discountAmount: Number(inv.discountAmount),
    taxAmount: Number(inv.taxAmount),
    totalAmount: Number(inv.totalAmount),
    amountPaid: Number(inv.amountPaid),
    balanceAmount: Number(inv.balanceAmount),
    currency: inv.currency,
    paymentTerms: inv.paymentTerms,
    status: inv.status,
    sellerSnapshot: inv.sellerSnapshot,
    customerSnapshot: inv.customerSnapshot,
    notes: inv.notes,
    createdByUserId: inv.createdByUserId,
    createdByName: `${inv.createdByUser.firstName} ${inv.createdByUser.lastName}`.trim(),
    lines: inv.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productName: l.product.productName,
      productVariantId: l.productVariantId,
      sku: l.productVariant?.sku ?? null,
      description: l.description,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      discountAmount: Number(l.discountAmount),
      taxRate: Number(l.taxRate),
      taxAmount: Number(l.taxAmount),
      lineTotal: Number(l.lineTotal),
    })),
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
  };
}

router.use(authenticateTenant);
router.use(requireAnyPermission(["billing:read", "invoices:read"]));

router.get("/", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "billing", ["invoices", "sales"]);
    const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", ctx);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum([
              "DRAFT",
              "UNPAID",
              "PARTIALLY_PAID",
              "PAID",
              "OVERDUE",
              "CANCELLED",
              "VOID",
            ])
            .parse(req.query.status.toUpperCase()) as InvoiceStatus)
        : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));

    const where: Prisma.InvoiceWhereInput = {
      tenantId: ctx.tenantId,
      ...(scopeWhere as Prisma.InvoiceWhereInput),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q, mode: "insensitive" } },
              { customer: { businessName: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: invoiceSelectFields,
      }),
      prisma.invoice.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatInvoice),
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
  requireAnyPermission(["billing:create", "invoices:create"]),
  validateBody(createInvoiceSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createInvoiceSchema>;

      let salesOrder:
        | (Prisma.SalesOrderGetPayload<{ include: { lines: true } }>)
        | null = null;
      if (body.salesOrderId) {
        salesOrder = await prisma.salesOrder.findUnique({
          where: { tenantId_id: { tenantId, id: body.salesOrderId } },
          include: { lines: true },
        });
        if (!salesOrder) {
          throw new BadRequestError("Referenced salesOrderId does not belong to this tenant");
        }
      }

      const customerId = body.customerId ?? salesOrder?.customerId;
      if (!customerId) {
        throw new BadRequestError("customerId or salesOrderId is required");
      }

      const customer = await prisma.customer.findUnique({
        where: { tenantId_id: { tenantId, id: customerId } },
        select: {
          id: true,
          customerCode: true,
          businessName: true,
          contactPerson: true,
          phone: true,
          email: true,
          address: true,
          city: true,
          state: true,
          taxId: true,
          branchId: true,
        },
      });
      if (!customer) throw new BadRequestError("Referenced customer does not belong to this tenant");

      const tenantProfile = await prisma.tenantProfile.findUnique({
        where: { tenantId },
        select: {
          displayName: true,
          legalName: true,
          taxRegistrationNumber: true,
          registeredAddress: true,
          currency: true,
        },
      });

      let branchId = body.branchId ?? salesOrder?.branchId ?? customer.branchId;
      await validateOptionalTenantBranch(tenantId, branchId);
      if (!branchId) {
        const fallbackBranch = await prisma.branch.findFirst({
          where: { tenantId, status: "ACTIVE" },
          orderBy: [{ isHeadOffice: "desc" }, { createdAt: "asc" }],
          select: { id: true },
        });
        if (!fallbackBranch) {
          throw new BadRequestError("An active branch is required to create an invoice");
        }
        branchId = fallbackBranch.id;
      }

      const issueDate = body.issueDate
        ? parseIsoDateOnly(body.issueDate, "issueDate")
        : parseIsoDateOnly(new Date().toISOString().slice(0, 10), "issueDate");
      const dueDate = parseIsoDateOnly(body.dueDate, "dueDate");

      const inputLines = body.lines ?? [];
      if (inputLines.length === 0 && !salesOrder) {
        throw new BadRequestError("At least one invoice line item or salesOrderId is required");
      }

      let subtotal = 0;
      let totalDiscount = 0;
      let totalTax = 0;
      const lineCreates: Array<{
        productId: string;
        productVariantId: string;
        description: string;
        quantity: number;
        unitPrice: number;
        discountAmount: number;
        taxRate: number;
        taxAmount: number;
        lineTotal: number;
      }> = [];

      if (inputLines.length > 0) {
        for (const item of inputLines) {
          const variant = item.productVariantId
            ? await prisma.productVariant.findUnique({
                where: { tenantId_id: { tenantId, id: item.productVariantId } },
                include: { product: { select: { id: true, productName: true } } },
              })
            : await prisma.productVariant.findFirst({
                where: { tenantId, productId: item.productId! },
                include: { product: { select: { id: true, productName: true } } },
              });
          if (!variant) {
            throw new BadRequestError("Referenced product variant does not belong to this tenant");
          }
          const unitPrice = item.unitPrice ?? Number(variant.sellingPrice);
          const discPct = item.discountPercentage ?? 0;
          const taxRate = item.taxRate ?? 5;
          const gross = item.quantity * unitPrice;
          const discAmt = Math.round(((gross * discPct) / 100 + Number.EPSILON) * 100) / 100;
          const taxable = gross - discAmt;
          const taxAmt = Math.round(((taxable * taxRate) / 100 + Number.EPSILON) * 100) / 100;
          const lineTotal = Math.round((taxable + taxAmt + Number.EPSILON) * 100) / 100;

          subtotal += gross;
          totalDiscount += discAmt;
          totalTax += taxAmt;
          lineCreates.push({
            productId: variant.productId,
            productVariantId: variant.id,
            description:
              item.description?.trim() || `${variant.product.productName} (${variant.sku})`,
            quantity: item.quantity,
            unitPrice,
            discountAmount: discAmt,
            taxRate,
            taxAmount: taxAmt,
            lineTotal,
          });
        }
      } else if (salesOrder) {
        for (const soLine of salesOrder.lines) {
          if (!soLine.productVariantId) continue;
          const qty = Number(soLine.orderedQuantity);
          const unitPrice = Number(soLine.unitPrice);
          const discAmt = Number(soLine.discountAmount);
          const taxAmt = Number(soLine.taxAmount);
          const taxable = Math.max(0.01, qty * unitPrice - discAmt);
          const taxRate =
            Math.round(((taxAmt / taxable) * 100 + Number.EPSILON) * 100) / 100;

          subtotal += qty * unitPrice;
          totalDiscount += discAmt;
          totalTax += taxAmt;
          lineCreates.push({
            productId: soLine.productId,
            productVariantId: soLine.productVariantId,
            description: soLine.description || "Sales Order Line",
            quantity: qty,
            unitPrice,
            discountAmount: discAmt,
            taxRate,
            taxAmount: taxAmt,
            lineTotal: Number(soLine.lineTotal),
          });
        }
      }

      if (lineCreates.length === 0) {
        throw new BadRequestError("At least one valid invoice line is required");
      }

      subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
      totalDiscount = Math.round((totalDiscount + Number.EPSILON) * 100) / 100;
      totalTax = Math.round((totalTax + Number.EPSILON) * 100) / 100;
      const totalAmount =
        Math.round((subtotal - totalDiscount + totalTax + Number.EPSILON) * 100) / 100;

      const created = await prisma.$transaction(async (tx) => {
        const invoiceNumber = await nextTenantDocumentSequence(tx, tenantId, "INVOICE", "INV-");

        const createdInv = await tx.invoice.create({
          data: {
            tenantId,
            invoiceNumber,
            customerId: customer.id,
            salesOrderId: salesOrder?.id ?? null,
            quotationId: body.quotationId ?? salesOrder?.quotationId ?? null,
            branchId: branchId!,
            storeId: body.storeId ?? salesOrder?.storeId ?? null,
            issueDate,
            dueDate,
            subtotal,
            discountAmount: totalDiscount,
            taxAmount: totalTax,
            totalAmount,
            amountPaid: 0,
            balanceAmount: totalAmount,
            currency: tenantProfile?.currency ?? salesOrder?.currency ?? "INR",
            paymentTerms: body.paymentTerms ?? salesOrder?.paymentTerms ?? "Net 15 Days",
            status: "UNPAID",
            sellerSnapshot: {
              name: tenantProfile?.displayName ?? "Company",
              legalName: tenantProfile?.legalName ?? tenantProfile?.displayName ?? "",
              taxId: tenantProfile?.taxRegistrationNumber ?? "",
              address: tenantProfile?.registeredAddress ?? null,
            } as Prisma.InputJsonValue,
            customerSnapshot: {
              code: customer.customerCode,
              businessName: customer.businessName,
              contactPerson: customer.contactPerson,
              phone: customer.phone,
              email: customer.email ?? "",
              address: customer.address ?? "",
              city: customer.city ?? "",
              state: customer.state ?? "",
              taxId: customer.taxId ?? "",
            } as Prisma.InputJsonValue,
            notes: body.notes?.trim() || null,
            createdByUserId: userId,
          },
          select: { id: true },
        });

        await tx.invoiceLine.createMany({
          data: lineCreates.map((l) => ({
            tenantId,
            invoiceId: createdInv.id,
            ...l,
          })),
        });

        const inv = await tx.invoice.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: createdInv.id } },
          select: invoiceSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "INVOICE_CREATED",
            module: "billing",
            entityType: "Invoice",
            entityId: inv.id,
            newValues: {
              invoiceNumber,
              customerId: customer.id,
              totalAmount,
              salesOrderId: salesOrder?.id ?? null,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return inv;
      });

      res.status(201).json({ success: true, data: formatInvoice(created) });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:invoiceId", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "billing", ["invoices", "sales"]);
    const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", ctx);
    const invoiceId = uuidSchema.parse(req.params.invoiceId);

    const item = await prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        tenantId: ctx.tenantId,
        ...(scopeWhere as Prisma.InvoiceWhereInput),
      },
      select: invoiceSelectFields,
    });
    if (!item) throw new NotFoundError("Invoice not found");
    res.status(200).json({ success: true, data: formatInvoice(item) });
  } catch (err) {
    next(err);
  }
});

export default router;
