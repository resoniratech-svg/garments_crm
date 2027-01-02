import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  FileText,
  Lock,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { apiRequest } from '@/services/apiClient';
import {
  BackendQuotationPayload,
  backendQuotationToFrontend,
} from '@/services/salesBillingMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import {
  BackendProductPayload,
  backendProductToFrontend,
  resolveLocationIds,
} from '@/services/catalogInventoryMapper';
import {
  BackendStorePayload,
  backendStoreToOrgStore,
  BackendWarehousePayload,
  backendWarehouseToOrgWarehouse,
} from '@/services/rbacMapper';
import {
  CommercialLineItem,
  CustomerRecord,
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  QuotationRecord,
  QuotationStatus,
} from '@/types/erp';
import { LineItemsEditor } from '@/components/sales/LineItemsEditor';
import { TenantLogoMark } from '@/components/branding/Logos';
import { getTenantTodayDate } from '@/utils/date';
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
  const addToast = useAppStore((s) => s.addToast);
  const requireActiveShift = useAppStore((s) => s.requireActiveShift);

  const { user, tenant, can, hasCapability } = usePermissions();
  const canViewQuotations = can('quotations', 'view');

  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.status === 'active'),
    [warehouses]
  );
  const activeStores = useMemo(
    () => stores.filter((st) => st.status === 'active'),
    [stores]
  );
  const allLocations = useMemo(
    () => [
      ...activeWarehouses.map((w) => ({ id: w.id, name: w.name, kind: 'Warehouse' as const })),
      ...activeStores.map((st) => ({ id: st.id, name: st.name, kind: 'Store' as const })),
    ],
    [activeWarehouses, activeStores]
  );

  const [statusFilter, setStatusFilter] = useState<'all' | QuotationStatus>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewingQuote, setViewingQuote] = useState<QuotationRecord | null>(null);
  const [previewQuote, setPreviewQuote] = useState<QuotationRecord | null>(null);

  const [custId, setCustId] = useState('');
  const [whId, setWhId] = useState('');
  const [quoteDate, setQuoteDate] = useState('2026-12-24');
  const [validUntil, setValidUntil] = useState('2026-12-28');
  const [deliveryTimeline, setDeliveryTimeline] = useState('5-7 business days');
  const [terms, setTerms] = useState('Net 30 Days');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<CommercialLineItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewQuotations) return;
    try {
      const [qRes, cRes, pRes, wRes, sRes] = await Promise.allSettled([
        apiRequest<{ items: BackendQuotationPayload[] }>('/quotations?pageSize=100'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<BackendWarehousePayload[] | { items?: BackendWarehousePayload[] }>('/warehouses'),
        apiRequest<BackendStorePayload[] | { items?: BackendStorePayload[] }>('/stores'),
      ]);
      if (qRes.status === 'fulfilled') {
        setQuotations((qRes.value.items ?? []).map(backendQuotationToFrontend));
      }
      if (cRes.status === 'fulfilled') {
        setCustomers((cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
      }
      if (pRes.status === 'fulfilled') {
        setProducts((pRes.value.items ?? []).map((p: BackendProductPayload) => backendProductToFrontend(p)));
      }
      if (wRes.status === 'fulfilled') {
        const wItems = Array.isArray(wRes.value) ? wRes.value : wRes.value.items ?? [];
        setWarehouses(wItems.map(backendWarehouseToOrgWarehouse));
      }
      if (sRes.status === 'fulfilled') {
        const sItems = Array.isArray(sRes.value) ? sRes.value : sRes.value.items ?? [];
        setStores(sItems.map(backendStoreToOrgStore));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load quotations',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewQuotations, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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

  const openNewQuote = () => {
    if (!requireActiveShift()) return;
    const firstProd = products[0];
    const firstVar = firstProd?.variants[0];
    setCustId(customers[0]?.id ?? '');
    setWhId(allLocations[0]?.id ?? '');
    setQuoteDate(getTenantTodayDate(tenant.timezone));
    setValidUntil('2026-12-31');
    setDeliveryTimeline('5-7 business days');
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

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custId) {
      setFormError('Select a customer before saving the quotation.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one product line item before saving the quotation.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const loc = resolveLocationIds(whId, warehouses, stores);
      const maxDisc = Math.max(...lines.map((l) => l.discountPct || 0));
      await apiRequest<BackendQuotationPayload>('/quotations', {
        method: 'POST',
        body: {
          customerId: custId,
          warehouseId: loc.warehouseId,
          storeId: loc.storeId,
          quotationDate: quoteDate || undefined,
          validUntil,
          deliveryTimeline: deliveryTimeline.trim() || undefined,
          termsAndConditions: terms.trim() || undefined,
          notes: notes.trim() || undefined,
          submitForApproval: maxDisc > 5,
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
      addToast({
        title: 'Quotation saved',
        description:
          maxDisc > 5
            ? 'Discount exceeds threshold; submitted for approval.'
            : 'Draft quotation created successfully.',
        tone: 'success',
      });
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save quotation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (
    quotationId: string,
    targetStatus: 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'
  ) => {
    try {
      await apiRequest<BackendQuotationPayload>(`/quotations/${quotationId}/status`, {
        method: 'PATCH',
        body: { status: targetStatus },
      });
      addToast({ title: `Quotation marked ${targetStatus}`, tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Quotation update failed',
        description: err instanceof Error ? err.message : 'Action rejected',
        tone: 'error',
      });
    }
  };

  const handleApprovePending = async (quotationId: string) => {
    try {
      await apiRequest<BackendQuotationPayload>(`/quotations/${quotationId}/review`, {
        method: 'POST',
        body: { decision: 'SENT', remarks: 'Discount approved' },
      });
      addToast({ title: 'Quotation approved and sent', tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve quotation',
        tone: 'error',
      });
    }
  };

  const handleConvert = async (q: QuotationRecord) => {
    try {
      await apiRequest(`/quotations/${q.id}/convert-to-order`, {
        method: 'POST',
        body: {
          warehouseId: q.warehouseId || undefined,
          paymentTerms: q.terms || undefined,
          confirmImmediately: false,
        },
      });
      addToast({ title: `${q.quoteNumber} converted to Sales Order`, tone: 'success' });
      setViewingQuote(null);
      navigate('/sales-orders');
    } catch (err) {
      addToast({
        title: 'Conversion failed',
        description: err instanceof Error ? err.message : 'Unable to convert quotation',
        tone: 'error',
      });
    }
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
              <option value="all">All Warehouses &amp; Stores</option>
              {allLocations.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} - {w.kind}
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
              <label className="block font-semibold text-slate-700 mb-1">Customer *</label>
              <select value={custId} onChange={(e) => setCustId(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName}{c.city ? ` (${c.city})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fulfilment Warehouse *</label>
              <select value={whId} onChange={(e) => setWhId(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                {allLocations.length === 0 && <option value="">Select Warehouse or Store...</option>}
                {allLocations.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} - {w.kind}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Quote Date</label>
              <input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Valid Until</label>
              <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Payment Terms</label>
              <input type="text" value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="e.g. Net 30 Days" className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Delivery Timeline</label>
              <input type="text" value={deliveryTimeline} onChange={(e) => setDeliveryTimeline(e.target.value)} placeholder="e.g. 5-7 business days" className="w-full h-9 px-3 rounded-lg border border-slate-200" />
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
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Draft Quotation'}
            </Button>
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
                  (can('quotations', 'approve') || hasCapability('approveTransactions')) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleApprovePending(activeViewingQuote.id)}
                    >
                      Approve
                    </Button>
                  )}

                {activeViewingQuote.status === 'Draft' &&
                  activeViewingQuote.approvalStatus !== 'Pending' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleStatusChange(activeViewingQuote.id, 'SENT')}
                    >
                      Send
                    </Button>
                  )}

                {activeViewingQuote.status === 'Sent' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleStatusChange(activeViewingQuote.id, 'ACCEPTED')}
                  >
                    Accept
                  </Button>
                )}

                {!activeViewingQuote.convertedOrderId &&
                  activeViewingQuote.status !== 'Rejected' &&
                  activeViewingQuote.status !== 'Expired' && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleStatusChange(activeViewingQuote.id, 'REJECTED')}
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </Button>
                      {activeViewingQuote.status === 'Accepted' && (
                        <Button
                          size="sm"
                          onClick={() => void handleConvert(activeViewingQuote)}
                        >
                          Convert to Order <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </>
                  )}

                {activeViewingQuote.convertedOrderId && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setViewingQuote(null);
                      navigate('/sales-orders');
                    }}
                  >
                    View Sales Order <ArrowRight className="w-3.5 h-3.5" />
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
        title={`Quotation Document — ${previewQuote?.quoteNumber ?? ''}`}
        subtitle="A4 commercial quotation preview ready for print or PDF export"
        widthClass="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewQuote(null)}
            >
              Close
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (!previewQuote) return;
                const cust = customers.find((c) => c.id === previewQuote.customerId);
                const win = window.open('', '_blank', 'width=920,height=780');
                if (win) {
                  const esc = (s: string) =>
                    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                  const rowsHtml = previewQuote.lines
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
                  const qDate = previewQuote.quoteDate ?? getTenantTodayDate(tenant.timezone);
                  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(previewQuote.quoteNumber)} — Quotation</title>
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
    .quote-meta { text-align: right; }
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
    .totals { min-width: 230px; font-size: 12.5px; }
    .tot-row { display: flex; justify-content: space-between; padding: 3px 0; color: #475569; }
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
      <div class="quote-meta">
        <p class="doc-type">Commercial Quotation</p>
        <p class="doc-num">${esc(previewQuote.quoteNumber)}</p>
        <p class="muted">Quote Date: ${esc(qDate)}</p>
        <p class="muted">Valid Until: ${esc(previewQuote.validUntil)}</p>
      </div>
    </div>
    <div class="meta-grid">
      <div>
        <p class="box-label">Prepared For (Bill To)</p>
        <p class="cust-name">${esc(previewQuote.customerName)}</p>
        ${cust?.contactPerson ? `<p>Attn: ${esc(cust.contactPerson)}</p>` : ''}
        ${cust?.city || cust?.phone ? `<p>${esc([cust?.city, cust?.phone].filter(Boolean).join(' • '))}</p>` : ''}
        ${cust?.taxId ? `<p>GSTIN / Tax ID: ${esc(cust.taxId)}</p>` : ''}
      </div>
      <div class="meta-right">
        <p class="box-label">Fulfilment &amp; Commercials</p>
        <p>Warehouse: <strong>${esc(previewQuote.warehouseName)}</strong></p>
        <p>Payment Terms: <strong>${esc(previewQuote.terms || 'Net 30 Days')}</strong></p>
        <p>Delivery: <strong>${esc(previewQuote.deliveryTimeline ?? '5-7 business days')}</strong></p>
        <p>Sales Rep: ${esc(previewQuote.ownerName)}</p>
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
        ${previewQuote.notes ? `<h4>Notes / Remarks</h4><p>${esc(previewQuote.notes)}</p>` : ''}
        <h4>Terms &amp; Conditions</h4>
        <p>1. Prices are valid until ${esc(previewQuote.validUntil)}.<br/>2. Stock is reserved upon Sales Order confirmation.</p>
      </div>
      <div class="totals">
        <div class="tot-row"><span>Subtotal</span><strong class="num">${esc(fmt(previewQuote.subtotal))}</strong></div>
        <div class="tot-row"><span>Discount</span><strong class="num">-${esc(fmt(previewQuote.discountTotal))}</strong></div>
        <div class="tot-row"><span>Tax (GST)</span><strong class="num">${esc(fmt(previewQuote.taxTotal))}</strong></div>
        <div class="tot-grand"><span>Grand Total</span><span class="num">${esc(fmt(previewQuote.grandTotal))}</span></div>
      </div>
    </div>
    <div class="sigs">
      <div>
        <div>Customer Acceptance</div>
        <div class="sig-line">Signature &amp; Stamp</div>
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
                  title: `PDF ready for ${previewQuote.quoteNumber}`,
                  description: 'Print/share preview generated.',
                  tone: 'info',
                });
              }}
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </Button>
          </div>
        }
      >
        {previewQuote && (() => {
          const cust = customers.find((c) => c.id === previewQuote.customerId);
          return (
            <div
              id="quotation-print-sheet"
              className="p-6 rounded-xl border border-slate-200 bg-white space-y-5 text-sm shadow-sm"
            >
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
                    Commercial Quotation
                  </p>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {previewQuote.quoteNumber}
                  </p>
                  <p className="text-xs text-slate-500">
                    Quote Date: <span className="font-mono text-slate-700">{previewQuote.quoteDate ?? getTenantTodayDate(tenant.timezone)}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Valid Until: <span className="font-mono text-slate-700">{previewQuote.validUntil}</span>
                  </p>
                </div>
              </div>

              {/* Bill To & Dispatch Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-slate-500">
                    Prepared For (Bill To)
                  </p>
                  <p className="text-sm font-bold text-slate-900">{previewQuote.customerName}</p>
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
                    Fulfilment & Commercials
                  </p>
                  <p className="text-slate-700">
                    Warehouse: <strong className="text-slate-900">{previewQuote.warehouseName}</strong>
                  </p>
                  <p className="text-slate-700">
                    Payment Terms: <strong className="text-slate-900">{previewQuote.terms || 'Net 30 Days'}</strong>
                  </p>
                  <p className="text-slate-700">
                    Delivery: <strong className="text-slate-900">{previewQuote.deliveryTimeline ?? '5-7 business days'}</strong>
                  </p>
                  <p className="text-slate-600">Sales Rep: {previewQuote.ownerName}</p>
                </div>
              </div>

              {/* Line Items */}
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
                    {previewQuote.lines.map((l, idx) => {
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

              {/* Notes & Totals */}
              <div className="flex flex-col sm:flex-row justify-between gap-4 pt-1">
                <div className="text-xs text-slate-600 space-y-1.5 flex-1">
                  {previewQuote.notes && (
                    <div>
                      <p className="font-semibold text-slate-800">Notes / Remarks:</p>
                      <p>{previewQuote.notes}</p>
                    </div>
                  )}
                  <div>
                    <p className="font-semibold text-slate-800">Terms & Conditions:</p>
                    <p>1. Prices are valid until {previewQuote.validUntil}.</p>
                    <p>2. Stock is reserved upon Sales Order confirmation.</p>
                  </div>
                </div>
                <div className="text-right space-y-1 min-w-[210px] text-xs">
                  <p className="text-slate-600">
                    Subtotal: <strong className="text-slate-900">{fmt(previewQuote.subtotal)}</strong>
                  </p>
                  <p className="text-slate-600">
                    Discount: <strong className="text-slate-900">-{fmt(previewQuote.discountTotal)}</strong>
                  </p>
                  <p className="text-slate-600">
                    Tax (GST): <strong className="text-slate-900">{fmt(previewQuote.taxTotal)}</strong>
                  </p>
                  <p className="text-sm font-bold text-slate-900 pt-1.5 border-t border-slate-200">
                    Grand Total: {fmt(previewQuote.grandTotal)}
                  </p>
                </div>
              </div>

              {/* Signatory Footer */}
              <div className="pt-4 border-t border-slate-200 flex justify-between items-end text-xs text-slate-500">
                <div>
                  <p className="font-medium text-slate-700">Customer Acceptance</p>
                  <p className="mt-5 border-t border-slate-300 pt-1 w-40">Signature & Stamp</p>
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
