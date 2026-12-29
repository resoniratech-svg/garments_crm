import { Router } from "express";
import { z } from "zod";
import type {
  LeaveDayMode,
  LeaveRequestStatus,
  LeaveType,
} from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import {
  authenticateTenant,
  requireAnyPermission,
  requirePermission,
} from "../../middleware/auth.js";
import {
  cancelLeaveRequest,
  getConflictingTasksForEmployee,
  getLeaveBalanceForEmployee,
  listLeaveRequests,
  requestLeave,
  reviewLeaveRequest,
  upsertLeaveBalance,
} from "./leaves.service.js";

const router: Router = Router();

const LEAVE_TYPE_MAP: Record<string, LeaveType> = {
  CASUAL: "CASUAL",
  SICK: "SICK",
  EARNED: "EARNED",
  EMERGENCY: "EMERGENCY",
  UNPAID: "UNPAID",
  OTHER: "OTHER",
};

const DAY_MODE_MAP: Record<string, LeaveDayMode> = {
  FULL_DAY: "FULL_DAY",
  "FULL DAY": "FULL_DAY",
  HALF_DAY: "HALF_DAY",
  "HALF DAY": "HALF_DAY",
  FIRST_HALF: "FIRST_HALF",
  "FIRST HALF": "FIRST_HALF",
  SECOND_HALF: "SECOND_HALF",
  "SECOND HALF": "SECOND_HALF",
};

const leaveTypeSchema = z.preprocess(
  (v) => (typeof v === "string" ? LEAVE_TYPE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["CASUAL", "SICK", "EARNED", "EMERGENCY", "UNPAID", "OTHER"])
);

const dayModeSchema = z.preprocess(
  (v) => (typeof v === "string" ? DAY_MODE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["FULL_DAY", "HALF_DAY", "FIRST_HALF", "SECOND_HALF"])
);

const createLeaveSchema = z.object({
  leaveType: leaveTypeSchema,
  customLeaveType: z.string().trim().max(80).nullable().optional(),
  dayMode: dayModeSchema.optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "fromDate must be YYYY-MM-DD"),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "toDate must be YYYY-MM-DD"),
  reason: z.string().trim().min(1, "Reason is required").max(2000),
  handoverNote: z.string().trim().max(2000).nullable().optional(),
});

const upsertBalanceSchema = z.object({
  employeeId: uuidSchema,
  year: z.number().int().min(2020).max(2100),
  casualTotal: z.number().min(0).max(365),
  sickTotal: z.number().min(0).max(365),
  earnedTotal: z.number().min(0).max(365),
});

const reviewLeaveSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewRemarks: z.string().trim().max(1000).nullable().optional(),
  taskAdjustments: z
    .array(
      z.object({
        taskId: uuidSchema,
        action: z.enum(["reschedule", "reassign", "keep"]),
        newDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        newAssigneeId: uuidSchema.optional(),
      })
    )
    .optional(),
});

router.use(authenticateTenant);

router.get("/", requirePermission("leaves:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const tab =
      req.query.tab === "mine" ||
      req.query.tab === "approvals" ||
      req.query.tab === "all"
        ? req.query.tab
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"])
            .parse(req.query.status.toUpperCase()) as LeaveRequestStatus)
        : undefined;
    const leaveType =
      typeof req.query.leaveType === "string" && req.query.leaveType !== "all"
        ? leaveTypeSchema.parse(req.query.leaveType)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listLeaveRequests(ctx, {
      q,
      tab,
      status,
      leaveType,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/balances", requirePermission("leaves:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const employeeId =
      typeof req.query.employeeId === "string"
        ? uuidSchema.parse(req.query.employeeId)
        : undefined;
    const year =
      typeof req.query.year === "string" ? Number(req.query.year) : undefined;
    const data = await getLeaveBalanceForEmployee(
      ctx,
      employeeId,
      year && Number.isFinite(year) ? year : undefined
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/balances",
  requirePermission("leaves:approve"),
  validateBody(upsertBalanceSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await upsertLeaveBalance(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/conflicts", requirePermission("leaves:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const fromDate = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .parse(req.query.fromDate);
    const toDate = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .parse(req.query.toDate);
    const employeeId =
      typeof req.query.employeeId === "string"
        ? uuidSchema.parse(req.query.employeeId)
        : ctx.userId;

    const data = await getConflictingTasksForEmployee(
      ctx.tenantId,
      employeeId,
      fromDate,
      toDate
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("leaves:create"),
  validateBody(createLeaveSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await requestLeave(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:leaveId/review",
  requirePermission("leaves:approve"),
  validateBody(reviewLeaveSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const leaveId = uuidSchema.parse(req.params.leaveId);
      const data = await reviewLeaveRequest(ctx, leaveId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:leaveId/cancel",
  requireAnyPermission(["leaves:create", "leaves:update"]),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const leaveId = uuidSchema.parse(req.params.leaveId);
      const data = await cancelLeaveRequest(ctx, leaveId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
