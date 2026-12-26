import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileText, Plus, Search } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { matchesQuotationSearch } from '@/services/quotations';
import { getPermittedWarehousesForActor } from '@/services/salesOrders';
import { useAuthStore } from '@/store/useAuthStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import { QuotationStatus } from '@/types/erp';

const FILTERS: Array<'All' | QuotationStatus | 'Pending Approval'> = [
  'All',
  'Pending Approval',
  'Draft',
  'Sent',
  'Accepted',
  'Rejected',
  'Expired',
];

export const QuotationsScreen: React.FC<{ title?: string; showBack?: boolean }> = ({
  title = 'Quotations',
  showBack = true,
}) => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, accent, can } = usePermissions();
  const qScope = scopeOf('quotations');
  const hasTeamScope =
    qScope === 'direct_reports' || qScope === 'branch' || qScope === 'company';
  const employees = useAuthStore((s) => s.employees);
  const allQuotes = useSalesStore((s) => s.quotations);
  const allOrders = useSalesStore((s) => s.orders);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'All' | QuotationStatus | 'Pending Approval'>('All');
  const [ownerFilter, setOwnerFilter] = useState('All');
  const [warehouseFilter, setWarehouseFilter] = useState('All');

  const activeTenantId = tenant?.id ?? null;
  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setQuery('');
      setFilter('All');
      setOwnerFilter('All');
      setWarehouseFilter('All');
    }
  }, [activeTenantId]);

  const scoped = useMemo(
    () => filterByDataScope(allQuotes, user, qScope, directReportIds),
    [allQuotes, user, qScope, directReportIds]
  );

  const scopedWarehouseIds = useMemo(
    () => new Set(scoped.map((qt) => qt.warehouseId).filter(Boolean)),
    [scoped]
  );

  const warehouseOptions = useMemo(
    () =>
      getPermittedWarehousesForActor(
        tenant,
        user,
        qScope,
        WAREHOUSES,
        scopedWarehouseIds
      ),
    [tenant, user, qScope, scopedWarehouseIds]
  );

  const orderNumberById = useMemo(() => {
    const map: Record<string, string> = {};
    allOrders.forEach((o) => {
      map[o.id] = o.orderNumber;
    });
    return map;
  }, [allOrders]);

  const ownerOptions = useMemo(
    () =>
      employees.filter(
        (e) =>
          (!tenant || e.tenantId === tenant.id) &&
          (e.id === user?.id || directReportIds.includes(e.id))
      ),
    [employees, tenant, user, directReportIds]
  );

  const baseFiltered = useMemo(
    () =>
      scoped.filter((qt) => {
        if (ownerFilter !== 'All' && qt.ownerId !== ownerFilter) return false;
        if (warehouseFilter !== 'All' && qt.warehouseId !== warehouseFilter) return false;
        return matchesQuotationSearch(qt, query);
      }),
    [scoped, query, ownerFilter, warehouseFilter]
  );

  const filtered = useMemo(() => {
    return baseFiltered.filter((qt) => {
      if (
        filter === 'Pending Approval' &&
        (qt.status !== 'Draft' || qt.approvalStatus !== 'Pending' || Boolean(qt.convertedOrderId))
      ) {
        return false;
      }
      if (filter !== 'All' && filter !== 'Pending Approval' && qt.status !== filter) return false;
      return true;
    });
  }, [baseFiltered, filter]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: baseFiltered.length, 'Pending Approval': 0 };
    baseFiltered.forEach((qt) => {
      counts[qt.status] = (counts[qt.status] ?? 0) + 1;
      if (qt.status === 'Draft' && qt.approvalStatus === 'Pending' && !qt.convertedOrderId) {
        counts['Pending Approval'] += 1;
      }
    });
    return counts;
  }, [baseFiltered]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    filter !== 'All' ||
    ownerFilter !== 'All' ||
    warehouseFilter !== 'All';
  const resetFilters = () => {
    setQuery('');
    setFilter('All');
    setOwnerFilter('All');
    setWarehouseFilter('All');
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={title}
        subtitle={hasTeamScope ? 'Team quotes & discount approvals' : 'My customer quotations'}
        showBack={showBack}
        rightAction={
          can('quotations', 'create') ? (
            <Button
              label="New"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={() => router.push('/(app)/quotations/create')}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        <Input
          placeholder="Search quote #, customer, owner, warehouse, SKU..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => {
            const active = filter === f;
            const chipLabel = `${f} (${statusCounts[f] ?? 0})`;
            return (
              <Pressable
                key={f}
                onPress={() => setFilter(f)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>{chipLabel}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {warehouseOptions.length > 0 ? (
          <View style={styles.filterGroup}>
            <Text style={styles.filterLabel}>WAREHOUSE</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              <Pressable
                onPress={() => setWarehouseFilter('All')}
                style={[
                  styles.smallChip,
                  warehouseFilter === 'All' && {
                    backgroundColor: COLORS.textPrimary,
                    borderColor: COLORS.textPrimary,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.smallChipText,
                    warehouseFilter === 'All' && { color: COLORS.white },
                  ]}
                >
                  All Warehouses
                </Text>
              </Pressable>
              {warehouseOptions.map((wh) => {
                const active = warehouseFilter === wh.id;
                return (
                  <Pressable
                    key={wh.id}
                    onPress={() => setWarehouseFilter(wh.id)}
                    style={[
                      styles.smallChip,
                      active && { backgroundColor: accent, borderColor: accent },
                    ]}
                  >
                    <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                      {wh.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {hasTeamScope && ownerOptions.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable
              onPress={() => setOwnerFilter('All')}
              style={[
                styles.smallChip,
                ownerFilter === 'All' && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
              ]}
            >
              <Text style={[styles.smallChipText, ownerFilter === 'All' && { color: COLORS.white }]}>All Reps</Text>
            </Pressable>
            {ownerOptions.map((emp) => {
              const active = ownerFilter === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setOwnerFilter(emp.id)}
                  style={[styles.smallChip, active && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {emp.name.split(' ')[0]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<FileText size={24} color={COLORS.textMuted} />}
              title="No quotations found"
              description={
                hasActiveFilters
                  ? 'No quotations match your current search or filters.'
                  : 'Create a quote from the garments catalogue.'
              }
              action={
                hasActiveFilters ? (
                  <Button label="Reset Filters" size="sm" variant="outline" onPress={resetFilters} />
                ) : undefined
              }
            />
          </Card>
        ) : (
          filtered.map((q) => {
            const skuSummary = q.lines.map((l) => `${l.quantity}× ${l.sku}`).join(', ');
            const linkedOrderNumber = q.convertedOrderId ? orderNumberById[q.convertedOrderId] : undefined;
            return (
              <Pressable key={q.id} onPress={() => router.push(`/(app)/quotations/${q.id}`)}>
                <Card>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.code}>{q.quoteNumber} • {q.ownerName}</Text>
                      <Text style={styles.name}>{q.customerName}</Text>
                    </View>
                    <StatusPill label={q.status} tone={mapStatusToTone(q.status)} />
                  </View>

                  {skuSummary ? (
                    <Text style={styles.skuText} numberOfLines={2}>
                      {skuSummary}
                    </Text>
                  ) : null}

                  <View style={styles.bottomRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.meta}>
                        {q.lines.length} item(s) • Valid until {q.validUntil}
                        {q.warehouseName ? ` • ${q.warehouseName}` : ''}
                      </Text>
                      <View style={styles.badgeRow}>
                        {q.approvalStatus === 'Pending' ? (
                          <StatusPill label="Discount Approval Pending" tone="warning" />
                        ) : q.approvalStatus === 'Approved' ? (
                          <StatusPill label="Discount Approved" tone="success" hideDot />
                        ) : q.approvalStatus === 'Rejected' ? (
                          <StatusPill label="Discount Rejected" tone="danger" hideDot />
                        ) : null}
                        {q.convertedOrderId ? (
                          <StatusPill
                            label={linkedOrderNumber ? `Converted • ${linkedOrderNumber}` : 'Converted'}
                            tone="success"
                            hideDot
                          />
                        ) : null}
                      </View>
                    </View>
                    <Text style={styles.amount}>{formatTenantCurrency(tenant, q.grandTotal)}</Text>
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
    paddingHorizontal: 14,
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
  code: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  skuText: { fontSize: 12, color: COLORS.textSecondary, marginTop: 6 },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  meta: { fontSize: 11, color: COLORS.textMuted },
  amount: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
});
