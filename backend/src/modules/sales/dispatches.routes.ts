import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import type { DispatchMode, DispatchStatus } from "../../generated/prisma/enums.js";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { phoneSchema, uuidSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, requireAnyPermission } from "../../middleware/auth.js";
import {
  nextTenantDocumentSequence,
  resolveModuleScopeAccess,
  toIsoDateString,
} from "../crm/crmShared.js";

const router: Router = Router();

const DISPATCH_MODE_MAP: Record<string, DispatchMode> = {
  OWN_FLEET: "OWN_FLEET",
  "OWN FLEET": "OWN_FLEET",
  COURIER_PARCEL: "COURIER_PARCEL",
  "COURIER / PARCEL": "COURIER_PARCEL",
  TRANSPORT_LORRY: "TRANSPORT_LORRY",
  "TRANSPORT / LORRY": "TRANSPORT_LORRY",
  OTHER: "OTHER",
};

const dispatchModeSchema = z.preprocess(
  (v) => (typeof v === "string" ? DISPATCH_MODE_MAP[v.trim().toUpperCase()] ?? v : v),
  z.enum(["OWN_FLEET", "COURIER_PARCEL", "TRANSPORT_LORRY", "OTHER"])
);

const createDispatchSchema = z.object({
  salesOrderId: uuidSchema,
  dispatchMode: dispatchModeSchema.optional(),
  customDispatchMode: z.string().trim().max(100).nullable().optional(),
  carrier: z.string().trim().max(120).nullable().optional(),
  trackingReference: z.string().trim().max(120).nullable().optional(),
  driverName: z.string().trim().max(120).nullable().optional(),
  driverPhone: z
    .preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), phoneSchema.nullable().optional()),
  deliveryAddress: z.record(z.string(), z.unknown()).optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
  items: z
    .array(
      z.object({
        productVariantId: uuidSchema,
        quantity: z.number().positive("Quantity must be positive").max(9999999),
      })
    )
    .min(1, "At least one dispatch line item is required"),
});

const dispatchSelectFields = {
  id: true,
  tenantId: true,
  dispatchNumber: true,
  salesOrderId: true,
  warehouseId: true,
  storeId: true,
  dispatchedByUserId: true,
  dispatchDate: true,
  deliveryAddress: true,
  dispatchMode: true,
  customDispatchMode: true,
  carrier: true,
  trackingReference: true,
  driverName: true,
  driverPhone: true,
  isPartial: true,
  status: true,
  receivedAt: true,
  remarks: true,
  createdAt: true,
  updatedAt: true,
  warehouse: { select: { id: true, warehouseName: true } },
  store: { select: { id: true, storeName: true } },
  dispatchedByUser: { select: { id: true, firstName: true, lastName: true } },
  salesOrder: {
    select: {
      id: true,
      orderNumber: true,
      branchId: true,
      customer: { select: { id: true, customerCode: true, businessName: true, phone: true } },
    },
  },
  lines: {
    select: {
      id: true,
      salesOrderLineId: true,
      productVariantId: true,
      dispatchedQuantity: true,
      receivedQuantity: true,
      remarks: true,
      productVariant: { select: { id: true, sku: true, variantName: true } },
    },
  },
} satisfies Prisma.DispatchSelect;

type SelectedDispatch = Prisma.DispatchGetPayload<{ select: typeof dispatchSelectFields }>;

