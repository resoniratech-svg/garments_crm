import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Eye,
  Lock,
  Plus,
  Receipt,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { getTenantTodayDate } from '@/utils/date';
import { CommercialLineItem, SalesOrderRecord, SalesOrderStatus } from '@/types/erp';
import { LineItemsEditor } from '@/components/sales/LineItemsEditor';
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
import { cn } from '@/components/branding/Logos';

export const SalesOrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const orders = useAppStore((s) => s.tenantSalesOrders[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const products = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const balances = useAppStore((s) => s.tenantStockBalances[s.activeTenantId] ?? []);

  const createDirectOrder = useAppStore((s) => s.createDirectOrder);
  const confirmSalesOrder = useAppStore((s) => s.confirmSalesOrder);
  const cancelSalesOrder = useAppStore((s) => s.cancelSalesOrder);
  const createInvoice = useAppStore((s) => s.createInvoice);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, hasCapability, scopeOf, directReportIds } = usePermissions();

  const [statusFilter, setStatusFilter] = useState<'all' | SalesOrderStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [viewingOrder, setViewingOrder] = useState<SalesOrderRecord | null>(null);
  const [reservationError, setReservationError] = useState<string | null>(null);
  const [directOpen, setDirectOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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
  const [whId, setWhId] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => addDaysIso(tenantToday, 4));
  const [paymentTerms, setPaymentTerms] = useState('Net 30 Days');
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [lines, setLines] = useState<CommercialLineItem[]>([]);

  const orderScope = scopeOf('sales_orders');
  const scopedOrders = useMemo(() => {
    if (!user || !orderScope) return [];
    if (user.roleCategory === 'company_super_admin' || orderScope === 'company') return orders;
    if (orderScope === 'branch' && user.branchId) {
      return orders.filter((o) => o.branchId === user.branchId);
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
    setCustId(customers[0]?.id ?? '');
    setWhId(warehouses[0]?.id ?? '');
    setDeliveryDate(addDaysIso(tenantToday, 4));
    setPaymentTerms('Net 30 Days');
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
  };

  const handleCreateDirect = (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      setFormError('Add at least one product line item before creating the order.');
      return;
    }
    setFormError(null);
    createDirectOrder({
      customerId: custId,
      warehouseId: whId,
      lines,
      paymentTerms,
      deliveryDate,
      submitForApproval,
    });
    setDirectOpen(false);
  };

  const handleConfirm = (orderId: string) => {
    setReservationError(null);
    const res = confirmSalesOrder(orderId);
    if (!res.ok) {
      setReservationError(res.error ?? 'Insufficient available stock to confirm order.');
      addToast({
        title: 'Stock reservation blocked',
        description: res.error,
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

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {(['all', 'Draft', 'Pending Approval', 'Confirmed', 'Processing', 'Dispatched', 'Completed', 'Cancelled'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                statusFilter === st ? 'bg-accent text-white border-accent' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              )}
            >
              {st === 'all' ? `All (${scopedOrders.length})` : st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order, customer, SKU..."
              className="h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 w-52 focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
          <select
            aria-label="Filter by Warehouse"
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <option value="all">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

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
                  <th className="py-3 px-4">Order # & Customer</th>
                  <th className="py-3 px-4">Lines & Warehouse</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status & Stock</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setViewingOrder(o)}
                          className="font-mono font-bold text-accent hover:underline"
                        >
                          {o.orderNumber}
                        </button>
                        <StatusPill tone="neutral" hideIcon>{o.source}</StatusPill>
                      </div>
                      <p className="font-medium text-slate-700 mt-0.5">{o.customerName}</p>
                      {o.quotationNumber && (
                        <p className="text-[13px] text-slate-600 font-mono">From {o.quotationNumber}</p>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-800">
                        {o.lines.map((l) => `${l.quantity}x ${l.sku}`).join(', ')}
                      </p>
                      <p className="text-[13px] text-slate-600">{o.warehouseName}</p>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900">
                      {fmt(o.grandTotal)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <StatusPill tone={toneForStatus(o.status)}>{o.status}</StatusPill>
                        {o.stockReserved && (
                          <StatusPill tone="accent" hideIcon>Stock Reserved</StatusPill>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setViewingOrder(o)}
                          title="View order details"
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </Button>

                        {(o.status === 'Draft' || (o.status === 'Pending Approval' && canApprove)) && (
                          <Button size="sm" onClick={() => handleConfirm(o.id)}>
                            <Check className="w-3.5 h-3.5" /> Confirm & Reserve
                          </Button>
                        )}

                        {(o.status === 'Confirmed' || o.status === 'Processing' || o.status === 'Ready for Dispatch') &&
                          can('dispatch', 'view') && (
                            <Button variant="outline" size="sm" onClick={() => navigate('/dispatch')}>
                              <Truck className="w-3.5 h-3.5" /> Fulfil / Dispatch
                            </Button>
                          )}

                        {(o.status === 'Confirmed' || o.status === 'Processing' || o.status === 'Dispatched') &&
                          !o.invoicedId &&
                          can('invoices', 'create') && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                createInvoice({
                                  orderId: o.id,
                                  customerId: o.customerId,
                                  lines: o.lines,
                                  dueDate: computeDueDateFromTerms(o.paymentTerms),
                                  terms: o.paymentTerms,
                                });
                                navigate('/invoices');
                              }}
                            >
                              <Receipt className="w-3.5 h-3.5" /> Create Invoice
                            </Button>
                          )}

                        {o.invoicedId && <StatusPill tone="success" hideIcon>Invoiced</StatusPill>}

                        {(o.status === 'Draft' || o.status === 'Pending Approval' || o.status === 'Confirmed') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => cancelSalesOrder(o.id)}
                            title="Cancel order"
                          >
                            <X className="w-3.5 h-3.5 text-rose-600" />
                          </Button>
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
        title="Create Direct Sales Order"
        subtitle="Check live warehouse availability and confirm to lock stock"
        size="lg"
      >
        <form onSubmit={handleCreateDirect} className="space-y-4 text-sm">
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
                onChange={setCustId}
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
              <label className="block font-semibold text-slate-700 mb-1">Fulfilment Warehouse</label>
              <SearchableSelect
                value={whId}
                onChange={setWhId}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: w.name,
                  sublabel: tenant.branches.find((b) => b.id === w.branchId)?.name ?? '',
                }))}
                allLabel="Select Warehouse"
                searchPlaceholder="Search warehouse or branch..."
                ariaLabel="Select Fulfilment Warehouse"
                fullWidth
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

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Create Direct Order</Button>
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

            <div className="flex items-center justify-end gap-2 pt-2">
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
                    <Truck className="w-3.5 h-3.5" /> Open Dispatch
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
