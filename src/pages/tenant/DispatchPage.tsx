import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Lock, Package, Printer, Search, Truck } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { apiRequest } from '@/services/apiClient';
import {
  BackendDispatchPayload,
  backendDispatchToFrontend,
  BackendSalesOrderPayload,
  backendSalesOrderToFrontend,
} from '@/services/salesBillingMapper';
import {
  BackendWarehousePayload,
  backendWarehouseToOrgWarehouse,
  to10DigitPhone,
} from '@/services/rbacMapper';
import { DispatchRecord, OrgWarehouse, SalesOrderRecord, TransportDetails } from '@/types/erp';
import {
  DEFAULT_TRANSPORT_DETAILS,
  TransportDetailsFields,
} from '@/components/inventory/TransportDetailsFields';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const DispatchPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, scopeOf } = usePermissions();
  const canViewDispatch = can('dispatch', 'view');

  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('all');

  const [pickingOrder, setPickingOrder] = useState<SalesOrderRecord | null>(null);
  const [pickQtys, setPickQtys] = useState<Record<string, number>>({});
  const [orderTransport, setOrderTransport] = useState<TransportDetails>(
    DEFAULT_TRANSPORT_DETAILS
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewDispatch) return;
    try {
      const [oRes, dRes, wRes] = await Promise.allSettled([
        apiRequest<{ items: BackendSalesOrderPayload[] }>('/sales-orders?pageSize=100'),
        apiRequest<{ items: BackendDispatchPayload[] }>('/dispatches?pageSize=100'),
        apiRequest<BackendWarehousePayload[] | { items?: BackendWarehousePayload[] }>('/warehouses'),
      ]);
      if (oRes.status === 'fulfilled') {
        setOrders((oRes.value.items ?? []).map(backendSalesOrderToFrontend));
      }
      if (dRes.status === 'fulfilled') {
        setDispatches((dRes.value.items ?? []).map(backendDispatchToFrontend));
      }
      if (wRes.status === 'fulfilled') {
        const wItems = Array.isArray(wRes.value) ? wRes.value : wRes.value.items ?? [];
        setWarehouses(wItems.map(backendWarehouseToOrgWarehouse));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load dispatch queue',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewDispatch, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const dispatchScope = scopeOf('dispatch') ?? scopeOf('sales_orders') ?? 'company';
  const isCompanyScoped =
    user?.roleCategory === 'company_super_admin' || dispatchScope === 'company';

  const scopedWarehouses = useMemo(() => {
    if (isCompanyScoped || !user?.branchId) return warehouses;
    return warehouses.filter((w) => w.branchId === user.branchId);
  }, [warehouses, isCompanyScoped, user?.branchId]);

  const scopedWarehouseIds = useMemo(
    () => new Set(scopedWarehouses.map((w) => w.id)),
    [scopedWarehouses]
  );

  const pendingOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const isPending =
        o.status === 'Confirmed' ||
        o.status === 'Processing' ||
        o.status === 'Ready for Dispatch';
      if (!isPending) return false;
      if (!isCompanyScoped && user?.branchId && !scopedWarehouseIds.has(o.warehouseId)) {
        return false;
      }
      if (warehouseFilter !== 'all' && o.warehouseId !== warehouseFilter) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName} ${o.warehouseName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, search, warehouseFilter, isCompanyScoped, user?.branchId, scopedWarehouseIds]);

  const filteredDispatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dispatches.filter((d) => {
      if (!isCompanyScoped && user?.branchId && !scopedWarehouseIds.has(d.warehouseId)) {
        return false;
      }
      if (warehouseFilter !== 'all' && d.warehouseId !== warehouseFilter) {
        return false;
      }
      if (q) {
        const itemHay = d.items.map((i) => i.sku).join(' ');
        const hay = `${d.dispatchNumber} ${d.orderNumber} ${d.customerName} ${d.carrier} ${d.deliveryReference} ${itemHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dispatches, search, warehouseFilter, isCompanyScoped, user?.branchId, scopedWarehouseIds]);

  if (!tenant) return null;

  if (!can('dispatch', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Dispatch' }]} title="Dispatch & Fulfilment" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Dispatch Restricted" description="Your role does not permit viewing dispatch queues." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const canDispatchEdit = can('dispatch', 'edit');

  const openPicking = (order: SalesOrderRecord) => {
    const initial: Record<string, number> = {};
    order.lines.forEach((l) => {
      initial[l.variantId] = Math.max(0, l.quantity - (l.dispatchedQty ?? 0));
    });
    setPickQtys(initial);
    setOrderTransport({
      ...DEFAULT_TRANSPORT_DETAILS,
      carrierName: 'Express Logistics',
      trackingOrVehicleRef: `AWB-${Date.now().toString().slice(-6)}`,
    });
    setErrorMsg(null);
    setPickingOrder(order);
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickingOrder) return;
    setErrorMsg(null);
    const items = pickingOrder.lines
      .map((l) => ({
        productVariantId: l.variantId,
        quantity: Number(pickQtys[l.variantId] ?? 0),
      }))
      .filter((item) => item.quantity > 0 && Boolean(item.productVariantId));

    if (items.length === 0) {
      setErrorMsg('Enter a dispatch quantity greater than zero for at least one line.');
      return;
    }

    const rawPhone = (orderTransport.driverContact || orderTransport.driverPhone || '').trim();
    const normalizedPhone = rawPhone ? to10DigitPhone(rawPhone) : undefined;
    if (rawPhone && (!normalizedPhone || !/^\d{10}$/.test(normalizedPhone))) {
      setErrorMsg('Driver phone must be a valid 10-digit number.');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest<BackendDispatchPayload>('/dispatches', {
        method: 'POST',
        body: {
          salesOrderId: pickingOrder.id,
          dispatchMode: orderTransport.dispatchMode,
          customDispatchMode:
            orderTransport.dispatchMode === 'Other'
              ? orderTransport.customDispatchMode?.trim() || undefined
              : undefined,
          carrier: orderTransport.carrierName?.trim() || 'Express Logistics',
          trackingReference: orderTransport.trackingOrVehicleRef?.trim() || undefined,
          driverName: orderTransport.driverName?.trim() || undefined,
          driverPhone: normalizedPhone,
          remarks: orderTransport.dispatchNotes?.trim() || undefined,
          items,
        },
      });
      addToast({ title: `Dispatch posted for ${pickingOrder.orderNumber}`, tone: 'success' });
      setPickingOrder(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Dispatch failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkDelivered = async (d: DispatchRecord) => {
    try {
      await apiRequest(`/dispatches/${d.id}/deliver`, {
        method: 'POST',
        body: { podRemarks: 'Confirmed delivery in Dispatch Queue' },
      });
      addToast({ title: `${d.dispatchNumber} marked delivered`, tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Delivery confirmation failed',
        description: err instanceof Error ? err.message : 'Unable to mark delivered',
        tone: 'error',
      });
    }
  };

  const printDeliveryNote = (d: DispatchRecord) => {
    const win = window.open('', '_blank', 'width=940,height=800');
    if (!win) return;
    const linkedOrder = orders.find((o) => o.id === d.orderId);
    const totalUnits = d.items.reduce((sum, i) => sum + i.dispatchedQty, 0);
    const dispatchMode = d.transport?.dispatchMode ?? 'Courier / Parcel';
    const driver = d.transport?.driverContact || '—';
    const rowsHtml = d.items
      .map(
        (item, idx) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;text-align:center;">${idx + 1}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-family:'SFMono-Regular',Consolas,monospace;font-weight:600;color:#0f172a;">${item.sku}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${item.productName}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a;">${item.dispatchedQty}</td>
        </tr>
      `
      )
      .join('');
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Delivery Note &amp; Packing Slip — ${d.dispatchNumber}</title>
          <style>
            @page { size: A4; margin: 16mm; }
            * { box-sizing: border-box; }
            body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #fff; }
            .sheet { max-width: 820px; margin: 0 auto; }
            .top-bar { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 2px solid #1e293b; margin-bottom: 20px; }
            .company-name { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
            .company-meta { font-size: 11px; color: #64748b; margin: 4px 0 0; }
            .doc-box { text-align: right; }
            .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #4f46e5; margin: 0; }
            .doc-num { font-size: 18px; font-weight: 800; font-family: 'SFMono-Regular', Consolas, monospace; margin: 4px 0; color: #0f172a; }
            .status-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; font-size: 11px; font-weight: 700; }
            .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
            .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
            .panel-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin: 0 0 8px; }
            .kv-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; gap: 12px; }
            .kv-row:last-child { margin-bottom: 0; }
            .kv-label { color: #64748b; }
            .kv-val { font-weight: 600; color: #0f172a; text-align: right; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 16px; }
            th { background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 10px 12px; text-align: left; border-bottom: 1px solid #cbd5e1; }
            tfoot td { background: #f8fafc; padding: 10px 12px; font-weight: 700; border-top: 2px solid #cbd5e1; font-size: 12px; }
            .notes-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; font-size: 12px; color: #334155; margin-bottom: 24px; background: #fff; }
            .signoffs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 28px; margin-top: 36px; }
            .sign-card { border-top: 1px solid #94a3b8; padding-top: 8px; font-size: 11px; color: #475569; }
            .sign-card strong { display: block; color: #0f172a; font-size: 11.5px; margin-bottom: 2px; }
            .footer-note { margin-top: 28px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <div class="sheet">
            <div class="top-bar">
              <div>
                <p class="company-name">${tenant.name}</p>
                <p class="company-meta">Customer Fulfilment &amp; Dispatch Document &bull; ${tenant.code}</p>
              </div>
              <div class="doc-box">
                <p class="doc-title">Delivery Note &amp; Packing Slip</p>
                <p class="doc-num">${d.dispatchNumber}</p>
                <span class="status-pill">${d.isPartial ? 'Partial Dispatch' : 'Full Dispatch'}</span>
              </div>
            </div>

            <div class="two-col">
              <div class="panel">
                <p class="panel-title">Order &amp; Customer Details</p>
                <div class="kv-row"><span class="kv-label">Sales Order #</span><span class="kv-val" style="font-family:monospace;">${d.orderNumber}</span></div>
                <div class="kv-row"><span class="kv-label">Customer</span><span class="kv-val">${d.customerName}</span></div>
                ${linkedOrder?.customerAddress ? `<div class="kv-row"><span class="kv-label">Address</span><span class="kv-val">${linkedOrder.customerAddress}</span></div>` : ''}
                <div class="kv-row"><span class="kv-label">Dispatch Warehouse</span><span class="kv-val">${d.warehouseName}</span></div>
                <div class="kv-row"><span class="kv-label">Dispatched At</span><span class="kv-val">${d.dispatchedAt}</span></div>
              </div>
              <div class="panel">
                <p class="panel-title">Transport &amp; Logistics</p>
                <div class="kv-row"><span class="kv-label">Dispatch Mode</span><span class="kv-val">${dispatchMode}</span></div>
                <div class="kv-row"><span class="kv-label">Carrier / Transport</span><span class="kv-val">${d.carrier}</span></div>
                <div class="kv-row"><span class="kv-label">Tracking / Vehicle #</span><span class="kv-val" style="font-family:monospace;">${d.deliveryReference}</span></div>
                <div class="kv-row"><span class="kv-label">Driver Contact</span><span class="kv-val">${driver}</span></div>
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th style="width:44px;text-align:center;">#</th>
                  <th style="width:160px;">SKU</th>
                  <th>Product</th>
                  <th style="width:120px;text-align:right;">Dispatched Qty</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
              <tfoot>
                <tr>
                  <td colspan="3" style="text-align:right;color:#475569;">Total Items (${d.items.length} SKU${d.items.length === 1 ? '' : 's'})</td>
                  <td style="text-align:right;color:#0f172a;">${totalUnits} units</td>
                </tr>
              </tfoot>
            </table>

            ${
              d.transport?.dispatchNotes
                ? `<div class="notes-box"><strong>Dispatch / Gate Pass Notes:</strong> ${d.transport.dispatchNotes}</div>`
                : ''
            }

            <div class="signoffs">
              <div class="sign-card"><strong>Dispatched By</strong>${d.dispatchedBy}</div>
              <div class="sign-card"><strong>Receiver / Carrier Acknowledgement</strong>Name &amp; Signature</div>
            </div>

            <div class="footer-note">
              <span>Generated by ${tenant.name} ERP</span>
              <span>Document: ${d.dispatchNumber} &bull; Order: ${d.orderNumber}</span>
            </div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Dispatch' }]}
        title="Dispatch & Fulfilment"
        description="Pick confirmed sales orders, execute partial or full dispatches, and post stock deductions automatically."
        badge={<StatusPill tone="accent">{pendingOrders.length} Ready for Fulfilment</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Search & Warehouse Filter */}
      <Card>
        <CardContent className="p-3.5">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order #, dispatch #, customer, or warehouse..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
            </div>
            <select
              aria-label="Filter by warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            >
              <option value="all">All Warehouses</option>
              {scopedWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Pending Fulfilment Queue */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Pending Fulfilment Orders</CardTitle>
            <CardDescription>Click Pick & Dispatch to ship full or partial customer orders</CardDescription>
          </div>
        </CardHeader>
        {pendingOrders.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<Package className="w-6 h-6" />} title="Fulfilment queue clear" description="All confirmed sales orders have been dispatched." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Order # & Customer</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4">Pick Progress</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pendingOrders.map((o) => {
                  const totalQty = o.lines.reduce((s, l) => s + l.quantity, 0);
                  const shippedQty = o.lines.reduce((s, l) => s + (l.dispatchedQty ?? 0), 0);
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-mono font-bold text-slate-900">{o.orderNumber}</p>
                        <p className="text-slate-700">{o.customerName}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{o.warehouseName}</td>
                      <td className="py-3 px-4 tabular-nums">
                        <span className="font-semibold text-slate-900">{shippedQty}</span> / {totalQty} units dispatched
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill tone={o.status === 'Processing' ? 'warning' : 'info'}>{o.status}</StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canDispatchEdit && (
                          <Button size="sm" onClick={() => openPicking(o)}>
                            <Truck className="w-3.5 h-3.5" /> Pick & Dispatch
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Dispatch History */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Completed Dispatch History</CardTitle>
            <CardDescription>Full and partial shipments recorded against sales orders</CardDescription>
          </div>
        </CardHeader>
        {filteredDispatches.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<CheckCircle2 className="w-6 h-6" />} title="No dispatches posted yet" description="Dispatched shipments will appear here with carrier references." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Dispatch #</th>
                  <th className="py-3 px-4">Order & Customer</th>
                  <th className="py-3 px-4">Shipped Items</th>
                  <th className="py-3 px-4">Carrier & Ref</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDispatches.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <p>{d.dispatchNumber}</p>
                      <p className="text-[11px] font-sans font-normal text-slate-500">
                        {d.dispatchedAt}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-slate-800">{d.orderNumber}</p>
                      <p className="text-slate-600">{d.customerName}</p>
                    </td>
                    <td className="py-3 px-4">
                      {d.items.map((i) => `${i.dispatchedQty}x ${i.sku}`).join(', ')}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">
                        {d.carrier}
                        {d.transport?.dispatchMode ? (
                          <span className="text-xs font-normal text-slate-500">
                            {' '}• {d.transport.dispatchMode}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {d.deliveryReference}
                        {d.transport?.driverContact ? ` • ${d.transport.driverContact}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex flex-col gap-1 items-start">
                        <StatusPill tone={d.isPartial ? 'warning' : 'success'} hideIcon>
                          {d.isPartial ? 'Partial Dispatch' : 'Full Dispatch'}
                        </StatusPill>
                        {d.deliveryStatus === 'Delivered' && (
                          <StatusPill tone="success" hideIcon>Delivered</StatusPill>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canDispatchEdit && d.deliveryStatus !== 'Delivered' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleMarkDelivered(d)}
                          >
                            Mark Delivered
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          title="Print Delivery Note / Packing Slip"
                          onClick={() => printDeliveryNote(d)}
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Picking & Dispatch Drawer */}
      <Drawer
        open={Boolean(pickingOrder)}
        onClose={() => setPickingOrder(null)}
        title={`Pick & Dispatch — ${pickingOrder?.orderNumber ?? ''}`}
        subtitle={pickingOrder ? `${pickingOrder.customerName} • ${pickingOrder.warehouseName}` : undefined}
      >
        {pickingOrder && (
          <form onSubmit={handleDispatchSubmit} className="space-y-4 text-sm">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <p className="font-bold text-slate-900">Picking List (Supports Partial Dispatch)</p>
              {pickingOrder.lines.map((line) => {
                const remaining = Math.max(0, line.quantity - (line.dispatchedQty ?? 0));
                return (
                  <div key={line.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-900">{line.productName} ({line.sku})</span>
                      <span className="text-slate-500">Remaining: {remaining}</span>
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Quantity to Dispatch Now</label>
                      <input
                        type="number"
                        min={0}
                        max={remaining}
                        value={pickQtys[line.variantId] ?? 0}
                        onChange={(e) =>
                          setPickQtys({ ...pickQtys, [line.variantId]: Number(e.target.value) })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <TransportDetailsFields
              value={orderTransport}
              onChange={setOrderTransport}
            />

            <ModalActions>
              <ModalCancelButton />
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Dispatching...' : 'Confirm Dispatch'}
              </Button>
            </ModalActions>
          </form>
        )}
      </Drawer>
    </div>
  );
};
