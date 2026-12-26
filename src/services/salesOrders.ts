import {
  CommercialLineItem,
  EmployeeRecord,
  ProductRecord,
  SalesOrderRecord,
  SalesOrderStatus,
  TenantConfig,
  UserAccount,
} from '@/types/erp';
import {
  buildTenantDocPrefix,
  computeLineTotalInclusive,
  MAX_DISCOUNT_PCT,
  MAX_TAX_PCT,
  validateQuotationLine,
} from '@/services/quotations';
import { canAccessModule, hasSpecialCapability } from '@/services/permissions';
import { isValidIsoDate } from '@/services/targets';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';

export {
  buildTenantDocPrefix,
  computeLineTotalInclusive,
  MAX_DISCOUNT_PCT,
  MAX_TAX_PCT,
};

export interface TenantWarehouseRef {
  readonly id: string;
  readonly name: string;
  readonly branchId: string;
  readonly tenantId?: string;
}

export function getTenantWarehouses(
  tenant: Pick<TenantConfig, 'id' | 'branches'> | null | undefined,
  warehouses: readonly TenantWarehouseRef[]
): TenantWarehouseRef[] {
  if (!tenant?.id) return [];
  const validBranchIds = new Set((tenant.branches ?? []).map((b) => b.id));
  if (validBranchIds.size === 0) return [];
  return warehouses.filter((w) => {
    // Fail closed: require explicit tenantId match and valid tenant branchId.
    if (!w.tenantId || w.tenantId !== tenant.id) return false;
    if (!validBranchIds.has(w.branchId)) return false;
    return true;
  });
}

export function getPermittedWarehousesForActor(
  tenant: Pick<TenantConfig, 'id' | 'branches'> | null | undefined,
  actor: Pick<UserAccount, 'branchId' | 'roleCategory'> | null | undefined,
  scope: string | null | undefined,
  warehouses: readonly TenantWarehouseRef[],
  scopedOrderWarehouseIds?: ReadonlySet<string>
): TenantWarehouseRef[] {
  if (!tenant?.id || !actor || !scope) return [];
  const tenantWh = getTenantWarehouses(tenant, warehouses);
  const isAdmin =
    actor.roleCategory === 'company_super_admin' ||
    actor.roleCategory === 'company_admin';
  if (isAdmin || scope === 'company') return tenantWh;
  if (scope === 'branch') {
    if (!actor.branchId) return [];
    return tenantWh.filter((w) => w.branchId === actor.branchId);
  }
  if (scope === 'own' || scope === 'direct_reports') {
    return tenantWh.filter(
      (w) =>
        (Boolean(actor.branchId) && w.branchId === actor.branchId) ||
        Boolean(scopedOrderWarehouseIds?.has(w.id))
    );
  }
  return [];
}

export function resolveDirectReportIds(
  actor: Pick<UserAccount, 'id'>,
  activeTenantId: string,
  employees?: EmployeeRecord[],
  fallbackDirectReportIds?: string[]
): string[] {
  if (Array.isArray(employees) && employees.length > 0) {
    return employees
      .filter((e) => e.tenantId === activeTenantId && e.reportingManagerId === actor.id)
      .map((e) => e.id);
  }
  return fallbackDirectReportIds ?? [];
}

export function canApproveSalesOrder(
  actor: UserAccount | null | undefined,
  tenant?: TenantConfig | null
): boolean {
  if (!actor || actor.status !== 'active') return false;
  return (
    canAccessModule(actor, 'sales_orders', 'approve', tenant) ||
    hasSpecialCapability(actor, 'approveTransactions')
  );
}

export function validateOrderLine(
  line: CommercialLineItem,
  products?: ProductRecord[],
  index?: number
): { ok: true } | { ok: false; error: string } {
  const baseCheck = validateQuotationLine(line, index);
  if (!baseCheck.ok) return baseCheck;

  const label = index !== undefined ? `Line ${index + 1}` : line.sku || 'Line item';
  if (
    !Number.isFinite(line.quantity) ||
    !Number.isFinite(line.unitPrice) ||
    !Number.isFinite(line.discountPct) ||
    !Number.isFinite(line.taxPct)
  ) {
    return { ok: false, error: `${label}: Numeric values must be finite.` };
  }

  const computedLine = computeLineTotalInclusive(line);
  if (!Number.isFinite(computedLine) || computedLine < 0) {
    return { ok: false, error: `${label}: Computed line total is invalid.` };
  }

  if (Array.isArray(products)) {
    if (products.length === 0) {
      return { ok: false, error: `${label}: Product catalogue is unavailable for validation.` };
    }
    const product = products.find((p) => p.id === line.productId);
    if (!product) {
      return { ok: false, error: `${label}: Referenced product does not exist in this tenant.` };
    }
    const variant = product.variants.find((v) => v.id === line.variantId);
    if (!variant) {
      return { ok: false, error: `${label}: Referenced product variant does not exist.` };
    }
  }

  return { ok: true };
}