function formatDispatch(d: SelectedDispatch) {
  return {
    id: d.id,
    tenantId: d.tenantId,
    dispatchNumber: d.dispatchNumber,
    salesOrderId: d.salesOrderId,
    orderNumber: d.salesOrder.orderNumber,
    customerId: d.salesOrder.customer.id,
    customerName: d.salesOrder.customer.businessName,
    warehouseId: d.warehouseId,
    warehouseName: d.warehouse?.warehouseName ?? null,
    storeId: d.storeId,
    storeName: d.store?.storeName ?? null,
    dispatchedByUserId: d.dispatchedByUserId,
    dispatchedByName: `${d.dispatchedByUser.firstName} ${d.dispatchedByUser.lastName}`.trim(),
    dispatchDate: toIsoDateString(d.dispatchDate),
    deliveryAddress: d.deliveryAddress,
    dispatchMode: d.dispatchMode,
    customDispatchMode: d.customDispatchMode,
    carrier: d.carrier,
    trackingReference: d.trackingReference,
    driverName: d.driverName,
    driverPhone: d.driverPhone,
    isPartial: d.isPartial,
    status: d.status,
    receivedAt: d.receivedAt,
    remarks: d.remarks,
    lines: d.lines.map((l) => ({
      id: l.id,
      salesOrderLineId: l.salesOrderLineId,
      productVariantId: l.productVariantId,
      sku: l.productVariant.sku,
      variantName: l.productVariant.variantName,
      dispatchedQuantity: Number(l.dispatchedQuantity),
      receivedQuantity: Number(l.receivedQuantity),
      remarks: l.remarks,
    })),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

router.use(authenticateTenant);
// SALES_MANAGER (via sales:approve) & admins/inventory managers (via inventory:create/approve) can view dispatches; SALES_EXECUTIVE cannot
router.use(requireAnyPermission(["sales:approve", "dispatches:read", "inventory:create", "inventory:approve"]));

router.get("/", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const scope = await resolveModuleScopeAccess(ctx, "sales", ["inventory"]);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status !== "all"
        ? (z
            .enum([
              "DRAFT",
              "PICKING",
              "DISPATCHED",
              "PARTIALLY_RECEIVED",
              "DELIVERED",
              "CANCELLED",
            ])
            .parse(req.query.status.toUpperCase()) as DispatchStatus)
        : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));

    const where: Prisma.DispatchWhereInput = {
      tenantId: ctx.tenantId,
      ...(scope.level === "BRANCH" && scope.branchIds.length > 0
        ? { salesOrder: { branchId: { in: scope.branchIds } } }
        : {}),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { dispatchNumber: { contains: q, mode: "insensitive" } },
              { trackingReference: { contains: q, mode: "insensitive" } },
              { salesOrder: { orderNumber: { contains: q, mode: "insensitive" } } },
              { salesOrder: { customer: { businessName: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.dispatch.findMany({
        where,
        orderBy: [{ dispatchDate: "desc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: dispatchSelectFields,
      }),
      prisma.dispatch.count({ where }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        items: items.map(formatDispatch),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/",
  validateBody(createDispatchSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const { tenantId, userId } = ctx;
      const body = req.body as z.infer<typeof createDispatchSchema>;

      const order = await prisma.salesOrder.findUnique({
        where: { tenantId_id: { tenantId, id: body.salesOrderId } },
        include: {
          customer: {
            select: { id: true, businessName: true, address: true, city: true, state: true },
          },
          lines: true,
          stockReservations: { where: { status: "ACTIVE" } },
        },
      });
      if (!order) throw new NotFoundError("Sales order not found");
      if (order.status !== "CONFIRMED" && order.status !== "PARTIALLY_FULFILLED") {
        throw new BadRequestError(
          `Sales order ${order.orderNumber} is ${order.status} and cannot be dispatched`
        );
      }

      const lineByVariant = new Map(
        order.lines
          .filter((l) => l.productVariantId)
          .map((l) => [l.productVariantId!, l])
      );

      for (const reqItem of body.items) {
        const soLine = lineByVariant.get(reqItem.productVariantId);
        if (!soLine) {
          throw new BadRequestError(`Variant ${reqItem.productVariantId} is not in this sales order`);
        }
        const remaining = Number(soLine.orderedQuantity) - Number(soLine.fulfilledQuantity);
        if (reqItem.quantity > remaining) {
          throw new BadRequestError(
            `Dispatch quantity (${reqItem.quantity}) exceeds remaining order quantity (${remaining})`
          );
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const dispatchNumber = await nextTenantDocumentSequence(tx, tenantId, "DISPATCH", "DSP-");
        const dispatchDate = new Date();

        const resolvedAddress = body.deliveryAddress ?? {
          line1: order.customer.address ?? "",
          city: order.customer.city ?? "",
          state: order.customer.state ?? "",
        };

        const dispatchLinesToCreate: Array<{
          salesOrderLineId: string;
          productVariantId: string;
          dispatchedQuantity: number;
          receivedQuantity: number;
        }> = [];

        for (const reqItem of body.items) {
          const soLine = lineByVariant.get(reqItem.productVariantId)!;
          await tx.salesOrderLine.update({
            where: { id: soLine.id },
            data: { fulfilledQuantity: { increment: reqItem.quantity } },
          });

          // Consume active reservation(s) and deduct stock balance
          let qtyToConsume = reqItem.quantity;
          for (const rsv of order.stockReservations.filter(
            (r) => r.productVariantId === reqItem.productVariantId && Number(r.reservedQuantity) > 0
          )) {
            if (qtyToConsume <= 0) break;
            const rsvQty = Number(rsv.reservedQuantity);
            const takeFromRsv = Math.min(rsvQty, qtyToConsume);
            qtyToConsume -= takeFromRsv;

            const remainingRsv = rsvQty - takeFromRsv;
            await tx.stockReservation.update({
              where: { id: rsv.id },
              data: {
                ...(remainingRsv > 0
                  ? { reservedQuantity: remainingRsv, status: "ACTIVE" }
                  : { status: "FULFILLED", releasedAt: dispatchDate }),
                version: { increment: 1 },
              },
            });

            const bal = await tx.stockBalance.findFirst({
              where: {
                tenantId,
                productVariantId: reqItem.productVariantId,
                warehouseId: rsv.warehouseId,
                storeId: rsv.storeId,
              },
            });
            if (bal) {
              const beforeQty = Number(bal.onHandQuantity);
              const afterQty = Math.max(0, beforeQty - takeFromRsv);
              const updatedBal = await tx.stockBalance.updateMany({
                where: { tenantId, id: bal.id, version: bal.version },
                data: {
                  onHandQuantity: afterQty,
                  reservedQuantity: Math.max(0, Number(bal.reservedQuantity) - takeFromRsv),
                  version: { increment: 1 },
                },
              });
              if (updatedBal.count === 0) {
                throw new ConflictError("Concurrent stock update detected; please retry dispatch");
              }

              await tx.stockMovement.create({
                data: {
                  tenantId,
                  productVariantId: reqItem.productVariantId,
                  warehouseId: bal.warehouseId,
                  storeId: bal.storeId,
                  movementType: "DISPATCH_OUT",
                  quantity: takeFromRsv,
                  quantityBefore: beforeQty,
                  quantityAfter: afterQty,
                  sourceDocumentType: "DISPATCH",
                  sourceDocumentId: order.id,
                  referenceNumber: dispatchNumber,
                  reason: `Sales order dispatch (${order.orderNumber})`,
                  remarks: body.remarks ?? null,
                  occurredAt: dispatchDate,
                  performedByUserId: userId,
                },
              });
            }
          }

          if (qtyToConsume > 0) {
            const bal = await tx.stockBalance.findFirst({
              where: {
                tenantId,
                productVariantId: reqItem.productVariantId,
                ...(order.warehouseId ? { warehouseId: order.warehouseId } : {}),
                ...(order.storeId && !order.warehouseId ? { storeId: order.storeId } : {}),
                availableQuantity: { gte: qtyToConsume },
              },
              orderBy: { availableQuantity: "desc" },
            });
            if (!bal) {
              throw new BadRequestError(
                `Insufficient available stock to dispatch variant ${reqItem.productVariantId}`
              );
            }
            const beforeQty = Number(bal.onHandQuantity);
            const afterQty = Math.max(0, beforeQty - qtyToConsume);
            const updatedBal = await tx.stockBalance.updateMany({
              where: { tenantId, id: bal.id, version: bal.version },
              data: {
                onHandQuantity: afterQty,
                availableQuantity: Math.max(0, Number(bal.availableQuantity) - qtyToConsume),
                version: { increment: 1 },
              },
            });
            if (updatedBal.count === 0) {
              throw new ConflictError("Concurrent stock update detected; please retry dispatch");
            }
            await tx.stockMovement.create({
              data: {
                tenantId,
                productVariantId: reqItem.productVariantId,
                warehouseId: bal.warehouseId,
                storeId: bal.storeId,
                movementType: "DISPATCH_OUT",
                quantity: qtyToConsume,
                quantityBefore: beforeQty,
                quantityAfter: afterQty,
                sourceDocumentType: "DISPATCH",
                sourceDocumentId: order.id,
                referenceNumber: dispatchNumber,
                reason: `Sales order dispatch (${order.orderNumber})`,
                remarks: body.remarks ?? null,
                occurredAt: dispatchDate,
                performedByUserId: userId,
              },
            });
          }

          dispatchLinesToCreate.push({
            salesOrderLineId: soLine.id,
            productVariantId: reqItem.productVariantId,
            dispatchedQuantity: reqItem.quantity,
            receivedQuantity: 0,
          });
        }

        const refreshedLines = await tx.salesOrderLine.findMany({
          where: { tenantId, salesOrderId: order.id },
        });
        const anyRemaining = refreshedLines.some(
          (l) => Number(l.fulfilledQuantity) < Number(l.orderedQuantity)
        );
        await tx.salesOrder.update({
          where: { id: order.id },
          data: {
            status: anyRemaining ? "PARTIALLY_FULFILLED" : "FULFILLED",
            version: { increment: 1 },
          },
        });

        const createdDispatch = await tx.dispatch.create({
          data: {
            tenantId,
            dispatchNumber,
            salesOrderId: order.id,
            warehouseId: order.warehouseId,
            storeId: order.storeId,
            dispatchedByUserId: userId,
            dispatchDate,
            deliveryAddress: resolvedAddress as Prisma.InputJsonValue,
            dispatchMode: body.dispatchMode ?? null,
            customDispatchMode: body.customDispatchMode ?? null,
            carrier: body.carrier?.trim() || null,
            trackingReference: body.trackingReference?.trim() || null,
            driverName: body.driverName?.trim() || null,
            driverPhone: body.driverPhone ?? null,
            isPartial: anyRemaining,
            status: "DISPATCHED",
            remarks: body.remarks ?? null,
          },
          select: { id: true },
        });

        await tx.dispatchLine.createMany({
          data: dispatchLinesToCreate.map((l) => ({
            tenantId,
            dispatchId: createdDispatch.id,
            ...l,
          })),
        });

        const dispatch = await tx.dispatch.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: createdDispatch.id } },
          select: dispatchSelectFields,
        });

        await tx.tenantAuditLog.create({
          data: {
            tenantId,
            userId,
            action: "DISPATCH_CREATED",
            module: "dispatch",
            entityType: "Dispatch",
            entityId: dispatch.id,
            newValues: {
              dispatchNumber,
              orderNumber: order.orderNumber,
              isPartial: anyRemaining,
            } as Prisma.InputJsonValue,
            ipAddress: ctx.ipAddress,
          },
        });

        return dispatch;
      });

      res.status(201).json({ success: true, data: formatDispatch(created) });
    } catch (err) {
      next(err);
    }
  }
);

router.post("/:dispatchId/deliver", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const { tenantId, userId } = ctx;
    const dispatchId = uuidSchema.parse(req.params.dispatchId);

    const existing = await prisma.dispatch.findUnique({
      where: { tenantId_id: { tenantId, id: dispatchId } },
      include: { lines: true },
    });
    if (!existing) throw new NotFoundError("Dispatch record not found");
    if (existing.status === "DELIVERED") {
      throw new BadRequestError("Dispatch is already marked as delivered");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();
      for (const l of existing.lines) {
        await tx.dispatchLine.update({
          where: { id: l.id },
          data: { receivedQuantity: l.dispatchedQuantity },
        });
      }

      const podRemarks =
        typeof req.body?.podRemarks === "string" && req.body.podRemarks.trim()
          ? req.body.podRemarks.trim()
          : typeof req.body?.remarks === "string" && req.body.remarks.trim()
            ? req.body.remarks.trim()
            : undefined;

      const d = await tx.dispatch.update({
        where: { id: dispatchId },
        data: {
          status: "DELIVERED",
          receivedAt: now,
          ...(podRemarks !== undefined ? { remarks: podRemarks } : {}),
        },
        select: dispatchSelectFields,
      });

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId,
          action: "DISPATCH_DELIVERED",
          module: "dispatch",
          entityType: "Dispatch",
          entityId: dispatchId,
          ipAddress: ctx.ipAddress,
        },
      });

      return d;
    });

    res.status(200).json({ success: true, data: formatDispatch(updated) });
  } catch (err) {
    next(err);
  }
});

router.get("/:dispatchId", async (req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const dispatchId = uuidSchema.parse(req.params.dispatchId);
    const item = await prisma.dispatch.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: dispatchId } },
      select: dispatchSelectFields,
    });
    if (!item) throw new NotFoundError("Dispatch record not found");
    res.status(200).json({ success: true, data: formatDispatch(item) });
  } catch (err) {
    next(err);
  }
});

export default router;
