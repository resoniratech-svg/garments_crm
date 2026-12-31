import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { prisma } from "../../lib/prisma.js";
import {
  emailSchema,
  optionalPhoneSchema,
  uuidSchema,
  validateBody,
} from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission, requirePermission } from "../../middleware/auth.js";
import {
  createBranch,
  createStore,
  createWarehouse,
  getBranchById,
  getStoreById,
  getWarehouseById,
  listBranches,
  listStores,
  listWarehouses,
  updateBranch,
  updateStore,
  updateWarehouse,
} from "./org.service.js";

const router: Router = Router();

const locationStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["ACTIVE", "INACTIVE"])
);

const optionalEmailSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  emailSchema.nullable().optional()
);

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable().optional()
  );

const optionalPhoneEmptyAsNull = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  optionalPhoneSchema
);

const statusToggleSchema = z.object({
  status: locationStatusSchema,
});

// ---- Branch Schemas ----
const createBranchSchema = z
  .object({
    branchCode: optionalText(50),
    code: optionalText(50),
    branchName: z.string().trim().min(1).max(150).optional(),
    name: z.string().trim().min(1).max(150).optional(),
    branchType: z.string().trim().min(1).max(80).optional(),
    managerId: uuidSchema.nullable().optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneEmptyAsNull,
    taxRegistrationNumber: optionalText(100),
    gstin: optionalText(100),
    addressLine: optionalText(500),
    address: optionalText(500),
    city: optionalText(100),
    state: optionalText(100),
    postalCode: optionalText(20),
    isHeadOffice: z.boolean().optional(),
    status: locationStatusSchema.optional(),
  })
  .refine((d) => Boolean(d.branchName || d.name), {
    message: "branchName (or name) is required",
    path: ["branchName"],
  });

const updateBranchSchema = z.object({
  branchCode: optionalText(50),
  code: optionalText(50),
  branchName: z.string().trim().min(1).max(150).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  branchType: z.string().trim().min(1).max(80).optional(),
  managerId: uuidSchema.nullable().optional(),
  email: optionalEmailSchema,
  phone: optionalPhoneEmptyAsNull,
  taxRegistrationNumber: optionalText(100),
  gstin: optionalText(100),
  addressLine: optionalText(500),
  address: optionalText(500),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: optionalText(20),
  isHeadOffice: z.boolean().optional(),
  status: locationStatusSchema.optional(),
});

// ---- Store Schemas ----
const createStoreSchema = z
  .object({
    branchId: uuidSchema,
    storeCode: optionalText(50),
    code: optionalText(50),
    storeName: z.string().trim().min(1).max(150).optional(),
    name: z.string().trim().min(1).max(150).optional(),
    storeType: z.string().trim().min(1).max(80).optional(),
    managerId: uuidSchema.nullable().optional(),
    workingHours: optionalText(100),
    email: optionalEmailSchema,
    phone: optionalPhoneEmptyAsNull,
    addressLine: optionalText(500),
    address: optionalText(500),
    city: optionalText(100),
    state: optionalText(100),
    postalCode: optionalText(20),
    status: locationStatusSchema.optional(),
  })
  .refine((d) => Boolean(d.storeName || d.name), {
    message: "storeName (or name) is required",
    path: ["storeName"],
  });

const updateStoreSchema = z.object({
  branchId: uuidSchema.optional(),
  storeCode: optionalText(50),
  code: optionalText(50),
  storeName: z.string().trim().min(1).max(150).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  storeType: z.string().trim().min(1).max(80).optional(),
  managerId: uuidSchema.nullable().optional(),
  workingHours: optionalText(100),
  email: optionalEmailSchema,
  phone: optionalPhoneEmptyAsNull,
  addressLine: optionalText(500),
  address: optionalText(500),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: optionalText(20),
  status: locationStatusSchema.optional(),
});

// ---- Warehouse Schemas ----
const createWarehouseSchema = z
  .object({
    branchId: uuidSchema.nullable().optional(),
    warehouseCode: optionalText(50),
    code: optionalText(50),
    warehouseName: z.string().trim().min(1).max(150).optional(),
    name: z.string().trim().min(1).max(150).optional(),
    warehouseType: z.string().trim().min(1).max(80).optional(),
    supervisorId: uuidSchema.nullable().optional(),
    zonesCount: z.coerce.number().int().min(1).max(200).optional(),
    utilizationPct: z.coerce.number().int().min(0).max(100).optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneEmptyAsNull,
    addressLine: optionalText(500),
    address: optionalText(500),
    city: optionalText(100),
    state: optionalText(100),
    postalCode: optionalText(20),
    status: locationStatusSchema.optional(),
  })
  .refine((d) => Boolean(d.warehouseName || d.name), {
    message: "warehouseName (or name) is required",
    path: ["warehouseName"],
  });

