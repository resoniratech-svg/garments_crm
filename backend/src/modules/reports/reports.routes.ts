import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  exportReportCsv,
  getAnalyticsDashboard,
  getReportsOverview,
} from "./reports.service.js";

const router: Router = Router();

const dateStrSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const datasetSchema = z.enum([
  "sales_orders",
  "quotations",
  "field_visits",
  "leads",
]);

router.use(authenticateTenant);

router.get("/overview", requirePermission("reports:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const fromDate =
      typeof req.query.fromDate === "string" && req.query.fromDate.trim() !== ""
        ? dateStrSchema.parse(req.query.fromDate)
        : undefined;
    const toDate =
      typeof req.query.toDate === "string" && req.query.toDate.trim() !== ""
        ? dateStrSchema.parse(req.query.toDate)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;

    const data = await getReportsOverview(ctx, { fromDate, toDate, branchId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/analytics", requirePermission("analytics:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const fromDate =
      typeof req.query.fromDate === "string" && req.query.fromDate.trim() !== ""
        ? dateStrSchema.parse(req.query.fromDate)
        : undefined;
    const toDate =
      typeof req.query.toDate === "string" && req.query.toDate.trim() !== ""
        ? dateStrSchema.parse(req.query.toDate)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;

    const data = await getAnalyticsDashboard(ctx, { fromDate, toDate, branchId });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/export", requirePermission("reports:export"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const dataset =
      typeof req.query.dataset === "string"
        ? datasetSchema.parse(req.query.dataset)
        : "sales_orders";
    const fromDate =
      typeof req.query.fromDate === "string" && req.query.fromDate.trim() !== ""
        ? dateStrSchema.parse(req.query.fromDate)
        : undefined;
    const toDate =
      typeof req.query.toDate === "string" && req.query.toDate.trim() !== ""
        ? dateStrSchema.parse(req.query.toDate)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;

    const { filename, csv } = await exportReportCsv(ctx, dataset, {
      fromDate,
      toDate,
      branchId,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
