import { Router } from "express";
import { z } from "zod";
import type {
  MeasurementBasis,
  TargetAssignmentScopeType,
  TargetPeriodType,
  TargetStatus,
  TargetType,
} from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import {
  authenticateTenant,
  requireAnyPermission,
  requirePermission,
} from "../../middleware/auth.js";
import {
  createSalesTarget,
  getSalesTargetComparison,
  getSalesTargetSettings,
  listSalesTargets,
  reviewSalesTarget,
  updateSalesTarget,
  updateSalesTargetSettings,
} from "./targets.service.js";

const router: Router = Router();

const targetTypeSchema = z.enum(["REVENUE", "QUANTITY", "HYBRID"]);
const measurementBasisSchema = z.enum([
  "CONFIRMED_ORDER",
  "INVOICED",
  "COLLECTED_PAYMENT",
]);
const periodTypeSchema = z.enum([
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "YEARLY",
  "CUSTOM",
]);
const scopeTypeSchema = z.enum(["EMPLOYEE", "DIRECT_REPORTS", "STORE"]);

const createTargetSchema = z.object({
  name: z.string().trim().min(1, "Target name is required").max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  targetType: targetTypeSchema.optional(),
  measurementBasis: measurementBasisSchema.optional(),
  targetAmount: z.number().positive("Target amount must be positive").max(999999999999),
  targetQuantity: z.number().min(0).max(999999999).optional(),
  currency: z.string().trim().length(3).optional(),
  periodType: periodTypeSchema,
  periodLabel: z.string().trim().max(30).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "startDate must be YYYY-MM-DD"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "endDate must be YYYY-MM-DD"),
  assignmentScopeType: scopeTypeSchema.optional(),
  assignedUserId: uuidSchema.nullable().optional(),
  managerId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "ACTIVE"]).optional(),
});

const updateTargetSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  targetAmount: z.number().positive().max(999999999999).optional(),
  targetQuantity: z.number().min(0).max(999999999).optional(),
  measurementBasis: measurementBasisSchema.optional(),
  periodLabel: z.string().trim().max(30).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assignedUserId: uuidSchema.nullable().optional(),
  managerId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  reason: z.string().trim().max(1000).nullable().optional(),
});

const reviewTargetSchema = z.object({
  decision: z.enum(["ACTIVE", "REJECTED"]),
  approvalNote: z.string().trim().max(1000).nullable().optional(),
});

const updateSettingsSchema = z.object({
  basis: measurementBasisSchema.optional(),
  includeQuotations: z.boolean().optional(),
  quoteApprovalDiscountThreshold: z.number().min(0).max(100).optional(),
  defaultAvgTravelSpeedKmh: z.number().positive().max(200).optional(),
  defaultVisitTaskMinutes: z.number().int().min(0).max(480).optional(),
});

router.use(authenticateTenant);

router.get("/settings", requirePermission("targets:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getSalesTargetSettings(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/settings",
  requirePermission("targets:update"),
  validateBody(updateSettingsSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await updateSalesTargetSettings(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/comparison", requirePermission("targets:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getSalesTargetComparison(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/", requirePermission("targets:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum([
              "DRAFT",
              "PENDING_APPROVAL",
              "ACTIVE",
              "PAUSED",
              "COMPLETED",
              "REJECTED",
              "CANCELLED",
            ])
            .parse(req.query.status.toUpperCase()) as TargetStatus)
        : undefined;
    const periodType =
      typeof req.query.periodType === "string" && req.query.periodType !== "all"
        ? (periodTypeSchema.parse(req.query.periodType.toUpperCase()) as TargetPeriodType)
        : undefined;
    const assignedUserId =
      typeof req.query.assignedUserId === "string"
        ? uuidSchema.parse(req.query.assignedUserId)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" ? uuidSchema.parse(req.query.branchId) : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listSalesTargets(ctx, {
      q,
      status,
      periodType,
      assignedUserId,
      branchId,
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
  requirePermission("targets:create"),
  validateBody(createTargetSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createSalesTarget(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:targetId",
  requirePermission("targets:update"),
  validateBody(updateTargetSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const targetId = uuidSchema.parse(req.params.targetId);
      const data = await updateSalesTarget(ctx, targetId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:targetId/review",
  requireAnyPermission(["targets:assign", "targets:update"]),
  validateBody(reviewTargetSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const targetId = uuidSchema.parse(req.params.targetId);
      const data = await reviewSalesTarget(ctx, targetId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
