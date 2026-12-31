import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  Check,
  ClipboardCheck,
  Edit3,
  Eye,
  Lock,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Truck,
  Wallet,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  canUserCreateReorder,
  canUserFulfilReorder,
  computeNetStockPosition,
  filterBalancesForUser,
  filterReordersForUser,
} from '@/store/reorderHelpers';
import {
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  ReorderRequestRecord,
  StockBalanceRecord,
  StockMovementType,
  StockTransferRecord,
} from '@/types/erp';

const EMPTY_REORDER_REQUESTS: ReorderRequestRecord[] = [];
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
  type UsersListResponse,
  backendStoreToOrgStore,
  backendWarehouseToOrgWarehouse,
  unwrapUsersList,
} from '@/services/rbacMapper';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

const ISSUE_REASONS = [
  'Store Replenishment',
  'Samples',
  'Photoshoot / Display',
  'Internal Use',
  'Promotional Use',
  'Return to Supplier',
  'Other',
];

const COUNT_REASONS = [
  'Scheduled Cycle Count',
  'Shelf Audit',
  'Shrinkage Check',
  'Discrepancy Investigation',
  'Other',
];

const ADJUSTMENT_REASONS = [
  'Damaged Stock',
  'Lost / Missing Stock',
  'Found Stock',
  'Stock Correction',
  'Opening Balance Correction',
  'Other',
];

