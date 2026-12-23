import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Clock,
  Eye,
  FileText,
  Lock,
  Plus,
  Printer,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeDocumentTotals } from '@/data/salesBillingData';
import { CommercialLineItem, QuotationRecord, QuotationStatus } from '@/types/erp';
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
  StatusPill,
} from '@/components/ui/primitives';

export const QuotationsPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const quotations = useAppStore((s) => s.tenantQuotations[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const products = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const upsertQuotation = useAppStore((s) => s.upsertQuotation);
  const updateQuotationStatus = useAppStore((s) => s.updateQuotationStatus);
  const convertQuotationToOrder = useAppStore((s) => s.convertQuotationToOrder);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, hasCapability } = usePermissions();

  const [statusFilter, setStatusFilter] = useState<'all' | QuotationStatus>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewingQuote, setViewingQuote] = useState<QuotationRecord | null>(null);
  const [previewQuote, setPreviewQuote] = useState<QuotationRecord | null>(null);

  const [custId, setCustId] = useState('');
  const [whId, setWhId] = useState('');
  const [validUntil, setValidUntil] = useState('2026-12-28');
  const [terms, setTerms] = useState('Net 30 Days');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<CommercialLineItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotations.filter((qt) => {
      if (statusFilter !== 'all' && qt.status !== statusFilter) return false;
      if (warehouseFilter !== 'all' && qt.warehouseId !== warehouseFilter) return false;
      if (!q) return true;
      return (
        qt.quoteNumber.toLowerCase().includes(q) ||
        qt.customerName.toLowerCase().includes(q) ||
        qt.warehouseName.toLowerCase().includes(q) ||
        qt.lines.some((l) => l.sku.toLowerCase().includes(q) || l.productName.toLowerCase().includes(q))
      );
    });
  }, [quotations, statusFilter, warehouseFilter, search]);

  const activeViewingQuote = viewingQuote
    ? quotations.find((q) => q.id === viewingQuote.id) ?? viewingQuote
    : null;

  if (!tenant || !user) return null;

  if (!can('quotations', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Quotations' }]} title="Quotations" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Quotations Restricted" description="Your role does not permit viewing quotations." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const canCreate = can('quotations', 'create');
  const canApprove = can('quotations', 'approve') || hasCapability('approveTransactions');

  const openNewQuote = () => {
    const firstProd = products[0];
    const firstVar = firstProd?.variants[0];
    setCustId(customers[0]?.id ?? '');
    setWhId(warehouses[0]?.id ?? '');
    setValidUntil('2026-12-28');
    setTerms('Net 30 Days');
    setNotes('');
    setFormError(null);
    setLines(
      firstProd && firstVar
        ? [
            {
              id: `ql-${Date.now()}`,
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
    setEditorOpen(true);
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      setFormError('Add at least one product line item before saving the quotation.');
      return;
    }
    setFormError(null);
    const cust = customers.find((c) => c.id === custId);
    const wh = warehouses.find((w) => w.id === whId) ?? warehouses[0];
    const totals = computeDocumentTotals(lines);
    const maxDisc = Math.max(...lines.map((l) => l.discountPct || 0));
    const approvalRequired = maxDisc > 5;

    const quote: QuotationRecord = {
      id: `${activeTenantId}-qt-${Date.now().toString(36)}`,
      quoteNumber: `QT-${tenant.code.slice(0, 3)}-${1190 + quotations.length + 1}`,
      customerId: cust?.id ?? custId,
      customerName: cust?.businessName ?? 'Customer',
      ownerId: user.id,
      ownerName: user.name,
      branchId: user.branchId ?? tenant.branches[0]?.id ?? '',
      warehouseId: wh?.id ?? whId,
      warehouseName: wh?.name ?? 'Main Warehouse',
      lines,
      ...totals,
      validUntil,
      terms,
      notes,
      status: 'Draft',
      approvalRequired,
      approvalStatus: approvalRequired ? 'Pending' : 'Not Required',
      createdAt: 'Just now',
    };
    upsertQuotation(quote, true);
    setEditorOpen(false);
  };

  const toneForStatus = (st: QuotationStatus) => {
    if (st === 'Accepted') return 'success';
    if (st === 'Sent') return 'info';
    if (st === 'Rejected' || st === 'Expired') return 'danger';
    return 'warning';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Quotations' }]}
        title="Customer Quotations"
        description="Draft, approve discounts, send, accept/reject, preview PDF, and convert accepted quotations to Sales Orders."
        badge={<StatusPill tone="neutral" hideIcon>Excluded from sales targets by default</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreate && (
            <Button size="sm" onClick={openNewQuote}>
              <Plus className="w-3.5 h-3.5" /> New Quotation
            </Button>
          )
        }
      />

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search quote #, customer, or SKU..."
              aria-label="Search quotations"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter by Quotation Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | QuotationStatus)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses ({quotations.length})</option>
              {(['Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'] as const).map((st) => (
                <option key={st} value={st}>
                  {st} ({quotations.filter((q) => q.status === st).length})
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Quotations Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<FileText className="w-6 h-6" />} title="No quotations in view" description="Create a quotation for a customer or adjust your active filters." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Quote #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4">Valid Until</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingQuote(q)}
                        className="font-mono font-semibold text-accent hover:underline"
                      >
                        {q.quoteNumber}
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {q.customerName}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-700 max-w-[200px] truncate">
                      {q.lines.map((l) => `${l.quantity}x ${l.sku}`).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                      {q.warehouseName}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-600 whitespace-nowrap">
                      {q.validUntil}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(q.grandTotal)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <StatusPill tone={toneForStatus(q.status)}>{q.status}</StatusPill>
                        {q.approvalStatus === 'Pending' && (
                          <StatusPill tone="warning" hideIcon>Approval Needed</StatusPill>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setViewingQuote(q)}
                        title="View quotation details"
                        aria-label={`View quotation ${q.quoteNumber}`}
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

      {/* New Quotation Modal */}
      <Drawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title="Create Customer Quotation"
        subtitle="Discounts above 5% trigger approval before sending"
        size="lg"
      >
        <form onSubmit={handleSaveDraft} className="space-y-4 text-sm">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer</label>
              <select value={custId} onChange={(e) => setCustId(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                {customers.map((c) => <option key={c.id} value={c.id}>{c.businessName}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fulfilment Warehouse</label>
              <select value={whId} onChange={(e) => setWhId(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Valid Until</label>
              <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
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

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full p-2.5 rounded-lg border border-slate-200" />
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save Draft Quotation</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Quotation Details Modal */}
      <Drawer
        open={Boolean(activeViewingQuote)}
        onClose={() => setViewingQuote(null)}
        title={activeViewingQuote ? `Quotation ${activeViewingQuote.quoteNumber}` : 'Quotation Details'}
        subtitle={activeViewingQuote?.customerName ?? ''}
        size="lg"
        footer={
          activeViewingQuote ? (
            <div className="flex items-center justify-between gap-2 flex-wrap w-full">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewQuote(activeViewingQuote)}
              >
                <Printer className="w-3.5 h-3.5" /> Preview PDF
              </Button>
              <div className="flex items-center gap-2 flex-wrap">
                {activeViewingQuote.status === 'Draft' &&
                  activeViewingQuote.approvalStatus === 'Pending' &&
                  canApprove && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateQuotationStatus(activeViewingQuote.id, 'Draft', 'Approved')}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </Button>
                  )}

                {activeViewingQuote.status === 'Draft' &&
                  activeViewingQuote.approvalStatus !== 'Pending' && (
                    <Button
                      size="sm"
                      onClick={() => updateQuotationStatus(activeViewingQuote.id, 'Sent')}
                    >
                      <Send className="w-3.5 h-3.5" /> Send
                    </Button>
                  )}

                {activeViewingQuote.status === 'Sent' && (
                  <>
                    <Button
                      size="sm"
                      onClick={() => updateQuotationStatus(activeViewingQuote.id, 'Accepted')}
                    >
                      <Check className="w-3.5 h-3.5" /> Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateQuotationStatus(activeViewingQuote.id, 'Rejected')}
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => updateQuotationStatus(activeViewingQuote.id, 'Expired')}
                    >
                      <Clock className="w-3.5 h-3.5" /> Mark Expired
                    </Button>
                  </>
                )}

                {activeViewingQuote.status === 'Accepted' && !activeViewingQuote.convertedOrderId && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const res = convertQuotationToOrder(activeViewingQuote.id);
                      if (res.ok) {
                        setViewingQuote(null);
                        navigate('/sales-orders');
                      }
                    }}
                  >
                    Convert to Order <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                )}

                {activeViewingQuote.convertedOrderId && (
                  <StatusPill tone="success" hideIcon>Converted to Order</StatusPill>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {activeViewingQuote && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusPill tone={toneForStatus(activeViewingQuote.status)}>
                {activeViewingQuote.status}
              </StatusPill>
              {activeViewingQuote.approvalStatus === 'Pending' && (
                <StatusPill tone="warning" hideIcon>Approval Needed</StatusPill>
              )}
              {activeViewingQuote.convertedOrderId && (
                <StatusPill tone="success" hideIcon>Converted</StatusPill>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div>
                <p className="text-xs text-slate-500">Customer</p>
                <p className="font-semibold text-slate-900 mt-0.5">{activeViewingQuote.customerName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Warehouse</p>
                <p className="font-medium text-slate-800 mt-0.5">{activeViewingQuote.warehouseName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Valid Until</p>
                <p className="font-mono text-slate-800 mt-0.5">{activeViewingQuote.validUntil}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Terms</p>
                <p className="font-medium text-slate-800 mt-0.5">{activeViewingQuote.terms || '—'}</p>
              </div>
            </div>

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
                  {activeViewingQuote.lines.map((l) => {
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

            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pt-1">
              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  Owner: <span className="font-medium text-slate-800">{activeViewingQuote.ownerName}</span>
                </p>
                {activeViewingQuote.notes && (
                  <p>
                    Notes: <span className="text-slate-700">{activeViewingQuote.notes}</span>
                  </p>
                )}
              </div>
              <div className="text-right space-y-1 min-w-[190px]">
                <p className="text-slate-600">
                  Subtotal: <strong className="text-slate-900">{fmt(activeViewingQuote.subtotal)}</strong>
                </p>
                <p className="text-slate-600">
                  Discount: <strong className="text-slate-900">-{fmt(activeViewingQuote.discountTotal)}</strong>
                </p>
                <p className="text-slate-600">
                  Tax: <strong className="text-slate-900">{fmt(activeViewingQuote.taxTotal)}</strong>
                </p>
                <p className="text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                  Grand Total: {fmt(activeViewingQuote.grandTotal)}
                </p>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* PDF / Print Preview Drawer */}
      <Drawer
        open={Boolean(previewQuote)}
        onClose={() => setPreviewQuote(null)}
        title={`PDF Preview — ${previewQuote?.quoteNumber ?? ''}`}
        widthClass="max-w-xl"
        footer={
          <Button
            size="sm"
            onClick={() =>
              addToast({
                title: `PDF ready for ${previewQuote?.quoteNumber}`,
                description: 'Print/share preview generated.',
                tone: 'info',
              })
            }
          >
            <Printer className="w-3.5 h-3.5" /> Print / Share PDF
          </Button>
        }
      >
        {previewQuote && (
          <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-4 text-sm">
            <div className="flex justify-between items-start border-b border-slate-200 pb-3">
              <div>
                <p className="text-base font-bold text-slate-900">{tenant.name}</p>
                <p className="text-slate-500">{tenant.legalName}</p>
              </div>
              <div className="text-right">
                <p className="font-mono font-bold text-slate-900">{previewQuote.quoteNumber}</p>
                <p className="text-slate-500">Valid until: {previewQuote.validUntil}</p>
              </div>
            </div>
            <div>
              <p className="text-slate-500">Prepared For</p>
              <p className="font-bold text-slate-900">{previewQuote.customerName}</p>
            </div>
            <table className="w-full text-left border-collapse border border-slate-200">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[12.5px] font-semibold text-slate-700">
                  <th className="p-2">Item</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Disc%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewQuote.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="p-2">{l.productName} ({l.sku})</td>
                    <td className="p-2 text-right tabular-nums">{l.quantity}</td>
                    <td className="p-2 text-right tabular-nums">{fmt(l.unitPrice)}</td>
                    <td className="p-2 text-right tabular-nums">{l.discountPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right space-y-1 pt-2">
              <p>Subtotal: <strong>{fmt(previewQuote.subtotal)}</strong></p>
              <p>Discount: <strong>-{fmt(previewQuote.discountTotal)}</strong></p>
              <p>Tax: <strong>{fmt(previewQuote.taxTotal)}</strong></p>
              <p className="text-sm font-bold text-slate-900">Grand Total: {fmt(previewQuote.grandTotal)}</p>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
