import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { History, Lock, Printer, RefreshCw, Search } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { printPosReceiptHtml } from '@/utils/posPrint';
import { apiRequest } from '@/services/apiClient';
import { BackendStoreSalePayload, backendStoreSaleToFrontend } from '@/services/storeOpsMapper';
import { PosSaleRecord } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const SalesHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();
  const canViewHistory = can('sales_history', 'view');

  const [sales, setSales] = useState<PosSaleRecord[]>([]);
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selectedSale, setSelectedSale] = useState<PosSaleRecord | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewHistory) return;
    try {
      const res = await apiRequest<{ items: BackendStoreSalePayload[] }>('/pos/sales?pageSize=100');
      setSales((res.items ?? []).map(backendStoreSaleToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load sales history',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewHistory, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (methodFilter !== 'all' && s.paymentMethod !== methodFilter) return false;
      if (q) {
        const hay = `${s.billNumber} ${s.customerName} ${s.cashierName} ${s.storeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sales, methodFilter, search]);

  if (!tenant) return null;

  if (!can('sales_history', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Sales History' }]} title="Sales History" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Sales History Restricted" description="Your role does not permit viewing store counter sales history." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Store Operations' }, { label: 'Sales History' }]}
        title="Store Counter Sales History"
        description={`Completed POS bills, cashier audit trail, receipts, and return initiation in ${tenant.name}.`}
        badge={<StatusPill tone="accent">{sales.length} Bills</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bill #, customer, cashier, or store..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800">
            <option value="all">All Payment Methods</option>
            <option value="Card">Card</option>
            <option value="UPI">UPI</option>
            <option value="Cash">Cash</option>
            <option value="Bank Transfer">Bank Transfer</option>
          </select>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<History className="w-6 h-6" />} title="No store sales found" description="Complete a POS sale to see receipts here." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Bill #</th>
                  <th className="py-3 px-3">Time</th>
                  <th className="py-3 px-3">Store</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">Items</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-3 text-right">Net Total</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedSale(s)}
                        className="font-mono text-[13px] font-semibold text-accent hover:underline"
                      >
                        {s.billNumber}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-[13px] text-slate-600 whitespace-nowrap">
                      {s.timestamp}
                    </td>
                    <td className="py-3 px-3 text-[13px] font-medium text-slate-800 whitespace-nowrap">
                      {s.storeName}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
                      {s.customerName}
                    </td>
                    <td className="py-3 px-3 text-[13px] text-slate-600 max-w-[160px] truncate">
                      {s.lines.map((l) => `${l.quantity}x ${l.sku}`).join(', ')}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusPill tone="neutral" hideIcon>{s.paymentMethod}</StatusPill>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(s.grandTotal)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusPill tone={s.status === 'Completed' ? 'success' : 'warning'}>
                        {s.status === 'Partially Returned' ? 'Returned' : s.status}
                      </StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedSale(s)}
                          title="View / Print Receipt"
                          aria-label={`View receipt ${s.billNumber}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {s.status === 'Completed' && can('returns_exchanges', 'create') && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(`/sales-history?tab=returns&bill=${encodeURIComponent(s.billNumber)}`)
                            }
                            title="Initiate Return"
                            aria-label={`Initiate return for ${s.billNumber}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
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

      <Drawer
        open={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
        title={`Receipt — ${selectedSale?.billNumber ?? ''}`}
        footer={
          <Button
            size="sm"
            onClick={() =>
              selectedSale &&
              printPosReceiptHtml({
                sale: selectedSale,
                tenant,
                formatMoney: fmt,
                documentTitle: 'Store Tax Receipt (Duplicate Copy)',
              })
            }
          >
            <Printer className="w-3.5 h-3.5" /> Print Copy
          </Button>
        }
      >
        {selectedSale && (
          <div className="space-y-3 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <p><strong>Store:</strong> {selectedSale.storeName}</p>
              <p><strong>Customer:</strong> {selectedSale.customerName}</p>
              <p><strong>Cashier:</strong> {selectedSale.cashierName}</p>
              <p><strong>Method:</strong> {selectedSale.paymentMethod}</p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200 space-y-1.5">
              {selectedSale.lines.map((l) => (
                <div key={l.id} className="flex justify-between">
                  <span>{l.quantity}x {l.productName} ({l.sku})</span>
                  <span className="tabular-nums font-semibold">{fmt(l.quantity * l.unitPrice)}</span>
                </div>
              ))}
              <div className="pt-2 border-t border-slate-200 text-right space-y-1">
                <p>Discount: -{fmt(selectedSale.discountTotal)}</p>
                <p>Tax: {fmt(selectedSale.taxTotal)}</p>
                <p className="text-sm font-bold text-slate-900">Net Total: {fmt(selectedSale.grandTotal)}</p>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
