import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { prisma } from "../../lib/prisma.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import { createCustomRole, updateTenantRole } from "./rbac.service.js";

const router: Router = Router();

const fieldPermissionItemSchema = z.object({
  module: z.string().trim().min(1).max(60),
  fieldCode: z.string().trim().min(1).max(80),
  canView: z.boolean(),
  canEdit: z.boolean(),
});

const createRoleSchema = z.object({
  name: z.string().trim().min(2, "Role name must be at least 2 characters").max(100),
  description: z.string().trim().max(500).nullable().optional(),
  baseRoleId: uuidSchema.nullable().optional(),
  permissions: z.array(z.string().trim().min(1).max(120)).optional(),
  fieldPermissions: z.array(fieldPermissionItemSchema).optional(),
});

const updateRoleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  permissions: z.array(z.string().trim().min(1).max(120)),
  fieldPermissions: z.array(fieldPermissionItemSchema).optional(),
});

router.use(authenticateTenant);

router.get("/roles", requirePermission("roles:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const roles = await prisma.role.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: [{ isSystemRole: "desc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        isSystemRole: true,
        status: true,
        rolePermissions: {
          where: { granted: true },
          select: {
            permission: { select: { code: true, module: true, action: true } },
          },
        },
        fieldPermissions: {
          select: { module: true, fieldCode: true, canView: true, canEdit: true },
        },
      },
    });

    const formatted = roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystemRole: role.isSystemRole,
      status: role.status,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
      fieldPermissions: role.fieldPermissions,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
});

router.get("/permissions", requirePermission("roles:read"), async (_req, res, next) => {
  try {
    const permissions = await prisma.permission.findMany({
      orderBy: [{ module: "asc" }, { action: "asc" }],
      select: {
        id: true,
        code: true,
        module: true,
        action: true,
        description: true,
      },
    });

    res.status(200).json({ success: true, data: permissions });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/roles",
  requirePermission("roles:create"),
  validateBody(createRoleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createCustomRole(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/roles/:roleId",
  requirePermission("roles:update"),
  validateBody(updateRoleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const roleId = uuidSchema.parse(req.params.roleId);
      const data = await updateTenantRole(ctx, roleId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
