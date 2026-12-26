import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ClipboardList, Plus, RotateCcw, Search } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { getPermittedWarehousesForActor } from '@/services/salesOrders';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { SalesOrderStatus } from '@/types/erp';
import { formatTenantCurrency } from '@/utils/currency';

const STATUS_FILTERS: Array<'All' | SalesOrderStatus> = [
  'All',
  'Draft',
  'Pending Approval',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Dispatched',
  'Completed',
  'Cancelled',
];

export const SalesOrdersScreen: React.FC<{ title?: string }> = ({ title = 'Sales Orders' }) => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, accent, isManager, can } = usePermissions();
  const allOrders = useSalesStore((s) => s.orders);
  const salesTenantId = useSalesStore((s) => s.tenantId);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | SalesOrderStatus>('All');
  const [warehouseFilter, setWarehouseFilter] = useState('All');

  const activeTenantId = tenant?.id ?? null;
  const isSalesHydratedForTenant = Boolean(activeTenantId && salesTenantId === activeTenantId);
  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setQuery('');
      setStatusFilter('All');
      setWarehouseFilter('All');
    }
  }, [activeTenantId]);

  const scoped = useMemo(
    () =>
      isSalesHydratedForTenant
        ? filterByDataScope(allOrders, user, scopeOf('sales_orders'), directReportIds)
        : [],
    [isSalesHydratedForTenant, allOrders, user, scopeOf, directReportIds]
  );

  const tenantWarehouses = useMemo(() => {
    const scopedIds = new Set(scoped.map((o) => o.warehouseId));
    return getPermittedWarehousesForActor(
      tenant,
      user,
      scopeOf('sales_orders'),
      WAREHOUSES,
      scopedIds
    );
  }, [tenant, user, scopeOf, scoped]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: scoped.length };
    for (const o of scoped) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
    }
    return counts;
  }, [scoped]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((o) => {
      if (statusFilter !== 'All' && o.status !== statusFilter) return false;
      if (warehouseFilter !== 'All' && o.warehouseId !== warehouseFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (o.quotationNumber ?? '').toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.ownerName.toLowerCase().includes(q) ||
        o.lines.some(
          (l) =>
            l.sku.toLowerCase().includes(q) ||
            l.productName.toLowerCase().includes(q)
        )
      );
    });
  }, [scoped, query, statusFilter, warehouseFilter]);

  const hasActiveFilters = query.trim() !== '' || statusFilter !== 'All' || warehouseFilter !== 'All';

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('All');
    setWarehouseFilter('All');
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={title}
        subtitle={`${scoped.length} Order${scoped.length === 1 ? '' : 's'} • ${isManager ? 'Team orders & approvals' : 'My sales orders'}`}
        showBack
        rightAction={
          can('sales_orders', 'create') ? (
            <Button
              label="Direct"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={() => router.push('/(app)/sales-orders/create')}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        <Input
          placeholder="Search order, quote #, customer, owner, SKU..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            const count = statusCounts[st] ?? 0;
            return (
              <Pressable
                key={st}
                accessibilityRole="button"
                accessibilityLabel={`Filter by status ${st}, ${count} orders`}
                accessibilityState={{ selected: active }}
                onPress={() => setStatusFilter(st)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {st} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {tenantWarehouses.length > 0 ? (
          <View style={styles.filterGroup}>
            <Text style={styles.filterLabel}>WAREHOUSE</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Filter by all warehouses"
                accessibilityState={{ selected: warehouseFilter === 'All' }}
                onPress={() => setWarehouseFilter('All')}
                style={[
                  styles.smallChip,
                  warehouseFilter === 'All' && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                ]}
              >
                <Text style={[styles.smallChipText, warehouseFilter === 'All' && { color: COLORS.white }]}>
                  All Warehouses
                </Text>
              </Pressable>
              {tenantWarehouses.map((w) => (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter by warehouse ${w.name}`}
                  accessibilityState={{ selected: warehouseFilter === w.id }}
                  onPress={() => setWarehouseFilter(w.id)}
                  style={[
                    styles.smallChip,
                    warehouseFilter === w.id && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.smallChipText, warehouseFilter === w.id && { color: COLORS.white }]}>
                    {w.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<ClipboardList size={24} color={COLORS.textMuted} />}
              title="No sales orders found"
              description={
                hasActiveFilters
                  ? 'Try adjusting or resetting your active filters.'
                  : 'Convert an accepted quotation or create a direct order.'
              }
              action={
                hasActiveFilters ? (
                  <Button
                    label="Reset Filters"
                    size="sm"
                    variant="outline"
                    icon={<RotateCcw size={13} color={COLORS.textPrimary} />}
                    onPress={resetFilters}
                  />
                ) : undefined
              }
            />
          </Card>
        ) : (
          filtered.map((o) => {
            const skuSummary = o.lines.map((l) => `${l.quantity}× ${l.sku}`).join(', ');
            return (
              <Pressable key={o.id} onPress={() => router.push(`/(app)/sales-orders/${o.id}`)}>
                <Card>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.code}>
                        {o.orderNumber} • {o.source}
                      </Text>
                      <Text style={styles.name}>{o.customerName}</Text>
                      {o.quotationNumber ? (
                        <Text style={styles.quoteRef}>From {o.quotationNumber}</Text>
                      ) : null}
                      <Text style={styles.meta}>
                        {o.ownerName} • {o.warehouseName} • Delivery {o.deliveryDate}
                      </Text>
                      {skuSummary ? (
                        <Text style={styles.skuLine} numberOfLines={1}>
                          {o.lines.length} item{o.lines.length === 1 ? '' : 's'}: {skuSummary}
                        </Text>
                      ) : null}
                    </View>
                    <StatusPill label={o.status} tone={mapStatusToTone(o.status)} />
                  </View>

                  <View style={styles.bottomRow}>
                    <View style={styles.pillsRow}>
                      <StatusPill
                        label={o.stockReserved ? 'Stock Reserved' : 'Not Reserved'}
                        tone={o.stockReserved ? 'info' : 'neutral'}
                        hideDot
                      />
                      {o.invoicedId ? (
                        <StatusPill label="Invoiced" tone="success" hideDot />
                      ) : null}
                    </View>
                    <Text style={styles.amount}>{formatTenantCurrency(tenant, o.grandTotal)}</Text>
                  </View>
                </Card>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  filterGroup: { gap: 4 },
  filterLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    letterSpacing: 0.6,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  code: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  quoteRef: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600', marginTop: 1 },
  meta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  skuLine: { fontSize: 11, color: COLORS.textMuted, marginTop: 3 },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  pillsRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  amount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
});
