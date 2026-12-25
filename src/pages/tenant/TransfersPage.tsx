import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  Lock,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { computeAvailableStock } from '@/data/inventoryData';
import { getTodayIsoDate } from '@/utils/gps';
import { StockTransferItem, StockTransferRecord, TransferStatus } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

const TRANSFER_REASONS = [
  'Store Replenishment',
  'Stock Rebalancing',
  'Seasonal Return',
  'Urgent Order Fulfillment',
  'Other',
];

const TRANSFER_STATUSES: TransferStatus[] = [
  'Draft',
  'Pending Approval',
  'Approved',
  'In Transit',
  'Partially Received',
  'Received',
  'Completed',
  'Cancelled',
];

export const TransfersPage: React.FC = () => {
  const navigate = useNavigate();
  const transfers = useAppStore((s) => s.tenantStockTransfers[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const stores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const balances = useAppStore((s) => s.tenantStockBalances[s.activeTenantId] ?? []);
  const products = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const createStockTransfer = useAppStore((s) => s.createStockTransfer);
  const advanceStockTransfer = useAppStore((s) => s.advanceStockTransfer);

  const { user, tenant, can, hasCapability, scopeOf } = usePermissions();

  const allLocations = useMemo(
    () => [
      ...warehouses.map((w) => ({ id: w.id, name: w.name, kind: 'Warehouse' as const })),
      ...stores.map((s) => ({ id: s.id, name: s.name, kind: 'Store' as const })),
    ],
    [warehouses, stores]
  );

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [locFilter, setLocFilter] = useState('all');

  // Create Multi-SKU Transfer Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [sourceWhId, setSourceWhId] = useState(warehouses[0]?.id ?? '');
  const [destWhId, setDestWhId] = useState(warehouses[1]?.id ?? stores[0]?.id ?? '');
  const [transferDate, setTransferDate] = useState(getTodayIsoDate);
  const [expectedArrivalDate, setExpectedArrivalDate] = useState('');
  const [reason, setReason] = useState(TRANSFER_REASONS[0]);
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [notes, setNotes] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [selectedVarId, setSelectedVarId] = useState('');
  const [addQty, setAddQty] = useState(5);
  const [draftItems, setDraftItems] = useState<StockTransferItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  // View / Dispatch / Receive Modals
  const [viewTrfId, setViewTrfId] = useState<string | null>(null);
  const [dispatchTrf, setDispatchTrf] = useState<StockTransferRecord | null>(null);
  const [carrierRef, setCarrierRef] = useState('');
  const [receivingTrf, setReceivingTrf] = useState<StockTransferRecord | null>(null);
  const [receivedQtys, setReceivedQtys] = useState<Record<string, number>>({});
  const [receiptRemarks, setReceiptRemarks] = useState('');

  const availableSourceBalances = useMemo(
    () => balances.filter((b) => b.warehouseId === sourceWhId && computeAvailableStock(b) > 0),
    [balances, sourceWhId]
  );

  const filteredSourceBalances = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return availableSourceBalances;
    return availableSourceBalances.filter(
      (b) =>
        b.sku.toLowerCase().includes(q) ||
        b.productName.toLowerCase().includes(q) ||
        (b.colour ?? '').toLowerCase().includes(q) ||
        (b.size ?? '').toLowerCase().includes(q)
    );
  }, [availableSourceBalances, skuSearch]);

  const filteredTransfers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transfers.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (
        locFilter !== 'all' &&
        t.sourceWarehouseId !== locFilter &&
        t.destWarehouseId !== locFilter
      ) {
        return false;
      }
      if (q) {
        const itemHay = t.items.map((i) => `${i.sku} ${i.productName}`).join(' ');
        const hay =
          `${t.transferNumber} ${t.sourceWarehouseName} ${t.destWarehouseName} ${t.requestedBy} ${t.reason ?? ''} ${itemHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transfers, statusFilter, locFilter, search]);

  const viewTrf = useMemo(
    () => transfers.find((t) => t.id === viewTrfId) ?? null,
    [transfers, viewTrfId]
  );

  if (!tenant) return null;

  if (!can('transfers', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'Transfers' }]}
          title="Inventory Transfers"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Transfers Restricted"
              description="Your role does not permit viewing warehouse transfers."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const canCreate = can('transfers', 'create');
  const canApprove = can('transfers', 'approve') || hasCapability('approveTransactions');
  const canEditTransfer = can('transfers', 'edit') || can('inventory', 'edit');
  const transferScope = scopeOf('transfers') ?? scopeOf('inventory') ?? 'company';
  const isSuperAdmin = user?.roleCategory === 'company_super_admin';
  const isCompanyScoped = isSuperAdmin || transferScope === 'company';

  const userLocationIds = useMemo(() => {
    const ids = new Set<string>();
    const storeId = (user as { storeId?: string } | null)?.storeId;
    if (storeId) ids.add(storeId);
    if (user?.branchId) {
      warehouses
        .filter((w) => w.branchId === user.branchId)
        .forEach((w) => ids.add(w.id));
      if (!storeId) {
        stores
          .filter((s) => s.branchId === user.branchId)
          .forEach((s) => ids.add(s.id));
      }
    }
    return ids;
  }, [user, warehouses, stores]);

  const canApproveTransfer = (trf: StockTransferRecord) =>
    canApprove && (trf.requestedBy !== user?.name || isSuperAdmin);

  const canDispatchTransfer = (trf: StockTransferRecord) =>
    canEditTransfer && (isCompanyScoped || userLocationIds.has(trf.sourceWarehouseId));

  const canReceiveTransfer = (trf: StockTransferRecord) =>
    canEditTransfer && (isCompanyScoped || userLocationIds.has(trf.destWarehouseId));

  const scopedBaseTransfers = isCompanyScoped
    ? transfers
    : transfers.filter(
        (t) => userLocationIds.has(t.sourceWarehouseId) || userLocationIds.has(t.destWarehouseId)
      );

  const scopedFilteredTransfers = isCompanyScoped
    ? filteredTransfers
    : filteredTransfers.filter(
        (t) => userLocationIds.has(t.sourceWarehouseId) || userLocationIds.has(t.destWarehouseId)
      );

  const printTransferChallan = (trf: StockTransferRecord) => {
    const win = window.open('', '_blank', 'width=900,height=760');
    if (!win) return;
    const rowsHtml = trf.items
      .map((item) => {
        const meta = getItemMeta(item);
        return `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:600;">${item.sku}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${item.productName}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${meta.colour} / ${meta.size}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">${item.quantity}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${item.receivedQuantity ?? '—'}</td>
          </tr>
        `;
      })
      .join('');
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Stock Transfer Challan — ${trf.transferNumber}</title>
          <style>
            body { font-family: Inter, system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; margin: 0; }
            .header { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f172a; padding-bottom:14px; margin-bottom:18px; }
            .badge { display:inline-block; padding:4px 10px; border-radius:999px; background:#f1f5f9; font-size:12px; font-weight:600; }
            .grid { display:grid; grid-template-columns:repeat(2,1fr); gap:12px; margin-bottom:18px; font-size:12px; }
            .card { border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; background:#f8fafc; }
            table { width:100%; border-collapse:collapse; font-size:12px; margin-bottom:20px; }
            th { background:#f1f5f9; text-align:left; padding:8px 10px; border-bottom:1px solid #cbd5e1; font-weight:600; }
            .signoff { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-top:28px; font-size:11px; color:#475569; }
            .signoff div { border-top:1px solid #cbd5e1; padding-top:6px; }
            @media print { body { padding: 12px; } }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">${tenant.name}</p>
              <h1 style="margin:4px 0 0;font-size:20px;">Stock Transfer Challan</h1>
              <p style="margin:4px 0 0;font-size:12px;font-family:monospace;color:#334155;">${trf.transferNumber}</p>
            </div>
            <div style="text-align:right;">
              <span class="badge">${trf.status}</span>
              <p style="margin:6px 0 0;font-size:12px;color:#475569;">Date: ${trf.transferDate ?? trf.createdAt}</p>
              ${trf.carrierRef ? `<p style="margin:2px 0 0;font-size:12px;font-family:monospace;">Carrier: ${trf.carrierRef}</p>` : ''}
            </div>
          </div>
          <div class="grid">
            <div class="card"><strong>From (Source):</strong><br/>${trf.sourceWarehouseName}</div>
            <div class="card"><strong>To (Destination):</strong><br/>${trf.destWarehouseName}</div>
            <div class="card"><strong>Reason:</strong> ${trf.reason ?? 'Store Replenishment'}</div>
            <div class="card"><strong>Expected Arrival:</strong> ${trf.expectedArrivalDate ?? '—'}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Colour / Size</th>
                <th style="text-align:right;">Dispatched</th>
                <th style="text-align:right;">Received</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          ${trf.notes ? `<p style="font-size:12px;"><strong>Notes:</strong> ${trf.notes}</p>` : ''}
          ${trf.receiptRemarks ? `<p style="font-size:12px;"><strong>Receipt Remarks:</strong> ${trf.receiptRemarks}</p>` : ''}
          <div class="signoff">
            <div><strong>Requested By</strong><br/>${trf.requestedBy}</div>
            <div><strong>Approved By</strong><br/>${trf.approvedBy ?? '—'}</div>
            <div><strong>Dispatched By</strong><br/>${trf.dispatchedBy ?? '—'}</div>
            <div><strong>Received By</strong><br/>${trf.receivedBy ?? '—'}</div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.print();
  };

  const getItemMeta = (item: StockTransferItem) => {
    const prod = products.find((p) => p.id === item.productId);
    const variant = prod?.variants.find((v) => v.id === item.variantId);
    const colour = item.colour ?? variant?.colour ?? variant?.attributes.Colour ?? '—';
    const size = item.size ?? variant?.size ?? variant?.attributes.Size ?? '—';
    return { colour, size };
  };

  const openCreate = () => {
    const src = allLocations[0]?.id ?? '';
    const dst = allLocations[1]?.id ?? allLocations[0]?.id ?? '';
    const firstBal = balances.find((b) => b.warehouseId === src && computeAvailableStock(b) > 0);
    setSourceWhId(src);
    setDestWhId(dst);
    setTransferDate(getTodayIsoDate());
    setExpectedArrivalDate('');
    setReason(TRANSFER_REASONS[0]);
    setSkuSearch('');
    setSelectedVarId(firstBal?.variantId ?? '');
    setAddQty(5);
    setDraftItems([]);
    setRequiresApproval(true);
    setNotes('');
    setFormError(null);
    setCreateOpen(true);
  };

  const handleAddLineItem = () => {
    setFormError(null);
    const bal = availableSourceBalances.find((b) => b.variantId === selectedVarId);
    if (!bal) {
      setFormError('Select an available SKU at the source location.');
      return;
    }
    const avail = computeAvailableStock(bal);
    if (addQty <= 0 || addQty > avail) {
      setFormError(`Quantity must be between 1 and ${avail} (available at source).`);
      return;
    }
    if (draftItems.some((i) => i.variantId === bal.variantId)) {
      setFormError(`${bal.sku} is already in this transfer list. Update its quantity directly.`);
      return;
    }
    const prod = products.find((p) => p.id === bal.productId);
    const variant = prod?.variants.find((v) => v.id === bal.variantId);
    setDraftItems((prev) => [
      ...prev,
      {
        variantId: bal.variantId,
        sku: bal.sku,
        productId: bal.productId,
        productName: bal.productName,
        colour: bal.colour ?? variant?.colour ?? variant?.attributes.Colour,
        size: bal.size ?? variant?.size ?? variant?.attributes.Size,
        quantity: addQty,
      },
    ]);
  };

  const submitTransferForm = (saveAsDraft: boolean) => {
    setFormError(null);
    if (sourceWhId === destWhId) {
      setFormError('Source and destination locations must be different.');
      return;
    }
    let itemsToSubmit = [...draftItems];
    if (itemsToSubmit.length === 0 && selectedVarId) {
      const bal = availableSourceBalances.find((b) => b.variantId === selectedVarId);
      if (bal && addQty > 0) {
        const prod = products.find((p) => p.id === bal.productId);
        const variant = prod?.variants.find((v) => v.id === bal.variantId);
        itemsToSubmit = [
          {
            variantId: bal.variantId,
            sku: bal.sku,
            productId: bal.productId,
            productName: bal.productName,
            colour: bal.colour ?? variant?.colour ?? variant?.attributes.Colour,
            size: bal.size ?? variant?.size ?? variant?.attributes.Size,
            quantity: addQty,
          },
        ];
      }
    }
    if (itemsToSubmit.length === 0) {
      setFormError('Add at least one SKU variant to the transfer.');
      return;
    }
    const res = createStockTransfer({
      sourceWarehouseId: sourceWhId,
      destWarehouseId: destWhId,
      items: itemsToSubmit,
      requiresApproval,
      saveAsDraft,
      reason,
      transferDate,
      expectedArrivalDate: expectedArrivalDate || undefined,
      notes,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Unable to create transfer.');
      return;
    }
    setCreateOpen(false);
  };

  const statusTone = (status: TransferStatus) => {
    if (status === 'Completed' || status === 'Received') return 'success';
    if (status === 'In Transit' || status === 'Approved') return 'info';
    if (status === 'Pending Approval' || status === 'Partially Received') return 'warning';
    if (status === 'Cancelled') return 'danger';
    return 'neutral';
  };

  const hasActiveFilters = Boolean(search.trim()) || statusFilter !== 'all' || locFilter !== 'all';

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'Transfers' }]}
        title="Inter-Warehouse & Store Transfers"
        description={`Controlled multi-SKU transfer workflow in ${tenant.name}: Draft → Approval → Dispatch → Destination Receipt.`}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreate && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5" /> New Stock Transfer
            </Button>
          )
        }
      />

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search transfer #, SKU, product, or requested by..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Filter by location"
                value={locFilter}
                onChange={(e) => setLocFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
              >
                <option value="all">All Locations</option>
                {allLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by transfer status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
              >
                <option value="all">All Statuses</option>
                {TRANSFER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing <strong className="text-slate-800">{scopedFilteredTransfers.length}</strong> of{' '}
              {scopedBaseTransfers.length} transfer{scopedBaseTransfers.length === 1 ? '' : 's'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setLocFilter('all');
                }}
                className="font-semibold text-accent-fg hover:underline"
              >
                Clear Filters
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Compact Transfers Table */}
      <Card className="overflow-hidden">
        {scopedFilteredTransfers.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<RefreshCw className="w-6 h-6" />}
              title="No stock transfers match filters"
              description="Create a transfer request to move garment stock between warehouses and stores."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12px] font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">Transfer # & Date</th>
                  <th className="py-3 px-3 whitespace-nowrap">Route (From → To)</th>
                  <th className="py-3 px-3 whitespace-nowrap">Items & Qty</th>
                  <th className="py-3 px-3 whitespace-nowrap">Reason</th>
                  <th className="py-3 px-3 whitespace-nowrap">Requested By</th>
                  <th className="py-3 px-3 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scopedFilteredTransfers.map((trf) => {
                  const totalQty = trf.items.reduce((s, i) => s + i.quantity, 0);
                  const firstItem = trf.items[0];
                  return (
                    <tr key={trf.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap align-middle">
                        <p className="font-mono font-semibold text-slate-900 text-xs">
                          {trf.transferNumber}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {trf.transferDate ? `${trf.transferDate} • ` : ''}
                          {trf.createdAt}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 align-middle min-w-[200px]">
                        <p className="text-xs font-medium text-slate-800 truncate max-w-[240px]" title={trf.sourceWarehouseName}>
                          {trf.sourceWarehouseName}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 truncate max-w-[240px]" title={trf.destWarehouseName}>
                          <ArrowRight className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span className="truncate font-medium text-slate-700">{trf.destWarehouseName}</span>
                        </p>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap align-middle">
                        <p className="font-semibold text-slate-900 text-xs">
                          {trf.items.length} SKU{trf.items.length === 1 ? '' : 's'} • {totalQty} units
                        </p>
                        {firstItem && (
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5 truncate max-w-[180px]">
                            {firstItem.sku}
                            {trf.items.length > 1 ? ` +${trf.items.length - 1} more` : ''}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-700 whitespace-nowrap align-middle">
                        {trf.reason ?? 'Store Replenishment'}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-700 whitespace-nowrap align-middle">
                        {trf.requestedBy}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap align-middle">
                        <StatusPill tone={statusTone(trf.status)} hideIcon>
                          {trf.status}
                        </StatusPill>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap align-middle">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`View ${trf.transferNumber}`}
                            title="View transfer details"
                            onClick={() => setViewTrfId(trf.id)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {trf.status === 'Draft' && canCreate && (
                            <Button
                              size="sm"
                              onClick={() =>
                                advanceStockTransfer({ transferId: trf.id, action: 'submit' })
                              }
                            >
                              Submit
                            </Button>
                          )}
                          {trf.status === 'Pending Approval' &&
                            (canApproveTransfer(trf) ? (
                              <Button
                                size="sm"
                                onClick={() =>
                                  advanceStockTransfer({ transferId: trf.id, action: 'approve' })
                                }
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </Button>
                            ) : canApprove && trf.requestedBy === user?.name ? (
                              <span className="text-[12px] font-medium text-slate-500 px-2 py-1 bg-slate-100 rounded-md">
                                Awaiting manager approval
                              </span>
                            ) : null)}
                          {trf.status === 'Approved' &&
                            (canDispatchTransfer(trf) ? (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setCarrierRef(trf.carrierRef ?? '');
                                  setDispatchTrf(trf);
                                }}
                              >
                                <Truck className="w-3.5 h-3.5" /> Dispatch
                              </Button>
                            ) : canEditTransfer ? (
                              <span className="text-[12px] font-medium text-slate-500 px-2 py-1 bg-slate-100 rounded-md">
                                Awaiting {trf.sourceWarehouseName} dispatch
                              </span>
                            ) : null)}
                          {(trf.status === 'In Transit' || trf.status === 'Partially Received') &&
                            (canReceiveTransfer(trf) ? (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setReceivingTrf(trf);
                                  setReceiptRemarks(trf.receiptRemarks ?? '');
                                  const init: Record<string, number> = {};
                                  trf.items.forEach((i) => {
                                    init[i.variantId] = Math.max(
                                      0,
                                      i.quantity - (i.receivedQuantity ?? 0)
                                    );
                                  });
                                  setReceivedQtys(init);
                                }}
                              >
                                <PackageCheck className="w-3.5 h-3.5" /> Receive
                              </Button>
                            ) : canEditTransfer ? (
                              <span className="text-[12px] font-medium text-slate-500 px-2 py-1 bg-slate-100 rounded-md">
                                Awaiting {trf.destWarehouseName} receipt
                              </span>
                            ) : null)}
                          {trf.status === 'Received' && canEditTransfer && (
                            <Button
                              size="sm"
                              onClick={() =>
                                advanceStockTransfer({ transferId: trf.id, action: 'confirm' })
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Confirm
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create Multi-SKU Transfer Modal */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Stock Transfer Request"
        subtitle="Request or dispatch one or more SKUs between warehouses and stores"
        size="lg"
      >
        <div className="space-y-4 text-sm">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium text-xs">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Source Location *
              </label>
              <select
                value={sourceWhId}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setSourceWhId(nextSrc);
                  setDraftItems([]);
                  const first = balances.find(
                    (b) => b.warehouseId === nextSrc && computeAvailableStock(b) > 0
                  );
                  setSelectedVarId(first?.variantId ?? '');
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {allLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.kind})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Destination Location *
              </label>
              <select
                value={destWhId}
                onChange={(e) => setDestWhId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {allLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.kind})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Transfer Reason</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {TRANSFER_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Transfer Date</label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Expected Arrival (Optional)
              </label>
              <input
                type="date"
                value={expectedArrivalDate}
                onChange={(e) => setExpectedArrivalDate(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
              />
            </div>
          </div>

          {/* Multi-SKU Line Item Builder */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800 text-xs uppercase tracking-wider">
                Transfer Items ({draftItems.length})
              </span>
              <span className="text-xs text-slate-500">
                Add one or more SKUs available at source
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1 space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={skuSearch}
                    onChange={(e) => setSkuSearch(e.target.value)}
                    placeholder="Filter available SKUs at source..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <select
                  aria-label="Select SKU to transfer"
                  value={selectedVarId}
                  onChange={(e) => setSelectedVarId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  {filteredSourceBalances.length === 0 && (
                    <option value="">No available stock at this source</option>
                  )}
                  {filteredSourceBalances.map((b) => (
                    <option key={b.id} value={b.variantId}>
                      {b.sku} — {b.productName} ({b.colour ?? 'Std'}/{b.size ?? 'Std'}) •{' '}
                      {computeAvailableStock(b)} avail
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={addQty}
                    onChange={(e) => setAddQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 h-9 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddLineItem}
                  className="h-9 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add SKU
                </Button>
              </div>
            </div>

            {draftItems.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <tr>
                      <th className="py-2 px-2.5">SKU & Product</th>
                      <th className="py-2 px-2">Colour / Size</th>
                      <th className="py-2 px-2 w-24">Qty</th>
                      <th className="py-2 px-2.5 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftItems.map((item) => (
                      <tr key={item.variantId}>
                        <td className="py-1.5 px-2.5">
                          <div className="font-mono font-semibold text-slate-900">{item.sku}</div>
                          <div className="text-slate-500">{item.productName}</div>
                        </td>
                        <td className="py-1.5 px-2 text-slate-700">
                          {item.colour ?? '—'} / {item.size ?? '—'}
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) => {
                              const val = Math.max(1, Number(e.target.value) || 1);
                              setDraftItems((prev) =>
                                prev.map((x) =>
                                  x.variantId === item.variantId ? { ...x, quantity: val } : x
                                )
                              );
                            }}
                            className="w-20 h-7 px-2 rounded border border-slate-200 tabular-nums"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems((prev) =>
                                prev.filter((x) => x.variantId !== item.variantId)
                              )
                            }
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer">
            <span className="font-medium text-slate-800">
              Requires manager approval before dispatch
            </span>
            <input
              type="checkbox"
              checked={requiresApproval}
              onChange={(e) => setRequiresApproval(e.target.checked)}
              className="rounded border-slate-300 text-accent"
            />
          </label>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Notes / Instructions (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Seasonal stock rebalance, urgent store replenishment..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="outline" onClick={() => submitTransferForm(true)}>
              Save as Draft
            </Button>
            <Button type="button" onClick={() => submitTransferForm(false)}>
              Submit Transfer
            </Button>
          </div>
        </div>
      </Drawer>

      {/* View Transfer Details Modal */}
      <Drawer
        open={!!viewTrf}
        onClose={() => setViewTrfId(null)}
        title={viewTrf ? `Transfer ${viewTrf.transferNumber}` : 'Transfer Details'}
        subtitle={
          viewTrf
            ? `${viewTrf.sourceWarehouseName} → ${viewTrf.destWarehouseName} • ${viewTrf.createdAt}`
            : undefined
        }
        size="lg"
      >
        {viewTrf && (
          <div className="space-y-4 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <span>{viewTrf.sourceWarehouseName}</span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
                <span>{viewTrf.destWarehouseName}</span>
              </div>
              <StatusPill tone={statusTone(viewTrf.status)} hideIcon>
                {viewTrf.status}
              </StatusPill>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-slate-200 bg-white text-xs">
              <div>
                <p className="text-slate-500">Reason</p>
                <p className="font-semibold text-slate-900">
                  {viewTrf.reason ?? 'Store Replenishment'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Transfer Date</p>
                <p className="font-mono text-slate-800">{viewTrf.transferDate ?? '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Expected Arrival</p>
                <p className="font-mono text-slate-800">{viewTrf.expectedArrivalDate ?? '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Carrier / Tracking #</p>
                <p className="font-mono text-slate-800">{viewTrf.carrierRef ?? '—'}</p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">SKU</th>
                    <th className="py-2.5 px-3">Product</th>
                    <th className="py-2.5 px-3">Colour / Size</th>
                    <th className="py-2.5 px-3 text-right">Dispatched</th>
                    <th className="py-2.5 px-3 text-right">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewTrf.items.map((item) => {
                    const meta = getItemMeta(item);
                    return (
                      <tr key={item.variantId}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                          {item.sku}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{item.productName}</td>
                        <td className="py-2 px-3 text-slate-600">
                          {meta.colour} / {meta.size}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold">
                          {item.quantity}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold text-emerald-700">
                          {item.receivedQuantity !== undefined ? item.receivedQuantity : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1.5 text-xs text-slate-600">
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span>
                  Requested By: <strong className="text-slate-800">{viewTrf.requestedBy}</strong>
                </span>
                {viewTrf.approvedBy && (
                  <span>
                    Approved By: <strong className="text-slate-800">{viewTrf.approvedBy}</strong>
                  </span>
                )}
                {viewTrf.dispatchedBy && (
                  <span>
                    Dispatched By: <strong className="text-slate-800">{viewTrf.dispatchedBy}</strong>
                  </span>
                )}
                {viewTrf.receivedBy && (
                  <span>
                    Received By: <strong className="text-slate-800">{viewTrf.receivedBy}</strong>
                  </span>
                )}
              </div>
              {viewTrf.notes && (
                <p>
                  Notes: <span className="text-slate-800">{viewTrf.notes}</span>
                </p>
              )}
              {viewTrf.receiptRemarks && (
                <p>
                  Receipt Remarks:{' '}
                  <span className="text-slate-800">{viewTrf.receiptRemarks}</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                {viewTrf.status === 'Draft' && canCreate && (
                  <Button
                    size="sm"
                    onClick={() => advanceStockTransfer({ transferId: viewTrf.id, action: 'submit' })}
                  >
                    Submit Transfer
                  </Button>
                )}
                {viewTrf.status === 'Pending Approval' &&
                  (canApproveTransfer(viewTrf) ? (
                    <Button
                      size="sm"
                      onClick={() => advanceStockTransfer({ transferId: viewTrf.id, action: 'approve' })}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </Button>
                  ) : canApprove && viewTrf.requestedBy === user?.name ? (
                    <span className="text-[12.5px] font-medium text-slate-500 px-2.5 py-1.5 bg-slate-100 rounded-md">
                      Awaiting manager approval
                    </span>
                  ) : null)}
                {viewTrf.status === 'Approved' &&
                  (canDispatchTransfer(viewTrf) ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setViewTrfId(null);
                        setCarrierRef(viewTrf.carrierRef ?? '');
                        setDispatchTrf(viewTrf);
                      }}
                    >
                      <Truck className="w-3.5 h-3.5" /> Dispatch
                    </Button>
                  ) : canEditTransfer ? (
                    <span className="text-[12.5px] font-medium text-slate-500 px-2.5 py-1.5 bg-slate-100 rounded-md">
                      Awaiting {viewTrf.sourceWarehouseName} dispatch
                    </span>
                  ) : null)}
                {(viewTrf.status === 'In Transit' || viewTrf.status === 'Partially Received') &&
                  (canReceiveTransfer(viewTrf) ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setViewTrfId(null);
                        setReceivingTrf(viewTrf);
                        setReceiptRemarks(viewTrf.receiptRemarks ?? '');
                        const init: Record<string, number> = {};
                        viewTrf.items.forEach((i) => {
                          init[i.variantId] = Math.max(0, i.quantity - (i.receivedQuantity ?? 0));
                        });
                        setReceivedQtys(init);
                      }}
                    >
                      <PackageCheck className="w-3.5 h-3.5" /> Receive at Destination
                    </Button>
                  ) : canEditTransfer ? (
                    <span className="text-[12.5px] font-medium text-slate-500 px-2.5 py-1.5 bg-slate-100 rounded-md">
                      Awaiting {viewTrf.destWarehouseName} receipt
                    </span>
                  ) : null)}
                {viewTrf.status === 'Received' && canEditTransfer && (
                  <Button
                    size="sm"
                    onClick={() => advanceStockTransfer({ transferId: viewTrf.id, action: 'confirm' })}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Complete
                  </Button>
                )}
                {(viewTrf.status === 'Draft' ||
                  viewTrf.status === 'Pending Approval' ||
                  viewTrf.status === 'Approved') &&
                  (canEditTransfer || canCreate) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      advanceStockTransfer({ transferId: viewTrf.id, action: 'cancel' });
                      setViewTrfId(null);
                    }}
                    className="text-rose-600"
                  >
                    <X className="w-3.5 h-3.5" /> Cancel Transfer
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => printTransferChallan(viewTrf)}>
                  <Printer className="w-3.5 h-3.5" /> Print Challan
                </Button>
                <Button variant="outline" size="sm" onClick={() => setViewTrfId(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Dispatch Modal */}
      <Drawer
        open={!!dispatchTrf}
        onClose={() => setDispatchTrf(null)}
        title={dispatchTrf ? `Dispatch ${dispatchTrf.transferNumber}` : 'Dispatch Transfer'}
        subtitle={
          dispatchTrf
            ? `${dispatchTrf.sourceWarehouseName} → ${dispatchTrf.destWarehouseName}`
            : undefined
        }
        size="sm"
      >
        {dispatchTrf && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-slate-600">
              Dispatching deducts stock from <strong>{dispatchTrf.sourceWarehouseName}</strong> and places it{' '}
              <strong>In Transit</strong>. Destination stock increases only upon receipt confirmation.
            </p>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Carrier / Vehicle / Tracking # (Optional)
              </label>
              <input
                type="text"
                value={carrierRef}
                onChange={(e) => setCarrierRef(e.target.value)}
                placeholder="e.g. KA-01-TR-4421 / BlueDart #8921"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setDispatchTrf(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  advanceStockTransfer({
                    transferId: dispatchTrf.id,
                    action: 'dispatch',
                    carrierRef,
                  });
                  setDispatchTrf(null);
                }}
              >
                <Truck className="w-3.5 h-3.5" /> Confirm Dispatch
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Receive at Destination Modal */}
      <Drawer
        open={!!receivingTrf}
        onClose={() => setReceivingTrf(null)}
        title={`Receive Transfer ${receivingTrf?.transferNumber ?? ''}`}
        subtitle="Confirm actual received quantities at destination. Partial receipts keep status open."
        size="md"
      >
        {receivingTrf && (
          <div className="space-y-4 text-sm">
            <div className="space-y-2">
              {receivingTrf.items.map((item) => {
                const meta = getItemMeta(item);
                const alreadyReceived = item.receivedQuantity ?? 0;
                const remaining = Math.max(0, item.quantity - alreadyReceived);
                return (
                  <div
                    key={item.variantId}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{item.sku}</p>
                      <p className="text-xs text-slate-600">
                        {item.productName} ({meta.colour} / {meta.size}) • Dispatched:{' '}
                        <strong>{item.quantity}</strong>
                        {alreadyReceived > 0 && (
                          <span>
                            {' '}• Received: <strong>{alreadyReceived}</strong> • Remaining:{' '}
                            <strong>{remaining}</strong>
                          </span>
                        )}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={remaining}
                      value={receivedQtys[item.variantId] ?? remaining}
                      onChange={(e) =>
                        setReceivedQtys({
                          ...receivedQtys,
                          [item.variantId]: Math.max(
                            0,
                            Math.min(remaining, Number(e.target.value))
                          ),
                        })
                      }
                      className="w-24 h-9 px-3 rounded-lg border border-slate-200 text-right tabular-nums"
                    />
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Receipt Remarks / Discrepancy Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={receiptRemarks}
                onChange={(e) => setReceiptRemarks(e.target.value)}
                placeholder="Note any short-received cartons or transit damage..."
                className="w-full p-2.5 rounded-lg border border-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setReceivingTrf(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  advanceStockTransfer({
                    transferId: receivingTrf.id,
                    action: 'receive',
                    receivedQuantities: receivedQtys,
                    receiptRemarks,
                  });
                  setReceivingTrf(null);
                }}
              >
                Confirm Receipt at Destination
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
