import { QuotationRecord } from '@/types/erp';

/**
 * Formats line-level discount percentages for a quotation without inventing an
 * aggregate discount or approval threshold.
 * - Returns null when no line has a positive finite discount.
 * - Preserves distinct line-level discounts in order.
 */
export function formatQuotationDiscountSummary(
  lines: ReadonlyArray<Pick<QuotationRecord['lines'][number], 'discountPct'>> | undefined | null
): string | null {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const discounts = lines
    .map((line) => Number(line?.discountPct))
    .filter((d) => Number.isFinite(d) && d > 0);
  if (discounts.length === 0) return null;
  const formatted = discounts.map((d) =>
    Number.isInteger(d) ? `${d}%` : `${Number(d.toFixed(2))}%`
  );
  if (formatted.length === 1) {
    return `Discount: ${formatted[0]}`;
  }
  const unique = Array.from(new Set(formatted));
  if (unique.length === 1) {
    return `Line discounts: ${unique[0]} each`;
  }
  return `Line discounts: ${formatted.join(', ')}`;
}

/**
 * Returns a trimmed timestamp string when non-empty, or null to avoid fabricating dates.
 */
export function formatApprovalTimestamp(
  value: string | undefined | null
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Computes queue total across all pending approval categories.
 */
export function getPendingApprovalsTotal(counts: {
  quotes: number;
  orders: number;
  leaves: number;
  attendance: number;
}): number {
  return (
    Math.max(0, counts.quotes) +
    Math.max(0, counts.orders) +
    Math.max(0, counts.leaves) +
    Math.max(0, counts.attendance)
  );
}
