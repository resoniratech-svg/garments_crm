import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  addAttributeValue,
  createAttribute,
  createCategory,
  createLabelPrintLogs,
  createProduct,
  deleteProduct,
  getProductById,
  getProductImageBinary,
  listAttributes,
  listCategories,
  listLabelPrintHistory,
  listProducts,
  lookupByQrOrCode,
  regenerateVariantQr,
  updateAttribute,
  updateCategory,
  updateProduct,
  uploadProductImage,
} from "./catalog.service.js";

const router: Router = Router();

router.use(authenticateTenant);

const categoryStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["ACTIVE", "INACTIVE"])
);

const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(150),
  code: z.string().trim().min(1).max(60).optional(),
  parentCategoryId: uuidSchema.nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: categoryStatusSchema.optional(),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  code: z.string().trim().min(1).max(60).optional(),
  parentCategoryId: uuidSchema.nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: categoryStatusSchema.optional(),
});

const attributeTypeSchema = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const upper = v.toUpperCase();
    if (upper === "DROPDOWN") return "SELECT";
    return upper;
  },
  z.enum(["TEXT", "NUMBER", "SELECT", "COLOR", "SIZE", "BOOLEAN"])
);

const createAttributeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().min(1).max(60).optional(),
  categoryId: uuidSchema.nullable().optional(),
  attributeType: attributeTypeSchema.optional(),
  isVariantAttribute: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  values: z.array(z.string().trim().min(1).max(100)).optional(),
});

const addAttributeValueSchema = z.object({
  value: z.string().trim().min(1).max(100),
  displayLabel: z.string().trim().min(1).max(150).optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
});

const updateAttributeSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  attributeType: attributeTypeSchema.optional(),
  isVariantAttribute: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  status: z
    .preprocess((v) => (typeof v === "string" ? v.toUpperCase() : v), z.enum(["ACTIVE", "INACTIVE"]))
    .optional(),
  values: z.array(z.string().trim().min(1).max(100)).optional(),
});

const LABEL_ACTION_MAP: Record<string, string> = {
  GENERATED: "GENERATED",
  PNG: "PNG",
  SVG: "SVG",
  PDF_SHEET: "PDF_SHEET",
  "PDF SHEET": "PDF_SHEET",
  PRINT: "PRINT",
  REGENERATED: "REGENERATED",
};

const labelActionSchema = z.preprocess(
  (v) => (typeof v === "string" ? LABEL_ACTION_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["GENERATED", "PNG", "SVG", "PDF_SHEET", "PRINT", "REGENERATED"])
);

const labelLogItemSchema = z.object({
  productVariantId: uuidSchema,
  action: labelActionSchema,
  template: z.string().trim().min(1).max(40).optional(),
  copies: z.coerce.number().int().min(1).max(500).optional(),
});

const createLabelHistorySchema = z.union([
  labelLogItemSchema,
  z.object({
    items: z.array(labelLogItemSchema).min(1).max(200),
  }),
]);

const productStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"])
);

const variantStatusSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.toUpperCase() : v),
  z.enum(["ACTIVE", "INACTIVE", "DISCONTINUED"])
);

const productImageInputSchema = z.object({
  fileName: z.string().trim().max(255).optional(),
  mimeType: z.string().trim().max(100).optional(),
  dataBase64: z.string().min(10),
});

const variantInputSchema = z.object({
  id: uuidSchema.optional(),
  sku: z.string().trim().min(1).max(100),
  barcode: z.string().trim().max(100).nullable().optional(),
  variantName: z.string().trim().max(200).optional(),
  colour: z.string().trim().max(60).nullable().optional(),
  size: z.string().trim().max(50).nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  mrp: z.coerce.number().min(0).nullable().optional(),
  sellingPrice: z.coerce.number().min(0),
  purchasePrice: z.coerce.number().min(0).optional(),
  reorderLevel: z.coerce.number().min(0).optional(),
  openingStock: z.coerce.number().int().min(0).optional(),
  status: variantStatusSchema.optional(),
});

const openingLocationSchema = z
  .object({
    warehouseId: uuidSchema.nullable().optional(),
    storeId: uuidSchema.nullable().optional(),
  })
  .nullable()
  .optional();

const createProductSchema = z.object({
  name: z.string().trim().min(1).max(200),
  code: z.string().trim().min(1).max(80),
  categoryId: uuidSchema,
  supplierId: uuidSchema.nullable().optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  baseUnit: z.string().trim().min(1).max(30).optional(),
  productType: z
    .enum(["FINISHED_GOOD", "RAW_MATERIAL", "ACCESSORY", "SERVICE"])
    .optional(),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  status: productStatusSchema.optional(),
  openingLocation: openingLocationSchema,
  image: productImageInputSchema.nullable().optional(),
  variants: z.array(variantInputSchema).min(1, "At least one variant is required"),
});

const updateProductSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  code: z.string().trim().min(1).max(80).optional(),
  categoryId: uuidSchema.optional(),
  supplierId: uuidSchema.nullable().optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  baseUnit: z.string().trim().min(1).max(30).optional(),
  productType: z
    .enum(["FINISHED_GOOD", "RAW_MATERIAL", "ACCESSORY", "SERVICE"])
    .optional(),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  status: productStatusSchema.optional(),
  openingLocation: openingLocationSchema,
  variants: z.array(variantInputSchema).min(1).optional(),
});

// Categories
router.get("/categories", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const rawStatus =
      typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus === "ACTIVE" || rawStatus === "INACTIVE" || rawStatus === "ALL"
        ? rawStatus
        : undefined;
    const data = await listCategories(ctx.tenantId, { status });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/categories",
  requirePermission("catalog:create"),
  validateBody(createCategorySchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createCategory(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/categories/:categoryId",
  requirePermission("catalog:update"),
  validateBody(updateCategorySchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const categoryId = uuidSchema.parse(req.params.categoryId);
      const data = await updateCategory(ctx, categoryId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Attributes & Values
router.get("/attributes", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const categoryId =
      typeof req.query.categoryId === "string" && req.query.categoryId
        ? uuidSchema.parse(req.query.categoryId)
        : undefined;
    const rawStatus =
      typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus === "ACTIVE" || rawStatus === "INACTIVE" || rawStatus === "ALL"
        ? rawStatus
        : undefined;
    const data = await listAttributes(ctx.tenantId, { categoryId, status });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/attributes",
  requirePermission("catalog:create"),
  validateBody(createAttributeSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createAttribute(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/attributes/:attributeId/values",
  requirePermission("catalog:update"),
  validateBody(addAttributeValueSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const attributeId = uuidSchema.parse(req.params.attributeId);
      const data = await addAttributeValue(ctx, attributeId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/attributes/:attributeId",
  requirePermission("catalog:update"),
  validateBody(updateAttributeSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const attributeId = uuidSchema.parse(req.params.attributeId);
      const data = await updateAttribute(ctx, attributeId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Products & Variants
router.get("/products", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const categoryId =
      typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listProducts(ctx, { q, categoryId, status, page, pageSize });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/products/:productId", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const productId = uuidSchema.parse(req.params.productId);
    const data = await getProductById(ctx, productId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/products",
  requirePermission("catalog:create"),
  validateBody(createProductSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createProduct(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/products/:productId",
  requirePermission("catalog:update"),
  validateBody(updateProductSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const productId = uuidSchema.parse(req.params.productId);
      const data = await updateProduct(ctx, productId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/products/:productId",
  requirePermission("catalog:delete"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const productId = uuidSchema.parse(req.params.productId);
      const data = await deleteProduct(ctx, productId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// Private Product Images
router.post(
  "/products/:productId/images",
  requirePermission("catalog:update"),
  validateBody(productImageInputSchema.extend({ isPrimary: z.boolean().optional() })),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const productId = uuidSchema.parse(req.params.productId);
      const data = await uploadProductImage(ctx, productId, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/products/:productId/images/:imageId",
  requirePermission("catalog:read"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const productId = uuidSchema.parse(req.params.productId);
      const imageId = uuidSchema.parse(req.params.imageId);
      const file = await getProductImageBinary(ctx, productId, imageId);
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.status(200).send(file.buffer);
    } catch (err) {
      next(err);
    }
  }
);

// QR / Barcode Lookup & Regeneration
router.get("/qr/lookup", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const data = await lookupByQrOrCode(ctx, code);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/variants/:variantId/qr/regenerate",
  requirePermission("catalog:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const variantId = uuidSchema.parse(req.params.variantId);
      const data = await regenerateVariantQr(ctx, variantId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/labels/history", requirePermission("catalog:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const productVariantId =
      typeof req.query.variantId === "string" && req.query.variantId
        ? uuidSchema.parse(req.query.variantId)
        : undefined;
    const action =
      typeof req.query.action === "string" && req.query.action !== "all"
        ? labelActionSchema.parse(req.query.action)
        : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize =
      typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listLabelPrintHistory(ctx.tenantId, {
      q,
      action,
      productVariantId,
      page: Number.isFinite(page) ? page : undefined,
      pageSize: Number.isFinite(pageSize) ? pageSize : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/labels/history",
  requirePermission("catalog:read"),
  validateBody(createLabelHistorySchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const entries = "items" in req.body ? req.body.items : [req.body];
      const data = await createLabelPrintLogs(ctx, entries);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
