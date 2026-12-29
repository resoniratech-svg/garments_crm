import { Router } from "express";
import { z } from "zod";
import type { ActivityTargetType, CallOutcome } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { phoneSchema, uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import { createCallLog, listCallLogs } from "./crmActivities.service.js";

const router: Router = Router();

const TARGET_TYPE_MAP: Record<string, ActivityTargetType> = {
  LEAD: "LEAD",
  CUSTOMER: "CUSTOMER",
};

const CALL_OUTCOME_MAP: Record<string, CallOutcome> = {
  CONNECTED: "CONNECTED",
  NOT_CONNECTED: "NOT_CONNECTED",
  "NOT CONNECTED": "NOT_CONNECTED",
  BUSY: "BUSY",
  NOT_REACHABLE: "NOT_REACHABLE",
  "NOT REACHABLE": "NOT_REACHABLE",
  CALL_BACK_REQUIRED: "CALL_BACK_REQUIRED",
  "CALL BACK REQUIRED": "CALL_BACK_REQUIRED",
};

const targetTypeSchema = z.preprocess(
  (v) => (typeof v === "string" ? TARGET_TYPE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["LEAD", "CUSTOMER"])
);

const callOutcomeSchema = z.preprocess(
  (v) => (typeof v === "string" ? CALL_OUTCOME_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["CONNECTED", "NOT_CONNECTED", "BUSY", "NOT_REACHABLE", "CALL_BACK_REQUIRED"])
);

const optionalTextSchema = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional()
  );

const createCallSchema = z.object({
  targetType: targetTypeSchema,
  leadId: uuidSchema.nullable().optional(),
  customerId: uuidSchema.nullable().optional(),
  contactPerson: z.string().trim().min(1).max(150).optional(),
  phone: phoneSchema.optional(),
  employeeId: uuidSchema.optional(),
  outcome: callOutcomeSchema,
  durationSeconds: z.number().int().min(0).max(86400).optional(),
  durationLabel: z.string().trim().max(30).optional(),
  remarks: optionalTextSchema(2000),
  callDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  followUpRequired: z.boolean().optional(),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  followUpTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  followUpEmployeeId: uuidSchema.optional(),
  followUpNotes: optionalTextSchema(2000),
  reminderSet: z.boolean().optional(),
  linkedTaskId: uuidSchema.nullable().optional(),
});

router.use(authenticateTenant);

router.get("/", requirePermission("calls:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const targetType =
      typeof req.query.targetType === "string" && req.query.targetType !== "all"
        ? targetTypeSchema.parse(req.query.targetType)
        : undefined;
    const outcome =
      typeof req.query.outcome === "string" && req.query.outcome !== "all"
        ? callOutcomeSchema.parse(req.query.outcome)
        : undefined;
    const callDate =
      typeof req.query.callDate === "string" && req.query.callDate.trim() !== ""
        ? req.query.callDate
        : undefined;
    const leadId =
      typeof req.query.leadId === "string" ? uuidSchema.parse(req.query.leadId) : undefined;
    const customerId =
      typeof req.query.customerId === "string"
        ? uuidSchema.parse(req.query.customerId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listCallLogs(ctx, {
      q,
      targetType,
      outcome,
      callDate,
      leadId,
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
  requirePermission("calls:create"),
  validateBody(createCallSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createCallLog(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
