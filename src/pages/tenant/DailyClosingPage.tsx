import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, CheckCircle2, FileCheck2, Lock, ShoppingBag, Wallet } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { getTenantTodayDate } from '@/utils/date';
import { apiRequest } from '@/services/apiClient';
import {
  BackendDailyClosingPayload,
  backendClosingToFrontend,
  BackendDailySummaryPayload,
} from '@/services/storeOpsMapper';
import { BackendStorePayload, backendStoreToOrgStore } from '@/services/rbacMapper';
import { DailyClosingRecord, OrgStore } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

export const DailyClosingPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can, hasCapability } = usePermissions();
  const canViewClosings = can('daily_closing', 'view');

  const todayDate = getTenantTodayDate(tenant?.timezone);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [closings, setClosings] = useState<DailyClosingRecord[]>([]);
  const [summary, setSummary] = useState<BackendDailySummaryPayload | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [storeId, setStoreId] = useState('');
  const [openingFloat, setOpeningFloat] = useState<number>(5000);
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [notes, setNotes] = useState('');

  const loadStoresAndClosings = useCallback(async () => {
    if (!canViewClosings) return;
    try {
      const [sRes, cRes] = await Promise.allSettled([
        apiRequest<BackendStorePayload[] | { items?: BackendStorePayload[] }>('/stores'),
        apiRequest<{ items: BackendDailyClosingPayload[] }>('/closings?pageSize=100'),
      ]);
      if (sRes.status === 'fulfilled') {
        const sItems = Array.isArray(sRes.value) ? sRes.value : sRes.value.items ?? [];
        const list = sItems.map(backendStoreToOrgStore);
        setStores(list);
        setStoreId((prev) => prev || list[0]?.id || '');
      }
      if (cRes.status === 'fulfilled') {
        setClosings((cRes.value.items ?? []).map(backendClosingToFrontend));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load daily closings',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewClosings, addToast]);

  const loadSummary = useCallback(
    async (activeStoreId: string) => {
      if (!canViewClosings || !activeStoreId) return;
      try {
        const s = await apiRequest<BackendDailySummaryPayload>(
          `/closings/summary?storeId=${encodeURIComponent(activeStoreId)}&date=${encodeURIComponent(todayDate)}`
        );
        setSummary(s);
      } catch {
        // Ignore transient store summary errors
      }
    },
    [canViewClosings, todayDate]
  );

  useEffect(() => {
    void loadStoresAndClosings();
  }, [loadStoresAndClosings]);

  useEffect(() => {
    if (storeId) {
      void loadSummary(storeId);
    }
  }, [storeId, loadSummary]);

  if (!tenant) return null;

  if (!can('daily_closing', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Daily Closing' }]} title="Daily Closing" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Daily Closing Restricted" description="Your role does not permit viewing or submitting store shift closings." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const canCreate = can('daily_closing', 'create');
  const canApprove = can('daily_closing', 'approve') || hasCapability('approveTransactions');

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const transactionsCount = summary?.transactionsCount ?? 0;
  const cashTotal = summary?.cashTotal ?? 0;
  const cardTotal = summary?.cardTotal ?? 0;
  const upiTotal = summary?.upiTotal ?? 0;
  const otherTotal = summary?.otherTotal ?? 0;
  const grossSales = summary?.grossSales ?? 0;
  const refundsTotal = summary?.totalRefunds ?? 0;

  const expectedCash = openingFloat + cashTotal - refundsTotal;
  const countedCash = countedCashInput === '' ? expectedCash : Number(countedCashInput);
  const variance = countedCash - expectedCash;

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeStoreId = storeId || stores[0]?.id || '';
    if (!activeStoreId) return;
    setSubmitting(true);
    try {
      await apiRequest<BackendDailyClosingPayload>('/closings', {
        method: 'POST',
        body: {
          storeId: activeStoreId,
          businessDate: todayDate,
          openingCash: Number(openingFloat),
          actualClosingCash: countedCash,
          remarks: notes.trim() || undefined,
        },
      });
      addToast({ title: 'Daily shift closing submitted', tone: 'success' });
      setNotes('');
      await Promise.all([loadStoresAndClosings(), loadSummary(activeStoreId)]);
    } catch (err) {
      addToast({
        title: 'Shift closing failed',
        description: err instanceof Error ? err.message : 'Unable to submit shift closing',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveClosing = async (closingId: string) => {
    try {
      await apiRequest<BackendDailyClosingPayload>(`/closings/${closingId}/approve`, {
        method: 'POST',
      });
      addToast({ title: 'Daily shift closing approved', tone: 'success' });
      await loadStoresAndClosings();
    } catch (err) {
      addToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve closing',
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Store Operations' }, { label: 'Daily Closing' }]}
        title="Store Daily Shift Closing"
        description="Reconcile cash drawer, card/UPI settlements, and refunds for end-of-day store sign-off."
        onNavigate={(to) => navigate(to)}
        actions={
          <select
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-medium"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard label="Today's Counter Sales" value={fmt(grossSales)} subtitle={`${transactionsCount} receipts`} icon={<ShoppingBag className="w-4 h-4" />} />
        <StatCard label="Cash Sales" value={fmt(cashTotal)} subtitle={`Expected drawer: ${fmt(expectedCash)}`} icon={<Wallet className="w-4 h-4" />} />
        <StatCard label="Card & Digital (UPI)" value={fmt(cardTotal + upiTotal + otherTotal)} deltaTone="positive" icon={<FileCheck2 className="w-4 h-4" />} />
        <StatCard label="Cash Refunds Today" value={fmt(refundsTotal)} deltaTone={refundsTotal > 0 ? 'warning' : 'neutral'} icon={<Wallet className="w-4 h-4" />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {canCreate && (
          <Card className="lg:col-span-5">
            <CardHeader>
              <div>
                <CardTitle>Reconcile & Submit Shift Closing</CardTitle>
                <CardDescription>Verify drawer cash against live POS totals for {todayDate}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCloseShift} className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Opening Cash Float</label>
                    <input
                      type="number"
                      value={openingFloat}
                      onChange={(e) => setOpeningFloat(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Counted Drawer Cash</label>
                    <input
                      type="number"
                      value={countedCashInput === '' ? expectedCash : countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums font-bold"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Expected Cash (Float + Cash Sales − Refunds)</span>
                    <span className="font-bold tabular-nums text-slate-900">{fmt(expectedCash)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="font-semibold text-slate-700">Cash Variance</span>
                    <StatusPill tone={variance === 0 ? 'success' : 'warning'}>
                      {variance === 0 ? 'Balanced (0)' : fmt(variance)}
                    </StatusPill>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Closing Notes</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Shift handover remarks..."
                    className="w-full p-2.5 rounded-lg border border-slate-200"
                  />
                </div>

                <Button type="submit" className="w-full" disabled={submitting}>
                  <CheckCircle2 className="w-4 h-4" /> {submitting ? 'Submitting...' : 'Submit Daily Closing'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <Card className={`${canCreate ? 'lg:col-span-7' : 'lg:col-span-12'} overflow-hidden`}>
          <CardHeader>
            <div>
              <CardTitle>Shift Closing History</CardTitle>
              <CardDescription>Submitted & approved daily store reconciliations</CardDescription>
            </div>
          </CardHeader>
          {closings.length === 0 ? (
            <CardContent className="p-6">
              <EmptyState icon={<FileCheck2 className="w-6 h-6" />} title="No closings recorded yet" description="Submit today's shift reconciliation on the left." />
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-2.5 px-4">Closing # & Date</th>
                    <th className="py-2.5 px-4">Store & Cashier</th>
                    <th className="py-2.5 px-4 text-right">Gross Sales</th>
                    <th className="py-2.5 px-4 text-right">Variance</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canApprove && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {closings.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4">
                        <p className="font-mono font-bold text-slate-900">{c.closingNumber}</p>
                        <p className="text-[13px] text-slate-600">{c.date} • {c.closedAt}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-800">{c.storeName}</p>
                        <p className="text-[13px] text-slate-600">{c.cashierName} ({c.transactionsCount} bills)</p>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900">{fmt(c.grossSales)}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{fmt(c.variance)}</td>
                      <td className="py-3 px-4">
                        <StatusPill tone={c.status === 'Approved' ? 'success' : 'info'}>{c.status}</StatusPill>
                      </td>
                      {canApprove && (
                        <td className="py-3 px-4 text-right">
                          {c.status === 'Submitted' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleApproveClosing(c.id)}
                            >
                              <Check className="w-3.5 h-3.5" /> Approve
                            </Button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
