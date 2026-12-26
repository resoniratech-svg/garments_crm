import { create } from 'zustand';
import {
  computeDocumentTotals,
  INITIAL_DISPATCHES,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_PRODUCTS,
  INITIAL_QUOTATIONS,
  INITIAL_SALES_ORDERS,
  INITIAL_SALES_TARGETS,
  INITIAL_STOCK_BALANCES,
  INITIAL_STORES,
  SALES_TREND_DATA,
} from '@/data/sampleData';
import {
  applyTargetTransactionDelta,
  computeTargetAchieved,
  creditTargetsForConfirmedOrder,
  deriveTargetEffectiveStatus,
  filterScopedSalesTargets,
  findDuplicateActiveTarget,
  reverseTargetsForCancelledOrder,
  syncPeriodDates,
  validateTargetInput,
} from '@/services/targets';
import {
  buildTenantDocPrefix,
  DEFAULT_DELIVERY_TIMELINE,
  DISCOUNT_APPROVAL_THRESHOLD,
  isQuotationExpired,
  requiresDiscountApproval,
  validateQuotationDates,
  validateQuotationLines,
  validateQuotationTransition,
  validateValidUntilDate,
} from '@/services/quotations';
import {
  canExecuteDispatch,
  computeDispatchNextBalances,
  isOrderPendingFulfilment,
  syncProductStockOnHand,
  validateDispatchCarrierInfo,
  validateDispatchQuantities,
} from '@/services/dispatch';
import {
  canApproveSalesOrder,
  computeDueDateFromTerms,
  getTenantWarehouses,
  resolveDirectReportIds,
  TenantWarehouseRef,
  validateDeliveryDate,
  validateOrderCancelTransition,
  validateOrderConfirmTransition,
  validateOrderLines,
} from '@/services/salesOrders';
import { canAccessModule, getModuleScope, isRecordInScope } from '@/services/permissions';
import { zustandAsyncStorage } from '@/services/storage';
import { useCrmStore } from '@/store/useCrmStore';
import { assertMandatoryAttendanceForActor } from '@/utils/attendance';
import {
  CommercialLineItem,
  CustomerLedgerEntry,
  CustomerRecord,
  DispatchRecord,
  EmployeeRecord,
  InvoiceRecord,
  OrgStore,
  ProductRecord,
  QuotationRecord,
  QuotationStatus,
  SalesOrderRecord,
  SalesTargetRecord,
  SalesTargetStatus,
  StockBalanceRecord,
  StockMovementRecord,
  TenantConfig,
  TenantTargetSettings,
  TrendPoint,
  UserAccount,
} from '@/types/erp';
import { formatShortTimestamp, getTodayIsoDate, shiftIsoDate } from '@/utils/date';

export const WAREHOUSES = [
  { id: 'wh-1', name: 'Bengaluru Central Warehouse', branchId: 'alpha-b1', tenantId: 'alpha' },
  { id: 'wh-2', name: 'Hyderabad Hub Depot', branchId: 'alpha-b2', tenantId: 'alpha' },
  // Authoritative Web reference: web/src/data/crmOpsData.ts (alpha-wh3 -> alpha-b3 / MAA-03)
  { id: 'alpha-wh3', name: 'Chennai Coastal Depot', branchId: 'alpha-b3', tenantId: 'alpha' },
] as const;

export function getAvailableStock(
  balances: StockBalanceRecord[],
  variantId: string,
  warehouseId?: string
): number {
  const rows = balances.filter(
    (b) => b.variantId === variantId && (!warehouseId || b.warehouseId === warehouseId)
  );
  return rows.reduce((sum, b) => sum + Math.max(0, b.onHand - b.reserved - b.damaged), 0);
}

let docIdCounter = 0;
function uniqueDocId(prefix: string): string {
  docIdCounter += 1;
  return `${prefix}-${Date.now()}-${docIdCounter}`;
}

