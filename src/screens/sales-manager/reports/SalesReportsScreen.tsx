import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Download, Lock } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import {
  buildEmployeeActivityRows,
  buildInventoryReportRows,
  computeSalesReportKpis,
  computeTargetSummaryForReport,
  executeReportCsvExport,
  formatBranchFilterLabel,
  getAuthorizedReportBranches,
  getAuthorizedReportCategories,
  getReportDateBounds,
  getTargetBasisLabel,
  isDateInReportRange,
  normalizeRecordIsoDate,
  ReportCategory,
  ReportDateRange,
  ReportTargetPeriod,
  resolveCallIsoDate,
  resolveOrderIsoDate,
} from '@/services/reports';
import {
  computeTargetAchieved,
  filterScopedSalesTargets,
  isTargetCurrentlyEffective,
} from '@/services/targets';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { TargetBasis } from '@/types/erp';
import { formatTenantCurrency } from '@/utils/currency';
import { getTodayIsoDate } from '@/utils/date';

export const SalesReportsScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, accent, can, canSeeSensitive, scopeOf, directReportIds } =
    usePermissions();

  const reportScope = scopeOf('reports');
  const canExport = can('reports', 'export');
  const showRevenue = canSeeSensitive('revenue');
  const showValuation = canSeeSensitive('costPrice');
  const canCalls = can('calls', 'view');
  const canVisits = can('visits', 'view');
  const canTasks = can('tasks', 'view');
  const canAttendance = can('attendance', 'view');

  const availableTabs = useMemo(
    () => getAuthorizedReportCategories(user, tenant),
    [user, tenant]
  );

  const [selectedTab, setSelectedTab] = useState<ReportCategory>(
    availableTabs[0]?.id ?? 'sales'
  );
  const activeTab: ReportCategory | null = availableTabs.some(
    (t) => t.id === selectedTab
  )
    ? selectedTab
    : availableTabs[0]?.id ?? null;

  const [dateRange, setDateRange] = useState<ReportDateRange>('month');
  const [branchFilter, setBranchFilter] = useState('All');
  const [targetPeriodFilter, setTargetPeriodFilter] =
    useState<ReportTargetPeriod>('Monthly');
  const [targetScopeFilter, setTargetScopeFilter] = useState<
    'all' | 'employee' | 'direct_reports' | 'store'
  >('all');
  const [targetBasisOverride, setTargetBasisOverride] =
    useState<TargetBasis | null>(null);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const exportInFlightRef = useRef(false);

  const employees = useAuthStore((s) => s.employees);
  const allOrders = useSalesStore((s) => s.orders);
  const allInvoices = useSalesStore((s) => s.invoices);
  const allTargets = useSalesStore((s) => s.targets);
  const settings = useSalesStore((s) => s.targetSettings);
  const allStock = useSalesStore((s) => s.stockBalances);
  const allCalls = useCrmStore((s) => s.calls);
  const allVisits = useCrmStore((s) => s.visits);
  const allTasks = useCrmStore((s) => s.tasks);
  const allAttendance = useCrmStore((s) => s.attendance);

  const today = useMemo(
    () => getTodayIsoDate(tenant?.timezone),
    [tenant?.timezone]
  );
  const dateBounds = useMemo(
    () => getReportDateBounds(dateRange, today),
    [dateRange, today]
  );

  const authorizedBranches = useMemo(
    () => getAuthorizedReportBranches(tenant, user, reportScope),
    [tenant, user, reportScope]
  );

  const effectiveBranchFilter = useMemo(() => {
    if (branchFilter === 'All') return 'All';
    return authorizedBranches.some((b) => b.id === branchFilter)
      ? branchFilter
      : 'All';
  }, [branchFilter, authorizedBranches]);

  const effectiveSettings = useMemo(
    () =>
      targetBasisOverride ? { ...settings, basis: targetBasisOverride } : settings,
    [settings, targetBasisOverride]
  );

  const userEmp = useMemo(
    () => employees.find((e) => e.id === user?.id),
    [employees, user?.id]
  );

  const reportingMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.reportingManagerId;
    });
    return map;
  }, [employees]);

  const storeMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.storeId;
    });
    return map;
  }, [employees]);

  const orders = useMemo(
    () =>
      filterByDataScope(
        allOrders,
        user,
        scopeOf('sales_orders') ?? reportScope,
        directReportIds
      ).filter((o) => {
        if (effectiveBranchFilter !== 'All' && o.branchId !== effectiveBranchFilter) {
          return false;
        }
        const orderDate = resolveOrderIsoDate(o, today);
        return isDateInReportRange(
          orderDate,
          dateBounds.startDate,
          dateBounds.endDate
        );
      }),
    [allOrders, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const invoices = useMemo(
    () =>
      filterByDataScope(
        allInvoices,
        user,
        scopeOf('invoices') ?? reportScope,
        directReportIds
      ).filter((inv) => {
        if (
          effectiveBranchFilter !== 'All' &&
          inv.branchId !== effectiveBranchFilter
        ) {
          return false;
        }
        const invDate = normalizeRecordIsoDate(inv.issueDate, today);
        return isDateInReportRange(
          invDate,
          dateBounds.startDate,
          dateBounds.endDate
        );
      }),
    [allInvoices, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const salesKpis = useMemo(
    () => computeSalesReportKpis(orders, invoices),
    [orders, invoices]
  );

  const calls = useMemo(
    () =>
      canCalls
        ? filterByDataScope(
            allCalls,
            user,
            scopeOf('calls') ?? reportScope,
            directReportIds
          ).filter((c) => {
            if (
              effectiveBranchFilter !== 'All' &&
              c.branchId &&
              c.branchId !== effectiveBranchFilter
            ) {
              return false;
            }
            return isDateInReportRange(
              resolveCallIsoDate(c, today),
              dateBounds.startDate,
              dateBounds.endDate
            );
          })
        : [],
    [canCalls, allCalls, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const visits = useMemo(
    () =>
      canVisits
        ? filterByDataScope(
            allVisits,
            user,
            scopeOf('visits') ?? reportScope,
            directReportIds
          ).filter((v) => {
            if (
              effectiveBranchFilter !== 'All' &&
              v.branchId !== effectiveBranchFilter
            ) {
              return false;
            }
            return isDateInReportRange(
              normalizeRecordIsoDate(v.plannedDate, today),
              dateBounds.startDate,
              dateBounds.endDate
            );
          })
        : [],
    [canVisits, allVisits, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const tasks = useMemo(
    () =>
      canTasks
        ? filterByDataScope(
            allTasks,
            user,
            scopeOf('tasks') ?? reportScope,
            directReportIds
          ).filter((t) => {
            if (
              effectiveBranchFilter !== 'All' &&
              t.branchId !== effectiveBranchFilter
            ) {
              return false;
            }
            return isDateInReportRange(
              normalizeRecordIsoDate(t.dueDate, today),
              dateBounds.startDate,
              dateBounds.endDate
            );
          })
        : [],
    [canTasks, allTasks, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const attendance = useMemo(
    () =>
      canAttendance
        ? filterByDataScope(
            allAttendance,
            user,
            scopeOf('attendance') ?? reportScope,
            directReportIds
          ).filter((a) => {
            if (
              effectiveBranchFilter !== 'All' &&
              a.branchId !== effectiveBranchFilter
            ) {
              return false;
            }
            return isDateInReportRange(
              normalizeRecordIsoDate(a.date, today),
              dateBounds.startDate,
              dateBounds.endDate
            );
          })
        : [],
    [canAttendance, allAttendance, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter, today, dateBounds]
  );

  const activityRows = useMemo(
    () =>
      buildEmployeeActivityRows({
        employees,
        calls,
        visits,
        tasks,
        user,
        scope: scopeOf('employees') ?? reportScope,
        directReportIds,
        branchFilter: effectiveBranchFilter,
      }),
    [employees, calls, visits, tasks, user, scopeOf, reportScope, directReportIds, effectiveBranchFilter]
  );

  const targetScope = scopeOf('sales_targets');
  const scopedEffectiveTargets = useMemo(() => {
    const scoped = filterScopedSalesTargets({
      targets: allTargets,
      user,
      scope: targetScope,
      directReportIds,
      userStoreId: userEmp?.storeId,
    });
    return scoped.filter(
      (t) =>
        (effectiveBranchFilter === 'All' || t.branchId === effectiveBranchFilter) &&
        isTargetCurrentlyEffective(t, today)
    );
  }, [allTargets, user, targetScope, directReportIds, userEmp?.storeId, effectiveBranchFilter, today]);

  const filteredTargets = useMemo(
    () =>
      scopedEffectiveTargets.filter(
        (t) =>
          (targetPeriodFilter === 'All' || t.periodType === targetPeriodFilter) &&
          (targetScopeFilter === 'all' || t.entityType === targetScopeFilter)
      ),
    [scopedEffectiveTargets, targetPeriodFilter, targetScopeFilter]
  );

  const targetSummary = useMemo(
    () =>
      computeTargetSummaryForReport({
        targets: scopedEffectiveTargets,
        filteredRows: filteredTargets,
        settings: effectiveSettings,
        periodFilter: targetPeriodFilter,
        scopeFilter: targetScopeFilter,
        reportingMap,
        storeMap,
        today,
      }),
    [
      scopedEffectiveTargets,
      filteredTargets,
      effectiveSettings,
      targetPeriodFilter,
      targetScopeFilter,
      reportingMap,
      storeMap,
      today,
    ]
  );

  const allowedTargetScopes = useMemo(() => {
    const opts: Array<{ id: 'all' | 'employee' | 'direct_reports' | 'store'; label: string }> = [
      { id: 'all', label: targetScope === 'company' ? 'Company' : 'All Permitted' },
      { id: 'employee', label: 'Employee' },
    ];
    if (
      user?.roleCategory === 'company_super_admin' ||
      targetScope === 'company' ||
      targetScope === 'branch' ||
      targetScope === 'direct_reports'
    ) {
      opts.push({ id: 'direct_reports', label: 'Direct Reports' });
    }
    if (
      user?.roleCategory === 'company_super_admin' ||
      targetScope === 'company' ||
      targetScope === 'branch' ||
      targetScope === 'store'
    ) {
      opts.push({ id: 'store', label: 'Store' });
    }
    return opts;
  }, [user?.roleCategory, targetScope]);

  const inventoryRows = useMemo(
    () =>
      buildInventoryReportRows({
        balances: allStock,
        warehouses: WAREHOUSES,
        user,
        reportScope: scopeOf('inventory') ?? reportScope,
        branchFilter: effectiveBranchFilter,
      }),
    [allStock, user, scopeOf, reportScope, effectiveBranchFilter]
  );

  const displayedInventory = useMemo(
    () => (lowStockOnly ? inventoryRows.filter((r) => r.isLowStock) : inventoryRows),
    [inventoryRows, lowStockOnly]
  );

  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const handleResetFilters = () => {
    setDateRange('month');
    setBranchFilter('All');
    setTargetPeriodFilter('Monthly');
    setTargetScopeFilter('all');
    setLowStockOnly(false);
  };

  const handleExportCsv = async () => {
    const result = await executeReportCsvExport({
      canExport,
      isExporting: isExporting || exportInFlightRef.current,
      activeTab,
      dateRange,
      orders,
      activityRows,
      targets: filteredTargets,
      inventoryRows: displayedInventory,
      settings: effectiveSettings,
      showRevenue,
      showValuation,
      showCalls: canCalls,
      showVisits: canVisits,
      showTasks: canTasks,
      showAttendance: canAttendance,
      attendance,
      today,
      share: (payload) => Share.share(payload),
      onStart: () => {
        exportInFlightRef.current = true;
        setIsExporting(true);
      },
      onEnd: () => {
        exportInFlightRef.current = false;
        setIsExporting(false);
      },
    });
    if (result.status === 'empty') {
      Alert.alert('Nothing to Export', result.message);
    } else if (result.status === 'error') {
      Alert.alert('Export Failed', result.message);
    }
  };

  const renderTargetSummaryCards = (
    labelPrefix: string,
    summary: { totalTarget: number; totalAchieved: number }
  ) => {
    const remaining = Math.max(0, summary.totalTarget - summary.totalAchieved);
    const pct =
      summary.totalTarget > 0
        ? Math.round((summary.totalAchieved / summary.totalTarget) * 100)
        : 0;
    return (
      <View style={styles.kpiSection}>
        <Text style={styles.kpiSectionTitle}>{labelPrefix}</Text>
        <View style={styles.kpiRow}>
          <StatCard
            label="Total Target"
            value={showRevenue ? fmt(summary.totalTarget) : 'Restricted'}
          />
          <StatCard
            label="Achieved"
            value={showRevenue ? fmt(summary.totalAchieved) : 'Restricted'}
            subtitle={getTargetBasisLabel(effectiveSettings.basis)}
          />
        </View>
        <View style={styles.kpiRow}>
          <StatCard
            label="Remaining"
            value={showRevenue ? fmt(remaining) : 'Restricted'}
          />
          <StatCard label="Overall Achievement" value={`${pct}%`} />
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Sales Reports"
        subtitle={`Scoped to "${reportScope ?? 'own'}" access`}
        showBack
        rightAction={
          <View style={styles.headerActions}>
            {canExport && activeTab ? (
              <Button
                label={isExporting ? '...' : 'CSV'}
                size="sm"
                variant="outline"
                disabled={isExporting}
                icon={<Download size={13} color={COLORS.textPrimary} />}
                onPress={handleExportCsv}
              />
            ) : null}
            <Button
              label="Analytics"
              size="sm"
              variant="outline"
              onPress={() => router.push('/(app)/analytics')}
            />
          </View>
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {!canExport ? (
          <View style={styles.statusRow}>
            <StatusPill label="Export Restricted" tone="locked" />
          </View>
        ) : null}

        {availableTabs.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Lock size={22} color={COLORS.danger} />}
              title="No Report Categories Authorized"
              description="Your role does not currently permit any report category under workspace security policies."
            />
          </Card>
        ) : (
          <>
            {/* Period Filter Group */}
            <View style={styles.filterGroup}>
              <Text style={styles.filterLabel}>
                Period ({dateBounds.startDate} → {dateBounds.endDate})
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {([
                  ['7d', 'Last 7 Days'],
                  ['month', 'This Month'],
                  ['qtd', 'Quarter to Date'],
                ] as Array<[ReportDateRange, string]>).map(([k, label]) => {
                  const selected = dateRange === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setDateRange(k)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Filter period ${label}`}
                      style={[
                        styles.smallChip,
                        selected && {
                          backgroundColor: COLORS.textPrimary,
                          borderColor: COLORS.textPrimary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.smallChipText,
                          selected && { color: COLORS.white },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Branch Filter Group */}
            {authorizedBranches.length > 0 ? (
              <View style={styles.filterGroup}>
                <Text style={styles.filterLabel}>Branch</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                >
                  <Pressable
                    onPress={() => setBranchFilter('All')}
                    accessibilityRole="button"
                    accessibilityState={{ selected: effectiveBranchFilter === 'All' }}
                    accessibilityLabel="Filter All Permitted Branches"
                    style={[
                      styles.smallChip,
                      effectiveBranchFilter === 'All' && {
                        backgroundColor: accent,
                        borderColor: accent,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.smallChipText,
                        effectiveBranchFilter === 'All' && { color: COLORS.white },
                      ]}
                    >
                      All Permitted Branches
                    </Text>
                  </Pressable>
                  {authorizedBranches.map((br) => {
                    const selected = effectiveBranchFilter === br.id;
                    const label = formatBranchFilterLabel(br);
                    return (
                      <Pressable
                        key={br.id}
                        onPress={() => setBranchFilter(br.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Filter branch ${label}`}
                        style={[
                          styles.smallChip,
                          selected && { backgroundColor: accent, borderColor: accent },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            selected && { color: COLORS.white },
                          ]}
                          numberOfLines={1}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* Report Category Tabs */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {availableTabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => setSelectedTab(t.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Report category ${t.label}`}
                    style={[
                      styles.chip,
                      active && { backgroundColor: accent, borderColor: accent },
                    ]}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Sales Reports Tab */}
            {activeTab === 'sales' ? (
              <View style={styles.sectionStack}>
                <View style={styles.kpiRow}>
                  <StatCard
                    label="Orders Value"
                    value={showRevenue ? fmt(salesKpis.ordersValue) : 'Restricted'}
                    subtitle={`${salesKpis.orderCount} orders`}
                  />
                  <StatCard
                    label="Confirmed Orders"
                    value={salesKpis.confirmedOrdersCount}
                    subtitle="Excl. Draft & Cancelled"
                  />
                </View>
                <StatCard
                  label="Invoiced Value"
                  value={showRevenue ? fmt(salesKpis.invoicedValue) : 'Restricted'}
                  subtitle={`${invoices.length} invoices in period`}
                />
                <Card>
                  <CardHeader
                    title="Orders Summary"
                    subtitle={`${orders.length} orders • ${dateBounds.startDate} to ${dateBounds.endDate}`}
                  />
                  {orders.length === 0 ? (
                    <EmptyState
                      title="No orders in selected period"
                      description="Try changing the period or branch filter."
                      action={
                        <Button
                          label="Reset Filters"
                          variant="outline"
                          size="sm"
                          onPress={handleResetFilters}
                        />
                      }
                    />
                  ) : (
                    orders.map((o) => (
                      <View key={o.id} style={styles.row}>
                        <View style={styles.rowMain}>
                          <Text style={styles.rowTitle}>
                            {o.orderNumber} • {o.customerName}
                          </Text>
                          <View style={styles.orderMetaRow}>
                            <Text style={styles.meta}>
                              {o.ownerName} • {resolveOrderIsoDate(o, today) ?? '—'}
                            </Text>
                            <StatusPill
                              label={o.status}
                              tone={mapStatusToTone(o.status)}
                              hideDot
                            />
                          </View>
                        </View>
                        <Text style={styles.val}>
                          {showRevenue ? fmt(o.grandTotal) : '—'}
                        </Text>
                      </View>
                    ))
                  )}
                </Card>
              </View>
            ) : null}

            {/* Employee & Activity Tab */}
            {activeTab === 'employee' ? (
              <View style={styles.sectionStack}>
                <View style={styles.kpiRow}>
                  {canAttendance ? (
                    <StatCard
                      label="Attendance Records"
                      value={attendance.length}
                    />
                  ) : null}
                  {canCalls ? (
                    <StatCard label="Logged Calls" value={calls.length} />
                  ) : null}
                </View>
                <View style={styles.kpiRow}>
                  {canVisits ? (
                    <StatCard label="Field Visits" value={visits.length} />
                  ) : null}
                  {canTasks ? (
                    <StatCard
                      label="Task Completion"
                      value={`${tasks.filter((t) => t.status === 'Completed').length}/${tasks.length}`}
                    />
                  ) : null}
                </View>

                <Card>
                  <CardHeader
                    title="Employee Activity Breakdown"
                    subtitle={`${activityRows.length} employees • ${dateBounds.label}`}
                  />
                  {activityRows.length === 0 ? (
                    <EmptyState
                      title="No employee activity found"
                      description="No permitted employees match the selected branch filter."
                      action={
                        <Button
                          label="Reset Filters"
                          variant="outline"
                          size="sm"
                          onPress={handleResetFilters}
                        />
                      }
                    />
                  ) : (
                    activityRows.map((emp) => (
                      <View key={emp.employeeId} style={styles.activityCardRow}>
                        <Text style={styles.rowTitle}>{emp.name}</Text>
                        <Text style={styles.meta}>{emp.designation}</Text>
                        <View style={styles.metricsLine}>
                          {canCalls ? (
                            <Text style={styles.metricItem}>Calls: {emp.calls}</Text>
                          ) : null}
                          {canVisits ? (
                            <Text style={styles.metricItem}>Visits: {emp.visits}</Text>
                          ) : null}
                          {canTasks ? (
                            <Text style={styles.metricItem}>
                              Tasks Done: {emp.completedTasks}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    ))
                  )}
                </Card>
              </View>
            ) : null}

            {/* Target Reports Tab */}
            {activeTab === 'targets' ? (
              <View style={styles.sectionStack}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                >
                  {(['All', 'Monthly', 'Daily'] as const).map((p) => {
                    const selected = targetPeriodFilter === p;
                    return (
                      <Pressable
                        key={p}
                        onPress={() => setTargetPeriodFilter(p)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Target period ${p}`}
                        style={[
                          styles.smallChip,
                          selected && { backgroundColor: accent, borderColor: accent },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            selected && { color: COLORS.white },
                          ]}
                        >
                          {p}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {allowedTargetScopes.map((sc) => {
                    const selected = targetScopeFilter === sc.id;
                    return (
                      <Pressable
                        key={sc.id}
                        onPress={() => setTargetScopeFilter(sc.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Target scope ${sc.label}`}
                        style={[
                          styles.smallChip,
                          selected && {
                            backgroundColor: COLORS.textPrimary,
                            borderColor: COLORS.textPrimary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            selected && { color: COLORS.white },
                          ]}
                        >
                          {sc.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                >
                  {([
                    ['confirmed_orders', 'Confirmed Orders'],
                    ['invoiced_value', 'Invoiced Value'],
                    ['collected_payments', 'Collected Payments'],
                  ] as Array<[TargetBasis, string]>).map(([b, lbl]) => {
                    const active = effectiveSettings.basis === b;
                    return (
                      <Pressable
                        key={b}
                        onPress={() => setTargetBasisOverride(b)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Achievement basis ${lbl}`}
                        style={[
                          styles.smallChip,
                          active && {
                            backgroundColor: COLORS.info,
                            borderColor: COLORS.info,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            active && { color: COLORS.white },
                          ]}
                        >
                          {lbl}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {targetSummary.mode === 'split' ? (
                  <>
                    {renderTargetSummaryCards('Monthly Rollup', targetSummary.monthly)}
                    {renderTargetSummaryCards('Daily Rollup', targetSummary.daily)}
                  </>
                ) : (
                  renderTargetSummaryCards(
                    `${targetPeriodFilter} Rollup`,
                    targetSummary.summary
                  )
                )}

                <Card>
                  <CardHeader
                    title="Effective Targets"
                    subtitle={`${filteredTargets.length} active approved target(s)`}
                  />
                  {filteredTargets.length === 0 ? (
                    <EmptyState
                      title="No effective targets found"
                      description="Adjust period, scope, or branch filters to view approved targets."
                      action={
                        <Button
                          label="Reset Filters"
                          variant="outline"
                          size="sm"
                          onPress={handleResetFilters}
                        />
                      }
                    />
                  ) : (
                    filteredTargets.map((t) => {
                      const ach = computeTargetAchieved(t, effectiveSettings);
                      const rem = Math.max(0, t.targetAmount - ach);
                      const pct =
                        t.targetAmount > 0
                          ? Math.round((ach / t.targetAmount) * 100)
                          : 0;
                      const scopeLabel =
                        t.entityType === 'direct_reports'
                          ? 'Direct Reports'
                          : t.entityType === 'store'
                          ? 'Store'
                          : 'Employee';
                      return (
                        <View key={t.id} style={styles.targetRow}>
                          <View style={styles.targetTopRow}>
                            <View style={styles.rowMain}>
                              <Text style={styles.rowTitle}>{t.entityName}</Text>
                              <Text style={styles.meta}>
                                {t.periodType} • {t.periodLabel}
                              </Text>
                            </View>
                            <View style={styles.badgeGroup}>
                              <StatusPill label={scopeLabel} tone="neutral" hideDot />
                              <StatusPill
                                label={t.status ?? 'Approved'}
                                tone="success"
                                hideDot
                              />
                            </View>
                          </View>
                          <View style={styles.metricsLine}>
                            <Text style={styles.metricItem}>
                              Goal: {showRevenue ? fmt(t.targetAmount) : 'Restricted'}
                            </Text>
                            <Text style={styles.metricItem}>
                              Ach: {showRevenue ? fmt(ach) : 'Restricted'}
                            </Text>
                            <Text style={styles.metricItem}>
                              Rem: {showRevenue ? fmt(rem) : 'Restricted'}
                            </Text>
                            <Text style={styles.metricItemStrong}>{pct}%</Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </Card>
              </View>
            ) : null}

            {/* Inventory Reports Tab */}
            {activeTab === 'inventory' ? (
              <View style={styles.sectionStack}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                >
                  <Pressable
                    onPress={() => setLowStockOnly(false)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !lowStockOnly }}
                    accessibilityLabel={`Show All Stock, ${inventoryRows.length} items`}
                    style={[
                      styles.smallChip,
                      !lowStockOnly && {
                        backgroundColor: accent,
                        borderColor: accent,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.smallChipText,
                        !lowStockOnly && { color: COLORS.white },
                      ]}
                    >
                      All Stock ({inventoryRows.length})
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setLowStockOnly(true)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: lowStockOnly }}
                    accessibilityLabel="Show Low Stock Only"
                    style={[
                      styles.smallChip,
                      lowStockOnly && {
                        backgroundColor: COLORS.warning,
                        borderColor: COLORS.warning,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.smallChipText,
                        lowStockOnly && { color: COLORS.white },
                      ]}
                    >
                      Low Stock Only (
                      {inventoryRows.filter((r) => r.isLowStock).length})
                    </Text>
                  </Pressable>
                </ScrollView>

                <Card>
                  <CardHeader
                    title={lowStockOnly ? 'Low Stock Watchlist' : 'Inventory Stock Report'}
                    subtitle={`${displayedInventory.length} SKU balance(s) in scope`}
                  />
                  {displayedInventory.length === 0 ? (
                    <EmptyState
                      title={
                        lowStockOnly ? 'No low-stock SKUs' : 'No stock records in scope'
                      }
                      description={
                        lowStockOnly
                          ? 'All scoped SKUs are at or above their reorder level.'
                          : 'No warehouse stock balances match the selected branch.'
                      }
                      action={
                        lowStockOnly ? (
                          <Button
                            label="Show All Stock"
                            variant="outline"
                            size="sm"
                            onPress={() => setLowStockOnly(false)}
                          />
                        ) : undefined
                      }
                    />
                  ) : (
                    displayedInventory.map((r) => (
                      <View key={r.balance.id} style={styles.targetRow}>
                        <View style={styles.targetTopRow}>
                          <View style={styles.rowMain}>
                            <Text style={styles.rowTitle}>
                              {r.balance.sku} • {r.balance.productName}
                            </Text>
                            <Text style={styles.meta}>
                              {r.warehouseName} • Reorder {r.balance.reorderLevel}
                            </Text>
                          </View>
                          <StatusPill label={r.statusLabel} tone={r.statusTone} />
                        </View>
                        <View style={styles.metricsLine}>
                          <Text style={styles.metricItem}>
                            On-Hand: {r.balance.onHand}
                          </Text>
                          <Text style={styles.metricItem}>
                            Res: {r.balance.reserved}
                          </Text>
                          <Text style={styles.metricItem}>
                            Dmg: {r.balance.damaged}
                          </Text>
                          <Text style={styles.metricItemStrong}>
                            Avail: {r.available}
                          </Text>
                          {showValuation ? (
                            <Text style={styles.metricItemStrong}>
                              Val: {fmt(r.valuation)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    ))
                  )}
                </Card>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  headerActions: { flexDirection: 'row', gap: 6 },
  statusRow: { flexDirection: 'row', justifyContent: 'flex-start' },
  filterGroup: { gap: 4 },
  filterLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  sectionStack: { gap: SPACING.md },
  kpiSection: { gap: SPACING.sm },
  kpiSectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  kpiRow: { flexDirection: 'row', gap: SPACING.md },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  rowMain: { flex: 1, gap: 2 },
  orderMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  rowTitle: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  val: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  activityCardRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: 3,
  },
  targetRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: 6,
  },
  targetTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  badgeGroup: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  metricsLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
  },
  metricItem: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  metricItemStrong: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
});
