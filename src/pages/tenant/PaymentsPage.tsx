import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, Plus, Printer, Wallet } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { apiRequest } from '@/services/apiClient';
import {
  BackendInvoicePayload,
  backendInvoiceToFrontend,
  BackendPaymentPayload,
  backendPaymentToFrontend,
  frontendPaymentMethodToBackend,
} from '@/services/salesBillingMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import {
  CustomerRecord,
  InvoiceRecord,
  PaymentAllocation,
  PaymentRecord,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const PaymentsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();
  const canViewPayments = can('payments', 'view');

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [custId, setCustId] = useState(searchParams.get('customerId') ?? '');
  const [method, setMethod] = useState<PaymentRecord['method']>('Bank Transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [allocMap, setAllocMap] = useState<Record<string, number>>({});
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewPayments) return;
    try {
      const [pRes, iRes, cRes] = await Promise.allSettled([
        apiRequest<{ items: BackendPaymentPayload[] }>('/payments?pageSize=100'),
        apiRequest<{ items: BackendInvoicePayload[] }>('/invoices?pageSize=100'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
      ]);
      if (pRes.status === 'fulfilled') {
        setPayments((pRes.value.items ?? []).map(backendPaymentToFrontend));
      }
      if (iRes.status === 'fulfilled') {
        setInvoices((iRes.value.items ?? []).map(backendInvoiceToFrontend));
      }
      if (cRes.status === 'fulfilled') {
        const custList = (cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c));
        setCustomers(custList);
        setCustId((prev) => prev || searchParams.get('customerId') || custList[0]?.id || '');
      }
    } catch (err) {
      addToast({
        title: 'Failed to load payments',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewPayments, addToast, searchParams]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openInvoicesForCustomer = useMemo(
    () => invoices.filter((i) => i.customerId === custId && i.outstandingAmount > 0),
    [invoices, custId]
  );

  useEffect(() => {
    const paramCust = searchParams.get('customerId');
    if (paramCust) {
      setCustId(paramCust);
      setDrawerOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    const nextMap: Record<string, number> = {};
    let total = 0;
    openInvoicesForCustomer.forEach((inv) => {
      nextMap[inv.id] = inv.outstandingAmount;
      total += inv.outstandingAmount;
    });
    setAllocMap(nextMap);
    setPaymentAmount(total);
  }, [custId, openInvoicesForCustomer.length]);

  if (!tenant) return null;

  if (!can('payments', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Payments' }]} title="Payments" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Payments Restricted" description="Your role does not permit viewing payment settlements." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const openModal = () => {
    setErrorMsg(null);
    setReference(`TXN-${Date.now().toString().slice(-6)}`);
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!custId) {
      setErrorMsg('Select a customer before recording payment.');
      return;
    }
    if (Number(paymentAmount) <= 0) {
      setErrorMsg('Payment amount must be greater than zero.');
      return;
    }
    const allocations: PaymentAllocation[] = openInvoicesForCustomer
      .filter((inv) => (allocMap[inv.id] ?? 0) > 0)
      .map((inv) => ({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        allocatedAmount: Number(allocMap[inv.id] ?? 0),
      }));

    setSubmitting(true);
    try {
      await apiRequest<BackendPaymentPayload>('/payments', {
        method: 'POST',
        body: {
          customerId: custId,
          amount: Number(paymentAmount),
          paymentMethod: frontendPaymentMethodToBackend(method),
          transactionReference: reference.trim() || undefined,
          remarks: notes.trim() || undefined,
          allocations: allocations.map((a) => ({
            invoiceId: a.invoiceId,
            allocatedAmount: a.allocatedAmount,
          })),
        },
      });
      addToast({ title: 'Payment posted & ledger updated', tone: 'success' });
      setDrawerOpen(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Payments' }]}
        title="Payments & Invoice Allocation"
        description={`Record full or partial settlements across one or multiple customer invoices in ${tenant.name}.`}
        badge={<StatusPill tone="accent">{payments.length} Payments</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2">
            {can('payments', 'create') && (
              <Button size="sm" onClick={openModal}>
                <Plus className="w-3.5 h-3.5" /> Record Payment
              </Button>
            )}
          </div>
        }
      />

      <Card className="overflow-hidden">
        {payments.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<Wallet className="w-6 h-6" />} title="No payments recorded yet" description="Record a customer payment to settle open invoices and update ledger balances." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Payment # & Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Method & Ref</th>
                  <th className="py-3 px-4">Allocated Invoices</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-mono font-bold text-slate-900">{p.paymentNumber}</p>
                      <p className="text-[13px] text-slate-600">{p.date}</p>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{p.customerName}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">{p.method}</p>
                      <p className="text-[11px] font-mono text-slate-500">{p.reference}</p>
                    </td>
                    <td className="py-3 px-4">
                      {p.allocations.length === 0 ? (
                        <span className="text-slate-400">On-Account</span>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.allocations.map((a) => (
                            <StatusPill key={a.invoiceId} tone="success" hideIcon>
                              {a.invoiceNumber}: {fmt(a.allocatedAmount)}
                            </StatusPill>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-emerald-700">
                      {fmt(p.amount)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Button
                        variant="outline"
                        size="sm"
                        title="Print Payment Receipt"
                        onClick={() => {
                          const win = window.open('', '_blank', 'width=900,height=760');
                          if (!win) return;
                          const allocRows = p.allocations.length
                            ? p.allocations
                                .map(
                                  (a) =>
                                    `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:600;">${a.invoiceNumber}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">${fmt(a.allocatedAmount)}</td></tr>`
                                )
                                .join('')
                            : `<tr><td colspan="2" style="padding:10px 12px;color:#64748b;">On-Account Customer Settlement</td></tr>`;
                          win.document.write(`
                            <!doctype html>
                            <html>
                              <head>
                                <title>Payment Receipt — ${p.paymentNumber}</title>
                                <style>
                                  @page { size: A4; margin: 16mm; }
                                  * { box-sizing: border-box; }
                                  body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #fff; }
                                  .sheet { max-width: 780px; margin: 0 auto; }
                                  .top-bar { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 2px solid #1e293b; margin-bottom: 20px; }
                                  .company-name { font-size: 18px; font-weight: 800; margin: 0; }
                                  .company-meta { font-size: 11px; color: #64748b; margin: 4px 0 0; }
                                  .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #4f46e5; margin: 0; text-align: right; }
                                  .doc-num { font-size: 18px; font-weight: 800; font-family: monospace; margin: 4px 0; text-align: right; }
                                  .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; margin-bottom: 18px; font-size: 12px; }
                                  .kv-row { display: flex; justify-content: space-between; margin-bottom: 5px; }
                                  .kv-row:last-child { margin-bottom: 0; }
                                  table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0; margin-bottom: 18px; }
                                  th { background: #f1f5f9; padding: 10px 12px; text-align: left; border-bottom: 1px solid #cbd5e1; font-size: 11px; text-transform: uppercase; }
                                  .total-box { border: 1px solid #a7f3d0; background: #ecfdf5; border-radius: 8px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 28px; }
                                  .signoffs { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 36px; font-size: 11px; color: #475569; }
                                  .sign-card { border-top: 1px solid #94a3b8; padding-top: 8px; }
                                  @media print { body { padding: 0; } }
                                </style>
                              </head>
                              <body>
                                <div class="sheet">
                                  <div class="top-bar">
                                    <div>
                                      <p class="company-name">${tenant.name}</p>
                                      <p class="company-meta">Accounts Receivable Receipt &bull; ${tenant.code}</p>
                                    </div>
                                    <div>
                                      <p class="doc-title">Payment Receipt</p>
                                      <p class="doc-num">${p.paymentNumber}</p>
                                    </div>
                                  </div>
                                  <div class="panel">
                                    <div class="kv-row"><span style="color:#64748b;">Customer</span><strong>${p.customerName}</strong></div>
                                    <div class="kv-row"><span style="color:#64748b;">Payment Date</span><strong>${p.date}</strong></div>
                                    <div class="kv-row"><span style="color:#64748b;">Method</span><strong>${p.method}</strong></div>
                                    <div class="kv-row"><span style="color:#64748b;">Reference</span><strong style="font-family:monospace;">${p.reference}</strong></div>
                                  </div>
                                  <table>
                                    <thead>
                                      <tr>
                                        <th>Allocated Invoice</th>
                                        <th style="text-align:right;">Allocated Amount</th>
                                      </tr>
                                    </thead>
                                    <tbody>${allocRows}</tbody>
                                  </table>
                                  <div class="total-box">
                                    <span style="font-size:13px;font-weight:700;color:#065f46;">Total Amount Received</span>
                                    <span style="font-size:20px;font-weight:800;color:#047857;">${fmt(p.amount)}</span>
                                  </div>
                                  <div class="signoffs">
                                    <div class="sign-card"><strong>Recorded By</strong>${p.recordedBy}</div>
                                    <div class="sign-card"><strong>Authorized Signatory</strong>${tenant.name}</div>
                                  </div>
                                </div>
                              </body>
                            </html>
                          `);
                          win.document.close();
                          win.focus();
                          win.print();
                        }}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Record Payment & Multi-Invoice Allocation Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Record Customer Payment"
        subtitle="Allocate settlement across one or more open invoices"
        widthClass="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Customer</label>
            <select
              value={custId}
              onChange={(e) => setCustId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.businessName}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Payment Amount ({tenant.currency})
              </label>
              <input
                type="number"
                min={1}
                required
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentRecord['method'])}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {(['Bank Transfer', 'Card', 'UPI', 'Cash', 'Cheque'] as const).map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reference #</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-200">
            <p className="font-bold text-slate-900">
              Allocate to Open Invoices ({openInvoicesForCustomer.length})
            </p>
            {openInvoicesForCustomer.length === 0 ? (
              <p className="text-slate-500">No unpaid invoices for this customer; payment will post on-account.</p>
            ) : (
              openInvoicesForCustomer.map((inv) => (
                <div key={inv.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</p>
                    <p className="text-slate-500">
                      Outstanding: {fmt(inv.outstandingAmount)} • Due {inv.dueDate}
                    </p>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={inv.outstandingAmount}
                    value={allocMap[inv.id] ?? 0}
                    onChange={(e) => {
                      const next = { ...allocMap, [inv.id]: Number(e.target.value) };
                      setAllocMap(next);
                      const sum = Object.values(next).reduce((a, b) => a + b, 0);
                      setPaymentAmount(sum);
                    }}
                    className="w-32 h-8 px-2.5 rounded-lg border border-slate-200 text-right tabular-nums"
                  />
                </div>
              ))
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Posting...' : 'Post Payment & Update Ledger'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
