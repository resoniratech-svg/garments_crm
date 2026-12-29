import { Router } from "express";
import { z } from "zod";
import type { CustomerStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import {
  emailSchema,
  phoneSchema,
  uuidSchema,
  validateBody,
} from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  addCustomerContact,
  addCustomerNote,
  checkCustomerDuplicates,
  convertLeadToCustomer,
  createCustomer,
  exportCustomerLedgerCsv,
  exportCustomersCsv,
  getCustomerById,
  getCustomerLedger,
  importCustomerContacts,
  listCustomerNotes,
  listCustomers,
  reassignCustomerOwner,
  removeCustomerContact,
  updateCustomer,
  updateCustomerContact,
} from "./customers.service.js";

const router: Router = Router();

const CUSTOMER_STATUS_MAP: Record<string, CustomerStatus> = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
};

const customerStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? CUSTOMER_STATUS_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["ACTIVE", "INACTIVE"])
);

const followUpStatusSchema = z.enum(["all", "due", "overdue"]);

const optionalEmailSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  emailSchema.nullable().optional()
);

const optionalTextSchema = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional()
  );

const checkDuplicatesSchema = z.object({
  phone: phoneSchema.optional(),
  email: optionalEmailSchema,
  businessName: optionalTextSchema(200),
  excludeCustomerId: uuidSchema.optional(),
});

const createCustomerSchema = z.object({
  businessName: z.string().trim().min(1, "Business Name is required").max(200),
  contactPerson: z.string().trim().min(1, "Contact Person is required").max(150),
  category: z.string().trim().min(1).max(80).optional(),
  customerSource: z.string().trim().min(1).max(80).optional(),
  leadSource: z.string().trim().min(1).max(80).optional(),
  phone: phoneSchema,
  email: optionalEmailSchema,
  address: optionalTextSchema(500),
  city: optionalTextSchema(120),
  state: optionalTextSchema(120),
  taxId: optionalTextSchema(50),
  assignedEmployeeId: uuidSchema.optional(),
  branchId: uuidSchema.nullable().optional(),
  status: customerStatusSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  notes: optionalTextSchema(2000),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  mapZone: z.record(z.string(), z.unknown()).nullable().optional(),
});

const updateCustomerSchema = z.object({
  businessName: z.string().trim().min(1).max(200).optional(),
  contactPerson: z.string().trim().min(1).max(150).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  customerSource: z.string().trim().min(1).max(80).optional(),
  leadSource: z.string().trim().min(1).max(80).optional(),
  phone: phoneSchema.optional(),
  email: optionalEmailSchema,
  address: optionalTextSchema(500),
  city: optionalTextSchema(120),
  state: optionalTextSchema(120),
  taxId: optionalTextSchema(50),
  assignedEmployeeId: uuidSchema.optional(),
  branchId: uuidSchema.nullable().optional(),
  status: customerStatusSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  notes: optionalTextSchema(2000),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  mapZone: z.record(z.string(), z.unknown()).nullable().optional(),
});

const reassignSchema = z.object({
  assignedEmployeeId: uuidSchema,
  branchId: uuidSchema.nullable().optional(),
});

// Decision #1: Import validates rows individually so invalid 10-digit phones produce per-row errors
const importCustomersSchema = z.object({
  rows: z
    .array(
      z.object({
        businessName: z.string().optional(),
        contactPerson: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().nullable().optional(),
        category: z.string().optional(),
        customerSource: z.string().optional(),
        city: z.string().nullable().optional(),
        state: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
        taxId: z.string().nullable().optional(),
        status: customerStatusSchema.optional(),
        assignedEmployeeId: uuidSchema.optional(),
        branchId: uuidSchema.nullable().optional(),
      })
    )
    .min(1, "At least one contact row is required")
    .max(500),
  defaults: z
    .object({
      status: customerStatusSchema.optional(),
      assignedEmployeeId: uuidSchema.optional(),
      customerSource: z.string().trim().max(80).optional(),
    })
    .optional(),
});

const convertLeadSchema = z.object({
  businessName: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  address: optionalTextSchema(500),
  city: optionalTextSchema(120),
  state: optionalTextSchema(120),
  taxId: optionalTextSchema(50),
  assignedEmployeeId: uuidSchema.optional(),
});

const createContactSchema = z.object({
  name: z.string().trim().min(1, "Contact name is required").max(150),
  designation: z.string().trim().max(120).optional(),
  phone: phoneSchema,
  email: optionalEmailSchema,
  isPrimary: z.boolean().optional(),
});

const updateContactSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  designation: z.string().trim().max(120).optional(),
  phone: phoneSchema.optional(),
  email: optionalEmailSchema,
  isPrimary: z.boolean().optional(),
});

const createNoteSchema = z.object({
  title: z.string().trim().max(150).optional(),
  description: z.string().trim().min(1, "Note details are required").max(4000),
});

router.use(authenticateTenant);

router.get("/", requirePermission("customers:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const category =
      typeof req.query.category === "string" ? req.query.category : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? customerStatusSchema.parse(req.query.status)
        : undefined;
    const followUpStatus =
      typeof req.query.followUpStatus === "string"
        ? followUpStatusSchema.parse(req.query.followUpStatus)
        : undefined;
    const assignedEmployeeId =
      typeof req.query.assignedEmployeeId === "string"
        ? uuidSchema.parse(req.query.assignedEmployeeId)
        : undefined;
    const branchId =
      typeof req.query.branchId === "string"
        ? uuidSchema.parse(req.query.branchId)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listCustomers(ctx, {
      q,
      category,
      status,
      followUpStatus,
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

router.get("/export", requirePermission("customers:export"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const category =
      typeof req.query.category === "string" ? req.query.category : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? customerStatusSchema.parse(req.query.status)
        : undefined;

    const data = await exportCustomersCsv(ctx, { q, category, status });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/ledger", requirePermission("customer_ledger:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const customerId =
      typeof req.query.customerId === "string" && req.query.customerId !== "all"
        ? uuidSchema.parse(req.query.customerId)
        : undefined;

    const data = await getCustomerLedger(ctx, customerId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/ledger/export",
  requirePermission("customer_ledger:export"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId =
        typeof req.query.customerId === "string" && req.query.customerId !== "all"
          ? uuidSchema.parse(req.query.customerId)
          : undefined;

      const data = await exportCustomerLedgerCsv(ctx, customerId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/check-duplicates",
  requirePermission("customers:read"),
  validateBody(checkDuplicatesSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await checkCustomerDuplicates(ctx, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/",
  requirePermission("customers:create"),
  validateBody(createCustomerSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { leadSource, customerSource, ...rest } = req.body;
      const data = await createCustomer(ctx, {
        ...rest,
        customerSource: customerSource ?? leadSource,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/import",
  requirePermission("customers:create"),
  validateBody(importCustomersSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await importCustomerContacts(ctx, req.body.rows, req.body.defaults);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/convert-lead/:leadId",
  requirePermission("customers:create"),
  requirePermission("leads:update"),
  validateBody(convertLeadSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const leadId = uuidSchema.parse(req.params.leadId);
      const data = await convertLeadToCustomer(ctx, leadId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/:customerId", requirePermission("customers:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const customerId = uuidSchema.parse(req.params.customerId);
    const data = await getCustomerById(ctx, customerId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:customerId",
  requirePermission("customers:update"),
  validateBody(updateCustomerSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const { leadSource, customerSource, ...rest } = req.body;
      const data = await updateCustomer(ctx, customerId, {
        ...rest,
        ...(customerSource !== undefined || leadSource !== undefined
          ? { customerSource: customerSource ?? leadSource }
          : {}),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:customerId/reassign",
  requirePermission("customers:update"),
  validateBody(reassignSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const data = await reassignCustomerOwner(
        ctx,
        customerId,
        req.body.assignedEmployeeId,
        req.body.branchId
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:customerId/contacts",
  requirePermission("customers:update"),
  validateBody(createContactSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const data = await addCustomerContact(ctx, customerId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/:customerId/contacts/:contactId",
  requirePermission("customers:update"),
  validateBody(updateContactSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const contactId = uuidSchema.parse(req.params.contactId);
      const data = await updateCustomerContact(ctx, customerId, contactId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/:customerId/contacts/:contactId",
  requirePermission("customers:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const contactId = uuidSchema.parse(req.params.contactId);
      const data = await removeCustomerContact(ctx, customerId, contactId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/:customerId/notes",
  requirePermission("customers:read"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const data = await listCustomerNotes(ctx, customerId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/:customerId/notes",
  requirePermission("customers:update"),
  validateBody(createNoteSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const data = await addCustomerNote(ctx, customerId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/:customerId/ledger",
  requirePermission("customer_ledger:read"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const customerId = uuidSchema.parse(req.params.customerId);
      const data = await getCustomerLedger(ctx, customerId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
