import { Router } from "express";
import { z } from "zod";
import type { SalesOrderStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  getSalesOrderById,
  listSalesOrders,
  reviewSalesOrder,
} from "./salesOrders.service.js";

const router: Router = Router();

const orderLineSchema = z
  .object({
    productId: uuidSchema.optional(),
    productVariantId: uuidSchema.nullable().optional(),
    description: z.string().trim().max(300).optional(),
    orderedQuantity: z.number().positive("Quantity must be positive").max(9999999),
    unitPrice: z.number().min(0).max(999999999).optional(),
    discountAmount: z.number().min(0).max(999999999).optional(),
    taxAmount: z.number().min(0).max(999999999).optional(),
  })
  .refine((l) => Boolean(l.productId || l.productVariantId), {
    message: "productId or productVariantId is required",
  });

const createOrderSchema = z.object({
  customerId: uuidSchema,
  branchId: uuidSchema.nullable().optional(),
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  paymentTerms: z.string().trim().max(150).nullable().optional(),
  confirmImmediately: z.boolean().optional(),
  lines: z.array(orderLineSchema).min(1).max(200),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().min(1, "Cancellation reason is required").max(1000),
});

const reviewOrderSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().max(1000).nullable().optional(),
});

router.use(authenticateTenant);

router.get("/", requireAnyPermission(["sales:read", "sales_orders:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum([
              "DRAFT",
              "PENDING_APPROVAL",
              "CONFIRMED",
              "PARTIALLY_FULFILLED",
              "FULFILLED",
              "CANCELLED",
            ])
            .parse(req.query.status.toUpperCase()) as SalesOrderStatus)
        : undefined;
    const customerId =
      typeof req.query.customerId === "string"
        ? uuidSchema.parse(req.query.customerId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listSalesOrders(ctx, {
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
  requireAnyPermission(["sales:create", "sales_orders:create"]),
  validateBody(createOrderSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createSalesOrder(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:orderId", requireAnyPermission(["sales:read", "sales_orders:read"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const orderId = uuidSchema.parse(req.params.orderId);
    const data = await getSalesOrderById(ctx, orderId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/:orderId/confirm", requireAnyPermission(["sales:update", "sales_orders:update"]), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const orderId = uuidSchema.parse(req.params.orderId);
    const data = await confirmSalesOrder(ctx, orderId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:orderId/review",
  requirePermission("sales:approve"),
  validateBody(reviewOrderSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const orderId = uuidSchema.parse(req.params.orderId);
      const data = await reviewSalesOrder(ctx, orderId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:orderId/cancel",
  requireAnyPermission(["sales:update", "sales_orders:update"]),
  validateBody(cancelOrderSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const orderId = uuidSchema.parse(req.params.orderId);
      const data = await cancelSalesOrder(ctx, orderId, req.body.reason);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
