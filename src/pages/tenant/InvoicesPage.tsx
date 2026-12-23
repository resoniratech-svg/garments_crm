import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, Lock, Plus, Printer, Receipt, Search, Wallet } from 'lucide-react';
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

export const InvoicesPage: React.FC = () => {
  const navigate = useNavigate();
  const invoices = useAppStore((s) => s.tenantInvoices[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const products = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const createInvoice = useAppStore((s) => s.createInvoice);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();

  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [search, setSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewingInv, setViewingInv] = useState<InvoiceRecord | null>(null);
  const [previewInv, setPreviewInv] = useState<InvoiceRecord | null>(null);

  const [custId, setCustId] = useState('');
  const [dueDate, setDueDate] = useState('2026-12-25');
  const [terms, setTerms] = useState('Net 15 Days');
  const [lines, setLines] = useState<CommercialLineItem[]>([]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((i) => {
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!q) return true;
      return (
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q) ||
        (i.orderNumber && i.orderNumber.toLowerCase().includes(q)) ||
        i.lines.some((l) => l.sku.toLowerCase().includes(q) || l.productName.toLowerCase().includes(q))
      );
    });
  }, [invoices, statusFilter, search]);

  const activeViewingInv = viewingInv
    ? invoices.find((i) => i.id === viewingInv.id) ?? viewingInv
    : null;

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

      <Card>
        <CardContent className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice #, order #, or customer..."
              aria-label="Search invoices"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter by Invoice Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | InvoiceStatus)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses ({invoices.length})</option>
              {(['Unpaid', 'Partially Paid', 'Paid', 'Overdue'] as const).map((st) => (
                <option key={st} value={st}>
                  {st} ({invoices.filter((i) => i.status === st).length})
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<Receipt className="w-6 h-6" />} title="No invoices in view" description="Post an invoice directly or adjust your active filters." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Issue Date</th>
                  <th className="py-3 px-4">Due Date</th>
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
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingInv(inv)}
                        className="font-mono font-semibold text-accent hover:underline"
                      >
                        {inv.invoiceNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {inv.customerName}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-600 whitespace-nowrap">
                      {inv.issueDate}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-600 whitespace-nowrap">
                      {inv.dueDate}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(inv.grandTotal)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                      {fmt(inv.paidAmount)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(inv.outstandingAmount)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill tone={toneForStatus(inv.status)}>{inv.status}</StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setViewingInv(inv)}
                        title="View invoice details"
                        aria-label={`View invoice ${inv.invoiceNumber}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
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

      {/* Invoice Details Modal */}
      <Drawer
        open={Boolean(activeViewingInv)}
        onClose={() => setViewingInv(null)}
        title={activeViewingInv ? `Invoice ${activeViewingInv.invoiceNumber}` : 'Invoice Details'}
        subtitle={activeViewingInv?.customerName ?? ''}
        size="lg"
        footer={
          activeViewingInv ? (
            <div className="flex items-center justify-between gap-2 flex-wrap w-full">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewInv(activeViewingInv)}
              >
                <Printer className="w-3.5 h-3.5" /> Preview PDF
              </Button>
              {activeViewingInv.outstandingAmount > 0 && can('payments', 'create') && (
                <Button
                  size="sm"
                  onClick={() => {
                    setViewingInv(null);
                    navigate(`/payments?customerId=${activeViewingInv.customerId}`);
                  }}
                >
                  <Wallet className="w-3.5 h-3.5" /> Record Payment
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {activeViewingInv && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusPill tone={toneForStatus(activeViewingInv.status)}>
                {activeViewingInv.status}
              </StatusPill>
              {activeViewingInv.orderNumber && (
                <StatusPill tone="neutral" hideIcon>
                  Order: {activeViewingInv.orderNumber}
                </StatusPill>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div>
                <p className="text-xs text-slate-500">Customer</p>
                <p className="font-semibold text-slate-900 mt-0.5">{activeViewingInv.customerName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Issue Date</p>
                <p className="font-mono text-slate-800 mt-0.5">{activeViewingInv.issueDate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Due Date</p>
                <p className="font-mono text-slate-800 mt-0.5">{activeViewingInv.dueDate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Terms</p>
                <p className="font-medium text-slate-800 mt-0.5">{activeViewingInv.terms || '—'}</p>
              </div>
            </div>

            {activeViewingInv.lines.length > 0 && (
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                      <th className="py-2.5 px-3">Item</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-3 text-right">Disc</th>
                      <th className="py-2.5 px-3 text-right">Tax</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeViewingInv.lines.map((l) => {
                      const lineNet = l.quantity * l.unitPrice * (1 - (l.discountPct || 0) / 100);
                      const lineTotal = lineNet * (1 + (l.taxPct || 0) / 100);
                      return (
                        <tr key={l.id}>
                          <td className="py-2.5 px-3">
                            <p className="font-medium text-slate-900">{l.productName}</p>
                            <p className="text-xs font-mono text-slate-500">{l.sku}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{l.quantity}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{fmt(l.unitPrice)}</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{l.discountPct}%</td>
                          <td className="py-2.5 px-3 text-right tabular-nums">{l.taxPct}%</td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900">
                            {fmt(lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <div className="text-right space-y-1 min-w-[210px]">
                <p className="text-slate-600">
                  Subtotal: <strong className="text-slate-900">{fmt(activeViewingInv.subtotal)}</strong>
                </p>
                <p className="text-slate-600">
                  Discount: <strong className="text-slate-900">-{fmt(activeViewingInv.discountTotal)}</strong>
                </p>
                <p className="text-slate-600">
                  Tax: <strong className="text-slate-900">{fmt(activeViewingInv.taxTotal)}</strong>
                </p>
                <p className="text-slate-900 font-semibold pt-1 border-t border-slate-200">
                  Grand Total: {fmt(activeViewingInv.grandTotal)}
                </p>
                <p className="text-emerald-700">
                  Paid: <strong>{fmt(activeViewingInv.paidAmount)}</strong>
                </p>
                <p className="text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                  Outstanding: {fmt(activeViewingInv.outstandingAmount)}
                </p>
              </div>
            </div>
          </div>
        )}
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