const updateWarehouseSchema = z.object({
  branchId: uuidSchema.nullable().optional(),
  warehouseCode: optionalText(50),
  code: optionalText(50),
  warehouseName: z.string().trim().min(1).max(150).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  warehouseType: z.string().trim().min(1).max(80).optional(),
  supervisorId: uuidSchema.nullable().optional(),
  zonesCount: z.coerce.number().int().min(1).max(200).optional(),
  utilizationPct: z.coerce.number().int().min(0).max(100).optional(),
  email: optionalEmailSchema,
  phone: optionalPhoneEmptyAsNull,
  addressLine: optionalText(500),
  address: optionalText(500),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: optionalText(20),
  status: locationStatusSchema.optional(),
});

router.use(authenticateTenant);

// ---- Branches ----
router.get("/branches", requirePermission("org:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status =
      typeof req.query.status === "string" ? locationStatusSchema.parse(req.query.status) : undefined;
    const data = await listBranches(ctx.tenantId, { q, status });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/branches/:branchId", requirePermission("org:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const branchId = uuidSchema.parse(req.params.branchId);
    const data = await getBranchById(ctx.tenantId, branchId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/branches",
  requirePermission("org:create"),
  validateBody(createBranchSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const b = req.body;
      const data = await createBranch(ctx, {
        branchCode: (b.branchCode ?? b.code) ?? undefined,
        branchName: b.branchName ?? b.name,
        branchType: b.branchType,
        managerId: b.managerId,
        email: b.email,
        phone: b.phone,
        taxRegistrationNumber: b.taxRegistrationNumber ?? b.gstin,
        addressLine: b.addressLine ?? b.address,
        city: b.city,
        state: b.state,
        postalCode: b.postalCode,
        isHeadOffice: b.isHeadOffice,
        status: b.status,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/branches/:branchId",
  requirePermission("org:update"),
  validateBody(updateBranchSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const branchId = uuidSchema.parse(req.params.branchId);
      const b = req.body;
      const data = await updateBranch(ctx, branchId, {
        ...((b.branchCode ?? b.code) !== undefined ? { branchCode: b.branchCode ?? b.code } : {}),
        ...((b.branchName ?? b.name) !== undefined ? { branchName: b.branchName ?? b.name } : {}),
        ...(b.branchType !== undefined ? { branchType: b.branchType } : {}),
        ...(b.managerId !== undefined ? { managerId: b.managerId } : {}),
        ...(b.email !== undefined ? { email: b.email } : {}),
        ...(b.phone !== undefined ? { phone: b.phone } : {}),
        ...((b.taxRegistrationNumber ?? b.gstin) !== undefined
          ? { taxRegistrationNumber: b.taxRegistrationNumber ?? b.gstin }
          : {}),
        ...((b.addressLine ?? b.address) !== undefined
          ? { addressLine: b.addressLine ?? b.address }
          : {}),
        ...(b.city !== undefined ? { city: b.city } : {}),
        ...(b.state !== undefined ? { state: b.state } : {}),
        ...(b.postalCode !== undefined ? { postalCode: b.postalCode } : {}),
        ...(b.isHeadOffice !== undefined ? { isHeadOffice: b.isHeadOffice } : {}),
        ...(b.status !== undefined ? { status: b.status } : {}),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/branches/:branchId/status",
  requirePermission("org:update"),
  validateBody(statusToggleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const branchId = uuidSchema.parse(req.params.branchId);
      const data = await updateBranch(ctx, branchId, { status: req.body.status });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ---- Stores ----
router.get(
  "/stores",
  requireAnyPermission(["org:read", "pos:read", "pos:create", "pos:daily_closing", "billing:read"]),
  async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const branchId =
      typeof req.query.branchId === "string" ? uuidSchema.parse(req.query.branchId) : undefined;
    const status =
      typeof req.query.status === "string" ? locationStatusSchema.parse(req.query.status) : undefined;
    const data = await listStores(ctx.tenantId, { branchId, status, q });
    if (ctx.roleCodes.includes("STORE_EXECUTIVE") && !ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
      const [actor, assignments] = await Promise.all([
        prisma.user.findUnique({
          where: { tenantId_id: { tenantId: ctx.tenantId, id: ctx.userId } },
          select: { storeId: true },
        }),
        prisma.userStoreAssignment.findMany({
          where: { tenantId: ctx.tenantId, userId: ctx.userId },
          select: { storeId: true },
        }),
      ]);
      const allowed = new Set<string>(assignments.map((a) => a.storeId));
      if (actor?.storeId) allowed.add(actor.storeId);
      res.status(200).json({ success: true, data: data.filter((s) => allowed.has(s.id)) });
      return;
    }
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/stores/:storeId", requirePermission("org:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const storeId = uuidSchema.parse(req.params.storeId);
    const data = await getStoreById(ctx.tenantId, storeId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/stores",
  requirePermission("org:create"),
  validateBody(createStoreSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const s = req.body;
      const data = await createStore(ctx, {
        branchId: s.branchId,
        storeCode: (s.storeCode ?? s.code) ?? undefined,
        storeName: s.storeName ?? s.name,
        storeType: s.storeType,
        managerId: s.managerId,
        workingHours: s.workingHours,
        email: s.email,
        phone: s.phone,
        addressLine: s.addressLine ?? s.address,
        city: s.city,
        state: s.state,
        postalCode: s.postalCode,
        status: s.status,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/stores/:storeId",
  requirePermission("org:update"),
  validateBody(updateStoreSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const storeId = uuidSchema.parse(req.params.storeId);
      const s = req.body;
      const data = await updateStore(ctx, storeId, {
        ...(s.branchId !== undefined ? { branchId: s.branchId } : {}),
        ...((s.storeCode ?? s.code) !== undefined ? { storeCode: s.storeCode ?? s.code } : {}),
        ...((s.storeName ?? s.name) !== undefined ? { storeName: s.storeName ?? s.name } : {}),
        ...(s.storeType !== undefined ? { storeType: s.storeType } : {}),
        ...(s.managerId !== undefined ? { managerId: s.managerId } : {}),
        ...(s.workingHours !== undefined ? { workingHours: s.workingHours } : {}),
        ...(s.email !== undefined ? { email: s.email } : {}),
        ...(s.phone !== undefined ? { phone: s.phone } : {}),
        ...((s.addressLine ?? s.address) !== undefined
          ? { addressLine: s.addressLine ?? s.address }
          : {}),
        ...(s.city !== undefined ? { city: s.city } : {}),
        ...(s.state !== undefined ? { state: s.state } : {}),
        ...(s.postalCode !== undefined ? { postalCode: s.postalCode } : {}),
        ...(s.status !== undefined ? { status: s.status } : {}),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/stores/:storeId/status",
  requirePermission("org:update"),
  validateBody(statusToggleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const storeId = uuidSchema.parse(req.params.storeId);
      const data = await updateStore(ctx, storeId, { status: req.body.status });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ---- Warehouses ----
router.get(
  "/warehouses",
  requireAnyPermission(["org:read", "sales:read", "quotations:read", "sales_orders:read", "inventory:read"]),
  async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const branchId =
      typeof req.query.branchId === "string" ? uuidSchema.parse(req.query.branchId) : undefined;
    const status =
      typeof req.query.status === "string" ? locationStatusSchema.parse(req.query.status) : undefined;
    if (ctx.roleCodes.includes("STORE_EXECUTIVE") && !ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
      res.status(200).json({ success: true, data: [] });
      return;
    }
    const data = await listWarehouses(ctx.tenantId, { branchId, status, q });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/warehouses/:warehouseId", requirePermission("org:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const warehouseId = uuidSchema.parse(req.params.warehouseId);
    const data = await getWarehouseById(ctx.tenantId, warehouseId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/warehouses",
  requirePermission("org:create"),
  validateBody(createWarehouseSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const w = req.body;
      const data = await createWarehouse(ctx, {
        branchId: w.branchId,
        warehouseCode: (w.warehouseCode ?? w.code) ?? undefined,
        warehouseName: w.warehouseName ?? w.name,
        warehouseType: w.warehouseType,
        supervisorId: w.supervisorId,
        zonesCount: w.zonesCount,
        utilizationPct: w.utilizationPct,
        email: w.email,
        phone: w.phone,
        addressLine: w.addressLine ?? w.address,
        city: w.city,
        state: w.state,
        postalCode: w.postalCode,
        status: w.status,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/warehouses/:warehouseId",
  requirePermission("org:update"),
  validateBody(updateWarehouseSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const warehouseId = uuidSchema.parse(req.params.warehouseId);
      const w = req.body;
      const data = await updateWarehouse(ctx, warehouseId, {
        ...(w.branchId !== undefined ? { branchId: w.branchId } : {}),
        ...((w.warehouseCode ?? w.code) !== undefined
          ? { warehouseCode: w.warehouseCode ?? w.code }
          : {}),
        ...((w.warehouseName ?? w.name) !== undefined
          ? { warehouseName: w.warehouseName ?? w.name }
          : {}),
        ...(w.warehouseType !== undefined ? { warehouseType: w.warehouseType } : {}),
        ...(w.supervisorId !== undefined ? { supervisorId: w.supervisorId } : {}),
        ...(w.zonesCount !== undefined ? { zonesCount: w.zonesCount } : {}),
        ...(w.utilizationPct !== undefined ? { utilizationPct: w.utilizationPct } : {}),
        ...(w.email !== undefined ? { email: w.email } : {}),
        ...(w.phone !== undefined ? { phone: w.phone } : {}),
        ...((w.addressLine ?? w.address) !== undefined
          ? { addressLine: w.addressLine ?? w.address }
          : {}),
        ...(w.city !== undefined ? { city: w.city } : {}),
        ...(w.state !== undefined ? { state: w.state } : {}),
        ...(w.postalCode !== undefined ? { postalCode: w.postalCode } : {}),
        ...(w.status !== undefined ? { status: w.status } : {}),
      });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/warehouses/:warehouseId/status",
  requirePermission("org:update"),
  validateBody(statusToggleSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const warehouseId = uuidSchema.parse(req.params.warehouseId);
      const data = await updateWarehouse(ctx, warehouseId, { status: req.body.status });
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
