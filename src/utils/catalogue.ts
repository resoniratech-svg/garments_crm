import { ProductRecord, ProductVariant, StockBalanceRecord } from '@/types/erp';

export type CatalogueStatusTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface VariantWarehouseStockRow {
  id: string;
  warehouseId: string;
  warehouseName: string;
  onHand: number;
  reserved: number;
  damaged: number;
  available: number;
  reorderLevel: number;
  lastUpdated?: string;
  statusLabel: 'In Stock' | 'Low Stock' | 'Out of Stock';
  statusTone: Exclude<CatalogueStatusTone, 'neutral'>;
}

export interface VariantStockSummary {
  hasRecords: boolean;
  warehouses: VariantWarehouseStockRow[];
  totals: {
    onHand: number;
    reserved: number;
    damaged: number;
    available: number;
    reorderLevel: number;
  };
  statusLabel: 'In Stock' | 'Low Stock' | 'Out of Stock' | 'Stock unavailable';
  statusTone: CatalogueStatusTone;
}

export interface CategoryFilterOption {
  id: string;
  label: string;
}

function safeFiniteNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function safeNonNegNumber(value: unknown): number {
  const num = safeFiniteNumber(value);
  return num < 0 ? 0 : num;
}

/**
 * Matches Web computeAvailableStock verbatim: signed (onHand - reserved - damaged),
 * safely treating missing/non-finite quantities as 0.
 */
export function computeAvailableStock(
  bal: Pick<StockBalanceRecord, 'onHand' | 'reserved' | 'damaged'>
): number {
  const onHand = safeFiniteNumber(bal.onHand);
  const reserved = safeFiniteNumber(bal.reserved);
  const damaged = safeFiniteNumber(bal.damaged);
  return onHand - reserved - damaged;
}

function resolveStockStatus(
  available: number,
  reorderLevel: number
): { label: 'In Stock' | 'Low Stock' | 'Out of Stock'; tone: 'success' | 'warning' | 'danger' } {
  if (available <= 0) return { label: 'Out of Stock', tone: 'danger' };
  if (available <= reorderLevel) return { label: 'Low Stock', tone: 'warning' };
  return { label: 'In Stock', tone: 'success' };
}

/**
 * Aggregates live tenant stockBalances for a product variant across warehouses.
 * Deduplicates by balance row id and never falls back to static variant.stockOnHand.
 */
export function getVariantStockSummary(
  balances: StockBalanceRecord[],
  variantId: string,
  productId?: string
): VariantStockSummary {
  const seenIds = new Set<string>();
  const matched: StockBalanceRecord[] = [];

  for (const row of balances) {
    if (row.variantId !== variantId) continue;
    if (productId && row.productId && row.productId !== productId) continue;
    if (seenIds.has(row.id)) continue;
    seenIds.add(row.id);
    matched.push(row);
  }

  if (matched.length === 0) {
    return {
      hasRecords: false,
      warehouses: [],
      totals: { onHand: 0, reserved: 0, damaged: 0, available: 0, reorderLevel: 0 },
      statusLabel: 'Stock unavailable',
      statusTone: 'neutral',
    };
  }

  let totalOnHand = 0;
  let totalReserved = 0;
  let totalDamaged = 0;
  let totalAvailable = 0;
  let totalReorder = 0;

  const warehouses: VariantWarehouseStockRow[] = matched.map((row) => {
    const onHand = safeFiniteNumber(row.onHand);
    const reserved = safeFiniteNumber(row.reserved);
    const damaged = safeFiniteNumber(row.damaged);
    const available = computeAvailableStock({ onHand, reserved, damaged });
    const reorderLevel = safeNonNegNumber(row.reorderLevel);
    const st = resolveStockStatus(available, reorderLevel);

    totalOnHand += onHand;
    totalReserved += reserved;
    totalDamaged += damaged;
    totalAvailable += available;
    totalReorder += reorderLevel;

    return {
      id: row.id,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      onHand,
      reserved,
      damaged,
      available,
      reorderLevel,
      lastUpdated: row.lastUpdated,
      statusLabel: st.label,
      statusTone: st.tone,
    };
  });

  const overall = resolveStockStatus(totalAvailable, totalReorder);
  return {
    hasRecords: true,
    warehouses,
    totals: {
      onHand: totalOnHand,
      reserved: totalReserved,
      damaged: totalDamaged,
      available: totalAvailable,
      reorderLevel: totalReorder,
    },
    statusLabel: overall.label,
    statusTone: overall.tone,
  };
}

export function getProductBrandLabel(product: Pick<ProductRecord, 'brand'>): string {
  const trimmed = product.brand?.trim();
  return trimmed ? trimmed : 'House Label';
}

export function getVariantColour(variant: ProductVariant): string | undefined {
  const val = variant.colour?.trim() || variant.attributes?.Colour?.trim();
  return val ? val : undefined;
}

export function getVariantSize(variant: ProductVariant): string | undefined {
  const val = variant.size?.trim() || variant.attributes?.Size?.trim();
  return val ? val : undefined;
}

