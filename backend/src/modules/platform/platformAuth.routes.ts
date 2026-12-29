import { Router } from "express";
import { z } from "zod";
import type {
  PlatformAdminRole,
  PlatformAdminStatus,
  SupportAccessStatus,
} from "../../generated/prisma/enums.js";
import { getRequestContext } from "../../context/requestContext.js";
import { emailSchema, optionalPhoneSchema, passwordSchema, uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticatePlatform, extractClientMetadata } from "../../middleware/auth.js";
import {
  createPlatformAdmin,
  getPlatformAdminProfile,
  getPlatformCompanyMetadata,
  listPlatformCompanies,
  listTenantsForPlatform,
  loginPlatformAdmin,
  logoutPlatformSession,
  refreshPlatformSession,
  updateTenantStatusByPlatform,
  updateTenantSubscriptionByPlatform,
} from "./platformAuth.service.js";
import {
  createSupportAccessRequest,
  getPlatformSettings,
  grantSupportAccessRequest,
  listPlatformAdmins,
  listPlatformAuditLogs,
  listPlatformPlans,
  listSupportAccessRequests,
  revokeSupportAccessRequest,
  updatePlatformAdmin,
  updatePlatformPlan,
  updatePlatformSettings,
} from "./platformGovernance.service.js";
import { onboardTenantByPlatform } from "./platformOnboarding.service.js";
import { getPlatformDashboard } from "../dashboard/dashboard.service.js";

const router: Router = Router();

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "refreshToken is required"),
});

const PLATFORM_ROLE_MAP: Record<string, PlatformAdminRole> = {
  PLATFORM_SUPER_ADMIN: "PLATFORM_SUPER_ADMIN",
  "PLATFORM SUPER ADMIN": "PLATFORM_SUPER_ADMIN",
  PLATFORM_OPERATIONS: "PLATFORM_OPERATIONS",
  "PLATFORM OPERATIONS": "PLATFORM_OPERATIONS",
  BILLING_OPERATOR: "BILLING_OPERATOR",
  "BILLING OPERATOR": "BILLING_OPERATOR",
};

const platformRoleSchema = z.preprocess(
  (v) => (typeof v === "string" ? PLATFORM_ROLE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["PLATFORM_SUPER_ADMIN", "PLATFORM_OPERATIONS", "BILLING_OPERATOR"])
);

const platformAdminStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
  z.enum(["ACTIVE", "INACTIVE", "LOCKED"])
);

const createAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: emailSchema,
  password: passwordSchema,
  phone: optionalPhoneSchema,
  role: platformRoleSchema.optional(),
});

const updateAdminSchema = z
  .object({
    status: platformAdminStatusSchema.optional(),
    role: platformRoleSchema.optional(),
  })
  .refine((d) => Boolean(d.status || d.role), {
    message: "Provide status or role to update",
  });

const createSupportAccessSchema = z.object({
  tenantId: uuidSchema,
  reason: z.string().trim().min(3, "Diagnostic reason is required").max(2000),
  approverName: z.string().trim().max(150).nullable().optional(),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
});

const updateSettingsSchema = z.object({
  defaultTrialDays: z.coerce.number().int().min(1).max(365).optional(),
  maxSupportMinutes: z.coerce.number().int().min(15).max(480).optional(),
  defaultRegion: z.string().trim().min(2).max(80).optional(),
  enforceMfa: z.boolean().optional(),
});

const updateTenantStatusSchema = z.object({
  status: z.enum(["PENDING", "TRIAL", "ACTIVE", "SUSPENDED", "CLOSED"]),
  reason: z.string().trim().max(500).optional(),
});

const updatePlatformPlanSchema = z.object({
  seatLimit: z.coerce.number().int().min(1).max(1000000).optional(),
  storageLimitGb: z.coerce.number().int().min(1).max(1000000).optional(),
  monthlyFee: z.coerce.number().min(0).max(9999999999).optional(),
  monthlyFeePlaceholder: z.string().trim().max(80).optional(),
  highlights: z.array(z.string().trim().min(1).max(120)).max(15).optional(),
  includesMultiBranch: z.boolean().optional(),
  includesAdvancedAnalytics: z.boolean().optional(),
});

