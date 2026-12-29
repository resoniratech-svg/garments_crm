import {
  DispatchMode,
  LabelHistoryRecord,
  MovementApprovalStatus,
  MovementPostedStatus,
  OrgStore,
  OrgWarehouse,
  ProductAttributeDef,
  ProductAttributeType,
  ProductCategory,
  ProductRecord,
  ProductVariant,
  StockBalanceRecord,
  StockMovementRecord,
  StockMovementType,
  StockTransferRecord,
  TransferStatus,
} from '@/types/erp';
import { to10DigitPhone } from '@/services/rbacMapper';

export interface BackendCategoryPayload {
  id: string;
  parentCategoryId: string | null;
  name: string;
  code: string;
  description: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface BackendAttributePayload {
  id: string;
  categoryId: string | null;
  name: string;
  code: string;
  attributeType: 'TEXT' | 'NUMBER' | 'SELECT' | 'COLOR' | 'SIZE' | 'BOOLEAN';
  isVariantAttribute: boolean;
  isRequired: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  values: Array<{
    id: string;
    value: string;
    displayLabel: string | null;
    sortOrder: number;
    status: string;
  }>;
}

export interface BackendProductVariantPayload {
  id: string;
  sku: string;
  barcode: string | null;
  variantName: string | null;
  colour: string | null;
  size: string | null;
  attributes: Record<string, unknown> | null;
  mrp: number | null;
  sellingPrice: number;
  purchasePrice?: number;
  costPrice?: number;
  reorderLevel: number;
  status: 'ACTIVE' | 'INACTIVE' | 'DISCONTINUED';
  qrToken: string | null;
  availableStock: number;
  onHandStock: number;
}

export interface BackendProductPayload {
  id: string;
  code: string;
  productCode: string;
  name: string;
  productName: string;
  description: string | null;
  brand: string | null;
  baseUnit: string;
  productType: string;
  categoryId: string;
  categoryName: string;
  attributes: Record<string, unknown> | null;
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'DISCONTINUED';
  primaryImageId: string | null;
  variants: BackendProductVariantPayload[];
}

export interface BackendLabelLogPayload {
  id: string;
  productId: string | null;
  productVariantId: string;
  sku: string;
  productName: string;
  action: 'GENERATED' | 'PNG' | 'SVG' | 'PDF_SHEET' | 'PRINT' | 'REGENERATED';
  template: string;
  copies: number;
  actorName: string;
  timestamp: string;
}

export interface BackendStockBalancePayload {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  variantId: string;
  sku: string;
  colour: string | null;
  size: string | null;
  locationId: string;
  locationKind: 'Warehouse' | 'Store';
  warehouseId: string | null;
  storeId: string | null;
  locationName: string;
  onHand: number;
  reserved: number;
  damaged: number;
  available: number;
  reorderLevel: number;
  unitCost?: number;
  valuation?: number;
  updatedAt: string;
}

export interface BackendStockMovementPayload {
  id: string;
  movementType: string;
  sourceDocumentType: string | null;
  sourceDocumentId: string | null;
  referenceNumber: string | null;
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  colour: string | null;
  size: string | null;
  warehouseId: string | null;
  storeId: string | null;
  locationName: string;
  quantity: number;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCost?: number;
  reason: string | null;
  remarks: string | null;
  metadata: Record<string, unknown> | null;
  actorId: string;
  actorName: string;
  occurredAt: string;
  createdAt: string;
  postedStatus: string;
}

export interface BackendPendingAdjustmentPayload {
  id: string;
  adjustmentNumber: string;
  warehouseId: string | null;
  storeId: string | null;
  warehouse: { id: string; warehouseName: string } | null;
  store: { id: string; storeName: string } | null;
  requestedByUserId: string;
  requestedByUser: { id: string; firstName: string; lastName: string };
  adjustmentReason: string;
  referenceNumber: string | null;
  remarks: string | null;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'POSTED' | 'REJECTED';
  createdAt: string;
  lines: Array<{
    id: string;
    productVariantId: string;
    quantityChange: number;
    reason: string | null;
    remarks: string | null;
    productVariant: {
      id: string;
      sku: string;
      colour: string | null;
      size: string | null;
      product: { id: string; productName: string };
    };
  }>;
}

export interface BackendPendingCountPayload {
  id: string;
  countNumber: string;
  warehouseId: string | null;
  storeId: string | null;
  warehouse: { id: string; warehouseName: string } | null;
  store: { id: string; storeName: string } | null;
  createdByUserId: string;
  createdByUser: { id: string; firstName: string; lastName: string };
  status: string;
  notes: string | null;
  createdAt: string;
  lines: Array<{
    id: string;
    productVariantId: string;
    systemQuantity: number;
    countedQuantity: number;
    varianceQuantity: number;
    productVariant: {
      id: string;
      sku: string;
      product: { id: string; productName: string };
    };
  }>;
}

export interface BackendStockTransferPayload {
  id: string;
  transferNumber: string;
  status: string;
  sourceLocationId: string;
  sourceLocationName: string;
  destinationLocationId: string;
  destinationLocationName: string;
  transferDate: string | null;
  expectedArrivalDate: string | null;
  dispatchMode: 'OWN_FLEET' | 'COURIER_PARCEL' | 'TRANSPORT_LORRY' | 'OTHER' | null;
  customDispatchMode: string | null;
  carrierName: string | null;
  carrierRef: string | null;
  driverName: string | null;
  driverPhone: string | null;
  reason: string | null;
  remarks: string | null;
  receiptRemarks: string | null;
  requestedByUserId: string;
  requestedByName: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  createdAt: string;
  items: Array<{
    id: string;
    productVariantId: string;
    sku: string;
    productId: string;
    productName: string;
    colour: string | null;
    size: string | null;
    requestedQuantity: number;
    dispatchedQuantity: number;
    receivedQuantity: number;
    rejectedQuantity: number;
  }>;
}

export function resolveLocationIds(
  locationId: string,
  warehouses: OrgWarehouse[],
  stores: OrgStore[]
): { warehouseId: string | null; storeId: string | null } {
  if (!locationId) return { warehouseId: null, storeId: null };
  if (stores.some((s) => s.id === locationId)) {
    return { warehouseId: null, storeId: locationId };
  }
  if (warehouses.some((w) => w.id === locationId)) {
    return { warehouseId: locationId, storeId: null };
  }
  return { warehouseId: locationId, storeId: null };
}

export function backendCategoryToFrontend(c: BackendCategoryPayload): ProductCategory {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    parentId: c.parentCategoryId ?? undefined,
    description: c.description ?? '',
    status: c.status === 'ACTIVE' ? 'Active' : 'Inactive',
  };
}