export function getVariantCountSummary(product: Pick<ProductRecord, 'variants'>): {
  variantsCount: number;
  coloursCount: number;
  sizesCount: number;
  label: string;
} {
  const variants = product.variants ?? [];
  const colours = new Set<string>();
  const sizes = new Set<string>();

  for (const v of variants) {
    const col = getVariantColour(v);
    const sz = getVariantSize(v);
    if (col) colours.add(col.toLowerCase());
    if (sz) sizes.add(sz.toLowerCase());
  }

  const variantsCount = variants.length;
  const coloursCount = colours.size;
  const sizesCount = sizes.size;

  if (variantsCount === 0) {
    return { variantsCount: 0, coloursCount: 0, sizesCount: 0, label: '0 Variants' };
  }

  const parts = [`${variantsCount} ${variantsCount === 1 ? 'Variant' : 'Variants'}`];
  if (coloursCount > 0) {
    parts.push(`${coloursCount} ${coloursCount === 1 ? 'Colour' : 'Colours'}`);
  }
  if (sizesCount > 0) {
    parts.push(`${sizesCount} ${sizesCount === 1 ? 'Size' : 'Sizes'}`);
  }

  return {
    variantsCount,
    coloursCount,
    sizesCount,
    label: parts.join(' • '),
  };
}

/**
 * Matches Web margin % formula: round(((sellingPrice - costPrice) / sellingPrice) * 100).
 */
export function computeVariantMarginPercent(
  variant: Pick<ProductVariant, 'sellingPrice' | 'costPrice'>
): number {
  if (!Number.isFinite(variant.sellingPrice) || variant.sellingPrice <= 0) return 0;
  const cost = Number.isFinite(variant.costPrice) ? variant.costPrice : 0;
  return Math.round(((variant.sellingPrice - cost) / variant.sellingPrice) * 100);
}

/**
 * Builds unique category filter options keyed by categoryId (falling back
 * safely to categoryName if categoryId is absent).
 */
export function getCategoryFilterOptions(products: ProductRecord[]): CategoryFilterOption[] {
  const seen = new Map<string, string>();
  for (const p of products) {
    const id = (p.categoryId?.trim() || p.categoryName?.trim() || '').trim();
    const label = (p.categoryName?.trim() || id).trim();
    if (id && !seen.has(id)) {
      seen.set(id, label);
    }
  }
  return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
}

export function filterCatalogueProducts(
  products: ProductRecord[],
  filters: {
    query: string;
    categoryId: string;
    statusFilter: 'All' | 'Active' | 'Inactive';
  }
): ProductRecord[] {
  const q = filters.query.trim().toLowerCase();
  return products.filter((p) => {
    if (filters.categoryId !== 'all') {
      const pid = p.categoryId?.trim() || p.categoryName?.trim() || '';
      if (pid !== filters.categoryId) return false;
    }
    if (filters.statusFilter !== 'All' && p.status !== filters.statusFilter) {
      return false;
    }
    if (!q) return true;

    const productMatch =
      (p.name ?? '').toLowerCase().includes(q) ||
      (p.code ?? '').toLowerCase().includes(q) ||
      (p.brand ?? '').toLowerCase().includes(q) ||
      (p.categoryName ?? '').toLowerCase().includes(q) ||
      (p.supplier ?? '').toLowerCase().includes(q);
    if (productMatch) return true;

    return (p.variants ?? []).some((v) => {
      const col = getVariantColour(v) ?? '';
      const sz = getVariantSize(v) ?? '';
      const attrMatch = v.attributes
        ? Object.values(v.attributes).some((val) =>
            String(val ?? '').toLowerCase().includes(q)
          )
        : false;
      return (
        (v.sku ?? '').toLowerCase().includes(q) ||
        (v.barcodeValue ?? '').toLowerCase().includes(q) ||
        col.toLowerCase().includes(q) ||
        sz.toLowerCase().includes(q) ||
        attrMatch
      );
    });
  });
}

/**
 * Exact Web QR payload URL format (matches QrLabelKit.tsx & QrScannerScreen extractScanCode).
 */
export function buildQrPayloadUrl(qrCodeValue: string): string {
  return `https://erp.resonira.com/product-catalogue?tab=qr&code=${encodeURIComponent(qrCodeValue)}`;
}

/**
 * Deterministic visual bar layout matching Web QrLabelKit.tsx DeterministicBarcodeSvg.
 * Uses only the stored barcodeValue — never fabricates or modifies barcode data.
 */
export function buildBarcodeBars(value: string): Array<{ x: number; w: number }> {
  const safe = value.trim();
  if (!safe) return [];
  return safe.split('').flatMap((ch, idx) => {
    const code = ch.charCodeAt(0);
    return [
      { w: (code % 2) + 1, x: (idx * 6 * 2) % 164 },
      { w: ((code + idx) % 2) + 1, x: ((idx * 6 + 3) * 2) % 164 },
    ];
  });
}

export function buildVariantLabelShareText(params: {
  tenantName?: string;
  productName: string;
  productCode: string;
  sku: string;
  colour?: string;
  size?: string;
  sellingPriceText: string;
  mrpText: string;
  barcodeValue: string;
  qrPayloadUrl: string;
}): string {
  const lines = [
    params.tenantName ? `${params.tenantName} • ${params.productCode}` : params.productCode,
    params.productName,
    `SKU: ${params.sku}`,
    `Variant: ${params.colour ?? '—'} • Size ${params.size ?? '—'}`,
    `Selling Price: ${params.sellingPriceText} | MRP: ${params.mrpText}`,
    `Barcode: ${params.barcodeValue}`,
    `QR Payload: ${params.qrPayloadUrl}`,
  ];
  return lines.join('\n');
}
