import type {
  CommercialLineItem,
  DispatchMode,
  DispatchRecord,
  InvoiceRecord,
  InvoiceStatus,
  PaymentRecord,
  QuotationRecord,
  QuotationStatus,
  SalesOrderRecord,
  SalesOrderStatus,
  SalesTargetAuditEntry,
  SalesTargetRecord,
  SalesTargetStatus,
  TargetBasis,
  TenantTargetSettings,
  TransportDetails,
} from '@/types/erp';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toIsoDate(value?: string | Date | null): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/*                                Sales Targets                               */
/* -------------------------------------------------------------------------- */

export interface BackendTargetSettingsPayload {
  basis: 'CONFIRMED_ORDER' | 'INVOICED' | 'COLLECTED_PAYMENT';
  includeQuotations: boolean;
  quoteApprovalDiscountThreshold?: number;
}

export interface BackendTargetPayload {
  id: string;
  name: string;
  description?: string | null;
  targetType: string;
  measurementBasis: 'CONFIRMED_ORDER' | 'INVOICED' | 'COLLECTED_PAYMENT';
  targetAmount: number;
  targetQuantity?: number | null;
  currency: string;
  periodType: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'CUSTOM';
  periodLabel?: string | null;
  startDate: string;
  endDate: string;
  status:
    | 'DRAFT'
    | 'PENDING_APPROVAL'
    | 'ACTIVE'
    | 'PAUSED'
    | 'COMPLETED'
    | 'REJECTED'
    | 'CANCELLED';
  approvedByUserId?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  approvalNote?: string | null;
  createdByUserId: string;
  createdByName?: string | null;
  achievedAmount: number;
  achievedQuantity?: number;
  remainingAmount?: number;
  achievementPercentage?: number;
  quotationPipelineAmount: number;
  assignments: Array<{
    id: string;
    assignmentScopeType: 'EMPLOYEE' | 'DIRECT_REPORTS' | 'STORE' | 'BRANCH' | 'COMPANY';
    assignedUserId?: string | null;
    assignedUserName?: string | null;
    managerId?: string | null;
    managerName?: string | null;
    branchId?: string | null;
    branchName?: string | null;
    storeId?: string | null;
    storeName?: string | null;
    assignedTargetAmount: number;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    status: string;
  }>;
  revisions: Array<{
    id: string;
    action: string;
    previousStatus?: string | null;
    newStatus?: string | null;
    previousAmount?: number | null;
    newAmount?: number | null;
    previousOwnerId?: string | null;
    newOwnerId?: string | null;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    reason?: string | null;
    changedByUserId: string;
    changedByName: string;
    changedAt: string;
  }>;
}

export function backendTargetBasisToFrontend(
  basis?: BackendTargetSettingsPayload['basis'] | string | null
): TargetBasis {
  if (basis === 'INVOICED') return 'invoiced_value';
  if (basis === 'COLLECTED_PAYMENT') return 'collected_payments';
  return 'confirmed_orders';
}

export function frontendTargetBasisToBackend(
  basis: TargetBasis
): 'CONFIRMED_ORDER' | 'INVOICED' | 'COLLECTED_PAYMENT' {
  if (basis === 'invoiced_value') return 'INVOICED';
  if (basis === 'collected_payments') return 'COLLECTED_PAYMENT';
  return 'CONFIRMED_ORDER';
}

export function backendTargetSettingsToFrontend(
  s?: BackendTargetSettingsPayload | null
): TenantTargetSettings {
  return {
    basis: backendTargetBasisToFrontend(s?.basis),
    includeQuotations: Boolean(s?.includeQuotations),
  };
}

export function backendTargetStatusToFrontend(status: BackendTargetPayload['status'] | string): SalesTargetStatus {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'PENDING_APPROVAL':
      return 'Pending Approval';
    case 'REJECTED':
      return 'Rejected';
    case 'CANCELLED':
      return 'Closed';
    case 'ACTIVE':
    case 'PAUSED':
    case 'COMPLETED':
    default:
      return 'Approved';
  }
}

