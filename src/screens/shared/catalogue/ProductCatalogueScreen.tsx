import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Rect } from 'react-native-svg';
import {
  Package,
  QrCode,
  Search,
  Share2,
  Warehouse,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { ProductRecord, ProductVariant } from '@/types/erp';
import {
  buildBarcodeBars,
  buildQrPayloadUrl,
  buildVariantLabelShareText,
  computeVariantMarginPercent,
  filterCatalogueProducts,
  getCategoryFilterOptions,
  getProductBrandLabel,
  getVariantColour,
  getVariantCountSummary,
  getVariantSize,
  getVariantStockSummary,
} from '@/utils/catalogue';
import { formatTenantCurrency } from '@/utils/currency';

const ProductThumbnail: React.FC<{ imageUrl?: string; name: string }> = ({
  imageUrl,
  name,
}) => {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return (
      <View style={styles.thumbPlaceholder}>
        <Package size={20} color={COLORS.textMuted} />
      </View>
    );
  }

  return (
    <Image
      source={{ uri: imageUrl }}
      accessibilityLabel={name}
      style={styles.thumbImg}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  );
};

const BarcodeGraphic: React.FC<{ value: string }> = ({ value }) => {
  const bars = useMemo(() => buildBarcodeBars(value), [value]);
  if (bars.length === 0) return null;
  return (
    <Svg width={172} height={34} viewBox="0 0 168 34">
      {bars.map((b, i) => (
        <Rect key={i} x={b.x} y={2} width={b.w} height={26} fill={COLORS.textPrimary} />
      ))}
    </Svg>
  );
};

