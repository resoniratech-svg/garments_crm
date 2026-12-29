import { Router } from "express";
import { z } from "zod";
import type {
  ActivityTargetType,
  AttendanceLocationStatus,
  FieldVisitStatus,
} from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  arriveVisitStop,
  cancelFieldVisit,
  completeFieldVisit,
  completeVisitStop,
  createFieldVisit,
  departVisitStop,
  endVisitBreak,
  getVisitRouteAnalytics,
  listFieldVisits,
  reassignFieldVisit,
  rescheduleFieldVisit,
  startFieldVisit,
  startVisitBreak,
} from "./visits.service.js";

const router: Router = Router();

const TARGET_MAP: Record<string, ActivityTargetType> = {
  CUSTOMER: "CUSTOMER",
  LEAD: "LEAD",
};

const VISIT_STATUS_MAP: Record<string, FieldVisitStatus> = {
  PLANNED: "PLANNED",
  IN_PROGRESS: "IN_PROGRESS",
  "IN PROGRESS": "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  MISSED: "MISSED",
};

const LOCATION_STATUS_MAP: Record<string, AttendanceLocationStatus> = {
  VERIFIED: "VERIFIED",
  PERMISSION_DENIED: "PERMISSION_DENIED",
  "PERMISSION DENIED": "PERMISSION_DENIED",
  GPS_UNAVAILABLE: "GPS_UNAVAILABLE",
  "GPS UNAVAILABLE": "GPS_UNAVAILABLE",
  OFFICE_TERMINAL: "OFFICE_TERMINAL",
};

const entityTypeSchema = z.preprocess(
  (v) => (typeof v === "string" ? TARGET_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["CUSTOMER", "LEAD"])
);

const visitStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? VISIT_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "MISSED"])
);

const locationStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? LOCATION_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["VERIFIED", "PERMISSION_DENIED", "GPS_UNAVAILABLE", "OFFICE_TERMINAL"])
);

const createVisitStopSchema = z.object({
  sequenceOrder: z.number().int().min(1).max(200).optional(),
  locationName: z.string().trim().min(1, "Stop location name is required").max(200),
  taskTitle: z.string().trim().min(1, "Stop task title is required").max(200),
  customerId: uuidSchema.nullable().optional(),
});

const createVisitSchema = z.object({
  entityType: entityTypeSchema.default("CUSTOMER"),
  customerId: uuidSchema.nullable().optional(),
  leadId: uuidSchema.nullable().optional(),
  employeeId: uuidSchema.optional(),
  branchId: uuidSchema.nullable().optional(),
  purpose: z.string().trim().min(1, "Visit purpose is required").max(200),
  instructions: z.string().trim().max(2000).nullable().optional(),
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "plannedDate must be YYYY-MM-DD"),
  plannedTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  startLocationName: z.string().trim().max(200).nullable().optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
  mapZone: z.record(z.string(), z.unknown()).nullable().optional(),
  sequenceOrder: z.number().int().min(1).max(200).nullable().optional(),
  linkedTaskId: uuidSchema.nullable().optional(),
  expectedDistanceKm: z.number().min(0).max(10000).nullable().optional(),
  expectedTravelMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  expectedTaskMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  stops: z.array(createVisitStopSchema).max(50).optional(),
});

const startVisitSchema = z.object({
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  locationStatus: locationStatusSchema.optional(),
  autoCheckInAttendance: z.boolean().optional(),
});

const completeVisitSchema = z.object({
  outcome: z.string().trim().min(1, "Outcome is required").max(150),
  remarks: z.string().trim().max(2000).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  locationStatus: locationStatusSchema.optional(),
  followUpRequired: z.boolean().optional(),
  nextFollowUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  attachmentFileId: uuidSchema.nullable().optional(),
  attachmentName: z.string().trim().max(255).nullable().optional(),
});

const rescheduleVisitSchema = z.object({
  plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  plannedTime: z.string().regex(/^\d{2}:\d{2}$/),
  remarks: z.string().trim().max(1000).nullable().optional(),
});

const reassignVisitSchema = z.object({
  employeeId: uuidSchema,
  note: z.string().trim().max(1000).nullable().optional(),
});

const cancelVisitSchema = z.object({
  reason: z.string().trim().min(1, "Cancellation reason is required").max(1000),
});

const stopCoordsSchema = z.object({
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

const completeStopSchema = stopCoordsSchema.extend({
  outcome: z.string().trim().max(150).nullable().optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
});

const startBreakSchema = stopCoordsSchema.extend({
  label: z.string().trim().min(1, "Break label is required").max(120),
});

router.use(authenticateTenant);

router.get("/", requirePermission("visits:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;
    const date =
      typeof req.query.date === "string" && req.query.date.trim() !== ""
        ? req.query.date
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? visitStatusSchema.parse(req.query.status)
        : undefined;
    const employeeId =
      typeof req.query.employeeId === "string"
        ? uuidSchema.parse(req.query.employeeId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listFieldVisits(ctx, {
      q,
      branchId,
      date,
      status,
      employeeId,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/route-analytics", requirePermission("visits:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const date =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
    const employeeId =
      typeof req.query.employeeId === "string" && req.query.employeeId !== "all"
        ? uuidSchema.parse(req.query.employeeId)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;

    const data = await getVisitRouteAnalytics(ctx, { date, employeeId, branchId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("visits:create"),
  validateBody(createVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createFieldVisit(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/start",
  requirePermission("visits:update"),
  validateBody(startVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await startFieldVisit(ctx, visitId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/complete",
  requirePermission("visits:update"),
  validateBody(completeVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await completeFieldVisit(ctx, visitId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/reschedule",
  requirePermission("visits:update"),
  validateBody(rescheduleVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await rescheduleFieldVisit(ctx, visitId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/reassign",
  requirePermission("visits:approve"),
  validateBody(reassignVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await reassignFieldVisit(ctx, visitId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/cancel",
  requirePermission("visits:update"),
  validateBody(cancelVisitSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await cancelFieldVisit(ctx, visitId, req.body.reason);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/stops/:stopId/depart",
  requirePermission("visits:update"),
  validateBody(stopCoordsSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const stopId = uuidSchema.parse(req.params.stopId);
      const data = await departVisitStop(ctx, visitId, stopId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/stops/:stopId/arrive",
  requirePermission("visits:update"),
  validateBody(stopCoordsSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const stopId = uuidSchema.parse(req.params.stopId);
      const data = await arriveVisitStop(ctx, visitId, stopId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/stops/:stopId/complete",
  requirePermission("visits:update"),
  validateBody(completeStopSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const stopId = uuidSchema.parse(req.params.stopId);
      const data = await completeVisitStop(ctx, visitId, stopId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/breaks",
  requirePermission("visits:update"),
  validateBody(startBreakSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const data = await startVisitBreak(ctx, visitId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:visitId/breaks/:breakId/end",
  requirePermission("visits:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const visitId = uuidSchema.parse(req.params.visitId);
      const breakId = uuidSchema.parse(req.params.breakId);
      const data = await endVisitBreak(ctx, visitId, breakId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
