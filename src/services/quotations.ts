import {
  CommercialLineItem,
  QuotationRecord,
  QuotationStatus,
  TenantConfig,
  UserAccount,
} from '@/types/erp';
import { isValidIsoDate } from '@/services/targets';
import { getTodayIsoDate } from '@/utils/date';

export const DISCOUNT_APPROVAL_THRESHOLD = 5;
export const MAX_DISCOUNT_PCT = 50;
export const MAX_TAX_PCT = 100;
export const DEFAULT_DELIVERY_TIMELINE = '5-7 business days';

/**
 * Matches Web ERP `LineItemsEditor.tsx` L88–90 tax-inclusive line total formula.
 */
export function computeLineTotalInclusive(
  line: Pick<CommercialLineItem, 'quantity' | 'unitPrice' | 'discountPct' | 'taxPct'>
): number {
  const qty = Number.isFinite(line.quantity) ? line.quantity : 0;
  const price = Number.isFinite(line.unitPrice) ? line.unitPrice : 0;
  const disc = Number.isFinite(line.discountPct) ? line.discountPct : 0;
  const tax = Number.isFinite(line.taxPct) ? line.taxPct : 0;
  return Math.round(qty * price * (1 - disc / 100) * (1 + tax / 100));
}

export function requiresDiscountApproval(
  lines: Array<Pick<CommercialLineItem, 'discountPct'>>
): boolean {
  return lines.some((l) => (l.discountPct || 0) > DISCOUNT_APPROVAL_THRESHOLD);
}

export function validateQuotationLine(
  line: CommercialLineItem,
  index?: number
): { ok: true } | { ok: false; error: string } {
  const label = index !== undefined ? `Line ${index + 1}` : line.sku || 'Line item';
  if (!line.productId?.trim() || !line.variantId?.trim()) {
    return { ok: false, error: `${label}: Missing product or SKU variant reference.` };
  }
  if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
    return { ok: false, error: `${label}: Quantity must be greater than zero.` };
  }
  if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
    return { ok: false, error: `${label}: Unit price cannot be negative.` };
  }
  if (!Number.isFinite(line.discountPct) || line.discountPct < 0 || line.discountPct > MAX_DISCOUNT_PCT) {
    return { ok: false, error: `${label}: Discount % must be between 0 and ${MAX_DISCOUNT_PCT}.` };
  }
  if (!Number.isFinite(line.taxPct) || line.taxPct < 0 || line.taxPct > MAX_TAX_PCT) {
    return { ok: false, error: `${label}: Tax % must be between 0 and ${MAX_TAX_PCT}.` };
  }
  return { ok: true };
}

export function validateQuotationLines(
  lines: CommercialLineItem[]
): { ok: true } | { ok: false; error: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, error: 'Add at least one garment SKU line item.' };
  }
  for (let i = 0; i < lines.length; i += 1) {
    const res = validateQuotationLine(lines[i], i);
    if (!res.ok) return res;
  }
  return { ok: true };
}

export function validateValidUntilDate(
  validUntil?: string,
  today = getTodayIsoDate('Asia/Kolkata'),
  allowPast = false
): { ok: true; value: string } | { ok: false; error: string } {
  const clean = (validUntil ?? '').trim();
  if (!isValidIsoDate(clean)) {
    return { ok: false, error: 'Valid Until must be a valid YYYY-MM-DD date.' };
  }
  if (!allowPast && clean < today) {
    return { ok: false, error: 'Valid Until date cannot be in the past.' };
  }
  return { ok: true, value: clean };
}

export function validateQuotationDates(params: {
  quoteDate?: string;
  validUntil?: string;
  today?: string;
}): { ok: true; quoteDate: string; validUntil: string } | { ok: false; error: string } {
  const today = params.today ?? getTodayIsoDate('Asia/Kolkata');
  const cleanQuoteDate = (params.quoteDate ?? today).trim();
  const cleanValidUntil = (params.validUntil ?? '').trim();
  if (!isValidIsoDate(cleanQuoteDate)) {
    return { ok: false, error: 'Quote Date must be a valid YYYY-MM-DD date.' };
  }
  if (!isValidIsoDate(cleanValidUntil)) {
    return { ok: false, error: 'Valid Until must be a valid YYYY-MM-DD date.' };
  }
  if (cleanValidUntil < cleanQuoteDate) {
    return { ok: false, error: 'Valid Until date cannot be earlier than Quote Date.' };
  }
  return { ok: true, quoteDate: cleanQuoteDate, validUntil: cleanValidUntil };
}

export function resolveQuotationDisplayDate(
  quote: Pick<QuotationRecord, 'quoteDate' | 'createdAt'>
): string {
  const explicit = (quote.quoteDate ?? '').trim();
  if (explicit) return explicit;
  return quote.createdAt ?? '';
}