const updateTenantSubscriptionSchema = z.object({
  planName: z.string().trim().min(1).max(60),
  billingCycle: z.enum(["MONTHLY", "ANNUAL"]).optional(),
  subscriptionPrice: z.coerce.number().min(0).max(9999999999).optional(),
});

const onboardTenantSchema = z
  .object({
    // Step 1 — Company Details
    name: z.string().trim().min(2).max(150),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(50)
      .regex(/^[A-Z0-9][A-Z0-9_-]*$/, "Workspace code may contain uppercase letters, digits, hyphens, and underscores"),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may contain lowercase letters, digits, and hyphens only")
      .optional(),
    legalName: z.string().trim().max(200).nullable().optional(),
    sectorDescriptor: z.string().trim().max(200).nullable().optional(),
    region: z.string().trim().max(80).nullable().optional(),
    email: emailSchema.nullable().optional(),
    phone: optionalPhoneSchema,
    website: z.string().trim().url().max(255).nullable().optional(),
    taxRegistrationNumber: z.string().trim().max(100).nullable().optional(),
    currency: z.string().trim().min(2).max(6).toUpperCase().default("USD"),
    currencySymbol: z.string().trim().min(1).max(10).default("$"),
    timezone: z.string().trim().min(1).max(64).default("UTC"),
    dateFormat: z.string().trim().min(3).max(30).default("MMM DD, YYYY"),
    locale: z.string().trim().min(2).max(16).optional(),
    hqBranchName: z.string().trim().max(150).nullable().optional(),
    hqCity: z.string().trim().max(100).nullable().optional(),

    // Step 2 — White-Label Branding
    logoVariant: z.string().trim().min(1).max(30).nullable().optional(),
    theme: z
      .object({
        accent: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, "Accent must be a 6-digit hex color"),
        accentHover: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        accentSoft: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        accentBorder: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        accentFg: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      })
      .nullable()
      .optional(),

    // Step 3 — Plan & Limits
    planName: z.string().trim().min(1).max(60).default("Scale"),
    billingCycle: z.enum(["Monthly", "Annual", "MONTHLY", "ANNUAL"]).default("Monthly"),
    subscriptionPrice: z.coerce.number().min(0).max(9999999999).default(0),
    seatsLimit: z.coerce.number().int().min(1).max(1000000).default(25),
    storageLimitGb: z.coerce.number().int().min(1).max(1000000).default(25),
    enabledModules: z.array(z.string().trim().min(1).max(60)).min(1, "Select at least one enabled module"),
    initialStatus: z.enum(["ACTIVE", "TRIAL"]).optional(),
    renewalDate: z.string().trim().optional().nullable(),

    // Step 4 — Company Super Admin
    superAdminName: z.string().trim().min(1).max(200).optional(),
    superAdminFirstName: z.string().trim().min(1).max(100).optional(),
    superAdminLastName: z.string().trim().min(1).max(100).optional(),
    superAdminCode: z.string().trim().min(1).max(50).nullable().optional(),
    superAdminEmail: emailSchema,
    superAdminPhone: optionalPhoneSchema,
    superAdminPassword: passwordSchema,
  })
  .refine(
    (data) => Boolean(data.superAdminName?.trim() || data.superAdminFirstName?.trim()),
    {
      message: "Company Super Admin name is required",
      path: ["superAdminName"],
    }
  );

router.post("/auth/login", validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await loginPlatformAdmin(req.body, extractClientMetadata(req));
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/refresh", validateBody(refreshSchema), async (req, res, next) => {
  try {
    const result = await refreshPlatformSession(req.body.refreshToken);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/logout", authenticatePlatform, async (_req, res, next) => {
  try {
    const ctx = getRequestContext();
    if (ctx && ctx.actorType === "PLATFORM_ADMIN") {
      await logoutPlatformSession(ctx.sessionId, ctx.platformAdminId, ctx.ipAddress);
    }
    res.status(200).json({ success: true, message: "Platform session logged out" });
  } catch (err) {
    next(err);
  }
});

