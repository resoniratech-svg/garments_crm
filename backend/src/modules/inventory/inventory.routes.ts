import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { optionalPhoneSchema, uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requirePermission } from "../../middleware/auth.js";
import {
  approveStockAdjustment,
  approveStockCount,
  approveStockTransfer,
  cancelStockTransfer,
  createStockAdjustment,
  createStockTransfer,
  dispatchStockTransfer,
  getStockBalanceById,
  listPendingAdjustmentsAndCounts,
  listStockBalances,
  listStockMovements,
  listStockTransfers,
  receiveStockTransfer,
  recordStockIssue,
  recordStockReceipt,
  reversePostedMovement,
  submitStockCount,
  submitStockTransfer,
  updateBalanceReorderLevel,
  updateDraftAdjustment,
} from "./inventory.service.js";
import { prisma } from "../../lib/prisma.js";

const router: Router = Router();

router.use(authenticateTenant);

const reorderLevelSchema = z.object({
  reorderLevel: z.coerce.number().min(0),
});

const receiptSchema = z.object({
  productVariantId: uuidSchema,
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  quantity: z.coerce.number().int().min(1),
  unitCost: z.coerce.number().min(0).optional(),
  supplierName: z.string().trim().max(150).nullable().optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  occurredAt: z.string().trim().optional(),
  reason: z.string().trim().max(255).optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
});

const issueSchema = z.object({
  productVariantId: uuidSchema,
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  quantity: z.coerce.number().int().min(1),
  reason: z.string().trim().min(1).max(255),
  issueToType: z.enum(["Store", "Branch", "Department", "Employee", "Other"]).optional(),
  issueToTarget: z.string().trim().max(150).nullable().optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  occurredAt: z.string().trim().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  saveAsDraft: z.boolean().optional(),
});

const countSchema = z.object({
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  reason: z.string().trim().max(255).optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  items: z
    .array(
      z.object({
        productVariantId: uuidSchema,
        physicalQuantity: z.coerce.number().int().min(0),
      })
    )
    .min(1),
});

const approveCountSchema = z.object({
  decision: z.enum(["APPROVED", "CANCELLED"]).default("APPROVED"),
  remarks: z.string().trim().max(1000).optional(),
});

const adjustmentSchema = z.object({
  productVariantId: uuidSchema,
  warehouseId: uuidSchema.nullable().optional(),
  storeId: uuidSchema.nullable().optional(),
  direction: z.enum(["Increase", "Decrease"]),
  quantity: z.coerce.number().int().min(1),
  reason: z.string().trim().min(1).max(255),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  saveAsDraft: z.boolean().optional(),
});

const updateAdjustmentSchema = z.object({
  quantityChange: z.coerce.number().int().optional(),
  reason: z.string().trim().min(1).max(255).optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  submitForApproval: z.boolean().optional(),
});

const approveAdjustmentSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]).default("APPROVED"),
  remarks: z.string().trim().max(1000).optional(),
});

const reverseMovementSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

const dispatchModeSchema = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const map: Record<string, string> = {
      OWN_FLEET: "OWN_FLEET",
      "OWN FLEET": "OWN_FLEET",
      COURIER_PARCEL: "COURIER_PARCEL",
      "COURIER / PARCEL": "COURIER_PARCEL",
      TRANSPORT_LORRY: "TRANSPORT_LORRY",
      "TRANSPORT / LORRY": "TRANSPORT_LORRY",
      OTHER: "OTHER",
    };
    return map[v.trim().toUpperCase()] ?? v.trim().toUpperCase();
  },
  z.enum(["OWN_FLEET", "COURIER_PARCEL", "TRANSPORT_LORRY", "OTHER"])
);