export function matchesQuotationSearch(
  quote: Pick<QuotationRecord, 'quoteNumber' | 'customerName' | 'ownerName' | 'warehouseName' | 'lines'>,
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if ((quote.quoteNumber ?? '').toLowerCase().includes(q)) return true;
  if ((quote.customerName ?? '').toLowerCase().includes(q)) return true;
  if ((quote.ownerName ?? '').toLowerCase().includes(q)) return true;
  if ((quote.warehouseName ?? '').toLowerCase().includes(q)) return true;
  const lines = Array.isArray(quote.lines) ? quote.lines : [];
  return lines.some(
    (line) =>
      (line?.sku ?? '').toLowerCase().includes(q) ||
      (line?.productName ?? '').toLowerCase().includes(q)
  );
}

export function resolvePostHydrationSkuSelection(params: {
  isHydratedForTenant: boolean;
  products: Array<{ variants?: Array<{ id: string; sellingPrice: number }> }>;
  selectedSku: string;
  priceInput: string;
}): { changed: boolean; selectedSku: string; priceInput: string } {
  if (!params.isHydratedForTenant) {
    if (params.selectedSku === '' && params.priceInput === '') {
      return { changed: false, selectedSku: '', priceInput: '' };
    }
    return { changed: true, selectedSku: '', priceInput: '' };
  }
  const allVariants = params.products.flatMap((p) => p.variants ?? []);
  if (allVariants.length === 0) {
    if (params.selectedSku === '' && params.priceInput === '') {
      return { changed: false, selectedSku: '', priceInput: '' };
    }
    return { changed: true, selectedSku: '', priceInput: '' };
  }
  if (params.selectedSku && allVariants.some((v) => v.id === params.selectedSku)) {
    return { changed: false, selectedSku: params.selectedSku, priceInput: params.priceInput };
  }
  const first = allVariants[0];
  return {
    changed: true,
    selectedSku: first.id,
    priceInput: String(first.sellingPrice),
  };
}

export function isQuotationExpired(
  quote: Pick<QuotationRecord, 'status' | 'validUntil'>,
  today = getTodayIsoDate('Asia/Kolkata')
): boolean {
  if (quote.status === 'Expired') return true;
  return isValidIsoDate(quote.validUntil) && quote.validUntil < today;
}

export function buildTenantDocPrefix(
  tenant: Pick<TenantConfig, 'id' | 'code'> | null | undefined,
  kind: 'QT' | 'SO' | 'INV' | 'DSP'
): string {
  const raw = (tenant?.code || tenant?.id || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!raw) return '';
  return `${kind}-${raw.slice(0, 3)}-`;
}

export function validateQuotationTransition(params: {
  existing: QuotationRecord;
  nextStatus: QuotationStatus;
  approvalStatus?: QuotationRecord['approvalStatus'];
  rejectionReason?: string;
  actor: Pick<UserAccount, 'id' | 'roleCategory'>;
}): { ok: true } | { ok: false; error: string } {
  const { existing, nextStatus, approvalStatus, rejectionReason, actor } = params;

  if (existing.convertedOrderId) {
    return { ok: false, error: 'Converted quotations cannot change status.' };
  }

  const isDiscountDecision = approvalStatus === 'Approved' || approvalStatus === 'Rejected';
  if (isDiscountDecision) {
    if (existing.status !== 'Draft' || existing.approvalStatus !== 'Pending') {
      return { ok: false, error: 'Only Draft quotations with pending discount approval can be reviewed.' };
    }
    const isAdmin =
      actor.roleCategory === 'company_super_admin' ||
      actor.roleCategory === 'company_admin';
    if (!isAdmin && existing.ownerId === actor.id) {
      return { ok: false, error: 'Self-approval is blocked. Another authorized manager must review your discount.' };
    }
    if (approvalStatus === 'Approved') {
      if (nextStatus !== 'Draft') {
        return {
          ok: false,
          error: 'Discount approval must keep the quotation in Draft status before sending.',
        };
      }
      return { ok: true };
    }
    // Discount rejection
    if (nextStatus !== 'Rejected') {
      return { ok: false, error: 'Rejecting a discount must move the quotation to Rejected status.' };
    }
    if (!(rejectionReason ?? '').trim()) {
      return { ok: false, error: 'A rejection reason is required.' };
    }
    return { ok: true };
  }

  // Normal lifecycle transitions
  if (existing.status === nextStatus) {
    return { ok: false, error: `Quotation is already "${existing.status}".` };
  }

  if (existing.status === 'Draft') {
    if (nextStatus === 'Sent') {
      if (existing.approvalStatus === 'Pending') {
        return { ok: false, error: 'Manager discount approval is required before sending this quotation.' };
      }
      if (existing.approvalStatus === 'Rejected') {
        return { ok: false, error: 'Rejected discount quotations cannot be sent. Revise the discount first.' };
      }
      return { ok: true };
    }
    return { ok: false, error: `Invalid transition from Draft to ${nextStatus}.` };
  }

  if (existing.status === 'Sent') {
    if (nextStatus === 'Accepted' || nextStatus === 'Expired') {
      return { ok: true };
    }
    if (nextStatus === 'Rejected') {
      if (!(rejectionReason ?? '').trim()) {
        return { ok: false, error: 'A rejection reason is required.' };
      }
      return { ok: true };
    }
    return { ok: false, error: `Invalid transition from Sent to ${nextStatus}.` };
  }

  return { ok: false, error: `Cannot change quotation status from "${existing.status}" to "${nextStatus}".` };
}
