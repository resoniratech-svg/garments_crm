import type {
  CommercialLineItem,
  CreditNoteRecord,
  DailyClosingRecord,
  PosPaymentMethod,
  PosSaleRecord,
  ReturnExchangeRecord,
  ReturnResolution,
  ReturnStatus,
} from '@/types/erp';

function toIsoDate(value?: string | Date | null): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/*                                 POS Sales                                  */
/* -------------------------------------------------------------------------- */

export interface BackendStoreSalePayload {
  id: string;
  saleNumber: string;
  storeId: string;
  storeName: string;
  customerId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  employeeId: string;
  employeeName: string;
  saleDate: string;
  date?: string;
  subtotal: number;
  orderDiscountPct?: number;
  discountAmount: number;
  taxAmount: number;
  storeCreditApplied: number;
  totalAmount: number;
  paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'UPI' | 'CHEQUE' | 'STORE_CREDIT' | 'OTHER' | null;
  status: 'DRAFT' | 'COMPLETED' | 'PARTIALLY_RETURNED' | 'VOID' | 'RETURNED';
  lines: Array<{
    id: string;
    productId: string;
    productName: string;
    unit?: string | null;
    productVariantId: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    discountPct: number;
    taxPct: number;
  }>;
}

export function backendPosPaymentMethodToFrontend(
  method?: BackendStoreSalePayload['paymentMethod']
): PosPaymentMethod {
  switch (method) {
    case 'CASH':
      return 'Cash';
    case 'UPI':
      return 'UPI';
    case 'BANK_TRANSFER':
      return 'Bank Transfer';
    case 'STORE_CREDIT':
      return 'Store Credit';
    case 'CARD':
    default:
      return 'Card';
  }
}

export function frontendPosPaymentMethodToBackend(
  method: PosPaymentMethod
): 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'UPI' | 'STORE_CREDIT' {
  switch (method) {
    case 'Cash':
      return 'CASH';
    case 'UPI':
      return 'UPI';
    case 'Bank Transfer':
      return 'BANK_TRANSFER';
    case 'Store Credit':
      return 'STORE_CREDIT';
    case 'Card':
    default:
      return 'CARD';
  }
}

export function backendStoreSaleToFrontend(s: BackendStoreSalePayload): PosSaleRecord {
  const lines: CommercialLineItem[] = (s.lines || []).map((l) => ({
    id: l.id,
    productId: l.productId,
    productName: l.productName,
    variantId: l.productVariantId,
    sku: l.sku,
    unit: l.unit || 'Pcs',
    quantity: Number(l.quantity),
    unitPrice: Number(l.unitPrice),
    discountPct: Number(l.discountPct || 0),
    taxPct: Number(l.taxPct || 0),
  }));

  const status: PosSaleRecord['status'] =
    s.status === 'RETURNED'
      ? 'Returned'
      : s.status === 'PARTIALLY_RETURNED'
        ? 'Partially Returned'
        : s.status === 'DRAFT'
          ? 'Draft'
          : 'Completed';

  const dateIso = s.date || toIsoDate(s.saleDate);
  const dt = new Date(s.saleDate);
  const timeFormatted = Number.isNaN(dt.getTime())
    ? dateIso
    : `${dateIso} ${dt.toISOString().slice(11, 16)}`;

  return {
    id: s.id,
    billNumber: s.saleNumber,
    storeId: s.storeId,
    storeName: s.storeName,
    cashierId: s.employeeId,
    cashierName: s.employeeName,
    customerId: s.customerId ?? undefined,
    customerName: s.customerName,
    customerPhone: s.customerPhone ?? undefined,
    lines,
    subtotal: Number(s.subtotal),
    discountTotal: Number(s.discountAmount),
    taxTotal: Number(s.taxAmount),
    storeCreditApplied: Number(s.storeCreditApplied || 0),
    grandTotal: Number(s.totalAmount),
    paymentMethod: backendPosPaymentMethodToFrontend(s.paymentMethod),
    timestamp: timeFormatted,
    date: dateIso,
    status,
  };
}

