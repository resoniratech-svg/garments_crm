import { Router } from "express";
import { z } from "zod";
import type { LeadSource, LeadStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import {
  emailSchema,
  phoneSchema,
  uuidSchema,
  validateBody,
} from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import { createLead, getLeadById, listLeads, updateLead } from "./leads.service.js";
import {
  addLeadNote,
  getLeadTimeline,
  listLeadNotes,
} from "../crm-activities/crmActivities.service.js";

const router: Router = Router();

const LEAD_SOURCE_MAP: Record<string, LeadSource> = {
  WALK_IN: "WALK_IN",
  "WALK-IN": "WALK_IN",
  WEBSITE: "WEBSITE",
  REFERRAL: "REFERRAL",
  TRADE_SHOW: "TRADE_SHOW",
  "TRADE SHOW": "TRADE_SHOW",
  COLD_CALL: "COLD_CALL",
  "COLD CALL": "COLD_CALL",
  SOCIAL_MEDIA: "SOCIAL_MEDIA",
  "SOCIAL MEDIA": "SOCIAL_MEDIA",
  PARTNER: "PARTNER",
  OTHER: "OTHER",
};

const LEAD_STATUS_MAP: Record<string, LeadStatus> = {
  NEW: "NEW",
  INTERESTED: "INTERESTED",
  QUALIFIED: "QUALIFIED",
  CONVERTED: "CONVERTED",
  LOST: "LOST",
};

const leadSourceSchema = z.preprocess(
  (v) => (typeof v === "string" ? LEAD_SOURCE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum([
    "WALK_IN",
    "WEBSITE",
    "REFERRAL",
    "TRADE_SHOW",
    "COLD_CALL",
    "SOCIAL_MEDIA",
    "PARTNER",
    "OTHER",
  ])
);

const leadStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? LEAD_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["NEW", "INTERESTED", "QUALIFIED", "CONVERTED", "LOST"])
);

const optionalEmailSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  emailSchema.nullable().optional()
);

const optionalTextSchema = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional()
  );

const createLeadSchema = z
  .object({
    leadName: z.string().trim().min(1, "Lead Name is required").max(150),
    companyName: optionalTextSchema(200),
    phone: phoneSchema.optional(),
    mobileNumber: phoneSchema.optional(),
    email: optionalEmailSchema,
    leadSource: leadSourceSchema.optional(),
    customLeadSource: optionalTextSchema(100),
    status: leadStatusSchema.optional(),
    assignedEmployeeId: uuidSchema.optional(),
    branchId: uuidSchema.nullable().optional(),
    notes: optionalTextSchema(2000),
  })
  .refine((data) => Boolean(data.phone || data.mobileNumber), {
    message: "Mobile Number is required",
    path: ["mobileNumber"],
  });

const updateLeadSchema = z.object({
  leadName: z.string().trim().min(1).max(150).optional(),
  companyName: optionalTextSchema(200),
  phone: phoneSchema.optional(),
  mobileNumber: phoneSchema.optional(),
  email: optionalEmailSchema,
  leadSource: leadSourceSchema.optional(),
  customLeadSource: optionalTextSchema(100),
  status: leadStatusSchema.optional(),
  assignedEmployeeId: uuidSchema.optional(),
  branchId: uuidSchema.nullable().optional(),
  notes: optionalTextSchema(2000),
  lostReason: optionalTextSchema(500),
});

const leadNoteSchema = z.object({
  title: z.string().trim().max(150).optional(),
  description: z.string().trim().min(1, "Note details are required").max(4000),
});

router.use(authenticateTenant);

router.get("/", requirePermission("leads:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string" ? leadStatusSchema.parse(req.query.status) : undefined;
    const leadSource =
      typeof req.query.leadSource === "string"
        ? leadSourceSchema.parse(req.query.leadSource)
        : undefined;
    const assignedEmployeeId =
      typeof req.query.assignedEmployeeId === "string"
        ? uuidSchema.parse(req.query.assignedEmployeeId)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string" ? uuidSchema.parse(req.query.branchId) : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listLeads(ctx, {
      q,
      status,
      leadSource,
      assignedEmployeeId,
      branchId,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  requirePermission("leads:create"),
  validateBody(createLeadSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { mobileNumber, phone, ...rest } = req.body;
      const data = await createLead(ctx, {
        ...rest,
        phone: (phone ?? mobileNumber) as string,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:leadId", requirePermission("leads:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const leadId = uuidSchema.parse(req.params.leadId);
    const data = await getLeadById(ctx, leadId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:leadId",
  requirePermission("leads:update"),
  validateBody(updateLeadSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const leadId = uuidSchema.parse(req.params.leadId);
      const { mobileNumber, phone, ...rest } = req.body;
      const resolvedPhone = phone ?? mobileNumber;
      const data = await updateLead(ctx, leadId, {
        ...rest,
        ...(resolvedPhone !== undefined ? { phone: resolvedPhone } : {}),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:leadId/notes", requirePermission("leads:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const leadId = uuidSchema.parse(req.params.leadId);
    const data = await listLeadNotes(ctx, leadId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:leadId/notes",
  requirePermission("leads:update"),
  validateBody(leadNoteSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const leadId = uuidSchema.parse(req.params.leadId);
      const data = await addLeadNote(ctx, leadId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:leadId/timeline", requirePermission("leads:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const leadId = uuidSchema.parse(req.params.leadId);
    const data = await getLeadTimeline(ctx, leadId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
