import { canAccessModule, canViewSensitiveField } from '@/services/permissions';
import { StatusTone } from '@/theme';
import {
  CustomerLedgerEntry,
  CustomerRecord,
  TenantConfig,
  UserAccount,
} from '@/types/erp';

export interface LedgerRow extends CustomerLedgerEntry {
  balance: number;
}

export interface ClosingBalanceStatus {
  label: 'Settled' | 'Receivable' | 'Credit Balance';
  tone: StatusTone;
}

export interface LedgerSummary {
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  status: ClosingBalanceStatus;
}

/**
 * Ledger-specific transaction type tone mapping matching Web `CustomerLedgerPage.tsx`:
 * Payment -> success; Invoice, Credit Note, Adjustment -> info; unknown -> neutral.
 * Kept isolated from global `mapStatusToTone` so other modules remain unaffected.
 */
export function getLedgerTypeTone(
  type: CustomerLedgerEntry['type'] | string | undefined
): StatusTone {
  if (type === 'Payment') return 'success';
  if (type === 'Invoice' || type === 'Credit Note' || type === 'Adjustment') {
    return 'info';
  }
  return 'neutral';
}

export function getClosingBalanceStatus(balance: number): ClosingBalanceStatus {
  const safe = Number.isFinite(balance) ? balance : 0;
  if (safe === 0) return { label: 'Settled', tone: 'success' };
  if (safe > 0) return { label: 'Receivable', tone: 'warning' };
  return { label: 'Credit Balance', tone: 'info' };
}

export function formatCustomerChipLabel(
  customer: Pick<CustomerRecord, 'businessName' | 'code'>
): string {
  const name = customer.businessName?.trim() || 'Customer';
  const code = customer.code?.trim();
  return code ? `${name} (${code})` : name;
}

/**
 * Sorts ledger entries chronologically by ISO date (ascending).
 * Preserves original insertion order for entries with identical dates (no arbitrary ID tie-breaker).
 * Entries with missing/empty dates are placed after dated entries in their original order.
 */
export function sortLedgerEntriesChronologically(
  entries: CustomerLedgerEntry[]
): CustomerLedgerEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const aDate = typeof a.entry.date === 'string' ? a.entry.date.trim() : '';
      const bDate = typeof b.entry.date === 'string' ? b.entry.date.trim() : '';
      if (aDate && bDate) {
        const cmp = aDate.localeCompare(bDate);
        if (cmp !== 0) return cmp;
      } else if (aDate && !bDate) {
        return -1;
      } else if (!aDate && bDate) {
        return 1;
      }
      return a.index - b.index;
    })
    .map((item) => item.entry);
}

/**
 * Builds chronologically ordered, scope-filtered ledger rows with cumulative running balance:
 * `runningBalance = previousBalance + debit - credit`, starting from 0.
 */
export function buildLedgerRows(
  entries: CustomerLedgerEntry[],
  allowedCustomerIds: ReadonlySet<string>,
  selectedCustomerId: string
): LedgerRow[] {
  const scoped = entries.filter(
    (e) =>
      allowedCustomerIds.has(e.customerId) &&
      (selectedCustomerId === 'ALL' || e.customerId === selectedCustomerId)
  );
  const sorted = sortLedgerEntriesChronologically(scoped);
  let running = 0;
  return sorted.map((e) => {
    const debit = Number.isFinite(e.debit) ? e.debit : 0;
    const credit = Number.isFinite(e.credit) ? e.credit : 0;
    running += debit - credit;
    return { ...e, debit, credit, balance: running };
  });
}

export function computeLedgerSummary(
  rows: Array<Pick<CustomerLedgerEntry, 'debit' | 'credit'>>
): LedgerSummary {
  let totalDebit = 0;
  let totalCredit = 0;
  for (const r of rows) {
    totalDebit += Number.isFinite(r.debit) ? r.debit : 0;
    totalCredit += Number.isFinite(r.credit) ? r.credit : 0;
  }
  const closingBalance = totalDebit - totalCredit;
  return {
    totalDebit,
    totalCredit,
    closingBalance,
    status: getClosingBalanceStatus(closingBalance),
  };
}

export function isLedgerExportAllowed(
  user: UserAccount | null,
  tenant?: TenantConfig | null
): boolean {
  return (
    canAccessModule(user, 'customer_ledger', 'export', tenant) &&
    canViewSensitiveField(user, 'financialExports')
  );
}
