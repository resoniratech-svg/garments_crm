import {
  canAccessModule,
  canViewSensitiveField,
  hasSpecialCapability,
} from '@/services/permissions';
import {
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  isValidIsoDate,
} from '@/services/targets';
import {
  AttendanceRecord,
  CallLogRecord,
  DataScope,
  EmployeeRecord,
  FieldVisitRecord,
  InvoiceRecord,
  SalesOrderRecord,
  SalesTargetRecord,
  StockBalanceRecord,
  TargetBasis,
  TaskRecord,
  TenantBranch,
  TenantConfig,
  TenantTargetSettings,
  UserAccount,
} from '@/types/erp';
import { computeAvailableStock } from '@/utils/catalogue';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';
import { getInventoryStockStatus, isLowStockBalance, WarehouseBranchRef } from '@/utils/inventory';

export type ReportCategory = 'sales' | 'employee' | 'targets' | 'inventory';
export type ReportDateRange = '7d' | 'month' | 'qtd';
export type ReportTargetPeriod = 'All' | 'Monthly' | 'Daily';

export interface ReportDateBounds {
  startDate: string;
  endDate: string;
  label: string;
}

export interface ReportCategoryOption {
  id: ReportCategory;
  label: string;
}

export interface SalesReportKpis {
  orderCount: number;
  ordersValue: number;
  confirmedOrdersCount: number;
  invoicedValue: number;
}

export interface EmployeeActivityRow {
  employeeId: string;
  name: string;
  designation: string;
  branchId?: string;
  calls: number;
  visits: number;
  completedTasks: number;
  totalTasks: number;
}

export interface InventoryReportRow {
  balance: StockBalanceRecord;
  warehouseName: string;
  branchId?: string;
  available: number;
  isLowStock: boolean;
  statusLabel: string;
  statusTone: 'danger' | 'warning' | 'success';
  valuation: number;
}

export function getCalendarQuarterStart(isoDate: string): string {
  const safe = isValidIsoDate(isoDate) ? isoDate : getTodayIsoDate();
  const year = safe.slice(0, 4);
  const month = Number(safe.slice(5, 7));
  if (month <= 3) return `${year}-01-01`;
  if (month <= 6) return `${year}-04-01`;
  if (month <= 9) return `${year}-07-01`;
  return `${year}-10-01`;
}

/**
 * Returns inclusive calendar date bounds for the selected report period in tenant timezone.
 * - `7d`: last 7 inclusive calendar days (today - 6 through today)
 * - `month`: first day of current calendar month through today
 * - `qtd`: first day of current calendar quarter through today
 */
export function getReportDateBounds(
  range: ReportDateRange,
  today = getTodayIsoDate()
): ReportDateBounds {
  const safeToday = isValidIsoDate(today) ? today : getTodayIsoDate();
  if (range === '7d') {
    return {
      startDate: shiftIsoDate(safeToday, -6),
      endDate: safeToday,
      label: 'Last 7 Days',
    };
  }
  if (range === 'qtd') {
    return {
      startDate: getCalendarQuarterStart(safeToday),
      endDate: safeToday,
      label: 'Quarter to Date',
    };
  }
  return {
    startDate: `${safeToday.slice(0, 7)}-01`,
    endDate: safeToday,
    label: 'This Month',
  };
}

/**
 * Safely normalizes ISO date/timestamp strings and unambiguous relative display strings
 * (`Today, HH:mm`, `Yesterday, HH:mm`) against the tenant-local `today` ISO date.
 * Returns `null` for missing or invalid dates (never falls back to today).
 */
export function normalizeRecordIsoDate(
  raw: string | undefined | null,
  today: string
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Exact YYYY-MM-DD or ISO timestamp prefix YYYY-MM-DDT... / YYYY-MM-DD ...
  const isoPrefixMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/);
  if (isoPrefixMatch) {
    return isValidIsoDate(isoPrefixMatch[1]) ? isoPrefixMatch[1] : null;
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'today' || lower.startsWith('today,') || lower.startsWith('today ')) {
    return isValidIsoDate(today) ? today : null;
  }
  if (
    lower === 'yesterday' ||
    lower.startsWith('yesterday,') ||
    lower.startsWith('yesterday ')
  ) {
    return isValidIsoDate(today) ? shiftIsoDate(today, -1) : null;
  }
  return null;
}