const createTransferSchema = z.object({
  sourceWarehouseId: uuidSchema.nullable().optional(),
  sourceStoreId: uuidSchema.nullable().optional(),
  destinationWarehouseId: uuidSchema.nullable().optional(),
  destinationStoreId: uuidSchema.nullable().optional(),
  transferDate: z.string().trim().optional(),
  expectedArrivalDate: z.string().trim().nullable().optional(),
  dispatchMode: dispatchModeSchema.nullable().optional(),
  customDispatchMode: z.string().trim().max(100).nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  carrierRef: z.string().trim().max(120).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
  driverPhone: optionalPhoneSchema,
  reason: z.string().trim().max(255).optional(),
  remarks: z.string().trim().max(1000).nullable().optional(),
  requiresApproval: z.boolean().optional(),
  saveAsDraft: z.boolean().optional(),
  completeImmediately: z.boolean().optional(),
  items: z
    .array(
      z.object({
        productVariantId: uuidSchema,
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

const dispatchTransferSchema = z.object({
  dispatchMode: dispatchModeSchema.nullable().optional(),
  customDispatchMode: z.string().trim().max(100).nullable().optional(),
  carrierName: z.string().trim().max(120).nullable().optional(),
  carrierRef: z.string().trim().max(120).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
  driverPhone: optionalPhoneSchema,
});

const receiveTransferSchema = z.object({
  receiptRemarks: z.string().trim().max(1000).nullable().optional(),
  items: z
    .array(
      z.object({
        productVariantId: uuidSchema,
        receivedQuantity: z.coerce.number().int().min(0),
        rejectedQuantity: z.coerce.number().int().min(0).optional(),
      })
    )
    .min(1),
});

const cancelTransferSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

// ============================================================================
// STOCK BALANCES & REORDER LEVEL
// ============================================================================

router.get("/balances", requirePermission("inventory:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const locationId = typeof req.query.locationId === "string" ? req.query.locationId : undefined;
    const lowStockOnly = req.query.lowStockOnly === "true";
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize = typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listStockBalances(ctx, { q, locationId, lowStockOnly, page, pageSize });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/balances/:balanceId", requirePermission("inventory:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const balanceId = uuidSchema.parse(req.params.balanceId);
    const data = await getStockBalanceById(ctx, balanceId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/balances/:balanceId/reorder-level",
  requirePermission("inventory:update"),
  validateBody(reorderLevelSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const balanceId = uuidSchema.parse(req.params.balanceId);
      const data = await updateBalanceReorderLevel(ctx, balanceId, req.body.reorderLevel);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// RECEIPTS, ISSUES, COUNTS & ADJUSTMENTS
// ============================================================================

router.post(
  "/receipts",
  requirePermission("inventory:create"),
  validateBody(receiptSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await recordStockReceipt(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/issues",
  requirePermission("inventory:create"),
  validateBody(issueSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await recordStockIssue(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/counts",
  requirePermission("inventory:create"),
  validateBody(countSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await submitStockCount(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/counts/:countId/approve",
  requirePermission("inventory:approve"),
  validateBody(approveCountSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const countId = uuidSchema.parse(req.params.countId);
      const data = await approveStockCount(ctx, countId, req.body.decision, req.body.remarks);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/adjustments",
  requirePermission("inventory:create"),
  validateBody(adjustmentSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createStockAdjustment(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/adjustments/:adjustmentId",
  requirePermission("inventory:update"),
  validateBody(updateAdjustmentSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const adjustmentId = uuidSchema.parse(req.params.adjustmentId);
      const data = await updateDraftAdjustment(ctx, adjustmentId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/adjustments/:adjustmentId/approve",
  requirePermission("inventory:approve"),
  validateBody(approveAdjustmentSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const adjustmentId = uuidSchema.parse(req.params.adjustmentId);
      const data = await approveStockAdjustment(
        ctx,
        adjustmentId,
        req.body.decision,
        req.body.remarks
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// STOCK MOVEMENT LEDGER, PENDING QUEUE & REVERSAL
// ============================================================================

router.get("/movements", requirePermission("inventory:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const locationId = typeof req.query.locationId === "string" ? req.query.locationId : undefined;
    const approvalStatus =
      typeof req.query.approvalStatus === "string" ? req.query.approvalStatus : undefined;
    const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize = typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listStockMovements(ctx, {
      q,
      type,
      locationId,
      approvalStatus,
      dateFrom,
      dateTo,
      page,
      pageSize,
    });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/movements/export", requirePermission("inventory:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const locationId = typeof req.query.locationId === "string" ? req.query.locationId : undefined;
    const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo : undefined;

    const data = await listStockMovements(ctx, {
      q,
      type,
      locationId,
      dateFrom,
      dateTo,
      page: 1,
      pageSize: 100,
    });

    const csvCell = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const headers = [
      "Movement ID",
      "External Ref",
      "Occurred At",
      "Product",
      "SKU",
      "Colour",
      "Size",
      "Location",
      "Operation",
      "Qty Change",
      "Balance After",
      "Reason",
      "Created By",
    ];
    const rows = data.items.map((m) =>
      [
        csvCell(m.id),
        csvCell(m.referenceNumber),
        csvCell(m.occurredAt.toISOString()),
        csvCell(m.productName),
        csvCell(m.sku),
        csvCell(m.colour),
        csvCell(m.size),
        csvCell(m.locationName),
        csvCell(m.movementType),
        csvCell(m.quantityDelta),
        csvCell(m.quantityAfter),
        csvCell(m.reason),
        csvCell(m.actorName),
      ].join(",")
    );

    await prisma.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "STOCK_MOVEMENTS_EXPORTED",
        module: "inventory",
        entityType: "StockMovement",
        newValues: { rowsCount: data.items.length },
        ipAddress: ctx.ipAddress,
      },
    });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="stock-movements.csv"`);
    res.status(200).send([headers.join(","), ...rows].join("\n"));
  } catch (err) {
    next(err);
  }
});

router.get("/pending", requirePermission("inventory:read"), async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await listPendingAdjustmentsAndCounts(ctx);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/movements/:movementId/reverse",
  requirePermission("inventory:approve"),
  validateBody(reverseMovementSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const movementId = uuidSchema.parse(req.params.movementId);
      const data = await reversePostedMovement(ctx, movementId, req.body.reason);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// INTER-WAREHOUSE & STORE TRANSFERS
// ============================================================================

router.get("/transfers", requirePermission("inventory:read"), async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const locationId = typeof req.query.locationId === "string" ? req.query.locationId : undefined;
    const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
    const pageSize = typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;

    const data = await listStockTransfers(ctx, { q, status, locationId, page, pageSize });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/transfers",
  requirePermission("inventory:create"),
  validateBody(createTransferSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await createStockTransfer(ctx, req.body);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/transfers/:transferId/submit",
  requirePermission("inventory:update"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const transferId = uuidSchema.parse(req.params.transferId);
      const data = await submitStockTransfer(ctx, transferId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/transfers/:transferId/approve",
  requirePermission("inventory:approve"),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const transferId = uuidSchema.parse(req.params.transferId);
      const data = await approveStockTransfer(ctx, transferId);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/transfers/:transferId/dispatch",
  requirePermission("inventory:update"),
  validateBody(dispatchTransferSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const transferId = uuidSchema.parse(req.params.transferId);
      const data = await dispatchStockTransfer(ctx, transferId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/transfers/:transferId/receive",
  requirePermission("inventory:update"),
  validateBody(receiveTransferSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const transferId = uuidSchema.parse(req.params.transferId);
      const data = await receiveStockTransfer(ctx, transferId, req.body);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/transfers/:transferId/cancel",
  requirePermission("inventory:update"),
  validateBody(cancelTransferSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const transferId = uuidSchema.parse(req.params.transferId);
      const data = await cancelStockTransfer(ctx, transferId, req.body.reason);
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
