import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  createSubscriptionChangeRequest,
  deleteCompanyLogo,
  getCompanyLogoBinary,
  getCompanySettings,
  getTenantSubscriptionDetails,
  listAdminManagement,
  listTenantAuditLogs,
  listTenantSupportAccessRequests,
  reviewTenantSupportAccessRequest,
  updateCompanyBranding,
  updateCompanyPolicies,
  uploadCompanyLogo,
  upsertAdminDelegationCeiling,
} from "./companyAdmin.service.js";

const router: Router = Router();

const brandingSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  legalName: z.string().trim().max(200).nullable().optional(),
  sectorDescriptor: z.string().trim().max(200).nullable().optional(),
  logoFileId: uuidSchema.nullable().optional(),
  logoVariant: z.string().trim().min(1).max(30).nullable().optional(),
  theme: z
    .object({
      accent: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/),
      accentHover: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      accentSoft: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      accentBorder: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      accentFg: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    })
    .nullable()
    .optional(),
});

const policiesSchema = z.object({
  currency: z.string().trim().min(2).max(6).optional(),
  currencySymbol: z.string().trim().min(1).max(10).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  dateFormat: z.string().trim().min(3).max(30).optional(),
  taxLabel: z.string().trim().min(1).max(80).optional(),
  defaultTaxRate: z.number().min(0).max(100).optional(),
  workingHours: z.string().trim().min(2).max(80).optional(),
  quotePrefix: z.string().trim().min(1).max(20).optional(),
  orderPrefix: z.string().trim().min(1).max(20).optional(),
  invoicePrefix: z.string().trim().min(1).max(20).optional(),
  paymentPrefix: z.string().trim().min(1).max(20).optional(),
  invoiceFooterNote: z.string().trim().max(2000).nullable().optional(),
  quoteApprovalDiscountThreshold: z.number().min(0).max(100).optional(),
  transferRequiresApproval: z.boolean().optional(),
  sessionTimeoutMinutes: z.number().int().min(5).max(1440).optional(),
  requireMfaForAdmins: z.boolean().optional(),
  attendanceConsentNotice: z.boolean().optional(),
});

const changeRequestSchema = z.object({
  requestedPlanName: z.string().trim().min(2).max(60),
  notes: z.string().trim().max(2000).nullable().optional(),
});

const delegationCeilingSchema = z.object({
  maxScope: z.enum(["OWN", "ASSIGNED", "BRANCH", "STORE", "WAREHOUSE", "COMPANY"]),
  maxModules: z.record(z.string(), z.unknown()).optional(),
  manageableRoleCodes: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  allowedBranchIds: z.array(uuidSchema).max(200).optional(),
  delegatableSensitiveFields: z.record(z.string(), z.boolean()).optional(),
  delegatableCapabilities: z.record(z.string(), z.boolean()).optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  isActive: z.boolean().optional(),
});

const reviewSupportSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT", "REVOKE"]),
});

const uploadLogoSchema = z.object({
  dataUrl: z.string().trim().min(10).max(3_200_000),
  fileName: z.string().trim().max(255).optional(),
});

router.use(authenticateTenant);

// Company Settings
router.get("/company-settings", requirePermission("tenant:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getCompanySettings(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/company-settings/branding",
  requirePermission("branding:update"),
  validateBody(brandingSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await updateCompanyBranding(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/company-settings/logo", async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const file = await getCompanyLogoBinary(ctx.tenantId);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, max-age=300");
    if (file.mimeType === "image/svg+xml") {
      res.setHeader("Content-Security-Policy", "sandbox");
    }
    res.status(200).send(file.buffer);
  } catch (err) {
    next(err);
  }
});

router.post(
  "/company-settings/logo",
  requirePermission("branding:update"),
  validateBody(uploadLogoSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await uploadCompanyLogo(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/company-settings/logo",
  requirePermission("branding:update"),
  async (_req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await deleteCompanyLogo(ctx);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/company-settings/policies",
  requirePermission("tenant:update"),
  validateBody(policiesSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await updateCompanyPolicies(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Subscription & Change Requests
router.get("/subscription", async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getTenantSubscriptionDetails(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/subscription/change-requests",
  validateBody(changeRequestSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createSubscriptionChangeRequest(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Admin Management & Delegation Ceilings
router.get("/admin-management", async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await listAdminManagement(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/admin-management/:adminUserId/ceiling",
  validateBody(delegationCeilingSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const adminUserId = uuidSchema.parse(req.params.adminUserId);
      const data = await upsertAdminDelegationCeiling(ctx, adminUserId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Tenant Audit Logs
router.get("/audit-logs", requirePermission("audit:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const module = typeof req.query.module === "string" ? req.query.module : undefined;
    const outcome = typeof req.query.outcome === "string" ? req.query.outcome : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listTenantAuditLogs(ctx, {
      q,
      module,
      outcome,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Tenant-Side Support Access Approval/Revoke
router.get("/support-access/requests", async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await listTenantSupportAccessRequests(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/support-access/requests/:requestId/review",
  validateBody(reviewSupportSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const requestId = uuidSchema.parse(req.params.requestId);
      const data = await reviewTenantSupportAccessRequest(ctx, requestId, req.body.decision);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
