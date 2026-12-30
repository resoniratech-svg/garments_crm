import { Router } from "express";
import { z } from "zod";
import type { QuotationStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import {
  createQuotation,
  getQuotationById,
  listQuotations,
  updateQuotationStatus,
} from "./quotations.service.js";
import { convertQuotationToSalesOrder } from "./salesOrders.service.js";

const router: Router = Router();

const lineSchema = z
  .object({
    productId: uuidSchema.optional(),
    productVariantId: uuidSchema.nullable().optional(),
    description: z.string().trim().max(300).optional(),
    quantity: z.number().positive("Quantity must be positive").max(9999999),
    unitPrice: z.number().min(0).max(999999999).optional(),
    discountPercentage: z.number().min(0).max(100).optional(),
    taxRate: z.number().min(0).max(100).optional(),
  })
  .refine((l) => Boolean(l.productId || l.productVariantId), {
    message: "productId or productVariantId is required",
  });

const createQuotationSchema = z.object({
  customerId: uuidSchema,
  branchId: uuidSchema.nullable().optional(),
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validUntil must be YYYY-MM-DD"),
  deliveryTimeline: z.string().trim().max(120).nullable().optional(),
  termsAndConditions: z.string().trim().max(4000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  submitForApproval: z.boolean().optional(),
  lines: z.array(lineSchema).min(1).max(200),
});

const statusUpdateSchema = z.object({
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"]),
  remarks: z.string().trim().max(1000).nullable().optional(),
  version: z.number().int().positive().optional(),
});

const convertSchema = z.object({
  expectedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  paymentTerms: z.string().trim().max(150).nullable().optional(),
  warehouseId: uuidSchema.nullable().optional(),
  confirmImmediately: z.boolean().optional(),
});

router.use(authenticateTenant);

router.get("/", requireAnyPermission(["sales:read", "quotations:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum([
              "DRAFT",
              "PENDING_APPROVAL",
              "SENT",
              "ACCEPTED",
              "REJECTED",
              "EXPIRED",
              "CONVERTED",
            ])
            .parse(req.query.status.toUpperCase()) as QuotationStatus)
        : undefined;
    const customerId =
      typeof req.query.customerId === "string"
        ? uuidSchema.parse(req.query.customerId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listQuotations(ctx, {
      q,
      status,
      customerId,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requireAnyPermission(["sales:create", "quotations:create"]),
  validateBody(createQuotationSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createQuotation(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:quotationId", requireAnyPermission(["sales:read", "quotations:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const quotationId = uuidSchema.parse(req.params.quotationId);
    const data = await getQuotationById(ctx, quotationId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:quotationId/status",
  requireAnyPermission(["sales:update", "quotations:update"]),
  validateBody(statusUpdateSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const quotationId = uuidSchema.parse(req.params.quotationId);
      const data = await updateQuotationStatus(ctx, quotationId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:quotationId/review",
  requirePermission("sales:approve"),
  validateBody(
    z.object({
      decision: z.enum(["SENT", "ACCEPTED", "REJECTED"]),
      remarks: z.string().trim().max(1000).nullable().optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const quotationId = uuidSchema.parse(req.params.quotationId);
      const data = await updateQuotationStatus(ctx, quotationId, {
        status: req.body.decision,
        remarks: req.body.remarks,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:quotationId/convert-to-order",
  requireAnyPermission(["sales:create", "quotations:create"]),
  validateBody(convertSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const quotationId = uuidSchema.parse(req.params.quotationId);
      const data = await convertQuotationToSalesOrder(ctx, quotationId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
