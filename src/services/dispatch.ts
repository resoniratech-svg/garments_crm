import {
  DispatchRecord,
  ProductRecord,
  SalesOrderRecord,
  SalesOrderStatus,
  StockBalanceRecord,
  TenantConfig,
  UserAccount,
} from '@/types/erp';
import { canAccessModule } from '@/services/permissions';
import { formatShortTimestamp } from '@/utils/date';

export const DISPATCH_ELIGIBLE_STATUSES: readonly SalesOrderStatus[] = [
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
];

export function canExecuteDispatch(
  actor: UserAccount | null | undefined,
  tenant?: TenantConfig | null
): boolean {
  if (!actor || actor.status !== 'active') return false;
  return (
    canAccessModule(actor, 'dispatch', 'create', tenant) ||
    canAccessModule(actor, 'dispatch', 'edit', tenant)
  );
}

export function getOrderQuantities(order: Pick<SalesOrderRecord, 'lines'>): {
  totalQty: number;
  shippedQty: number;
  remainingQty: number;
} {
  let totalQty = 0;
  let shippedQty = 0;
  for (const l of order.lines) {
    totalQty += Math.max(0, l.quantity);
    shippedQty += Math.max(0, l.dispatchedQty ?? 0);
  }
  return {
    totalQty,
    shippedQty,
    remainingQty: Math.max(0, totalQty - shippedQty),
  };
}

export function isOrderPendingFulfilment(
  order: Pick<SalesOrderRecord, 'status' | 'lines'>
): boolean {
  if (!DISPATCH_ELIGIBLE_STATUSES.includes(order.status)) return false;
  return getOrderQuantities(order).remainingQty > 0;
}

export function validateDispatchCarrierInfo(
  carrier?: string,
  deliveryReference?: string
): { ok: true; carrier: string; deliveryReference: string } | { ok: false; error: string } {
  const cleanCarrier = (carrier ?? '').trim();
  if (!cleanCarrier) {
    return { ok: false, error: 'Carrier / Fleet is required.' };
  }
  const cleanRef = (deliveryReference ?? '').trim();
  if (!cleanRef) {
    return { ok: false, error: 'Delivery Reference is required.' };
  }
  return { ok: true, carrier: cleanCarrier, deliveryReference: cleanRef };
}

export interface ValidatedDispatchPlan {
  itemsToShip: DispatchRecord['items'];
  qtyByLineId: Map<string, number>;
  aggByVariant: Map<string, { sku: string; productName: string; qty: number }>;
}

/**
 * Validates per-line dispatch quantities keyed strictly by `orderLine.id`.
 * Rejects negative, fractional, non-numeric, NaN, Infinity, over-remaining, and
 * additions to already fully-dispatched lines. Aggregates by `variantId` so
 * duplicate variant lines can never double-deduct stock.
 */
export function validateDispatchQuantities(
  order: SalesOrderRecord,
  lineQtys: Record<string, number>
): { ok: true; plan: ValidatedDispatchPlan } | { ok: false; error: string } {
  if (!lineQtys || typeof lineQtys !== 'object') {
    return { ok: false, error: 'Dispatch quantities are required.' };
  }

  const qtyByLineId = new Map<string, number>();
  const aggByVariant = new Map<string, { sku: string; productName: string; qty: number }>();
  const itemsToShip: DispatchRecord['items'] = [];

  for (const line of order.lines) {
    const raw = Object.prototype.hasOwnProperty.call(lineQtys, line.id)
      ? lineQtys[line.id]
      : 0;
    const qtyToShip = Number(raw);
    const remaining = Math.max(0, line.quantity - (line.dispatchedQty ?? 0));

    if (!Number.isFinite(qtyToShip)) {
      return { ok: false, error: `Invalid dispatch quantity for ${line.sku}. Enter a valid whole number.` };
    }
    if (!Number.isInteger(qtyToShip)) {
      return { ok: false, error: `Dispatch quantity for ${line.sku} must be a whole number.` };
    }
    if (qtyToShip < 0) {
      return { ok: false, error: `Dispatch quantity for ${line.sku} cannot be negative.` };
    }
    if (remaining === 0 && qtyToShip > 0) {
      return { ok: false, error: `${line.sku} is already fully dispatched.` };
    }
    if (qtyToShip > remaining) {
      return {
        ok: false,
        error: `Dispatch quantity for ${line.sku} (${qtyToShip}) exceeds remaining (${remaining}).`,
      };
    }

    qtyByLineId.set(line.id, qtyToShip);
    if (qtyToShip > 0) {
      const prev = aggByVariant.get(line.variantId);
      aggByVariant.set(line.variantId, {
        sku: line.sku,
        productName: line.productName,
        qty: (prev?.qty ?? 0) + qtyToShip,
      });
    }
  }

  if (aggByVariant.size === 0) {
    return { ok: false, error: 'Enter at least one quantity greater than 0 to dispatch.' };
  }

  for (const [variantId, info] of aggByVariant.entries()) {
    itemsToShip.push({
      variantId,
      sku: info.sku,
      productName: info.productName,
      dispatchedQty: info.qty,
    });
  }

  return { ok: true, plan: { itemsToShip, qtyByLineId, aggByVariant } };
}