export function isDateInReportRange(
  isoDate: string | null,
  startDate: string,
  endDate: string
): boolean {
  if (!isoDate || !isValidIsoDate(isoDate)) return false;
  return isoDate >= startDate && isoDate <= endDate;
}

export function resolveOrderIsoDate(
  order: Pick<SalesOrderRecord, 'createdAt' | 'confirmedDate'>,
  today: string
): string | null {
  return (
    normalizeRecordIsoDate(order.createdAt, today) ??
    normalizeRecordIsoDate(order.confirmedDate, today)
  );
}

export function resolveCallIsoDate(
  call: Pick<CallLogRecord, 'callDate' | 'timestamp'>,
  today: string
): string | null {
  return (
    normalizeRecordIsoDate(call.callDate, today) ??
    normalizeRecordIsoDate(call.timestamp, today)
  );
}

/**
 * Mirrors Web `ReportsPage.tsx` per-category permission gating.
 */
export function getAuthorizedReportCategories(
  user: UserAccount | null,
  tenant?: TenantConfig | null
): ReportCategoryOption[] {
  if (!user) return [];
  const role = user.roleCategory;
  const canSalesReport =
    canViewSensitiveField(user, 'revenue') &&
    (hasSpecialCapability(user, 'viewSalesReports') ||
      role === 'company_super_admin' ||
      role === 'sales_manager');
  const canEmployeeReport =
    canAccessModule(user, 'employees', 'view', tenant) ||
    canAccessModule(user, 'attendance', 'view', tenant) ||
    hasSpecialCapability(user, 'monitorActivity') ||
    hasSpecialCapability(user, 'viewAttendanceVisits') ||
    role === 'company_super_admin';
  const canTargetReport = canAccessModule(user, 'sales_targets', 'view', tenant);
  const canInventoryReport = canAccessModule(user, 'inventory', 'view', tenant);

  const list: ReportCategoryOption[] = [];
  if (canSalesReport) list.push({ id: 'sales', label: 'Sales' });
  if (canEmployeeReport) list.push({ id: 'employee', label: 'Team Activity' });
  if (canTargetReport) list.push({ id: 'targets', label: 'Targets' });
  if (canInventoryReport) list.push({ id: 'inventory', label: 'Inventory' });
  return list;
}

export function formatBranchFilterLabel(
  branch: Pick<TenantBranch, 'code' | 'name'>
): string {
  const code = branch.code?.trim();
  const name = branch.name?.trim();
  if (code && name) return `${code} • ${name}`;
  return code || name || 'Branch';
}