export const InventoryPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const reorderRequests = useAppStore(
    (s) => s.tenantReorderRequests[s.activeTenantId] ?? EMPTY_REORDER_REQUESTS
  );
  const createReorderRequest = useAppStore((s) => s.createReorderRequest);
  const fulfilReorderRequest = useAppStore((s) => s.fulfilReorderRequest);

  const { user, tenant, can, canSeeSensitive, hasCapability } = usePermissions();
  const canViewInventory = can('inventory', 'view');
  const branches = tenant?.branches ?? [];

  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string; designation: string }>>([]);
  const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOp, setSavingOp] = useState(false);
  const [savingReorder, setSavingReorder] = useState(false);

  const loadInventoryData = useCallback(async () => {
    if (!canViewInventory) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [balRes, prodRes, whRes, stRes, userRes, trfRes] = await Promise.all([
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=500'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100').catch(
          () => ({ items: [] })
        ),
        apiRequest<BackendWarehousePayload[]>('/warehouses').catch(() => []),
        apiRequest<BackendStorePayload[]>('/stores').catch(() => []),
        apiRequest<UsersListResponse>('/users?pageSize=100').catch(() => []),
        apiRequest<{ items: BackendStockTransferPayload[] }>('/inventory/transfers?pageSize=100').catch(
          () => ({ items: [] })
        ),
      ]);

      const nextBalances = (balRes.items ?? []).map(backendBalanceToFrontend);
      setBalances(nextBalances);
      setProducts((prodRes.items ?? []).map((p) => backendProductToFrontend(p)));
      setWarehouses((whRes ?? []).map(backendWarehouseToOrgWarehouse));
      setStores((stRes ?? []).map(backendStoreToOrgStore));
      setEmployees(
        unwrapUsersList(userRes).map((u) => ({
          id: u.id,
          name: `${u.firstName} ${u.lastName}`.trim(),
          designation: u.designation || u.roleLabel || 'Staff',
        }))
      );
      setTransfers((trfRes.items ?? []).map(backendTransferToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load inventory',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewInventory, addToast]);

  useEffect(() => {
    loadInventoryData();
  }, [loadInventoryData]);

  const [tab, setTab] = useState<'all' | 'low_stock' | 'reorders'>('all');
  const [search, setSearch] = useState('');
  const [whFilter, setWhFilter] = useState('all');

  // Stock Operation Modal
  const [opOpen, setOpOpen] = useState(false);
  const [opType, setOpType] = useState<StockMovementType>('Receipt');
  const [opVariantSearch, setOpVariantSearch] = useState('');
  const [opVariantId, setOpVariantId] = useState('');
  const [opWarehouseId, setOpWarehouseId] = useState('');
  const [opQty, setOpQty] = useState<number>(10);
  const [opUnitCost, setOpUnitCost] = useState<string>('');
  const [opSupplier, setOpSupplier] = useState('');
  const [opDate, setOpDate] = useState('2026-12-14');
  const [opReason, setOpReason] = useState('');
  const [opRemarks, setOpRemarks] = useState('');
  const [opRef, setOpRef] = useState('');
  const [opIssueToType, setOpIssueToType] = useState<
    'Store' | 'Branch' | 'Department' | 'Employee' | 'Other'
  >('Store');
  const [opIssueToTarget, setOpIssueToTarget] = useState('');
  const [opAdjDirection, setOpAdjDirection] = useState<'Increase' | 'Decrease'>('Decrease');
  const [opConfirmStep, setOpConfirmStep] = useState(false);
  const [countMode, setCountMode] = useState<'single' | 'session'>('single');
  const [countSessionRows, setCountSessionRows] = useState<
    Array<{ variantId: string; sku: string; productName: string; systemOnHand: number; reserved: number; damaged: number; physicalQty: number }>
  >([]);
  const [opError, setOpError] = useState<string | null>(null);

  // View Stock Detail Modal
  const [viewBalanceId, setViewBalanceId] = useState<string | null>(null);
  const [reorderDraft, setReorderDraft] = useState<number>(20);

  // Store Reorder Request Drawer (Store → Warehouse)
  const [reorderTarget, setReorderTarget] = useState<StockBalanceRecord | null>(null);
  const [reorderQty, setReorderQty] = useState<number>(20);
  const [reorderNotes, setReorderNotes] = useState<string>('');
  const [reorderError, setReorderError] = useState<string | null>(null);

  // Warehouse Fulfilment Drawer
  const [fulfilTarget, setFulfilTarget] = useState<ReorderRequestRecord | null>(null);
  const [fulfilSourceWhId, setFulfilSourceWhId] = useState<string>('');
  const [fulfilQty, setFulfilQty] = useState<number>(1);
  const [fulfilNotes, setFulfilNotes] = useState<string>('');
  const [fulfilError, setFulfilError] = useState<string | null>(null);

  // Reorder Fulfilment History Drawer
  const [viewReorderId, setViewReorderId] = useState<string | null>(null);

  const scopedBalances = useMemo(
    () => filterBalancesForUser(balances, stores, warehouses, user),
    [balances, stores, warehouses, user]
  );

  const scopedReorders = useMemo(
    () => filterReordersForUser(reorderRequests, stores, user),
    [reorderRequests, stores, user]
  );

  const authorizedWarehouses = useMemo(
    () =>
      tenant
        ? warehouses.filter((w) => canUserFulfilReorder(user, tenant.id, w).ok)
        : [],
    [warehouses, user, tenant]
  );

  const openReorderDrawer = (b: StockBalanceRecord) => {
    const net = computeNetStockPosition(b, scopedReorders, transfers);
    const suggested = Math.max(net.suggestedQty, 1);
    setReorderTarget(b);
    setReorderQty(suggested);
    setReorderNotes('');
    setReorderError(null);
  };

  const handleSubmitReorder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reorderTarget) return;
    const res = createReorderRequest({
      balanceId: reorderTarget.id,
      requestedQty: reorderQty,
      remarks: reorderNotes,
    });
    if (!res.ok) {
      setReorderError(res.error || 'Could not create reorder request.');
      return;
    }
    setReorderTarget(null);
  };

  const openFulfilDrawer = (r: ReorderRequestRecord) => {
    const eligibleWarehouses = authorizedWarehouses.filter((wh) => wh.id !== r.storeId);
    const bestWh =
      eligibleWarehouses.find((wh) => {
        const b = balances.find(
          (bal) => bal.variantId === r.variantId && bal.warehouseId === wh.id
        );
        return b && computeAvailableStock(b) > 0;
      }) ?? eligibleWarehouses[0];
    const whBal = bestWh
      ? balances.find(
          (bal) => bal.variantId === r.variantId && bal.warehouseId === bestWh.id
        )
      : undefined;
    const whAvail = whBal ? Math.max(0, computeAvailableStock(whBal)) : 0;
    setFulfilTarget(r);
    setFulfilSourceWhId(bestWh?.id ?? '');
    setFulfilQty(Math.max(1, Math.min(r.remainingQty, whAvail || r.remainingQty)));
    setFulfilNotes('');
    setFulfilError(null);
  };

  const handleSubmitFulfil = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfilTarget) return;
    const res = fulfilReorderRequest({
      reorderId: fulfilTarget.id,
      sourceWarehouseId: fulfilSourceWhId,
      fulfilledQty: fulfilQty,
      notes: fulfilNotes,
    });
    if (!res.ok) {
      setFulfilError(res.error || 'Could not fulfil reorder request.');
      return;
    }
    setFulfilTarget(null);
  };

  const pendingReorders = useMemo(
    () => scopedReorders.filter((r) => r.remainingQty > 0),
    [scopedReorders]
  );

  const completedReorders = useMemo(
    () => scopedReorders.filter((r) => r.remainingQty === 0),
    [scopedReorders]
  );

  const isStoreRestricted =
    user?.roleCategory === 'store_sales_executive' ||
    user?.permissions.modules.inventory?.scope === 'store';
  const authorizedStoreIds = useMemo(() => {
    if (!user || !isStoreRestricted) return null;
    const ids = new Set<string>(user.authorizedStoreIds ?? []);
    if ((user as { storeId?: string }).storeId) {
      ids.add((user as { storeId?: string }).storeId!);
    }
    return ids;
  }, [user, isStoreRestricted]);

  const activeWarehouses = useMemo(
    () =>
      isStoreRestricted
        ? []
        : warehouses.filter((w) => w.status === 'active'),
    [warehouses, isStoreRestricted]
  );
  const activeStores = useMemo(
    () =>
      stores.filter(
        (s) => s.status === 'active' && (!authorizedStoreIds || authorizedStoreIds.has(s.id))
      ),
    [stores, authorizedStoreIds]
  );
  const filterWarehouses = useMemo(
    () => (isStoreRestricted ? [] : warehouses),
    [warehouses, isStoreRestricted]
  );
  const filterStores = useMemo(
    () =>
      stores.filter((s) => !authorizedStoreIds || authorizedStoreIds.has(s.id)),
    [stores, authorizedStoreIds]
  );
  const allLocations = useMemo(
    () => [
      ...activeWarehouses.map((w) => ({ id: w.id, name: w.name, code: w.code, kind: 'Warehouse' as const })),
      ...activeStores.map((s) => ({ id: s.id, name: s.name, code: s.code, kind: 'Store' as const })),
    ],
    [activeWarehouses, activeStores]
  );

  const allVariants = useMemo(
    () => products.flatMap((p) => p.variants.map((v) => ({ product: p, variant: v }))),
    [products]
  );

  const lowStockRows = useMemo(
    () => scopedBalances.filter((b) => computeAvailableStock(b) <= b.reorderLevel),
    [scopedBalances]
  );

  const filtered = useMemo(() => {
    const base = tab === 'low_stock' ? lowStockRows : scopedBalances;
    const q = search.trim().toLowerCase();
    return base.filter((b) => {
      if (whFilter !== 'all' && b.warehouseId !== whFilter) return false;
      if (q) {
        const hay = `${b.productName} ${b.productCode ?? ''} ${b.sku} ${b.colour ?? ''} ${b.size ?? ''} ${b.warehouseName} ${b.attributesLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedBalances, lowStockRows, tab, whFilter, search]);

  if (!tenant) return null;

  if (!can('inventory', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Inventory' }]}
          title="Inventory"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Inventory Restricted"
              description="Your role does not permit viewing stock balances."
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

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const showValuation = canSeeSensitive('costPrice');
  const canEditUnitCost =
    user?.roleCategory === 'company_super_admin' || user?.roleCategory === 'inventory_manager';
  const canOperate =
    can('inventory', 'edit') || can('inventory', 'create') || can('inventory', 'manage');
  const canAuthorizeNegative =
    user?.roleCategory === 'company_super_admin' || hasCapability('approveTransactions');

  const totalOnHand = scopedBalances.reduce((s, b) => s + b.onHand, 0);
  const totalReserved = scopedBalances.reduce((s, b) => s + b.reserved, 0);
  const totalAvailable = scopedBalances.reduce((s, b) => s + computeAvailableStock(b), 0);
  const totalDamaged = scopedBalances.reduce((s, b) => s + b.damaged, 0);
  const totalValuation = scopedBalances.reduce((s, b) => s + b.onHand * b.costPrice, 0);

  const openOperation = (type: StockMovementType, row?: StockBalanceRecord) => {
    const defaultVarId = row?.variantId ?? allVariants[0]?.variant.id ?? '';
    const defaultWhId = row?.warehouseId ?? '';
    const matchedVar = allVariants.find((x) => x.variant.id === defaultVarId)?.variant;
    Promise.all([
      apiRequest<BackendWarehousePayload[]>('/warehouses').catch(() => null),
      apiRequest<BackendStorePayload[]>('/stores').catch(() => null),
    ]).then(([whRes, stRes]) => {
      if (whRes) setWarehouses(whRes.map(backendWarehouseToOrgWarehouse));
      if (stRes) setStores(stRes.map(backendStoreToOrgStore));
    });
    setOpType(type);
    setOpVariantSearch('');
    setOpVariantId(defaultVarId);
    setOpWarehouseId(defaultWhId);
    setOpQty(type === 'Cycle Count' && row ? row.onHand : 5);
    setOpUnitCost(
      row && row.costPrice > 0
        ? String(row.costPrice)
        : matchedVar && matchedVar.costPrice > 0
        ? String(matchedVar.costPrice)
        : ''
    );
    setOpSupplier('');
    setOpDate(new Date().toISOString().slice(0, 10));
    setOpReason(
      type === 'Receipt'
        ? 'Supplier stock receipt'
        : type === 'Issue'
        ? ISSUE_REASONS[0]
        : type === 'Cycle Count'
        ? COUNT_REASONS[0]
        : type === 'Adjustment'
        ? ADJUSTMENT_REASONS[0]
        : ''
    );
    setOpRemarks('');
    setOpRef('');
    setOpIssueToType('Store');
    setOpIssueToTarget(stores[0]?.name ?? '');
    setOpAdjDirection('Decrease');
    setOpConfirmStep(false);
    setCountMode('single');
    setCountSessionRows([]);
    setOpError(null);
    setOpOpen(true);
  };

  const viewBalance = useMemo(
    () => balances.find((b) => b.id === viewBalanceId) ?? null,
    [balances, viewBalanceId]
  );

  const selectedBalance = balances.find(
    (b) => b.variantId === opVariantId && b.warehouseId === opWarehouseId
  );

  const filteredOpVariants = useMemo(() => {
    const q = opVariantSearch.trim().toLowerCase();
    if (!q) return allVariants;
    return allVariants.filter(
      ({ product, variant }) =>
        variant.sku.toLowerCase().includes(q) ||
        product.name.toLowerCase().includes(q) ||
        product.code.toLowerCase().includes(q) ||
        (variant.colour ?? '').toLowerCase().includes(q) ||
        (variant.size ?? '').toLowerCase().includes(q)
    );
  }, [allVariants, opVariantSearch]);

  const submitStockOp = async (goToQr: boolean, saveAsDraft = false) => {
    setOpError(null);

    if (!opWarehouseId) {
      setOpError('Please select a warehouse or store location.');
      return;
    }
    const locIds = resolveLocationIds(opWarehouseId, warehouses, stores);

    if (opType === 'Cycle Count' && countMode === 'session') {
      if (countSessionRows.length === 0) {
        setOpError('Add at least one variant to the count session.');
        return;
      }
      for (const row of countSessionRows) {
        if (row.physicalQty < row.reserved + row.damaged) {
          setOpError(
            `${row.sku}: physical count (${row.physicalQty}) cannot be below locked reserved + damaged (${row.reserved + row.damaged}).`
          );
          return;
        }
      }
      setSavingOp(true);
      try {
        await apiRequest('/inventory/counts', {
          method: 'POST',
          body: {
            ...locIds,
            reason: opReason.trim() || COUNT_REASONS[0],
            referenceNumber: opRef.trim() || undefined,
            remarks: opRemarks.trim() || undefined,
            items: countSessionRows.map((row) => ({
              productVariantId: row.variantId,
              physicalQuantity: row.physicalQty,
            })),
          },
        });
        await loadInventoryData();
        setOpOpen(false);
        addToast({
          title: 'Cycle count submitted',
          description: `${countSessionRows.length} SKU count line(s) recorded.`,
          tone: 'success',
        });
      } catch (err) {
        setOpError(err instanceof ApiError ? err.message : 'Failed to submit cycle count.');
      } finally {
        setSavingOp(false);
      }
      return;
    }

    if (!opVariantId) {
      setOpError('Please select a product variant.');
      return;
    }

    const currentReserved = selectedBalance?.reserved ?? 0;
    const currentDamaged = selectedBalance?.damaged ?? 0;
    const currentOnHand = selectedBalance?.onHand ?? 0;
    const currentAvail = selectedBalance ? computeAvailableStock(selectedBalance) : 0;

    if (opType === 'Issue') {
      if (!Number.isFinite(Number(opQty)) || Number(opQty) <= 0) {
        setOpError('Issue quantity must be greater than zero.');
        return;
      }
      if (Number(opQty) > currentAvail) {
        setOpError(
          `Issue quantity (${opQty}) cannot exceed available stock (${currentAvail} available; ${currentReserved} reserved).`
        );
        return;
      }
      if (!opReason.trim()) {
        setOpError('Reason is required for Stock Issue.');
        return;
      }
      if (!opConfirmStep && !saveAsDraft) {
        setOpConfirmStep(true);
        return;
      }
    }

    let finalQty = Number(opQty);

    if (opType === 'Receipt') {
      if (!Number.isFinite(finalQty) || finalQty <= 0) {
        setOpError('Receipt quantity must be greater than zero.');
        return;
      }
    } else if (opType === 'Cycle Count') {
      if (finalQty < 0) {
        setOpError('Physical counted quantity cannot be negative.');
        return;
      }
      if (finalQty < currentReserved + currentDamaged) {
        setOpError(
          `Physical count (${finalQty}) cannot be less than reserved + damaged (${currentReserved + currentDamaged}).`
        );
        return;
      }
    } else if (opType === 'Adjustment') {
      const mag = Math.abs(Number(opQty));
      if (!Number.isFinite(mag) || mag === 0) {
        setOpError('Adjustment quantity must be greater than zero.');
        return;
      }
      if (!opReason.trim()) {
        setOpError('Reason is required for Stock Adjustment.');
        return;
      }
      const delta = opAdjDirection === 'Increase' ? mag : -mag;
      const classifyAsDamaged = opAdjDirection === 'Decrease' && opReason === 'Damaged Stock';

      if (classifyAsDamaged && mag > currentAvail) {
        setOpError(
          `Cannot classify ${mag} unit(s) as damaged; only ${currentAvail} available.`
        );
        return;
      }
      if (!classifyAsDamaged && currentOnHand + delta < currentReserved + currentDamaged) {
        setOpError(
          `Resulting On-Hand (${currentOnHand + delta}) cannot violate locked reserved + damaged (${currentReserved + currentDamaged}).`
        );
        return;
      }
      if (!opConfirmStep && !saveAsDraft) {
        setOpConfirmStep(true);
        return;
      }
    }

    const effectiveReason =
      opReason.trim() ||
      (opType === 'Receipt'
        ? 'Stock receipt posted'
        : opType === 'Cycle Count'
        ? COUNT_REASONS[0]
        : '');

    setSavingOp(true);
    try {
      if (opType === 'Receipt') {
        const parsedCost = Number(opUnitCost);
        await apiRequest('/inventory/receipts', {
          method: 'POST',
          body: {
            productVariantId: opVariantId,
            ...locIds,
            quantity: Number(opQty),
            ...(canEditUnitCost && opUnitCost.trim() !== '' && Number.isFinite(parsedCost) && parsedCost >= 0
              ? { unitCost: parsedCost }
              : {}),
            supplierName: opSupplier.trim() || undefined,
            referenceNumber: opRef.trim() || undefined,
            occurredAt: opDate || undefined,
            reason: effectiveReason || undefined,
            remarks: opRemarks.trim() || undefined,
          },
        });
      } else if (opType === 'Issue') {
        await apiRequest('/inventory/issues', {
          method: 'POST',
          body: {
            productVariantId: opVariantId,
            ...locIds,
            quantity: Number(opQty),
            reason: effectiveReason,
            issueToType: opIssueToType,
            issueToTarget: opIssueToTarget.trim() || undefined,
            referenceNumber: opRef.trim() || undefined,
            occurredAt: opDate || undefined,
            remarks: opRemarks.trim() || undefined,
            saveAsDraft,
          },
        });
      } else if (opType === 'Cycle Count') {
        await apiRequest('/inventory/counts', {
          method: 'POST',
          body: {
            ...locIds,
            reason: effectiveReason,
            referenceNumber: opRef.trim() || undefined,
            remarks: opRemarks.trim() || undefined,
            items: [
              {
                productVariantId: opVariantId,
                physicalQuantity: Number(opQty),
              },
            ],
          },
        });
      } else if (opType === 'Adjustment') {
        await apiRequest('/inventory/adjustments', {
          method: 'POST',
          body: {
            productVariantId: opVariantId,
            ...locIds,
            direction: opAdjDirection,
            quantity: Math.abs(Number(opQty)),
            reason: effectiveReason,
            referenceNumber: opRef.trim() || undefined,
            remarks: opRemarks.trim() || undefined,
            saveAsDraft,
          },
        });
      }

      await loadInventoryData();
      setOpOpen(false);
      addToast({
        title: `${opType} recorded`,
        description: saveAsDraft ? 'Saved as draft.' : 'Inventory ledger updated.',
        tone: 'success',
      });
      if (goToQr) {
        const matched = allVariants.find((x) => x.variant.id === opVariantId);
        if (matched) {
          const qtyCopies = Math.max(1, Math.min(500, Number(opQty) || 1));
          navigate(
            `/product-catalogue?tab=qr&sku=${encodeURIComponent(matched.variant.sku)}&copies=${qtyCopies}`
          );
        }
      }
    } catch (err) {
      setOpError(err instanceof ApiError ? err.message : 'Operation failed.');
    } finally {
      setSavingOp(false);
    }
  };

  const handleOpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitStockOp(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Products & Inventory' },
          { label: 'Inventory' },
        ]}
        title="Inventory Overview & Stock Control"
        description={`Real-time garment variant stock across warehouses and stores in ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          canOperate ? (
            <Button size="sm" disabled={loading} onClick={() => openOperation('Receipt')}>
              <Plus className="w-3.5 h-3.5" /> Record Stock Movement
            </Button>
          ) : undefined
        }
      />

      {/* KPI Cards */}
      <div
        className={cn(
          'grid grid-cols-1 sm:grid-cols-2 gap-4',
          showValuation ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
        )}
      >
        <StatCard
          label="Total On-Hand"
          value={totalOnHand.toLocaleString()}
          subtitle={`${totalDamaged} damaged`}
          icon={<Boxes className="w-4 h-4" />}
        />
        <StatCard
          label="Available to Allocate"
          value={totalAvailable.toLocaleString()}
          deltaTone="positive"
          subtitle="On-Hand - Reserved - Damaged"
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <StatCard
          label="Reserved for Orders"
          value={totalReserved.toLocaleString()}
          deltaTone="info"
          subtitle="Locked from double allocation"
          icon={<Lock className="w-4 h-4" />}
        />
        <StatCard
          label="Low-Stock Alerts"
          value={lowStockRows.length}
          delta={lowStockRows.length > 0 ? 'Action Needed' : 'Healthy'}
          deltaTone={lowStockRows.length > 0 ? 'negative' : 'positive'}
          subtitle="Below reorder level"
          icon={<AlertTriangle className="w-4 h-4" />}
          onClick={() => setTab('low_stock')}
        />
        {showValuation && (
          <StatCard
            label="Stock Cost Valuation"
            value={fmt(totalValuation)}
            delta="Cost Basis"
            deltaTone="positive"
            subtitle="Authorized users only"
            icon={<Wallet className="w-4 h-4" />}
          />
        )}
      </div>

      {/* Filter Tabs & Stock Operations */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border',
              tab === 'all'
                ? 'bg-accent text-white border-accent'
                : 'bg-white text-slate-600 border-slate-200'
            )}
          >
            All Stock Balances ({scopedBalances.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('low_stock')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border',
              tab === 'low_stock'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-white text-slate-600 border-slate-200'
            )}
          >
            Low-Stock Alerts ({lowStockRows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('reorders')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5',
              tab === 'reorders'
                ? 'bg-accent text-white border-accent'
                : 'bg-white text-slate-600 border-slate-200'
            )}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Replenishment / Reorders ({pendingReorders.length} pending)
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      {tab !== 'reorders' && (
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, product, model code, colour, size, or location..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <select
            aria-label="Filter by Warehouse or Store"
            value={whFilter}
            onChange={(e) => setWhFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
          >
            <option value="all">All Locations</option>
            {[
              ...filterWarehouses.map((w) => ({ id: w.id, name: w.name, kind: 'Warehouse' as const })),
              ...filterStores.map((s) => ({ id: s.id, name: s.name, kind: 'Store' as const })),
            ].map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} - {loc.kind}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>
      )}

      {/* Replenishment / Reorders Tables */}
      {tab === 'reorders' ? (
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pending Reorder Requests ({pendingReorders.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Store and warehouse replenishment requests awaiting fulfilment from available warehouse stock
                </p>
              </div>
            </div>
            {pendingReorders.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState
                  icon={<RefreshCw className="w-6 h-6" />}
                  title="No pending reorder requests"
                  description="Click Reorder on any low-stock store or warehouse SKU in All Stock Balances or Low-Stock Alerts."
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11.5px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-50/50">
                      <th className="py-3 px-4">Request # &amp; Date</th>
                      <th className="py-3 px-3">Requesting Location</th>
                      <th className="py-3 px-3">Product &amp; Variant / SKU</th>
                      <th className="py-3 px-3 text-right">Loc Avail / Min</th>
                      <th className="py-3 px-3 text-right">Requested</th>
                      <th className="py-3 px-3 text-right">Fulfilled</th>
                      <th className="py-3 px-3 text-right">Remaining</th>
                      {authorizedWarehouses.length > 0 && (
                        <th className="py-3 px-3 text-right">Other WH Avail</th>
                      )}
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {pendingReorders.map((r) => {
                      const storeBal = balances.find(
                        (b) => b.warehouseId === r.storeId && b.variantId === r.variantId
                      );
                      const liveStoreAvail = storeBal
                        ? computeAvailableStock(storeBal)
                        : r.availableAtRequest;
                      const eligibleSourceWhs = authorizedWarehouses.filter(
                        (wh) => wh.id !== r.storeId
                      );
                      const whAvailTotal = eligibleSourceWhs.reduce((sum, wh) => {
                        const wb = balances.find(
                          (b) => b.warehouseId === wh.id && b.variantId === r.variantId
                        );
                        return sum + (wb ? Math.max(0, computeAvailableStock(wb)) : 0);
                      }, 0);
                      const locKind =
                        r.locationType ??
                        (warehouses.some((w) => w.id === r.storeId) ? 'Warehouse' : 'Store');

                      return (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                            <div>{r.reorderNumber}</div>
                            <div className="text-[11px] font-normal text-slate-400">
                              {r.requestedAt}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                            <div className="font-medium text-slate-900">{r.storeName}</div>
                            <div className="text-[11px] text-slate-400">{locKind}</div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{r.productName}</div>
                            <div className="font-mono text-xs text-slate-500">
                              {r.sku}
                              {r.attributesLabel ? ` • ${r.attributesLabel}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-xs text-slate-700 whitespace-nowrap">
                            <span className="font-semibold text-rose-700">{liveStoreAvail}</span> /{' '}
                            {r.reorderLevel}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {r.requestedQty}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                            {r.fulfilledQty}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums font-bold text-indigo-700 whitespace-nowrap">
                            {r.remainingQty}
                          </td>
                          {authorizedWarehouses.length > 0 && (
                            <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                              {whAvailTotal}
                            </td>
                          )}
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {eligibleSourceWhs.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => openFulfilDrawer(r)}
                                  aria-label={`Fulfil ${r.reorderNumber}`}
                                >
                                  <Truck className="w-3.5 h-3.5" /> Fulfil
                                </Button>
                              )}
                              <button
                                type="button"
                                onClick={() => setViewReorderId(r.id)}
                                title="View fulfilment history"
                                aria-label={`View history for ${r.reorderNumber}`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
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

          {completedReorders.length > 0 && (
            <Card className="overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                <h3 className="text-sm font-semibold text-slate-900">
                  Completed Reorder History ({completedReorders.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Requests with 0 remaining quantity retained for audit traceability
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11.5px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-50/50">
                      <th className="py-3 px-4">Request # &amp; Date</th>
                      <th className="py-3 px-3">Requesting Store</th>
                      <th className="py-3 px-3">Product &amp; Variant / SKU</th>
                      <th className="py-3 px-3 text-right">Requested</th>
                      <th className="py-3 px-3 text-right">Fulfilled</th>
                      <th className="py-3 px-3 text-right">Remaining</th>
                      <th className="py-3 px-4 text-right">History</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {completedReorders.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                          <div>{r.reorderNumber}</div>
                          <div className="text-[11px] font-normal text-slate-400">
                            {r.requestedAt}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                          {r.storeName}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{r.productName}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {r.sku}
                            {r.attributesLabel ? ` • ${r.attributesLabel}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-900 whitespace-nowrap">
                          {r.requestedQty}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                          {r.fulfilledQty}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-slate-500 whitespace-nowrap">
                          {r.remainingQty}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewReorderId(r.id)}
                            title="View fulfilment history"
                            aria-label={`View history for ${r.reorderNumber}`}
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
            </Card>
          )}
        </div>
      ) : (
      /* Variant Stock Balances Table */
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<Boxes className="w-6 h-6" />}
              title="No stock records in view"
              description="Record a stock receipt or clear filters."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">SKU</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Warehouse / Store</th>
                  <th className="py-3 px-3 text-right">On-Hand</th>
                  <th className="py-3 px-3 text-right">Available</th>
                  <th className="py-3 px-3">Status & Reorder</th>
                  {showValuation && <th className="py-3 px-3 text-right">Valuation</th>}
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((b) => {
                  const avail = computeAvailableStock(b);
                  const isOut = avail <= 0;
                  const isCritical = avail <= Math.floor(b.reorderLevel * 0.4);
                  const isLow = avail <= b.reorderLevel;
                  const openReorder = scopedReorders.find(
                    (r) =>
                      r.storeId === b.warehouseId &&
                      r.variantId === b.variantId &&
                      r.remainingQty > 0
                  );
                  const matchedStore = stores.find((s) => s.id === b.warehouseId);
                  const matchedWarehouse = matchedStore
                    ? undefined
                    : warehouses.find((w) => w.id === b.warehouseId);
                  const matchedLocation = matchedStore ?? matchedWarehouse;
                  const locationType: 'Store' | 'Warehouse' = matchedStore
                    ? 'Store'
                    : 'Warehouse';
                  const matchedProd = products.find((p) => p.id === b.productId);
                  const matchedVar = matchedProd?.variants.find((v) => v.id === b.variantId);
                  const isVariantActive =
                    matchedProd?.status === 'Active' && matchedVar?.status === 'Active';
                  const canRequestForStore =
                    Boolean(matchedLocation) &&
                    canUserCreateReorder(user, tenant.id, matchedLocation, locationType).ok;
                  const colour = b.colour ?? matchedVar?.colour ?? matchedVar?.attributes.Colour ?? '—';
                  const size = b.size ?? matchedVar?.size ?? matchedVar?.attributes.Size ?? '—';

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {matchedProd?.imageUrl ? (
                            <img
                              src={matchedProd.imageUrl}
                              alt={b.productName}
                              className="w-8 h-8 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Package className="w-4 h-4" />
                            </div>
                          )}
                          <span className="font-mono text-[13px] font-semibold text-slate-800">
                            {b.sku}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{b.productName}</span>
                        <span className="text-xs text-slate-500 ml-1.5">• {colour} / {size}</span>
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{b.warehouseName}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {b.onHand}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {avail}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isOut ? (
                            <StatusPill tone="danger" hideIcon>
                              Out of Stock (Min {b.reorderLevel})
                            </StatusPill>
                          ) : isLow ? (
                            <StatusPill tone={isCritical ? 'danger' : 'warning'} hideIcon>
                              {isCritical ? 'Critical' : 'Low Stock'} (Min {b.reorderLevel})
                            </StatusPill>
                          ) : (
                            <StatusPill tone="success" hideIcon>
                              In Stock (Min {b.reorderLevel})
                            </StatusPill>
                          )}
                          {openReorder && (
                            <StatusPill tone="info" hideIcon>
                              Pending: +{openReorder.remainingQty}
                            </StatusPill>
                          )}
                        </div>
                      </td>
                      {showValuation && (
                        <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-800">
                          {fmt(b.onHand * b.costPrice)}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canRequestForStore && isLow && !openReorder && isVariantActive && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openReorderDrawer(b)}
                              aria-label={`Reorder ${b.sku}`}
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-accent" /> Reorder
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReorderDraft(b.reorderLevel);
                              setViewBalanceId(b.id);
                            }}
                            title="View stock details"
                            aria-label={`View stock for ${b.sku}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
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
      )}

      {/* Stock Operation Modal */}
      <Drawer
        open={opOpen}
        onClose={() => setOpOpen(false)}
        title={`Record ${opType === 'Cycle Count' ? 'Stock Count' : `Stock ${opType}`}`}
        subtitle={
          opType === 'Issue'
            ? 'Issue stock for internal/sample/replenishment use (customer sales use Orders/POS)'
            : opType === 'Cycle Count'
            ? 'Enter physical counted quantity; discrepancies are submitted for approval'
            : opType === 'Adjustment'
            ? 'Audited stock correction with direction, reason, and approval workflow'
            : 'Creates a traceable movement ledger entry against the exact variant SKU and location'
        }
        size="md"
        footer={(requestClose) => (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (opConfirmStep) {
                  setOpConfirmStep(false);
                } else {
                  requestClose();
                }
              }}
            >
              {opConfirmStep ? 'Back to Edit' : 'Cancel'}
            </Button>
            {opType === 'Receipt' && can('qr_barcode', 'view') && (
              <Button
                type="button"
                variant="outline"
                disabled={savingOp}
                onClick={() => submitStockOp(true)}
              >
                <QrCode className="w-3.5 h-3.5" />
                Save & Print QR Labels
              </Button>
            )}
            {(opType === 'Issue' || opType === 'Adjustment') && !opConfirmStep && (
              <Button
                type="button"
                variant="outline"
                disabled={savingOp}
                onClick={() => submitStockOp(false, true)}
              >
                Save as Draft
              </Button>
            )}
            <Button type="submit" form="stock-op-form" disabled={savingOp}>
              <Check className="w-3.5 h-3.5" />
              {savingOp
                ? 'Saving...'
                : opConfirmStep
                ? `Confirm & ${opType === 'Adjustment' && !canAuthorizeNegative ? 'Submit for Approval' : 'Post Movement'}`
                : opType === 'Cycle Count'
                ? countMode === 'single' && selectedBalance && Number(opQty) !== selectedBalance.onHand
                  ? 'Submit Count for Approval'
                  : 'Submit Stock Count'
                : opType === 'Issue' || opType === 'Adjustment'
                ? 'Review & Confirm'
                : 'Post Traceable Movement'}
            </Button>
          </>
        )}
      >
        <form id="stock-op-form" onSubmit={handleOpSubmit} noValidate className="space-y-4 text-sm">
          {opError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium text-xs"
            >
              {opError}
            </div>
          )}

          {/* Confirmation Summary Card for Issue & Adjustment */}
          {opConfirmStep && (opType === 'Issue' || opType === 'Adjustment') && (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2.5 text-xs">
              <p className="font-bold text-indigo-950 text-sm">
                Confirm {opType === 'Issue' ? 'Stock Issue' : 'Stock Adjustment'}
              </p>
              <div className="grid grid-cols-2 gap-2 text-slate-700">
                <div>
                  <span className="text-slate-500">SKU:</span>{' '}
                  <strong className="font-mono">{selectedBalance?.sku ?? allVariants.find((x) => x.variant.id === opVariantId)?.variant.sku}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Location:</span>{' '}
                  <strong>{allLocations.find((l) => l.id === opWarehouseId)?.name}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Quantity:</span>{' '}
                  <strong>
                    {opType === 'Issue'
                      ? `-${Math.abs(opQty)}`
                      : `${opAdjDirection === 'Increase' ? '+' : '-'}${Math.abs(opQty)}`}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Reason:</span> <strong>{opReason}</strong>
                </div>
                {opType === 'Issue' && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Issue To:</span>{' '}
                    <strong>
                      {opIssueToType}
                      {opIssueToTarget ? ` — ${opIssueToTarget}` : ''}
                    </strong>
                  </div>
                )}
                {opType === 'Adjustment' && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Classification / Approval:</span>{' '}
                    <strong>
                      {opAdjDirection === 'Decrease' && opReason === 'Damaged Stock'
                        ? 'Damaged (Non-Sellable) Stock'
                        : opAdjDirection === 'Decrease' && opReason === 'Lost / Missing Stock'
                        ? 'Lost / Missing (Reduces On-Hand)'
                        : opAdjDirection}
                      {' • '}
                      {canAuthorizeNegative ? 'Auto-Approved' : 'Pending Manager Approval'}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {!opConfirmStep && (
            <>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex-1 min-w-[200px]">
                  <label className="block font-semibold text-slate-700 mb-1">Operation Type</label>
                  <select
                    value={opType}
                    onChange={(e) => {
                      const nextType = e.target.value as StockMovementType;
                      setOpType(nextType);
                      setOpConfirmStep(false);
                      setOpError(null);
                      setOpReason(
                        nextType === 'Receipt'
                          ? 'Supplier stock receipt'
                          : nextType === 'Issue'
                          ? ISSUE_REASONS[0]
                          : nextType === 'Cycle Count'
                          ? COUNT_REASONS[0]
                          : nextType === 'Adjustment'
                          ? ADJUSTMENT_REASONS[0]
                          : ''
                      );
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="Receipt">Stock Receipt (+)</option>
                    <option value="Issue">Stock Issue (-)</option>
                    <option value="Cycle Count">Stock Count (=)</option>
                    <option value="Adjustment">Stock Adjustment (+/-)</option>
                  </select>
                </div>

                {opType === 'Cycle Count' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Count Mode</label>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setCountMode('single')}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          countMode === 'single' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Single SKU
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCountMode('session');
                          const locRows = balances
                            .filter((b) => b.warehouseId === opWarehouseId)
                            .map((b) => ({
                              variantId: b.variantId,
                              sku: b.sku,
                              productName: b.productName,
                              systemOnHand: b.onHand,
                              reserved: b.reserved,
                              damaged: b.damaged,
                              physicalQty: b.onHand,
                            }));
                          setCountSessionRows(locRows);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          countMode === 'session' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Multi-Variant Session
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {opType === 'Receipt'
                    ? 'Destination Warehouse / Store'
                    : opType === 'Issue'
                    ? 'Source Warehouse / Store'
                    : 'Warehouse / Store'}
                </label>
                <select
                  value={opWarehouseId}
                  onChange={(e) => {
                    const whId = e.target.value;
                    setOpWarehouseId(whId);
                    if (opType === 'Cycle Count' && countMode === 'session') {
                      setCountSessionRows(
                        balances
                          .filter((b) => b.warehouseId === whId)
                          .map((b) => ({
                            variantId: b.variantId,
                            sku: b.sku,
                            productName: b.productName,
                            systemOnHand: b.onHand,
                            reserved: b.reserved,
                            damaged: b.damaged,
                            physicalQty: b.onHand,
                          }))
                      );
                    }
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">Select Warehouse or Store...</option>
                  {allLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} - {loc.kind}
                    </option>
                  ))}
                </select>
              </div>

              {/* Multi-Variant Count Session Table */}
              {opType === 'Cycle Count' && countMode === 'session' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      Count Session Variants ({countSessionRows.length})
                    </span>
                    <span className="text-slate-500">
                      Discrepancies are submitted for approval
                    </span>
                  </div>
                  {countSessionRows.length === 0 ? (
                    <p className="text-xs text-slate-500 p-3 rounded-lg border border-dashed border-slate-300 text-center">
                      No stock balances recorded at this location yet.
                    </p>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[220px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                          <tr>
                            <th className="py-2 px-2.5">SKU</th>
                            <th className="py-2 px-2 text-right">System</th>
                            <th className="py-2 px-2 w-24">Physical *</th>
                            <th className="py-2 px-2.5 text-right">Variance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {countSessionRows.map((row, idx) => {
                            const v = row.physicalQty - row.systemOnHand;
                            return (
                              <tr key={row.variantId}>
                                <td className="py-1.5 px-2.5">
                                  <div className="font-mono font-semibold text-slate-900">{row.sku}</div>
                                  <div className="text-[11px] text-slate-500 truncate max-w-[130px]">
                                    {row.productName}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums text-slate-700">
                                  {row.systemOnHand}
                                </td>
                                <td className="py-1.5 px-2">
                                  <input
                                    type="number"
                                    min={0}
                                    value={row.physicalQty}
                                    onChange={(e) => {
                                      const val = Math.max(0, Number(e.target.value) || 0);
                                      setCountSessionRows((prev) =>
                                        prev.map((r, i) => (i === idx ? { ...r, physicalQty: val } : r))
                                      );
                                    }}
                                    className="w-full h-7 px-2 rounded border border-slate-200 tabular-nums"
                                  />
                                </td>
                                <td className="py-1.5 px-2.5 text-right tabular-nums font-semibold">
                                  <span
                                    className={
                                      v === 0
                                        ? 'text-emerald-700'
                                        : v < 0
                                        ? 'text-rose-600'
                                        : 'text-amber-700'
                                    }
                                  >
                                    {v === 0 ? 'Match' : v > 0 ? `+${v} Excess` : `${v} Shortage`}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Searchable Product Variant / SKU */}
                  <div className="space-y-1.5">
                    <label className="block font-semibold text-slate-700">Product Variant / SKU</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={opVariantSearch}
                        onChange={(e) => setOpVariantSearch(e.target.value)}
                        placeholder="Search SKU, product, colour, or size..."
                        className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                    </div>
                    <select
                      value={opVariantId}
                      onChange={(e) => setOpVariantId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      {filteredOpVariants.map(({ product, variant }) => (
                        <option key={variant.id} value={variant.id}>
                          {variant.sku} — {product.name} ({variant.colour ?? variant.attributes.Colour ?? 'Std'} /{' '}
                          {variant.size ?? variant.attributes.Size ?? 'Std'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Read-only Live Stock Summary */}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-xs text-slate-500">On-Hand</p>
                      <p className="font-bold text-slate-900 tabular-nums">
                        {selectedBalance?.onHand ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Reserved</p>
                      <p className="font-bold text-sky-700 tabular-nums">
                        {selectedBalance?.reserved ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Available</p>
                      <p className="font-bold text-emerald-700 tabular-nums">
                        {selectedBalance ? computeAvailableStock(selectedBalance) : 0}
                      </p>
                    </div>
                  </div>
                </>
              )}

              {/* Issue To + Destination (Stock Issue) */}
              {opType === 'Issue' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Issue To *</label>
                    <select
                      value={opIssueToType}
                      onChange={(e) => {
                        const next = e.target.value as
                          | 'Store'
                          | 'Branch'
                          | 'Department'
                          | 'Employee'
                          | 'Other';
                        setOpIssueToType(next);
                        if (next === 'Store') setOpIssueToTarget(stores[0]?.name ?? '');
                        else if (next === 'Branch') setOpIssueToTarget(branches[0]?.name ?? '');
                        else if (next === 'Employee') setOpIssueToTarget(employees[0]?.name ?? '');
                        else setOpIssueToTarget('');
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="Store">Store</option>
                      <option value="Branch">Branch</option>
                      <option value="Department">Department</option>
                      <option value="Employee">Employee</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Destination / Recipient
                    </label>
                    {opIssueToType === 'Store' ? (
                      <select
                        value={opIssueToTarget}
                        onChange={(e) => setOpIssueToTarget(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {stores.map((s) => (
                          <option key={s.id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : opIssueToType === 'Branch' ? (
                      <select
                        value={opIssueToTarget}
                        onChange={(e) => setOpIssueToTarget(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    ) : opIssueToType === 'Employee' ? (
                      <select
                        value={opIssueToTarget}
                        onChange={(e) => setOpIssueToTarget(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.name}>
                            {emp.name} ({emp.designation})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={opIssueToTarget}
                        onChange={(e) => setOpIssueToTarget(e.target.value)}
                        placeholder={
                          opIssueToType === 'Department'
                            ? 'e.g. Visual Merchandising'
                            : 'Enter recipient...'
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Adjustment Direction */}
              {opType === 'Adjustment' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Adjustment Direction *
                    </label>
                    <select
                      value={opAdjDirection}
                      onChange={(e) =>
                        setOpAdjDirection(e.target.value as 'Increase' | 'Decrease')
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="Decrease">Decrease (-)</option>
                      <option value="Increase">Increase (+)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Approval Status
                    </label>
                    <div className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center text-xs font-semibold">
                      {canAuthorizeNegative ? (
                        <span className="text-emerald-700">Auto-Approved (Authorized)</span>
                      ) : (
                        <span className="text-amber-700">Requires Manager Approval</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Quantity & Date / Reference */}
              {!(opType === 'Cycle Count' && countMode === 'session') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {opType === 'Receipt'
                        ? 'Quantity Received *'
                        : opType === 'Issue'
                        ? 'Quantity Issued *'
                        : opType === 'Cycle Count'
                        ? 'Physical Counted Quantity *'
                        : 'Quantity *'}
                    </label>
                    <input
                      type="number"
                      min={opType === 'Cycle Count' ? 0 : 1}
                      required
                      value={opQty}
                      onChange={(e) => setOpQty(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                    />
                  </div>

                  {opType === 'Adjustment' ? (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Reference # (Optional)
                      </label>
                      <input
                        type="text"
                        value={opRef}
                        onChange={(e) => setOpRef(e.target.value)}
                        placeholder="e.g. ADJ-2026-10"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Date</label>
                      <input
                        type="date"
                        value={opDate}
                        onChange={(e) => setOpDate(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Auto-Calculated Stock Count Variance */}
              {opType === 'Cycle Count' && countMode === 'single' && (
                <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs">
                  {(() => {
                    const sys = selectedBalance?.onHand ?? 0;
                    const variance = Number(opQty) - sys;
                    const statusLabel =
                      variance === 0 ? 'Match' : variance < 0 ? 'Shortage' : 'Excess';
                    const tone =
                      variance === 0 ? 'success' : variance < 0 ? 'danger' : 'warning';
                    return (
                      <>
                        <div>
                          <span className="text-slate-500">Calculated Variance:</span>{' '}
                          <strong className="font-mono text-slate-900">
                            {variance > 0 ? `+${variance}` : variance}
                          </strong>
                          <span className="text-slate-500 ml-2">
                            (Physical {Number(opQty)} − System {sys})
                          </span>
                        </div>
                        <StatusPill tone={tone} hideIcon>
                          {statusLabel}
                        </StatusPill>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* Calculated New Stock Preview for Adjustment */}
              {opType === 'Adjustment' && (() => {
                const sysOnHand = selectedBalance?.onHand ?? 0;
                const sysDamaged = selectedBalance?.damaged ?? 0;
                const sysAvail = selectedBalance ? computeAvailableStock(selectedBalance) : 0;
                const mag = Math.abs(Number(opQty) || 0);
                const isDmg = opAdjDirection === 'Decrease' && opReason === 'Damaged Stock';
                const newOnHand = isDmg
                  ? sysOnHand
                  : opAdjDirection === 'Increase'
                  ? sysOnHand + mag
                  : sysOnHand - mag;
                const newDamaged = isDmg ? sysDamaged + mag : sysDamaged;
                const newAvail = opAdjDirection === 'Increase' ? sysAvail + mag : sysAvail - mag;
                return (
                  <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs flex-wrap">
                    <span className="text-slate-600">
                      Resulting Stock: <strong>On-Hand {newOnHand}</strong> •{' '}
                      <strong>Damaged {newDamaged}</strong> •{' '}
                      <strong className="text-emerald-700">Available {newAvail}</strong>
                    </span>
                    {isDmg && (
                      <StatusPill tone="warning" hideIcon>
                        Non-Sellable Damaged
                      </StatusPill>
                    )}
                  </div>
                );
              })()}

              {/* Reference, Supplier & Unit Cost */}
              {(opType === 'Receipt' || opType === 'Issue') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Reference Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={opRef}
                      onChange={(e) => setOpRef(e.target.value)}
                      placeholder={opType === 'Receipt' ? 'e.g. GRN-2026-99' : 'e.g. ISS-2026-41'}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                    />
                  </div>
                  {opType === 'Receipt' && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Supplier (Optional)
                      </label>
                      <input
                        type="text"
                        value={opSupplier}
                        onChange={(e) => setOpSupplier(e.target.value)}
                        placeholder="e.g. Tiruppur Looms Pvt Ltd"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200"
                      />
                    </div>
                  )}
                  {opType === 'Receipt' && showValuation && (
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Receipt Unit Cost {!canEditUnitCost ? '(Read-Only)' : '(Optional)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={opUnitCost}
                        disabled={!canEditUnitCost}
                        onChange={(e) => setOpUnitCost(e.target.value)}
                        placeholder="e.g. 450"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Reason (Dropdown for Issue, Count, Adjustment; text for Receipt) */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Reason {opType !== 'Receipt' ? '*' : ''}
                </label>
                {opType === 'Issue' || opType === 'Cycle Count' || opType === 'Adjustment' ? (
                  <select
                    value={opReason}
                    onChange={(e) => {
                      setOpReason(e.target.value);
                      if (opError) setOpError(null);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {(opType === 'Issue'
                      ? ISSUE_REASONS
                      : opType === 'Cycle Count'
                      ? COUNT_REASONS
                      : ADJUSTMENT_REASONS
                    ).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={opReason}
                    onChange={(e) => {
                      setOpReason(e.target.value);
                      if (opError) setOpError(null);
                    }}
                    placeholder="Explain stock receipt..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {opType === 'Adjustment'
                    ? 'Audit Remarks (Optional)'
                    : opType === 'Cycle Count'
                    ? 'Count Notes / Remarks (Optional)'
                    : 'Remarks (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={opRemarks}
                  onChange={(e) => setOpRemarks(e.target.value)}
                  placeholder="Optional notes for audit trail..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>
            </>
          )}
        </form>
      </Drawer>

      {/* Stock Detail (View) Modal */}
      <Drawer
        open={!!viewBalance}
        onClose={() => setViewBalanceId(null)}
        title={viewBalance ? `${viewBalance.productName} (${viewBalance.sku})` : 'Stock Details'}
        subtitle={
          viewBalance
            ? `${viewBalance.warehouseName} • Last updated: ${viewBalance.lastUpdated}`
            : undefined
        }
        size="md"
      >
        {viewBalance && (() => {
          const avail = computeAvailableStock(viewBalance);
          const isOut = avail <= 0;
          const isCritical = avail <= Math.floor(viewBalance.reorderLevel * 0.4);
          const isLow = avail < viewBalance.reorderLevel;
          const matchedProd = products.find((p) => p.id === viewBalance.productId);
          const matchedVar = matchedProd?.variants.find((v) => v.id === viewBalance.variantId);
          const colour =
            viewBalance.colour ?? matchedVar?.colour ?? matchedVar?.attributes.Colour ?? '—';
          const size =
            viewBalance.size ?? matchedVar?.size ?? matchedVar?.attributes.Size ?? '—';

          return (
            <div className="space-y-4 text-sm">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-xs text-slate-500 font-mono">
                    Model: {viewBalance.productCode ?? matchedProd?.code ?? '—'} • SKU:{' '}
                    {viewBalance.sku}
                  </p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    Colour: {colour} • Size: {size}
                  </p>
                </div>
                <StatusPill
                  tone={isOut || isCritical ? 'danger' : isLow ? 'warning' : 'success'}
                  hideIcon
                >
                  {isOut
                    ? 'Out of Stock'
                    : isCritical
                    ? 'Critical Low Stock'
                    : isLow
                    ? 'Low Stock'
                    : 'In Stock'}
                </StatusPill>
              </div>

              {/* Quantity Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <p className="text-xs text-slate-500">On-Hand</p>
                  <p className="text-lg font-bold text-slate-900 tabular-nums">
                    {viewBalance.onHand}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <p className="text-xs text-slate-500">Reserved</p>
                  <p className="text-lg font-bold text-sky-700 tabular-nums">
                    {viewBalance.reserved}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <p className="text-xs text-slate-500">Damaged</p>
                  <p className="text-lg font-bold text-rose-600 tabular-nums">
                    {viewBalance.damaged}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
                  <p className="text-xs text-emerald-800">Available</p>
                  <p className="text-lg font-bold text-emerald-700 tabular-nums">
                    {avail}
                  </p>
                </div>
              </div>

              {showValuation && (
                <div className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">
                    Stock Cost Valuation ({viewBalance.onHand} × {fmt(viewBalance.costPrice)})
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {fmt(viewBalance.onHand * viewBalance.costPrice)}
                  </span>
                </div>
              )}

              {/* Reorder Level Configuration */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">
                    Reorder Level (Low-Stock Alert Threshold)
                  </label>
                  <span className="text-[11.5px] text-slate-500">
                    Alert triggers when Available &lt; Reorder
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    aria-label="Edit reorder level"
                    value={reorderDraft}
                    onChange={(e) => setReorderDraft(Math.max(0, Number(e.target.value) || 0))}
                    disabled={!canOperate}
                    className="w-28 h-9 px-3 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                  {canOperate && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={savingReorder}
                      onClick={async () => {
                        setSavingReorder(true);
                        try {
                          await apiRequest(`/inventory/balances/${viewBalance.id}/reorder-level`, {
                            method: 'PATCH',
                            body: { reorderLevel: reorderDraft },
                          });
                          await loadInventoryData();
                          addToast({
                            title: 'Reorder level updated',
                            description: `${viewBalance.sku} alert threshold set to ${reorderDraft}.`,
                            tone: 'success',
                          });
                        } catch (err) {
                          addToast({
                            title: 'Update failed',
                            description:
                              err instanceof ApiError ? err.message : 'Unable to update reorder level',
                            tone: 'error',
                          });
                        } finally {
                          setSavingReorder(false);
                        }
                      }}
                    >
                      {savingReorder ? 'Saving...' : 'Save Reorder Level'}
                    </Button>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                {(() => {
                  const detailStore = stores.find((s) => s.id === viewBalance.warehouseId);
                  const detailWh = detailStore
                    ? undefined
                    : warehouses.find((w) => w.id === viewBalance.warehouseId);
                  const detailLocation = detailStore ?? detailWh;
                  const detailLocType: 'Store' | 'Warehouse' = detailStore
                    ? 'Store'
                    : 'Warehouse';
                  const detailProd = products.find((p) => p.id === viewBalance.productId);
                  const detailVar = detailProd?.variants.find((v) => v.id === viewBalance.variantId);
                  const detailActive =
                    detailProd?.status === 'Active' && detailVar?.status === 'Active';
                  const canReqDetail =
                    Boolean(detailLocation) &&
                    canUserCreateReorder(user, tenant.id, detailLocation, detailLocType).ok;
                  const hasPending = scopedReorders.some(
                    (r) =>
                      r.storeId === viewBalance.warehouseId &&
                      r.variantId === viewBalance.variantId &&
                      r.remainingQty > 0
                  );
                  return (
                    canReqDetail &&
                    computeAvailableStock(viewBalance) <= viewBalance.reorderLevel &&
                    !hasPending &&
                    detailActive && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const target = viewBalance;
                          setViewBalanceId(null);
                          openReorderDrawer(target);
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Reorder Stock
                      </Button>
                    )
                  );
                })()}
                {canOperate && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setViewBalanceId(null);
                      openOperation('Adjustment', viewBalance);
                    }}
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewBalanceId(null)}
                >
                  Close
                </Button>
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Store / Warehouse Reorder Request Drawer */}
      <Drawer
        open={Boolean(reorderTarget)}
        onClose={() => setReorderTarget(null)}
        title={`Request Reorder — ${reorderTarget?.sku ?? ''}`}
        subtitle={
          reorderTarget
            ? `${reorderTarget.productName} • ${reorderTarget.warehouseName}`
            : undefined
        }
      >
        {reorderTarget && (() => {
          const net = computeNetStockPosition(reorderTarget, scopedReorders, transfers);
          return (
            <form onSubmit={handleSubmitReorder} className="space-y-4 text-sm">
              {reorderError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                  {reorderError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Available</p>
                  <p className="font-mono font-bold text-rose-700 text-base">{net.available}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Min Level</p>
                  <p className="font-mono font-semibold text-slate-800 text-base">
                    {reorderTarget.reorderLevel}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Suggested</p>
                  <p className="font-mono font-semibold text-indigo-700 text-base">
                    {Math.max(net.suggestedQty, 1)}
                  </p>
                </div>
              </div>

              {net.pendingTransferQty > 0 && (
                <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-800">
                  Pending inbound transfer quantity already accounted for:{' '}
                  <strong>+{net.pendingTransferQty}</strong>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Requested Quantity *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={reorderQty}
                  onChange={(e) => setReorderQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  value={reorderNotes}
                  onChange={(e) => setReorderNotes(e.target.value)}
                  placeholder="Optional store replenishment remarks..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setReorderTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  <RefreshCw className="w-3.5 h-3.5" /> Submit Request
                </Button>
              </div>
            </form>
          );
        })()}
      </Drawer>

      {/* Warehouse Fulfilment Drawer */}
      <Drawer
        open={Boolean(fulfilTarget)}
        onClose={() => setFulfilTarget(null)}
        title={`Fulfil Store Reorder — ${fulfilTarget?.reorderNumber ?? ''}`}
        subtitle={
          fulfilTarget
            ? `${fulfilTarget.storeName} • ${fulfilTarget.productName} (${fulfilTarget.sku})`
            : undefined
        }
      >
        {fulfilTarget && (() => {
          const selectedWhBal = balances.find(
            (b) => b.variantId === fulfilTarget.variantId && b.warehouseId === fulfilSourceWhId
          );
          const selectedWhAvail = selectedWhBal ? Math.max(0, computeAvailableStock(selectedWhBal)) : 0;
          const maxFulfil = Math.min(fulfilTarget.remainingQty, selectedWhAvail);

          return (
            <form onSubmit={handleSubmitFulfil} className="space-y-4 text-sm">
              {fulfilError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                  {fulfilError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Requested</p>
                  <p className="font-mono font-semibold text-slate-800 text-base">
                    {fulfilTarget.requestedQty}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Fulfilled</p>
                  <p className="font-mono font-semibold text-emerald-700 text-base">
                    {fulfilTarget.fulfilledQty}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Remaining</p>
                  <p className="font-mono font-bold text-indigo-700 text-base">
                    {fulfilTarget.remainingQty}
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Source Warehouse *
                </label>
                <select
                  value={fulfilSourceWhId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFulfilSourceWhId(nextId);
                    const wb = balances.find(
                      (b) => b.variantId === fulfilTarget.variantId && b.warehouseId === nextId
                    );
                    const av = wb ? Math.max(0, computeAvailableStock(wb)) : 0;
                    setFulfilQty(Math.max(1, Math.min(fulfilTarget.remainingQty, av || 1)));
                  }}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">Select warehouse...</option>
                  {authorizedWarehouses
                    .filter((wh) => wh.id !== fulfilTarget.storeId)
                    .map((wh) => {
                      const wb = balances.find(
                        (b) => b.variantId === fulfilTarget.variantId && b.warehouseId === wh.id
                      );
                      const av = wb ? Math.max(0, computeAvailableStock(wb)) : 0;
                      return (
                        <option key={wh.id} value={wh.id}>
                          {wh.name} — {av} available
                        </option>
                      );
                    })}
                </select>
                {fulfilSourceWhId && selectedWhAvail <= 0 && (
                  <p className="mt-1.5 text-xs text-rose-600">
                    Selected warehouse has 0 available stock for {fulfilTarget.sku}.
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Quantity to Fulfil * {maxFulfil > 0 ? `(Max ${maxFulfil})` : ''}
                </label>
                <input
                  type="number"
                  min={1}
                  max={maxFulfil > 0 ? maxFulfil : undefined}
                  required
                  value={fulfilQty}
                  onChange={(e) => setFulfilQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={fulfilNotes}
                  onChange={(e) => setFulfilNotes(e.target.value)}
                  placeholder="Optional fulfilment notes..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setFulfilTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={!fulfilSourceWhId || selectedWhAvail <= 0}>
                  <Truck className="w-3.5 h-3.5" /> Confirm Fulfilment
                </Button>
              </div>
            </form>
          );
        })()}
      </Drawer>

      {/* Reorder Fulfilment History Drawer */}
      <Drawer
        open={Boolean(viewReorderId)}
        onClose={() => setViewReorderId(null)}
        title="Reorder Fulfilment History"
        subtitle={
          (() => {
            const r = scopedReorders.find((item) => item.id === viewReorderId);
            return r ? `${r.reorderNumber} • ${r.storeName}` : undefined;
          })()
        }
      >
        {(() => {
          const req = scopedReorders.find((item) => item.id === viewReorderId);
          if (!req) return null;
          return (
            <div className="space-y-4 text-sm">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{req.productName}</span>
                  <span className="font-mono text-xs text-slate-600">{req.sku}</span>
                </div>
                <p className="text-xs text-slate-600">
                  Requested by {req.requestedByName} • {req.requestedAt}
                </p>
                {req.remarks && <p className="text-xs text-slate-600">Remarks: {req.remarks}</p>}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-400 block">Requested</span>
                    <span className="font-mono font-semibold text-slate-900">{req.requestedQty}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Fulfilled</span>
                    <span className="font-mono font-semibold text-emerald-700">{req.fulfilledQty}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Remaining</span>
                    <span className="font-mono font-bold text-indigo-700">{req.remainingQty}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Fulfilment Entries ({req.fulfilmentHistory.length})
                </h4>
                {req.fulfilmentHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">
                    No warehouse fulfilments recorded yet.
                  </p>
                ) : (
                  req.fulfilmentHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl border border-slate-200 bg-white space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          +{entry.fulfilledQty} units from {entry.sourceWarehouseName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{entry.id}</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        By {entry.fulfilledByName} • {entry.fulfilledAt}
                      </p>
                      {entry.notes && <p className="text-xs text-slate-600">{entry.notes}</p>}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}
      </Drawer>
    </div>
  );
};
