import type {
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  ReorderFulfilmentEntry,
  ReorderRequestRecord,
  StockBalanceRecord,
  StockMovementRecord,
  StockTransferRecord,
  UserAccount,
} from '../types/erp.ts';

export function computeAvailableStockLocal(
  bal: Pick<StockBalanceRecord, 'onHand' | 'reserved' | 'damaged'>
): number {
  return bal.onHand - bal.reserved - bal.damaged;
}

export interface NetStockPosition {
  available: number;
  pendingReorderQty: number;
  pendingTransferQty: number;
  netPosition: number;
  isLowStock: boolean;
  suggestedQty: number;
}

export function computeNetStockPosition(
  bal: StockBalanceRecord,
  reorders: ReorderRequestRecord[],
  transfers: StockTransferRecord[]
): NetStockPosition {
  const available = computeAvailableStockLocal(bal);
  const pendingReorderQty = reorders
    .filter(
      (r) =>
        r.storeId === bal.warehouseId &&
        r.variantId === bal.variantId &&
        r.remainingQty > 0
    )
    .reduce((sum, r) => sum + r.remainingQty, 0);

  const pendingTransferQty = transfers
    .filter(
      (t) =>
        t.destWarehouseId === bal.warehouseId &&
        t.status !== 'Cancelled' &&
        t.status !== 'Received' &&
        t.status !== 'Completed'
    )
    .reduce((sum, t) => {
      const item = t.items.find((i) => i.variantId === bal.variantId);
      if (!item) return sum;
      return sum + Math.max(0, item.quantity - (item.receivedQuantity ?? 0));
    }, 0);

  const netPosition = available + pendingReorderQty + pendingTransferQty;
  const isLowStock = available <= bal.reorderLevel;
  const suggestedQty =
    netPosition <= bal.reorderLevel
      ? Math.max(bal.reorderLevel * 2 - netPosition, 1)
      : 0;

  return {
    available,
    pendingReorderQty,
    pendingTransferQty,
    netPosition,
    isLowStock,
    suggestedQty,
  };
}

export function canUserCreateReorder(
  user: UserAccount | null | undefined,
  tenantId: string,
  location: OrgStore | OrgWarehouse | undefined,
  locationType: 'Store' | 'Warehouse' = 'Store'
): { ok: boolean; error?: string } {
  if (!user || user.status !== 'active') {
    return { ok: false, error: 'Active authenticated user is required.' };
  }
  if (user.tenantId !== tenantId) {
    return { ok: false, error: 'Cross-tenant reorder access is denied.' };
  }
  if (!location) {
    return { ok: false, error: 'Target requesting location not found in this tenant.' };
  }
  const grant = user.permissions.modules.inventory;
  const hasWrite =
    grant &&
    (grant.actions.includes('manage') ||
      grant.actions.includes('edit') ||
      grant.actions.includes('create'));
  if (!hasWrite) {
    return { ok: false, error: 'You do not have permission to create reorder requests.' };
  }

  if (user.roleCategory === 'company_super_admin' || grant.scope === 'company') {
    return { ok: true };
  }

  if (grant.scope === 'store') {
    if (locationType !== 'Store') {
      return { ok: false, error: 'Store-scoped users cannot request warehouse reorders.' };
    }
    const authStores = user.authorizedStoreIds ?? [];
    if (authStores.length > 0) {
      if (!authStores.includes(location.id)) {
        return { ok: false, error: `Not authorized to request replenishment for ${location.name}.` };
      }
      return { ok: true };
    }
    if (user.storeName && user.storeName === location.name) {
      return { ok: true };
    }
    if (user.branchId && location.branchId === user.branchId) {
      return { ok: true };
    }
    return { ok: false, error: `Not authorized to access ${location.name}.` };
  }

  if (grant.scope === 'branch' || grant.scope === 'warehouse') {
    const allowedBranches = user.delegationCeiling?.allowedBranchIds;
    if (allowedBranches && !allowedBranches.includes('*')) {
      if (!allowedBranches.includes(location.branchId)) {
        return { ok: false, error: `Location ${location.name} is outside your authorized branches.` };
      }
      return { ok: true };
    }
    if (user.branchId && location.branchId !== user.branchId) {
      return { ok: false, error: `Location ${location.name} is outside your branch scope.` };
    }
    return { ok: true };
  }

  return { ok: false, error: 'Insufficient location scope to create reorder requests.' };
}

