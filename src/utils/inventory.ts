import { DataScope, ProductRecord, StockBalanceRecord, UserAccount } from '@/types/erp';
import { computeAvailableStock, getVariantColour, getVariantSize } from '@/utils/catalogue';

export type InventoryStockStatus = 'Out of Stock' | 'Critical' | 'Low Stock' | 'In Stock';
export type InventoryStatusTone = 'danger' | 'warning' | 'success';

export interface InventoryStatusInfo {
  label: InventoryStockStatus;
  detailLabel: 'Out of Stock' | 'Critical Low Stock' | 'Low Stock' | 'In Stock';
  tone: InventoryStatusTone;
  isOut: boolean;
  isCritical: boolean;
  isLow: boolean;
}

export interface InventoryKpiSummary {
  totalRecords: number;
  totalOnHand: number;
  totalReserved: number;
  totalDamaged: number;
  totalAvailable: number;
  lowStockCount: number;
  totalValuation: number;
}

export interface InventoryLocationOption {
  id: string;
  name: string;
  kind: 'Warehouse';
  label: string;
}

export interface WarehouseBranchRef {
  readonly id: string;
  readonly name: string;
  readonly branchId: string;
}

function safeFinite(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function safeNonNeg(value: unknown): number {
  const n = safeFinite(value);
  return n < 0 ? 0 : n;
}

/**
 * Deduplicates stock balance records by unique record id so repeated IDs
 * cannot double-count KPI totals without collapsing distinct warehouses.
 */
export function deduplicateStockBalances(
  balances: StockBalanceRecord[]
): StockBalanceRecord[] {
  const seen = new Set<string>();
  const unique: StockBalanceRecord[] = [];
  for (const b of balances) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    unique.push(b);
  }
  return unique;
}

/**
 * Exact Web low-stock predicate: strictly less than reorderLevel.
 * When available === reorderLevel, returns false (In Stock).
 */
export function isLowStockBalance(
  balance: Pick<StockBalanceRecord, 'onHand' | 'reserved' | 'damaged' | 'reorderLevel'>
): boolean {
  return computeAvailableStock(balance) < safeNonNeg(balance.reorderLevel);
}

/**
 * Exact Web 4-tier stock status evaluation order:
 * 1. available <= 0 -> Out of Stock (danger)
 * 2. available < reorderLevel && available <= floor(reorderLevel * 0.4) -> Critical (danger)
 * 3. available < reorderLevel -> Low Stock (warning)
 * 4. otherwise -> In Stock (success)
 */
export function getInventoryStockStatus(
  available: number,
  reorderLevel: number
): InventoryStatusInfo {
  const safeAvail = safeFinite(available);
  const safeReorder = safeNonNeg(reorderLevel);
  const isOut = safeAvail <= 0;
  const isLow = safeAvail < safeReorder;
  const isCritical = isLow && safeAvail <= Math.floor(safeReorder * 0.4);

  if (isOut) {
    return {
      label: 'Out of Stock',
      detailLabel: 'Out of Stock',
      tone: 'danger',
      isOut: true,
      isCritical: isCritical,
      isLow: true,
    };
  }
  if (isCritical) {
    return {
      label: 'Critical',
      detailLabel: 'Critical Low Stock',
      tone: 'danger',
      isOut: false,
      isCritical: true,
      isLow: true,
    };
  }
  if (isLow) {
    return {
      label: 'Low Stock',
      detailLabel: 'Low Stock',
      tone: 'warning',
      isOut: false,
      isCritical: false,
      isLow: true,
    };
  }
  return {
    label: 'In Stock',
    detailLabel: 'In Stock',
    tone: 'success',
    isOut: false,
    isCritical: false,
    isLow: false,
  };
}

/**
 * Computes all 4 core Web Inventory KPIs + costPrice valuation across
 * all scoped balances (independent of search/location filters).
 */
