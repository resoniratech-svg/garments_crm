import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  createCalendarEventType,
  createCalendarItem,
  listCalendarEventTypes,
  listUnifiedCalendarEvents,
  listUserReminders,
  transitionCalendarItem,
  updateReminderStatus,
} from "./calendar.service.js";

const router: Router = Router();

const createCalendarSchema = z.object({
  kind: z.enum(["MEETING", "EVENT", "FOLLOW_UP", "CALL_BACK", "FIELD_VISIT", "TASK"]).optional(),
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  meetingType: z.enum(["IN_PERSON", "PHONE", "VIDEO", "SITE_VISIT"]).optional(),
  eventType: z
    .enum(["PERSONAL", "COMPANY", "MEETING", "TASK", "FOLLOW_UP", "CALL_BACK", "FIELD_VISIT", "OTHER"])
    .optional(),
  customEventType: z.string().trim().max(80).nullable().optional(),
  visibility: z.enum(["PRIVATE", "TEAM_SHARED", "COMPANY"]).optional(),
  ownerUserId: uuidSchema.optional(),
  customerId: uuidSchema.nullable().optional(),
  leadId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timezone: z.string().trim().max(64).optional(),
  location: z.string().trim().max(255).nullable().optional(),
  agenda: z.string().trim().max(2000).nullable().optional(),
  attendeeUserIds: z.array(uuidSchema).max(50).optional(),
  reminderMinutes: z.number().int().min(0).max(10080).nullable().optional(),
  linkedTaskId: uuidSchema.nullable().optional(),
});

const rescheduleSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(1000).optional(),
});

const completeSchema = z.object({
  outcome: z.string().trim().max(500).optional(),
  outcomeRemarks: z.string().trim().max(2000).optional(),
});

const cancelSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

const createCalendarEventTypeSchema = z.object({
  name: z.string().trim().min(1, "Event type name is required").max(80),
});

const sourceParamSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
  z.enum(["MEETING", "CALENDAR_EVENT"])
);

router.use(authenticateTenant);

router.get("/event-types", requirePermission("calendar:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await listCalendarEventTypes(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/event-types",
  requirePermission("calendar:create"),
  validateBody(createCalendarEventTypeSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createCalendarEventType(ctx, req.body.name);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/events", requirePermission("calendar:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const today = new Date().toISOString().slice(0, 10);
    const startDate =
      typeof req.query.startDate === "string" ? req.query.startDate : today;
    const endDate =
      typeof req.query.endDate === "string" ? req.query.endDate : today;
    const scope =
      req.query.scope === "my" ||
      req.query.scope === "direct_reports" ||
      req.query.scope === "company"
        ? req.query.scope
        : undefined;
    const eventType =
      typeof req.query.eventType === "string" ? req.query.eventType : undefined;

    const data = await listUnifiedCalendarEvents(ctx, {
      startDate,
      endDate,
      scope,
      eventType,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/events",
  requirePermission("calendar:create"),
  validateBody(createCalendarSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createCalendarItem(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/events/:source/:id/reschedule",
  requirePermission("calendar:update"),
  validateBody(rescheduleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const source = sourceParamSchema.parse(req.params.source);
      const id = uuidSchema.parse(req.params.id);
      const data = await transitionCalendarItem(ctx, source, id, "reschedule", req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/events/:source/:id/complete",
  requirePermission("calendar:update"),
  validateBody(completeSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const source = sourceParamSchema.parse(req.params.source);
      const id = uuidSchema.parse(req.params.id);
      const data = await transitionCalendarItem(ctx, source, id, "complete", req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/events/:source/:id/cancel",
  requirePermission("calendar:update"),
  validateBody(cancelSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const source = sourceParamSchema.parse(req.params.source);
      const id = uuidSchema.parse(req.params.id);
      const data = await transitionCalendarItem(ctx, source, id, "cancel", req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/reminders", requirePermission("calendar:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await listUserReminders(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/reminders/:reminderId/dismiss",
  requirePermission("calendar:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const id = uuidSchema.parse(req.params.reminderId);
      const data = await updateReminderStatus(ctx, id, "DISMISSED");
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/reminders/:reminderId/deliver",
  requirePermission("calendar:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const id = uuidSchema.parse(req.params.reminderId);
      const data = await updateReminderStatus(ctx, id, "DELIVERED");
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
