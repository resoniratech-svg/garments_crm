import { Router } from "express";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema } from "../../lib/validation.js";
import { authenticateTenant } from "../../middleware/auth.js";
import { getTenantDashboard } from "./dashboard.service.js";

const router: Router = Router();

router.use(authenticateTenant);

router.get("/", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId.trim() !== ""
        ? uuidSchema.parse(req.query.branchId)
        : undefined;
    const data = await getTenantDashboard(ctx, branchId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
