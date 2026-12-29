import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { computeAvailableStock } from '@/data/inventoryData';
import { getTodayIsoDate } from '@/utils/gps';
import {
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  StockBalanceRecord,
  StockTransferItem,
  StockTransferRecord,
  TransferStatus,
  TransportDetails,
} from '@/types/erp';
import {
  DEFAULT_TRANSPORT_DETAILS,
  TransportDetailsFields,
  isValidIndianMobile,
} from '@/components/inventory/TransportDetailsFields';
import {
  type BackendProductPayload,
  type BackendStockBalancePayload,
  type BackendStockTransferPayload,
  backendBalanceToFrontend,
  backendProductToFrontend,
  backendTransferToFrontend,
  resolveLocationIds,
} from '@/services/catalogInventoryMapper';
import {
  type BackendStorePayload,
  type BackendWarehousePayload,
  backendStoreToOrgStore,
  backendWarehouseToOrgWarehouse,
  to10DigitPhone,
} from '@/services/rbacMapper';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  'Dispatched',
  'In Transit',
  'Cancelled',
];

type TransferWithActor = StockTransferRecord & { requestedByUserId?: string };

const DISPATCH_MODE_MAP: Record<
  string,
  'OWN_FLEET' | 'COURIER_PARCEL' | 'TRANSPORT_LORRY' | 'OTHER'
> = {
  'Own Fleet': 'OWN_FLEET',
  'Courier / Parcel': 'COURIER_PARCEL',
  'Transport / Lorry': 'TRANSPORT_LORRY',
  Other: 'OTHER',
};

