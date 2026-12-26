import {
  canAccessModule,
  canViewSensitiveField,
  filterByDataScope,
  hasSpecialCapability,
} from '@/services/permissions';
import { isValidIsoDate } from '@/services/targets';
import {
  CallLogRecord,
  CustomerLedgerEntry,
  DataScope,
  EmployeeRecord,
  FieldVisitRecord,
  InvoiceRecord,
  LeadRecord,
  QuotationRecord,
  SalesOrderRecord,
  StockBalanceRecord,
  TaskRecord,
  TenantBranch,
  TenantConfig,
  TrendPoint,
  UserAccount,
} from '@/types/erp';
import { computeAvailableStock } from '@/utils/catalogue';
import { getTodayIsoDate } from '@/utils/date';
import { WarehouseBranchRef } from '@/utils/inventory';

export type AnalyticsDataSource = 'live' | 'prototype_trend' | 'empty';

export interface SalesTrendSummary {
  totalRevenue: number;
  totalCollections: number;
  collectionRatePct: number | null;
  momDeltaPct: number | null;
  momLabel: string | null;
  momDirection: 'up' | 'down' | 'flat' | 'unavailable';
  periodDeltaPct: number | null;
}

export interface MonthlySalesAnalyticsResult {
  points: TrendPoint[];
  dataSource: AnalyticsDataSource;
  sourceLabel: string;
}

export interface QuoteWinRateSummary {
  acceptedCount: number;
  eligibleCount: number;
  totalCount: number;
  winRatePct: number;
  convertedLeads: number;
  totalLeads: number;
}

export interface BranchPerformanceRow {
  id: string;
  code: string;
  name: string;
  label: string;
  revenue: number;
  target: number;
  remaining: number;
  achievementPct: number;
  source: 'tenant_config';
}

export interface BranchOrderRow {
  id: string;
  code: string;
  name: string;
  count: number;
  total: number;
}

export interface ActivityMetricItem {
  key: 'tasks' | 'calls' | 'visits' | 'active_staff';
  label: string;
  count: number;
}