export function backendTargetToFrontend(t: BackendTargetPayload): SalesTargetRecord {
  const primary = t.assignments[0];
  let entityType: SalesTargetRecord['entityType'] = 'employee';
  let entityId = primary?.assignedUserId || t.createdByUserId;
  let entityName = primary?.assignedUserName || t.name;

  if (primary?.assignmentScopeType === 'DIRECT_REPORTS') {
    entityType = 'direct_reports';
    entityId = primary.managerId || primary.assignedUserId || t.createdByUserId;
    entityName = primary.managerName || primary.assignedUserName || t.name;
  } else if (primary?.assignmentScopeType === 'STORE') {
    entityType = 'store';
    entityId = primary.storeId || primary.branchId || t.id;
    entityName = primary.storeName || primary.branchName || t.name;
  }

  const periodType: SalesTargetRecord['periodType'] =
    t.periodType === 'DAILY' ? 'Daily' : t.periodType === 'YEARLY' ? 'Yearly' : 'Monthly';

  const auditHistory: SalesTargetAuditEntry[] = t.revisions.map((r) => ({
    at: String(r.changedAt),
    by: r.changedByName,
    action: r.action,
    status: r.newStatus ? backendTargetStatusToFrontend(r.newStatus) : undefined,
    effectiveFrom: r.effectiveFrom ?? undefined,
    effectiveTo: r.effectiveTo ?? undefined,
    previousAmount: r.previousAmount ?? undefined,
    newAmount: r.newAmount ?? undefined,
    previousOwnerId: r.previousOwnerId ?? undefined,
    newOwnerId: r.newOwnerId ?? undefined,
    reason: r.reason ?? undefined,
  }));

  const achieved = Number(t.achievedAmount || 0);

  return {
    id: t.id,
    entityType,
    entityId,
    entityName,
    periodType,
    periodLabel: t.periodLabel || toIsoDate(t.startDate).slice(0, 7),
    branchId: primary?.branchId || '',
    storeId: primary?.storeId ?? undefined,
    reportingManagerId: primary?.managerId ?? undefined,
    effectiveFrom: primary?.effectiveFrom || toIsoDate(t.startDate),
    effectiveTo: primary?.effectiveTo || toIsoDate(t.endDate),
    status: backendTargetStatusToFrontend(t.status),
    createdById: t.createdByUserId,
    approvedBy: t.approvedByName ?? undefined,
    approvedAt: t.approvedAt ? String(t.approvedAt) : undefined,
    validationNote: t.approvalNote ?? undefined,
    auditHistory,
    targetAmount: Number(t.targetAmount || 0),
    confirmedOrdersValue: achieved,
    invoicedValue: achieved,
    collectedPaymentsValue: achieved,
    quotationsValue: Number(t.quotationPipelineAmount || 0),
    history: t.revisions.map((r) => ({
      date: toIsoDate(r.changedAt),
      note: r.reason || r.action,
      deltaAmount:
        r.newAmount !== null && r.newAmount !== undefined && r.previousAmount !== null && r.previousAmount !== undefined
          ? round2(r.newAmount - r.previousAmount)
          : 0,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Quotations                                 */
/* -------------------------------------------------------------------------- */

export interface BackendQuotationPayload {
  id: string;
  quotationNumber: string;
  customerId: string;
  customerName: string;
  branchId: string;
  branchName?: string | null;
  warehouseId?: string | null;
  warehouseName?: string | null;
  storeId?: string | null;
  storeName?: string | null;
  createdByUserId: string;
  createdByName?: string | null;
  quotationDate: string;
  validUntil: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  deliveryTimeline?: string | null;
  termsAndConditions?: string | null;
  notes?: string | null;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED';
  approvedByUserId?: string | null;
  approvedByName?: string | null;
  version: number;
  lines: Array<{
    id: string;
    productId: string;
    productName: string;
    productVariantId?: string | null;
    sku?: string | null;
    description?: string | null;
    quantity: number;
    unitPrice: number;
    discountPercentage: number;
    taxRate: number;
  }>;
  createdAt: string;
}

export function backendQuotationStatusToFrontend(
  status: BackendQuotationPayload['status']
): QuotationStatus {
  switch (status) {
    case 'SENT':
      return 'Sent';
    case 'ACCEPTED':
    case 'CONVERTED':
      return 'Accepted';
    case 'REJECTED':
      return 'Rejected';
    case 'EXPIRED':
      return 'Expired';
    case 'DRAFT':
    case 'PENDING_APPROVAL':
    default:
      return 'Draft';
  }
}

export function backendQuotationToFrontend(q: BackendQuotationPayload): QuotationRecord {
  const approvalRequired = q.status === 'PENDING_APPROVAL' || Boolean(q.approvedByUserId);
  const approvalStatus: QuotationRecord['approvalStatus'] =
    q.status === 'PENDING_APPROVAL'
      ? 'Pending'
      : q.approvedByUserId || q.status === 'SENT' || q.status === 'ACCEPTED' || q.status === 'CONVERTED'
        ? approvalRequired
          ? 'Approved'
          : 'Not Required'
        : 'Not Required';

  const lines: CommercialLineItem[] = q.lines.map((l) => ({
    id: l.id,
    productId: l.productId,
    productName: l.productName || l.description || 'Item',
    variantId: l.productVariantId || '',
    sku: l.sku || '',
    unit: 'Pcs',
    quantity: Number(l.quantity),
    unitPrice: Number(l.unitPrice),
    discountPct: Number(l.discountPercentage || 0),
    taxPct: Number(l.taxRate || 0),
  }));

  return {
    id: q.id,
    quoteNumber: q.quotationNumber,
    customerId: q.customerId,
    customerName: q.customerName,
    ownerId: q.createdByUserId,
    ownerName: q.createdByName || 'Sales Rep',
    storeId: q.storeId ?? undefined,
    branchId: q.branchId,
    warehouseId: q.warehouseId || q.storeId || '',
    warehouseName: q.warehouseName || q.storeName || q.branchName || 'Main Warehouse',
    lines,
    subtotal: Number(q.subtotal),
    discountTotal: Number(q.discountAmount),
    taxTotal: Number(q.taxAmount),
    grandTotal: Number(q.totalAmount),
    quoteDate: toIsoDate(q.quotationDate),
    validUntil: toIsoDate(q.validUntil),
    deliveryTimeline: q.deliveryTimeline ?? undefined,
    terms: q.termsAndConditions || '',
    notes: q.notes || '',
    status: backendQuotationStatusToFrontend(q.status),
    approvalRequired: q.status === 'PENDING_APPROVAL' || approvalStatus === 'Pending',
    approvalStatus,
    convertedOrderId: q.status === 'CONVERTED' ? q.id : undefined,
    createdAt: toIsoDate(q.createdAt),
  };
}

/* -------------------------------------------------------------------------- */
/*                                Sales Orders                                */
/* -------------------------------------------------------------------------- */

export interface BackendSalesOrderPayload {
  id: string;
  orderNumber: string;
  quotationId?: string | null;
  quotationNumber?: string | null;
  customerId: string;
  customerName: string;
  branchId: string;
  branchName?: string | null;
  warehouseId?: string | null;
  warehouseName?: string | null;
  storeId?: string | null;
  storeName?: string | null;
  createdByUserId: string;
  createdByName?: string | null;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  paymentTerms?: string | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  status:
    | 'DRAFT'
    | 'PENDING_APPROVAL'
    | 'CONFIRMED'
    | 'PARTIALLY_FULFILLED'
    | 'FULFILLED'
    | 'PROCESSING'
    | 'READY_FOR_DISPATCH'
    | 'PARTIALLY_DISPATCHED'
    | 'DISPATCHED'
    | 'COMPLETED'
    | 'CANCELLED';
  lines: Array<{
    id: string;
    productId: string;
    productName: string;
    productVariantId?: string | null;
    sku?: string | null;
    description?: string | null;
    orderedQuantity: number;
    fulfilledQuantity: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
  }>;
  stockReservations?: Array<{ id: string; status: string }>;
  invoicedId?: string | null;
  invoiceNumber?: string | null;
  invoiceStatus?: string | null;
  createdAt: string;
}

export function backendSalesOrderStatusToFrontend(
  status: BackendSalesOrderPayload['status']
): SalesOrderStatus {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'PENDING_APPROVAL':
      return 'Pending Approval';
    case 'CONFIRMED':
    case 'PROCESSING':
    case 'PARTIALLY_FULFILLED':
    case 'READY_FOR_DISPATCH':
    case 'PARTIALLY_DISPATCHED':
    case 'FULFILLED':
    case 'DISPATCHED':
    case 'COMPLETED':
      return 'Confirmed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return 'Draft';
  }
}

export function backendSalesOrderToFrontend(o: BackendSalesOrderPayload): SalesOrderRecord {
  const lines: CommercialLineItem[] = o.lines.map((l) => {
    const gross = Number(l.orderedQuantity) * Number(l.unitPrice);
    const discPct = gross > 0 ? round2((Number(l.discountAmount || 0) / gross) * 100) : 0;
    const net = Math.max(0, gross - Number(l.discountAmount || 0));
    const taxPct = net > 0 ? round2((Number(l.taxAmount || 0) / net) * 100) : 0;
    return {
      id: l.id,
      productId: l.productId,
      productName: l.productName || l.description || 'Item',
      variantId: l.productVariantId || '',
      sku: l.sku || '',
      unit: 'Pcs',
      quantity: Number(l.orderedQuantity),
      unitPrice: Number(l.unitPrice),
      discountPct: discPct,
      taxPct,
      dispatchedQty: Number(l.fulfilledQuantity || 0),
    };
  });

  const hasActiveRes = (o.stockReservations || []).some((r) => r.status === 'ACTIVE');

  return {
    id: o.id,
    orderNumber: o.orderNumber,
    source: o.quotationId ? 'Quotation' : 'Direct',
    quotationId: o.quotationId ?? undefined,
    quotationNumber: o.quotationNumber ?? undefined,
    customerId: o.customerId,
    customerName: o.customerName,
    ownerId: o.createdByUserId,
    ownerName: o.createdByName || 'Sales Rep',
    storeId: o.storeId ?? undefined,
    branchId: o.branchId,
    warehouseId: o.warehouseId || o.storeId || '',
    warehouseName: o.warehouseName || o.storeName || o.branchName || 'Main Warehouse',
    lines,
    subtotal: Number(o.subtotal),
    discountTotal: Number(o.discountAmount),
    taxTotal: Number(o.taxAmount),
    grandTotal: Number(o.totalAmount),
    paymentTerms: o.paymentTerms || 'Net 15 Days',
    deliveryDate: o.expectedDeliveryDate ? toIsoDate(o.expectedDeliveryDate) : toIsoDate(o.orderDate),
    status: backendSalesOrderStatusToFrontend(o.status),
    invoicedId: o.invoicedId ?? undefined,
    stockReserved:
      hasActiveRes ||
      o.status === 'CONFIRMED' ||
      o.status === 'PROCESSING' ||
      o.status === 'READY_FOR_DISPATCH' ||
      o.status === 'PARTIALLY_DISPATCHED' ||
      o.status === 'DISPATCHED' ||
      o.status === 'COMPLETED',
    createdAt: toIsoDate(o.createdAt),
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Dispatches                                 */
/* -------------------------------------------------------------------------- */

export interface BackendDispatchPayload {
  id: string;
  dispatchNumber: string;
  salesOrderId: string;
  orderNumber: string;
  customerName: string;
  warehouseId?: string | null;
  warehouseName?: string | null;
  storeId?: string | null;
  storeName?: string | null;
  dispatchMode?: string | null;
  customDispatchMode?: string | null;
  carrier?: string | null;
  trackingReference?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  deliveryAddress?: unknown;
  isPartial: boolean;
  status: string;
  dispatchedByName?: string | null;
  dispatchDate: string;
  receivedAt?: string | null;
  remarks?: string | null;
  lines: Array<{
    productVariantId: string;
    sku: string;
    variantName?: string | null;
    dispatchedQuantity: number;
    receivedQuantity?: number;
  }>;
  createdAt?: string;
}

function backendDispatchModeToFrontend(mode?: string | null): DispatchMode {
  switch (mode) {
    case 'OWN_FLEET':
      return 'Own Fleet';
    case 'TRANSPORT_LORRY':
      return 'Transport / Lorry';
    case 'OTHER':
      return 'Other';
    case 'COURIER_PARCEL':
    default:
      return 'Courier / Parcel';
  }
}

export function backendDispatchToFrontend(d: BackendDispatchPayload): DispatchRecord {
  const mode = backendDispatchModeToFrontend(d.dispatchMode);
  const transport: TransportDetails | undefined =
    d.dispatchMode || d.carrier || d.trackingReference || d.driverName || d.driverPhone
      ? {
          dispatchMode: mode,
          customDispatchMode: d.customDispatchMode ?? undefined,
          carrierName: d.carrier || '',
          trackingOrVehicleRef: d.trackingReference || '',
          driverName: d.driverName ?? undefined,
          driverPhone: d.driverPhone ?? undefined,
          driverContact: d.driverPhone ?? undefined,
          dispatchNotes: d.remarks ?? undefined,
        }
      : undefined;

  return {
    id: d.id,
    dispatchNumber: d.dispatchNumber,
    orderId: d.salesOrderId,
    orderNumber: d.orderNumber,
    customerName: d.customerName,
    warehouseId: d.warehouseId || d.storeId || '',
    warehouseName: d.warehouseName || d.storeName || 'Main Warehouse',
    items: (d.lines || []).map((item) => ({
      variantId: item.productVariantId,
      sku: item.sku,
      productName: item.variantName || item.sku,
      dispatchedQty: Number(item.dispatchedQuantity),
    })),
    deliveryReference: d.trackingReference || 'N/A',
    carrier: d.carrier || 'Standard Courier',
    transport,
    isPartial: d.isPartial,
    dispatchedBy: d.dispatchedByName || 'Warehouse Ops',
    dispatchedAt: toIsoDate(d.dispatchDate || d.createdAt),
    deliveryStatus: d.status === 'DELIVERED' ? 'Delivered' : 'Dispatched',
    deliveredAt: d.receivedAt ? toIsoDate(d.receivedAt) : undefined,
    podRemarks: d.remarks ?? undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                                  Invoices                                  */
/* -------------------------------------------------------------------------- */

export interface BackendInvoicePayload {
  id: string;
  invoiceNumber: string;
  salesOrderId?: string | null;
  orderNumber?: string | null;
  customerId: string;
  customerName: string;
  branchId: string;
  storeId?: string | null;
  createdByUserId: string;
  createdByName?: string | null;
  issueDate: string;
  dueDate: string;
  paymentTerms?: string | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceAmount: number;
  status: 'DRAFT' | 'UNPAID' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED' | 'VOID';
  lines: Array<{
    id: string;
    productId: string;
    productName?: string | null;
    productVariantId?: string | null;
    sku?: string | null;
    description: string;
    quantity: number;
    unitPrice: number;
    discountPercentage: number;
    taxRate: number;
  }>;
}

export function backendInvoiceStatusToFrontend(
  status: BackendInvoicePayload['status'],
  dueDate: string,
  balanceAmount: number
): InvoiceStatus {
  if (status === 'PAID' || balanceAmount <= 0) return 'Paid';
  if (status === 'PARTIALLY_PAID') return 'Partially Paid';
  if (status === 'OVERDUE' || dueDate < new Date().toISOString().slice(0, 10)) return 'Overdue';
  return 'Unpaid';
}

export function backendInvoiceToFrontend(inv: BackendInvoicePayload): InvoiceRecord {
  const dueDate = toIsoDate(inv.dueDate);
  const balance = Number(inv.balanceAmount);
  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    orderId: inv.salesOrderId ?? undefined,
    orderNumber: inv.orderNumber ?? undefined,
    customerId: inv.customerId,
    customerName: inv.customerName,
    ownerId: inv.createdByUserId,
    ownerName: inv.createdByName || 'Billing Ops',
    storeId: inv.storeId ?? undefined,
    branchId: inv.branchId,
    lines: inv.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productName: l.productName || l.description,
      variantId: l.productVariantId || '',
      sku: l.sku || '',
      unit: 'Pcs',
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      discountPct: Number(l.discountPercentage || 0),
      taxPct: Number(l.taxRate || 0),
    })),
    subtotal: Number(inv.subtotal),
    discountTotal: Number(inv.discountAmount),
    taxTotal: Number(inv.taxAmount),
    grandTotal: Number(inv.totalAmount),
    paidAmount: Number(inv.amountPaid),
    outstandingAmount: balance,
    issueDate: toIsoDate(inv.issueDate),
    dueDate,
    terms: inv.paymentTerms || 'Due on Receipt',
    status: backendInvoiceStatusToFrontend(inv.status, dueDate, balance),
  };
}

/* -------------------------------------------------------------------------- */
/*                                  Payments                                  */
/* -------------------------------------------------------------------------- */

export interface BackendPaymentPayload {
  id: string;
  paymentNumber: string;
  customerId: string;
  customerName: string;
  storeId?: string | null;
  paymentDate: string;
  amount: number;
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'UPI' | 'CHEQUE' | 'STORE_CREDIT' | 'OTHER';
  transactionReference?: string | null;
  remarks?: string | null;
  recordedByUserId: string;
  recordedByName?: string | null;
  allocations: Array<{
    invoiceId: string;
    invoiceNumber: string;
    allocatedAmount: number;
  }>;
}

export function backendPaymentMethodToFrontend(
  method: BackendPaymentPayload['paymentMethod']
): PaymentRecord['method'] {
  switch (method) {
    case 'CARD':
      return 'Card';
    case 'UPI':
      return 'UPI';
    case 'CASH':
      return 'Cash';
    case 'CHEQUE':
      return 'Cheque';
    case 'BANK_TRANSFER':
    default:
      return 'Bank Transfer';
  }
}

export function frontendPaymentMethodToBackend(
  method: PaymentRecord['method']
): 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'UPI' | 'CHEQUE' {
  switch (method) {
    case 'Card':
      return 'CARD';
    case 'UPI':
      return 'UPI';
    case 'Cash':
      return 'CASH';
    case 'Cheque':
      return 'CHEQUE';
    case 'Bank Transfer':
    default:
      return 'BANK_TRANSFER';
  }
}

export function backendPaymentToFrontend(p: BackendPaymentPayload): PaymentRecord {
  return {
    id: p.id,
    paymentNumber: p.paymentNumber,
    customerId: p.customerId,
    customerName: p.customerName,
    amount: Number(p.amount),
    date: toIsoDate(p.paymentDate),
    method: backendPaymentMethodToFrontend(p.paymentMethod),
    reference: p.transactionReference || p.paymentNumber,
    notes: p.remarks || '',
    allocations: p.allocations.map((a) => ({
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber,
      allocatedAmount: Number(a.allocatedAmount),
    })),
    recordedBy: p.recordedByName || 'Accounts Team',
    ownerId: p.recordedByUserId,
    storeId: p.storeId ?? undefined,
  };
}
