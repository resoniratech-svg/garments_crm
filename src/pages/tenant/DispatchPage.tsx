import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Lock, Package, Truck } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { SalesOrderRecord } from '@/types/erp';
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
  const orders = useAppStore((s) => s.tenantSalesOrders[s.activeTenantId] ?? []);
  const dispatches = useAppStore((s) => s.tenantDispatches[s.activeTenantId] ?? []);
  const dispatchSalesOrder = useAppStore((s) => s.dispatchSalesOrder);
  const { tenant, can } = usePermissions();

  const [pickingOrder, setPickingOrder] = useState<SalesOrderRecord | null>(null);
  const [pickQtys, setPickQtys] = useState<Record<string, number>>({});
  const [carrier, setCarrier] = useState('BlueLine Freight');
  const [deliveryRef, setDeliveryRef] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pendingOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'Confirmed' ||
          o.status === 'Processing' ||
          o.status === 'Ready for Dispatch'
      ),
    [orders]
  );

  if (!tenant) return null;

  if (!can('dispatch', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Dispatch' }]} title="Dispatch & Fulfilment" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Dispatch Restricted" description="Your role does not permit viewing dispatch queues." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const openPicking = (order: SalesOrderRecord) => {
    const initial: Record<string, number> = {};
    order.lines.forEach((l) => {
      initial[l.variantId] = Math.max(0, l.quantity - (l.dispatchedQty ?? 0));
    });
    setPickQtys(initial);
    setCarrier('Express Logistics');
    setDeliveryRef(`AWB-${Date.now().toString().slice(-6)}`);
    setErrorMsg(null);
    setPickingOrder(order);
  };

  const handleDispatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickingOrder) return;
    setErrorMsg(null);
    const res = dispatchSalesOrder({
      orderId: pickingOrder.id,
      dispatchQtys: pickQtys,
      carrier,
      deliveryReference: deliveryRef,
    });
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Dispatch failed.');
      return;
    }
    setPickingOrder(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Dispatch' }]}
        title="Dispatch & Fulfilment"
        description="Pick confirmed orders, execute partial or full dispatches, and post stock deductions automatically."
        badge={<StatusPill tone="accent">{pendingOrders.length} Ready for Fulfilment</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Pending Fulfilment Queue */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Pending Fulfilment Orders</CardTitle>
            <CardDescription>Click Pick & Dispatch to ship full or partial quantities</CardDescription>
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
                        <Button size="sm" onClick={() => openPicking(o)}>
                          <Truck className="w-3.5 h-3.5" /> Pick & Dispatch
                        </Button>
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
            <CardDescription>Full and partial shipments recorded against orders</CardDescription>
          </div>
        </CardHeader>
        {dispatches.length === 0 ? (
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
                  <th className="py-3 px-4">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {dispatches.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{d.dispatchNumber}</td>
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-slate-800">{d.orderNumber}</p>
                      <p className="text-slate-600">{d.customerName}</p>
                    </td>
                    <td className="py-3 px-4">
                      {d.items.map((i) => `${i.dispatchedQty}x ${i.sku}`).join(', ')}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">{d.carrier}</p>
                      <p className="text-[11px] font-mono text-slate-500">{d.deliveryReference}</p>
                    </td>
                    <td className="py-3 px-4">
                      <StatusPill tone={d.isPartial ? 'warning' : 'success'}>
                        {d.isPartial ? 'Partial Dispatch' : 'Full Dispatch'}
                      </StatusPill>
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

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Carrier / Fleet</label>
                <input type="text" value={carrier} onChange={(e) => setCarrier(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Delivery Reference</label>
                <input type="text" value={deliveryRef} onChange={(e) => setDeliveryRef(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono" />
              </div>
            </div>

            <ModalActions>
              <ModalCancelButton />
              <Button type="submit">Confirm Dispatch</Button>
            </ModalActions>
          </form>
        )}
      </Drawer>
    </div>
  );
};