export function canUserFulfilReorder(
  user: UserAccount | null | undefined,
  tenantId: string,
  warehouse: OrgWarehouse | undefined
): { ok: boolean; error?: string } {
  if (!user || user.status !== 'active') {
    return { ok: false, error: 'Active authenticated user is required.' };
  }
  if (user.tenantId !== tenantId) {
    return { ok: false, error: 'Cross-tenant fulfilment access is denied.' };
  }
  if (!warehouse) {
    return { ok: false, error: 'Selected source warehouse not found in this tenant.' };
  }
  const grant = user.permissions.modules.inventory;
  const hasWrite =
    grant &&
    (grant.actions.includes('manage') ||
      grant.actions.includes('edit') ||
      grant.actions.includes('create'));
  if (!hasWrite) {
    return { ok: false, error: 'You do not have permission to fulfil warehouse reorders.' };
  }

  if (grant.scope === 'store') {
    return {
      ok: false,
      error: 'Store-scoped users cannot fulfil warehouse reorder requests.',
    };
  }

  if (user.roleCategory === 'company_super_admin' || grant.scope === 'company') {
    return { ok: true };
  }

  if (grant.scope === 'warehouse' || grant.scope === 'branch') {
    const allowedBranches = user.delegationCeiling?.allowedBranchIds;
    if (allowedBranches && !allowedBranches.includes('*')) {
      if (!allowedBranches.includes(warehouse.branchId)) {
        return {
          ok: false,
          error: `Warehouse ${warehouse.name} is outside your authorized branch scope.`,
        };
      }
      return { ok: true };
    }
    if (user.branchId && warehouse.branchId !== user.branchId) {
      return {
        ok: false,
        error: `Warehouse ${warehouse.name} is outside your authorized branch.`,
      };
    }
    return { ok: true };
  }

  return { ok: false, error: 'Insufficient warehouse scope to fulfil reorders.' };
}

export function filterBalancesForUser(
  balances: StockBalanceRecord[],
  stores: OrgStore[],
  warehouses: OrgWarehouse[],
  user: UserAccount | null | undefined
): StockBalanceRecord[] {
  if (!user) return [];
  const grant = user.permissions.modules.inventory;
  if (!grant) return [];
  if (user.roleCategory === 'company_super_admin' || grant.scope === 'company') {
    return balances;
  }
  if (grant.scope === 'store') {
    const authStores = user.authorizedStoreIds ?? [];
    if (authStores.length > 0) {
      return balances.filter((b) => authStores.includes(b.warehouseId));
    }
    if (user.storeName) {
      return balances.filter((b) => b.warehouseName === user.storeName);
    }
    const branchStoreIds = new Set(
      stores.filter((s) => s.branchId === user.branchId).map((s) => s.id)
    );
    return balances.filter((b) => branchStoreIds.has(b.warehouseId));
  }
  if (grant.scope === 'warehouse' || grant.scope === 'branch') {
    const allowedBranches = user.delegationCeiling?.allowedBranchIds;
    const matchBranch = (branchId?: string) => {
      if (!branchId) return false;
      if (allowedBranches && !allowedBranches.includes('*')) {
        return allowedBranches.includes(branchId);
      }
      return !user.branchId || branchId === user.branchId;
    };
    const allowedLocIds = new Set([
      ...stores.filter((s) => matchBranch(s.branchId)).map((s) => s.id),
      ...warehouses.filter((w) => matchBranch(w.branchId)).map((w) => w.id),
    ]);
    return balances.filter((b) => allowedLocIds.has(b.warehouseId));
  }
  return balances;
}

