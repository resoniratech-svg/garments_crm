import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  Boxes,
  ClipboardCheck,
  Eye,
  Lock,
  Package,
  Search,
  Wallet,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { StockBalanceRecord } from '@/types/erp';
import { computeAvailableStock } from '@/utils/catalogue';
import { formatTenantCurrency } from '@/utils/currency';
import {
  computeInventoryKpis,
  filterInventoryBalances,
  getInventoryLocationOptions,
  getInventoryStockStatus,
  joinBalanceProductVariant,
  scopeInventoryByBranch,
} from '@/utils/inventory';

const StockThumb: React.FC<{ imageUrl?: string; name: string }> = ({ imageUrl, name }) => {
  const [failed, setFailed] = useState(false);
  if (!imageUrl || failed) {
    return (
      <View style={styles.thumbPlaceholder}>
        <Package size={18} color={COLORS.textMuted} />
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

export const InventoryScreen: React.FC = () => {
  const { user, tenant, scopeOf, canSeeSensitive, accent, accentSoft } = usePermissions();
  const activeTenantId = tenant?.id ?? '';
  const allBalances = useSalesStore((s) => s.stockBalances);
  const products = useSalesStore((s) => s.products);

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'low_stock'>('all');
  const [locationId, setLocationId] = useState('all');
  const [detailBalance, setDetailBalance] = useState<StockBalanceRecord | null>(null);

  // Reset tenant-specific filters, tab, and close Stock Details BottomSheet ONLY when tenant changes
  const prevTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current === activeTenantId) return;
    prevTenantIdRef.current = activeTenantId;
    setQuery('');
    setTab('all');
    setLocationId('all');
    setDetailBalance(null);
  }, [activeTenantId]);

  const showValuation = canSeeSensitive('costPrice');
  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const scoped = useMemo(
    () => scopeInventoryByBranch(allBalances, user, scopeOf('inventory'), WAREHOUSES),
    [allBalances, user, scopeOf]
  );

  // KPIs computed across ALL scoped balances (independent of search/location filters)
  const kpis = useMemo(() => computeInventoryKpis(scoped), [scoped]);

  const locationOptions = useMemo(() => getInventoryLocationOptions(scoped), [scoped]);

  const filtered = useMemo(
    () =>
      filterInventoryBalances(scoped, products, {
        query,
        tab,
        locationId,
      }),
    [scoped, products, query, tab, locationId]
  );

  const hasActiveFilters = Boolean(query.trim() || locationId !== 'all');
  const resetFilters = () => {
    setQuery('');
    setLocationId('all');
  };

  const detailJoined = useMemo(
    () => (detailBalance ? joinBalanceProductVariant(detailBalance, products) : null),
    [detailBalance, products]
  );

  return (
    <View style={styles.root}>
      <AppHeader
        title="Inventory Stock"
        subtitle={`${kpis.totalRecords} stock record${kpis.totalRecords === 1 ? '' : 's'} • Read-only branch stock`}
        showBack
      />
      <ScrollView contentContainerStyle={styles.body}>
        {/* 2x2 Responsive KPI Grid (+ optional permission-gated Valuation) */}
        <View style={styles.kpiRow}>
          <StatCard
            label="Total On-Hand"
            value={kpis.totalOnHand.toLocaleString()}
            subtitle={`${kpis.totalDamaged} damaged`}
            icon={<Boxes size={15} color={accent} />}
            accentSoft={accentSoft}
          />
          <StatCard
            label="Available to Allocate"
            value={kpis.totalAvailable.toLocaleString()}
            subtitle="On-Hand - Reserved - Damaged"
            deltaTone="positive"
            icon={<ClipboardCheck size={15} color={COLORS.successFg} />}
            accentSoft={COLORS.successSoft}
          />
        </View>
        <View style={styles.kpiRow}>
          <StatCard
            label="Reserved for Orders"
            value={kpis.totalReserved.toLocaleString()}
            subtitle="Locked from double allocation"
            deltaTone="neutral"
            icon={<Lock size={15} color={COLORS.infoFg} />}
            accentSoft={COLORS.infoSoft}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter by Low-Stock Alerts"
            onPress={() => setTab('low_stock')}
            style={{ flex: 1 }}
          >
            <StatCard
              label="Low-Stock Alerts"
              value={kpis.lowStockCount}
              delta={kpis.lowStockCount > 0 ? 'Action Needed' : 'Healthy'}
              deltaTone={kpis.lowStockCount > 0 ? 'danger' : 'positive'}
              subtitle="Below reorder level • Tap"
              icon={<AlertTriangle size={15} color={COLORS.dangerFg} />}
              accentSoft={COLORS.dangerSoft}
            />
          </Pressable>
        </View>
        {showValuation ? (
          <StatCard
            label="Stock Cost Valuation"
            value={fmt(kpis.totalValuation)}
            delta="Cost Basis"
            deltaTone="positive"
            subtitle="Authorized users only"
            icon={<Wallet size={15} color={COLORS.successFg} />}
            accentSoft={COLORS.successSoft}
          />
        ) : null}

        {/* Segmented Tabs matching Web labels & counts */}
        <View style={styles.tabRow}>
          <Pressable
            onPress={() => setTab('all')}
            style={[styles.tabBtn, tab === 'all' && { backgroundColor: accent }]}
          >
            <Text style={[styles.tabText, tab === 'all' && { color: COLORS.white }]} numberOfLines={1}>
              All Stock Balances ({kpis.totalRecords})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('low_stock')}
            style={[styles.tabBtn, tab === 'low_stock' && { backgroundColor: COLORS.dangerFg }]}
          >
            <Text
              style={[styles.tabText, tab === 'low_stock' && { color: COLORS.white }]}
              numberOfLines={1}
            >
              Low-Stock Alerts ({kpis.lowStockCount})
            </Text>
          </Pressable>
        </View>

        {/* Search */}
        <Input
          placeholder="Search SKU, product, model code, colour, size, or location..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Always-visible Location Filter (keyed by warehouseId) */}
        <View style={styles.filterGroup}>
          <Text style={styles.filterLabel}>Location</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Pressable
              onPress={() => setLocationId('all')}
              style={[
                styles.chip,
                locationId === 'all' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.chipText, locationId === 'all' && { color: COLORS.white }]}>
                All Locations
              </Text>
            </Pressable>
            {locationOptions.map((loc) => {
              const active = locationId === loc.id;
              return (
                <Pressable
                  key={loc.id}
                  onPress={() => setLocationId(loc.id)}
                  style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {loc.label}
                  </Text>
                </Pressable>
              );
            })}
            {hasActiveFilters ? (
              <Pressable onPress={resetFilters} style={styles.resetChip}>
                <Text style={styles.resetChipText}>Reset Filters</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>

        {/* Stock Balance Cards */}
        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Boxes size={24} color={COLORS.textMuted} />}
              title="No stock records in view"
              description={
                hasActiveFilters
                  ? 'No stock records match your current search or location filter.'
                  : 'Try a different tab or check back once stock is recorded.'
              }
              action={
                hasActiveFilters ? (
                  <Button
                    label="Reset Filters"
                    size="sm"
                    variant="outline"
                    onPress={resetFilters}
                  />
                ) : undefined
              }
            />
          </Card>
        ) : (
          filtered.map((b) => {
            const available = computeAvailableStock(b);
            const status = getInventoryStockStatus(available, b.reorderLevel);
            const joined = joinBalanceProductVariant(b, products);

            return (
              <Card key={b.id}>
                <View style={styles.topRow}>
                  <StockThumb imageUrl={joined.imageUrl} name={b.productName} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name}>{b.productName}</Text>
                    <Text style={styles.sku}>
                      {joined.productCode ? `${joined.productCode} • ` : ''}
                      {b.sku}
                    </Text>
                    <Text style={styles.meta}>
                      {joined.colour ?? '—'} / {joined.size ?? '—'} • {b.warehouseName}
                    </Text>
                  </View>
                  <StatusPill label={status.label} tone={status.tone} hideDot />
                </View>

                <Text style={styles.reorderMeta}>Reorder Level: {b.reorderLevel}</Text>

                <View style={styles.grid}>
                  <View style={styles.cell}>
                    <Text style={styles.cellLabel}>On Hand</Text>
                    <Text style={styles.cellValue}>{b.onHand}</Text>
                  </View>
                  <View style={styles.cell}>
                    <Text style={styles.cellLabel}>Reserved</Text>
                    <Text style={styles.cellValue}>{b.reserved}</Text>
                  </View>
                  <View style={styles.cell}>
                    <Text style={styles.cellLabel}>Damaged</Text>
                    <Text style={styles.cellValue}>{b.damaged}</Text>
                  </View>
                  <View
                    style={[
                      styles.cell,
                      {
                        backgroundColor:
                          status.tone === 'danger'
                            ? COLORS.dangerSoft
                            : status.tone === 'warning'
                              ? COLORS.warningSoft
                              : COLORS.successSoft,
                      },
                    ]}
                  >
                    <Text style={styles.cellLabel}>Available</Text>
                    <Text
                      style={[
                        styles.cellValue,
                        {
                          color:
                            status.tone === 'danger'
                              ? COLORS.dangerFg
                              : status.tone === 'warning'
                                ? COLORS.warningFg
                                : COLORS.successFg,
                        },
                      ]}
                    >
                      {available}
                    </Text>
                  </View>
                </View>

                {showValuation ? (
                  <Text style={styles.valuationText}>
                    Valuation: {fmt(b.onHand * b.costPrice)}
                  </Text>
                ) : null}

                <View style={styles.cardFooter}>
                  <Button
                    label="View Details"
                    size="sm"
                    variant="outline"
                    icon={<Eye size={13} color={COLORS.textPrimary} />}
                    onPress={() => setDetailBalance(b)}
                  />
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Read-Only Stock Details BottomSheet */}
      <BottomSheet
        visible={Boolean(detailBalance)}
        title="Stock Details"
        subtitle={detailBalance?.productName}
        onClose={() => setDetailBalance(null)}
      >
        {detailBalance && detailJoined ? (() => {
          const avail = computeAvailableStock(detailBalance);
          const status = getInventoryStockStatus(avail, detailBalance.reorderLevel);
          return (
            <View style={{ gap: 12 }}>
              <View style={styles.detailHeader}>
                <StockThumb imageUrl={detailJoined.imageUrl} name={detailBalance.productName} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name}>{detailBalance.productName}</Text>
                  <Text style={styles.sku}>
                    Model: {detailJoined.productCode ?? '—'} • SKU: {detailBalance.sku}
                  </Text>
                  <Text style={styles.meta}>
                    Colour: {detailJoined.colour ?? '—'} • Size: {detailJoined.size ?? '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.detailMetaBox}>
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Status</Text>
                  <StatusPill label={status.detailLabel} tone={status.tone} hideDot />
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailKey}>Warehouse</Text>
                  <Text style={styles.detailVal}>{detailBalance.warehouseName}</Text>
                </View>
                {detailBalance.unit ? (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailKey}>Unit</Text>
                    <Text style={styles.detailVal}>{detailBalance.unit}</Text>
                  </View>
                ) : null}
                {detailBalance.lastUpdated ? (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailKey}>Last Updated</Text>
                    <Text style={styles.detailVal}>{detailBalance.lastUpdated}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.grid}>
                <View style={styles.cell}>
                  <Text style={styles.cellLabel}>On Hand</Text>
                  <Text style={styles.cellValue}>{detailBalance.onHand}</Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.cellLabel}>Reserved</Text>
                  <Text style={[styles.cellValue, { color: COLORS.infoFg }]}>
                    {detailBalance.reserved}
                  </Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.cellLabel}>Damaged</Text>
                  <Text style={[styles.cellValue, { color: COLORS.dangerFg }]}>
                    {detailBalance.damaged}
                  </Text>
                </View>
                <View
                  style={[
                    styles.cell,
                    {
                      backgroundColor:
                        status.tone === 'danger'
                          ? COLORS.dangerSoft
                          : status.tone === 'warning'
                            ? COLORS.warningSoft
                            : COLORS.successSoft,
                    },
                  ]}
                >
                  <Text style={styles.cellLabel}>Available</Text>
                  <Text
                    style={[
                      styles.cellValue,
                      {
                        color:
                          status.tone === 'danger'
                            ? COLORS.dangerFg
                            : status.tone === 'warning'
                              ? COLORS.warningFg
                              : COLORS.successFg,
                      },
                    ]}
                  >
                    {avail}
                  </Text>
                </View>
              </View>

              <View style={styles.reorderBox}>
                <Text style={styles.sku}>Reorder Level: {detailBalance.reorderLevel}</Text>
                <Text style={styles.meta}>
                  Alert triggers when Available &lt; Reorder Level
                </Text>
              </View>

              {showValuation ? (
                <View style={styles.detailMetaBox}>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailKey}>
                      Stock Cost Valuation ({detailBalance.onHand} × {fmt(detailBalance.costPrice)})
                    </Text>
                    <Text style={styles.detailVal}>
                      {fmt(detailBalance.onHand * detailBalance.costPrice)}
                    </Text>
                  </View>
                </View>
              ) : null}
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
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.lg,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: RADIUS.md,
    alignItems: 'center',
  },
  tabText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  filterGroup: { gap: 6 },
  filterLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  resetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  resetChipText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.dangerFg },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  thumbImg: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surfaceSubtle,
  },
  thumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sku: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600', marginTop: 1 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  reorderMeta: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, marginTop: 8 },
  grid: { flexDirection: 'row', gap: 8, marginTop: SPACING.sm },
  cell: {
    flex: 1,
    padding: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
  },
  cellLabel: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  cellValue: {
    fontSize: FONT_SIZE.md,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  valuationText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, marginTop: 8 },
  cardFooter: { marginTop: 10, flexDirection: 'row', justifyContent: 'flex-end' },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailMetaBox: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 6,
  },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  detailKey: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, flexShrink: 1 },
  detailVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, textAlign: 'right' },
  reorderBox: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    gap: 2,
  },
});