/**
 * Computes updated stock balances after consuming dispatched quantities.
 * Validates all required stock rows and prevents negative `onHand`.
 * For stock-reserved orders, verifies sufficient `reserved` exists instead of
 * silently clamping to zero; preserves `reserved` for non-reserved orders.
 */
export function computeDispatchNextBalances(
  balances: StockBalanceRecord[],
  warehouseId: string,
  aggByVariant: Map<string, { sku: string; productName: string; qty: number }>,
  orderStockReserved: boolean
):
  | {
      ok: true;
      nextBalances: StockBalanceRecord[];
      balanceChanges: Array<{
        variantId: string;
        sku: string;
        productId: string;
        productName: string;
        previousOnHand: number;
        qty: number;
        balanceAfter: number;
        reservedSnapshot: number;
        availableSnapshot: number;
      }>;
    }
  | { ok: false; error: string } {
  const nextMap = new Map<string, StockBalanceRecord>();
  const balanceChanges: Array<{
    variantId: string;
    sku: string;
    productId: string;
    productName: string;
    previousOnHand: number;
    qty: number;
    balanceAfter: number;
    reservedSnapshot: number;
    availableSnapshot: number;
  }> = [];
  const stamp = formatShortTimestamp();

  for (const [variantId, info] of aggByVariant.entries()) {
    const bal = balances.find(
      (b) => b.variantId === variantId && b.warehouseId === warehouseId
    );
    if (!bal) {
      return {
        ok: false,
        error: `Stock balance not found for ${info.sku} at the selected warehouse.`,
      };
    }
    if (!Number.isFinite(bal.onHand) || bal.onHand < info.qty) {
      return {
        ok: false,
        error: `Insufficient on-hand stock for ${info.sku} (requested ${info.qty}, on hand ${bal.onHand}).`,
      };
    }
    if (orderStockReserved && (!Number.isFinite(bal.reserved) || bal.reserved < info.qty)) {
      return {
        ok: false,
        error: `Reserved stock is insufficient for ${info.sku} (requested ${info.qty}, reserved ${Number.isFinite(bal.reserved) ? bal.reserved : 0}). Please refresh inventory or reconcile the reservation before continuing.`,
      };
    }
    const nextOnHand = bal.onHand - info.qty;
    const nextReserved = orderStockReserved ? bal.reserved - info.qty : bal.reserved;
    const availableSnapshot = nextOnHand - nextReserved - (bal.damaged || 0);
    nextMap.set(bal.id, {
      ...bal,
      onHand: nextOnHand,
      reserved: nextReserved,
      lastUpdated: stamp,
    });
    balanceChanges.push({
      variantId,
      sku: info.sku,
      productId: bal.productId,
      productName: info.productName,
      previousOnHand: bal.onHand,
      qty: info.qty,
      balanceAfter: nextOnHand,
      reservedSnapshot: nextReserved,
      availableSnapshot,
    });
  }

  const nextBalances = balances.map((b) => nextMap.get(b.id) ?? b);
  return { ok: true, nextBalances, balanceChanges };
}

export function syncProductStockOnHand(
  products: ProductRecord[],
  balances: StockBalanceRecord[]
): ProductRecord[] {
  return products.map((p) => ({
    ...p,
    variants: p.variants.map((v) => ({
      ...v,
      stockOnHand: balances
        .filter((b) => b.variantId === v.id)
        .reduce((sum, b) => sum + Math.max(0, b.onHand), 0),
    })),
  }));
}

export function buildDispatchSignature(
  orderId: string,
  carrier: string,
  deliveryReference: string,
  items: DispatchRecord['items']
): string {
  const sorted = [...items]
    .sort((a, b) => a.variantId.localeCompare(b.variantId))
    .map((i) => `${i.variantId}:${i.dispatchedQty}`)
    .join(',');
  return `${orderId}|${carrier.trim().toLowerCase()}|${deliveryReference.trim().toLowerCase()}|${sorted}`;
}