export function computeInventoryKpis(
  balances: StockBalanceRecord[]
): InventoryKpiSummary {
  const unique = deduplicateStockBalances(balances);
  let totalOnHand = 0;
  let totalReserved = 0;
  let totalDamaged = 0;
  let totalAvailable = 0;
  let lowStockCount = 0;
  let totalValuation = 0;

  for (const b of unique) {
    const onHand = safeFinite(b.onHand);
    const reserved = safeFinite(b.reserved);
    const damaged = safeFinite(b.damaged);
    const costPrice = safeNonNeg(b.costPrice);
    const available = computeAvailableStock(b);

    totalOnHand += onHand;
    totalReserved += reserved;
    totalDamaged += damaged;
    totalAvailable += available;
    totalValuation += onHand * costPrice;
    if (available < safeNonNeg(b.reorderLevel)) {
      lowStockCount += 1;
    }
  }

  return {
    totalRecords: unique.length,
    totalOnHand,
    totalReserved,
    totalDamaged,
    totalAvailable,
    lowStockCount,
    totalValuation,
  };
}

/**
 * Joins a stock balance record to its product & variant using IDs,
 * applying Web's exact colour/size fallback chain.
 */
export function joinBalanceProductVariant(
  balance: StockBalanceRecord,
  products: ProductRecord[]
) {
  const product = products.find((p) => p.id === balance.productId);
  const variant = product?.variants.find((v) => v.id === balance.variantId);
  const productCode = balance.productCode?.trim() || product?.code?.trim() || undefined;
  const colour =
    balance.colour?.trim() || (variant ? getVariantColour(variant) : undefined) || undefined;
  const size =
    balance.size?.trim() || (variant ? getVariantSize(variant) : undefined) || undefined;

  return {
    product,
    variant,
    imageUrl: product?.imageUrl,
    productCode,
    colour,
    size,
  };
}

/**
 * Enforces branch-level inventory visibility matching declared RBAC scope.
 * Never widens branch scope to company-wide stock.
 */
export function scopeInventoryByBranch(
  balances: StockBalanceRecord[],
  user: UserAccount | null,
  scope: DataScope | null,
  warehouses: readonly WarehouseBranchRef[]
): StockBalanceRecord[] {
  if (!user || !scope) return [];
  if (user.roleCategory === 'company_super_admin' || scope === 'company') {
    return deduplicateStockBalances(balances);
  }
  if (scope === 'branch') {
    if (!user.branchId) return [];
    const allowedWhIds = new Set(
      warehouses.filter((w) => w.branchId === user.branchId).map((w) => w.id)
    );
    return deduplicateStockBalances(
      balances.filter((b) => allowedWhIds.has(b.warehouseId))
    );
  }
  return [];
}

/**
 * Builds unique location filter options keyed by stable warehouseId.
 */
export function getInventoryLocationOptions(
  balances: StockBalanceRecord[]
): InventoryLocationOption[] {
  const seen = new Map<string, InventoryLocationOption>();
  for (const b of balances) {
    const id = b.warehouseId?.trim();
    if (!id || seen.has(id)) continue;
    const name = b.warehouseName?.trim() || id;
    seen.set(id, {
      id,
      name,
      kind: 'Warehouse',
      label: `${name} (Warehouse)`,
    });
  }
  return Array.from(seen.values());
}

/**
 * Filters stock balances matching Web's exact tab, location ID, and search fields.
 */
export function filterInventoryBalances(
  balances: StockBalanceRecord[],
  products: ProductRecord[],
  filters: {
    query: string;
    tab: 'all' | 'low_stock';
    locationId: string;
  }
): StockBalanceRecord[] {
  const q = filters.query.trim().toLowerCase();
  return deduplicateStockBalances(balances).filter((b) => {
    if (filters.tab === 'low_stock' && !isLowStockBalance(b)) return false;
    if (filters.locationId !== 'all' && b.warehouseId !== filters.locationId) return false;
    if (!q) return true;

    const joined = joinBalanceProductVariant(b, products);
    const hay = [
      b.productName ?? '',
      joined.productCode ?? '',
      b.sku ?? '',
      joined.colour ?? '',
      joined.size ?? '',
      b.warehouseName ?? '',
      b.attributesLabel ?? '',
    ]
      .join(' ')
      .toLowerCase();

    return hay.includes(q);
  });
}