export function filterReordersForUser(
  reorders: ReorderRequestRecord[],
  stores: OrgStore[],
  user: UserAccount | null | undefined
): ReorderRequestRecord[] {
  if (!user) return [];
  const grant = user.permissions.modules.inventory;
  if (!grant) return [];
  if (
    user.roleCategory === 'company_super_admin' ||
    grant.scope === 'company' ||
    grant.scope === 'warehouse'
  ) {
    return reorders;
  }
  if (grant.scope === 'store') {
    const authStores = user.authorizedStoreIds ?? [];
    if (authStores.length > 0) {
      return reorders.filter((r) => authStores.includes(r.storeId));
    }
    if (user.storeName) {
      return reorders.filter((r) => r.storeName === user.storeName);
    }
    const branchStoreIds = new Set(
      stores.filter((s) => s.branchId === user.branchId).map((s) => s.id)
    );
    return reorders.filter((r) => branchStoreIds.has(r.storeId));
  }
  if (grant.scope === 'branch') {
    const allowedBranches = user.delegationCeiling?.allowedBranchIds;
    const allowedStoreIds = new Set(
      stores
        .filter((s) =>
          allowedBranches && !allowedBranches.includes('*')
            ? allowedBranches.includes(s.branchId)
            : !user.branchId || s.branchId === user.branchId
        )
        .map((s) => s.id)
    );
    return reorders.filter((r) => allowedStoreIds.has(r.storeId));
  }
  return reorders;
}

