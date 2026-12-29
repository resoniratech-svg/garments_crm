import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  createTenantTeam,
  deleteTenantTeam,
  getTenantTeamById,
  listTenantTeams,
  updateTenantTeam,
} from "./teams.service.js";

const router: Router = Router();

const createTeamSchema = z.object({
  name: z.string().trim().min(2, "Team name must be at least 2 characters").max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  leadId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  memberIds: z.array(uuidSchema).min(1, "Select at least one team member").max(200),
});

const updateTeamSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  leadId: uuidSchema.nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  memberIds: z.array(uuidSchema).min(1).max(200).optional(),
});

router.use(authenticateTenant);

router.get("/", requirePermission("users:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const branchId =
      typeof req.query.branchId === "string" && req.query.branchId !== "all"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? z.enum(["ACTIVE", "INACTIVE"]).parse(req.query.status.toUpperCase())
        : undefined;
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const data = await listTenantTeams(ctx.tenantId, { branchId, status, q });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/:teamId", requirePermission("users:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const teamId = uuidSchema.parse(req.params.teamId);
    const data = await getTenantTeamById(ctx.tenantId, teamId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("users:create"),
  validateBody(createTeamSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createTenantTeam(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:teamId",
  requirePermission("users:update"),
  validateBody(updateTeamSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const teamId = uuidSchema.parse(req.params.teamId);
      const data = await updateTenantTeam(ctx, teamId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete("/:teamId", requirePermission("users:update"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const teamId = uuidSchema.parse(req.params.teamId);
    const data = await deleteTenantTeam(ctx, teamId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