export function backendAttributeToFrontend(a: BackendAttributePayload): ProductAttributeDef {
  let type: ProductAttributeType = 'text';
  if (a.attributeType === 'SELECT' || a.attributeType === 'COLOR' || a.attributeType === 'SIZE') {
    type = 'dropdown';
  } else if (a.attributeType === 'NUMBER') {
    type = 'number';
  }
  return {
    id: a.id,
    categoryId: a.categoryId ?? '',
    name: a.name,
    type,
    options: (a.values ?? []).map((v) => v.value),
    required: a.isRequired,
    active: a.status === 'ACTIVE',
  };
}

export function backendProductToFrontend(
  p: BackendProductPayload,
  imageBlobUrl?: string
): ProductRecord {
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.attributes ?? {})) {
    if (v !== undefined && v !== null) attrs[k] = String(v);
  }

  const variants: ProductVariant[] = (p.variants ?? []).map((v) => {
    const vAttrs: Record<string, string> = {};
    for (const [k, val] of Object.entries(v.attributes ?? {})) {
      if (val !== undefined && val !== null) vAttrs[k] = String(val);
    }
    return {
      id: v.id,
      sku: v.sku,
      barcodeValue: v.barcode ?? v.sku,
      qrCodeValue: v.qrToken ?? v.sku,
      colour: v.colour ?? undefined,
      size: v.size ?? undefined,
      mrp: v.mrp ?? undefined,
      attributes: vAttrs,
      sellingPrice: v.sellingPrice,
      costPrice: v.costPrice ?? v.purchasePrice ?? 0,
      stockOnHand: v.onHandStock ?? v.availableStock ?? 0,
      status: v.status === 'ACTIVE' ? 'Active' : 'Inactive',
    };
  });

  const statusMap: Record<BackendProductPayload['status'], ProductRecord['status']> = {
    ACTIVE: 'Active',
    INACTIVE: 'Inactive',
    DRAFT: 'Draft',
    DISCONTINUED: 'Discontinued',
  };

  return {
    id: p.id,
    code: p.code ?? p.productCode,
    name: p.name ?? p.productName,
    imageUrl: imageBlobUrl,
    description: p.description ?? '',
    categoryId: p.categoryId,
    categoryName: p.categoryName,
    brand: p.brand ?? '',
    supplier: '',
    unit: p.baseUnit || 'Pcs',
    taxPercent: 5,
    status: statusMap[p.status] ?? 'Active',
    attributes: attrs,
    variants,
  };
}