export function createReorderRequestPure(params: {
  tenantId: string;
  actor: UserAccount | null;
  balanceId: string;
  requestedQty: number;
  remarks?: string;
  balances: StockBalanceRecord[];
  stores: OrgStore[];
  warehouses?: OrgWarehouse[];
  products: ProductRecord[];
  existingReorders: ReorderRequestRecord[];
  timestamp: string;
}): { ok: boolean; error?: string; record?: ReorderRequestRecord; nextReorders?: ReorderRequestRecord[] } {
  const {
    tenantId,
    actor,
    balanceId,
    requestedQty,
    remarks,
    balances,
    stores,
    warehouses = [],
    products,
    existingReorders,
    timestamp,
  } = params;

  const bal = balances.find((b) => b.id === balanceId);
  if (!bal) {
    return { ok: false, error: 'Stock balance record not found.' };
  }

  const matchedStore = stores.find((s) => s.id === bal.warehouseId);
  const matchedWarehouse = matchedStore
    ? undefined
    : warehouses.find((w) => w.id === bal.warehouseId);
  const location = matchedStore ?? matchedWarehouse;
  const locationType: 'Store' | 'Warehouse' = matchedStore ? 'Store' : 'Warehouse';

  if (!location) {
    return {
      ok: false,
      error: 'Reorders can only be requested for an authorized company store or warehouse.',
    };
  }

  const perm = canUserCreateReorder(actor, tenantId, location, locationType);
  if (!perm.ok) {
    return { ok: false, error: perm.error };
  }

  const prod = products.find((p) => p.id === bal.productId);
  const variant = prod?.variants.find((v) => v.id === bal.variantId);
  if (!prod || prod.status !== 'Active' || !variant || variant.status !== 'Active') {
    return {
      ok: false,
      error: `Product/variant ${bal.sku} is inactive or discontinued and cannot be reordered.`,
    };
  }

  const qty = Math.floor(Number(requestedQty));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Requested quantity must be a positive whole number.' };
  }

  const pendingMatch = existingReorders.find(
    (r) =>
      r.tenantId === tenantId &&
      r.storeId === location.id &&
      r.productId === bal.productId &&
      r.variantId === bal.variantId &&
      r.remainingQty > 0
  );
  if (pendingMatch) {
    return {
      ok: false,
      error: `A pending reorder (${pendingMatch.reorderNumber}) already exists for ${bal.sku} at ${location.name} (${pendingMatch.remainingQty} of ${pendingMatch.requestedQty} remaining).`,
    };
  }

  const avail = computeAvailableStockLocal(bal);
  const reorderNumber = `RO-${tenantId.toUpperCase().slice(0, 4)}-${1001 + existingReorders.length}`;
  const record: ReorderRequestRecord = {
    id: `${tenantId}-ro-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    reorderNumber,
    tenantId,
    storeId: location.id,
    storeName: location.name,
    locationType,
    balanceId: bal.id,
    productId: bal.productId,
    variantId: bal.variantId,
    sku: bal.sku,
    productName: bal.productName,
    attributesLabel: bal.attributesLabel,
    availableAtRequest: avail,
    reorderLevel: bal.reorderLevel,
    requestedQty: qty,
    fulfilledQty: 0,
    remainingQty: qty,
    requestedById: actor?.id ?? 'system',
    requestedByName: actor?.name ?? 'Store Staff',
    requestedAt: timestamp,
    remarks: remarks?.trim() || undefined,
    fulfilmentHistory: [],
  };

  return {
    ok: true,
    record,
    nextReorders: [record, ...existingReorders],
  };
}

export function fulfilReorderRequestPure(params: {
  tenantId: string;
  actor: UserAccount | null;
  reorderId: string;
  sourceWarehouseId: string;
  fulfilledQty: number;
  fulfilmentTransactionId?: string;
  notes?: string;
  reorders: ReorderRequestRecord[];
  balances: StockBalanceRecord[];
  movements: StockMovementRecord[];
  warehouses: OrgWarehouse[];
  stores: OrgStore[];
  products: ProductRecord[];
  timestamp: string;
}): {
  ok: boolean;
  error?: string;
  fulfilmentEntry?: ReorderFulfilmentEntry;
  nextReorders?: ReorderRequestRecord[];
  nextBalances?: StockBalanceRecord[];
  nextMovements?: StockMovementRecord[];
} {
  const {
    tenantId,
    actor,
    reorderId,
    sourceWarehouseId,
    fulfilledQty,
    fulfilmentTransactionId,
    notes,
    reorders,
    balances,
    movements,
    warehouses,
    stores,
    products,
    timestamp,
  } = params;

  const req = reorders.find((r) => r.id === reorderId);
  if (!req) {
    return { ok: false, error: 'Reorder request not found.' };
  }
  if (req.tenantId !== tenantId) {
    return { ok: false, error: 'Cross-tenant reorder fulfilment is denied.' };
  }
  if (req.remainingQty <= 0) {
    return { ok: false, error: `Reorder ${req.reorderNumber} is already completely fulfilled.` };
  }

  const txId =
    fulfilmentTransactionId?.trim() ||
    `RFL-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  if (req.fulfilmentHistory.some((f) => f.id === txId)) {
    return {
      ok: false,
      error: `Duplicate fulfilment transaction (${txId}) detected and blocked.`,
    };
  }

  const wh = warehouses.find((w) => w.id === sourceWarehouseId);
  const perm = canUserFulfilReorder(actor, tenantId, wh);
  if (!perm.ok || !wh) {
    return { ok: false, error: perm.error ?? 'Unauthorized warehouse fulfilment.' };
  }

  if (wh.id === req.storeId) {
    return {
      ok: false,
      error: `Source warehouse (${wh.name}) cannot be the same as the requesting location.`,
    };
  }

  const destLocation =
    stores.find((s) => s.id === req.storeId) ??
    warehouses.find((w) => w.id === req.storeId);
  if (!destLocation) {
    return { ok: false, error: 'Requesting location no longer exists in this tenant.' };
  }

  const prod = products.find((p) => p.id === req.productId);
  const variant = prod?.variants.find((v) => v.id === req.variantId);
  if (!prod || prod.status !== 'Active' || !variant || variant.status !== 'Active') {
    return {
      ok: false,
      error: `Product/variant ${req.sku} is inactive or discontinued and cannot be fulfilled.`,
    };
  }

  const qty = Math.floor(Number(fulfilledQty));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, error: 'Fulfilment quantity must be greater than zero.' };
  }
  if (qty > req.remainingQty) {
    return {
      ok: false,
      error: `Fulfilment quantity (${qty}) cannot exceed remaining requested quantity (${req.remainingQty}).`,
    };
  }

  const whBal = balances.find(
    (b) => b.variantId === req.variantId && b.warehouseId === wh.id
  );
  const whAvailable = whBal ? computeAvailableStockLocal(whBal) : 0;
  if (!whBal || qty > whAvailable) {
    return {
      ok: false,
      error: `Insufficient available stock at ${wh.name} (${whAvailable} available, ${qty} requested).`,
    };
  }

  const storeBal = balances.find(
    (b) => b.variantId === req.variantId && b.warehouseId === destLocation.id
  );

  const nextWhOnHand = whBal.onHand - qty;
  const nextStoreOnHand = (storeBal?.onHand ?? 0) + qty;

  let nextBalances: StockBalanceRecord[];
  if (storeBal) {
    nextBalances = balances.map((b) => {
      if (b.id === whBal.id) {
        return { ...b, onHand: nextWhOnHand, lastUpdated: timestamp };
      }
      if (b.id === storeBal.id) {
        return { ...b, onHand: nextStoreOnHand, lastUpdated: timestamp };
      }
      return b;
    });
  } else {
    const newStoreBal: StockBalanceRecord = {
      id: `${tenantId}-sb-${Date.now().toString(36)}-${req.sku}`,
      productId: req.productId,
      productCode: prod.code,
      productName: req.productName,
      variantId: req.variantId,
      sku: req.sku,
      colour: variant.colour ?? variant.attributes.Colour,
      size: variant.size ?? variant.attributes.Size,
      attributesLabel:
        req.attributesLabel ?? Object.values(variant.attributes).join(' • '),
      unit: prod.unit,
      warehouseId: destLocation.id,
      warehouseName: destLocation.name,
      onHand: nextStoreOnHand,
      reserved: 0,
      damaged: 0,
      reorderLevel: req.reorderLevel,
      costPrice: variant.costPrice,
      lastUpdated: timestamp,
    };
    nextBalances = [
      newStoreBal,
      ...balances.map((b) =>
        b.id === whBal.id ? { ...b, onHand: nextWhOnHand, lastUpdated: timestamp } : b
      ),
    ];
  }

  const whMoveId = `${tenantId}-mv-out-${txId}`;
  const storeMoveId = `${tenantId}-mv-in-${txId}`;
  const actorName = actor?.name ?? 'Warehouse Staff';

  const whMovement: StockMovementRecord = {
    id: whMoveId,
    reference: req.reorderNumber,
    referenceNumber: txId,
    reorderId: req.id,
    fulfilmentTransactionId: txId,
    timestamp,
    productId: req.productId,
    productName: req.productName,
    variantId: req.variantId,
    sku: req.sku,
    colour: whBal.colour,
    size: whBal.size,
    warehouseId: wh.id,
    warehouseName: wh.name,
    type: 'Transfer Out',
    previousOnHand: whBal.onHand,
    quantityDelta: -qty,
    balanceAfter: nextWhOnHand,
    reservedSnapshot: whBal.reserved,
    availableSnapshot: computeAvailableStockLocal({ ...whBal, onHand: nextWhOnHand }),
    reason: `Reorder fulfilment to ${destLocation.name}`,
    remarks: notes?.trim() || undefined,
    actorName,
    authorizedBy: actorName,
    approvalStatus: 'Not Required',
    postedStatus: 'Posted',
  };

  const storeMovement: StockMovementRecord = {
    id: storeMoveId,
    reference: req.reorderNumber,
    referenceNumber: txId,
    reorderId: req.id,
    fulfilmentTransactionId: txId,
    timestamp,
    productId: req.productId,
    productName: req.productName,
    variantId: req.variantId,
    sku: req.sku,
    colour: storeBal?.colour ?? whBal.colour,
    size: storeBal?.size ?? whBal.size,
    warehouseId: destLocation.id,
    warehouseName: destLocation.name,
    type: 'Transfer In',
    previousOnHand: storeBal?.onHand ?? 0,
    quantityDelta: qty,
    balanceAfter: nextStoreOnHand,
    reservedSnapshot: storeBal?.reserved ?? 0,
    availableSnapshot: computeAvailableStockLocal({
      onHand: nextStoreOnHand,
      reserved: storeBal?.reserved ?? 0,
      damaged: storeBal?.damaged ?? 0,
    }),
    reason: `Reorder fulfilment from ${wh.name}`,
    remarks: notes?.trim() || undefined,
    actorName,
    authorizedBy: actorName,
    approvalStatus: 'Not Required',
    postedStatus: 'Posted',
  };

  const fulfilmentEntry: ReorderFulfilmentEntry = {
    id: txId,
    fulfilledQty: qty,
    sourceWarehouseId: wh.id,
    sourceWarehouseName: wh.name,
    fulfilledById: actor?.id ?? 'system',
    fulfilledByName: actorName,
    fulfilledAt: timestamp,
    warehouseMovementId: whMoveId,
    storeMovementId: storeMoveId,
    notes: notes?.trim() || undefined,
  };

  const nextFulfilledQty = req.fulfilledQty + qty;
  const nextRemainingQty = Math.max(0, req.requestedQty - nextFulfilledQty);

  const nextReorders = reorders.map((r) =>
    r.id === reorderId
      ? {
          ...r,
          fulfilledQty: nextFulfilledQty,
          remainingQty: nextRemainingQty,
          fulfilmentHistory: [fulfilmentEntry, ...r.fulfilmentHistory],
        }
      : r
  );

  return {
    ok: true,
    fulfilmentEntry,
    nextReorders,
    nextBalances,
    nextMovements: [storeMovement, whMovement, ...movements],
  };
}

