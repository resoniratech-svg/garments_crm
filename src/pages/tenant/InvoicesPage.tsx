import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, Lock, Plus, Printer, Receipt, Search, Wallet } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { getTenantTodayDate } from '@/utils/date';
import { apiRequest } from '@/services/apiClient';
import {
  BackendInvoicePayload,
  backendInvoiceToFrontend,
} from '@/services/salesBillingMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import { BackendProductPayload, backendProductToFrontend } from '@/services/catalogInventoryMapper';
import {
  CommercialLineItem,
  CustomerRecord,
  InvoiceRecord,
  InvoiceStatus,
  ProductRecord,
} from '@/types/erp';
import { LineItemsEditor } from '@/components/sales/LineItemsEditor';
import { TenantLogoMark } from '@/components/branding/Logos';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, scopeOf, directReportIds } = usePermissions();
  const canViewInvoices = can('invoices', 'view');

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const tenantToday = getTenantTodayDate(tenant?.timezone);
  const addDaysIso = (baseIso: string, days: number) => {
    const dt = new Date(`${baseIso}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };

  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [search, setSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewingInv, setViewingInv] = useState<InvoiceRecord | null>(null);
  const [previewInv, setPreviewInv] = useState<InvoiceRecord | null>(null);

  const [custId, setCustId] = useState('');
  const [dueDate, setDueDate] = useState(() => addDaysIso(tenantToday, 15));
  const [terms, setTerms] = useState('Net 15 Days');
  const [lines, setLines] = useState<CommercialLineItem[]>([]);

  const loadData = useCallback(async () => {
    if (!canViewInvoices) return;
    try {
      const [iRes, cRes, pRes] = await Promise.allSettled([
        apiRequest<{ items: BackendInvoicePayload[] }>('/invoices?pageSize=100'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
      ]);
      if (iRes.status === 'fulfilled') {
        setInvoices((iRes.value.items ?? []).map(backendInvoiceToFrontend));
      }
      setInvoicesLoaded(true);
      if (cRes.status === 'fulfilled') {
        setCustomers((cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
      }
      if (pRes.status === 'fulfilled') {
        setProducts((pRes.value.items ?? []).map((p: BackendProductPayload) => backendProductToFrontend(p)));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load invoices',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewInvoices, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!invoicesLoaded) return;
    const targetInvoiceId = searchParams.get('invoiceId');
    if (!targetInvoiceId) return;

    const clearInvoiceParam = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('invoiceId');
      setSearchParams(next, { replace: true });
    };

    const match = invoices.find((i) => i.id === targetInvoiceId);
    if (match) {
      setViewingInv(match);
      clearInvoiceParam();
      return;
    }

    let active = true;
    apiRequest<BackendInvoicePayload>(`/invoices/${encodeURIComponent(targetInvoiceId)}`)
      .then((inv) => {
        if (!active) return;
        setViewingInv(backendInvoiceToFrontend(inv));
      })
      .catch(() => {})
      .finally(() => {
        if (active) clearInvoiceParam();
      });
    return () => {
      active = false;
    };
  }, [invoicesLoaded, invoices, searchParams, setSearchParams]);

  const invoiceScope = scopeOf('invoices');
  const scopedInvoices = useMemo(() => {
    if (!user || !invoiceScope) return [];
    if (user.roleCategory === 'company_super_admin' || invoiceScope === 'company') {
      return invoices;
    }
    if (invoiceScope === 'branch' && user.branchId) {
      return invoices.filter((i) => i.branchId === user.branchId);
    }
    if (invoiceScope === 'direct_reports') {
      return invoices.filter(
        (i) => i.ownerId === user.id || directReportIds.includes(i.ownerId)
      );
    }
    return invoices.filter((i) => i.ownerId === user.id);
  }, [invoices, user, invoiceScope, directReportIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedInvoices.filter((i) => {
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!q) return true;
      return (
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.customerName.toLowerCase().includes(q) ||
        (i.orderNumber && i.orderNumber.toLowerCase().includes(q)) ||
        i.lines.some((l) => l.sku.toLowerCase().includes(q) || l.productName.toLowerCase().includes(q))
      );
    });
  }, [scopedInvoices, statusFilter, search]);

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
  const totalBilled = scopedInvoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalPaid = scopedInvoices.reduce((s, i) => s + i.paidAmount, 0);
  const totalOutstanding = scopedInvoices.reduce((s, i) => s + i.outstandingAmount, 0);

  const openNew = () => {
    const firstProd = products[0];
    const firstVar = firstProd?.variants[0];
    setCustId(customers[0]?.id ?? '');
    setDueDate(addDaysIso(tenantToday, 15));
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custId) {
      setFormError('Select a customer before posting the invoice.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one invoice line item before posting.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await apiRequest<BackendInvoicePayload>('/invoices', {
        method: 'POST',
        body: {
          customerId: custId,
          dueDate,
          paymentTerms: terms.trim() || undefined,
          lines: lines.map((l) => ({
            productId: l.productId,
            productVariantId: l.variantId,
            description: l.productName,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPercentage: l.discountPct || 0,
            taxRate: l.taxPct || 0,
          })),
        },
      });
      addToast({ title: 'Invoice posted successfully', tone: 'success' });
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to post invoice.');
    } finally {
      setSubmitting(false);
    }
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
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Posting...' : 'Post Invoice'}
            </Button>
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
        title={`Invoice Document — ${previewInv?.invoiceNumber ?? ''}`}
        subtitle="A4 commercial tax invoice preview ready for print or PDF export"
        widthClass="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewInv(null)}
            >
              Close
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (!previewInv) return;
                const cust = customers.find((c) => c.id === previewInv.customerId);
                const win = window.open('', '_blank', 'width=920,height=780');
                if (win) {
                  const esc = (s: string) =>
                    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                  const rowsHtml = previewInv.lines
                    .map((l, idx) => {
                      const lineNet = l.quantity * l.unitPrice * (1 - (l.discountPct || 0) / 100);
                      const lineTotal = lineNet * (1 + (l.taxPct || 0) / 100);
                      return `<tr>
                        <td class="num">${idx + 1}</td>
                        <td><div class="item-name">${esc(l.productName)}</div><div class="item-sku">${esc(l.sku)}</div></td>
                        <td class="right num">${l.quantity} ${esc(l.unit)}</td>
                        <td class="right num">${esc(fmt(l.unitPrice))}</td>
                        <td class="right num">${l.discountPct}%</td>
                        <td class="right num">${l.taxPct}%</td>
                        <td class="right num bold">${esc(fmt(lineTotal))}</td>
                      </tr>`;
                    })
                    .join('');
                  const logoHtml = tenant.logoUrl
                    ? `<img src="${tenant.logoUrl}" alt="${esc(tenant.name)}" class="logo-img" />`
                    : `<div class="logo-badge">${esc(tenant.code.slice(0, 2))}</div>`;
                  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(previewInv.invoiceNumber)} — Invoice</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 24px; font-size: 12.5px; line-height: 1.45; background: #fff; }
    .sheet { max-width: 780px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 16px; }
    .brand { display: flex; align-items: flex-start; gap: 12px; }
    .logo-img { width: 42px; height: 42px; border-radius: 8px; object-fit: cover; border: 1px solid #e2e8f0; background: #0f172a; }
    .logo-badge { width: 42px; height: 42px; border-radius: 8px; background: #0f172a; color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: 14px; }
    .brand-name { font-size: 17px; font-weight: 700; margin: 0; }
    .muted { color: #64748b; font-size: 11.5px; margin: 2px 0 0; }
    .doc-meta { text-align: right; }
    .doc-type { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: ${tenant.theme.accent}; margin: 0; }
    .doc-num { font-family: ui-monospace, monospace; font-size: 16px; font-weight: 700; margin: 2px 0 4px; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 16px; }
    .box-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin: 0 0 4px; }
    .cust-name { font-size: 14px; font-weight: 700; margin: 0 0 3px; }
    .meta-grid p { margin: 2px 0; font-size: 12px; }
    .meta-right { text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th { background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 10px; font-size: 11.5px; font-weight: 600; color: #334155; text-align: left; }
    td { border: 1px solid #e2e8f0; padding: 8px 10px; vertical-align: top; }
    .right { text-align: right; }
    .num { font-variant-numeric: tabular-nums; }
    .bold { font-weight: 700; }
    .item-name { font-weight: 600; color: #0f172a; }
    .item-sku { font-family: ui-monospace, monospace; font-size: 11px; color: #64748b; margin-top: 2px; }
    .bottom-grid { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-bottom: 24px; }
    .notes { flex: 1; font-size: 11.5px; color: #475569; }
    .notes h4 { font-size: 12px; color: #0f172a; margin: 0 0 4px; }
    .notes p { margin: 2px 0 8px; }
    .totals { min-width: 240px; font-size: 12.5px; }
    .tot-row { display: flex; justify-content: space-between; padding: 3px 0; color: #475569; }
    .tot-paid { display: flex; justify-content: space-between; padding: 3px 0; color: #047857; font-weight: 600; }
    .tot-grand { display: flex; justify-content: space-between; padding-top: 8px; margin-top: 6px; border-top: 2px solid #cbd5e1; font-size: 14.5px; font-weight: 700; color: #0f172a; }
    .sigs { display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 18px; margin-top: 18px; font-size: 11.5px; color: #475569; }
    .sig-line { margin-top: 34px; border-top: 1px solid #94a3b8; padding-top: 4px; width: 170px; }
    .sig-right { text-align: right; }
    .sig-right .sig-line { margin-left: auto; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        ${logoHtml}
        <div>
          <p class="brand-name">${esc(tenant.name)}</p>
          <p class="muted">${esc(tenant.legalName)}</p>
          <p class="muted">${esc(tenant.sectorDescriptor)}</p>
        </div>
      </div>
      <div class="doc-meta">
        <p class="doc-type">Tax Invoice</p>
        <p class="doc-num">${esc(previewInv.invoiceNumber)}</p>
        <p class="muted">Issue Date: ${esc(previewInv.issueDate)}</p>
        <p class="muted">Due Date: ${esc(previewInv.dueDate)}</p>
      </div>
    </div>
    <div class="meta-grid">
      <div>
        <p class="box-label">Billed To</p>
        <p class="cust-name">${esc(previewInv.customerName)}</p>
        ${cust?.contactPerson ? `<p>Attn: ${esc(cust.contactPerson)}</p>` : ''}
        ${cust?.city || cust?.phone ? `<p>${esc([cust?.city, cust?.phone].filter(Boolean).join(' • '))}</p>` : ''}
        ${cust?.taxId ? `<p>GSTIN / Tax ID: ${esc(cust.taxId)}</p>` : ''}
      </div>
      <div class="meta-right">
        <p class="box-label">Invoice Details</p>
        ${previewInv.orderNumber ? `<p>Sales Order: <strong>${esc(previewInv.orderNumber)}</strong></p>` : ''}
        <p>Payment Terms: <strong>${esc(previewInv.terms || 'Net 15 Days')}</strong></p>
        <p>Status: <strong>${esc(previewInv.status)}</strong></p>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th style="width:36px">#</th>
          <th>Item &amp; Variant (SKU)</th>
          <th class="right">Qty</th>
          <th class="right">Rate</th>
          <th class="right">Disc</th>
          <th class="right">Tax</th>
          <th class="right">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="bottom-grid">
      <div class="notes">
        <h4>Terms &amp; Payment Instructions</h4>
        <p>1. Please quote invoice number <strong>${esc(previewInv.invoiceNumber)}</strong> on all remittances.<br/>2. Payment is due on or before ${esc(previewInv.dueDate)}.</p>
      </div>
      <div class="totals">
        <div class="tot-row"><span>Subtotal</span><strong class="num">${esc(fmt(previewInv.subtotal))}</strong></div>
        <div class="tot-row"><span>Discount</span><strong class="num">-${esc(fmt(previewInv.discountTotal))}</strong></div>
        <div class="tot-row"><span>Tax (GST)</span><strong class="num">${esc(fmt(previewInv.taxTotal))}</strong></div>
        <div class="tot-row bold" style="border-top:1px solid #e2e8f0;padding-top:5px;margin-top:4px;"><span>Grand Total</span><span class="num">${esc(fmt(previewInv.grandTotal))}</span></div>
        <div class="tot-paid"><span>Amount Paid</span><span class="num">${esc(fmt(previewInv.paidAmount))}</span></div>
        <div class="tot-grand"><span>Outstanding</span><span class="num">${esc(fmt(previewInv.outstandingAmount))}</span></div>
      </div>
    </div>
    <div class="sigs">
      <div>
        <div>Received By</div>
        <div class="sig-line">Customer Signature</div>
      </div>
      <div class="sig-right">
        <div>For ${esc(tenant.name)}</div>
        <div class="sig-line">Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`);
                  win.document.close();
                  win.focus();
                  win.print();
                  return;
                }
                addToast({
                  title: `Invoice PDF ready (${previewInv.invoiceNumber})`,
                  tone: 'info',
                });
              }}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </Button>
          </div>
        }
      >
        {previewInv && (() => {
          const cust = customers.find((c) => c.id === previewInv.customerId);
          return (
            <div className="p-6 rounded-xl border border-slate-200 bg-white space-y-5 text-sm shadow-sm">
              {/* Seller Header */}
              <div className="flex justify-between items-start gap-4 border-b border-slate-200 pb-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-navy-900 flex items-center justify-center shrink-0">
                    <TenantLogoMark tenant={tenant} size={36} />
                  </div>
                  <div>
                    <p className="text-base font-bold text-slate-900">{tenant.name}</p>
                    <p className="text-xs text-slate-600">{tenant.legalName}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{tenant.sectorDescriptor}</p>
                  </div>
                </div>
                <div className="text-right space-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-accent">
                    Tax Invoice
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {previewInv.invoiceNumber}
                  </p>
                  <p className="text-xs text-slate-500">
                    Issue Date: <span className="font-mono text-slate-700">{previewInv.issueDate}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Due Date: <span className="font-mono text-slate-700">{previewInv.dueDate}</span>
                  </p>
                </div>
              </div>

              {/* Billed To & Invoice Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-slate-500">
                    Billed To
                  </p>
                  <p className="text-sm font-bold text-slate-900">{previewInv.customerName}</p>
                  {cust?.contactPerson && (
                    <p className="text-slate-600">Attn: {cust.contactPerson}</p>
                  )}
                  {(cust?.city || cust?.phone) && (
                    <p className="text-slate-600">
                      {[cust?.city, cust?.phone].filter(Boolean).join(' • ')}
                    </p>
                  )}
                  {cust?.taxId && (
                    <p className="font-mono text-slate-700">GSTIN / Tax ID: {cust.taxId}</p>
                  )}
                </div>
                <div className="space-y-1 sm:text-right">
                  <p className="font-semibold uppercase tracking-wider text-slate-500">
                    Invoice Details
                  </p>
                  {previewInv.orderNumber && (
                    <p className="text-slate-700">
                      Sales Order: <strong className="font-mono text-slate-900">{previewInv.orderNumber}</strong>
                    </p>
                  )}
                  <p className="text-slate-700">
                    Payment Terms: <strong className="text-slate-900">{previewInv.terms || 'Net 15 Days'}</strong>
                  </p>
                  <div className="pt-0.5 flex sm:justify-end">
                    <StatusPill tone={toneForStatus(previewInv.status)}>
                      {previewInv.status}
                    </StatusPill>
                  </div>
                </div>
              </div>

              {/* Line Items */}
              {previewInv.lines.length > 0 && (
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/90 border-b border-slate-200 font-semibold text-slate-700">
                        <th className="py-2.5 px-3">#</th>
                        <th className="py-2.5 px-3">Item & Variant (SKU)</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Rate</th>
                        <th className="py-2.5 px-3 text-right">Disc</th>
                        <th className="py-2.5 px-3 text-right">Tax</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewInv.lines.map((l, idx) => {
                        const lineNet = l.quantity * l.unitPrice * (1 - (l.discountPct || 0) / 100);
                        const lineTotal = lineNet * (1 + (l.taxPct || 0) / 100);
                        return (
                          <tr key={l.id}>
                            <td className="py-2.5 px-3 text-slate-500 tabular-nums">{idx + 1}</td>
                            <td className="py-2.5 px-3">
                              <p className="font-semibold text-slate-900">{l.productName}</p>
                              <p className="font-mono text-[11px] text-slate-500">{l.sku}</p>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {l.quantity} {l.unit}
                            </td>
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

              {/* Terms & Totals */}
              <div className="flex flex-col sm:flex-row justify-between gap-4 pt-1">
                <div className="text-xs text-slate-600 space-y-1 flex-1">
                  <p className="font-semibold text-slate-800">Terms & Payment Instructions:</p>
                  <p>1. Please quote invoice number <strong>{previewInv.invoiceNumber}</strong> on all remittances.</p>
                  <p>2. Payment is due on or before {previewInv.dueDate}.</p>
                </div>
                <div className="text-right space-y-1 min-w-[220px] text-xs">
                  <p className="text-slate-600">
                    Subtotal: <strong className="text-slate-900">{fmt(previewInv.subtotal)}</strong>
                  </p>
                  <p className="text-slate-600">
                    Discount: <strong className="text-slate-900">-{fmt(previewInv.discountTotal)}</strong>
                  </p>
                  <p className="text-slate-600">
                    Tax (GST): <strong className="text-slate-900">{fmt(previewInv.taxTotal)}</strong>
                  </p>
                  <p className="text-slate-900 font-semibold pt-1 border-t border-slate-200">
                    Grand Total: {fmt(previewInv.grandTotal)}
                  </p>
                  <p className="text-emerald-700">
                    Paid: <strong>{fmt(previewInv.paidAmount)}</strong>
                  </p>
                  <p className="text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                    Outstanding: {fmt(previewInv.outstandingAmount)}
                  </p>
                </div>
              </div>

              {/* Signatory Footer */}
              <div className="pt-4 border-t border-slate-200 flex justify-between items-end text-xs text-slate-500">
                <div>
                  <p className="font-medium text-slate-700">Received By</p>
                  <p className="mt-5 border-t border-slate-300 pt-1 w-40">Customer Signature</p>
                </div>
                <div className="text-right">
                  <p className="font-medium text-slate-700">For {tenant.name}</p>
                  <p className="mt-5 border-t border-slate-300 pt-1 w-40 ml-auto">Authorized Signatory</p>
                </div>
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