function nextSequenceNumber(existing: string[], prefix: string, base: number): string {
  const maxNum = existing.reduce((max, num) => {
    const m = num.match(/(\d+)$/);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, base);
  return `${prefix}${maxNum + 1}`;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface QuotationActionContext {
  actor: UserAccount | null | undefined;
  tenant?: TenantConfig | null;
  customers?: CustomerRecord[];
  directReportIds?: string[];
  employees?: EmployeeRecord[];
  warehouses?: readonly TenantWarehouseRef[];
}

export interface SalesOrderActionContext extends QuotationActionContext {
  warehouses?: readonly TenantWarehouseRef[];
}

export interface DispatchActionContext {
  actor: UserAccount | null | undefined;
  tenant?: TenantConfig | null;
  directReportIds?: string[];
  employees?: EmployeeRecord[];
  warehouses?: readonly TenantWarehouseRef[];
}

interface SalesState {
  tenantId: string | null;
  stores: OrgStore[];
  products: ProductRecord[];
  stockBalances: StockBalanceRecord[];
  stockMovements: StockMovementRecord[];
  processedDispatchKeys: string[];
  targetSettings: TenantTargetSettings;
  targets: SalesTargetRecord[];
  quotations: QuotationRecord[];
  orders: SalesOrderRecord[];
  dispatches: DispatchRecord[];
  invoices: InvoiceRecord[];
  ledgerEntries: CustomerLedgerEntry[];
  salesTrend: TrendPoint[];

  hydrateForTenant: (tenantId: string) => Promise<void>;
  clearInMemory: () => void;

  upsertStore: (
    store: OrgStore,
    isNew: boolean,
    options: { actor: UserAccount | null | undefined; tenant?: TenantConfig | null }
  ) => ActionResult<OrgStore>;

  setTargetBasis: (
    basis: TenantTargetSettings['basis'],
    actor: UserAccount | null | undefined,
    tenant?: TenantConfig | null
  ) => ActionResult;
  setIncludeQuotations: (
    include: boolean,
    actor: UserAccount | null | undefined,
    tenant?: TenantConfig | null
  ) => ActionResult;
  upsertTarget: (
    target: SalesTargetRecord,
    isNew: boolean,
    options: {
      actor: UserAccount | null | undefined;
      tenant?: TenantConfig | null;
      directReportIds?: string[];
      employees?: EmployeeRecord[];
      stores?: OrgStore[];
      reason?: string;
      saveAsDraft?: boolean;
    }
  ) => ActionResult<SalesTargetRecord>;

  createQuotation: (
    params: {
      customerId: string;
      customerName: string;
      ownerId: string;
      ownerName: string;
      reportingManagerId?: string;
      branchId: string;
      storeId?: string;
      warehouseId?: string;
      warehouseName?: string;
      quoteDate?: string;
      validUntil?: string;
      deliveryTimeline?: string;
      lines: CommercialLineItem[];
      notes: string;
      terms: string;
    },
    ctx: QuotationActionContext
  ) => ActionResult<QuotationRecord>;
  updateDraftQuotation: (
    quoteId: string,
    patch: {
      customerId?: string;
      customerName?: string;
      warehouseId?: string;
      warehouseName?: string;
      quoteDate?: string;
      validUntil?: string;
      deliveryTimeline?: string;
      lines: CommercialLineItem[];
      notes: string;
      terms: string;
    },
    ctx: QuotationActionContext
  ) => ActionResult<QuotationRecord>;
  updateQuotationStatus: (
    quoteId: string,
    status: QuotationStatus,
    approvalStatus?: QuotationRecord['approvalStatus'],
    rejectionReason?: string,
    ctx?: QuotationActionContext
  ) => ActionResult;
  convertQuotationToOrder: (
    quoteId: string,
    ctx: QuotationActionContext
  ) => ActionResult<SalesOrderRecord>;

  createDirectOrder: (
    params: {
      customerId: string;
      customerName?: string;
      ownerId?: string;
      ownerName?: string;
      reportingManagerId?: string;
      branchId?: string;
      storeId?: string;
      warehouseId: string;
      warehouseName?: string;
      lines: CommercialLineItem[];
      paymentTerms: string;
      deliveryDate: string;
      submitForApproval?: boolean;
    },
    ctx: SalesOrderActionContext
  ) => ActionResult<SalesOrderRecord>;
  confirmOrder: (orderId: string, ctx: SalesOrderActionContext) => ActionResult<SalesOrderRecord>;
  cancelOrder: (
    orderId: string,
    reason: string | undefined,
    ctx: SalesOrderActionContext
  ) => ActionResult;
  createInvoiceFromOrder: (
    orderId: string,
    ctx: SalesOrderActionContext
  ) => ActionResult<InvoiceRecord>;
  dispatchSalesOrder: (
    params: {
      orderId: string;
      lineQtys: Record<string, number>;
      carrier: string;
      deliveryReference: string;
      idempotencyKey?: string;
    },
    ctx: DispatchActionContext
  ) => ActionResult<DispatchRecord>;
}

export {
  computeTargetAchieved as computeAchieved,
  creditTargetsForConfirmedOrder,
  reverseTargetsForCancelledOrder,
};

const SALES_STORAGE_PREFIX = 'resonira-mobile-sales-v2:';

function getSalesSeedState(tenantId: string) {
  const seedStores = (INITIAL_STORES[tenantId] ?? []).map((s) => ({ ...s }));
  if (tenantId === 'alpha') {
    return {
      tenantId,
      stores: seedStores,
      products: INITIAL_PRODUCTS,
      stockBalances: INITIAL_STOCK_BALANCES,
      stockMovements: [] as StockMovementRecord[],
      processedDispatchKeys: [] as string[],
      targetSettings: { basis: 'confirmed_orders' as const, includeQuotations: false },
      targets: INITIAL_SALES_TARGETS,
      quotations: INITIAL_QUOTATIONS,
      orders: INITIAL_SALES_ORDERS,
      dispatches: INITIAL_DISPATCHES,
      invoices: INITIAL_INVOICES,
      ledgerEntries: INITIAL_LEDGER_ENTRIES,
      salesTrend: SALES_TREND_DATA,
    };
  }
  return {
    tenantId,
    stores: seedStores,
    products: [],
    stockBalances: [],
    stockMovements: [] as StockMovementRecord[],
    processedDispatchKeys: [] as string[],
    targetSettings: { basis: 'confirmed_orders' as const, includeQuotations: false },
    targets: [],
    quotations: [],
    orders: [],
    dispatches: [],
    invoices: [],
    ledgerEntries: [],
    salesTrend: [],
  };
}

const EMPTY_SALES_STATE = {
  tenantId: null as string | null,
  stores: [] as OrgStore[],
  products: [] as ProductRecord[],
  stockBalances: [] as StockBalanceRecord[],
  stockMovements: [] as StockMovementRecord[],
  processedDispatchKeys: [] as string[],
  targetSettings: { basis: 'confirmed_orders' as const, includeQuotations: false },
  targets: [] as SalesTargetRecord[],
  quotations: [] as QuotationRecord[],
  orders: [] as SalesOrderRecord[],
  dispatches: [] as DispatchRecord[],
  invoices: [] as InvoiceRecord[],
  ledgerEntries: [] as CustomerLedgerEntry[],
  salesTrend: [] as TrendPoint[],
};

function validateStockForLines(
  balances: StockBalanceRecord[],
  lines: CommercialLineItem[],
  warehouseId: string
): ActionResult {
  const qtyByVariant = new Map<string, { sku: string; qty: number }>();
  for (const l of lines) {
    if (l.quantity <= 0) {
      return { ok: false, error: `Invalid quantity for ${l.sku}. Quantity must be at least 1.` };
    }
    const prev = qtyByVariant.get(l.variantId);
    qtyByVariant.set(l.variantId, {
      sku: l.sku,
      qty: (prev?.qty ?? 0) + l.quantity,
    });
  }
  for (const [variantId, info] of qtyByVariant.entries()) {
    const avail = getAvailableStock(balances, variantId, warehouseId);
    if (avail < info.qty) {
      return {
        ok: false,
        error: `Insufficient available stock for ${info.sku} (requested ${info.qty}, available ${avail}).`,
      };
    }
  }
  return { ok: true };
}

function applyStockReservation(
  balances: StockBalanceRecord[],
  lines: CommercialLineItem[],
  warehouseId: string,
  direction: 1 | -1,
  remainingOnly = false
): StockBalanceRecord[] {
  const deltaByVariant = new Map<string, number>();
  for (const l of lines) {
    const qty = remainingOnly
      ? Math.max(0, l.quantity - (l.dispatchedQty ?? 0))
      : l.quantity;
    if (qty > 0) {
      deltaByVariant.set(l.variantId, (deltaByVariant.get(l.variantId) ?? 0) + qty);
    }
  }
  return balances.map((b) => {
    if (b.warehouseId !== warehouseId) return b;
    const delta = deltaByVariant.get(b.variantId);
    if (!delta) return b;
    return {
      ...b,
      reserved: Math.max(0, b.reserved + direction * delta),
      lastUpdated: formatShortTimestamp(),
    };
  });
}

let salesHydrationSeq = 0;

function enforceMandatoryAttendance(
  actor: UserAccount,
  tenant: TenantConfig | null | undefined
): ActionResult<never> | null {
  const crmState = useCrmStore.getState();
  const check = assertMandatoryAttendanceForActor({
    user: actor,
    tenant:
      tenant ??
      (crmState.tenantId
        ? ({ id: crmState.tenantId } as TenantConfig)
        : null),
    crmTenantId: crmState.tenantId,
    attendance: crmState.attendance,
  });
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  return null;
}

export const useSalesStore = create<SalesState>()((set, get) => ({
  ...EMPTY_SALES_STATE,

  hydrateForTenant: async (tenantId) => {
    salesHydrationSeq += 1;
    const seq = salesHydrationSeq;
    try {
      const raw = await zustandAsyncStorage.getItem(`${SALES_STORAGE_PREFIX}${tenantId}`);
      if (seq !== salesHydrationSeq) return;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (seq !== salesHydrationSeq) return;
        set({
          ...getSalesSeedState(tenantId),
          ...parsed,
          stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : [],
          processedDispatchKeys: Array.isArray(parsed.processedDispatchKeys)
            ? parsed.processedDispatchKeys
            : [],
          tenantId,
        });
        return;
      }
    } catch {
      if (seq !== salesHydrationSeq) return;
      // Fall back to fresh tenant seed
    }
    if (seq !== salesHydrationSeq) return;
    set(getSalesSeedState(tenantId));
  },

  clearInMemory: () => {
    salesHydrationSeq += 1;
    set({ ...EMPTY_SALES_STATE });
  },

  upsertStore: (store, isNew, options) => {
    const actor = options?.actor;
    const tenant = options?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot manage stores.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant store mutation rejected.' };
    }
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (!isAdmin && !canAccessModule(actor, 'stores', isNew ? 'create' : 'edit', tenant)) {
      return { ok: false, error: 'You do not have permission to manage stores.' };
    }
    if (!store.id?.trim() || !store.name?.trim() || !store.code?.trim() || !store.branchId?.trim()) {
      return { ok: false, error: 'Store ID, name, code, and branch are required.' };
    }
    const list = get().stores;
    const cleanCode = store.code.trim().toUpperCase();
    if (isNew && list.some((s) => s.id === store.id)) {
      return { ok: false, error: `A store with ID "${store.id}" already exists.` };
    }
    if (list.some((s) => s.code.trim().toUpperCase() === cleanCode && s.id !== store.id)) {
      return { ok: false, error: `Store code "${cleanCode}" already exists in this tenant.` };
    }
    const record: OrgStore = {
      ...store,
      tenantId: activeTid,
      name: store.name.trim(),
      code: cleanCode,
    };
    set((s) => ({
      stores: isNew ? [record, ...s.stores] : s.stores.map((st) => (st.id === record.id ? record : st)),
    }));
    return { ok: true, data: record };
  },

  setTargetBasis: (basis, actor, tenant) => {
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot modify target settings.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant target settings update rejected.' };
    }
    if (!canAccessModule(actor, 'sales_targets', 'manage', tenant)) {
      return { ok: false, error: 'Only authorized admins can change target achievement basis.' };
    }
    set((s) => ({ targetSettings: { ...s.targetSettings, basis } }));
    return { ok: true };
  },

  setIncludeQuotations: (includeQuotations, actor, tenant) => {
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot modify target settings.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant target settings update rejected.' };
    }
    if (!canAccessModule(actor, 'sales_targets', 'manage', tenant)) {
      return { ok: false, error: 'Only authorized admins can change quotation inclusion settings.' };
    }
    set((s) => ({ targetSettings: { ...s.targetSettings, includeQuotations } }));
    return { ok: true };
  },

  upsertTarget: (target, isNew, options) => {
    const actor = options?.actor;
    const tenant = options?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot modify sales targets.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant target mutation rejected.' };
    }
    if (!canAccessModule(actor, 'sales_targets', isNew ? 'create' : 'edit', tenant)) {
      return {
        ok: false,
        error: isNew
          ? 'You do not have permission to create sales targets.'
          : 'You do not have permission to edit sales targets.',
      };
    }

    const scope = getModuleScope(actor, 'sales_targets');
    const employees = options?.employees ?? [];
    const today = getTodayIsoDate(tenant?.timezone);
    const now = new Date();
    const timestamp = `${today} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const existingList = get().targets;
    if (!target.id || !target.id.trim()) {
      return { ok: false, error: 'A valid target ID is required.' };
    }
    if (isNew && existingList.some((t) => t.id === target.id)) {
      return { ok: false, error: `A target with ID "${target.id}" already exists in this tenant.` };
    }
    const existing = !isNew ? existingList.find((t) => t.id === target.id) : undefined;
    if (!isNew && !existing) {
      return { ok: false, error: 'Target not found.' };
    }
    if (existing && deriveTargetEffectiveStatus(existing, today) === 'Closed') {
      return { ok: false, error: 'Closed-period targets are read-only and cannot be modified.' };
    }

    const isStoreTarget = target.entityType === 'store';
    const storesList = options?.stores ?? get().stores;
    let resolvedBranchId = '';
    let resolvedStoreId: string | undefined;
    let resolvedReportingManagerId: string | undefined;
    let resolvedEntityName = target.entityName;
    let directReportIds: string[] = [];

    if (isStoreTarget) {
      if (!Array.isArray(storesList) || storesList.length === 0) {
        return {
          ok: false,
          error: 'No dynamic stores are configured for the active tenant.',
        };
      }
      const matchedStore = storesList.find((st) => st.id === target.entityId);
      if (!matchedStore) {
        return { ok: false, error: 'Selected store record not found.' };
      }
      if (matchedStore.tenantId && matchedStore.tenantId !== activeTid) {
        return { ok: false, error: 'Selected store belongs to a different tenant.' };
      }
      const isChangingStore = isNew || existing?.entityId !== matchedStore.id;
      if (matchedStore.status !== 'active' && isChangingStore) {
        return {
          ok: false,
          error: 'Inactive or maintenance stores cannot receive new sales targets.',
        };
      }
      if (
        scope !== 'company' &&
        actor.roleCategory !== 'company_super_admin' &&
        actor.branchId &&
        matchedStore.branchId !== actor.branchId
      ) {
        return { ok: false, error: 'Selected store is outside your permitted branch scope.' };
      }
      if (existing && existing.branchId && actor.branchId && scope !== 'company' && existing.branchId !== actor.branchId) {
        return { ok: false, error: 'This store target is outside your permitted branch scope.' };
      }
      resolvedBranchId = matchedStore.branchId;
      resolvedStoreId = matchedStore.id;
      resolvedReportingManagerId = undefined;
      resolvedEntityName = matchedStore.name;
    } else {
      // Require authoritative employee directory so owner validation can never be skipped.
      if (!Array.isArray(options?.employees) || options.employees.length === 0) {
        return {
          ok: false,
          error: 'Employee directory is required to validate the target owner.',
        };
      }
      const matchedEmp = employees.find((e) => e.id === target.entityId);
      if (!matchedEmp) {
        return { ok: false, error: 'Target owner employee record not found.' };
      }
      if (matchedEmp.status !== 'active') {
        return { ok: false, error: 'Inactive employees cannot be assigned sales targets.' };
      }
      if (matchedEmp.tenantId !== activeTid) {
        return { ok: false, error: 'Target owner belongs to a different tenant.' };
      }

      // Derive directReportIds authoritatively from the validated tenant employee directory.
      directReportIds = employees
        .filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id)
        .map((e) => e.id);

      // Verify existing record and proposed owner are both inside the actor's data scope.
      if (
        existing &&
        filterScopedSalesTargets({
          targets: [existing],
          user: actor,
          scope,
          directReportIds,
        }).length === 0
      ) {
        return { ok: false, error: 'This target is outside your permitted data scope.' };
      }
      if (
        filterScopedSalesTargets({
          targets: [target],
          user: actor,
          scope,
          directReportIds,
        }).length === 0
      ) {
        return { ok: false, error: 'Selected target owner is outside your permitted data scope.' };
      }

      resolvedBranchId = matchedEmp.branchId || target.branchId || existing?.branchId || '';
      resolvedStoreId = target.entityType === 'employee' ? matchedEmp.storeId : undefined;
      resolvedReportingManagerId =
        target.entityType === 'employee'
          ? matchedEmp.reportingManagerId
          : undefined;
      resolvedEntityName =
        target.entityType === 'direct_reports'
          ? target.entityName.trim() || `${matchedEmp.name} — Direct Reports`
          : matchedEmp.name;
    }

    const syncedDates =
      target.effectiveFrom && target.effectiveTo
        ? {
            periodLabel: target.periodLabel,
            effectiveFrom: target.effectiveFrom,
            effectiveTo: target.effectiveTo,
          }
        : {
            periodLabel: target.periodLabel,
            effectiveFrom: target.effectiveFrom ?? syncPeriodDates(target.periodType, target.periodLabel, today).effectiveFrom,
            effectiveTo: target.effectiveTo ?? syncPeriodDates(target.periodType, target.periodLabel, today).effectiveTo,
          };

    const validation = validateTargetInput({
      entityType: target.entityType,
      entityId: target.entityId,
      branchId: resolvedBranchId,
      periodType: target.periodType,
      periodLabel: syncedDates.periodLabel,
      effectiveFrom: syncedDates.effectiveFrom,
      effectiveTo: syncedDates.effectiveTo,
      targetAmount: target.targetAmount,
      isNew,
      reason: options?.reason,
    });
    if (!validation.ok) return validation;

    // Duplicate active-target check runs on BOTH create and edit (excluding self on edit).
    const dup = findDuplicateActiveTarget(
      existingList,
      {
        entityType: existing ? existing.entityType : target.entityType,
        entityId: target.entityId,
        periodType: target.periodType,
        periodLabel: syncedDates.periodLabel,
      },
      existing?.id,
      today
    );
    if (dup) {
      return {
        ok: false,
        error: `An active target already exists for ${dup.entityName} (${dup.periodLabel}). Edit the existing target instead.`,
      };
    }

    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    const isReassign = Boolean(existing && existing.entityId !== target.entityId);
    const nextStatus: SalesTargetStatus = options?.saveAsDraft
      ? 'Draft'
      : isAdmin
        ? 'Approved'
        : 'Pending Approval';

    const cleanReason = (options?.reason ?? '').trim() || (isNew ? 'Initial allocation' : undefined);
    const auditEntry = {
      at: timestamp,
      by: actor.name,
      action: isNew ? 'Created' : isReassign ? 'Reassigned' : 'Revised',
      status: nextStatus,
      effectiveFrom: syncedDates.effectiveFrom,
      effectiveTo: syncedDates.effectiveTo,
      previousAmount: existing?.targetAmount,
      newAmount: target.targetAmount,
      previousOwnerId: existing?.entityId,
      newOwnerId: target.entityId,
      reason: cleanReason,
    };

    // Preserve previous approval details in auditHistory before clearing current approval metadata.
    const existingAudit = existing?.auditHistory ?? [];
    const shouldPreservePriorApproval = Boolean(
      existing &&
        nextStatus !== 'Approved' &&
        (existing.status === 'Approved' || !existing.status) &&
        (existing.approvedBy || existing.approvedAt) &&
        !existingAudit.some(
          (a) =>
            a.action === 'Approved' &&
            a.by === (existing.approvedBy ?? 'Admin') &&
            a.at === (existing.approvedAt ?? '')
        )
    );
    const priorApprovalEntry = shouldPreservePriorApproval
      ? [
          {
            at: existing?.approvedAt ?? timestamp,
            by: existing?.approvedBy ?? 'Admin',
            action: 'Approved',
            status: 'Approved' as SalesTargetStatus,
            effectiveFrom: existing?.effectiveFrom,
            effectiveTo: existing?.effectiveTo,
            reason: 'Previous approval preserved before revision',
          },
        ]
      : [];

    const enriched: SalesTargetRecord = existing
      ? {
          ...existing,
          entityId: target.entityId,
          entityName: resolvedEntityName,
          branchId: resolvedBranchId,
          storeId: resolvedStoreId,
          reportingManagerId: resolvedReportingManagerId,
          periodType: target.periodType,
          periodLabel: syncedDates.periodLabel,
          effectiveFrom: syncedDates.effectiveFrom,
          effectiveTo: syncedDates.effectiveTo,
          targetAmount: target.targetAmount,
          status: nextStatus,
          // Clear current approval metadata when a revision/reassignment is no longer Approved.
          approvedBy: nextStatus === 'Approved' ? existing.approvedBy : undefined,
          approvedAt: nextStatus === 'Approved' ? existing.approvedAt : undefined,
          createdById: existing.createdById ?? actor.id,
          lastModifiedById: actor.id,
          auditHistory: [auditEntry, ...priorApprovalEntry, ...existingAudit],
          history: existing.history ?? [],
        }
      : {
          ...target,
          entityName: resolvedEntityName,
          branchId: resolvedBranchId,
          storeId: resolvedStoreId,
          reportingManagerId: resolvedReportingManagerId,
          periodLabel: syncedDates.periodLabel,
          effectiveFrom: syncedDates.effectiveFrom,
          effectiveTo: syncedDates.effectiveTo,
          status: nextStatus,
          approvedBy: nextStatus === 'Approved' ? target.approvedBy : undefined,
          approvedAt: nextStatus === 'Approved' ? target.approvedAt : undefined,
          createdById: actor.id,
          lastModifiedById: actor.id,
          confirmedOrdersValue: 0,
          invoicedValue: 0,
          collectedPaymentsValue: 0,
          quotationsValue: 0,
          auditHistory: [auditEntry],
          history: target.history ?? [],
        };

    set((s) => ({
      targets: isNew
        ? [enriched, ...s.targets]
        : s.targets.map((t) => (t.id === enriched.id ? enriched : t)),
    }));
    return { ok: true, data: enriched };
  },

  createQuotation: (
    {
      customerId,
      customerName,
      ownerId,
      ownerName,
      reportingManagerId,
      branchId,
      storeId,
      warehouseId,
      warehouseName,
      quoteDate,
      validUntil,
      deliveryTimeline,
      lines,
      notes,
      terms,
    },
    ctx
  ) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot create quotations.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant quotation creation rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canAccessModule(actor, 'quotations', 'create', tenant)) {
      return { ok: false, error: 'You do not have permission to create quotations.' };
    }

    const qtPrefix = buildTenantDocPrefix(tenant ?? { id: activeTid, code: '' }, 'QT');
    if (!qtPrefix) return { ok: false, error: 'Active tenant code is required to generate quotation number.' };

    const resolvedBranchId = (branchId || actor.branchId || tenant?.branches[0]?.id || '').trim();
    if (!resolvedBranchId) {
      return { ok: false, error: 'A valid tenant branch is required to create a quotation.' };
    }
    if (!warehouseId?.trim() || !warehouseName?.trim()) {
      return { ok: false, error: 'Please select a fulfilment warehouse.' };
    }
    if (!customerId?.trim()) {
      return { ok: false, error: 'Please select a customer.' };
    }
    if (!Array.isArray(ctx.customers)) {
      return { ok: false, error: 'Customer directory is required to validate the selected customer.' };
    }
    {
      const cust = ctx.customers.find((c) => c.id === customerId);
      if (!cust) return { ok: false, error: 'Selected customer was not found in this tenant.' };
      if (cust.status !== 'Active') return { ok: false, error: 'Inactive customers cannot receive new quotations.' };
      const custScope = getModuleScope(actor, 'customers');
      const drIds =
        ctx.employees && ctx.employees.length > 0
          ? ctx.employees.filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id).map((e) => e.id)
          : ctx.directReportIds ?? [];
      if (!isRecordInScope(cust, actor, custScope, drIds)) {
        return { ok: false, error: 'Selected customer is outside your permitted data scope.' };
      }
    }

    const today = getTodayIsoDate(tenant?.timezone);
    const resolvedQuoteDateInput = quoteDate !== undefined ? quoteDate : today;
    const resolvedValidUntilInput =
      validUntil !== undefined ? validUntil : shiftIsoDate(resolvedQuoteDateInput || today, 14);
    const dateCheck = validateQuotationDates({
      quoteDate: resolvedQuoteDateInput,
      validUntil: resolvedValidUntilInput,
      today,
    });
    if (!dateCheck.ok) return dateCheck;

    const linesCheck = validateQuotationLines(lines);
    if (!linesCheck.ok) return linesCheck;

    const effectiveOwnerId = ownerId || actor.id;
    if (actor.roleCategory !== 'company_super_admin' && actor.roleCategory !== 'company_admin') {
      const drIds =
        ctx.employees && ctx.employees.length > 0
          ? ctx.employees.filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id).map((e) => e.id)
          : ctx.directReportIds ?? [];
      const qScope = getModuleScope(actor, 'quotations');
      if (qScope === 'own' && effectiveOwnerId !== actor.id) {
        return { ok: false, error: 'Cannot create a quotation on behalf of another employee.' };
      }
      if (qScope === 'direct_reports' && effectiveOwnerId !== actor.id && !drIds.includes(effectiveOwnerId)) {
        return { ok: false, error: 'Quotation owner is outside your direct-report scope.' };
      }
    }

    const totals = computeDocumentTotals(lines);
    const approvalRequired = requiresDiscountApproval(lines);
    const quoteNumber = nextSequenceNumber(
      get().quotations.map((q) => q.quoteNumber),
      qtPrefix,
      1189
    );
    const quote: QuotationRecord = {
      id: uniqueDocId(`${activeTid}-qt`),
      quoteNumber,
      customerId,
      customerName,
      ownerId: effectiveOwnerId,
      ownerName: ownerName || actor.name,
      reportingManagerId:
        reportingManagerId ??
        ctx.employees?.find((e) => e.id === effectiveOwnerId)?.reportingManagerId,
      branchId: resolvedBranchId,
      storeId,
      warehouseId,
      warehouseName,
      lines,
      ...totals,
      quoteDate: dateCheck.quoteDate,
      validUntil: dateCheck.validUntil,
      deliveryTimeline: (deliveryTimeline ?? '').trim() || DEFAULT_DELIVERY_TIMELINE,
      terms: terms.trim() || 'Net 30 Days',
      notes,
      status: 'Draft',
      approvalRequired,
      approvalStatus: approvalRequired ? 'Pending' : 'Not Required',
      createdAt: formatShortTimestamp(),
    };
    set((s) => ({ quotations: [quote, ...s.quotations] }));
    return { ok: true, data: quote };
  },

  updateDraftQuotation: (quoteId, patch, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot edit quotations.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant quotation update rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canAccessModule(actor, 'quotations', 'edit', tenant)) {
      return { ok: false, error: 'You do not have permission to edit quotations.' };
    }

    const existing = get().quotations.find((q) => q.id === quoteId);
    if (!existing) return { ok: false, error: 'Quotation not found.' };
    const drIds =
      ctx.employees && ctx.employees.length > 0
        ? ctx.employees.filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id).map((e) => e.id)
        : ctx.directReportIds ?? [];
    if (!isRecordInScope(existing, actor, getModuleScope(actor, 'quotations'), drIds)) {
      return { ok: false, error: 'This quotation is outside your permitted data scope.' };
    }
    if (existing.status !== 'Draft' || existing.convertedOrderId) {
      return { ok: false, error: 'Only unconverted Draft quotations can be edited.' };
    }

    const nextCustId = patch.customerId ?? existing.customerId;
    if (!Array.isArray(ctx.customers)) {
      return { ok: false, error: 'Customer directory is required to validate the selected customer.' };
    }
    {
      const cust = ctx.customers.find((c) => c.id === nextCustId);
      if (!cust) return { ok: false, error: 'Selected customer was not found in this tenant.' };
      if (cust.status !== 'Active') return { ok: false, error: 'Inactive customers cannot be assigned to quotations.' };
      if (!isRecordInScope(cust, actor, getModuleScope(actor, 'customers'), drIds)) {
        return { ok: false, error: 'Selected customer is outside your permitted data scope.' };
      }
    }

    const today = getTodayIsoDate(tenant?.timezone);
    const dateCheck = validateQuotationDates({
      quoteDate: patch.quoteDate ?? existing.quoteDate ?? today,
      validUntil: patch.validUntil ?? existing.validUntil,
      today,
    });
    if (!dateCheck.ok) return dateCheck;

    const linesCheck = validateQuotationLines(patch.lines);
    if (!linesCheck.ok) return linesCheck;

    const totals = computeDocumentTotals(patch.lines);
    const approvalRequired = requiresDiscountApproval(patch.lines);
    const updated: QuotationRecord = {
      ...existing,
      customerId: nextCustId,
      customerName: patch.customerName ?? existing.customerName,
      warehouseId: patch.warehouseId ?? existing.warehouseId,
      warehouseName: patch.warehouseName ?? existing.warehouseName,
      quoteDate: dateCheck.quoteDate,
      validUntil: dateCheck.validUntil,
      deliveryTimeline:
        patch.deliveryTimeline !== undefined
          ? patch.deliveryTimeline.trim()
          : existing.deliveryTimeline,
      lines: patch.lines,
      notes: patch.notes,
      terms: patch.terms.trim() || 'Net 30 Days',
      ...totals,
      approvalRequired,
      approvalStatus: approvalRequired ? 'Pending' : 'Not Required',
      rejectionReason: undefined,
    };
    set((s) => ({
      quotations: s.quotations.map((q) => (q.id === quoteId ? updated : q)),
    }));
    return { ok: true, data: updated };
  },

  updateQuotationStatus: (quoteId, status, approvalStatus, rejectionReason, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot update quotation status.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant quotation update rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }

    const isDiscountDecision = approvalStatus === 'Approved' || approvalStatus === 'Rejected';
    const requiredAction = isDiscountDecision ? 'approve' : 'edit';
    if (!canAccessModule(actor, 'quotations', requiredAction, tenant)) {
      return {
        ok: false,
        error: isDiscountDecision
          ? 'You do not have permission to approve or reject quotation discounts.'
          : 'You do not have permission to update quotation status.',
      };
    }

    const existing = get().quotations.find((q) => q.id === quoteId);
    if (!existing) return { ok: false, error: 'Quotation not found.' };
    const drIds =
      ctx?.employees && ctx.employees.length > 0
        ? ctx.employees.filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id).map((e) => e.id)
        : ctx?.directReportIds ?? [];
    if (!isRecordInScope(existing, actor, getModuleScope(actor, 'quotations'), drIds)) {
      return { ok: false, error: 'This quotation is outside your permitted data scope.' };
    }

    const transition = validateQuotationTransition({
      existing,
      nextStatus: status,
      approvalStatus,
      rejectionReason,
      actor,
    });
    if (!transition.ok) return transition;

    set((s) => ({
      quotations: s.quotations.map((q) =>
        q.id === quoteId
          ? {
              ...q,
              status,
              approvalStatus: approvalStatus ?? q.approvalStatus,
              rejectionReason: rejectionReason ? rejectionReason.trim() : q.rejectionReason,
            }
          : q
      ),
    }));
    return { ok: true };
  },

  convertQuotationToOrder: (quoteId, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot convert quotations.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant quotation conversion rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canAccessModule(actor, 'sales_orders', 'create', tenant)) {
      return { ok: false, error: 'You do not have permission to create sales orders.' };
    }
    if (!canAccessModule(actor, 'quotations', 'view', tenant)) {
      return { ok: false, error: 'You do not have permission to access quotations.' };
    }

    const quote = get().quotations.find((q) => q.id === quoteId);
    if (!quote) return { ok: false, error: 'Quotation not found.' };
    const drIds =
      ctx.employees && ctx.employees.length > 0
        ? ctx.employees.filter((e) => e.tenantId === activeTid && e.reportingManagerId === actor.id).map((e) => e.id)
        : ctx.directReportIds ?? [];
    if (!isRecordInScope(quote, actor, getModuleScope(actor, 'quotations'), drIds)) {
      return { ok: false, error: 'This quotation is outside your permitted data scope.' };
    }

    if (quote.convertedOrderId) {
      return { ok: false, error: 'Quotation has already been converted to a sales order.' };
    }
    if (quote.status === 'Rejected') {
      return { ok: false, error: 'Cannot convert a Rejected quotation into a sales order.' };
    }
    const today = getTodayIsoDate(tenant?.timezone);
    if (isQuotationExpired(quote, today)) {
      return {
        ok: false,
        error: `Quotation ${quote.quoteNumber} expired on ${quote.validUntil} and cannot be converted.`,
      };
    }
    if (quote.approvalStatus === 'Pending') {
      return { ok: false, error: `Discount above ${DISCOUNT_APPROVAL_THRESHOLD}% requires manager approval before converting.` };
    }
    if (quote.approvalStatus === 'Rejected') {
      return { ok: false, error: 'Quotations with rejected discounts cannot be converted.' };
    }
    if (quote.status !== 'Accepted') {
      return {
        ok: false,
        error: 'Only customer-Accepted quotations can be converted to a Sales Order.',
      };
    }

    const soPrefix = buildTenantDocPrefix(tenant ?? { id: activeTid, code: '' }, 'SO');
    if (!soPrefix) return { ok: false, error: 'Active tenant code is required to generate sales order number.' };

    // Revalidate customer and warehouse at conversion time
    if (!Array.isArray(ctx.customers) || ctx.customers.length === 0) {
      return { ok: false, error: 'Customer directory is required to validate the quotation customer.' };
    }
    const cust = ctx.customers.find((c) => c.id === quote.customerId);
    if (!cust) {
      return { ok: false, error: 'Quotation customer no longer exists in this tenant.' };
    }
    if (cust.status !== 'Active') {
      return { ok: false, error: 'Inactive customers cannot have quotations converted to sales orders.' };
    }
    const custTenantId = (cust as CustomerRecord & { tenantId?: string }).tenantId;
    if (custTenantId && custTenantId !== activeTid) {
      return { ok: false, error: 'Quotation customer belongs to a different tenant.' };
    }
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (!isAdmin && !isRecordInScope(cust, actor, getModuleScope(actor, 'customers'), drIds)) {
      return { ok: false, error: 'Quotation customer is outside your permitted data scope.' };
    }

    const tenantWarehouses = getTenantWarehouses(
      tenant ?? { id: activeTid, branches: [] },
      ctx.warehouses ?? WAREHOUSES
    );
    const warehouse = tenantWarehouses.find((w) => w.id === quote.warehouseId);
    if (!warehouse) {
      return { ok: false, error: 'Quotation warehouse does not exist or belongs to another tenant.' };
    }
    const orderScope = getModuleScope(actor, 'sales_orders');
    if (!isAdmin && orderScope === 'branch' && actor.branchId && warehouse.branchId !== actor.branchId) {
      return { ok: false, error: 'Quotation warehouse is outside your permitted branch scope.' };
    }

    const stockCheck = validateStockForLines(get().stockBalances, quote.lines, warehouse.id);
    if (!stockCheck.ok) {
      return { ok: false, error: stockCheck.error };
    }

    const orderNumber = nextSequenceNumber(
      get().orders.map((o) => o.orderNumber),
      soPrefix,
      4826
    );
    const order: SalesOrderRecord = {
      id: uniqueDocId(`${activeTid}-so`),
      orderNumber,
      source: 'Quotation',
      quotationId: quote.id,
      quotationNumber: quote.quoteNumber,
      customerId: quote.customerId,
      customerName: quote.customerName,
      ownerId: quote.ownerId,
      ownerName: quote.ownerName,
      reportingManagerId: quote.reportingManagerId,
      branchId: quote.branchId,
      storeId: quote.storeId,
      warehouseId: quote.warehouseId,
      warehouseName: quote.warehouseName,
      lines: quote.lines.map((l) => ({ ...l, dispatchedQty: 0 })),
      subtotal: quote.subtotal,
      discountTotal: quote.discountTotal,
      taxTotal: quote.taxTotal,
      grandTotal: quote.grandTotal,
      paymentTerms: quote.terms,
      deliveryDate: shiftIsoDate(today, 4),
      status: 'Confirmed',
      stockReserved: true,
      confirmedDate: today,
      createdAt: formatShortTimestamp(),
    };
    set((s) => ({
      orders: [order, ...s.orders],
      stockBalances: applyStockReservation(s.stockBalances, order.lines, order.warehouseId, 1),
      quotations: s.quotations.map((q) =>
        q.id === quoteId ? { ...q, convertedOrderId: order.id } : q
      ),
      targets: creditTargetsForConfirmedOrder(s.targets, order, 'Converted'),
    }));
    return { ok: true, data: order };
  },

  createDirectOrder: (
    {
      customerId,
      customerName,
      ownerId,
      ownerName,
      reportingManagerId,
      branchId,
      storeId,
      warehouseId,
      lines,
      paymentTerms,
      deliveryDate,
      submitForApproval = false,
    },
    ctx
  ) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot create sales orders.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant sales order creation rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canAccessModule(actor, 'sales_orders', 'create', tenant)) {
      return { ok: false, error: 'You do not have permission to create sales orders.' };
    }

    const soPrefix = buildTenantDocPrefix(tenant ?? { id: activeTid, code: '' }, 'SO');
    if (!soPrefix) {
      return { ok: false, error: 'Active tenant code is required to generate sales order number.' };
    }

    const drIds = resolveDirectReportIds(actor, activeTid, ctx.employees, ctx.directReportIds);

    if (!customerId?.trim()) {
      return { ok: false, error: 'Please select a customer.' };
    }
    if (!Array.isArray(ctx.customers)) {
      return { ok: false, error: 'Customer directory is required to validate the selected customer.' };
    }
    const cust = ctx.customers.find((c) => c.id === customerId);
    if (!cust) {
      return { ok: false, error: 'Selected customer was not found in this tenant.' };
    }
    if (cust.status !== 'Active') {
      return { ok: false, error: 'Inactive customers cannot receive new sales orders.' };
    }
    if (!isRecordInScope(cust, actor, getModuleScope(actor, 'customers'), drIds)) {
      return { ok: false, error: 'Selected customer is outside your permitted data scope.' };
    }

    if (!warehouseId?.trim()) {
      return { ok: false, error: 'Please select a fulfilment warehouse.' };
    }
    const tenantWarehouses = getTenantWarehouses(
      tenant ?? { id: activeTid, branches: [] },
      ctx.warehouses ?? WAREHOUSES
    );
    const warehouse = tenantWarehouses.find((w) => w.id === warehouseId);
    if (!warehouse) {
      return { ok: false, error: 'Selected warehouse does not exist or belongs to another tenant.' };
    }
    const orderScope = getModuleScope(actor, 'sales_orders');
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (
      !isAdmin &&
      orderScope === 'branch' &&
      actor.branchId &&
      warehouse.branchId !== actor.branchId
    ) {
      return { ok: false, error: 'Selected warehouse is outside your permitted branch scope.' };
    }

    const resolvedBranchId = (warehouse.branchId || branchId || actor.branchId || '').trim();
    if (!resolvedBranchId) {
      return { ok: false, error: 'A valid tenant branch is required to create a sales order.' };
    }

    const effectiveOwnerId = (ownerId || actor.id).trim();
    if (!effectiveOwnerId) {
      return { ok: false, error: 'A valid order owner is required.' };
    }
    if (!isAdmin) {
      if (orderScope === 'own' && effectiveOwnerId !== actor.id) {
        return { ok: false, error: 'Cannot create a sales order on behalf of another employee.' };
      }
      if (
        orderScope === 'direct_reports' &&
        effectiveOwnerId !== actor.id &&
        !drIds.includes(effectiveOwnerId)
      ) {
        return { ok: false, error: 'Sales order owner is outside your direct-report scope.' };
      }
    }

    const today = getTodayIsoDate(tenant?.timezone);
    const dateCheck = validateDeliveryDate(deliveryDate, today, false);
    if (!dateCheck.ok) return dateCheck;

    const catalogue = get().products;
    const preCheck = validateOrderLines(lines, catalogue);
    if (!preCheck.ok) return preCheck;

    // Derive authoritative catalogue metadata & product-level taxPct (Web parity: no manual tax editing).
    const normalizedLines: CommercialLineItem[] = lines.map((l) => {
      const prod = catalogue.find((p) => p.id === l.productId);
      const variant = prod?.variants.find((v) => v.id === l.variantId);
      return {
        ...l,
        productName: prod?.name ?? l.productName,
        sku: variant?.sku ?? l.sku,
        unit: prod?.unit ?? l.unit,
        taxPct: prod ? prod.taxPercent : l.taxPct,
        dispatchedQty: 0,
      };
    });

    const normalizedCheck = validateOrderLines(normalizedLines, catalogue);
    if (!normalizedCheck.ok) return normalizedCheck;

    const totals = computeDocumentTotals(normalizedLines);
    if (
      !Number.isFinite(totals.subtotal) ||
      !Number.isFinite(totals.discountTotal) ||
      !Number.isFinite(totals.taxTotal) ||
      !Number.isFinite(totals.grandTotal) ||
      totals.grandTotal < 0
    ) {
      return { ok: false, error: 'Computed order totals are invalid.' };
    }

    const matchedEmp = ctx.employees?.find((e) => e.id === effectiveOwnerId);
    const orderNumber = nextSequenceNumber(
      get().orders.map((o) => o.orderNumber),
      soPrefix,
      4826
    );
    const order: SalesOrderRecord = {
      id: uniqueDocId(`${activeTid}-so`),
      orderNumber,
      source: 'Direct',
      customerId: cust.id,
      customerName: cust.businessName,
      ownerId: effectiveOwnerId,
      ownerName: matchedEmp?.name || actor.name,
      reportingManagerId: matchedEmp ? matchedEmp.reportingManagerId : undefined,
      branchId: resolvedBranchId,
      storeId: matchedEmp ? matchedEmp.storeId : undefined,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      lines: normalizedLines,
      ...totals,
      paymentTerms: paymentTerms.trim() || 'Net 30 Days',
      deliveryDate: dateCheck.value,
      status: submitForApproval ? 'Pending Approval' : 'Draft',
      stockReserved: false,
      createdAt: formatShortTimestamp(),
    };
    set((s) => ({ orders: [order, ...s.orders] }));
    return { ok: true, data: order };
  },

  confirmOrder: (orderId, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot confirm sales orders.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant order confirmation rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canApproveSalesOrder(actor, tenant)) {
      return { ok: false, error: 'You do not have permission to approve or confirm sales orders.' };
    }

    const targetOrder = get().orders.find((o) => o.id === orderId);
    if (!targetOrder) return { ok: false, error: 'Sales order not found.' };

    const drIds = resolveDirectReportIds(actor, activeTid, ctx.employees, ctx.directReportIds);
    if (!isRecordInScope(targetOrder, actor, getModuleScope(actor, 'sales_orders'), drIds)) {
      return { ok: false, error: 'This sales order is outside your permitted data scope.' };
    }

    const transitionCheck = validateOrderConfirmTransition({ order: targetOrder, actor });
    if (!transitionCheck.ok) return transitionCheck;

    const tenantWarehouses = getTenantWarehouses(
      tenant ?? { id: activeTid, branches: [] },
      ctx.warehouses ?? WAREHOUSES
    );
    const warehouse = tenantWarehouses.find((w) => w.id === targetOrder.warehouseId);
    if (!warehouse) {
      return { ok: false, error: 'Order warehouse does not belong to the active tenant.' };
    }

    const linesCheck = validateOrderLines(targetOrder.lines, get().products);
    if (!linesCheck.ok) return linesCheck;

    const stockCheck = validateStockForLines(
      get().stockBalances,
      targetOrder.lines,
      targetOrder.warehouseId
    );
    if (!stockCheck.ok) {
      return { ok: false, error: stockCheck.error };
    }

    const confirmedDate = getTodayIsoDate(tenant?.timezone);
    const empSnap = ctx.employees?.find((e) => e.id === targetOrder.ownerId);
    const confirmedOrder: SalesOrderRecord = {
      ...targetOrder,
      status: 'Confirmed',
      stockReserved: true,
      confirmedDate,
      reportingManagerId: targetOrder.reportingManagerId ?? empSnap?.reportingManagerId,
      storeId: targetOrder.storeId ?? empSnap?.storeId,
    };
    set((s) => ({
      orders: s.orders.map((o) => (o.id === orderId ? confirmedOrder : o)),
      stockBalances: applyStockReservation(
        s.stockBalances,
        confirmedOrder.lines,
        confirmedOrder.warehouseId,
        1
      ),
      targets: creditTargetsForConfirmedOrder(s.targets, confirmedOrder, 'Confirmed'),
    }));
    return { ok: true, data: confirmedOrder };
  },

  cancelOrder: (orderId, reason, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot cancel sales orders.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant order cancellation rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }

    const targetOrder = get().orders.find((o) => o.id === orderId);
    if (!targetOrder) return { ok: false, error: 'Sales order not found.' };

    const drIds = resolveDirectReportIds(actor, activeTid, ctx.employees, ctx.directReportIds);
    if (!isRecordInScope(targetOrder, actor, getModuleScope(actor, 'sales_orders'), drIds)) {
      return { ok: false, error: 'This sales order is outside your permitted data scope.' };
    }

    const isApproverOrEditor =
      canApproveSalesOrder(actor, tenant) ||
      canAccessModule(actor, 'sales_orders', 'edit', tenant);
    const isOwnerUnconfirmed =
      (targetOrder.status === 'Draft' || targetOrder.status === 'Pending Approval') &&
      targetOrder.ownerId === actor.id &&
      canAccessModule(actor, 'sales_orders', 'create', tenant);

    if (!isApproverOrEditor && !isOwnerUnconfirmed) {
      return { ok: false, error: 'You do not have permission to cancel this sales order.' };
    }

    const cancelCheck = validateOrderCancelTransition(targetOrder, reason);
    if (!cancelCheck.ok) return cancelCheck;

    const wasConfirmed =
      targetOrder.status === 'Confirmed' ||
      targetOrder.status === 'Processing' ||
      targetOrder.status === 'Ready for Dispatch' ||
      targetOrder.stockReserved ||
      Boolean(targetOrder.confirmedDate);
    const cancelDate = getTodayIsoDate(tenant?.timezone);

    set((s) => ({
      stockBalances: targetOrder.stockReserved
        ? applyStockReservation(s.stockBalances, targetOrder.lines, targetOrder.warehouseId, -1, true)
        : s.stockBalances,
      targets: wasConfirmed
        ? reverseTargetsForCancelledOrder(s.targets, targetOrder, cancelDate)
        : s.targets,
      orders: s.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'Cancelled',
              stockReserved: false,
              rejectionReason: cancelCheck.reason,
            }
          : o
      ),
    }));
    return { ok: true };
  },

  createInvoiceFromOrder: (orderId, ctx) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') return { ok: false, error: 'Inactive users cannot create invoices.' };
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant invoice creation rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canAccessModule(actor, 'invoices', 'create', tenant)) {
      return { ok: false, error: 'You do not have permission to create invoices.' };
    }

    const order = get().orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Sales order not found.' };

    const drIds = resolveDirectReportIds(actor, activeTid, ctx.employees, ctx.directReportIds);
    if (!isRecordInScope(order, actor, getModuleScope(actor, 'sales_orders'), drIds)) {
      return { ok: false, error: 'This sales order is outside your permitted data scope.' };
    }

    if (order.invoicedId) {
      const existing = get().invoices.find((i) => i.id === order.invoicedId);
      return {
        ok: false,
        error: 'An invoice has already been generated for this sales order.',
        data: existing,
      };
    }
    if (!['Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Completed'].includes(order.status)) {
      return { ok: false, error: 'Only confirmed orders can be invoiced.' };
    }

    if (!Array.isArray(ctx.customers) || ctx.customers.length === 0) {
      return { ok: false, error: 'Customer directory is required to validate the invoice customer.' };
    }
    const cust = ctx.customers.find((c) => c.id === order.customerId);
    if (!cust) {
      return { ok: false, error: 'Referenced customer was not found in this tenant.' };
    }
    if (cust.status !== 'Active') {
      return { ok: false, error: 'Inactive customers cannot be invoiced.' };
    }
    const custTenantId = (cust as CustomerRecord & { tenantId?: string }).tenantId;
    if (custTenantId && custTenantId !== activeTid) {
      return { ok: false, error: 'Referenced customer belongs to a different tenant.' };
    }
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (!isAdmin && !isRecordInScope(cust, actor, getModuleScope(actor, 'customers'), drIds)) {
      return { ok: false, error: 'Referenced customer is outside your permitted data scope.' };
    }

    const invPrefix = buildTenantDocPrefix(tenant ?? { id: activeTid, code: '' }, 'INV');
    if (!invPrefix) {
      return { ok: false, error: 'Active tenant code is required to generate invoice number.' };
    }

    const invoiceNumber = nextSequenceNumber(
      get().invoices.map((i) => i.invoiceNumber),
      invPrefix,
      2104
    );
    const issueDate = getTodayIsoDate(tenant?.timezone);
    const inv: InvoiceRecord = {
      id: uniqueDocId(`${activeTid}-inv`),
      invoiceNumber,
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customerId,
      customerName: order.customerName,
      ownerId: order.ownerId,
      ownerName: order.ownerName,
      reportingManagerId: order.reportingManagerId,
      branchId: order.branchId,
      storeId: order.storeId,
      lines: order.lines,
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      taxTotal: order.taxTotal,
      grandTotal: order.grandTotal,
      paidAmount: 0,
      outstandingAmount: order.grandTotal,
      issueDate,
      dueDate: computeDueDateFromTerms(order.paymentTerms, issueDate),
      terms: order.paymentTerms,
      status: 'Unpaid',
    };
    const ledgerEntry: CustomerLedgerEntry = {
      id: uniqueDocId(`${activeTid}-ldg`),
      customerId: order.customerId,
      customerName: order.customerName,
      date: issueDate,
      type: 'Invoice',
      reference: invoiceNumber,
      debit: order.grandTotal,
      credit: 0,
      notes: `Invoice raised for ${order.orderNumber}`,
    };
    set((s) => ({
      invoices: [inv, ...s.invoices],
      ledgerEntries: s.ledgerEntries.some(
        (e) => e.type === 'Invoice' && e.reference === inv.invoiceNumber
      )
        ? s.ledgerEntries
        : [...s.ledgerEntries, ledgerEntry],
      orders: s.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              invoicedId: inv.id,
              status: o.status === 'Dispatched' ? 'Completed' : o.status,
            }
          : o
      ),
      targets: applyTargetTransactionDelta({
        targets: s.targets,
        eventKey: `inv:${inv.id}`,
        ownerId: inv.ownerId,
        reportingManagerId: inv.reportingManagerId,
        storeId: inv.storeId,
        milestoneDate: inv.issueDate,
        invoicedDelta: inv.grandTotal,
        note: `Invoiced ${inv.invoiceNumber}`,
      }),
    }));
    return { ok: true, data: inv };
  },

  dispatchSalesOrder: (
    { orderId, lineQtys, carrier, deliveryReference, idempotencyKey },
    ctx
  ) => {
    const actor = ctx?.actor;
    const tenant = ctx?.tenant;
    const activeTid = get().tenantId;
    if (!actor) return { ok: false, error: 'Authentication required.' };
    if (actor.status !== 'active') {
      return { ok: false, error: 'Inactive users cannot dispatch sales orders.' };
    }
    if (!activeTid || actor.tenantId !== activeTid || (tenant && tenant.id !== activeTid)) {
      return { ok: false, error: 'Cross-tenant dispatch rejected.' };
    }
    {
      const attErr = enforceMandatoryAttendance(actor, tenant);
      if (attErr) return attErr;
    }
    if (!canExecuteDispatch(actor, tenant)) {
      return { ok: false, error: 'You do not have permission to dispatch sales orders.' };
    }

    const dspPrefix = buildTenantDocPrefix(tenant ?? { id: activeTid, code: '' }, 'DSP');
    if (!dspPrefix) {
      return { ok: false, error: 'Active tenant code is required to generate dispatch number.' };
    }

    const order = get().orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Sales order not found.' };

    const drIds = resolveDirectReportIds(actor, activeTid, ctx.employees, ctx.directReportIds);
    const dispatchScope = getModuleScope(actor, 'dispatch');
    if (!isRecordInScope(order, actor, dispatchScope, drIds)) {
      return { ok: false, error: 'This sales order is outside your permitted dispatch scope.' };
    }

    if (order.status === 'Cancelled') {
      return { ok: false, error: 'Cancelled sales orders cannot be dispatched.' };
    }
    if (order.status === 'Completed' || order.status === 'Dispatched') {
      return { ok: false, error: `Sales order is already "${order.status}".` };
    }
    if (!isOrderPendingFulfilment(order)) {
      return {
        ok: false,
        error: `Sales order "${order.orderNumber}" is not eligible for dispatch or is already fully dispatched.`,
      };
    }

    const tenantWarehouses = getTenantWarehouses(
      tenant ?? { id: activeTid, branches: [] },
      ctx.warehouses ?? WAREHOUSES
    );
    const warehouse = tenantWarehouses.find((w) => w.id === order.warehouseId);
    if (!warehouse) {
      return { ok: false, error: 'Order warehouse does not belong to the active tenant.' };
    }
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (!isAdmin && dispatchScope === 'branch') {
      if (!actor.branchId || warehouse.branchId !== actor.branchId) {
        return { ok: false, error: 'Order warehouse is outside your permitted branch scope.' };
      }
    }

    const linesCheck = validateOrderLines(order.lines, get().products);
    if (!linesCheck.ok) return linesCheck;

    const carrierCheck = validateDispatchCarrierInfo(carrier, deliveryReference);
    if (!carrierCheck.ok) return carrierCheck;

    const qtyCheck = validateDispatchQuantities(order, lineQtys);
    if (!qtyCheck.ok) return qtyCheck;

    const { itemsToShip, qtyByLineId, aggByVariant } = qtyCheck.plan;

    // Request-level idempotency (persisted per tenant):
    // - A repeated retry with the same request key is safely blocked.
    // - A new request key allows legitimate subsequent partial dispatches even when
    //   carrier, delivery reference, and quantities match a previous shipment.
    const keyToken = idempotencyKey?.trim();
    if (keyToken && get().processedDispatchKeys.includes(keyToken)) {
      return { ok: false, error: 'Duplicate dispatch submission ignored.' };
    }

    const stockUpdate = computeDispatchNextBalances(
      get().stockBalances,
      warehouse.id,
      aggByVariant,
      order.stockReserved
    );
    if (!stockUpdate.ok) return stockUpdate;

    const updatedLines = order.lines.map((line) => ({
      ...line,
      dispatchedQty: (line.dispatchedQty ?? 0) + (qtyByLineId.get(line.id) ?? 0),
    }));
    const allDispatched = updatedLines.every((l) => (l.dispatchedQty ?? 0) >= l.quantity);

    const dispatchNumber = nextSequenceNumber(
      get().dispatches.map((d) => d.dispatchNumber),
      dspPrefix,
      311
    );
    const dispatchDate = getTodayIsoDate(tenant?.timezone);
    const movementTimestamp = formatShortTimestamp();
    const dispatchRec: DispatchRecord = {
      id: uniqueDocId(`${activeTid}-dsp`),
      dispatchNumber,
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      items: itemsToShip,
      deliveryReference: carrierCheck.deliveryReference,
      carrier: carrierCheck.carrier,
      isPartial: !allDispatched,
      dispatchedBy: actor.name,
      dispatchedAt: dispatchDate,
    };

    const issueMovements: StockMovementRecord[] = stockUpdate.balanceChanges.map((chg) => ({
      id: uniqueDocId(`${activeTid}-mv-dsp`),
      tenantId: activeTid,
      reference: order.orderNumber,
      timestamp: movementTimestamp,
      date: dispatchDate,
      productId: chg.productId,
      productName: chg.productName,
      variantId: chg.variantId,
      sku: chg.sku,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      type: 'Issue',
      previousOnHand: chg.previousOnHand,
      quantityDelta: -chg.qty,
      balanceAfter: chg.balanceAfter,
      reservedSnapshot: chg.reservedSnapshot,
      availableSnapshot: chg.availableSnapshot,
      reason: `Dispatched to ${order.customerName} (${carrierCheck.deliveryReference})`,
      referenceNumber: dispatchNumber,
      actorName: actor.name,
      authorizedBy: actor.name,
    }));

    const nextProducts = syncProductStockOnHand(get().products, stockUpdate.nextBalances);

    set((s) => ({
      stockBalances: stockUpdate.nextBalances,
      stockMovements: [...issueMovements, ...s.stockMovements],
      products: nextProducts,
      dispatches: [dispatchRec, ...s.dispatches],
      processedDispatchKeys:
        keyToken && !s.processedDispatchKeys.includes(keyToken)
          ? [keyToken, ...s.processedDispatchKeys]
          : s.processedDispatchKeys,
      orders: s.orders.map((o) =>
        o.id === order.id
          ? {
              ...o,
              lines: updatedLines,
              status: allDispatched ? 'Dispatched' : 'Processing',
            }
          : o
      ),
    }));
    return { ok: true, data: dispatchRec };
  },
}));

// Persist only when bound to an active tenant under that tenant's isolated storage key.
useSalesStore.subscribe((state) => {
  if (!state.tenantId) return;
  const payload = {
    tenantId: state.tenantId,
    stores: state.stores,
    products: state.products,
    stockBalances: state.stockBalances,
    stockMovements: state.stockMovements,
    processedDispatchKeys: state.processedDispatchKeys,
    targetSettings: state.targetSettings,
    targets: state.targets,
    quotations: state.quotations,
    orders: state.orders,
    dispatches: state.dispatches,
    invoices: state.invoices,
    ledgerEntries: state.ledgerEntries,
    salesTrend: state.salesTrend,
  };
  zustandAsyncStorage
    .setItem(`${SALES_STORAGE_PREFIX}${state.tenantId}`, JSON.stringify(payload))
    .catch(() => {});
});
