import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import {
  emailSchema,
  optionalPhoneSchema,
  passwordSchema,
  phoneSchema,
  uuidSchema,
  validateBody,
} from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  createTenantUser,
  getTenantUserById,
  listTenantUsers,
  replaceUserDataScopes,
  replaceUserPermissionOverrides,
  replaceUserRoles,
  resendUserInvitation,
  resetUserPasswordByAdmin,
  toggleUserStatus,
  updateTenantUser,
} from "./users.service.js";

const router: Router = Router();

const dataScopeItemSchema = z.object({
  module: z.string().trim().min(1).max(60),
  scopeType: z.enum(["OWN", "ASSIGNED", "BRANCH", "STORE", "WAREHOUSE", "COMPANY"]),
  scopeReferenceId: uuidSchema.nullable().optional(),
});

const accountStatusCreateSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["ACTIVE", "INACTIVE"])
);

const accountStatusUpdateSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["INVITED", "ACTIVE", "INACTIVE", "SUSPENDED", "TERMINATED"])
);

const salesWorkingModeSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
  z.enum(["FIELD", "IN_HOUSE"])
);

const createUserSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    fullName: z.string().trim().min(1).max(200).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    employeeCode: z.string().trim().min(1).max(50).nullable().optional(),
    designation: z.string().trim().min(1).max(100).nullable().optional(),
    branchId: uuidSchema.nullable().optional(),
    storeId: uuidSchema.nullable().optional(),
    authorizedStoreIds: z.array(uuidSchema).max(50).optional(),
    authorizedWorkingModes: z.array(salesWorkingModeSchema).max(2).optional(),
    defaultWorkingMode: salesWorkingModeSchema.nullable().optional(),
    reportingManagerId: uuidSchema.nullable().optional(),
    directReportIds: z.array(uuidSchema).max(200).optional(),
    employmentType: z
      .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"])
      .nullable()
      .optional(),
    status: accountStatusCreateSchema.optional(),
    roleId: uuidSchema.optional(),
    roleCodes: z.array(z.string().trim().min(1).max(60)).min(1).optional(),
    dataScopes: z.array(dataScopeItemSchema).optional(),
  })
  .refine(
    (data) => Boolean(data.firstName || data.fullName || data.name),
    { message: "fullName (or name) or firstName is required", path: ["fullName"] }
  )
  .refine(
    (data) => Boolean(data.roleId || (data.roleCodes && data.roleCodes.length > 0)),
    { message: "roleId or roleCodes is required", path: ["roleId"] }
  );

const updateUserSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  fullName: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  phone: optionalPhoneSchema,
  password: passwordSchema.optional(),
  employeeCode: z.string().trim().min(1).max(50).nullable().optional(),
  designation: z.string().trim().min(1).max(100).nullable().optional(),
  branchId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  authorizedStoreIds: z.array(uuidSchema).max(50).optional(),
  authorizedWorkingModes: z.array(salesWorkingModeSchema).max(2).optional(),
  defaultWorkingMode: salesWorkingModeSchema.nullable().optional(),
  reportingManagerId: uuidSchema.nullable().optional(),
  directReportIds: z.array(uuidSchema).max(200).optional(),
  employmentType: z
    .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"])
    .nullable()
    .optional(),
  status: accountStatusUpdateSchema.optional(),
  roleId: uuidSchema.optional(),
  roleCodes: z.array(z.string().trim().min(1).max(60)).min(1).optional(),
});

const resetPasswordSchema = z.object({
  password: passwordSchema,
});

const toggleStatusSchema = z.object({
  status: accountStatusCreateSchema,
});

const replaceRolesSchema = z
  .object({
    roleId: uuidSchema.optional(),
    roleCodes: z.array(z.string().trim().min(1).max(60)).min(1).optional(),
  })
  .refine(
    (data) => Boolean(data.roleId || (data.roleCodes && data.roleCodes.length > 0)),
    { message: "roleId or roleCodes is required", path: ["roleId"] }
  );

const replaceScopesSchema = z.object({
  dataScopes: z.array(dataScopeItemSchema),
});

const replaceOverridesSchema = z.object({
  overrides: z.array(
    z.object({
      permissionCode: z.string().trim().min(1).max(120),
      effect: z.enum(["GRANT", "DENY"]),
      reason: z.string().trim().max(500).nullable().optional(),
      expiresAt: z.string().datetime().nullable().optional(),
    })
  ),
});

router.use(authenticateTenant);

router.get("/", requirePermission("users:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const roleCode = typeof req.query.roleCode === "string" ? req.query.roleCode : undefined;
    const search = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string"
        ? accountStatusUpdateSchema.parse(req.query.status)
        : undefined;

    const data = await listTenantUsers(ctx.tenantId, { roleCode, status, search });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("users:create"),
  validateBody(createUserSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createTenantUser(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:userId", requirePermission("users:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const userId = uuidSchema.parse(req.params.userId);
    const data = await getTenantUserById(ctx.tenantId, userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:userId",
  requirePermission("users:update"),
  validateBody(updateUserSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await updateTenantUser(ctx, userId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:userId/status",
  requirePermission("users:update"),
  validateBody(toggleStatusSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await toggleUserStatus(ctx, userId, req.body.status);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:userId/password",
  requirePermission("users:update"),
  validateBody(resetPasswordSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await resetUserPasswordByAdmin(ctx, userId, req.body.password);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:userId/roles",
  requirePermission("users:assign_role"),
  validateBody(replaceRolesSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await replaceUserRoles(ctx, userId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:userId/data-scopes",
  requirePermission("users:assign_scope"),
  validateBody(replaceScopesSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await replaceUserDataScopes(ctx, userId, req.body.dataScopes);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/:userId/permissions",
  requirePermission("users:assign_role"),
  validateBody(replaceOverridesSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await replaceUserPermissionOverrides(ctx, userId, req.body.overrides);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:userId/resend-invite",
  requirePermission("users:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const userId = uuidSchema.parse(req.params.userId);
      const data = await resendUserInvitation(ctx, userId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