export function getAuthorizedReportBranches(
  tenant: Pick<TenantConfig, 'branches'> | null | undefined,
  user: UserAccount | null,
  reportScope: DataScope | null
): TenantBranch[] {
  const branches = tenant?.branches ?? [];
  if (!user || branches.length === 0) return [];
  if (
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    reportScope === 'company'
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
 * Computes Web-equivalent Sales Reports KPIs.
 * Note: `confirmedOrdersCount` follows the exact Web rule:
 * `status !== 'Cancelled' && status !== 'Draft'` (includes Pending Approval).
 */
export function computeSalesReportKpis(
  orders: SalesOrderRecord[],
  invoices: InvoiceRecord[]
): SalesReportKpis {
  let ordersValue = 0;
  let confirmedOrdersCount = 0;
  for (const o of orders) {
    ordersValue += Number.isFinite(o.grandTotal) ? o.grandTotal : 0;
    if (o.status !== 'Cancelled' && o.status !== 'Draft') {
      confirmedOrdersCount += 1;
    }
  }
  const invoicedValue = invoices.reduce(
    (sum, i) => sum + (Number.isFinite(i.grandTotal) ? i.grandTotal : 0),
    0
  );
  return {
    orderCount: orders.length,
    ordersValue,
    confirmedOrdersCount,
    invoicedValue,
  };
}

export function buildEmployeeActivityRows(params: {
  employees: EmployeeRecord[];
  calls: CallLogRecord[];
  visits: FieldVisitRecord[];
  tasks: TaskRecord[];
  user: UserAccount | null;
  scope: DataScope | null;
  directReportIds: string[];
  branchFilter: string;
}): EmployeeActivityRow[] {
  const { employees, calls, visits, tasks, user, scope, directReportIds, branchFilter } =
    params;
  if (!user || !scope) return [];

  const allowedOwners = new Set([user.id, ...directReportIds]);
  const scopedEmployees = employees.filter((e) => {
    if (e.status === 'inactive') return false;
    if (branchFilter !== 'All' && e.branchId !== branchFilter) return false;
    if (user.roleCategory === 'company_super_admin' || scope === 'company') {
      return true;
    }
    if (scope === 'branch' || scope === 'store' || scope === 'warehouse') {
      return !user.branchId || e.branchId === user.branchId;
    }
    if (scope === 'direct_reports') {
      return allowedOwners.has(e.id);
    }
    return e.id === user.id;
  });

  return scopedEmployees.map((e) => ({
    employeeId: e.id,
    name: e.name,
    designation: e.designation,
    branchId: e.branchId,
    calls: calls.filter((c) => c.employeeId === e.id).length,
    visits: visits.filter((v) => v.employeeId === e.id).length,
    completedTasks: tasks.filter(
      (t) => t.assigneeId === e.id && t.status === 'Completed'
    ).length,
    totalTasks: tasks.filter((t) => t.assigneeId === e.id).length,
  }));
}

export function getTargetBasisLabel(basis: TargetBasis): string {
  if (basis === 'invoiced_value') return 'Invoiced Value';
  if (basis === 'collected_payments') return 'Collected Payment Value';
  return 'Confirmed Order Value';
}

export function computeTargetSummaryForReport(params: {
  targets: SalesTargetRecord[];
  filteredRows: SalesTargetRecord[];
  settings: TenantTargetSettings;
  periodFilter: ReportTargetPeriod;
  scopeFilter: 'all' | 'employee' | 'direct_reports' | 'store';
  reportingMap: Record<string, string | undefined>;
  storeMap: Record<string, string | undefined>;
  today: string;
}) {
  const {
    targets,
    filteredRows,
    settings,
    periodFilter,
    scopeFilter,
    reportingMap,
    storeMap,
    today,
  } = params;

  if (periodFilter === 'All') {
    const monthly =
      scopeFilter === 'all'
        ? computeNonOverlappingTargetSummary(
            targets,
            settings,
            'Monthly',
            reportingMap,
            today,
            storeMap
          )
        : summarizeFlatTargets(
            filteredRows.filter((t) => t.periodType === 'Monthly'),
            settings
          );
    const daily =
      scopeFilter === 'all'
        ? computeNonOverlappingTargetSummary(
            targets,
            settings,
            'Daily',
            reportingMap,
            today,
            storeMap
          )
        : summarizeFlatTargets(
            filteredRows.filter((t) => t.periodType === 'Daily'),
            settings
          );
    return { mode: 'split' as const, monthly, daily };
  }

  const single =
    scopeFilter === 'all'
      ? computeNonOverlappingTargetSummary(
          targets,
          settings,
          periodFilter,
          reportingMap,
          today,
          storeMap
        )
      : summarizeFlatTargets(filteredRows, settings);
  return { mode: 'single' as const, summary: single };
}

function summarizeFlatTargets(
  rows: SalesTargetRecord[],
  settings: TenantTargetSettings
) {
  const totalTarget = rows.reduce(
    (s, t) => s + (Number.isFinite(t.targetAmount) ? t.targetAmount : 0),
    0
  );
  const totalAchieved = rows.reduce(
    (s, t) => s + computeTargetAchieved(t, settings),
    0
  );
  return {
    totalTarget,
    totalAchieved,
    employeeTotalTarget: 0,
    directReportsTotalTarget: 0,
    storeTotalTarget: 0,
  };
}

export function buildInventoryReportRows(params: {
  balances: StockBalanceRecord[];
  warehouses: readonly WarehouseBranchRef[];
  user: UserAccount | null;
  reportScope: DataScope | null;
  branchFilter: string;
}): InventoryReportRow[] {
  const { balances, warehouses, user, reportScope, branchFilter } = params;
  const whMap = new Map<string, WarehouseBranchRef>(warehouses.map((w) => [w.id, w]));
  const isUnrestricted =
    user?.roleCategory === 'company_super_admin' ||
    user?.roleCategory === 'company_admin' ||
    reportScope === 'company';

  const result: InventoryReportRow[] = [];
  for (const b of balances) {
    const wh = whMap.get(b.warehouseId);
    const branchId = wh?.branchId;
    if (!isUnrestricted && user?.branchId) {
      if (!branchId || branchId !== user.branchId) continue;
    }
    if (branchFilter !== 'All') {
      if (!branchId || branchId !== branchFilter) continue;
    }
    const available = computeAvailableStock(b);
    const status = getInventoryStockStatus(available, b.reorderLevel);
    const isLowStock = isLowStockBalance(b);
    const cost = Number.isFinite(b.costPrice) && b.costPrice > 0 ? b.costPrice : 0;
    const onHand = Number.isFinite(b.onHand) ? b.onHand : 0;
    result.push({
      balance: b,
      warehouseName: wh?.name?.trim() || b.warehouseName?.trim() || 'Unknown Warehouse',
      branchId,
      available,
      isLowStock,
      statusLabel: status.label,
      statusTone: status.tone,
      valuation: onHand * cost,
    });
  }
  return result;
}

/**
 * RFC-4180 CSV field escaping for commas, quotes, CR/LF newlines, and Unicode text.
 */
export function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function buildSalesReportCsv(
  orders: SalesOrderRecord[],
  showRevenue: boolean,
  today: string
): string {
  const header = ['OrderNumber', 'Customer', 'Owner', 'Status', 'OrderDate', 'Amount']
    .map(csvEscape)
    .join(',');
  const lines = orders.map((o) =>
    [
      o.orderNumber,
      o.customerName,
      o.ownerName,
      o.status,
      resolveOrderIsoDate(o, today) ?? '',
      showRevenue ? o.grandTotal : 'RESTRICTED',
    ]
      .map(csvEscape)
      .join(',')
  );
  return [header, ...lines].join('\n');
}

export function buildActivityReportCsv(
  rows: EmployeeActivityRow[],
  options: {
    showCalls: boolean;
    showVisits: boolean;
    showTasks: boolean;
    showAttendance: boolean;
    attendance?: AttendanceRecord[];
  }
): string {
  const headers = ['Employee', 'Designation'];
  if (options.showCalls) headers.push('Calls');
  if (options.showVisits) headers.push('Visits');
  if (options.showTasks) headers.push('CompletedTasks');
  if (options.showAttendance) headers.push('AttendanceRecords');

  const lines = rows.map((r) => {
    const vals: Array<string | number> = [r.name, r.designation];
    if (options.showCalls) vals.push(r.calls);
    if (options.showVisits) vals.push(r.visits);
    if (options.showTasks) vals.push(r.completedTasks);
    if (options.showAttendance) {
      const empAtt = (options.attendance ?? []).filter(
        (a) => a.employeeId === r.employeeId
      ).length;
      vals.push(empAtt);
    }
    return vals.map(csvEscape).join(',');
  });

  return [headers.map(csvEscape).join(','), ...lines].join('\n');
}

export function buildTargetsReportCsv(
  targets: SalesTargetRecord[],
  settings: TenantTargetSettings,
  showRevenue: boolean
): string {
  const basisLabel = getTargetBasisLabel(settings.basis);
  const headers = [
    'Owner',
    'Scope Type',
    'Period Type',
    'Period',
    'Status',
    'Achievement Basis',
    'Target',
    'Achieved',
    'Remaining',
    'Achievement %',
  ];
  const lines = targets.map((t) => {
    const safeTarget = Number.isFinite(t.targetAmount) && t.targetAmount >= 0 ? t.targetAmount : 0;
    const ach = computeTargetAchieved(t, settings);
    const rem = Math.max(0, safeTarget - ach);
    const pct = safeTarget > 0 ? Math.round((ach / safeTarget) * 100) : 0;
    const scopeLabel =
      t.entityType === 'direct_reports'
        ? 'Direct Reports'
        : t.entityType === 'store'
        ? 'Store'
        : 'Employee';
    return [
      t.entityName ?? '',
      scopeLabel,
      t.periodType ?? '',
      t.periodLabel ?? '',
      t.status ?? 'Approved',
      basisLabel,
      showRevenue ? safeTarget : 'RESTRICTED',
      showRevenue ? ach : 'RESTRICTED',
      showRevenue ? rem : 'RESTRICTED',
      `${pct}%`,
    ]
      .map(csvEscape)
      .join(',');
  });
  return [headers.map(csvEscape).join(','), ...lines].join('\n');
}

export function buildInventoryReportCsv(
  rows: InventoryReportRow[],
  showValuation: boolean
): string {
  const headers = [
    'SKU',
    'Product',
    'Warehouse',
    'On-Hand',
    'Reserved',
    'Damaged',
    'Available',
    'Status',
  ];
  if (showValuation) headers.push('Valuation');

  const lines = rows.map((r) => {
    const vals: Array<string | number> = [
      r.balance.sku,
      r.balance.productName,
      r.warehouseName,
      r.balance.onHand,
      r.balance.reserved,
      r.balance.damaged,
      r.available,
      r.statusLabel,
    ];
    if (showValuation) vals.push(r.valuation);
    return vals.map(csvEscape).join(',');
  });
  return [headers.map(csvEscape).join(','), ...lines].join('\n');
}

export type ReportCsvExportResult =
  | { status: 'ignored' }
  | { status: 'empty'; message: string }
  | { status: 'shared'; title: string; csv: string; rowCount: number }
  | { status: 'error'; message: string };

/**
 * Pure, testable CSV export orchestrator for Sales Reports.
 * Enforces permission gating, in-flight rapid-tap prevention, empty-report guarding,
 * report-specific builder selection, masking, and error handling around native Share.
 */
export async function executeReportCsvExport(params: {
  canExport: boolean;
  isExporting: boolean;
  activeTab: ReportCategory | null;
  dateRange: ReportDateRange;
  orders: SalesOrderRecord[];
  activityRows: EmployeeActivityRow[];
  targets: SalesTargetRecord[];
  inventoryRows: InventoryReportRow[];
  settings: TenantTargetSettings;
  showRevenue: boolean;
  showValuation: boolean;
  showCalls: boolean;
  showVisits: boolean;
  showTasks: boolean;
  showAttendance: boolean;
  attendance?: AttendanceRecord[];
  today: string;
  share: (payload: { title: string; message: string }) => Promise<unknown>;
  onStart?: () => void;
  onEnd?: () => void;
}): Promise<ReportCsvExportResult> {
  if (!params.canExport || !params.activeTab || params.isExporting) {
    return { status: 'ignored' };
  }

  let rowCount = 0;
  let csv = '';
  if (params.activeTab === 'sales') {
    rowCount = params.orders.length;
    if (rowCount > 0) csv = buildSalesReportCsv(params.orders, params.showRevenue, params.today);
  } else if (params.activeTab === 'targets') {
    rowCount = params.targets.length;
    if (rowCount > 0) csv = buildTargetsReportCsv(params.targets, params.settings, params.showRevenue);
  } else if (params.activeTab === 'inventory') {
    rowCount = params.inventoryRows.length;
    if (rowCount > 0) csv = buildInventoryReportCsv(params.inventoryRows, params.showValuation);
  } else {
    rowCount = params.activityRows.length;
    if (rowCount > 0) {
      csv = buildActivityReportCsv(params.activityRows, {
        showCalls: params.showCalls,
        showVisits: params.showVisits,
        showTasks: params.showTasks,
        showAttendance: params.showAttendance,
        attendance: params.attendance,
      });
    }
  }

  if (rowCount === 0) {
    return {
      status: 'empty',
      message: 'There are no records matching the current filters to export.',
    };
  }

  const title = `sales-report-${params.activeTab}-${params.dateRange}.csv`;
  params.onStart?.();
  try {
    await params.share({ title, message: csv });
    return { status: 'shared', title, csv, rowCount };
  } catch {
    return {
      status: 'error',
      message: 'Unable to open the share sheet for this CSV report. Please try again.',
    };
  } finally {
    params.onEnd?.();
  }
}