router.get("/auth/me", authenticatePlatform, async (_req, res, next) => {
  try {
    const ctx = getRequestContext();
    if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
      throw new Error("Platform context missing");
    }
    const data = await getPlatformAdminProfile(ctx.platformAdminId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/dashboard", authenticatePlatform, async (_req, res, next) => {
  try {
    const data = await getPlatformDashboard();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/admins", authenticatePlatform, async (_req, res, next) => {
  try {
    const data = await listPlatformAdmins();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/admins", authenticatePlatform, validateBody(createAdminSchema), async (req, res, next) => {
  try {
    const ctx = getRequestContext();
    if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
      throw new Error("Platform context missing");
    }
    const data = await createPlatformAdmin(
      { platformAdminId: ctx.platformAdminId, role: ctx.role },
      req.body,
      ctx.ipAddress
    );
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/admins/:adminId",
  authenticatePlatform,
  validateBody(updateAdminSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const adminId = uuidSchema.parse(req.params.adminId);
      const data = await updatePlatformAdmin(ctx, adminId, req.body as {
        status?: PlatformAdminStatus;
        role?: PlatformAdminRole;
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/support-access", authenticatePlatform, async (req, res, next) => {
  try {
    const tenantId =
      typeof req.query.tenantId === "string" && req.query.tenantId !== "all"
        ? uuidSchema.parse(req.query.tenantId)
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum(["PENDING_APPROVAL", "ACTIVE", "EXPIRED", "REVOKED", "REJECTED"])
            .parse(req.query.status.trim().toUpperCase().replace(/\s+/g, "_")) as SupportAccessStatus)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listSupportAccessRequests({
      tenantId,
      status,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/support-access",
  authenticatePlatform,
  validateBody(createSupportAccessSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const data = await createSupportAccessRequest(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/support-access/:requestId/grant",
  authenticatePlatform,
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const requestId = uuidSchema.parse(req.params.requestId);
      const data = await grantSupportAccessRequest(ctx, requestId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/support-access/:requestId/revoke",
  authenticatePlatform,
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const requestId = uuidSchema.parse(req.params.requestId);
      const data = await revokeSupportAccessRequest(ctx, requestId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/audit-logs", authenticatePlatform, async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const outcome = typeof req.query.outcome === "string" ? req.query.outcome : undefined;
    const entityType =
      typeof req.query.entityType === "string" ? req.query.entityType : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listPlatformAuditLogs({
      q,
      category,
      outcome,
      entityType,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/settings", authenticatePlatform, async (_req, res, next) => {
  try {
    const data = await getPlatformSettings();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/settings",
  authenticatePlatform,
  validateBody(updateSettingsSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const data = await updatePlatformSettings(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/onboarding",
  authenticatePlatform,
  validateBody(onboardTenantSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const data = await onboardTenantByPlatform(ctx.platformAdminId, req.body, ctx.ipAddress);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/companies", authenticatePlatform, async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize = typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listPlatformCompanies({ q, status, page, pageSize });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/companies/:tenantId/metadata", authenticatePlatform, async (req, res, next) => {
  try {
    const tenantId = uuidSchema.parse(req.params.tenantId);
    const data = await getPlatformCompanyMetadata(tenantId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/companies/:tenantId/status",
  authenticatePlatform,
  validateBody(updateTenantStatusSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const tenantId = uuidSchema.parse(req.params.tenantId);
      const data = await updateTenantStatusByPlatform(
        ctx.platformAdminId,
        tenantId,
        req.body.status,
        req.body.reason,
        ctx.ipAddress
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/plans", authenticatePlatform, async (_req, res, next) => {
  try {
    const data = await listPlatformPlans();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/plans/:planId",
  authenticatePlatform,
  validateBody(updatePlatformPlanSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const data = await updatePlatformPlan(ctx, String(req.params.planId), req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/companies/:tenantId/subscription",
  authenticatePlatform,
  validateBody(updateTenantSubscriptionSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const tenantId = uuidSchema.parse(req.params.tenantId);
      const data = await updateTenantSubscriptionByPlatform(
        ctx.platformAdminId,
        tenantId,
        req.body,
        ctx.ipAddress
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/tenants", authenticatePlatform, async (_req, res, next) => {
  try {
    const data = await listTenantsForPlatform();
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/tenants/:tenantId/status",
  authenticatePlatform,
  validateBody(updateTenantStatusSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequestContext();
      if (!ctx || ctx.actorType !== "PLATFORM_ADMIN") {
        throw new Error("Platform context missing");
      }
      const tenantId = uuidSchema.parse(req.params.tenantId);
      const data = await updateTenantStatusByPlatform(
        ctx.platformAdminId,
        tenantId,
        req.body.status,
        req.body.reason,
        ctx.ipAddress
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