export const ProductCatalogueScreen: React.FC = () => {
  const router = useRouter();
  const { tenant, canSeeSensitive, accent, accentSoft, accentBorder } = usePermissions();
  const activeTenantId = tenant?.id ?? '';
  const addToast = useAuthStore((s) => s.addToast);
  const products = useSalesStore((s) => s.products);
  const stockBalances = useSalesStore((s) => s.stockBalances);

  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');

  const [stockSheetCtx, setStockSheetCtx] = useState<{
    product: ProductRecord;
    variant: ProductVariant;
  } | null>(null);
  const [labelSheetCtx, setLabelSheetCtx] = useState<{
    product: ProductRecord;
    variant: ProductVariant;
  } | null>(null);

  // Reset tenant-specific filters and close BottomSheets ONLY when the active tenant actually changes
  const prevTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current === activeTenantId) return;
    prevTenantIdRef.current = activeTenantId;
    setQuery('');
    setCategoryId('all');
    setStatusFilter('All');
    setStockSheetCtx(null);
    setLabelSheetCtx(null);
  }, [activeTenantId]);

  const categoryOptions = useMemo(() => getCategoryFilterOptions(products), [products]);

  const filtered = useMemo(
    () =>
      filterCatalogueProducts(products, {
        query,
        categoryId,
        statusFilter,
      }),
    [products, query, categoryId, statusFilter]
  );

  const hasActiveFilters = Boolean(
    query.trim() || categoryId !== 'all' || statusFilter !== 'All'
  );

  const resetFilters = () => {
    setQuery('');
    setCategoryId('all');
    setStatusFilter('All');
  };

  const showCost = canSeeSensitive('costPrice');
  const showMargin = showCost && canSeeSensitive('margins');
  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const handleShareLabel = async (product: ProductRecord, variant: ProductVariant) => {
    const qrPayloadUrl = buildQrPayloadUrl(variant.qrCodeValue);
    const message = buildVariantLabelShareText({
      tenantName: tenant?.name,
      productName: product.name,
      productCode: product.code,
      sku: variant.sku,
      colour: getVariantColour(variant),
      size: getVariantSize(variant),
      sellingPriceText: fmt(variant.sellingPrice),
      mrpText: fmt(variant.mrp ?? variant.sellingPrice),
      barcodeValue: variant.barcodeValue,
      qrPayloadUrl,
    });
    try {
      await Share.share({
        title: `${variant.sku} Label`,
        message,
      });
    } catch {
      addToast({ title: 'Unable to share label', tone: 'warning' });
    }
  };

  const stockSheetSummary = useMemo(
    () =>
      stockSheetCtx
        ? getVariantStockSummary(
            stockBalances,
            stockSheetCtx.variant.id,
            stockSheetCtx.product.id
          )
        : null,
    [stockBalances, stockSheetCtx]
  );

  return (
    <View style={styles.root}>
      <AppHeader
        title="Product Catalogue"
        subtitle="Garments SKUs & wholesale pricing"
        showBack
        rightAction={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open QR and barcode lookup"
            onPress={() => router.push('/(app)/qr-scanner')}
            style={[styles.qrBtn, { backgroundColor: accentSoft, borderColor: accentBorder }]}
          >
            <QrCode size={16} color={accent} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        <Input
          placeholder="Search name, code, colour, size, SKU, barcode, supplier..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Status Filters */}
        <View style={styles.filterGroup}>
          <View style={styles.filterHeaderRow}>
            <Text style={styles.filterLabel}>Status</Text>
            {hasActiveFilters ? (
              <Pressable onPress={resetFilters} style={styles.resetChip}>
                <Text style={styles.resetChipText}>Reset Filters</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.statusRow}>
            {(['All', 'Active', 'Inactive'] as const).map((st) => {
              const active = statusFilter === st;
              return (
                <Pressable
                  key={st}
                  onPress={() => setStatusFilter(st)}
                  style={[
                    styles.smallChip,
                    active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                  ]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {st === 'All' ? 'All Status' : st}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Category Filters */}
        <View style={styles.filterGroup}>
          <Text style={styles.filterLabel}>Category</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Pressable
              onPress={() => setCategoryId('all')}
              style={[
                styles.chip,
                categoryId === 'all' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.chipText, categoryId === 'all' && { color: COLORS.white }]}>
                All Categories
              </Text>
            </Pressable>
            {categoryOptions.map((cat) => {
              const active = categoryId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setCategoryId(cat.id)}
                  style={[
                    styles.chip,
                    active && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {cat.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Package size={24} color={COLORS.textMuted} />}
              title="No matching garments"
              description="Try another search term, category, or status filter."
            />
          </Card>
        ) : (
          filtered.map((product) => {
            const brandLabel = getProductBrandLabel(product);
            const variantSummary = getVariantCountSummary(product);
            const productAttrEntries = product.attributes
              ? Object.entries(product.attributes).filter(
                  ([k, v]) => Boolean(k.trim()) && Boolean(String(v ?? '').trim())
                )
              : [];

            return (
              <Card key={product.id}>
                {/* 1. Image, Name & Model Code */}
                <View style={styles.productHeader}>
                  <ProductThumbnail imageUrl={product.imageUrl} name={product.name} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name}>{product.name}</Text>
                    <Text style={styles.code}>{product.code}</Text>
                    {/* 2. Category, Brand & Product Status */}
                    <View style={styles.badgeRow}>
                      <StatusPill label={product.categoryName} tone="accent" hideDot />
                      <StatusPill
                        label={product.status}
                        tone={product.status === 'Active' ? 'success' : 'danger'}
                        hideDot
                      />
                    </View>
                  </View>
                </View>

                <Text style={styles.brandLine}>Brand: {brandLabel}</Text>

                {/* 3. Description */}
                {product.description ? (
                  <Text style={styles.desc}>{product.description}</Text>
                ) : null}

                {/* 4. Unit, GST, Supplier */}
                <Text style={styles.metaLine}>
                  Unit: {product.unit} • GST: {product.taxPercent}%
                  {product.supplier ? ` • Supplier: ${product.supplier}` : ''}
                </Text>

                {/* Optional Product-level Attributes */}
                {productAttrEntries.length > 0 ? (
                  <View style={styles.attrRow}>
                    {productAttrEntries.map(([key, val]) => (
                      <View key={key} style={styles.attrChip}>
                        <Text style={styles.attrText}>
                          {key}: {val}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {/* 5. Variant Count Summary */}
                <View style={styles.summaryBar}>
                  <Text style={styles.summaryText}>{variantSummary.label}</Text>
                </View>

                {/* 6–11. Variants List or Empty State */}
                {product.variants.length === 0 ? (
                  <View style={styles.emptyVariants}>
                    <Text style={styles.meta}>No variants available</Text>
                  </View>
                ) : (
                  <View style={styles.variantList}>
                    {product.variants.map((v) => {
                      const colour = getVariantColour(v);
                      const size = getVariantSize(v);
                      const stockSummary = getVariantStockSummary(
                        stockBalances,
                        v.id,
                        product.id
                      );
                      const marginPct = computeVariantMarginPercent(v);
                      const variantAttrEntries = v.attributes
                        ? Object.entries(v.attributes).filter(
                            ([k, val]) =>
                              k !== 'Colour' &&
                              k !== 'Size' &&
                              Boolean(k.trim()) &&
                              Boolean(String(val ?? '').trim())
                          )
                        : [];

                      return (
                        <View key={v.id} style={styles.variantCard}>
                          <View style={styles.topRow}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.sku}>{v.sku}</Text>
                              <Text style={styles.meta}>
                                {colour ?? '—'} • Size {size ?? '—'}
                              </Text>
                            </View>
                            {v.status ? (
                              <StatusPill
                                label={v.status}
                                tone={v.status === 'Active' ? 'success' : 'danger'}
                                hideDot
                              />
                            ) : null}
                          </View>

                          {variantAttrEntries.length > 0 ? (
                            <Text style={styles.meta}>
                              {variantAttrEntries.map(([k, val]) => `${k}: ${val}`).join(' • ')}
                            </Text>
                          ) : null}

                          <View style={styles.priceRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.priceLabel}>Selling Price</Text>
                              <Text style={styles.price}>{fmt(v.sellingPrice)}</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.priceLabel}>MRP</Text>
                              <Text style={styles.mrpText}>{fmt(v.mrp ?? v.sellingPrice)}</Text>
                            </View>
                            {showCost ? (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.priceLabel}>Cost</Text>
                                <Text style={styles.mrpText}>{fmt(v.costPrice)}</Text>
                              </View>
                            ) : null}
                            {showMargin ? (
                              <View style={{ alignItems: 'flex-end' }}>
                                <Text style={styles.priceLabel}>Margin</Text>
                                <Text style={[styles.mrpText, { color: COLORS.successFg }]}>
                                  {marginPct}%
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <View style={styles.stockRow}>
                            <Text style={styles.stockText}>
                              Available:{' '}
                              {stockSummary.hasRecords
                                ? `${stockSummary.totals.available} ${product.unit}${stockSummary.totals.available === 1 ? '' : 's'}`
                                : 'Stock unavailable'}
                            </Text>
                            <StatusPill
                              label={stockSummary.statusLabel}
                              tone={stockSummary.statusTone}
                              hideDot
                            />
                          </View>

                          <Text style={styles.barcodeText}>Barcode: {v.barcodeValue || '—'}</Text>

                          <View style={styles.variantActions}>
                            <Button
                              label="Stock Details"
                              size="sm"
                              variant="outline"
                              icon={<Warehouse size={13} color={COLORS.textPrimary} />}
                              onPress={() => setStockSheetCtx({ product, variant: v })}
                            />
                            <Button
                              label="QR / Label"
                              size="sm"
                              variant="outline"
                              icon={<QrCode size={13} color={accent} />}
                              onPress={() => setLabelSheetCtx({ product, variant: v })}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Warehouse Stock Breakdown BottomSheet */}
      <BottomSheet
        visible={Boolean(stockSheetCtx)}
        title={stockSheetCtx ? `Stock — ${stockSheetCtx.variant.sku}` : 'Stock Details'}
        subtitle={stockSheetCtx?.product.name}
        onClose={() => setStockSheetCtx(null)}
      >
        {stockSheetCtx && stockSheetSummary ? (
          stockSheetSummary.hasRecords ? (
            <View style={{ gap: 10 }}>
              <View style={styles.stockTotalsGrid}>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>On Hand</Text>
                  <Text style={styles.stockStatVal}>{stockSheetSummary.totals.onHand}</Text>
                </View>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>Reserved</Text>
                  <Text style={[styles.stockStatVal, { color: COLORS.warningFg }]}>
                    {stockSheetSummary.totals.reserved}
                  </Text>
                </View>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>Damaged</Text>
                  <Text style={[styles.stockStatVal, { color: COLORS.dangerFg }]}>
                    {stockSheetSummary.totals.damaged}
                  </Text>
                </View>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>Available</Text>
                  <Text style={[styles.stockStatVal, { color: COLORS.successFg }]}>
                    {stockSheetSummary.totals.available}
                  </Text>
                </View>
              </View>

              <View style={styles.topRow}>
                <Text style={styles.meta}>Total across {stockSheetSummary.warehouses.length} warehouse(s)</Text>
                <StatusPill
                  label={stockSheetSummary.statusLabel}
                  tone={stockSheetSummary.statusTone}
                  hideDot
                />
              </View>

              {stockSheetSummary.warehouses.map((wh) => (
                <View key={wh.id} style={styles.warehouseCard}>
                  <View style={styles.topRow}>
                    <Text style={styles.sku}>{wh.warehouseName}</Text>
                    <StatusPill label={wh.statusLabel} tone={wh.statusTone} hideDot />
                  </View>
                  <Text style={styles.meta}>
                    On Hand: {wh.onHand} • Reserved: {wh.reserved} • Damaged: {wh.damaged} • Available:{' '}
                    {wh.available}
                  </Text>
                  {wh.lastUpdated ? (
                    <Text style={styles.meta}>Updated: {wh.lastUpdated}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          ) : (
            <EmptyState
              icon={<Warehouse size={24} color={COLORS.textMuted} />}
              title="Stock information unavailable"
              description="No live warehouse stock records exist for this variant."
            />
          )
        ) : null}
      </BottomSheet>

      {/* QR / Barcode Label BottomSheet */}
      <BottomSheet
        visible={Boolean(labelSheetCtx)}
        title={labelSheetCtx ? `Label — ${labelSheetCtx.variant.sku}` : 'QR / Barcode Label'}
        subtitle={
          labelSheetCtx
            ? `${labelSheetCtx.product.name} (${labelSheetCtx.product.code})`
            : undefined
        }
        onClose={() => setLabelSheetCtx(null)}
      >
        {labelSheetCtx ? (() => {
          const { product, variant } = labelSheetCtx;
          const colour = getVariantColour(variant) ?? '—';
          const size = getVariantSize(variant) ?? '—';
          const qrPayloadUrl = buildQrPayloadUrl(variant.qrCodeValue);
          return (
            <View style={{ gap: 12 }}>
              <View style={styles.labelPreview}>
                <Text style={styles.labelTenant}>
                  {(tenant?.name ?? 'Tenant').toUpperCase()} • {product.code}
                </Text>
                <Text style={styles.labelName}>{product.name}</Text>
                <Text style={[styles.labelSku, { color: accent }]}>SKU: {variant.sku}</Text>
                <Text style={styles.meta}>
                  {colour} • Size {size}
                </Text>
                <Text style={styles.labelPrice}>
                  {fmt(variant.sellingPrice)}  (MRP {fmt(variant.mrp ?? variant.sellingPrice)})
                </Text>

                <View style={styles.barcodeWrap}>
                  {variant.barcodeValue ? (
                    <>
                      <BarcodeGraphic value={variant.barcodeValue} />
                      <Text style={styles.barcodeMono}>{variant.barcodeValue}</Text>
                    </>
                  ) : (
                    <Text style={styles.meta}>No barcode stored for this variant.</Text>
                  )}
                </View>

                <View style={styles.qrPayloadBox}>
                  <Text style={styles.priceLabel}>QR Payload (Web Compatible)</Text>
                  <Text style={styles.qrPayloadText} selectable>
                    {qrPayloadUrl}
                  </Text>
                </View>
              </View>

              <Text style={styles.limitationNote}>
                Note: Scannable ISO QR SVG rendering, PNG image export, native printing, and label
                history require additional packages not currently installed in this project.
              </Text>

              <View style={styles.variantActions}>
                <Button
                  label="Share Label"
                  accentColor={accent}
                  icon={<Share2 size={14} color={COLORS.white} />}
                  onPress={() => handleShareLabel(product, variant)}
                />
                <Button
                  label="Open QR Lookup"
                  variant="outline"
                  icon={<QrCode size={14} color={COLORS.textPrimary} />}
                  onPress={() => {
                    setLabelSheetCtx(null);
                    router.push('/(app)/qr-scanner');
                  }}
                />
              </View>
            </View>
          );
        })() : null}
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  qrBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterGroup: { gap: 6 },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  resetChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  resetChipText: { fontSize: 11, fontWeight: '700', color: COLORS.dangerFg },
  productHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  thumbImg: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surfaceSubtle,
  },
  thumbPlaceholder: {
    width: 54,
    height: 54,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  code: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, marginTop: 2 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  brandLine: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 8 },
  desc: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 4, lineHeight: 18 },
  metaLine: { fontSize: 11, color: COLORS.textMuted, marginTop: 6, fontWeight: '600' },
  attrRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  attrChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  attrText: { fontSize: 10.5, fontWeight: '600', color: COLORS.textSecondary },
  summaryBar: {
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
  },
  summaryText: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary },
  emptyVariants: {
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
  },
  variantList: { marginTop: SPACING.sm, gap: 8 },
  variantCard: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 5,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sku: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  priceLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  price: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  mrpText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary, fontVariant: ['tabular-nums'] },
  stockRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 },
  stockText: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary },
  barcodeText: { fontSize: 11, color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  variantActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  stockTotalsGrid: { flexDirection: 'row', gap: 8 },
  stockStat: {
    flex: 1,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
  },
  stockStatLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  stockStatVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  warehouseCard: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 3,
  },
  labelPreview: {
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    gap: 3,
  },
  labelTenant: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.6 },
  labelName: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  labelSku: { fontSize: FONT_SIZE.xs, fontWeight: '700' },
  labelPrice: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  barcodeWrap: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    alignItems: 'center',
    gap: 4,
  },
  barcodeMono: { fontSize: 10.5, fontWeight: '600', color: COLORS.textSecondary, letterSpacing: 1.5 },
  qrPayloadBox: {
    marginTop: 8,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
  },
  qrPayloadText: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 2 },
  limitationNote: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16 },
});
