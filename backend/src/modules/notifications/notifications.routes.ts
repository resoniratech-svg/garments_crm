import { Router } from "express";
import { z } from "zod";
import type { NotificationCategory } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  getNotificationPreferences,
  listMyNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  updateNotificationPreferences,
} from "./notifications.service.js";

const router: Router = Router();

const categorySchema = z.enum(["TASK", "APPROVAL", "INVENTORY", "SYSTEM", "SALES"]);

const updatePrefsSchema = z.object({
  taskAssignments: z.boolean().optional(),
  overdueAlerts: z.boolean().optional(),
  meetingReminders: z.boolean().optional(),
  approvals: z.boolean().optional(),
  lowStock: z.boolean().optional(),
});

router.use(authenticateTenant);

router.get("/", requirePermission("notifications:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const category =
      typeof req.query.category === "string" && req.query.category !== "all"
        ? (categorySchema.parse(req.query.category.toUpperCase()) as NotificationCategory)
        : undefined;
    const unreadOnly = req.query.unreadOnly === "true";
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listMyNotifications(ctx, {
      category,
      unreadOnly,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/preferences", requirePermission("notifications:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getNotificationPreferences(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/preferences",
  requirePermission("notifications:update"),
  validateBody(updatePrefsSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await updateNotificationPreferences(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post("/read-all", requirePermission("notifications:update"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await markAllNotificationsAsRead(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:notificationId/read",
  requirePermission("notifications:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const notificationId = uuidSchema.parse(req.params.notificationId);
      const data = await markNotificationAsRead(ctx, notificationId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
