import { Router } from "express";
import { z } from "zod";
import type { TaskPriority, TaskStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  createTasks,
  getTaskDailyReport,
  getTaskWorkloadSummary,
  listTasks,
  reviewTaskCompletion,
  updateTaskProgress,
} from "./tasks.service.js";

const router: Router = Router();

const PRIORITY_MAP: Record<string, TaskPriority> = {
  HIGH: "HIGH",
  MEDIUM: "MEDIUM",
  LOW: "LOW",
};

const TASK_STATUS_MAP: Record<string, TaskStatus> = {
  PENDING: "PENDING",
  IN_PROGRESS: "IN_PROGRESS",
  "IN PROGRESS": "IN_PROGRESS",
  COMPLETED: "COMPLETED",
};

const prioritySchema = z.preprocess(
  (v) => (typeof v === "string" ? PRIORITY_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["HIGH", "MEDIUM", "LOW"])
);

const taskStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? TASK_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["PENDING", "IN_PROGRESS", "COMPLETED"])
);

const createTaskSchema = z
  .object({
    title: z.string().trim().min(1, "Task title is required").max(200),
    description: z.string().trim().max(4000).nullable().optional(),
    priority: prioritySchema.optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
    dueTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    assigneeId: uuidSchema.optional(),
    assigneeIds: z.array(uuidSchema).min(1).max(100).optional(),
    customerId: uuidSchema.nullable().optional(),
    leadId: uuidSchema.nullable().optional(),
    attachmentFileId: uuidSchema.nullable().optional(),
    attachmentName: z.string().trim().max(255).nullable().optional(),
    reminderSet: z.boolean().optional(),
    expectedMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  })
  .refine((d) => Boolean(d.assigneeId || (d.assigneeIds && d.assigneeIds.length > 0)), {
    message: "At least one assigneeId or assigneeIds is required",
    path: ["assigneeIds"],
  });

const progressSchema = z.object({
  status: taskStatusSchema,
  progressNote: z.string().trim().max(2000).nullable().optional(),
  completionRemarks: z.string().trim().max(2000).nullable().optional(),
});

const reviewSchema = z.object({
  reviewStatus: z.enum(["VERIFIED", "FOLLOW_UP_REQUESTED"]),
  remarks: z.string().trim().max(2000).nullable().optional(),
});

router.use(authenticateTenant);

router.get("/", requirePermission("tasks:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const ownership =
      req.query.ownership === "mine" ||
      req.query.ownership === "team" ||
      req.query.ownership === "all"
        ? req.query.ownership
        : undefined;
    const rawStatus =
      typeof req.query.status === "string" ? req.query.status.trim().toUpperCase().replace(/\s+/g, "_") : undefined;
    const status =
      rawStatus && rawStatus !== "ALL"
        ? (z.enum(["PENDING", "IN_PROGRESS", "COMPLETED", "OVERDUE"]).parse(rawStatus))
        : undefined;
    const priority =
      typeof req.query.priority === "string" && req.query.priority !== "all"
        ? prioritySchema.parse(req.query.priority)
        : undefined;
    const assigneeId =
      typeof req.query.assigneeId === "string"
        ? uuidSchema.parse(req.query.assigneeId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listTasks(ctx, {
      q,
      ownership,
      status,
      priority,
      assigneeId,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/workload", requirePermission("tasks:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getTaskWorkloadSummary(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/daily-report", requirePermission("tasks:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const date =
      typeof req.query.date === "string"
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
    const employeeId =
      typeof req.query.employeeId === "string" && req.query.employeeId !== "all"
        ? uuidSchema.parse(req.query.employeeId)
        : undefined;
    const data = await getTaskDailyReport(ctx, date, employeeId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("tasks:create"),
  validateBody(createTaskSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const assigneeIds = req.body.assigneeIds ?? [req.body.assigneeId];
      const data = await createTasks(ctx, { ...req.body, assigneeIds });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:taskId/progress",
  requirePermission("tasks:update"),
  validateBody(progressSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const taskId = uuidSchema.parse(req.params.taskId);
      const data = await updateTaskProgress(ctx, taskId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:taskId/review",
  requirePermission("tasks:approve"),
  validateBody(reviewSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const taskId = uuidSchema.parse(req.params.taskId);
      const data = await reviewTaskCompletion(ctx, taskId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
