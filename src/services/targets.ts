import {
  DataScope,
  EmployeeRecord,
  SalesOrderRecord,
  SalesTargetRecord,
  SalesTargetStatus,
  TenantTargetSettings,
  UserAccount,
} from '@/types/erp';
import { getTodayIsoDate } from '@/utils/date';

export function isValidIsoDate(value?: string | null): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidIsoMonth(value?: string | null): boolean {
  if (!value || !/^\d{4}-\d{2}$/.test(value.trim())) return false;
  const [y, m] = value.trim().split('-').map(Number);
  return y >= 1900 && y <= 2999 && m >= 1 && m <= 12;
}

export function isValidIsoYear(value?: string | null): boolean {
  if (!value || !/^\d{4}$/.test(value.trim())) return false;
  const y = Number(value.trim());
  return y >= 1900 && y <= 2999;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Matches Web SalesTargetsPage.tsx `formatTargetOwnerName`.
 * Removes trailing/leading "Direct Reports" label decoration for display only.
 */
export function formatTargetOwnerName(name: string): string {
  return (name ?? '')
    .replace(/^Direct Reports\s*—\s*/i, '')
    .replace(/\s*—\s*Direct Reports$/i, '')
    .trim();
}

/**
 * Matches Web SalesTargetsPage.tsx `formatTargetPeriodLabel`.
 * Preserves stored periodLabel values while displaying human-friendly dates.
 */
export function formatTargetPeriodLabel(
  periodType: 'Daily' | 'Monthly' | 'Yearly',
  periodLabel: string
): string {
  if (periodType === 'Yearly' && /^\d{4}$/.test(periodLabel)) {
    return periodLabel;
  }
  if (periodType === 'Monthly' && /^\d{4}-\d{2}$/.test(periodLabel)) {
    const [y, m] = periodLabel.split('-').map(Number);
    const mon = SHORT_MONTHS[m - 1];
    if (mon) return `${mon} ${y}`;
  }
  if (periodType === 'Daily' && /^\d{4}-\d{2}-\d{2}$/.test(periodLabel)) {
    const [y, m, d] = periodLabel.split('-').map(Number);
    const mon = SHORT_MONTHS[m - 1];
    if (mon) return `${String(d).padStart(2, '0')} ${mon} ${y}`;
  }
  return periodLabel;
}

export function syncPeriodDates(
  periodType: 'Daily' | 'Monthly' | 'Yearly',
  label: string,
  fallbackToday = getTodayIsoDate()
): { periodLabel: string; effectiveFrom: string; effectiveTo: string } {
  if (periodType === 'Daily') {
    const day = isValidIsoDate(label) ? label.trim() : fallbackToday;
    return { periodLabel: day, effectiveFrom: day, effectiveTo: day };
  }
  if (periodType === 'Yearly') {
    const yr = isValidIsoYear(label) ? label.trim() : fallbackToday.slice(0, 4);
    return {
      periodLabel: yr,
      effectiveFrom: `${yr}-01-01`,
      effectiveTo: `${yr}-12-31`,
    };
  }
  const ym = isValidIsoMonth(label) ? label.trim() : fallbackToday.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    periodLabel: ym,
    effectiveFrom: `${ym}-01`,
    effectiveTo: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function computeTargetAchieved(
  target: SalesTargetRecord,
  settings: TenantTargetSettings
): number {
  let base = target.confirmedOrdersValue;
  if (settings.basis === 'invoiced_value') base = target.invoicedValue;
  if (settings.basis === 'collected_payments') base = target.collectedPaymentsValue;
  if (settings.includeQuotations) base += target.quotationsValue;
  return Math.max(0, base);
}

export function isTargetEffectiveOnDate(
  target: SalesTargetRecord,
  isoDate: string
): boolean {
  if (target.effectiveFrom && isoDate < target.effectiveFrom) return false;
  if (target.effectiveTo && isoDate > target.effectiveTo) return false;
  return true;
}

export function deriveTargetEffectiveStatus(
  target: Pick<SalesTargetRecord, 'status' | 'effectiveTo'>,
  today = getTodayIsoDate()
): SalesTargetStatus {
  if (target.status === 'Closed') return 'Closed';
  if (target.effectiveTo && target.effectiveTo < today) return 'Closed';
  return target.status ?? 'Approved';
}

export function isTargetCurrentlyEffective(
  target: SalesTargetRecord,
  today = getTodayIsoDate()
): boolean {
  if (deriveTargetEffectiveStatus(target, today) !== 'Approved') return false;
  return isTargetEffectiveOnDate(target, today);
}

/**
 * Matches Web ERP `filterScopedSalesTargets` (`web/src/data/catalogueTargetsData.ts`).
 */
export function filterScopedSalesTargets(params: {
  targets: SalesTargetRecord[];
  user: Pick<UserAccount, 'id' | 'roleCategory' | 'branchId'> | null;
  scope: DataScope | string | null | undefined;
  directReportIds: string[];
  userStoreId?: string;
}): SalesTargetRecord[] {
  const { targets, user, scope, directReportIds, userStoreId } = params;
  if (!user || !scope) return [];
  if (user.roleCategory === 'company_super_admin' || scope === 'company') {
    return targets;
  }
  if (scope === 'branch' && user.branchId) {
    return targets.filter((t) => t.branchId === user.branchId);
  }
  if (scope === 'direct_reports') {
    return targets.filter(
      (t) =>
        t.entityId === user.id ||
        directReportIds.includes(t.entityId) ||
        (t.entityType === 'store' && Boolean(user.branchId) && t.branchId === user.branchId)
    );
  }
  if (scope === 'store') {
    return targets.filter((t) => {
      if (t.entityId === user.id) return true;
      if (userStoreId) {
        return (t.storeId ?? t.entityId) === userStoreId;
      }
      return t.entityType === 'store' && (!user.branchId || t.branchId === user.branchId);
    });
  }
  return targets.filter(
    (t) =>
      t.entityId === user.id ||
      (t.entityType === 'store' && Boolean(userStoreId) && (t.storeId ?? t.entityId) === userStoreId)
  );
}

export function findDuplicateActiveTarget(
  targets: SalesTargetRecord[],
  candidate: Pick<SalesTargetRecord, 'entityType' | 'entityId' | 'periodType' | 'periodLabel'>,
  excludeId?: string,
  today = getTodayIsoDate()
): SalesTargetRecord | undefined {
  return targets.find((t) => {
    if (excludeId && t.id === excludeId) return false;
    if (t.entityType !== candidate.entityType) return false;
    if (t.entityId !== candidate.entityId) return false;
    if (t.periodType !== candidate.periodType) return false;
    if (t.periodLabel !== candidate.periodLabel) return false;
    const effStatus = deriveTargetEffectiveStatus(t, today);
    return effStatus !== 'Closed' && effStatus !== 'Rejected';
  });
}

export function validateTargetInput(params: {
  entityType: SalesTargetRecord['entityType'];
  entityId: string;
  branchId: string;
  periodType: 'Daily' | 'Monthly' | 'Yearly';
  periodLabel: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  targetAmount: number;
  isNew: boolean;
  reason?: string;
}): { ok: true } | { ok: false; error: string } {
  if (!params.entityId.trim()) {
    return { ok: false, error: 'Please select a target owner.' };
  }
  if (!params.branchId.trim()) {
    return { ok: false, error: 'A valid tenant branch is required for this target.' };
  }
  if (!Number.isFinite(params.targetAmount) || params.targetAmount <= 0) {
    return { ok: false, error: 'Target amount must be a valid number greater than zero.' };
  }
  if (params.periodType === 'Yearly' && !isValidIsoYear(params.periodLabel)) {
    return { ok: false, error: 'Target year must be a valid YYYY value.' };
  }
  if (params.periodType === 'Monthly' && !isValidIsoMonth(params.periodLabel)) {
    return { ok: false, error: 'Target month must be a valid YYYY-MM value.' };
  }
  if (params.periodType === 'Daily' && !isValidIsoDate(params.periodLabel)) {
    return { ok: false, error: 'Target date must be a valid YYYY-MM-DD value.' };
  }
  if (params.effectiveFrom && !isValidIsoDate(params.effectiveFrom)) {
    return { ok: false, error: 'Effective From must be a valid YYYY-MM-DD date.' };
  }
  if (params.effectiveTo && !isValidIsoDate(params.effectiveTo)) {
    return { ok: false, error: 'Effective To must be a valid YYYY-MM-DD date.' };
  }
  if (params.effectiveFrom && params.effectiveTo && params.effectiveTo < params.effectiveFrom) {
    return { ok: false, error: 'Effective To date cannot be earlier than Effective From date.' };
  }
  if (!params.isNew && !(params.reason ?? '').trim()) {
    return { ok: false, error: 'A revision reason is required when updating a target.' };
  }
  return { ok: true };
}

function hasOrderCreditEntry(target: SalesTargetRecord, orderId: string, orderNumber: string): boolean {
  const applied = target.appliedOrderIds ?? [];
  if (applied.includes(orderId)) return true;
  const eventKeys = target.appliedEventKeys ?? [];
  if (eventKeys.includes(`order:confirm:${orderId}`)) return true;
  const exactConfirmedNote = `Confirmed ${orderNumber}`;
  const exactConvertedNote = `Converted ${orderNumber}`;
  return target.history.some(
    (h) => h.note === exactConfirmedNote || h.note === exactConvertedNote
  );
}

/**
 * Pure helper: credits only Approved, currently effective targets matching the order
 * owner and exact reporting manager (never other managers' targets or unapproved targets).
 * Prevents duplicate crediting using `appliedOrderIds`, `appliedEventKeys`, and exact
 * legacy note matching (no unsafe substring `.includes()` matching).
 */
export function creditTargetsForConfirmedOrder(
  targets: SalesTargetRecord[],
  order: Pick<
    SalesOrderRecord,
    'id' | 'orderNumber' | 'ownerId' | 'reportingManagerId' | 'storeId' | 'grandTotal' | 'confirmedDate'
  >,
  notePrefix = 'Confirmed'
): SalesTargetRecord[] {
  const dateStr = order.confirmedDate ?? getTodayIsoDate();
  const orderMonth = dateStr.slice(0, 7);
  const confirmKey = `order:confirm:${order.id}`;

  return targets.map((t) => {
    if (deriveTargetEffectiveStatus(t, dateStr) !== 'Approved') return t;
    const matchesPeriod =
      t.periodType === 'Yearly'
        ? t.periodLabel === dateStr.slice(0, 4)
        : t.periodType === 'Monthly'
          ? t.periodLabel === orderMonth
          : t.periodLabel === dateStr;
    if (!matchesPeriod) return t;
    if (!isTargetEffectiveOnDate(t, dateStr)) return t;
    if (hasOrderCreditEntry(t, order.id, order.orderNumber)) return t;

    const isOwnerTarget = t.entityType === 'employee' && t.entityId === order.ownerId;
    const isManagerTarget =
      t.entityType === 'direct_reports' &&
      Boolean(order.reportingManagerId) &&
      t.entityId === order.reportingManagerId;
    const isStoreTarget =
      t.entityType === 'store' &&
      Boolean(order.storeId) &&
      (t.storeId ?? t.entityId) === order.storeId;

    if (!isOwnerTarget && !isManagerTarget && !isStoreTarget) return t;

    const applied = t.appliedOrderIds ?? [];
    const appliedKeys = t.appliedEventKeys ?? [];
    return {
      ...t,
      appliedOrderIds: applied.includes(order.id) ? applied : [...applied, order.id],
      appliedEventKeys: appliedKeys.includes(confirmKey) ? appliedKeys : [...appliedKeys, confirmKey],
      confirmedOrdersValue: Math.max(0, t.confirmedOrdersValue + order.grandTotal),
      history: [
        {
          date: dateStr,
          note: `${notePrefix} ${order.orderNumber}`,
          deltaAmount: order.grandTotal,
        },
        ...t.history,
      ],
    };
  });
}

/**
 * Pure helper: reverses previously credited target value when a confirmed order is cancelled.
 * - Allows reversing a previously credited order even if the target's status or effective window
 *   changed after confirmation (e.g., revised to Pending Approval or Closed).
 * - Never reverses an order that was never credited (prevents new negative contributions).
 * - Never reverses the same order twice (`reversedOrderIds`, `appliedEventKeys`, exact cancel note).
 * - Reverses the exact original credited contribution amount when present in `history`, clamped >= 0.
 * - Enforces tenant isolation when tenant context is provided.
 */
export function reverseTargetsForCancelledOrder(
  targets: SalesTargetRecord[],
  order: Pick<
    SalesOrderRecord,
    'id' | 'orderNumber' | 'ownerId' | 'reportingManagerId' | 'storeId' | 'grandTotal' | 'confirmedDate'
  >,
  cancelDate = getTodayIsoDate(),
  tenantContext?: { activeTenantId?: string; orderTenantId?: string }
): SalesTargetRecord[] {
  if (!order.confirmedDate) return targets;
  if (
    tenantContext?.activeTenantId &&
    tenantContext?.orderTenantId &&
    tenantContext.activeTenantId !== tenantContext.orderTenantId
  ) {
    return targets;
  }
  const dateStr = order.confirmedDate;
  const orderMonth = dateStr.slice(0, 7);
  const exactConfirmedNote = `Confirmed ${order.orderNumber}`;
  const exactConvertedNote = `Converted ${order.orderNumber}`;
  const exactCancelNote = `Cancelled ${order.orderNumber}`;
  const cancelKey = `order:cancel:${order.id}`;

  return targets.map((t) => {
    const matchesPeriod =
      t.periodType === 'Yearly'
        ? t.periodLabel === dateStr.slice(0, 4)
        : t.periodType === 'Monthly'
          ? t.periodLabel === orderMonth
          : t.periodLabel === dateStr;
    if (!matchesPeriod) return t;

    const reversed = t.reversedOrderIds ?? [];
    const appliedKeys = t.appliedEventKeys ?? [];
    const alreadyReversed =
      reversed.includes(order.id) ||
      appliedKeys.includes(cancelKey) ||
      t.history.some((h) => h.note === exactCancelNote);
    if (alreadyReversed) return t;

    const isOwnerTarget = t.entityType === 'employee' && t.entityId === order.ownerId;
    const isManagerTarget =
      t.entityType === 'direct_reports' &&
      Boolean(order.reportingManagerId) &&
      t.entityId === order.reportingManagerId;
    const isStoreTarget =
      t.entityType === 'store' &&
      Boolean(order.storeId) &&
      (t.storeId ?? t.entityId) === order.storeId;

    if (!isOwnerTarget && !isManagerTarget && !isStoreTarget) return t;
    if (!hasOrderCreditEntry(t, order.id, order.orderNumber)) return t;

    const creditEntry = t.history.find(
      (h) => h.note === exactConfirmedNote || h.note === exactConvertedNote
    );
    const reversalAmount =
      creditEntry && Number.isFinite(creditEntry.deltaAmount) && creditEntry.deltaAmount > 0
        ? creditEntry.deltaAmount
        : order.grandTotal;

    return {
      ...t,
      reversedOrderIds: [...reversed, order.id],
      appliedEventKeys: [...appliedKeys, cancelKey],
      confirmedOrdersValue: Math.max(0, t.confirmedOrdersValue - reversalAmount),
      history: [
        {
          date: cancelDate,
          note: exactCancelNote,
          deltaAmount: -reversalAmount,
        },
        ...t.history,
      ],
    };
  });
}

/**
 * Matches Web ERP `applyTargetTransactionDelta`:
 * - Only Approved, currently effective targets are updated.
 * - Daily targets match YYYY-MM-DD; Monthly targets match YYYY-MM independently.
 * - Direct Reports targets only credit when reportingManagerId matches t.entityId.
 * - Repeated calls with the same eventKey are ignored (idempotent).
 */
export function applyTargetTransactionDelta(params: {
  targets: SalesTargetRecord[];
  eventKey: string;
  ownerId?: string;
  reportingManagerId?: string;
  storeId?: string;
  milestoneDate: string;
  confirmedOrdersDelta?: number;
  invoicedDelta?: number;
  collectedPaymentsDelta?: number;
  note: string;
}): SalesTargetRecord[] {
  const dateStr = isValidIsoDate(params.milestoneDate) ? params.milestoneDate : getTodayIsoDate();
  const monthStr = dateStr.slice(0, 7);
  const cDelta = params.confirmedOrdersDelta ?? 0;
  const iDelta = params.invoicedDelta ?? 0;
  const pDelta = params.collectedPaymentsDelta ?? 0;
  const primaryDelta = cDelta || iDelta || pDelta;

  return params.targets.map((t) => {
    if (deriveTargetEffectiveStatus(t, dateStr) !== 'Approved') return t;
    if (!isTargetEffectiveOnDate(t, dateStr)) return t;

    const expectedLabel =
      t.periodType === 'Yearly'
        ? dateStr.slice(0, 4)
        : t.periodType === 'Daily'
          ? dateStr
          : monthStr;
    if (t.periodLabel !== expectedLabel) return t;

    const appliedKeys = t.appliedEventKeys ?? [];
    if (appliedKeys.includes(params.eventKey)) return t;

    const matchesEmployee =
      t.entityType === 'employee' && Boolean(params.ownerId) && t.entityId === params.ownerId;
    const matchesManager =
      t.entityType === 'direct_reports' &&
      Boolean(params.reportingManagerId) &&
      t.entityId === params.reportingManagerId;
    const matchesStore =
      t.entityType === 'store' &&
      Boolean(params.storeId) &&
      (t.storeId ?? t.entityId) === params.storeId;

    if (!matchesEmployee && !matchesManager && !matchesStore) return t;

    return {
      ...t,
      appliedEventKeys: [...appliedKeys, params.eventKey],
      confirmedOrdersValue: Math.max(0, t.confirmedOrdersValue + cDelta),
      invoicedValue: Math.max(0, t.invoicedValue + iDelta),
      collectedPaymentsValue: Math.max(0, t.collectedPaymentsValue + pDelta),
      history: [
        {
          date: dateStr,
          note: params.note,
          deltaAmount: primaryDelta,
        },
        ...t.history,
      ],
    };
  });
}

/**
 * Computes non-overlapping target totals matching Web ERP `computeNonOverlappingTargetSummary`:
 * - `totalTarget` and `totalAchieved` sum non-overlapping leaf targets only (prevents double-counting
 *   employee targets covered by a `direct_reports` or `store` target).
 * - `employeeTotalTarget`, `directReportsTotalTarget`, and `storeTotalTarget` match Web gross
 *   totals across all approved, currently effective targets of each entity type in the period.
 */
export function computeNonOverlappingTargetSummary(
  targets: SalesTargetRecord[],
  settings: TenantTargetSettings,
  periodType: 'Monthly' | 'Daily' | 'Yearly' = 'Monthly',
  reportingMap: Record<string, string | undefined> = {},
  today = getTodayIsoDate(),
  storeMap: Record<string, string | undefined> = {}
): {
  totalTarget: number;
  totalAchieved: number;
  employeeTotalTarget: number;
  directReportsTotalTarget: number;
  storeTotalTarget: number;
} {
  const approvedPeriodTargets = targets.filter(
    (t) => t.periodType === periodType && isTargetCurrentlyEffective(t, today)
  );

  const directReportManagerIds = new Set(
    approvedPeriodTargets.filter((t) => t.entityType === 'direct_reports').map((t) => t.entityId)
  );
  const activeStoreIds = new Set(
    approvedPeriodTargets
      .filter((t) => t.entityType === 'store')
      .map((t) => t.storeId ?? t.entityId)
  );

  const nonOverlapping = approvedPeriodTargets.filter((t) => {
    if (t.entityType !== 'employee') return true;
    const mgrId = t.reportingManagerId ?? reportingMap[t.entityId];
    const empStoreId = t.storeId ?? storeMap[t.entityId];
    const coveredByManager = Boolean(mgrId && directReportManagerIds.has(mgrId));
    const coveredByStore = Boolean(empStoreId && activeStoreIds.has(empStoreId));
    return !coveredByManager && !coveredByStore;
  });

  const sumTarget = (arr: SalesTargetRecord[]) => arr.reduce((acc, t) => acc + t.targetAmount, 0);
  const sumAchieved = (arr: SalesTargetRecord[]) =>
    arr.reduce((acc, t) => acc + computeTargetAchieved(t, settings), 0);

  return {
    totalTarget: sumTarget(nonOverlapping),
    totalAchieved: sumAchieved(nonOverlapping),
    employeeTotalTarget: sumTarget(approvedPeriodTargets.filter((t) => t.entityType === 'employee')),
    directReportsTotalTarget: sumTarget(
      approvedPeriodTargets.filter((t) => t.entityType === 'direct_reports')
    ),
    storeTotalTarget: sumTarget(approvedPeriodTargets.filter((t) => t.entityType === 'store')),
  };
}

export function buildReportingMap(employees: Array<Pick<EmployeeRecord, 'id' | 'reportingManagerId'>>): Record<string, string | undefined> {
  const map: Record<string, string | undefined> = {};
  employees.forEach((e) => {
    map[e.id] = e.reportingManagerId;
  });
  return map;
}

export function buildStoreMap(employees: Array<Pick<EmployeeRecord, 'id' | 'storeId'>>): Record<string, string | undefined> {
  const map: Record<string, string | undefined> = {};
  employees.forEach((e) => {
    map[e.id] = e.storeId;
  });
  return map;
}