export interface WarehouseStockAnalyticsRow {
  id: string;
  name: string;
  code: string;
  branchId: string;
  onHand: number;
  reserved: number;
  damaged: number;
  available: number;
  utilizationPct: number;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function safeNonNeg(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function safeFinite(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Matches Web `AnalyticsPage.tsx` `showSalesCharts` permission check.
 */
export function canShowSalesAnalyticsCharts(user: UserAccount | null): boolean {
  if (!user) return false;
  const role = user.roleCategory;
  return (
    canViewSensitiveField(user, 'revenue') &&
    (hasSpecialCapability(user, 'viewSalesReports') ||
      role === 'company_super_admin' ||
      role === 'sales_manager')
  );
}

/**
 * Returns only branches the user is authorized to inspect in Analytics.
 */
export function getAuthorizedAnalyticsBranches(
  tenant: Pick<TenantConfig, 'branches'> | null | undefined,
  user: UserAccount | null,
  scope: DataScope | null
): TenantBranch[] {
  const branches = tenant?.branches ?? [];
  if (!user || branches.length === 0) return [];
  if (
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    scope === 'company'
  ) {
    return branches;
  }
  const allowed = user.delegationCeiling?.allowedBranchIds;
  if (allowed && !allowed.includes('*')) {
    return branches.filter((b) => allowed.includes(b.id));
  }
  if (user.branchId) {
    return branches.filter((b) => b.id === user.branchId);
  }
  return [];
}

/**
 * Computes percentage change between `previous` and `current`, rounded to 1 decimal place.
 * Returns `null` when comparison is mathematically undefined (`previous <= 0` or non-finite).
 */
export function computeTrendPercentage(
  previous: number | undefined | null,
  current: number | undefined | null
): number | null {
  if (
    typeof previous !== 'number' ||
    typeof current !== 'number' ||
    !Number.isFinite(previous) ||
    !Number.isFinite(current) ||
    previous <= 0
  ) {
    return null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function computeSalesTrendSummary(trend: TrendPoint[]): SalesTrendSummary {
  if (!Array.isArray(trend) || trend.length === 0) {
    return {
      totalRevenue: 0,
      totalCollections: 0,
      collectionRatePct: null,
      momDeltaPct: null,
      momLabel: null,
      momDirection: 'unavailable',
      periodDeltaPct: null,
    };
  }

  let totalRevenue = 0;
  let totalCollections = 0;
  for (const pt of trend) {
    totalRevenue += safeNonNeg(pt.revenue);
    totalCollections += safeNonNeg(pt.collections);
  }

  const collectionRatePct =
    totalRevenue > 0 ? Math.round((totalCollections / totalRevenue) * 100) : null;

  let momDeltaPct: number | null = null;
  let momLabel: string | null = null;
  let momDirection: SalesTrendSummary['momDirection'] = 'unavailable';

  if (trend.length >= 2) {
    const prev = trend[trend.length - 2];
    const curr = trend[trend.length - 1];
    momDeltaPct = computeTrendPercentage(prev.revenue, curr.revenue);
    if (momDeltaPct !== null) {
      const sign = momDeltaPct > 0 ? '+' : '';
      momLabel = `${sign}${momDeltaPct}% MoM (${prev.period}→${curr.period})`;
      momDirection = momDeltaPct > 0 ? 'up' : momDeltaPct < 0 ? 'down' : 'flat';
    }
  }

  const periodDeltaPct =
    trend.length >= 2
      ? computeTrendPercentage(trend[0].revenue, trend[trend.length - 1].revenue)
      : null;

  return {
    totalRevenue,
    totalCollections,
    collectionRatePct,
    momDeltaPct,
    momLabel,
    momDirection,
    periodDeltaPct,
  };
}

function getIsoYearMonth(dateStr: string | undefined | null): string | null {
  if (typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const m = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/);
  if (!m || !isValidIsoDate(m[1])) return null;
  return m[1].slice(0, 7);
}

function getTrailingMonths(todayIso: string, count = 6): string[] {
  const safe = isValidIsoDate(todayIso) ? todayIso : getTodayIsoDate();
  const [y, m] = safe.slice(0, 7).split('-').map(Number);
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

/**
 * Dynamically aggregates 6-month Revenue vs Collections when actual invoices/payments span
 * at least 2 distinct calendar months. Otherwise returns the tenant's static prototype trend
 * cleanly without silently mixing static and live data.
 */
export function buildMonthlySalesAnalytics(params: {
  trend: TrendPoint[];
  invoices: InvoiceRecord[];
  ledgerEntries: CustomerLedgerEntry[];
  orders: SalesOrderRecord[];
  quotations: QuotationRecord[];
  today?: string;
}): MonthlySalesAnalyticsResult {
  const { trend, invoices, ledgerEntries, orders, quotations, today = getTodayIsoDate() } =
    params;

  const liveMonths = new Set<string>();
  for (const inv of invoices) {
    const ym = getIsoYearMonth(inv.issueDate);
    if (ym) liveMonths.add(ym);
  }
  for (const entry of ledgerEntries) {
    if (entry.type === 'Payment') {
      const ym = getIsoYearMonth(entry.date);
      if (ym) liveMonths.add(ym);
    }
  }

  if (liveMonths.size >= 2) {
    const months = getTrailingMonths(today, 6);
    const points: TrendPoint[] = months.map((ym) => {
      const monthIdx = Number(ym.slice(5, 7)) - 1;
      const rev = invoices
        .filter((i) => getIsoYearMonth(i.issueDate) === ym)
        .reduce((s, i) => s + safeNonNeg(i.grandTotal), 0);
      const col = ledgerEntries
        .filter((e) => e.type === 'Payment' && getIsoYearMonth(e.date) === ym)
        .reduce((s, e) => s + safeNonNeg(e.credit) - safeNonNeg(e.debit), 0);
      const ordCount = orders.filter(
        (o) =>
          o.status !== 'Cancelled' &&
          o.status !== 'Draft' &&
          getIsoYearMonth(o.confirmedDate ?? o.createdAt) === ym
      ).length;
      const qCount = quotations.filter(
        (q) => q.status !== 'Draft' && getIsoYearMonth(q.createdAt) === ym
      ).length;
      return {
        period: MONTH_ABBR[monthIdx] ?? ym,
        revenue: rev,
        collections: Math.max(0, col),
        orders: ordCount,
        quotations: qCount,
      };
    });
    return {
      points,
      dataSource: 'live',
      sourceLabel: 'Live 6-month rollup from invoices & payment ledger',
    };
  }

  if (Array.isArray(trend) && trend.length > 0) {
    return {
      points: trend.map((pt) => ({
        period: pt.period,
        revenue: safeNonNeg(pt.revenue),
        collections: safeNonNeg(pt.collections),
        orders: safeNonNeg(pt.orders),
        quotations: safeNonNeg(pt.quotations),
      })),
      dataSource: 'prototype_trend',
      sourceLabel: 'Prototype 6-month trend (insufficient multi-month history)',
    };
  }

  return {
    points: [],
    dataSource: 'empty',
    sourceLabel: 'No monthly trend data available',
  };
}

/**
 * Computes Quote Win Rate from eligible (non-Draft) quotations:
 * `Accepted / eligible * 100`. Never invents a `Converted` quotation status.
 */
export function computeQuoteWinRate(
  quotations: QuotationRecord[],
  leads: LeadRecord[]
): QuoteWinRateSummary {
  const totalCount = quotations.length;
  const eligible = quotations.filter((q) => q.status !== 'Draft');
  const acceptedCount = eligible.filter((q) => q.status === 'Accepted').length;
  const eligibleCount = eligible.length;
  const winRatePct =
    eligibleCount > 0 ? Math.round((acceptedCount / eligibleCount) * 100) : 0;
  const totalLeads = leads.length;
  const convertedLeads = leads.filter((l) => l.status === 'Converted').length;

  return {
    acceptedCount,
    eligibleCount,
    totalCount,
    winRatePct,
    convertedLeads,
    totalLeads,
  };
}

/**
 * Builds Branch Revenue vs Target rows for authorized branches only.
 * Uses `tenant.branches` configured `revenueMonthly` / `targetMonthly` baseline.
 */
export function buildBranchPerformanceRows(
  branches: TenantBranch[]
): BranchPerformanceRow[] {
  return branches.map((b) => {
    const revenue = safeNonNeg(b.revenueMonthly);
    const target = safeNonNeg(b.targetMonthly);
    const remaining = Math.max(0, target - revenue);
    const achievementPct = target > 0 ? Math.round((revenue / target) * 100) : 0;
    const label = b.code ? `${b.code} • ${b.name}` : b.name;
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      label,
      revenue,
      target,
      remaining,
      achievementPct,
      source: 'tenant_config',
    };
  });
}

/**
 * Computes scoped Branch Order Breakdown excluding Cancelled & Draft orders.
 */
export function buildBranchOrderBreakdown(
  branches: TenantBranch[],
  orders: SalesOrderRecord[]
): BranchOrderRow[] {
  const validOrders = orders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Draft'
  );
  return branches.map((b) => {
    const branchOrders = validOrders.filter((o) => o.branchId === b.id);
    const total = branchOrders.reduce((sum, o) => sum + safeNonNeg(o.grandTotal), 0);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      count: branchOrders.length,
      total,
    };
  });
}

/**
 * Builds permission-gated, data-scoped Operational Activity Volume metrics
 * matching Web `AnalyticsPage.tsx` (`Tasks`, `Calls`, `Visits`, `Active Staff`).
 */
export function buildOperationalActivityMetrics(params: {
  tasks: TaskRecord[];
  calls: CallLogRecord[];
  visits: FieldVisitRecord[];
  employees: EmployeeRecord[];
  user: UserAccount | null;
  tenant?: TenantConfig | null;
  directReportIds: string[];
  analyticsScope: DataScope | null;
  getScope: (module: 'tasks' | 'calls' | 'visits' | 'employees') => DataScope | null;
}): ActivityMetricItem[] {
  const {
    tasks,
    calls,
    visits,
    employees,
    user,
    tenant,
    directReportIds,
    analyticsScope,
    getScope,
  } = params;
  if (!user) return [];

  const items: ActivityMetricItem[] = [];

  if (canAccessModule(user, 'tasks', 'view', tenant)) {
    const scopedTasks = filterByDataScope(
      tasks,
      user,
      getScope('tasks') ?? analyticsScope,
      directReportIds
    );
    items.push({ key: 'tasks', label: 'Tasks', count: scopedTasks.length });
  }

  if (canAccessModule(user, 'calls', 'view', tenant)) {
    const scopedCalls = filterByDataScope(
      calls,
      user,
      getScope('calls') ?? analyticsScope,
      directReportIds
    );
    items.push({ key: 'calls', label: 'Calls', count: scopedCalls.length });
  }

  if (canAccessModule(user, 'visits', 'view', tenant)) {
    const scopedVisits = filterByDataScope(
      visits,
      user,
      getScope('visits') ?? analyticsScope,
      directReportIds
    ).filter((v) => v.status !== 'Missed');
    items.push({ key: 'visits', label: 'Visits', count: scopedVisits.length });
  }

  if (canAccessModule(user, 'employees', 'view', tenant)) {
    const empScope = getScope('employees') ?? analyticsScope;
    const allowedOwners = new Set([user.id, ...directReportIds]);
    const activeStaff = employees.filter((e) => {
      if (e.status !== 'active') return false;
      if (user.roleCategory === 'company_super_admin' || empScope === 'company') {
        return true;
      }
      if (empScope === 'branch' || empScope === 'store' || empScope === 'warehouse') {
        return !user.branchId || e.branchId === user.branchId;
      }
      if (empScope === 'direct_reports') {
        return allowedOwners.has(e.id);
      }
      return e.id === user.id;
    });
    items.push({
      key: 'active_staff',
      label: 'Active Staff',
      count: activeStaff.length,
    });
  }

  return items;
}

/**
 * Builds authorized Warehouse Stock Distribution using shared `computeAvailableStock`.
 * Preserves zero and negative availability honestly without inventing balances.
 */
export function buildWarehouseStockDistribution(params: {
  warehouses: readonly WarehouseBranchRef[];
  balances: StockBalanceRecord[];
  user: UserAccount | null;
  inventoryScope: DataScope | null;
  tenant?: TenantConfig | null;
}): WarehouseStockAnalyticsRow[] {
  const { warehouses, balances, user, inventoryScope, tenant } = params;
  if (!user || !canAccessModule(user, 'inventory', 'view', tenant)) {
    return [];
  }

  const isUnrestricted =
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    inventoryScope === 'company';

  const tenantWarehouses = warehouses.filter((w) => {
    const whTid = (w as WarehouseBranchRef & { tenantId?: string }).tenantId;
    if (whTid && tenant?.id && whTid !== tenant.id) return false;
    if (!isUnrestricted && user.branchId && w.branchId !== user.branchId) return false;
    return true;
  });

  const codeByBranchId = new Map<string, string>(
    (tenant?.branches ?? []).map((b) => [b.id, b.code])
  );

  return tenantWarehouses.map((w) => {
    const whBalances = balances.filter((b) => b.warehouseId === w.id);
    const onHand = whBalances.reduce((s, b) => s + safeFinite(b.onHand), 0);
    const reserved = whBalances.reduce((s, b) => s + safeFinite(b.reserved), 0);
    const damaged = whBalances.reduce((s, b) => s + safeFinite(b.damaged), 0);
    const available = whBalances.reduce((s, b) => s + computeAvailableStock(b), 0);
    const utilizationPct =
      onHand > 0 ? Math.min(100, Math.max(0, Math.round((reserved / onHand) * 100))) : 0;

    return {
      id: w.id,
      name: w.name,
      code: codeByBranchId.get(w.branchId) ?? w.id.toUpperCase(),
      branchId: w.branchId,
      onHand,
      reserved,
      damaged,
      available,
      utilizationPct,
    };
  });
}

/**
 * Toggles a chart selection by index or ID. Tapping the already-selected item dismisses it.
 */
export function toggleChartSelection<T extends number | string>(
  current: T | null,
  tapped: T
): T | null {
  return current === tapped ? null : tapped;
}

/**
 * Filters ledger entries strictly to customers within the user's authorized scope,
 * matching CustomerLedgerScreen scoping rules so live monthly collection rollups
 * cannot include out-of-scope or cross-tenant customer payments.
 */
export function filterScopedLedgerEntriesForAnalytics(
  entries: CustomerLedgerEntry[],
  allowedCustomerIds: ReadonlySet<string>
): CustomerLedgerEntry[] {
  if (!Array.isArray(entries) || allowedCustomerIds.size === 0) return [];
  return entries.filter((e) => allowedCustomerIds.has(e.customerId));
}