export function validateOrderLines(
  lines: CommercialLineItem[],
  products?: ProductRecord[]
): { ok: true } | { ok: false; error: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, error: 'Add at least one garment SKU line item.' };
  }
  for (let i = 0; i < lines.length; i += 1) {
    const res = validateOrderLine(lines[i], products, i);
    if (!res.ok) return res;
  }
  return { ok: true };
}

export function validateDeliveryDate(
  deliveryDate?: string,
  today = getTodayIsoDate('Asia/Kolkata'),
  allowPast = false
): { ok: true; value: string } | { ok: false; error: string } {
  const clean = (deliveryDate ?? '').trim();
  if (!isValidIsoDate(clean)) {
    return { ok: false, error: 'Delivery Date must be a valid YYYY-MM-DD date.' };
  }
  if (!allowPast && clean < today) {
    return { ok: false, error: 'Delivery Date cannot be in the past.' };
  }
  return { ok: true, value: clean };
}

export function computeDueDateFromTerms(terms: string, baseIsoDate: string): string {
  const clean = terms ?? '';
  if (/receipt|immediate|cod/i.test(clean)) return baseIsoDate;
  const match = clean.match(/(\d+)/);
  const days = match ? Math.max(0, Number(match[1])) : 30;
  return shiftIsoDate(baseIsoDate, days);
}

export function validateOrderConfirmTransition(params: {
  order: SalesOrderRecord;
  actor: Pick<UserAccount, 'id' | 'roleCategory'>;
}): { ok: true } | { ok: false; error: string } {
  const { order, actor } = params;
  if (order.status === 'Cancelled') {
    return { ok: false, error: 'Cancelled sales orders cannot be confirmed again.' };
  }
  if (order.status !== 'Draft' && order.status !== 'Pending Approval') {
    return { ok: false, error: `Order is already "${order.status}".` };
  }
  if (order.stockReserved) {
    return { ok: false, error: 'Stock is already reserved for this sales order.' };
  }
  const isAdmin =
    actor.roleCategory === 'company_super_admin' ||
    actor.roleCategory === 'company_admin';
  if (order.status === 'Pending Approval' && !isAdmin && order.ownerId === actor.id) {
    return {
      ok: false,
      error: 'Self-approval is blocked. Another authorized manager must confirm this order.',
    };
  }
  return { ok: true };
}

export function validateOrderCancelTransition(
  order: SalesOrderRecord,
  reason?: string
): { ok: true; reason: string } | { ok: false; error: string } {
  if (order.status === 'Cancelled') {
    return { ok: false, error: 'Order is already cancelled.' };
  }
  if (order.status === 'Dispatched' || order.status === 'Completed') {
    return { ok: false, error: `Cannot cancel an order with status "${order.status}".` };
  }
  const totalDispatched = order.lines.reduce((sum, l) => sum + (l.dispatchedQty ?? 0), 0);
  const totalOrdered = order.lines.reduce((sum, l) => sum + l.quantity, 0);
  if (totalOrdered > 0 && totalDispatched >= totalOrdered) {
    return { ok: false, error: 'Cannot cancel a fully dispatched order.' };
  }
  const cleanReason = (reason ?? '').trim();
  if (!cleanReason) {
    return { ok: false, error: 'A cancellation reason is required.' };
  }
  return { ok: true, reason: cleanReason };
}

export function mapSalesOrderStatusTone(
  status: SalesOrderStatus
): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'Dispatched' || status === 'Completed') return 'success';
  if (status === 'Confirmed' || status === 'Processing' || status === 'Ready for Dispatch') {
    return 'info';
  }
  if (status === 'Cancelled') return 'danger';
  if (status === 'Draft' || status === 'Pending Approval') return 'warning';
  return 'neutral';
}
