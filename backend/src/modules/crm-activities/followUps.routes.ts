import { Router } from "express";
import { z } from "zod";
import type { ActivityTargetType } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import {
  authenticateTenant,
  requireAnyPermission,
} from "../../middleware/auth.js";
import {
  cancelFollowUp,
  completeFollowUp,
  createFollowUp,
  listFollowUps,
} from "./crmActivities.service.js";

const router: Router = Router();

const TARGET_TYPE_MAP: Record<string, ActivityTargetType> = {
  LEAD: "LEAD",
  CUSTOMER: "CUSTOMER",
};

const targetTypeSchema = z.preprocess(
  (v) => (typeof v === "string" ? TARGET_TYPE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["LEAD", "CUSTOMER"])
);

const statusFilterSchema = z.enum([
  "all",
  "PENDING",
  "OVERDUE",
  "COMPLETED",
  "CANCELLED",
]);

const createFollowUpSchema = z.object({
  targetType: targetTypeSchema,
  leadId: uuidSchema.nullable().optional(),
  customerId: uuidSchema.nullable().optional(),
  assignedEmployeeId: uuidSchema.optional(),
  title: z.string().trim().min(1, "Follow-up subject is required").max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
  dueTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  reminderSet: z.boolean().optional(),
});

const completeFollowUpSchema = z.object({
  completionNotes: z.string().trim().max(2000).nullable().optional(),
});

const cancelFollowUpSchema = z.object({
  reason: z.string().trim().max(1000).nullable().optional(),
});

router.use(authenticateTenant);

router.get(
  "/",
  requireAnyPermission(["calls:read", "leads:read", "customers:read"]),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const targetType =
        typeof req.query.targetType === "string" && req.query.targetType !== "all"
          ? targetTypeSchema.parse(req.query.targetType)
          : undefined;
      const status =
        typeof req.query.status === "string"
          ? statusFilterSchema.parse(req.query.status.toUpperCase() === "ALL" ? "all" : req.query.status.toUpperCase())
          : undefined;
      const leadId =
        typeof req.query.leadId === "string" ? uuidSchema.parse(req.query.leadId) : undefined;
      const customerId =
        typeof req.query.customerId === "string"
          ? uuidSchema.parse(req.query.customerId)
          : undefined;
      const assignedEmployeeId =
        typeof req.query.assignedEmployeeId === "string"
          ? uuidSchema.parse(req.query.assignedEmployeeId)
          : undefined;
      const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
      const pageSize =
        typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

      const data = await listFollowUps(ctx, {
        targetType,
        status,
        leadId,
        customerId,
        assignedEmployeeId,
        page: Number.isFinite(page) ? page : undefined,
        pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/",
  requireAnyPermission(["calls:create", "leads:update", "customers:update"]),
  validateBody(createFollowUpSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createFollowUp(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:followUpId/complete",
  requireAnyPermission(["calls:update", "leads:update", "customers:update"]),
  validateBody(completeFollowUpSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const followUpId = uuidSchema.parse(req.params.followUpId);
      const data = await completeFollowUp(ctx, followUpId, req.body.completionNotes);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:followUpId/cancel",
  requireAnyPermission(["calls:update", "leads:update", "customers:update"]),
  validateBody(cancelFollowUpSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const followUpId = uuidSchema.parse(req.params.followUpId);
      const data = await cancelFollowUp(ctx, followUpId, req.body.reason);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
