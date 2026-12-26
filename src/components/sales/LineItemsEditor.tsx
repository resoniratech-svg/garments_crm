import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CommercialLineItem, ProductRecord, StockBalanceRecord, TenantConfig } from '@/types/erp';
import { formatTenantCurrency } from '@/data/tenants';
import { computeDocumentTotals } from '@/data/salesBillingData';
import { computeAvailableStock } from '@/data/inventoryData';
import { Button } from '@/components/ui/primitives';

interface LineItemsEditorProps {
  lines: CommercialLineItem[];
  onChange: (next: CommercialLineItem[]) => void;
  products: ProductRecord[];
  balances?: StockBalanceRecord[];
  warehouseId?: string;
  locations?: Array<{ id: string; name: string; kind?: string }>;
  onSelectLocation?: (locationId: string) => void;
  tenant: TenantConfig;
}

export const LineItemsEditor: React.FC<LineItemsEditorProps> = ({
  lines,
  onChange,
  products,
  balances,
  warehouseId,
  locations,
  onSelectLocation,
  tenant,
}) => {
  const flatVariants = products.flatMap((p) =>
    p.variants.map((v) => ({ product: p, variant: v }))
  );

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const totals = computeDocumentTotals(lines);

  const addLine = () => {
    const first = flatVariants[0];
    if (!first) return;
    onChange([
      ...lines,
      {
        id: `ln-${Date.now().toString(36)}-${lines.length}`,
        productId: first.product.id,
        productName: first.product.name,
        variantId: first.variant.id,
        sku: first.variant.sku,
        unit: first.product.unit,
        quantity: 1,
        unitPrice: first.variant.sellingPrice,
        discountPct: 0,
        taxPct: first.product.taxPercent,
      },
    ]);
  };

  const updateSku = (idx: number, variantId: string) => {
    const match = flatVariants.find((x) => x.variant.id === variantId);
    if (!match) return;
    const next = [...lines];
    next[idx] = {
      ...next[idx],
      productId: match.product.id,
      productName: match.product.name,
      variantId: match.variant.id,
      sku: match.variant.sku,
      unit: match.product.unit,
      unitPrice: match.variant.sellingPrice,
      taxPct: match.product.taxPercent,
    };
    onChange(next);
  };

  const getAvailable = (variantId: string): number | null => {
    if (!balances || !warehouseId) return null;
    const bal = balances.find((b) => b.variantId === variantId && b.warehouseId === warehouseId);
    return bal ? computeAvailableStock(bal) : 0;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-900">Line Items ({lines.length})</span>
        <Button type="button" variant="outline" size="sm" onClick={addLine}>
          <Plus className="w-3.5 h-3.5" /> Add Line
        </Button>
      </div>

      <div className="space-y-2.5">
        {lines.map((line, idx) => {
          const avail = getAvailable(line.variantId);
          const lineNet = Math.round(
            line.quantity * line.unitPrice * (1 - (line.discountPct || 0) / 100) * (1 + (line.taxPct || 0) / 100)
          );
          return (
            <div key={line.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <select
                  value={line.variantId}
                  onChange={(e) => updateSku(idx, e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  {flatVariants.map(({ product, variant }) => {
                    const skuAvail = getAvailable(variant.id);
                    const stockText =
                      skuAvail === null
                        ? ''
                        : skuAvail > 0
                          ? ` • Avail: ${skuAvail}`
                          : ' • Out of Stock (0)';
                    return (
                      <option key={variant.id} value={variant.id}>
                        {variant.sku} — {product.name} ({fmt(variant.sellingPrice)}){stockText}
                      </option>
                    );
                  })}
                </select>
                {lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onChange(lines.filter((_, i) => i !== idx))}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-md"
                    aria-label="Remove line"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">
                    Qty {avail !== null ? `(Avail: ${avail})` : ''}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, quantity: Math.max(1, Number(e.target.value)) };
                      onChange(next);
                    }}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">Unit Price</label>
                  <input
                    type="number"
                    min={0}
                    value={line.unitPrice}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, unitPrice: Number(e.target.value) };
                      onChange(next);
                    }}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">Disc %</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={line.discountPct}
                    onChange={(e) => {
                      const next = [...lines];
                      next[idx] = { ...line, discountPct: Number(e.target.value) };
                      onChange(next);
                    }}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">Line Total</label>
                  <div className="h-8 px-2 rounded-lg bg-white border border-slate-200 flex items-center justify-end font-bold tabular-nums text-slate-900">
                    {fmt(lineNet)}
                  </div>
                </div>
              </div>

              {avail !== null && (avail === 0 || line.quantity > avail) && (() => {
                const altStocks = (balances ?? [])
                  .filter(
                    (b) =>
                      b.variantId === line.variantId &&
                      b.warehouseId !== warehouseId &&
                      computeAvailableStock(b) > 0
                  )
                  .map((b) => {
                    const loc = locations?.find((l) => l.id === b.warehouseId);
                    return {
                      id: b.warehouseId,
                      name: loc?.name ?? b.warehouseName,
                      kind: loc?.kind,
                      avail: computeAvailableStock(b),
                    };
                  });
                return (
                  <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/80 text-[11px] text-amber-900 space-y-1.5">
                    <p className="font-semibold">
                      {avail === 0
                        ? 'Out of stock at the selected fulfilment location.'
                        : `Only ${avail} available at the selected location (requested ${line.quantity}).`}
                    </p>
                    {altStocks.length > 0 ? (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-amber-800">Available at:</span>
                        {altStocks.map((alt) => (
                          <button
                            key={alt.id}
                            type="button"
                            onClick={() => onSelectLocation?.(alt.id)}
                            className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 transition-colors"
                          >
                            {alt.name}
                            {alt.kind ? ` (${alt.kind})` : ''} • {alt.avail} avail
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-rose-700">No stock available at any other warehouse or store.</p>
                    )}
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>

      <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1 text-xs">
        <div className="flex justify-between text-slate-500">
          <span>Subtotal</span>
          <span className="tabular-nums">{fmt(totals.subtotal)}</span>
        </div>
        <div className="flex justify-between text-slate-500">
          <span>Discount</span>
          <span className="tabular-nums">-{fmt(totals.discountTotal)}</span>
        </div>
        <div className="flex justify-between text-slate-500">
          <span>Tax</span>
          <span className="tabular-nums">{fmt(totals.taxTotal)}</span>
        </div>
        <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-slate-100">
          <span>Grand Total</span>
          <span className="tabular-nums">{fmt(totals.grandTotal)}</span>
        </div>
      </div>
    </div>
  );
};
