import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, Plus, Wallet } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { PaymentAllocation, PaymentRecord } from '@/types/erp';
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
  const payments = useAppStore((s) => s.tenantPayments[s.activeTenantId] ?? []);
  const invoices = useAppStore((s) => s.tenantInvoices[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const recordPayment = useAppStore((s) => s.recordPayment);
  const { tenant, can } = usePermissions();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [custId, setCustId] = useState(searchParams.get('customerId') ?? customers[0]?.id ?? '');
  const [method, setMethod] = useState<PaymentRecord['method']>('Bank Transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [allocMap, setAllocMap] = useState<Record<string, number>>({});
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const allocations: PaymentAllocation[] = openInvoicesForCustomer
      .filter((inv) => (allocMap[inv.id] ?? 0) > 0)
      .map((inv) => ({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        allocatedAmount: Number(allocMap[inv.id] ?? 0),
      }));

    const res = recordPayment({
      customerId: custId,
      amount: Number(paymentAmount),
      method,
      reference,
      notes,
      allocations,
    });
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Failed to record payment.');
      return;
    }
    setDrawerOpen(false);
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
            {can('customer_ledger', 'view') && (
              <Button variant="outline" size="sm" onClick={() => navigate('/customer-ledger')}>
                View Customer Ledger
              </Button>
            )}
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
            <Button type="submit">Post Payment & Update Ledger</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
