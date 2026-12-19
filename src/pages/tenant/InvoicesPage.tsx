import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Plus, Printer, Receipt, Wallet } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { CommercialLineItem, InvoiceRecord, InvoiceStatus } from '@/types/erp';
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
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

export const InvoicesPage: React.FC = () => {
  const navigate = useNavigate();
  const invoices = useAppStore((s) => s.tenantInvoices[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const products = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const createInvoice = useAppStore((s) => s.createInvoice);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();

  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [formError, setFormError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [previewInv, setPreviewInv] = useState<InvoiceRecord | null>(null);

  const [custId, setCustId] = useState('');
  const [dueDate, setDueDate] = useState('2026-12-25');
  const [terms, setTerms] = useState('Net 15 Days');
  const [lines, setLines] = useState<CommercialLineItem[]>([]);

  const filtered = useMemo(
    () => invoices.filter((i) => statusFilter === 'all' || i.status === statusFilter),
    [invoices, statusFilter]
  );

  if (!tenant) return null;

  if (!can('invoices', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Invoices' }]} title="Invoices" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Invoices Restricted" description="Your role does not permit viewing customer invoices." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const totalBilled = invoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalPaid = invoices.reduce((s, i) => s + i.paidAmount, 0);
  const totalOutstanding = invoices.reduce((s, i) => s + i.outstandingAmount, 0);

  const openNew = () => {
    const firstProd = products[0];
    const firstVar = firstProd?.variants[0];
    setCustId(customers[0]?.id ?? '');
    setDueDate('2026-12-25');
    setTerms('Net 15 Days');
    setFormError(null);
    setLines(
      firstProd && firstVar
        ? [
            {
              id: `il-${Date.now()}`,
              productId: firstProd.id,
              productName: firstProd.name,
              variantId: firstVar.id,
              sku: firstVar.sku,
              unit: firstProd.unit,
              quantity: 2,
              unitPrice: firstVar.sellingPrice,
              discountPct: 0,
              taxPct: firstProd.taxPercent,
            },
          ]
        : []
    );
    setCreateOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      setFormError('Add at least one invoice line item before posting.');
      return;
    }
    setFormError(null);
    createInvoice({ customerId: custId, lines, dueDate, terms });
    setCreateOpen(false);
  };

  const toneForStatus = (st: InvoiceStatus) => {
    if (st === 'Paid') return 'success';
    if (st === 'Partially Paid') return 'info';
    if (st === 'Overdue') return 'danger';
    return 'warning';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Invoices' }]}
        title="Customer Invoices"
        description={`Issue invoices, track due dates and balances, and link settlements in ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2">
            {can('payments', 'create') && (
              <Button variant="outline" size="sm" onClick={() => navigate('/payments')}>
                <Wallet className="w-3.5 h-3.5" /> Record Payment
              </Button>
            )}
            {can('invoices', 'create') && (
              <Button size="sm" onClick={openNew}>
                <Plus className="w-3.5 h-3.5" /> New Invoice
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total Invoiced" value={fmt(totalBilled)} subtitle={`${invoices.length} invoices`} icon={<Receipt className="w-4 h-4" />} />
        <StatCard label="Total Collected" value={fmt(totalPaid)} deltaTone="positive" icon={<Wallet className="w-4 h-4" />} />
        <StatCard label="Outstanding Balance" value={fmt(totalOutstanding)} deltaTone={totalOutstanding > 0 ? 'warning' : 'positive'} icon={<Receipt className="w-4 h-4" />} />
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {(['all', 'Unpaid', 'Partially Paid', 'Paid', 'Overdue'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
              statusFilter === st ? 'bg-accent text-white border-accent' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            )}
          >
            {st === 'all' ? `All (${invoices.length})` : st}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<Receipt className="w-6 h-6" />} title="No invoices in view" description="Post an invoice directly or from a Sales Order." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Invoice # & Customer</th>
                  <th className="py-3 px-4">Issue / Due</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Outstanding</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</p>
                      <p className="font-medium text-slate-700">{inv.customerName}</p>
                      {inv.orderNumber && (
                        <p className="text-[11px] font-mono text-slate-400">Order: {inv.orderNumber}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      <p>{inv.issueDate}</p>
                      <p className="text-[13px] text-slate-600">Due: {inv.dueDate}</p>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">{fmt(inv.grandTotal)}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-700 font-medium">{fmt(inv.paidAmount)}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900">{fmt(inv.outstandingAmount)}</td>
                    <td className="py-3 px-4">
                      <StatusPill tone={toneForStatus(inv.status)}>{inv.status}</StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setPreviewInv(inv)}>
                          <Printer className="w-3.5 h-3.5" /> PDF
                        </Button>
                        {inv.outstandingAmount > 0 && can('payments', 'create') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/payments?customerId=${inv.customerId}`)}
                          >
                            Pay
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

      {/* New Invoice Modal */}
      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Direct Invoice" size="lg">
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer</label>
              <select value={custId} onChange={(e) => setCustId(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                {customers.map((c) => <option key={c.id} value={c.id}>{c.businessName}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Terms</label>
              <input type="text" value={terms} onChange={(e) => setTerms(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
          </div>

          <LineItemsEditor
            lines={lines}
            onChange={(next) => {
              setLines(next);
              if (next.length > 0) setFormError(null);
            }}
            products={products}
            tenant={tenant}
          />

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Post Invoice</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Invoice Print Preview */}
      <Drawer
        open={Boolean(previewInv)}
        onClose={() => setPreviewInv(null)}
        title={`Invoice Preview — ${previewInv?.invoiceNumber ?? ''}`}
        widthClass="max-w-xl"
        footer={
          <Button
            size="sm"
            onClick={() =>
              addToast({
                title: `Invoice PDF ready (${previewInv?.invoiceNumber})`,
                tone: 'info',
              })
            }
          >
            <Printer className="w-3.5 h-3.5" /> Print Invoice
          </Button>
        }
      >
        {previewInv && (
          <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-4 text-sm">
            <div className="flex justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="text-base font-bold text-slate-900">{tenant.name}</p>
                <p className="text-slate-500">{tenant.legalName}</p>
              </div>
              <div className="text-right">
                <p className="font-mono font-bold text-slate-900">{previewInv.invoiceNumber}</p>
                <p className="text-slate-500">Issued: {previewInv.issueDate} • Due: {previewInv.dueDate}</p>
              </div>
            </div>
            <div>
              <p className="text-slate-500">Billed To</p>
              <p className="font-bold text-slate-900">{previewInv.customerName}</p>
            </div>
            <div className="space-y-1 text-right pt-2 border-t border-slate-200">
              <p>Grand Total: <strong>{fmt(previewInv.grandTotal)}</strong></p>
              <p className="text-emerald-700">Paid: <strong>{fmt(previewInv.paidAmount)}</strong></p>
              <p className="text-sm font-bold text-slate-900">Outstanding: {fmt(previewInv.outstandingAmount)}</p>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
