import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { apiRequest } from '@/services/apiClient';
import {
  BackendCreditNotePayload,
  backendCreditNoteToFrontend,
  BackendReturnPayload,
  backendReturnToFrontend,
  BackendStoreSalePayload,
  backendStoreSaleToFrontend,
  frontendReturnResolutionToBackend,
} from '@/services/storeOpsMapper';
import { BackendProductPayload, backendProductToFrontend } from '@/services/catalogInventoryMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import {
  CreditNoteRecord,
  CustomerRecord,
  PosSaleRecord,
  ProductRecord,
  ReturnExchangeRecord,
  ReturnResolution,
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
import { cn } from '@/components/branding/Logos';

const EXCHANGE_REASONS = [
  'Size mismatch / Fit issue',
  'Color preference',
  'Style / Design change',
  'Defective / Damaged piece',
  'Wrong item received',
  'Other',
];

export const ReturnsExchangesPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const addToast = useAppStore((s) => s.addToast);
  const requireActiveShift = useAppStore((s) => s.requireActiveShift);

  const { user, tenant, can, hasCapability } = usePermissions();
  const canViewReturns = can('returns_exchanges', 'view');

  const [returns, setReturns] = useState<ReturnExchangeRecord[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteRecord[]>([]);
  const [storeCredits, setStoreCredits] = useState<Record<string, number>>({});
  const [posSales, setPosSales] = useState<PosSaleRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [tab, setTab] = useState<'returns' | 'credits'>('returns');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedSaleId, setSelectedSaleId] = useState('');
  const [draftReturnLines, setDraftReturnLines] = useState<
    Array<{
      rowId: string;
      storeSaleLineId: string;
      quantity: number;
      exchangeVariantId: string;
    }>
  >([]);
  const [retReason, setRetReason] = useState('Customer requested variant exchange');
  const [resolution, setResolution] = useState<ReturnResolution>('Store Credit');
  const [exchangeReason, setExchangeReason] = useState(EXCHANGE_REASONS[0]);

  const [inspectTarget, setInspectTarget] = useState<ReturnExchangeRecord | null>(null);
  const [inspectOutcome, setInspectOutcome] = useState<'Accepted for Restock' | 'Damaged / Non-Sellable' | 'Rejected'>('Accepted for Restock');
  const [inspectNotes, setInspectNotes] = useState('');
  const [viewingReturn, setViewingReturn] = useState<ReturnExchangeRecord | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewReturns) return;
    try {
      const [rRes, cnRes, scRes, sRes, pRes, cRes] = await Promise.allSettled([
        apiRequest<{ items: BackendReturnPayload[] }>('/returns?pageSize=100'),
        apiRequest<{ items: BackendCreditNotePayload[] }>('/returns/credit-notes'),
        apiRequest<{ balances: Record<string, number> }>('/pos/store-credits'),
        apiRequest<{ items: BackendStoreSalePayload[] }>('/pos/sales?pageSize=100'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
      ]);
      if (rRes.status === 'fulfilled') {
        setReturns((rRes.value.items ?? []).map(backendReturnToFrontend));
      }
      if (cnRes.status === 'fulfilled') {
        setCreditNotes((cnRes.value.items ?? []).map(backendCreditNoteToFrontend));
      }
      if (scRes.status === 'fulfilled') {
        setStoreCredits(scRes.value.balances ?? {});
      }
      if (sRes.status === 'fulfilled') {
        const list = (sRes.value.items ?? []).map(backendStoreSaleToFrontend);
        setPosSales(list);
        setSelectedSaleId((prev) => prev || list[0]?.id || '');
      }
      if (pRes.status === 'fulfilled') {
        setProducts((pRes.value.items ?? []).map((p: BackendProductPayload) => backendProductToFrontend(p)));
      }
      if (cRes.status === 'fulfilled') {
        setCustomers((cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load returns',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewReturns, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const billParam = searchParams.get('bill');
    if (billParam) {
      const matched = posSales.find((s) => s.billNumber === billParam);
      if (matched) {
        setSelectedSaleId(matched.id);
        setCreateOpen(true);
        const next = new URLSearchParams(searchParams);
        next.delete('bill');
        setSearchParams(next, { replace: true });
      }
    }
  }, [searchParams, posSales, setSearchParams]);

  if (!tenant || !user) return null;

  if (!can('returns_exchanges', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Returns & Exchanges' }]} title="Returns & Exchanges" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Returns Restricted" description="Your role does not permit managing returns and exchanges." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const canApprove =
    can('returns_exchanges', 'approve') ||
    hasCapability('approveTransactions') ||
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'store_manager' ||
    user.roleCategory === 'inventory_manager';

  const flatVariants = products.flatMap((p) => p.variants.map((v) => ({ product: p, variant: v })));
  const selectedSale = posSales.find((s) => s.id === selectedSaleId) ?? posSales[0];

  const buildInitialReturnLines = useCallback(
    (sale?: PosSaleRecord) => {
      const firstLine = sale?.lines[0];
      if (!firstLine) return [];
      return [
        {
          rowId: `ret-row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          storeSaleLineId: firstLine.id,
          quantity: 1,
          exchangeVariantId: flatVariants[0]?.variant.id ?? '',
        },
      ];
    },
    [flatVariants]
  );

  useEffect(() => {
    if (createOpen && selectedSale && draftReturnLines.length === 0) {
      setDraftReturnLines(buildInitialReturnLines(selectedSale));
    }
  }, [createOpen, selectedSale, draftReturnLines.length, buildInitialReturnLines]);

  const printCreditNoteHtml = (cn: CreditNoteRecord) => {
    const win = window.open('', '_blank', 'width=900,height=760');
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Credit Note — ${cn.creditNoteNumber}</title>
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
            .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; background: #f8fafc; margin-bottom: 20px; }
            .kv-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; }
            .kv-row:last-child { margin-bottom: 0; }
            .amount-box { border: 1px solid #a7f3d0; background: #ecfdf5; border-radius: 8px; padding: 16px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 32px; }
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
                <p class="company-meta">Store Return &amp; Credit Settlement &bull; ${tenant.code}</p>
              </div>
              <div>
                <p class="doc-title">Credit Note</p>
                <p class="doc-num">${cn.creditNoteNumber}</p>
              </div>
            </div>
            <div class="panel">
              <div class="kv-row"><span style="color:#64748b;">Customer</span><strong>${cn.customerName}</strong></div>
              <div class="kv-row"><span style="color:#64748b;">Return Reference</span><strong style="font-family:monospace;">${cn.returnNumber}</strong></div>
              <div class="kv-row"><span style="color:#64748b;">Resolution</span><strong>${cn.resolution}</strong></div>
              <div class="kv-row"><span style="color:#64748b;">Issued Date</span><strong>${cn.issuedAt}</strong></div>
            </div>
            <div class="amount-box">
              <span style="font-size:13px;font-weight:700;color:#065f46;">Credit Note Value</span>
              <span style="font-size:20px;font-weight:800;color:#047857;">${fmt(cn.amount)}</span>
            </div>
            <div class="signoffs">
              <div class="sign-card"><strong>Authorized By</strong>${tenant.name}</div>
              <div class="sign-card"><strong>Customer Acknowledgement</strong>Signature</div>
            </div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSale || draftReturnLines.length === 0) return;

    const validItems = draftReturnLines
      .map((row) => {
        const billLine = selectedSale.lines.find((l) => l.id === row.storeSaleLineId);
        if (!billLine) return null;
        const qty = Math.min(billLine.quantity, Math.max(1, Math.floor(Number(row.quantity) || 1)));
        return {
          storeSaleLineId: billLine.id,
          productVariantId: billLine.variantId,
          quantity: qty,
          ...(resolution === 'Exchange'
            ? { exchangeVariantId: row.exchangeVariantId || flatVariants[0]?.variant.id }
            : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (validItems.length === 0) {
      addToast({ title: 'Select at least one return item', tone: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      const combinedReason =
        resolution === 'Exchange' && exchangeReason
          ? retReason.trim()
            ? `${exchangeReason}: ${retReason.trim()}`
            : exchangeReason
          : retReason.trim() || 'Customer return';
      await apiRequest<BackendReturnPayload>('/returns', {
        method: 'POST',
        body: {
          storeSaleId: selectedSale.id,
          returnReason: combinedReason,
          resolution: frontendReturnResolutionToBackend(resolution),
          items: validItems,
        },
      });
      addToast({ title: 'Return logged (pending inspection)', tone: 'success' });
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      addToast({
        title: 'Return request failed',
        description: err instanceof Error ? err.message : 'Unable to create return request',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleInspectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget) return;
    setSubmitting(true);
    try {
      await apiRequest<BackendReturnPayload>(`/returns/${inspectTarget.id}/inspect`, {
        method: 'POST',
        body: {
          outcome: inspectOutcome,
          notes: inspectNotes || 'Physical condition verified at counter.',
        },
      });
      addToast({ title: `Inspection recorded for ${inspectTarget.returnNumber}`, tone: 'success' });
      setInspectTarget(null);
      setInspectNotes('');
      await loadData();
    } catch (err) {
      addToast({
        title: 'Inspection failed',
        description: err instanceof Error ? err.message : 'Unable to record inspection',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveReturn = async (returnId: string) => {
    try {
      await apiRequest<BackendReturnPayload>(`/returns/${returnId}/approve`, {
        method: 'POST',
      });
      addToast({ title: 'Return approved & Credit Note issued', tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve return',
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Store Operations' }, { label: 'Returns & Exchanges' }]}
        title="Returns, Exchanges & Credit Notes"
        description="Inspection-gated returns: returned items remain non-sellable until inspected and accepted."
        badge={<StatusPill tone="accent">{returns.length} Return(s)</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          can('returns_exchanges', 'create') && (
            <Button
              size="sm"
              onClick={() => {
                if (!requireActiveShift()) return;
                const firstSale = posSales[0];
                setSelectedSaleId(firstSale?.id ?? '');
                setDraftReturnLines(buildInitialReturnLines(firstSale));
                setCreateOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" /> Initiate Return / Exchange
            </Button>
          )
        }
      />

      <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          <strong>Inventory Quarantine Rule:</strong> Returned stock stays non-sellable while Pending Inspection or Damaged. Only items marked <strong>Accepted for Restock</strong> and approved are restored to sellable available inventory.
        </span>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-px">
        <button
          type="button"
          onClick={() => setTab('returns')}
          className={cn(
            'px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors',
            tab === 'returns' ? 'border-accent text-accent-fg' : 'border-transparent text-slate-500'
          )}
        >
          Returns & Inspection Queue ({returns.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('credits')}
          className={cn(
            'px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors',
            tab === 'credits' ? 'border-accent text-accent-fg' : 'border-transparent text-slate-500'
          )}
        >
          Credit Notes & Store Credit ({creditNotes.length})
        </button>
      </div>

      {tab === 'returns' ? (
        <Card className="overflow-hidden">
          {returns.length === 0 ? (
            <CardContent className="p-6">
              <EmptyState icon={<RefreshCw className="w-6 h-6" />} title="No return requests" description="Initiate a return from a POS bill or invoice." />
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Return #</th>
                    <th className="py-3 px-3">Source Bill</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Item</th>
                    <th className="py-3 px-3">Resolution</th>
                    <th className="py-3 px-3 text-right">Value</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {returns.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-[13px] font-semibold text-slate-900 whitespace-nowrap">
                        {r.returnNumber}
                      </td>
                      <td className="py-3 px-3 font-mono text-[13px] text-slate-600 whitespace-nowrap">
                        {r.sourceBillNumber}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
                        {r.customerName}
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-800 max-w-[240px]" title={`${r.quantity}x ${r.productName} (${r.sku}) — ${r.reason}`}>
                        <div className="truncate">
                          <span className="font-medium">
                            {r.lines && r.lines.length > 1
                              ? `${r.lines[0].quantity}x ${r.lines[0].productName} (+${r.lines.length - 1} more)`
                              : `${r.quantity}x ${r.productName}`}
                          </span>
                          <span className="font-mono text-xs text-slate-500 ml-1.5">({r.sku})</span>
                        </div>
                        {r.resolution === 'Exchange' && r.exchangeSku && (
                          <p className="text-[11px] font-mono text-indigo-700 truncate mt-0.5">
                            → Replaced with {r.exchangeSku}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill tone="accent" hideIcon>{r.resolution}</StatusPill>
                        {r.resolution === 'Exchange' && r.exchangeReason && (
                          <p className="text-[11px] text-slate-500 mt-0.5 max-w-[160px] truncate" title={r.exchangeReason}>
                            {r.exchangeReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {fmt(r.refundAmount)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill
                          tone={
                            r.status === 'Approved & Settled'
                              ? 'success'
                              : r.status === 'Rejected'
                              ? 'danger'
                              : r.status === 'Inspected - Accepted'
                              ? 'info'
                              : 'warning'
                          }
                        >
                          {r.status}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setViewingReturn(r)}
                            title="View return details"
                            aria-label={`View ${r.returnNumber}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {r.status === 'Pending Inspection' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setInspectTarget(r);
                                setInspectOutcome('Accepted for Restock');
                              }}
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" /> Inspect
                            </Button>
                          )}
                          {(r.status === 'Inspected - Accepted' || r.status === 'Inspected - Damaged') &&
                            canApprove && (
                              <Button
                                size="sm"
                                onClick={() => void handleApproveReturn(r.id)}
                              >
                                <Check className="w-3.5 h-3.5" /> Approve & Issue CN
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
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <Card className="lg:col-span-7 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Issued Credit Notes</h3>
            </div>
            {creditNotes.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState icon={<ShieldCheck className="w-5 h-5" />} title="No credit notes issued yet" description="Approve an inspected return to issue a credit note." />
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                      <th className="py-2.5 px-4">Credit Note #</th>
                      <th className="py-2.5 px-3">Return #</th>
                      <th className="py-2.5 px-3">Customer</th>
                      <th className="py-2.5 px-3">Resolution</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {creditNotes.map((cn) => (
                      <tr key={cn.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {cn.creditNoteNumber}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {cn.returnNumber}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
                          {cn.customerName}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StatusPill tone="success" hideIcon>{cn.resolution}</StatusPill>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                          {fmt(cn.amount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Button
                            variant="outline"
                            size="sm"
                            title="Print Credit Note"
                            onClick={() => printCreditNoteHtml(cn)}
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

          <Card className="lg:col-span-5">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Customer Store Credit Wallets</h3>
            </div>
            <CardContent className="p-4 space-y-2.5 text-xs">
              {customers.map((c) => {
                const bal = storeCredits[c.id] ?? 0;
                return (
                  <div key={c.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-slate-900">{c.businessName}</p>
                      <p className="text-[13px] text-slate-600">{c.code}</p>
                    </div>
                    <span className={cn('font-bold tabular-nums', bal > 0 ? 'text-emerald-700' : 'text-slate-400')}>
                      {fmt(bal)}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Initiate Return / Exchange Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={resolution === 'Exchange' ? 'Initiate Exchange' : 'Initiate Return or Exchange'}
      >
        <form onSubmit={handleCreateReturn} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Original Store Bill</label>
            <select
              value={selectedSale?.id ?? ''}
              onChange={(e) => {
                const nextId = e.target.value;
                const nextSale = posSales.find((s) => s.id === nextId);
                setSelectedSaleId(nextId);
                setDraftReturnLines(buildInitialReturnLines(nextSale));
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {posSales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.billNumber} — {s.customerName} ({fmt(s.grandTotal)})
                </option>
              ))}
            </select>
          </div>
          {selectedSale && selectedSale.lines.length > 0 && (() => {
            const usedLineIds = new Set(draftReturnLines.map((d) => d.storeSaleLineId));
            const remainingLines = selectedSale.lines.filter((l) => !usedLineIds.has(l.id));
            const totalDraftAmount = draftReturnLines.reduce((sum, row) => {
              const billLine = selectedSale.lines.find((l) => l.id === row.storeSaleLineId);
              if (!billLine) return sum;
              return sum + row.quantity * billLine.unitPrice;
            }, 0);

            return (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-700">
                    {resolution === 'Exchange' ? 'Items to Exchange' : 'Return Item'} ({draftReturnLines.length})
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={remainingLines.length === 0}
                    onClick={() => {
                      const nextLine = remainingLines[0];
                      if (!nextLine) return;
                      setDraftReturnLines((prev) => [
                        ...prev,
                        {
                          rowId: `ret-row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          storeSaleLineId: nextLine.id,
                          quantity: 1,
                          exchangeVariantId: flatVariants[0]?.variant.id ?? '',
                        },
                      ]);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Line
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {draftReturnLines.map((row, idx) => {
                    const billLine = selectedSale.lines.find((l) => l.id === row.storeSaleLineId);
                    const otherSelectedIds = new Set(
                      draftReturnLines
                        .filter((other) => other.rowId !== row.rowId)
                        .map((other) => other.storeSaleLineId)
                    );
                    const rowAvailableOptions = selectedSale.lines.filter(
                      (l) => l.id === row.storeSaleLineId || !otherSelectedIds.has(l.id)
                    );

                    return (
                      <div
                        key={row.rowId}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Return Item ${idx + 1}`}
                            value={row.storeSaleLineId}
                            onChange={(e) => {
                              const nextLineId = e.target.value;
                              setDraftReturnLines((prev) =>
                                prev.map((item) =>
                                  item.rowId === row.rowId
                                    ? { ...item, storeSaleLineId: nextLineId, quantity: 1 }
                                    : item
                                )
                              );
                            }}
                            className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 bg-white"
                          >
                            {rowAvailableOptions.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.sku} — {l.productName} (Qty: {l.quantity} • {fmt(l.unitPrice)})
                              </option>
                            ))}
                          </select>
                          {draftReturnLines.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Remove line ${idx + 1}`}
                              onClick={() =>
                                setDraftReturnLines((prev) =>
                                  prev.filter((item) => item.rowId !== row.rowId)
                                )
                              }
                              className="p-2 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {billLine && (
                          <div className="flex items-center justify-between gap-3 flex-wrap text-xs">
                            <span className="text-slate-600">
                              Purchased: <strong>{billLine.quantity}</strong> • Unit:{' '}
                              <strong>{fmt(billLine.unitPrice)}</strong>
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-700">
                                {resolution === 'Exchange' ? 'Exchange Qty:' : 'Return Qty:'}
                              </span>
                              <input
                                type="number"
                                min={1}
                                max={billLine.quantity}
                                value={row.quantity}
                                onChange={(e) => {
                                  const raw = Math.max(
                                    1,
                                    Math.min(billLine.quantity, Math.floor(Number(e.target.value) || 1))
                                  );
                                  setDraftReturnLines((prev) =>
                                    prev.map((item) =>
                                      item.rowId === row.rowId ? { ...item, quantity: raw } : item
                                    )
                                  );
                                }}
                                className="w-20 h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        {resolution === 'Exchange' && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Replacement SKU
                            </label>
                            <select
                              value={row.exchangeVariantId}
                              onChange={(e) => {
                                const exId = e.target.value;
                                setDraftReturnLines((prev) =>
                                  prev.map((item) =>
                                    item.rowId === row.rowId
                                      ? { ...item, exchangeVariantId: exId }
                                      : item
                                  )
                                );
                              }}
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              {flatVariants.map(({ product, variant }) => (
                                <option key={variant.id} value={variant.id}>
                                  {variant.sku} — {product.name} ({fmt(variant.sellingPrice)})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-100/80 text-xs">
                  <span className="text-slate-600 font-medium">Estimated Return Value</span>
                  <span className="font-bold text-slate-900 tabular-nums">{fmt(totalDraftAmount)}</span>
                </div>
              </div>
            );
          })()}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Resolution</label>
            <select
              value={resolution}
              onChange={(e) => setResolution(e.target.value as ReturnResolution)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Store Credit">Store Credit</option>
              <option value="Refund">Refund</option>
              <option value="Exchange">Exchange</option>
            </select>
          </div>

          {resolution === 'Exchange' && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Exchange Reason *</label>
              <select
                value={exchangeReason}
                onChange={(e) => setExchangeReason(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {EXCHANGE_REASONS.map((er) => (
                  <option key={er} value={er}>
                    {er}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {resolution === 'Exchange' ? 'Additional Notes' : 'Return Reason *'}
            </label>
            <textarea
              rows={2}
              required={resolution !== 'Exchange'}
              value={retReason}
              onChange={(e) => setRetReason(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={submitting}>
              {submitting
                ? 'Logging...'
                : resolution === 'Exchange'
                  ? 'Log Exchange (Pending Inspection)'
                  : 'Log Return (Pending Inspection)'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Inspection Modal */}
      <Drawer
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={`Inspect Return — ${inspectTarget?.returnNumber ?? ''}`}
        subtitle={inspectTarget ? `${inspectTarget.quantity}x ${inspectTarget.sku} (${inspectTarget.productName})` : undefined}
      >
        <form onSubmit={handleInspectSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">Inspection Outcome</label>
            <div className="space-y-2">
              {(['Accepted for Restock', 'Damaged / Non-Sellable', 'Rejected'] as const).map((opt) => (
                <label
                  key={opt}
                  className={cn(
                    'p-3 rounded-xl border flex items-center justify-between cursor-pointer',
                    inspectOutcome === opt ? 'border-accent bg-accent-soft/40' : 'border-slate-200'
                  )}
                >
                  <div>
                    <p className="font-semibold text-slate-900">{opt}</p>
                    <p className="text-[13px] text-slate-600">
                      {opt === 'Accepted for Restock'
                        ? 'Eligible to restore to sellable stock upon final approval'
                        : opt === 'Damaged / Non-Sellable'
                        ? 'Quarantined in damaged stock; cannot be sold'
                        : 'Return declined'}
                    </p>
                  </div>
                  <input
                    type="radio"
                    name="inspectOutcome"
                    checked={inspectOutcome === opt}
                    onChange={() => setInspectOutcome(opt)}
                  />
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Inspection Notes</label>
            <textarea
              rows={2}
              value={inspectNotes}
              onChange={(e) => setInspectNotes(e.target.value)}
              placeholder="Seal intact, functional check passed..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={submitting}>
              <CheckCircle2 className="w-3.5 h-3.5" /> {submitting ? 'Recording...' : 'Record Inspection'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(viewingReturn)}
        onClose={() => setViewingReturn(null)}
        title={
          viewingReturn
            ? `${viewingReturn.resolution === 'Exchange' ? 'Exchange Details' : 'Return Details'} — ${viewingReturn.returnNumber}`
            : 'Return Details'
        }
        subtitle={
          viewingReturn
            ? `Source Bill: ${viewingReturn.sourceBillNumber} • Created ${viewingReturn.createdAt}`
            : ''
        }
        size="md"
      >
        {viewingReturn && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusPill
                    tone={
                      viewingReturn.status === 'Approved & Settled'
                        ? 'success'
                        : viewingReturn.status === 'Rejected'
                        ? 'danger'
                        : viewingReturn.status === 'Inspected - Accepted'
                        ? 'info'
                        : 'warning'
                    }
                  >
                    {viewingReturn.status}
                  </StatusPill>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Resolution</p>
                <div className="mt-1">
                  <StatusPill tone="accent" hideIcon>{viewingReturn.resolution}</StatusPill>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-xs text-slate-500">Customer</p>
                <p className="font-semibold text-slate-900 mt-0.5">{viewingReturn.customerName}</p>
                {viewingReturn.customerPhone && (
                  <p className="text-xs text-slate-600 mt-0.5">{viewingReturn.customerPhone}</p>
                )}
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-xs text-slate-500">
                  {viewingReturn.resolution === 'Exchange' ? 'Exchange Value' : 'Return Value'}
                </p>
                <p className="text-base font-bold tabular-nums text-slate-900 mt-0.5">
                  {fmt(viewingReturn.refundAmount)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {viewingReturn.quantity} × {fmt(viewingReturn.unitPrice)}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {viewingReturn.resolution === 'Exchange' ? 'Original Items' : 'Returned Items'}
              </p>
              {viewingReturn.lines && viewingReturn.lines.length > 0 ? (
                <div className="space-y-2">
                  {viewingReturn.lines.map((ln) => (
                    <div key={ln.id} className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 last:border-b-0 last:pb-0">
                      <div>
                        <p className="font-semibold text-slate-900">{ln.productName}</p>
                        <p className="text-xs font-mono text-slate-500">
                          SKU: {ln.sku} • {fmt(ln.unitPrice)}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-semibold text-slate-800 block">
                          Qty: {ln.quantity}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {fmt(ln.refundAmount)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{viewingReturn.productName}</p>
                    <p className="text-xs font-mono text-slate-500">SKU: {viewingReturn.sku}</p>
                  </div>
                  <span className="font-mono font-semibold text-slate-800">
                    Qty: {viewingReturn.quantity}
                  </span>
                </div>
              )}
              {viewingReturn.exchanges && viewingReturn.exchanges.length > 0 ? (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <p className="text-xs text-slate-500">Replacement / Exchange Items</p>
                  {viewingReturn.exchanges.map((ex) => (
                    <p key={ex.id} className="font-medium text-slate-900">
                      {ex.quantity}x {ex.productName}{' '}
                      <span className="font-mono text-xs text-slate-500">({ex.sku})</span>
                    </p>
                  ))}
                </div>
              ) : viewingReturn.exchangeProductName ? (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs text-slate-500">Replacement / Exchange Item</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {viewingReturn.exchangeProductName}{' '}
                    {viewingReturn.exchangeSku && (
                      <span className="font-mono text-xs text-slate-500">
                        ({viewingReturn.exchangeSku})
                      </span>
                    )}
                  </p>
                </div>
              ) : null}
              {viewingReturn.exchangeReason && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs text-slate-500">Exchange Reason</p>
                  <p className="font-medium text-slate-900 mt-0.5">{viewingReturn.exchangeReason}</p>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-500">
                  {viewingReturn.resolution === 'Exchange' ? 'Additional Notes' : 'Return Reason'}
                </p>
                <p className="text-slate-800 mt-0.5">{viewingReturn.reason}</p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Inspection &amp; Settlement
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-500">Inspection Outcome:</span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {viewingReturn.inspectionOutcome ?? 'Pending Inspection'}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Inventory Restocked:</span>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {viewingReturn.stockRestored ? 'Yes (Restored to Sellable)' : 'No'}
                  </p>
                </div>
                {viewingReturn.inspectedBy && (
                  <div>
                    <span className="text-slate-500">Inspected By:</span>
                    <p className="font-medium text-slate-900 mt-0.5">{viewingReturn.inspectedBy}</p>
                  </div>
                )}
                {viewingReturn.approvedBy && (
                  <div>
                    <span className="text-slate-500">Approved By:</span>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {viewingReturn.approvedBy}
                      {viewingReturn.approvedDate ? ` (${viewingReturn.approvedDate})` : ''}
                    </p>
                  </div>
                )}
                {viewingReturn.creditNoteNumber && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Credit Note #:</span>
                    <p className="font-mono font-semibold text-slate-900 mt-0.5">
                      {viewingReturn.creditNoteNumber}
                    </p>
                  </div>
                )}
              </div>
              {viewingReturn.inspectionNotes && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs text-slate-500">Inspection Notes</p>
                  <p className="text-slate-800 mt-0.5">{viewingReturn.inspectionNotes}</p>
                </div>
              )}
            </div>

            <ModalActions>
              <ModalCancelButton />
              {viewingReturn.status === 'Pending Inspection' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const target = viewingReturn;
                    setViewingReturn(null);
                    setInspectTarget(target);
                    setInspectOutcome('Accepted for Restock');
                  }}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" /> Inspect
                </Button>
              )}
              {(viewingReturn.status === 'Inspected - Accepted' ||
                viewingReturn.status === 'Inspected - Damaged') &&
                canApprove && (
                  <Button
                    size="sm"
                    onClick={() => {
                      handleApproveReturn(viewingReturn.id);
                      setViewingReturn(null);
                    }}
                  >
                    <Check className="w-3.5 h-3.5" /> Approve &amp; Issue CN
                  </Button>
                )}
            </ModalActions>
          </div>
        )}
      </Drawer>
    </div>
  );
};
