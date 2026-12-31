import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Eye,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { getTenantTodayDate } from '@/utils/date';
import { apiRequest } from '@/services/apiClient';
import {
  BackendSalesOrderPayload,
  backendSalesOrderToFrontend,
} from '@/services/salesBillingMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import {
  BackendProductPayload,
  backendProductToFrontend,
  BackendStockBalancePayload,
  backendBalanceToFrontend,
  resolveLocationIds,
} from '@/services/catalogInventoryMapper';
import {
  BackendStorePayload,
  backendStoreToOrgStore,
  BackendWarehousePayload,
  backendWarehouseToOrgWarehouse,
} from '@/services/rbacMapper';
import {
  CommercialLineItem,
  CustomerRecord,
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  SalesOrderRecord,
  SalesOrderStatus,
  StockBalanceRecord,
} from '@/types/erp';
import { LineItemsEditor } from '@/components/sales/LineItemsEditor';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  SearchableSelect,
  StatusPill,
} from '@/components/ui/primitives';

export const SalesOrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, hasCapability, scopeOf, directReportIds } = usePermissions();
  const canViewOrders = can('sales_orders', 'view');

  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | SalesOrderStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [viewingOrder, setViewingOrder] = useState<SalesOrderRecord | null>(null);
  const [reservationError, setReservationError] = useState<string | null>(null);
  const [directOpen, setDirectOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reorderSourceNumber, setReorderSourceNumber] = useState<string | null>(null);
  const [reorderWarnings, setReorderWarnings] = useState<string[]>([]);

  const tenantToday = getTenantTodayDate(tenant?.timezone);
  const addDaysIso = (baseIso: string, days: number) => {
    const dt = new Date(`${baseIso}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };
  const computeDueDateFromTerms = (terms: string) => {
    const match = terms.match(/(\d+)/);
    const days = /receipt|immediate|cod/i.test(terms)
      ? 0
      : match
      ? Number(match[1])
      : 30;
    return addDaysIso(tenantToday, days);
  };

  const [custId, setCustId] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [whId, setWhId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => addDaysIso(tenantToday, 4));
  const [paymentTerms, setPaymentTerms] = useState('Net 30 Days');
  const [initialStatus, setInitialStatus] = useState<'Draft' | 'Confirmed'>('Draft');
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [lines, setLines] = useState<CommercialLineItem[]>([]);

  const orderScope = scopeOf('sales_orders');
  const scopedOrders = useMemo(() => {
    if (!user || !orderScope) return [];
    if (user.roleCategory === 'company_super_admin' || orderScope === 'company') return orders;
    if (orderScope === 'branch' || orderScope === 'warehouse') {
      return user.branchId
        ? orders.filter((o) => !o.branchId || o.branchId === user.branchId)
        : orders;
    }
    if (orderScope === 'store') {
      const allowedStores =
        user.authorizedStoreIds && user.authorizedStoreIds.length > 0
          ? user.authorizedStoreIds
          : user.defaultStoreId
          ? [user.defaultStoreId]
          : [];
      return orders.filter(
        (o) => o.ownerId === user.id || (o.storeId && allowedStores.includes(o.storeId))
      );
    }
    if (orderScope === 'direct_reports') {
      return orders.filter(
        (o) => o.ownerId === user.id || directReportIds.includes(o.ownerId)
      );
    }
    return orders.filter((o) => o.ownerId === user.id);
  }, [orders, user, orderScope, directReportIds]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (warehouseFilter !== 'all' && o.warehouseId !== warehouseFilter) return false;
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !(o.quotationNumber ?? '').toLowerCase().includes(q) &&
        !o.customerName.toLowerCase().includes(q) &&
        !o.ownerName.toLowerCase().includes(q) &&
        !o.lines.some((l) => l.sku.toLowerCase().includes(q) || l.productName.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [scopedOrders, statusFilter, warehouseFilter, searchQuery]);

  if (!tenant) return null;

  if (!can('sales_orders', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Sales Orders' }]} title="Sales Orders" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Sales Orders Restricted" description="Your role does not permit viewing sales orders." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const canCreate = can('sales_orders', 'create');
  const canApprove = can('sales_orders', 'approve') || hasCapability('approveTransactions');

  const openDirectOrder = () => {
    const firstProd = products[0];
    const firstVar = firstProd?.variants[0];
    const firstCust = customers[0];
    setCustId(firstCust?.id ?? '');
    setCustAddress([firstCust?.address, firstCust?.city].filter(Boolean).join(', '));
    setWhId(
      user?.roleCategory === 'store_sales_executive'
        ? user.defaultStoreId || stores[0]?.id || warehouses[0]?.id || ''
        : warehouses[0]?.id ?? ''
    );
    setDeliveryDate(addDaysIso(tenantToday, 4));
    setPaymentTerms('Net 30 Days');
    setInitialStatus('Draft');
    setSubmitForApproval(false);
    setLines(
      firstProd && firstVar
        ? [
            {
              id: `dl-${Date.now()}`,
              productId: firstProd.id,
              productName: firstProd.name,
              variantId: firstVar.id,
              sku: firstVar.sku,
              unit: firstProd.unit,
              quantity: 5,
              unitPrice: firstVar.sellingPrice,
              discountPct: 0,
              taxPct: firstProd.taxPercent,
            },
          ]
        : []
    );
    setDirectOpen(true);
    setFormError(null);
    setReorderSourceNumber(null);
    setReorderWarnings([]);
  };

  const loadData = useCallback(async () => {
    if (!canViewOrders) return;
    try {
      const [oRes, cRes, pRes, wRes, sRes, bRes] = await Promise.allSettled([
        apiRequest<{ items: BackendSalesOrderPayload[] }>('/sales-orders?pageSize=100'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<BackendWarehousePayload[] | { items?: BackendWarehousePayload[] }>('/warehouses?pageSize=100'),
        apiRequest<BackendStorePayload[] | { items?: BackendStorePayload[] }>('/stores?pageSize=100'),
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100'),
      ]);
      if (oRes.status === 'fulfilled') {
        setOrders((oRes.value.items ?? []).map(backendSalesOrderToFrontend));
      }
      if (cRes.status === 'fulfilled') {
        setCustomers((cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
      }
      if (pRes.status === 'fulfilled') {
        setProducts((pRes.value.items ?? []).map((p: BackendProductPayload) => backendProductToFrontend(p)));
      }
      if (wRes.status === 'fulfilled') {
        const list = Array.isArray(wRes.value) ? wRes.value : (wRes.value.items ?? []);
        setWarehouses(list.map(backendWarehouseToOrgWarehouse));
      }
      if (sRes.status === 'fulfilled') {
        const list = Array.isArray(sRes.value) ? sRes.value : (sRes.value.items ?? []);
        setStores(list.map(backendStoreToOrgStore));
      }
      if (bRes.status === 'fulfilled') {
        setBalances((bRes.value.items ?? []).map(backendBalanceToFrontend));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load sales orders',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewOrders, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openReorderFromOrder = (o: SalesOrderRecord) => {
    const cust = customers.find((c) => c.id === o.customerId);
    const warnings: string[] = [];
    const refreshedLines: CommercialLineItem[] = o.lines.map((l, idx) => {
      const prod = products.find((p) => p.id === l.productId);
      const variant = prod?.variants.find((v) => v.id === l.variantId);
      const liveUnitPrice = variant?.sellingPrice ?? l.unitPrice;
      const liveTaxPct = prod?.taxPercent ?? l.taxPct;
      if (variant && variant.sellingPrice !== l.unitPrice) {
        warnings.push(
          `${l.sku}: price updated to ${fmt(liveUnitPrice)} (was ${fmt(l.unitPrice)})`
        );
      }
      return {
        id: `ro-${Date.now()}-${idx}`,
        productId: l.productId,
        productName: prod?.name ?? l.productName,
        variantId: l.variantId,
        sku: variant?.sku ?? l.sku,
        unit: prod?.unit ?? l.unit,
        quantity: l.quantity,
        unitPrice: liveUnitPrice,
        discountPct: 0,
        taxPct: liveTaxPct,
      };
    });

    const hasShortfall = refreshedLines.some((l) => {
      const bal = balances.find(
        (b) => b.variantId === l.variantId && b.warehouseId === o.warehouseId
      );
      return (bal ? computeAvailableStock(bal) : 0) < l.quantity;
    });

    setCustId(o.customerId);
    setCustAddress(
      cust
        ? [cust.address, cust.city].filter(Boolean).join(', ')
        : o.customerAddress ?? ''
    );
    setWhId(o.warehouseId);
    setDeliveryDate(addDaysIso(tenantToday, 4));
    setPaymentTerms(o.paymentTerms || 'Net 30 Days');
    setInitialStatus('Draft');
    setSubmitForApproval(false);
    setLines(refreshedLines);
    setFormError(null);
    setReorderSourceNumber(o.orderNumber);
    setReorderWarnings(warnings);
    setViewingOrder(null);
    setDirectOpen(true);
    addToast({
      title: `Repeating ${o.orderNumber}`,
      description: hasShortfall
        ? 'Insufficient stock in the selected warehouse. Switch location or adjust quantities.'
        : 'Live catalogue prices and warehouse stock checked.',
      tone: hasShortfall || warnings.length > 0 ? 'warning' : 'info',
    });
  };

  const allOrderLocations = useMemo(
    () => [
      ...warehouses.map((w) => ({ id: w.id, name: w.name })),
      ...stores.map((s) => ({ id: s.id, name: s.name })),
    ],
    [warehouses, stores]
  );

  const selectedWhName =
    allOrderLocations.find((l) => l.id === whId)?.name ?? 'selected warehouse';

  const lineStockIssues = useMemo(() => {
    if (!whId || lines.length === 0) return [];
    return lines
      .map((l) => {
        const bal = balances.find(
          (b) => b.variantId === l.variantId && b.warehouseId === whId
        );
        const avail = bal ? computeAvailableStock(bal) : 0;
        if (l.quantity > avail) {
          return `${l.sku}: requested ${l.quantity}, only ${avail} available in ${selectedWhName}`;
        }
        return null;
      })
      .filter((msg): msg is string => Boolean(msg));
  }, [balances, lines, whId, selectedWhName]);

  const alternateFulfillableLocation = useMemo(() => {
    if (lineStockIssues.length === 0 || lines.length === 0) return null;
    return (
      allOrderLocations.find(
        (loc) =>
          loc.id !== whId &&
          lines.every((l) => {
            const bal = balances.find(
              (b) => b.variantId === l.variantId && b.warehouseId === loc.id
            );
            return (bal ? computeAvailableStock(bal) : 0) >= l.quantity;
          })
      ) ?? null
    );
  }, [allOrderLocations, balances, lineStockIssues.length, lines, whId]);

  const handleCreateDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custId) {
      setFormError('Select a customer before creating the order.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one product line item before creating the order.');
      return;
    }
    if (lineStockIssues.length > 0) {
      setFormError(
        `Cannot place order: ${lineStockIssues[0]}. Switch to a warehouse with stock, reduce quantity, or restock in Inventory.`
      );
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const loc = resolveLocationIds(whId, warehouses, stores);
      const mappedLines = lines.map((l) => {
        const gross = Math.round((l.quantity * l.unitPrice + Number.EPSILON) * 100) / 100;
        const discAmt =
          Math.round(((gross * (l.discountPct || 0)) / 100 + Number.EPSILON) * 100) / 100;
        const taxAmt =
          Math.round((((gross - discAmt) * (l.taxPct || 0)) / 100 + Number.EPSILON) * 100) / 100;
        return {
          productId: l.productId,
          productVariantId: l.variantId,
          description: l.productName,
          orderedQuantity: l.quantity,
          unitPrice: l.unitPrice,
          discountAmount: discAmt,
          taxAmount: taxAmt,
        };
      });
      await apiRequest<BackendSalesOrderPayload>('/sales-orders', {
        method: 'POST',
        body: {
          customerId: custId,
          warehouseId: loc.warehouseId,
          storeId: loc.storeId,
          expectedDeliveryDate: deliveryDate || undefined,
          paymentTerms: paymentTerms.trim() || undefined,
          confirmImmediately: !submitForApproval && initialStatus === 'Confirmed',
          lines: mappedLines,
        },
      });
      addToast({ title: 'Sales order created', tone: 'success' });
      setDirectOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create sales order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (order: SalesOrderRecord) => {
    setReservationError(null);
    try {
      if (order.status === 'Pending Approval') {
        await apiRequest(`/sales-orders/${order.id}/review`, {
          method: 'POST',
          body: { decision: 'APPROVED' },
        });
      } else {
        await apiRequest(`/sales-orders/${order.id}/confirm`, {
          method: 'POST',
        });
      }
      addToast({
        title: `${order.orderNumber} confirmed`,
        description: 'Inventory reserved for fulfilment.',
        tone: 'success',
      });
      await loadData();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Insufficient available stock to confirm order.';
      setReservationError(msg);
      addToast({
        title: 'Stock reservation blocked',
        description: msg,
        tone: 'error',
      });
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      await apiRequest(`/sales-orders/${orderId}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled from Sales Orders view' },
      });
      addToast({ title: 'Sales order cancelled', tone: 'info' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Cancel failed',
        description: err instanceof Error ? err.message : 'Unable to cancel sales order',
        tone: 'error',
      });
    }
  };

  const handleCreateInvoice = async (o: SalesOrderRecord) => {
    try {
      await apiRequest('/invoices', {
        method: 'POST',
        body: {
          salesOrderId: o.id,
          dueDate: computeDueDateFromTerms(o.paymentTerms),
          paymentTerms: o.paymentTerms,
        },
      });
      addToast({ title: `Invoice created for ${o.orderNumber}`, tone: 'success' });
      navigate('/invoices');
    } catch (err) {
      addToast({
        title: 'Invoice generation failed',
        description: err instanceof Error ? err.message : 'Unable to create invoice',
        tone: 'error',
      });
    }
  };

  const toneForStatus = (st: SalesOrderStatus) => {
    if (st === 'Completed' || st === 'Dispatched') return 'success';
    if (st === 'Confirmed' || st === 'Processing' || st === 'Ready for Dispatch') return 'info';
    if (st === 'Cancelled') return 'danger';
    return 'warning';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales Management' }, { label: 'Sales Orders' }]}
        title="Sales Orders & Stock Reservation"
        description="Quotation-converted and direct sales orders. Confirmed orders reserve stock exclusively so it cannot be double-allocated."
        badge={<StatusPill tone="accent">{scopedOrders.length} Orders</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreate && (
            <Button size="sm" onClick={openDirectOrder}>
              <Plus className="w-3.5 h-3.5" /> New Direct Order
            </Button>
          )
        }
      />

      {reservationError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Reservation Blocked — Unreserved Stock Insufficient</p>
            <p className="mt-0.5">{reservationError}</p>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order, customer, SKU..."
              aria-label="Search sales orders"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter by Order Status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as
                    | 'all'
                    | 'Draft'
                    | 'Pending Approval'
                    | 'Confirmed'
                    | 'Processing'
                    | 'Dispatched'
                    | 'Completed'
                    | 'Cancelled'
                )
              }
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses ({scopedOrders.length})</option>
              {(
                [
                  'Draft',
                  'Pending Approval',
                  'Confirmed',
                  'Processing',
                  'Dispatched',
                  'Completed',
                  'Cancelled',
                ] as const
              ).map((st) => (
                <option key={st} value={st}>
                  {st} ({scopedOrders.filter((o) => o.status === st).length})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<ClipboardList className="w-6 h-6" />} title="No sales orders found" description="Create a direct order or convert an accepted quotation." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingOrder(o)}
                        className="font-mono font-semibold text-accent hover:underline"
                      >
                        {o.orderNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {o.customerName}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-700 max-w-[200px] truncate">
                      {o.lines.map((l) => `${l.quantity}x ${l.sku}`).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                      {o.warehouseName}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(o.grandTotal)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill tone={toneForStatus(o.status)}>{o.status}</StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingOrder(o)}
                          title="View order details"
                          aria-label={`View order ${o.orderNumber}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {canCreate &&
                          (o.status === 'Confirmed' ||
                            o.status === 'Processing' ||
                            o.status === 'Ready for Dispatch' ||
                            o.status === 'Dispatched' ||
                            o.status === 'Completed') && (
                            <button
                              type="button"
                              onClick={() => openReorderFromOrder(o)}
                              title="Repeat / Reorder"
                              aria-label={`Reorder ${o.orderNumber}`}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-indigo-600 hover:bg-indigo-50 hover:border-indigo-200 transition-colors"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          )}
                        {(can('sales_orders', 'edit') || canCreate) &&
                          (o.status === 'Draft' ||
                            o.status === 'Pending Approval' ||
                            o.status === 'Confirmed') && (
                          <button
                            type="button"
                            onClick={() => void handleCancelOrder(o.id)}
                            title="Cancel order"
                            aria-label={`Cancel order ${o.orderNumber}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* New Direct Order Modal */}
      <Drawer
        open={directOpen}
        onClose={() => setDirectOpen(false)}
        title={reorderSourceNumber ? `Repeat Order (${reorderSourceNumber})` : 'Create Direct Sales Order'}
        subtitle={
          reorderSourceNumber
            ? 'Pre-filled from previous order with live catalogue pricing and warehouse stock checks'
            : 'Check live warehouse availability and confirm to lock stock'
        }
        size="lg"
      >
        <form onSubmit={handleCreateDirect} className="space-y-4 text-sm">
          {(reorderWarnings.length > 0 || lineStockIssues.length > 0) && (
            <div
              className={`p-3 rounded-xl border space-y-1.5 ${
                lineStockIssues.length > 0
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="font-semibold text-xs uppercase tracking-wide flex items-center gap-1.5">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 ${
                      lineStockIssues.length > 0 ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  />
                  Live Stock &amp; Price Checks
                </p>
                {alternateFulfillableLocation && (
                  <button
                    type="button"
                    onClick={() => {
                      setWhId(alternateFulfillableLocation.id);
                      setFormError(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
                  >
                    Switch to {alternateFulfillableLocation.name}
                  </button>
                )}
              </div>
              <ul className="list-disc pl-4 text-xs space-y-0.5">
                {lineStockIssues.map((msg, idx) => (
                  <li key={`stk-${idx}`} className="font-medium">
                    {msg}
                  </li>
                ))}
                {reorderWarnings.map((w, idx) => (
                  <li key={`prc-${idx}`}>{w}</li>
                ))}
              </ul>
              {lineStockIssues.length > 0 && !alternateFulfillableLocation && (
                <p className="text-[11px] font-medium text-rose-700">
                  No warehouse/store currently has enough stock — reduce quantity, change SKU, or restock in Inventory.
                </p>
              )}
            </div>
          )}
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer</label>
              <SearchableSelect
                value={custId}
                onChange={(id) => {
                  setCustId(id);
                  const c = customers.find((x) => x.id === id);
                  setCustAddress([c?.address, c?.city].filter(Boolean).join(', '));
                }}
                options={customers.map((c) => ({
                  value: c.id,
                  label: c.businessName,
                  sublabel: [c.city, c.category].filter(Boolean).join(' • '),
                }))}
                allLabel="Select Customer"
                searchPlaceholder="Search customer or city..."
                ariaLabel="Select Order Customer"
                fullWidth
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fulfilment Warehouse / Store</label>
              <SearchableSelect
                value={whId}
                onChange={setWhId}
                options={[
                  ...warehouses.map((w) => {
                    const totalAvail = balances
                      .filter((b) => b.warehouseId === w.id)
                      .reduce((sum, b) => sum + computeAvailableStock(b), 0);
                    const branchName = tenant.branches.find((b) => b.id === w.branchId)?.name ?? '';
                    return {
                      value: w.id,
                      label: w.name,
                      sublabel: ['Warehouse', branchName, `${totalAvail} units avail`].filter(Boolean).join(' • '),
                    };
                  }),
                  ...stores.map((st) => {
                    const totalAvail = balances
                      .filter((b) => b.warehouseId === st.id)
                      .reduce((sum, b) => sum + computeAvailableStock(b), 0);
                    const branchName = tenant.branches.find((b) => b.id === st.branchId)?.name ?? '';
                    return {
                      value: st.id,
                      label: st.name,
                      sublabel: ['Store', branchName, `${totalAvail} units avail`].filter(Boolean).join(' • '),
                    };
                  }),
                ]}
                allLabel="Select Warehouse / Store"
                searchPlaceholder="Search warehouse, store, or branch..."
                ariaLabel="Select Fulfilment Warehouse or Store"
                fullWidth
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Customer Address</label>
              <input
                type="text"
                value={custAddress}
                onChange={(e) => setCustAddress(e.target.value)}
                placeholder="Customer address auto-populated on selection..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Delivery Date</label>
              <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Terms</label>
              <input type="text" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
          </div>

          <LineItemsEditor
            lines={lines}
            onChange={(next) => {
              setLines(next);
              if (next.length > 0) setFormError(null);
            }}
            products={products}
            balances={balances}
            warehouseId={whId}
            locations={[
              ...warehouses.map((w) => ({ id: w.id, name: w.name, kind: 'Warehouse' })),
              ...stores.map((st) => ({ id: st.id, name: st.name, kind: 'Store' })),
            ]}
            onSelectLocation={setWhId}
            tenant={tenant}
          />

          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
            <span className="font-semibold text-slate-800">Require manager approval before confirming</span>
            <input
              type="checkbox"
              checked={submitForApproval}
              onChange={(e) => setSubmitForApproval(e.target.checked)}
              className="rounded border-slate-300 text-accent"
            />
          </label>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Order Status</label>
            <select
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as 'Draft' | 'Confirmed')}
              disabled={submitForApproval}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-800 disabled:opacity-60"
            >
              <option value="Draft">Draft</option>
              <option value="Confirmed">Confirmed</option>
            </select>
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button
              type="submit"
              disabled={submitting || lineStockIssues.length > 0}
              title={
                lineStockIssues.length > 0
                  ? 'Insufficient available stock at the selected warehouse/store'
                  : undefined
              }
            >
              {submitting ? 'Creating...' : 'Create Direct Order'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Order Details Drawer */}
      <Drawer
        open={Boolean(viewingOrder)}
        onClose={() => setViewingOrder(null)}
        title={viewingOrder?.orderNumber ?? 'Order Details'}
        subtitle={viewingOrder ? `${viewingOrder.customerName} • ${viewingOrder.source}` : undefined}
        size="lg"
      >
        {viewingOrder && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
              <div>
                <p className="text-slate-500">Status</p>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <StatusPill tone={toneForStatus(viewingOrder.status)}>{viewingOrder.status}</StatusPill>
                  {viewingOrder.stockReserved && (
                    <StatusPill tone="accent" hideIcon>Stock Reserved</StatusPill>
                  )}
                </div>
              </div>
              <div>
                <p className="text-slate-500">Owner</p>
                <p className="font-semibold text-slate-900 mt-1">{viewingOrder.ownerName}</p>
              </div>
              <div>
                <p className="text-slate-500">Warehouse</p>
                <p className="font-semibold text-slate-900 mt-1">{viewingOrder.warehouseName}</p>
              </div>
              <div>
                <p className="text-slate-500">Delivery Date</p>
                <p className="font-mono font-semibold text-slate-900 mt-1">{viewingOrder.deliveryDate}</p>
              </div>
              <div>
                <p className="text-slate-500">Payment Terms</p>
                <p className="font-semibold text-slate-900 mt-1">{viewingOrder.paymentTerms}</p>
              </div>
              {viewingOrder.quotationNumber && (
                <div>
                  <p className="text-slate-500">Source Quotation</p>
                  <p className="font-mono font-semibold text-slate-900 mt-1">{viewingOrder.quotationNumber}</p>
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Item & SKU</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Dispatched</th>
                    <th className="py-2.5 px-3 text-right">Unit Price</th>
                    <th className="py-2.5 px-3 text-right">Tax %</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingOrder.lines.map((l) => {
                    const base = l.quantity * l.unitPrice * (1 - l.discountPct / 100);
                    const total = base * (1 + l.taxPct / 100);
                    return (
                      <tr key={l.id}>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900">{l.productName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{l.sku}</p>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {l.quantity} {l.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                          {l.dispatchedQty ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{fmt(l.unitPrice)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{l.taxPct}%</td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900">
                          {fmt(total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 text-xs p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-slate-600">
                Subtotal: <span className="font-semibold text-slate-900 tabular-nums">{fmt(viewingOrder.subtotal)}</span>
              </p>
              {viewingOrder.discountTotal > 0 && (
                <p className="text-slate-600">
                  Discount: <span className="font-semibold text-rose-700 tabular-nums">-{fmt(viewingOrder.discountTotal)}</span>
                </p>
              )}
              <p className="text-slate-600">
                Tax: <span className="font-semibold text-slate-900 tabular-nums">{fmt(viewingOrder.taxTotal)}</span>
              </p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                Grand Total: <span className="tabular-nums">{fmt(viewingOrder.grandTotal)}</span>
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 flex-wrap">
              {(viewingOrder.status === 'Draft' ||
                (viewingOrder.status === 'Pending Approval' && canApprove)) && (
                <Button
                  size="sm"
                  onClick={() => {
                    const ord = viewingOrder;
                    setViewingOrder(null);
                    void handleConfirm(ord);
                  }}
                >
                  <Check className="w-3.5 h-3.5" /> Confirm & Reserve
                </Button>
              )}
              {(viewingOrder.status === 'Confirmed' ||
                viewingOrder.status === 'Processing' ||
                viewingOrder.status === 'Ready for Dispatch') &&
                can('dispatch', 'view') && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setViewingOrder(null);
                      navigate('/sales-orders?tab=dispatch');
                    }}
                  >
                    <Truck className="w-3.5 h-3.5" /> Fulfil / Dispatch
                  </Button>
                )}
              {(viewingOrder.status === 'Dispatched' ||
                viewingOrder.status === 'Completed' ||
                (viewingOrder.status === 'Processing' &&
                  viewingOrder.lines.some((l) => (l.dispatchedQty ?? 0) > 0))) &&
                !viewingOrder.invoicedId &&
                can('invoices', 'create') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const o = viewingOrder;
                      setViewingOrder(null);
                      void handleCreateInvoice(o);
                    }}
                  >
                    <Receipt className="w-3.5 h-3.5" /> Create Invoice
                  </Button>
                )}
              {viewingOrder.invoicedId && can('invoices', 'view') && (
                <Button
                  size="sm"
                  onClick={() => {
                    setViewingOrder(null);
                    navigate('/invoices');
                  }}
                >
                  <Receipt className="w-3.5 h-3.5" /> View Invoices
                </Button>
              )}
              {canCreate &&
                (viewingOrder.status === 'Confirmed' ||
                  viewingOrder.status === 'Processing' ||
                  viewingOrder.status === 'Ready for Dispatch' ||
                  viewingOrder.status === 'Dispatched' ||
                  viewingOrder.status === 'Completed') && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openReorderFromOrder(viewingOrder)}
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Reorder
                  </Button>
                )}
              {(viewingOrder.status === 'Draft' ||
                viewingOrder.status === 'Pending Approval' ||
                viewingOrder.status === 'Confirmed') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const id = viewingOrder.id;
                    setViewingOrder(null);
                    void handleCancelOrder(id);
                  }}
                >
                  <X className="w-3.5 h-3.5 text-rose-600" /> Cancel Order
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setViewingOrder(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
