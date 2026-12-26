import { computeLineTotalInclusive } from '@/services/quotations';
import { StatusTone } from '@/theme';
import { CommercialLineItem, InvoiceRecord, InvoiceStatus, TenantConfig } from '@/types/erp';

export const INVOICE_STATUS_FILTERS: Array<'All' | InvoiceStatus> = [
  'All',
  'Unpaid',
  'Partially Paid',
  'Paid',
  'Overdue',
];

/**
 * Invoice-specific status tone mapping matching Web `InvoicesPage.tsx` (`toneForStatus`),
 * isolated from global `mapStatusToTone` so other modules remain unaffected.
 */
export function getInvoiceStatusTone(status: InvoiceStatus): StatusTone {
  if (status === 'Paid') return 'success';
  if (status === 'Partially Paid') return 'info';
  if (status === 'Overdue') return 'danger';
  return 'warning'; // Unpaid
}

export function computeInvoiceKpis(invoices: InvoiceRecord[]): {
  count: number;
  totalBilled: number;
  totalPaid: number;
  totalOutstanding: number;
} {
  let totalBilled = 0;
  let totalPaid = 0;
  let totalOutstanding = 0;
  for (const inv of invoices) {
    totalBilled += Number.isFinite(inv.grandTotal) ? inv.grandTotal : 0;
    totalPaid += Number.isFinite(inv.paidAmount) ? inv.paidAmount : 0;
    totalOutstanding += Number.isFinite(inv.outstandingAmount) ? inv.outstandingAmount : 0;
  }
  return {
    count: invoices.length,
    totalBilled,
    totalPaid,
    totalOutstanding,
  };
}

export function getInvoiceStatusCounts(
  scopedInvoices: InvoiceRecord[]
): Record<'All' | InvoiceStatus, number> {
  const counts: Record<'All' | InvoiceStatus, number> = {
    All: scopedInvoices.length,
    Unpaid: 0,
    'Partially Paid': 0,
    Paid: 0,
    Overdue: 0,
  };
  for (const inv of scopedInvoices) {
    counts[inv.status] = (counts[inv.status] ?? 0) + 1;
  }
  return counts;
}

export function filterInvoices(
  scopedInvoices: InvoiceRecord[],
  query: string,
  statusFilter: 'All' | InvoiceStatus
): InvoiceRecord[] {
  const q = query.trim().toLowerCase();
  return scopedInvoices.filter((inv) => {
    if (statusFilter !== 'All' && inv.status !== statusFilter) return false;
    if (!q) return true;
    const matchesHeader =
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.customerName.toLowerCase().includes(q) ||
      inv.ownerName.toLowerCase().includes(q) ||
      (inv.orderNumber ?? '').toLowerCase().includes(q);
    if (matchesHeader) return true;
    return (inv.lines ?? []).some(
      (l) =>
        l.sku.toLowerCase().includes(q) ||
        l.productName.toLowerCase().includes(q)
    );
  });
}

export function buildInvoiceShareMessage(
  inv: InvoiceRecord,
  tenant: Pick<TenantConfig, 'name' | 'legalName'> | null | undefined,
  fmt: (amount: number) => string
): string {
  const headerLines = [
    tenant?.name ? tenant.name : null,
    tenant?.legalName ? tenant.legalName : null,
    `${inv.invoiceNumber} — ${inv.customerName}`,
    inv.orderNumber ? `Order: ${inv.orderNumber}` : null,
    inv.ownerName ? `Salesperson: ${inv.ownerName}` : null,
    `Status: ${inv.status}`,
    `Issued: ${inv.issueDate} • Due: ${inv.dueDate}`,
    inv.terms ? `Terms: ${inv.terms}` : null,
  ].filter(Boolean);

  const lineSummary = (inv.lines ?? [])
    .map((l) => {
      const skuPart = l.sku ? ` (${l.sku})` : '';
      const taxPart = typeof l.taxPct === 'number' ? `, Tax ${l.taxPct}%` : '';
      return `- ${l.productName}${skuPart}: ${l.quantity} ${l.unit} × ${fmt(l.unitPrice)} (Disc ${l.discountPct}%${taxPart}) = ${fmt(computeLineTotalInclusive(l))}`;
    })
    .join('\n');

  const totalsLines = [
    `Subtotal: ${fmt(inv.subtotal)}`,
    inv.discountTotal > 0 ? `Discount: -${fmt(inv.discountTotal)}` : `Discount: ${fmt(0)}`,
    `Tax: ${fmt(inv.taxTotal)}`,
    `Grand Total: ${fmt(inv.grandTotal)}`,
    `Paid: ${fmt(inv.paidAmount)}`,
    `Outstanding: ${fmt(inv.outstandingAmount)}`,
  ];

  return [
    headerLines.join('\n'),
    lineSummary ? `\nLine Items:\n${lineSummary}` : null,
    `\n${totalsLines.join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function countOverdueInvoices(invoices: InvoiceRecord[]): number {
  return invoices.filter((inv) => inv.status === 'Overdue').length;
}

export function getInvoiceTenantDisplay(
  tenant: Pick<TenantConfig, 'name' | 'legalName'> | null | undefined
): { businessName: string; legalName: string | null } {
  const name = tenant?.name?.trim() ?? '';
  const legal = tenant?.legalName?.trim() ?? '';
  if (name && legal) {
    if (name.toLowerCase() === legal.toLowerCase()) {
      return { businessName: name, legalName: null };
    }
    return { businessName: name, legalName: legal };
  }
  if (name) return { businessName: name, legalName: null };
  if (legal) return { businessName: legal, legalName: null };
  return { businessName: 'Garments CRM', legalName: null };
}

export function formatInvoiceLineQty(
  line: Pick<CommercialLineItem, 'quantity' | 'unit'>
): string {
  const unit = line.unit?.trim();
  return unit ? `Qty: ${line.quantity} ${unit}` : `Qty: ${line.quantity}`;
}

export function resolveSelectedInvoice(
  scopedInvoices: InvoiceRecord[],
  selectedId: string | null
): InvoiceRecord | null {
  if (!selectedId) return null;
  return scopedInvoices.find((inv) => inv.id === selectedId) ?? null;
}

export function resolveLedgerCustomerSelection(
  paramCustomerId: string | string[] | undefined,
  allowedCustomerIds: ReadonlySet<string>
): string {
  if (typeof paramCustomerId !== 'string') return 'ALL';
  const trimmed = paramCustomerId.trim();
  if (!trimmed) return 'ALL';
  return allowedCustomerIds.has(trimmed) ? trimmed : 'ALL';
}