export function migrateLegacyReorderRecord(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any,
  tenantId: string
): ReorderRequestRecord {
  const requestedQty = Math.max(0, Math.round(Number(raw.requestedQty ?? 0)));
  const legacyStatus = typeof raw.status === 'string' ? raw.status : undefined;
  let fulfilledQty = Math.max(
    0,
    Math.round(Number(raw.fulfilledQty ?? raw.receivedQty ?? 0))
  );
  let remainingQty: number;

  if (typeof raw.remainingQty === 'number' && Number.isFinite(raw.remainingQty)) {
    remainingQty = Math.max(0, Math.round(raw.remainingQty));
  } else if (legacyStatus === 'Cancelled') {
    remainingQty = 0;
  } else if (legacyStatus === 'Received') {
    fulfilledQty = Math.max(fulfilledQty, requestedQty);
    remainingQty = 0;
  } else {
    remainingQty = Math.max(0, requestedQty - fulfilledQty);
  }

  return {
    id: String(raw.id),
    reorderNumber: String(raw.reorderNumber ?? `RO-${tenantId.toUpperCase().slice(0, 4)}-MIG`),
    tenantId: String(raw.tenantId ?? tenantId),
    storeId: String(raw.storeId ?? raw.targetWarehouseId ?? ''),
    storeName: String(raw.storeName ?? raw.targetWarehouseName ?? ''),
    balanceId: String(raw.balanceId ?? ''),
    productId: String(raw.productId ?? ''),
    variantId: String(raw.variantId ?? ''),
    sku: String(raw.sku ?? ''),
    productName: String(raw.productName ?? ''),
    attributesLabel: raw.attributesLabel,
    availableAtRequest: Number(raw.availableAtRequest ?? raw.currentAvailable ?? 0),
    reorderLevel: Number(raw.reorderLevel ?? 0),
    requestedQty,
    fulfilledQty,
    remainingQty,
    requestedById: String(raw.requestedById ?? 'legacy'),
    requestedByName: String(raw.requestedByName ?? raw.requestedBy ?? 'Legacy User'),
    requestedAt: String(raw.requestedAt ?? ''),
    remarks: raw.remarks ?? raw.notes,
    fulfilmentHistory: Array.isArray(raw.fulfilmentHistory) ? raw.fulfilmentHistory : [],
    legacyLinkedTransferId: raw.legacyLinkedTransferId ?? raw.linkedTransferId,
    migratedFromLegacy:
      raw.migratedFromLegacy ?? Boolean(legacyStatus || raw.linkedTransferId),
  };
}