export function backendLabelLogToFrontend(l: BackendLabelLogPayload): LabelHistoryRecord {
  const actionMap: Record<BackendLabelLogPayload['action'], LabelHistoryRecord['action']> = {
    GENERATED: 'Generated',
    PNG: 'PNG',
    SVG: 'SVG',
    PDF_SHEET: 'PDF Sheet',
    PRINT: 'Print',
    REGENERATED: 'Regenerated',
  };
  return {
    id: l.id,
    timestamp: new Date(l.timestamp).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    sku: l.sku,
    productName: l.productName,
    action: actionMap[l.action] ?? 'Generated',
    template: l.template,
    copies: l.copies,
    userName: l.actorName,
  };
}

export function backendBalanceToFrontend(b: BackendStockBalancePayload): StockBalanceRecord {
  return {
    id: b.id,
    productId: b.productId,
    productCode: b.productCode,
    productName: b.productName,
    variantId: b.variantId,
    sku: b.sku,
    colour: b.colour ?? undefined,
    size: b.size ?? undefined,
    attributesLabel: [b.colour, b.size].filter(Boolean).join(' / ') || 'Standard',
    unit: 'Pcs',
    warehouseId: b.locationId,
    warehouseName: b.locationName,
    onHand: b.onHand,
    reserved: b.reserved,
    damaged: b.damaged,
    reorderLevel: b.reorderLevel,
    costPrice: b.unitCost ?? 0,
    lastUpdated: new Date(b.updatedAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export function backendMovementToFrontend(m: BackendStockMovementPayload): StockMovementRecord {
  const typeMap: Record<string, StockMovementType> = {
    RECEIPT: 'Receipt',
    ISSUE: 'Issue',
    TRANSFER_OUT: 'Transfer Out',
    TRANSFER_IN: 'Transfer In',
    CYCLE_COUNT: 'Cycle Count',
    ADJUSTMENT_IN: 'Adjustment',
    ADJUSTMENT_OUT: 'Adjustment',
    DAMAGE: 'Damage / Write-Off',
    DISPATCH_OUT: 'Issue',
    POS_SALE_OUT: 'Issue',
  };

  const isoDate = m.occurredAt ? m.occurredAt.slice(0, 10) : m.createdAt.slice(0, 10);
  const meta = (m.metadata ?? {}) as Record<string, unknown>;

  return {
    id: m.id,
    reference: m.referenceNumber || `MOV-${m.id.slice(0, 8).toUpperCase()}`,
    timestamp: new Date(m.occurredAt || m.createdAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    date: isoDate,
    productId: m.productId,
    productName: m.productName,
    variantId: m.variantId,
    sku: m.sku,
    colour: m.colour ?? undefined,
    size: m.size ?? undefined,
    warehouseId: m.warehouseId ?? m.storeId ?? '',
    warehouseName: m.locationName,
    type: typeMap[m.movementType] ?? 'Adjustment',
    previousOnHand: m.quantityBefore,
    quantityDelta: m.quantityDelta,
    balanceAfter: m.quantityAfter,
    reason: m.reason ?? m.movementType,
    referenceNumber: m.referenceNumber ?? undefined,
    remarks: m.remarks ?? undefined,
    issueToType: typeof meta.issueToType === 'string'
      ? (meta.issueToType as StockMovementRecord['issueToType'])
      : undefined,
    issueToTarget: typeof meta.issueToTarget === 'string' ? meta.issueToTarget : undefined,
    actorName: m.actorName,
    authorizedBy: m.actorName,
    approvalStatus: 'Approved',
    postedStatus: m.sourceDocumentType === 'MOVEMENT_REVERSAL' ? 'Reversed' : 'Posted',
  };
}

export function pendingAdjustmentToMovement(
  adj: BackendPendingAdjustmentPayload
): StockMovementRecord {
  const firstLine = adj.lines[0];
  const actorName = `${adj.requestedByUser.firstName} ${adj.requestedByUser.lastName}`.trim();
  const statusMap: Record<BackendPendingAdjustmentPayload['status'], MovementApprovalStatus> = {
    DRAFT: 'Pending Approval',
    PENDING_APPROVAL: 'Pending Approval',
    APPROVED: 'Approved',
    POSTED: 'Approved',
    REJECTED: 'Rejected',
  };
  const postedMap: Record<BackendPendingAdjustmentPayload['status'], MovementPostedStatus> = {
    DRAFT: 'Draft',
    PENDING_APPROVAL: 'Unposted',
    APPROVED: 'Posted',
    POSTED: 'Posted',
    REJECTED: 'Unposted',
  };

  const qtyDelta = Number(firstLine?.quantityChange ?? 0);

  return {
    id: `adj:${adj.id}`,
    reference: adj.adjustmentNumber,
    timestamp: new Date(adj.createdAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    date: adj.createdAt.slice(0, 10),
    productId: firstLine?.productVariant.product.id ?? '',
    productName: firstLine?.productVariant.product.productName ?? 'Stock Adjustment',
    variantId: firstLine?.productVariant.id,
    sku: firstLine?.productVariant.sku ?? '—',
    colour: firstLine?.productVariant.colour ?? undefined,
    size: firstLine?.productVariant.size ?? undefined,
    warehouseId: adj.warehouseId ?? adj.storeId ?? '',
    warehouseName: adj.warehouse?.warehouseName ?? adj.store?.storeName ?? 'Location',
    type: adj.adjustmentReason === 'Damaged Stock' ? 'Damage / Write-Off' : 'Adjustment',
    quantityDelta: qtyDelta,
    balanceAfter: 0,
    adjustmentDirection: qtyDelta < 0 ? 'Decrease' : 'Increase',
    reason: adj.adjustmentReason,
    referenceNumber: adj.referenceNumber ?? adj.adjustmentNumber,
    remarks: adj.remarks ?? undefined,
    actorName,
    authorizedBy: actorName,
    approvalStatus: statusMap[adj.status] ?? 'Pending Approval',
    postedStatus: postedMap[adj.status] ?? 'Unposted',
  };
}

export function pendingCountToMovement(cnt: BackendPendingCountPayload): StockMovementRecord {
  const firstLine = cnt.lines[0];
  const actorName = `${cnt.createdByUser.firstName} ${cnt.createdByUser.lastName}`.trim();
  const varianceSum = cnt.lines.reduce((s, l) => s + Number(l.varianceQuantity), 0);

  return {
    id: `cnt:${cnt.id}`,
    reference: cnt.countNumber,
    timestamp: new Date(cnt.createdAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    date: cnt.createdAt.slice(0, 10),
    productId: firstLine?.productVariant.product.id ?? '',
    productName:
      cnt.lines.length > 1
        ? `${firstLine?.productVariant.product.productName} (+${cnt.lines.length - 1})`
        : firstLine?.productVariant.product.productName ?? 'Cycle Count',
    variantId: firstLine?.productVariant.id,
    sku: firstLine?.productVariant.sku ?? '—',
    warehouseId: cnt.warehouseId ?? cnt.storeId ?? '',
    warehouseName: cnt.warehouse?.warehouseName ?? cnt.store?.storeName ?? 'Location',
    type: 'Cycle Count',
    quantityDelta: varianceSum,
    balanceAfter: Number(firstLine?.countedQuantity ?? 0),
    reason: 'Cycle Count Verification',
    referenceNumber: cnt.countNumber,
    remarks: cnt.notes ?? undefined,
    actorName,
    authorizedBy: actorName,
    approvalStatus: 'Pending Approval',
    postedStatus: 'Unposted',
  };
}

const DISPATCH_MODE_LABEL: Record<
  NonNullable<BackendStockTransferPayload['dispatchMode']>,
  DispatchMode
> = {
  OWN_FLEET: 'Own Fleet',
  COURIER_PARCEL: 'Courier / Parcel',
  TRANSPORT_LORRY: 'Transport / Lorry',
  OTHER: 'Other',
};

export function backendTransferToFrontend(
  t: BackendStockTransferPayload
): StockTransferRecord & { requestedByUserId: string } {
  const statusMap: Record<string, TransferStatus> = {
    DRAFT: 'Draft',
    REQUESTED: 'Pending Approval',
    APPROVED: 'Approved',
    IN_TRANSIT: 'In Transit',
    PARTIALLY_RECEIVED: 'Partially Received',
    RECEIVED: 'Received',
    CANCELLED: 'Cancelled',
  };

  return {
    id: t.id,
    transferNumber: t.transferNumber,
    sourceWarehouseId: t.sourceLocationId,
    sourceWarehouseName: t.sourceLocationName,
    destWarehouseId: t.destinationLocationId,
    destWarehouseName: t.destinationLocationName,
    items: (t.items ?? []).map((i) => ({
      variantId: i.productVariantId,
      sku: i.sku,
      productId: i.productId,
      productName: i.productName,
      colour: i.colour ?? undefined,
      size: i.size ?? undefined,
      quantity: i.requestedQuantity,
      receivedQuantity: i.receivedQuantity,
    })),
    status: statusMap[t.status] ?? 'Pending Approval',
    requiresApproval: t.status !== 'APPROVED',
    reason: t.reason ?? undefined,
    transferDate: t.transferDate ? t.transferDate.slice(0, 10) : undefined,
    expectedArrivalDate: t.expectedArrivalDate ? t.expectedArrivalDate.slice(0, 10) : undefined,
    carrierRef: t.carrierRef ?? undefined,
    transport:
      t.dispatchMode || t.carrierName || t.carrierRef || t.driverName || t.driverPhone
        ? {
            dispatchMode: t.dispatchMode ? DISPATCH_MODE_LABEL[t.dispatchMode] : undefined,
            customDispatchMode: t.customDispatchMode ?? undefined,
            carrierName: t.carrierName ?? undefined,
            trackingOrVehicleRef: t.carrierRef ?? undefined,
            driverName: t.driverName ?? undefined,
            driverPhone: t.driverPhone ? `+91${to10DigitPhone(t.driverPhone)}` : undefined,
            driverContact: [t.driverName, t.driverPhone].filter(Boolean).join(' • '),
          }
        : undefined,
    receiptRemarks: t.receiptRemarks ?? undefined,
    requestedBy: t.requestedByName,
    requestedByUserId: t.requestedByUserId,
    approvedBy: t.approvedByName ?? undefined,
    notes: t.remarks ?? '',
    createdAt: t.createdAt.slice(0, 10),
    updatedAt: t.createdAt.slice(0, 10),
  };
}
