import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActivityBarChart } from '@/components/charts/ActivityBarChart';
import { OrdersVsQuotesChart } from '@/components/charts/OrdersVsQuotesChart';
import { RevenueVsCollectionsChart } from '@/components/charts/RevenueVsCollectionsChart';
import { TargetComparisonChart } from '@/components/charts/TargetComparisonChart';
import { AppHeader } from '@/components/layout/AppHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatCard } from '@/components/ui/StatCard';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import {
  buildBranchOrderBreakdown,
  buildBranchPerformanceRows,
  buildMonthlySalesAnalytics,
  buildOperationalActivityMetrics,
  buildWarehouseStockDistribution,
  canShowSalesAnalyticsCharts,
  computeQuoteWinRate,
  computeSalesTrendSummary,
  filterScopedLedgerEntriesForAnalytics,
  getAuthorizedAnalyticsBranches,
  toggleChartSelection,
} from '@/services/analytics';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import { getTodayIsoDate } from '@/utils/date';

export const SalesAnalyticsScreen: React.FC = () => {
  const { user, tenant, accent, accentSoft, can, scopeOf, directReportIds } =
    usePermissions();

  const trendSeed = useSalesStore((s) => s.salesTrend);
  const allQuotations = useSalesStore((s) => s.quotations);
  const allOrders = useSalesStore((s) => s.orders);
  const allInvoices = useSalesStore((s) => s.invoices);
  const allLedgerEntries = useSalesStore((s) => s.ledgerEntries);
  const stockBalances = useSalesStore((s) => s.stockBalances);

  const allLeads = useCrmStore((s) => s.leads);
  const allCustomers = useCrmStore((s) => s.customers);
  const allTasks = useCrmStore((s) => s.tasks);
  const allCalls = useCrmStore((s) => s.calls);
  const allVisits = useCrmStore((s) => s.visits);
  const employees = useAuthStore((s) => s.employees);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(null);

  const analyticsScope = scopeOf('analytics');
  const showSalesCharts = canShowSalesAnalyticsCharts(user);
  const canInventory = can('inventory', 'view');
  const fmt = (amount: number) => formatTenantCurrency(tenant, amount);
  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);

  const authorizedBranches = useMemo(
    () => getAuthorizedAnalyticsBranches(tenant, user, analyticsScope),
    [tenant, user, analyticsScope]
  );

  const quotations = useMemo(
    () =>
      filterByDataScope(
        allQuotations,
        user,
        scopeOf('quotations') ?? analyticsScope,
        directReportIds
      ),
    [allQuotations, user, scopeOf, analyticsScope, directReportIds]
  );
  const orders = useMemo(
    () =>
      filterByDataScope(
        allOrders,
        user,
        scopeOf('sales_orders') ?? analyticsScope,
        directReportIds
      ),
    [allOrders, user, scopeOf, analyticsScope, directReportIds]
  );
  const invoices = useMemo(
    () =>
      filterByDataScope(
        allInvoices,
        user,
        scopeOf('invoices') ?? analyticsScope,
        directReportIds
      ),
    [allInvoices, user, scopeOf, analyticsScope, directReportIds]
  );
  const leads = useMemo(
    () =>
      filterByDataScope(
        allLeads,
        user,
        scopeOf('leads') ?? analyticsScope,
        directReportIds
      ),
    [allLeads, user, scopeOf, analyticsScope, directReportIds]
  );
  const scopedCustomers = useMemo(
    () =>
      filterByDataScope(
        allCustomers,
        user,
        scopeOf('customer_ledger') ?? scopeOf('invoices') ?? analyticsScope,
        directReportIds
      ),
    [allCustomers, user, scopeOf, analyticsScope, directReportIds]
  );
  const allowedCustomerIds = useMemo(
    () => new Set(scopedCustomers.map((c) => c.id)),
    [scopedCustomers]
  );
  const scopedLedgerEntries = useMemo(
    () => filterScopedLedgerEntriesForAnalytics(allLedgerEntries, allowedCustomerIds),
    [allLedgerEntries, allowedCustomerIds]
  );

  const monthlyAnalytics = useMemo(
    () =>
      buildMonthlySalesAnalytics({
        trend: trendSeed,
        invoices,
        ledgerEntries: scopedLedgerEntries,
        orders,
        quotations,
        today,
      }),
    [trendSeed, invoices, scopedLedgerEntries, orders, quotations, today]
  );

  const trendSummary = useMemo(
    () => computeSalesTrendSummary(monthlyAnalytics.points),
    [monthlyAnalytics.points]
  );

  const quoteWinRate = useMemo(
    () => computeQuoteWinRate(quotations, leads),
    [quotations, leads]
  );

  const branchPerformance = useMemo(
    () => buildBranchPerformanceRows(authorizedBranches),
    [authorizedBranches]
  );

  const branchOrderRows = useMemo(
    () => buildBranchOrderBreakdown(authorizedBranches, orders),
    [authorizedBranches, orders]
  );

  const activityMetrics = useMemo(
    () =>
      buildOperationalActivityMetrics({
        tasks: allTasks,
        calls: allCalls,
        visits: allVisits,
        employees,
        user,
        tenant,
        directReportIds,
        analyticsScope,
        getScope: (m) => scopeOf(m),
      }),
    [
      allTasks,
      allCalls,
      allVisits,
      employees,
      user,
      tenant,
      directReportIds,
      analyticsScope,
      scopeOf,
    ]
  );

  const warehouseStats = useMemo(
    () =>
      buildWarehouseStockDistribution({
        warehouses: WAREHOUSES,
        balances: stockBalances,
        user,
        inventoryScope: scopeOf('inventory'),
        tenant,
      }),
    [stockBalances, user, scopeOf, tenant]
  );

  const maxWhUnits = useMemo(
    () =>
      Math.max(
        1,
        ...warehouseStats.flatMap((w) => [Math.max(0, w.available), Math.max(0, w.reserved)])
      ),
    [warehouseStats]
  );

  const momDeltaTone =
    trendSummary.momDirection === 'up'
      ? 'positive'
      : trendSummary.momDirection === 'down'
      ? 'danger'
      : 'neutral';

  const tenantBadge = tenant?.id ? tenant.id.toUpperCase() : null;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Sales Analytics"
        subtitle="Pipeline, revenue, activity & stock insights"
        showBack
        rightAction={
          tenantBadge ? <StatusPill label={tenantBadge} tone="accent" hideDot /> : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Top KPIs */}
        <View style={styles.grid}>
          {showSalesCharts ? (
            <StatCard
              label="6-Month Sales Volume"
              value={
                monthlyAnalytics.dataSource === 'empty'
                  ? '—'
                  : fmt(trendSummary.totalRevenue)
              }
              delta={trendSummary.momLabel ?? undefined}
              deltaTone={momDeltaTone}
              subtitle={
                trendSummary.collectionRatePct !== null
                  ? `Collection rate: ${trendSummary.collectionRatePct}%`
                  : undefined
              }
              accentSoft={accentSoft}
            />
          ) : null}
          <StatCard
            label="Quote Win Rate"
            value={quoteWinRate.eligibleCount > 0 ? `${quoteWinRate.winRatePct}%` : '—'}
            delta={`${quoteWinRate.acceptedCount}/${quoteWinRate.eligibleCount} Accepted`}
            deltaTone="neutral"
            subtitle={`${quoteWinRate.convertedLeads}/${quoteWinRate.totalLeads} leads converted`}
            accentSoft={accentSoft}
          />
        </View>

        {/* Revenue vs Collections (gated by showSalesCharts) */}
        {showSalesCharts ? (
          <Card>
            <CardHeader
              title={`Revenue vs Collections (${tenant?.currency ?? 'INR'})`}
              subtitle={monthlyAnalytics.sourceLabel}
            />
            <RevenueVsCollectionsChart
              data={monthlyAnalytics.points}
              accentColor={accent}
              accentSoftColor={accentSoft}
              formatCurrency={fmt}
              showValues={showSalesCharts}
            />
          </Card>
        ) : null}

        {/* Orders vs Quotations */}
        <Card>
          <CardHeader
            title="Orders vs Quotations"
            subtitle={
              monthlyAnalytics.dataSource === 'live'
                ? 'Live monthly order & quote counts'
                : 'Monthly orders vs quote volume (prototype trend)'
            }
          />
          <OrdersVsQuotesChart data={monthlyAnalytics.points} accentColor={accent} />
        </Card>

        {/* Branch Revenue vs Target (gated by showSalesCharts) */}
        {showSalesCharts ? (
          <Card style={styles.cardGap}>
            <CardHeader
              title="Branch Revenue vs Target"
              subtitle="Monthly performance baseline per authorized branch"
            />
            {branchPerformance.length === 0 ? (
              <EmptyState
                title="No authorized branches"
                description="Branch performance will appear when branch access is assigned."
              />
            ) : (
              <TargetComparisonChart
                rows={branchPerformance.map((b) => ({
                  id: b.id,
                  owner: b.label,
                  target: b.target,
                  achieved: b.revenue,
                  remaining: b.remaining,
                  pct: b.achievementPct,
                }))}
                formatCurrency={fmt}
                accentColor={accent}
                showRemainingDetail
              />
            )}
          </Card>
        ) : null}

        {/* Branch Order Breakdown */}
        <Card>
          <CardHeader
            title="Branch Order Breakdown"
            subtitle="Active orders (excl. Draft & Cancelled) in authorized territory"
          />
          {branchOrderRows.length === 0 ? (
            <EmptyState
              title="No authorized branch orders"
              description="Orders for your permitted branches will appear here."
            />
          ) : (
            branchOrderRows.map((b) => (
              <View key={b.id} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.period} numberOfLines={1}>
                    {b.code ? `${b.code} • ${b.name}` : b.name}
                  </Text>
                  <Text style={styles.meta}>{b.count} order(s)</Text>
                </View>
                <Text style={styles.val}>
                  {showSalesCharts ? fmt(b.total) : '—'}
                </Text>
              </View>
            ))
          )}
        </Card>

        {/* Operational Activity Volume */}
        {activityMetrics.length > 0 ? (
          <Card>
            <CardHeader
              title="Operational Activity Volume"
              subtitle="Permission-scoped tasks, calls, visits & active staff"
            />
            <ActivityBarChart items={activityMetrics} barColor={accent} />
          </Card>
        ) : null}

        {/* Warehouse Stock Distribution (gated by inventory:view) */}
        {canInventory ? (
          <Card style={styles.cardGap}>
            <CardHeader
              title="Warehouse Stock Distribution"
              subtitle="Available (on-hand − reserved − damaged) vs reserved units"
            />
            {warehouseStats.length === 0 ? (
              <EmptyState
                title="No warehouses in scope"
                description="Authorized branch warehouses will appear here."
              />
            ) : (
              <>
                <View style={styles.legendRow}>
                  <View style={styles.legendItem}>
                    <View style={[styles.swatch, { backgroundColor: COLORS.success }]} />
                    <Text style={styles.legendText}>Available</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.swatch, { backgroundColor: COLORS.info }]} />
                    <Text style={styles.legendText}>Reserved</Text>
                  </View>
                </View>
                {warehouseStats.map((w) => {
                  const availPct =
                    w.available > 0
                      ? Math.max(3, Math.round((w.available / maxWhUnits) * 100))
                      : 0;
                  const resPct =
                    w.reserved > 0
                      ? Math.max(3, Math.round((w.reserved / maxWhUnits) * 100))
                      : 0;
                  const isSel = selectedWarehouseId === w.id;
                  return (
                    <Pressable
                      key={w.id}
                      onPress={() =>
                        setSelectedWarehouseId((prev) => toggleChartSelection(prev, w.id))
                      }
                      style={[
                        styles.whBlock,
                        isSel && styles.whBlockSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSel }}
                      accessibilityLabel={`${w.name} (${w.code}): On-hand ${w.onHand}, Reserved ${w.reserved}, Damaged ${w.damaged}, Available ${w.available}`}
                    >
                      <View style={styles.whHeader}>
                        <Text style={styles.period} numberOfLines={1}>
                          {w.code} • {w.name}
                        </Text>
                        <Text style={styles.meta}>{w.utilizationPct}% reserved</Text>
                      </View>
                      <View style={styles.barPair}>
                        <View style={styles.barRow}>
                          <View style={styles.track}>
                            <View
                              style={[
                                styles.fill,
                                { width: `${availPct}%`, backgroundColor: COLORS.success },
                              ]}
                            />
                          </View>
                          <Text
                            style={[
                              styles.barCount,
                              w.available < 0 && { color: COLORS.dangerFg },
                            ]}
                          >
                            {w.available}
                          </Text>
                        </View>
                        <View style={styles.barRow}>
                          <View style={styles.track}>
                            <View
                              style={[
                                styles.fill,
                                { width: `${resPct}%`, backgroundColor: COLORS.info },
                              ]}
                            />
                          </View>
                          <Text style={styles.barCount}>{w.reserved}</Text>
                        </View>
                      </View>
                      {isSel ? (
                        <View style={styles.whDetail}>
                          <Text style={styles.whDetailTitle}>
                            {w.code} • {w.name} ({w.utilizationPct}% reserved)
                          </Text>
                          <Text style={styles.whDetailText}>
                            On-Hand: {w.onHand} • Reserved: {w.reserved} • Damaged: {w.damaged} • Available: {w.available}
                          </Text>
                        </View>
                      ) : (
                        <Text style={styles.meta}>
                          On-Hand: {w.onHand} • Reserved: {w.reserved} • Damaged: {w.damaged} • Available: {w.available}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </>
            )}
          </Card>
        ) : null}

        {/* Monthly Breakdown */}
        <Card>
          <CardHeader
            title="Monthly Breakdown"
            subtitle={
              showSalesCharts
                ? 'Orders, quotes, revenue & collections'
                : 'Orders & quotations'
            }
          />
          {monthlyAnalytics.points.length === 0 ? (
            <EmptyState
              title="No monthly records"
              description="Monthly breakdown will appear once trend history exists."
            />
          ) : (
            monthlyAnalytics.points.map((pt) => (
              <View key={pt.period} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.period}>{pt.period}</Text>
                  <Text style={styles.meta}>
                    {pt.orders} orders • {pt.quotations} quotes
                  </Text>
                </View>
                {showSalesCharts ? (
                  <View style={styles.rightStack}>
                    <Text style={styles.val}>{fmt(pt.revenue)}</Text>
                    <Text style={styles.colMeta}>Col: {fmt(pt.collections)}</Text>
                  </View>
                ) : (
                  <Text style={styles.meta}>Restricted</Text>
                )}
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 36 },
  grid: { flexDirection: 'row', gap: SPACING.md },
  cardGap: { gap: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  rowMain: { flex: 1, gap: 2 },
  period: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  meta: { fontSize: 11, color: COLORS.textMuted },
  val: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  rightStack: { alignItems: 'flex-end', gap: 2 },
  colMeta: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.successFg,
    fontVariant: ['tabular-nums'],
  },
  legendRow: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  whBlock: {
    gap: 6,
    paddingTop: 10,
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderRadius: RADIUS.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  whBlockSelected: {
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  whDetail: {
    padding: 8,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 2,
  },
  whDetailTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  whDetailText: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  whHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  barPair: { gap: 5 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  track: {
    flex: 1,
    height: 8,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: RADIUS.full },
  barCount: {
    width: 44,
    textAlign: 'right',
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
});