/* -------------------------------------------------------------------------- */
/*                          Returns & Credit Notes                            */
/* -------------------------------------------------------------------------- */

export interface BackendReturnPayload {
  id: string;
  returnNumber: string;
  sourceBillNumber: string;
  storeSaleId?: string | null;
  customerId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  variantId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
  lines?: Array<{
    id: string;
    storeSaleLineId?: string | null;
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    refundAmount: number;
  }>;
  exchanges?: Array<{
    id: string;
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
  returnReason: string;
  resolution: 'REFUND' | 'STORE_CREDIT' | 'EXCHANGE';
  exchangeVariantId?: string | null;
  exchangeSku?: string | null;
  exchangeProductName?: string | null;
  inspectionOutcome?: 'ACCEPTED_FOR_RESTOCK' | 'DAMAGED_NON_SELLABLE' | 'REJECTED' | null;
  inspectionNotes?: string | null;
  inspectedByName?: string | null;
  approvedByName?: string | null;
  creditNoteNumber?: string | null;
  stockRestored: boolean;
  status: 'REQUESTED' | 'APPROVED' | 'INSPECTED' | 'COMPLETED' | 'REJECTED' | 'CANCELLED';
  returnDate: string;
  approvedAt?: string | null;
}

export interface BackendCreditNotePayload {
  id: string;
  creditNoteNumber: string;
  returnNumber: string;
  customerId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  amount: number;
  resolution: 'REFUND' | 'STORE_CREDIT' | 'EXCHANGE';
  issuedAt: string;
  issuedBy: string;
}

export function backendReturnResolutionToFrontend(
  res: BackendReturnPayload['resolution']
): ReturnResolution {
  if (res === 'REFUND') return 'Refund';
  if (res === 'EXCHANGE') return 'Exchange';
  return 'Store Credit';
}

export function frontendReturnResolutionToBackend(
  res: ReturnResolution
): 'REFUND' | 'STORE_CREDIT' | 'EXCHANGE' {
  if (res === 'Refund') return 'REFUND';
  if (res === 'Exchange') return 'EXCHANGE';
  return 'STORE_CREDIT';
}

export function backendReturnToFrontend(r: BackendReturnPayload): ReturnExchangeRecord {
  let status: ReturnStatus = 'Pending Inspection';
  if (r.status === 'COMPLETED' || r.status === 'APPROVED') status = 'Approved & Settled';
  else if (r.status === 'REJECTED' || r.status === 'CANCELLED') status = 'Rejected';
  else if (r.status === 'INSPECTED') {
    status =
      r.inspectionOutcome === 'DAMAGED_NON_SELLABLE'
        ? 'Inspected - Damaged'
        : 'Inspected - Accepted';
  }

  const outcomeLabel: ReturnExchangeRecord['inspectionOutcome'] =
    r.inspectionOutcome === 'ACCEPTED_FOR_RESTOCK'
      ? 'Accepted for Restock'
      : r.inspectionOutcome === 'DAMAGED_NON_SELLABLE'
        ? 'Damaged / Non-Sellable'
        : r.inspectionOutcome === 'REJECTED'
          ? 'Rejected'
          : undefined;

  return {
    id: r.id,
    returnNumber: r.returnNumber,
    sourceBillNumber: r.sourceBillNumber,
    sourceSaleId: r.storeSaleId ?? undefined,
    customerId: r.customerId ?? undefined,
    customerName: r.customerName,
    customerPhone: r.customerPhone ?? undefined,
    variantId: r.variantId,
    sku: r.sku,
    productName: r.productName,
    quantity: Number(r.quantity),
    unitPrice: Number(r.unitPrice),
    refundAmount: Number(r.refundAmount),
    lines: (r.lines ?? []).map((l) => ({
      id: l.id,
      storeSaleLineId: l.storeSaleLineId,
      variantId: l.variantId,
      sku: l.sku,
      productName: l.productName,
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      refundAmount: Number(l.refundAmount),
    })),
    exchanges: (r.exchanges ?? []).map((ex) => ({
      id: ex.id,
      variantId: ex.variantId,
      sku: ex.sku,
      productName: ex.productName,
      quantity: Number(ex.quantity),
      unitPrice: Number(ex.unitPrice),
    })),
    reason: r.returnReason,
    resolution: backendReturnResolutionToFrontend(r.resolution),
    exchangeVariantId: r.exchangeVariantId ?? undefined,
    exchangeSku: r.exchangeSku ?? undefined,
    exchangeProductName: r.exchangeProductName ?? undefined,
    inspectionOutcome: outcomeLabel,
    inspectionNotes: r.inspectionNotes ?? undefined,
    inspectedBy: r.inspectedByName ?? undefined,
    approvedBy: r.approvedByName ?? undefined,
    creditNoteNumber: r.creditNoteNumber ?? undefined,
    stockRestored: r.stockRestored,
    status,
    createdAt: toIsoDate(r.returnDate),
    approvedDate: r.approvedAt ? toIsoDate(r.approvedAt) : undefined,
  };
}

export function backendCreditNoteToFrontend(cn: BackendCreditNotePayload): CreditNoteRecord {
  return {
    id: cn.id,
    creditNoteNumber: cn.creditNoteNumber,
    returnNumber: cn.returnNumber,
    customerId: cn.customerId ?? undefined,
    customerName: cn.customerName,
    customerPhone: cn.customerPhone ?? undefined,
    amount: Number(cn.amount),
    resolution: backendReturnResolutionToFrontend(cn.resolution),
    issuedAt: toIsoDate(cn.issuedAt),
    issuedBy: cn.issuedBy,
  };
}

/* -------------------------------------------------------------------------- */
/*                               Daily Closings                               */
/* -------------------------------------------------------------------------- */

export interface BackendDailyClosingPayload {
  id: string;
  closingNumber: string;
  storeId: string;
  storeName: string;
  date: string;
  cashierName: string;
  transactionsCount: number;
  cashTotal: number;
  cardTotal: number;
  upiTotal: number;
  otherTotal: number;
  grossSales: number;
  refundsTotal: number;
  openingFloat: number;
  expectedCash: number;
  countedCash: number;
  variance: number;
  notes: string;
  status: 'OPEN' | 'SUBMITTED' | 'APPROVED' | 'CLOSED' | 'RECONCILED';
  closedAt: string;
}

export interface BackendDailySummaryPayload {
  storeId: string;
  storeName: string;
  date: string;
  transactionsCount: number;
  cashTotal: number;
  cardTotal: number;
  upiTotal: number;
  otherTotal: number;
  grossSales: number;
  totalRefunds: number;
}

export function backendClosingToFrontend(c: BackendDailyClosingPayload): DailyClosingRecord {
  const dt = new Date(c.closedAt);
  const closedDisplay = Number.isNaN(dt.getTime())
    ? toIsoDate(c.closedAt)
    : dt.toISOString().slice(11, 16);

  return {
    id: c.id,
    closingNumber: c.closingNumber,
    storeId: c.storeId,
    storeName: c.storeName,
    date: toIsoDate(c.date),
    cashierName: c.cashierName,
    transactionsCount: c.transactionsCount,
    cashTotal: Number(c.cashTotal),
    cardTotal: Number(c.cardTotal),
    upiTotal: Number(c.upiTotal),
    otherTotal: Number(c.otherTotal),
    grossSales: Number(c.grossSales),
    refundsTotal: Number(c.refundsTotal),
    openingFloat: Number(c.openingFloat),
    expectedCash: Number(c.expectedCash),
    countedCash: Number(c.countedCash),
    variance: Number(c.variance),
    notes: c.notes || '',
    status: c.status === 'APPROVED' || c.status === 'CLOSED' ? 'Approved' : 'Submitted',
    closedAt: closedDisplay,
  };
}