export const TransfersPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, hasCapability, scopeOf } = usePermissions();
  const canViewTransfers = can('transfers', 'view');

  const [transfers, setTransfers] = useState<TransferWithActor[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [saving, setSaving] = useState(false);

  const loadTransfersData = useCallback(async () => {
    if (!canViewTransfers) return;
    try {
      const [trfRes, balRes, prodRes, whRes, stRes] = await Promise.all([
        apiRequest<{ items: BackendStockTransferPayload[] }>('/inventory/transfers?pageSize=100'),
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100').catch(
          () => ({ items: [] })
        ),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100').catch(
          () => ({ items: [] })
        ),
        apiRequest<BackendWarehousePayload[]>('/warehouses').catch(() => []),
        apiRequest<BackendStorePayload[]>('/stores').catch(() => []),
      ]);

      setTransfers((trfRes.items ?? []).map(backendTransferToFrontend));
      setBalances((balRes.items ?? []).map(backendBalanceToFrontend));
      setProducts((prodRes.items ?? []).map((p) => backendProductToFrontend(p)));
      setWarehouses((whRes ?? []).map(backendWarehouseToOrgWarehouse));
      setStores((stRes ?? []).map(backendStoreToOrgStore));
    } catch (err) {
      addToast({
        title: 'Failed to load stock transfers',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canViewTransfers, addToast]);

  useEffect(() => {
    loadTransfersData();
  }, [loadTransfersData]);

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

  // View / Dispatch Modals
  const [viewTrfId, setViewTrfId] = useState<string | null>(null);
  const [dispatchTrf, setDispatchTrf] = useState<StockTransferRecord | null>(null);
  const [dispatchTransport, setDispatchTransport] = useState<TransportDetails>(
    DEFAULT_TRANSPORT_DETAILS
  );
  const [dispatchError, setDispatchError] = useState<string | null>(null);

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

  const canApproveTransfer = (trf: TransferWithActor) => {
    if (!canApprove) return false;
    if (isSuperAdmin) return true;
    if (trf.requestedByUserId && user?.id) {
      return trf.requestedByUserId !== user.id;
    }
    return trf.requestedBy !== user?.name;
  };

  const canDispatchTransfer = (trf: TransferWithActor) =>
    canEditTransfer && (isCompanyScoped || userLocationIds.has(trf.sourceWarehouseId));

  const canReceiveTransfer = (trf: TransferWithActor) =>
    canEditTransfer && (isCompanyScoped || userLocationIds.has(trf.destWarehouseId));

  const handleTransferAction = async (
    trf: TransferWithActor,
    action: 'submit' | 'approve' | 'dispatch' | 'receive' | 'cancel',
    transport?: TransportDetails
  ): Promise<{ ok: boolean; error?: string }> => {
    setSaving(true);
    try {
      if (action === 'submit') {
        await apiRequest(`/inventory/transfers/${trf.id}/submit`, { method: 'POST' });
        addToast({ title: `Transfer ${trf.transferNumber} submitted for approval`, tone: 'success' });
      } else if (action === 'approve') {
        await apiRequest(`/inventory/transfers/${trf.id}/approve`, { method: 'POST' });
        addToast({ title: `Transfer ${trf.transferNumber} approved`, tone: 'success' });
      } else if (action === 'dispatch') {
        const driverPhone = to10DigitPhone(transport?.driverPhone);
        if (transport?.driverPhone?.trim() && !isValidIndianMobile(transport.driverPhone)) {
          setSaving(false);
          return { ok: false, error: 'Driver mobile must be a valid 10-digit number.' };
        }
        await apiRequest(`/inventory/transfers/${trf.id}/dispatch`, {
          method: 'POST',
          body: {
            dispatchMode: DISPATCH_MODE_MAP[transport?.dispatchMode ?? 'Transport / Lorry'] ?? 'OTHER',
            customDispatchMode: transport?.customDispatchMode?.trim() || undefined,
            carrierName: transport?.carrierName?.trim() || undefined,
            carrierRef: transport?.trackingOrVehicleRef?.trim() || undefined,
            driverName: transport?.driverName?.trim() || undefined,
            driverPhone: driverPhone || null,
          },
        });
        addToast({ title: `Transfer ${trf.transferNumber} dispatched`, tone: 'success' });
      } else if (action === 'receive') {
        const items = trf.items
          .map((i) => ({
            productVariantId: i.variantId,
            receivedQuantity: Math.max(0, i.quantity - (i.receivedQuantity ?? 0)),
            rejectedQuantity: 0,
          }))
          .filter((i) => i.receivedQuantity > 0);
        await apiRequest(`/inventory/transfers/${trf.id}/receive`, {
          method: 'POST',
          body: { items },
        });
        addToast({ title: `Transfer ${trf.transferNumber} received into stock`, tone: 'success' });
      } else if (action === 'cancel') {
        await apiRequest(`/inventory/transfers/${trf.id}/cancel`, {
          method: 'POST',
          body: { reason: 'Cancelled by user' },
        });
        addToast({ title: `Transfer ${trf.transferNumber} cancelled`, tone: 'success' });
      }
      await loadTransfersData();
      return { ok: true };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Transfer action failed.';
      addToast({ title: 'Transfer action failed', description: msg, tone: 'error' });
      return { ok: false, error: msg };
    } finally {
      setSaving(false);
    }
  };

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

  const displayStatusLabel = (status: TransferStatus) =>
    status === 'Completed' ? 'Dispatched' : status;

  const printTransferChallan = (trf: StockTransferRecord) => {
    const win = window.open('', '_blank', 'width=940,height=800');
    if (!win) return;
    const totalUnits = trf.items.reduce((sum, i) => sum + i.quantity, 0);
    const dispatchMode = trf.transport?.dispatchMode ?? 'Standard Dispatch';
    const carrierName = trf.transport?.carrierName || '—';
    const refNo = trf.transport?.trackingOrVehicleRef || trf.carrierRef || '—';
    const driver = trf.transport?.driverContact || '—';
    const rowsHtml = trf.items
      .map((item, idx) => {
        const meta = getItemMeta(item);
        return `
          <tr>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;text-align:center;">${idx + 1}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-family:'SFMono-Regular',Consolas,monospace;font-weight:600;color:#0f172a;">${item.sku}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">
              <div style="font-weight:600;color:#0f172a;">${item.productName}</div>
              <div style="font-size:11px;color:#64748b;margin-top:2px;">Colour: ${meta.colour} &bull; Size: ${meta.size}</div>
            </td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a;">${item.quantity}</td>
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
            @page { size: A4; margin: 16mm; }
            * { box-sizing: border-box; }
            body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #fff; }
            .sheet { max-width: 820px; margin: 0 auto; }
            .top-bar { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 18px; border-bottom: 2px solid #1e293b; margin-bottom: 20px; }
            .company-name { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
            .company-meta { font-size: 11px; color: #64748b; margin: 4px 0 0; }
            .doc-box { text-align: right; }
            .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #4f46e5; margin: 0; }
            .doc-num { font-size: 18px; font-weight: 800; font-family: 'SFMono-Regular', Consolas, monospace; margin: 4px 0; color: #0f172a; }
            .status-pill { display: inline-block; padding: 3px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; font-size: 11px; font-weight: 700; }
            .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
            .panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
            .panel-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; margin: 0 0 8px; }
            .kv-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; gap: 12px; }
            .kv-row:last-child { margin-bottom: 0; }
            .kv-label { color: #64748b; }
            .kv-val { font-weight: 600; color: #0f172a; text-align: right; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; margin-bottom: 16px; }
            th { background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 10px 12px; text-align: left; border-bottom: 1px solid #cbd5e1; }
            tfoot td { background: #f8fafc; padding: 10px 12px; font-weight: 700; border-top: 2px solid #cbd5e1; font-size: 12px; }
            .notes-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; font-size: 12px; color: #334155; margin-bottom: 24px; background: #fff; }
            .signoffs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 36px; }
            .sign-card { border-top: 1px solid #94a3b8; padding-top: 8px; font-size: 11px; color: #475569; }
            .sign-card strong { display: block; color: #0f172a; font-size: 11.5px; margin-bottom: 2px; }
            .footer-note { margin-top: 28px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <div class="sheet">
            <div class="top-bar">
              <div>
                <p class="company-name">${tenant.name}</p>
                <p class="company-meta">Inter-Location Stock Movement Document &bull; ${tenant.code}</p>
              </div>
              <div class="doc-box">
                <p class="doc-title">Stock Transfer Challan</p>
                <p class="doc-num">${trf.transferNumber}</p>
                <span class="status-pill">${displayStatusLabel(trf.status)}</span>
              </div>
            </div>

            <div class="two-col">
              <div class="panel">
                <p class="panel-title">Route &amp; Transfer Details</p>
                <div class="kv-row"><span class="kv-label">From (Source)</span><span class="kv-val">${trf.sourceWarehouseName}</span></div>
                <div class="kv-row"><span class="kv-label">To (Destination)</span><span class="kv-val">${trf.destWarehouseName}</span></div>
                <div class="kv-row"><span class="kv-label">Transfer Date</span><span class="kv-val">${trf.transferDate ?? trf.createdAt}</span></div>
                <div class="kv-row"><span class="kv-label">Reason</span><span class="kv-val">${trf.reason ?? 'Store Replenishment'}</span></div>
              </div>
              <div class="panel">
                <p class="panel-title">Transport &amp; Logistics</p>
                <div class="kv-row"><span class="kv-label">Dispatch Mode</span><span class="kv-val">${dispatchMode}</span></div>
                <div class="kv-row"><span class="kv-label">Carrier / Transport</span><span class="kv-val">${carrierName}</span></div>
                <div class="kv-row"><span class="kv-label">Tracking / Vehicle #</span><span class="kv-val" style="font-family:monospace;">${refNo}</span></div>
                <div class="kv-row"><span class="kv-label">Driver Contact</span><span class="kv-val">${driver}</span></div>
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th style="width:44px;text-align:center;">#</th>
                  <th style="width:150px;">SKU</th>
                  <th>Product &amp; Variant</th>
                  <th style="width:110px;text-align:right;">Qty</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
              <tfoot>
                <tr>
                  <td colspan="3" style="text-align:right;color:#475569;">Total Items (${trf.items.length} SKU${trf.items.length === 1 ? '' : 's'})</td>
                  <td style="text-align:right;color:#0f172a;">${totalUnits} units</td>
                </tr>
              </tfoot>
            </table>

            ${
              trf.notes || trf.transport?.dispatchNotes
                ? `<div class="notes-box">
                    ${trf.notes ? `<div><strong>Transfer Notes:</strong> ${trf.notes}</div>` : ''}
                    ${trf.transport?.dispatchNotes ? `<div style="margin-top:4px;"><strong>Dispatch / Gate Pass Remarks:</strong> ${trf.transport.dispatchNotes}</div>` : ''}
                  </div>`
                : ''
            }

            <div class="signoffs">
              <div class="sign-card"><strong>Requested By</strong>${trf.requestedBy}</div>
              <div class="sign-card"><strong>Approved By</strong>${trf.approvedBy ?? '—'}</div>
              <div class="sign-card"><strong>Dispatched By</strong>${trf.dispatchedBy ?? '—'}</div>
            </div>

            <div class="footer-note">
              <span>Generated by ${tenant.name} ERP</span>
              <span>Document: ${trf.transferNumber}</span>
            </div>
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

  const submitTransferForm = async (saveAsDraft: boolean) => {
    setFormError(null);
    if (!sourceWhId || !destWhId) {
      setFormError('Select both source and destination locations.');
      return;
    }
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

    const srcIds = resolveLocationIds(sourceWhId, warehouses, stores);
    const dstIds = resolveLocationIds(destWhId, warehouses, stores);
    setSaving(true);
    try {
      await apiRequest('/inventory/transfers', {
        method: 'POST',
        body: {
          sourceWarehouseId: srcIds.warehouseId,
          sourceStoreId: srcIds.storeId,
          destinationWarehouseId: dstIds.warehouseId,
          destinationStoreId: dstIds.storeId,
          transferDate: transferDate || undefined,
          expectedArrivalDate: expectedArrivalDate || undefined,
          reason: reason || undefined,
          remarks: notes.trim() || undefined,
          requiresApproval,
          saveAsDraft,
          items: itemsToSubmit.map((i) => ({
            productVariantId: i.variantId,
            quantity: i.quantity,
          })),
        },
      });
      await loadTransfersData();
      setCreateOpen(false);
      addToast({
        title: saveAsDraft ? 'Transfer draft saved' : 'Stock transfer created',
        tone: 'success',
      });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to create transfer.');
    } finally {
      setSaving(false);
    }
  };

  const statusTone = (status: TransferStatus) => {
    if (status === 'Dispatched' || status === 'Completed' || status === 'Received') return 'success';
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
                          {displayStatusLabel(trf.status)}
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
                          {(trf.status === 'Draft' ||
                            trf.status === 'Pending Approval' ||
                            trf.status === 'Approved') &&
                            (canEditTransfer || canCreate) && (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`Cancel ${trf.transferNumber}`}
                              title="Cancel transfer"
                              disabled={saving}
                              onClick={() => handleTransferAction(trf, 'cancel')}
                              className="text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {trf.status === 'Draft' && canCreate && (
                            <Button
                              size="sm"
                              disabled={saving}
                              onClick={() => handleTransferAction(trf, 'submit')}
                            >
                              Submit
                            </Button>
                          )}
                          {trf.status === 'Pending Approval' &&
                            (canApproveTransfer(trf) ? (
                              <Button
                                size="sm"
                                disabled={saving}
                                onClick={() => handleTransferAction(trf, 'approve')}
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </Button>
                            ) : canApprove && (trf.requestedByUserId ? trf.requestedByUserId === user?.id : trf.requestedBy === user?.name) ? (
                              <span className="text-[12px] font-medium text-slate-500 px-2 py-1 bg-slate-100 rounded-md">
                                Awaiting manager approval
                              </span>
                            ) : null)}
                          {trf.status === 'Approved' &&
                            (canDispatchTransfer(trf) ? (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setDispatchTransport({
                                    ...DEFAULT_TRANSPORT_DETAILS,
                                    ...(trf.transport ?? {}),
                                    trackingOrVehicleRef:
                                      trf.transport?.trackingOrVehicleRef ?? trf.carrierRef ?? '',
                                  });
                                  setDispatchError(null);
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

      {/* Transfer Dispatch History */}
      {(() => {
        const historyTransfers = scopedBaseTransfers.filter(
          (t) =>
            t.status === 'Dispatched' ||
            t.status === 'In Transit' ||
            t.status === 'Partially Received' ||
            t.status === 'Received' ||
            t.status === 'Completed'
        );
        return (
          <Card className="overflow-hidden">
            <CardHeader>
              <div>
                <CardTitle>Transfer Dispatch History</CardTitle>
                <CardDescription>
                  Dispatched inter-location transfers with transport references
                </CardDescription>
              </div>
            </CardHeader>
            {historyTransfers.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState
                  icon={<CheckCircle2 className="w-6 h-6" />}
                  title="No transfer dispatches yet"
                  description="Dispatched transfers will appear here with carrier and receipt details."
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12px] font-semibold text-slate-600">
                      <th className="py-3 px-4 whitespace-nowrap">Transfer #</th>
                      <th className="py-3 px-3 whitespace-nowrap">Route (From → To)</th>
                      <th className="py-3 px-3 whitespace-nowrap">Items & Qty</th>
                      <th className="py-3 px-3 whitespace-nowrap">Transport & Ref</th>
                      <th className="py-3 px-3 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {historyTransfers.map((trf) => {
                      const totalQty = trf.items.reduce((s, i) => s + i.quantity, 0);
                      const carrierLabel =
                        trf.transport?.carrierName || trf.transport?.dispatchMode || 'Standard Transport';
                      const refLabel =
                        trf.transport?.trackingOrVehicleRef || trf.carrierRef || '—';
                      return (
                        <tr key={trf.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-mono font-semibold text-slate-900 text-xs">
                              {trf.transferNumber}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {trf.dispatchedBy ? `By ${trf.dispatchedBy}` : trf.updatedAt}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <span className="font-medium text-slate-800">{trf.sourceWarehouseName}</span>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span className="font-medium text-slate-800">{trf.destWarehouseName}</span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-xs">
                            <p className="font-semibold text-slate-900">
                              {trf.items.length} SKU{trf.items.length === 1 ? '' : 's'} • {totalQty} units
                            </p>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <p className="font-medium text-slate-800">{carrierLabel}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {refLabel}
                              {trf.transport?.driverContact ? ` • ${trf.transport.driverContact}` : ''}
                            </p>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <StatusPill tone={statusTone(trf.status)} hideIcon>
                              {displayStatusLabel(trf.status)}
                            </StatusPill>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                title="View transfer details"
                                onClick={() => setViewTrfId(trf.id)}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                title="Print Transfer Challan"
                                onClick={() => printTransferChallan(trf)}
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </Button>
                              {(trf.status === 'In Transit' ||
                                trf.status === 'Dispatched' ||
                                trf.status === 'Partially Received') &&
                                canReceiveTransfer(trf) && (
                                  <Button
                                    size="sm"
                                    disabled={saving}
                                    onClick={() => handleTransferAction(trf, 'receive')}
                                  >
                                    <Check className="w-3.5 h-3.5" /> Receive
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
        );
      })()}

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
            <Button type="button" variant="outline" disabled={saving} onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => submitTransferForm(true)}>
              Save as Draft
            </Button>
            <Button type="button" disabled={saving} onClick={() => submitTransferForm(false)}>
              {saving ? 'Submitting...' : 'Submit Transfer'}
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
                {displayStatusLabel(viewTrf.status)}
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
                    disabled={saving}
                    onClick={() => handleTransferAction(viewTrf, 'submit')}
                  >
                    Submit Transfer
                  </Button>
                )}
                {viewTrf.status === 'Pending Approval' &&
                  (canApproveTransfer(viewTrf) ? (
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() => handleTransferAction(viewTrf, 'approve')}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </Button>
                  ) : canApprove && (viewTrf.requestedByUserId ? viewTrf.requestedByUserId === user?.id : viewTrf.requestedBy === user?.name) ? (
                    <span className="text-[12.5px] font-medium text-slate-500 px-2.5 py-1.5 bg-slate-100 rounded-md">
                      Awaiting manager approval
                    </span>
                  ) : null)}
                {(viewTrf.status === 'In Transit' ||
                  viewTrf.status === 'Dispatched' ||
                  viewTrf.status === 'Partially Received') &&
                  canReceiveTransfer(viewTrf) && (
                    <Button
                      size="sm"
                      disabled={saving}
                      onClick={() => handleTransferAction(viewTrf, 'receive')}
                    >
                      <Check className="w-3.5 h-3.5" /> Receive Transfer
                    </Button>
                  )}
                {viewTrf.status === 'Approved' &&
                  (canDispatchTransfer(viewTrf) ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setViewTrfId(null);
                        setDispatchTransport({
                          ...DEFAULT_TRANSPORT_DETAILS,
                          ...(viewTrf.transport ?? {}),
                          trackingOrVehicleRef:
                            viewTrf.transport?.trackingOrVehicleRef ?? viewTrf.carrierRef ?? '',
                        });
                        setDispatchError(null);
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
                {(viewTrf.status === 'Draft' ||
                  viewTrf.status === 'Pending Approval' ||
                  viewTrf.status === 'Approved') &&
                  (canEditTransfer || canCreate) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={async () => {
                      await handleTransferAction(viewTrf, 'cancel');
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

      {/* Pick & Dispatch Transfer Drawer */}
      <Drawer
        open={!!dispatchTrf}
        onClose={() => setDispatchTrf(null)}
        title={dispatchTrf ? `Pick & Dispatch — ${dispatchTrf.transferNumber}` : 'Dispatch Transfer'}
        subtitle={
          dispatchTrf
            ? `${dispatchTrf.sourceWarehouseName} → ${dispatchTrf.destWarehouseName}`
            : undefined
        }
        size="md"
      >
        {dispatchTrf && (
          <div className="space-y-4 text-sm">
            {dispatchError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {dispatchError}
              </div>
            )}

            <p className="text-xs text-slate-600">
              Dispatching deducts stock from <strong>{dispatchTrf.sourceWarehouseName}</strong> and places it{' '}
              <strong>In Transit</strong> to <strong>{dispatchTrf.destWarehouseName}</strong>.
            </p>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                  <tr>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-3">Colour / Size</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dispatchTrf.items.map((item) => {
                    const meta = getItemMeta(item);
                    return (
                      <tr key={item.variantId}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900">{item.sku}</td>
                        <td className="py-2 px-3 text-slate-700">{item.productName}</td>
                        <td className="py-2 px-3 text-slate-600">{meta.colour} / {meta.size}</td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold">{item.quantity}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <TransportDetailsFields
              value={dispatchTransport}
              onChange={setDispatchTransport}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setDispatchTrf(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={async () => {
                  const res = await handleTransferAction(dispatchTrf, 'dispatch', dispatchTransport);
                  if (!res.ok) {
                    setDispatchError(res.error ?? 'Dispatch failed.');
                    return;
                  }
                  setDispatchTrf(null);
                }}
              >
                <Truck className="w-3.5 h-3.5" /> {saving ? 'Dispatching...' : 'Confirm Dispatch'}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
