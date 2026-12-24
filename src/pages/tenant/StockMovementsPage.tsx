import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Download,
  Edit3,
  Eye,
  History,
  Lock,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { StockMovementRecord, StockMovementType } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

const MOVEMENT_TYPES: StockMovementType[] = [
  'Receipt',
  'Issue',
  'Transfer Out',
  'Transfer In',
  'Cycle Count',
  'Adjustment',
  'Damage / Write-Off',
];

export const StockMovementsPage: React.FC = () => {
  const navigate = useNavigate();
  const movements = useAppStore((s) => s.tenantStockMovements[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const stores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const approveAndPostMovement = useAppStore((s) => s.approveAndPostMovement);
  const updateMovementRecord = useAppStore((s) => s.updateMovementRecord);
  const reverseMovementRecord = useAppStore((s) => s.reverseMovementRecord);
  const logTenantAudit = useAppStore((s) => s.logTenantAudit);
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, hasCapability } = usePermissions();

  const allLocations = useMemo(
    () => [
      ...warehouses.map((w) => ({ id: w.id, name: w.name, kind: 'Warehouse' as const })),
      ...stores.map((s) => ({ id: s.id, name: s.name, kind: 'Store' as const })),
    ],
    [warehouses, stores]
  );

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [whFilter, setWhFilter] = useState('all');
  const [approvalFilter, setApprovalFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  // View / Edit / Reversal Modal
  const [viewMovementId, setViewMovementId] = useState<string | null>(null);
  const [editingMode, setEditingMode] = useState(false);
  const [editQtyDelta, setEditQtyDelta] = useState<number>(0);
  const [editReason, setEditReason] = useState('');
  const [editRefNumber, setEditRefNumber] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalReason, setReversalReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const pendingCount = useMemo(
    () => movements.filter((m) => (m.approvalStatus ?? 'Approved') === 'Pending Approval').length,
    [movements]
  );

  const hasActiveFilters =
    Boolean(search.trim()) ||
    typeFilter !== 'all' ||
    whFilter !== 'all' ||
    approvalFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setWhFilter('all');
    setApprovalFilter('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const getEffectiveIsoDate = (m: StockMovementRecord): string => {
    if (m.date) return m.date;
    const match = m.timestamp.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (match) return match[1];
    if (m.timestamp.toLowerCase().includes('yesterday')) return '2026-12-13';
    return '2026-12-14';
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (whFilter !== 'all' && m.warehouseId !== whFilter) return false;
      const appStatus = m.approvalStatus ?? 'Approved';
      if (approvalFilter !== 'all' && appStatus !== approvalFilter) return false;
      const rowDate = getEffectiveIsoDate(m);
      if (dateFrom && rowDate < dateFrom) return false;
      if (dateTo && rowDate > dateTo) return false;
      if (q) {
        const hay =
          `${m.reference} ${m.referenceNumber ?? ''} ${m.sku} ${m.productName} ${m.reason} ${m.actorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [movements, typeFilter, whFilter, approvalFilter, dateFrom, dateTo, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const viewMovement: StockMovementRecord | null = useMemo(
    () => movements.find((m) => m.id === viewMovementId) ?? null,
    [movements, viewMovementId]
  );

  if (!tenant) return null;

  if (!can('stock_movements', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'Stock Movements' }]}
          title="Stock Movements"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Movement Ledger Restricted"
              description="Your role does not permit viewing stock movement logs."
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

  const canEdit = can('inventory', 'edit') || can('inventory', 'manage');
  const canApprove =
    user?.roleCategory === 'company_super_admin' ||
    hasCapability('approveTransactions') ||
    can('inventory', 'approve');

  const toneForType = (t: StockMovementType) => {
    if (t === 'Receipt' || t === 'Transfer In') return 'success';
    if (t === 'Damage / Write-Off') return 'danger';
    if (t === 'Adjustment' || t === 'Cycle Count') return 'warning';
    return 'info';
  };

  const openViewModal = (m: StockMovementRecord) => {
    setViewMovementId(m.id);
    setEditingMode(false);
    setReversalOpen(false);
    setReversalReason('');
    setModalError(null);
    setEditQtyDelta(m.quantityDelta);
    setEditReason(m.reason);
    setEditRefNumber(m.referenceNumber ?? '');
    setEditRemarks(m.remarks ?? '');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'Stock Movements' }]}
        title="Traceable Stock Movement Ledger"
        description={`Immutable audit trail of receipts, issues, transfers, counts, and adjustments in ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          can('stock_movements', 'export') && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const csvCell = (val: string | number | undefined) => {
                  const str = String(val ?? '');
                  return `"${str.replace(/"/g, '""')}"`;
                };
                const headers = [
                  'Reference',
                  'External Ref',
                  'Timestamp',
                  'Product',
                  'SKU',
                  'Colour',
                  'Size',
                  'Location',
                  'Operation',
                  'Qty Change',
                  'Balance After',
                  'Reason',
                  'Created By',
                  'Approval Status',
                  'Posted Status',
                ];
                const rows = filtered.map((m) => [
                  csvCell(m.reference),
                  csvCell(m.referenceNumber),
                  csvCell(m.timestamp),
                  csvCell(m.productName),
                  csvCell(m.sku),
                  csvCell(m.colour),
                  csvCell(m.size),
                  csvCell(m.warehouseName),
                  csvCell(m.type),
                  csvCell(m.quantityDelta),
                  csvCell(m.balanceAfter),
                  csvCell(m.reason),
                  csvCell(m.actorName),
                  csvCell(m.approvalStatus ?? 'Approved'),
                  csvCell(m.postedStatus ?? 'Posted'),
                ]);
                const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `stock-movements-${tenant.id}.csv`;
                a.click();
                URL.revokeObjectURL(url);

                logTenantAudit({
                  action: 'Exported Stock Movement Ledger',
                  module: 'Stock Movements',
                  recordRef: `WH-${whFilter.toUpperCase()}`,
                  outcome: 'Exported',
                  changeSummary: `Exported ${filtered.length} movement rows to CSV (quantities only).`,
                });
                addToast({
                  title: 'Movement ledger exported',
                  description: `Downloaded stock-movements-${tenant.id}.csv (${filtered.length} rows) & audited.`,
                  tone: 'success',
                });
              }}
            >
              <Download className="w-3.5 h-3.5" /> Export Ledger
            </Button>
          )
        }
      />

      {/* Search & Multi-Criteria Filters */}
      <Card>
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search reference, SKU, product, reason, or created by..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <input
                type="date"
                aria-label="Date from"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-slate-700"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="Date to"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-slate-700"
              />
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label="Filter by location"
                value={whFilter}
                onChange={(e) => {
                  setWhFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Locations</option>
                {allLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by movement type"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Operation Types</option>
                {MOVEMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by approval status"
                value={approvalFilter}
                onChange={(e) => {
                  setApprovalFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Approval Statuses</option>
                <option value="Approved">Approved</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Not Required">Draft / Not Required</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap text-xs">
              <span className="text-slate-500">
                Showing <strong className="text-slate-800">{filtered.length}</strong> of{' '}
                {movements.length} entries
              </span>
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setApprovalFilter(
                      approvalFilter === 'Pending Approval' ? 'all' : 'Pending Approval'
                    );
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                    approvalFilter === 'Pending Approval'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  Pending Approval ({pendingCount})
                </button>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="font-semibold text-accent-fg hover:underline"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Movements Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<History className="w-6 h-6" />}
              title="No stock movements match filters"
              description="Movements appear automatically whenever receipts, issues, counts, adjustments, or transfers are created."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-3">Date & Time</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Location</th>
                  <th className="py-3 px-3">Operation</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3 text-right">Balance</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedRows.map((m) => {
                  const appStatus = m.approvalStatus ?? 'Approved';
                  const postStatus = m.postedStatus ?? 'Posted';
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openViewModal(m)}
                          className="font-mono text-[13px] font-semibold text-accent hover:underline"
                        >
                          {m.reference}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-600 whitespace-nowrap">
                        {m.timestamp}
                      </td>
                      <td className="py-3 px-3 font-mono text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                        {m.sku}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-medium text-slate-900">{m.productName}</span>
                        {(m.colour || m.size) && (
                          <span className="text-xs text-slate-500 ml-1.5">
                            • {m.colour ?? '—'} / {m.size ?? '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-700 whitespace-nowrap">
                        {m.warehouseName}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill tone={toneForType(m.type)} hideIcon>
                          {m.type}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold whitespace-nowrap">
                        <span className={m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {m.balanceAfter}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <StatusPill
                            tone={
                              postStatus === 'Posted'
                                ? 'success'
                                : postStatus === 'Reversed'
                                ? 'neutral'
                                : 'warning'
                            }
                            hideIcon
                          >
                            {postStatus}
                          </StatusPill>
                          {appStatus === 'Pending Approval' && (
                            <StatusPill tone="warning" hideIcon>
                              Pending
                            </StatusPill>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openViewModal(m)}
                          title="View movement details"
                          aria-label={`View movement ${m.reference}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page <strong className="text-slate-900">{safePage}</strong> of{' '}
              <strong className="text-slate-900">{totalPages}</strong> ({filtered.length} entries)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Movement View / Edit / Approve / Reversal Modal */}
      <Drawer
        open={!!viewMovement}
        onClose={() => setViewMovementId(null)}
        title={viewMovement ? `Movement ${viewMovement.reference}` : 'Movement Details'}
        subtitle={
          viewMovement
            ? `${viewMovement.type} • ${viewMovement.warehouseName} • ${viewMovement.timestamp}`
            : undefined
        }
        size="lg"
      >
        {viewMovement && (() => {
          const postStatus = viewMovement.postedStatus ?? 'Posted';
          const appStatus = viewMovement.approvalStatus ?? 'Approved';
          const isPosted = postStatus === 'Posted';
          const isReversed = postStatus === 'Reversed';
          const isEditableStatus = !isPosted && !isReversed;
          const prevQty =
            viewMovement.previousOnHand ?? viewMovement.balanceAfter - viewMovement.quantityDelta;

          return (
            <div className="space-y-4 text-sm">
              {modalError && (
                <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium">
                  {modalError}
                </div>
              )}

              {/* Status Banner */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <StatusPill tone={toneForType(viewMovement.type)} hideIcon>
                    {viewMovement.type}
                  </StatusPill>
                  <StatusPill
                    tone={
                      postStatus === 'Posted'
                        ? 'success'
                        : postStatus === 'Reversed'
                        ? 'neutral'
                        : 'warning'
                    }
                    hideIcon
                  >
                    Posted Status: {postStatus}
                  </StatusPill>
                  <StatusPill
                    tone={
                      appStatus === 'Approved'
                        ? 'success'
                        : appStatus === 'Pending Approval'
                        ? 'warning'
                        : 'neutral'
                    }
                    hideIcon
                  >
                    Approval: {appStatus}
                  </StatusPill>
                </div>
                {isPosted && (
                  <span className="text-xs text-slate-500">
                    Posted records are immutable (use Reversal for corrections)
                  </span>
                )}
              </div>

              {/* Product & Location Details */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200 bg-white text-xs">
                <div>
                  <p className="text-slate-500">Movement Reference</p>
                  <p className="font-mono font-semibold text-slate-900">{viewMovement.reference}</p>
                </div>
                <div>
                  <p className="text-slate-500">Product Name</p>
                  <p className="font-semibold text-slate-900">{viewMovement.productName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Variant / SKU</p>
                  <p className="font-mono font-semibold text-slate-900">{viewMovement.sku}</p>
                </div>
                <div>
                  <p className="text-slate-500">Colour & Size</p>
                  <p className="font-semibold text-slate-800">
                    {viewMovement.colour ?? '—'} • {viewMovement.size ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Warehouse / Store</p>
                  <p className="font-semibold text-slate-800">{viewMovement.warehouseName}</p>
                </div>
                <div>
                  <p className="text-slate-500">External Ref #</p>
                  <p className="font-mono text-slate-800">
                    {viewMovement.referenceNumber ?? '—'}
                  </p>
                </div>
              </div>

              {/* Quantity Snapshot */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl border border-slate-200 bg-white">
                  <p className="text-[11px] text-slate-500">Previous On-Hand</p>
                  <p className="text-base font-bold text-slate-900 tabular-nums">{prevQty}</p>
                </div>
                <div className="p-2.5 rounded-xl border border-slate-200 bg-white">
                  <p className="text-[11px] text-slate-500">Quantity Changed</p>
                  <p
                    className={`text-base font-bold tabular-nums ${
                      viewMovement.quantityDelta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {viewMovement.quantityDelta >= 0
                      ? `+${viewMovement.quantityDelta}`
                      : viewMovement.quantityDelta}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl border border-slate-200 bg-white">
                  <p className="text-[11px] text-slate-500">New On-Hand</p>
                  <p className="text-base font-bold text-slate-900 tabular-nums">
                    {viewMovement.balanceAfter}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl border border-slate-200 bg-white">
                  <p className="text-[11px] text-slate-500">Reserved</p>
                  <p className="text-base font-bold text-sky-700 tabular-nums">
                    {viewMovement.reservedSnapshot ?? 0}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40">
                  <p className="text-[11px] text-emerald-800">Available</p>
                  <p className="text-base font-bold text-emerald-700 tabular-nums">
                    {viewMovement.availableSnapshot ?? viewMovement.balanceAfter}
                  </p>
                </div>
              </div>

              {/* Reason, Remarks, Actors */}
              {!editingMode ? (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 text-xs">
                  <div>
                    <span className="text-slate-500">Reason:</span>{' '}
                    <strong className="text-slate-900">{viewMovement.reason}</strong>
                  </div>
                  {viewMovement.remarks && (
                    <div>
                      <span className="text-slate-500">Remarks:</span>{' '}
                      <span className="text-slate-800">{viewMovement.remarks}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-6 gap-y-1 pt-1 border-t border-slate-100 text-slate-600">
                    <span>
                      Created By: <strong className="text-slate-800">{viewMovement.actorName}</strong>
                    </span>
                    <span>
                      Created At: <strong className="text-slate-800">{viewMovement.timestamp}</strong>
                    </span>
                    {viewMovement.approvedBy && (
                      <span>
                        Approved By: <strong className="text-slate-800">{viewMovement.approvedBy}</strong>
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3 text-xs">
                  <p className="font-bold text-indigo-950">
                    Edit {postStatus} Record {appStatus === 'Pending Approval' ? '(Will Resubmit for Approval)' : ''}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Quantity Delta (+/-)
                      </label>
                      <input
                        type="number"
                        value={editQtyDelta}
                        onChange={(e) => setEditQtyDelta(Number(e.target.value))}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        External Reference #
                      </label>
                      <input
                        type="text"
                        value={editRefNumber}
                        onChange={(e) => setEditRefNumber(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Reason *</label>
                    <input
                      type="text"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                    <input
                      type="text"
                      value={editRemarks}
                      onChange={(e) => setEditRemarks(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingMode(false)}
                    >
                      Cancel Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const res = updateMovementRecord(viewMovement.id, {
                          quantityDelta: editQtyDelta,
                          reason: editReason,
                          referenceNumber: editRefNumber,
                          remarks: editRemarks,
                          resubmitForApproval: appStatus === 'Pending Approval',
                        });
                        if (!res.ok) {
                          setModalError(res.error ?? 'Update failed.');
                          return;
                        }
                        setModalError(null);
                        setEditingMode(false);
                      }}
                    >
                      Save {appStatus === 'Pending Approval' ? '& Resubmit' : 'Changes'}
                    </Button>
                  </div>
                </div>
              )}

              {/* Reversal Input for Posted Records */}
              {reversalOpen && isPosted && (
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/60 space-y-2.5 text-xs">
                  <p className="font-bold text-amber-950">
                    Create Offsetting Reversal Entry for {viewMovement.reference}
                  </p>
                  <input
                    type="text"
                    value={reversalReason}
                    onChange={(e) => setReversalReason(e.target.value)}
                    placeholder="Enter mandatory reversal reason..."
                    className="w-full h-8 px-2.5 rounded-lg border border-amber-200 bg-white"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setReversalOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const res = reverseMovementRecord(viewMovement.id, reversalReason);
                        if (!res.ok) {
                          setModalError(res.error ?? 'Reversal failed.');
                          return;
                        }
                        setModalError(null);
                        setReversalOpen(false);
                        setViewMovementId(null);
                      }}
                    >
                      Post Reversal
                    </Button>
                  </div>
                </div>
              )}

              {/* Audit History */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Audit History
                </p>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white text-xs max-h-[140px] overflow-y-auto">
                  {(viewMovement.auditHistory && viewMovement.auditHistory.length > 0
                    ? viewMovement.auditHistory
                    : [
                        {
                          timestamp: viewMovement.timestamp,
                          actor: viewMovement.actorName,
                          action: 'Posted',
                          summary: `${viewMovement.type} (${viewMovement.quantityDelta >= 0 ? `+${viewMovement.quantityDelta}` : viewMovement.quantityDelta}) — ${viewMovement.reason}`,
                        },
                      ]
                  ).map((entry, idx) => (
                    <div key={idx} className="px-3 py-2 flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900">{entry.action}</span>
                        <span className="text-slate-600"> — {entry.summary}</span>
                      </div>
                      <span className="text-slate-400 whitespace-nowrap shrink-0">
                        {entry.actor} • {entry.timestamp}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
                <div className="flex items-center gap-2">
                  {canEdit && isEditableStatus && !editingMode && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingMode(true)}
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </Button>
                  )}
                  {canApprove && isEditableStatus && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const res = approveAndPostMovement(viewMovement.id);
                        if (!res.ok) {
                          setModalError(res.error ?? 'Approval failed.');
                          return;
                        }
                        setModalError(null);
                      }}
                    >
                      <Check className="w-3.5 h-3.5" /> Approve & Post
                    </Button>
                  )}
                  {canEdit && isPosted && !reversalOpen && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setReversalOpen(true)}
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Create Reversal / Correction
                    </Button>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewMovementId(null)}
                >
                  Close
                </Button>
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
