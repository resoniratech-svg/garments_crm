import { Router } from "express";
import { z } from "zod";
import type {
  AttendanceCorrectionStatus,
  AttendanceLocationStatus,
  ShiftAttendanceStatus,
} from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  checkInAttendance,
  checkOutAttendance,
  getMyAttendanceStatus,
  listAttendanceRecords,
  requestAttendanceCorrection,
  reviewAttendanceCorrection,
} from "./attendance.service.js";

const router: Router = Router();

const STATUS_MAP: Record<string, ShiftAttendanceStatus> = {
  PRESENT: "PRESENT",
  LATE_ARRIVAL: "LATE_ARRIVAL",
  "LATE ARRIVAL": "LATE_ARRIVAL",
  EARLY_CHECK_OUT: "EARLY_CHECK_OUT",
  "EARLY CHECK-OUT": "EARLY_CHECK_OUT",
  MISSED_CHECK_OUT: "MISSED_CHECK_OUT",
  "MISSED CHECK-OUT": "MISSED_CHECK_OUT",
  CHECKED_OUT: "CHECKED_OUT",
  "CHECKED OUT": "CHECKED_OUT",
};

const LOCATION_STATUS_MAP: Record<string, AttendanceLocationStatus> = {
  VERIFIED: "VERIFIED",
  PERMISSION_DENIED: "PERMISSION_DENIED",
  "PERMISSION DENIED": "PERMISSION_DENIED",
  GPS_UNAVAILABLE: "GPS_UNAVAILABLE",
  "GPS UNAVAILABLE": "GPS_UNAVAILABLE",
  OFFICE_TERMINAL: "OFFICE_TERMINAL",
  "OFFICE TERMINAL": "OFFICE_TERMINAL",
};

const statusSchema = z.preprocess(
  (v) => (typeof v === "string" ? STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum([
    "PRESENT",
    "LATE_ARRIVAL",
    "EARLY_CHECK_OUT",
    "MISSED_CHECK_OUT",
    "CHECKED_OUT",
  ])
);

const locationStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? LOCATION_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["VERIFIED", "PERMISSION_DENIED", "GPS_UNAVAILABLE", "OFFICE_TERMINAL"])
);

const checkInSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  locationStatus: locationStatusSchema.optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isLateArrival: z.boolean().optional(),
});

const checkOutSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  earlyCheckOut: z.boolean().optional(),
});

const correctionRequestSchema = z.object({
  requestedCheckOutAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().min(1, "Correction reason is required").max(1000),
});

const correctionReviewSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  remarks: z.string().trim().max(1000).nullable().optional(),
});

router.use(authenticateTenant);

router.get("/my-status", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const dateParam =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
        ? req.query.date.trim()
        : typeof req.headers["x-client-date"] === "string"
          ? req.headers["x-client-date"].trim()
          : undefined;
    const data = await getMyAttendanceStatus(ctx, dateParam);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/", requirePermission("attendance:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const ownership =
      req.query.ownership === "mine" ||
      req.query.ownership === "team" ||
      req.query.ownership === "all"
        ? req.query.ownership
        : undefined;
    const date =
      typeof req.query.date === "string" && req.query.date.trim() !== ""
        ? req.query.date
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? statusSchema.parse(req.query.status)
        : undefined;
    const correctionStatus =
      typeof req.query.correctionStatus === "string" && req.query.correctionStatus !== "all"
        ? (z
            .enum(["NONE", "PENDING", "APPROVED", "REJECTED"])
            .parse(req.query.correctionStatus.toUpperCase()) as AttendanceCorrectionStatus)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listAttendanceRecords(ctx, {
      q,
      ownership,
      date,
      status,
      correctionStatus,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/check-in",
  requirePermission("attendance:create"),
  validateBody(checkInSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await checkInAttendance(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/check-out",
  requirePermission("attendance:create"),
  validateBody(checkOutSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await checkOutAttendance(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:recordId/correction",
  requirePermission("attendance:create"),
  validateBody(correctionRequestSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const recordId = uuidSchema.parse(req.params.recordId);
      const data = await requestAttendanceCorrection(ctx, recordId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:recordId/correction/review",
  requirePermission("attendance:approve"),
  validateBody(correctionReviewSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const recordId = uuidSchema.parse(req.params.recordId);
      const data = await reviewAttendanceCorrection(ctx, recordId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
