import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Building2,
  ClipboardCheck,
  FileText,
  Plus,
  Target,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { OrdersVsQuotesChart } from '@/components/charts/OrdersVsQuotesChart';
import { TargetProgressBar } from '@/components/charts/TargetProgressBar';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { useCrmStore } from '@/store/useCrmStore';
import { computeAchieved, useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import { getCurrentMonthLabel } from '@/utils/date';

export const SalesManagerDashboard: React.FC = () => {
  const router = useRouter();
  const { user, tenant, accent, accentSoft, canSeeSensitive, scopeOf, directReportIds, can, hasCapability } = usePermissions();
  const allCustomers = useCrmStore((s) => s.customers);
  const allTargets = useSalesStore((s) => s.targets);
  const targetSettings = useSalesStore((s) => s.targetSettings);
  const allQuotations = useSalesStore((s) => s.quotations);
  const allOrders = useSalesStore((s) => s.orders);
  const salesTrend = useSalesStore((s) => s.salesTrend);

  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const quotations = useMemo(
    () => filterByDataScope(allQuotations, user, scopeOf('quotations'), directReportIds),
    [allQuotations, user, scopeOf, directReportIds]
  );
  const orders = useMemo(
    () => filterByDataScope(allOrders, user, scopeOf('sales_orders'), directReportIds),
    [allOrders, user, scopeOf, directReportIds]
  );
  const targets = useMemo(() => {
    const allowedOwners = new Set([user?.id, ...directReportIds]);
    return allTargets.filter(
      (t) =>
        (t.entityType === 'direct_reports' && t.entityId === user?.id) ||
        (t.entityType === 'employee' && allowedOwners.has(t.entityId))
    );
  }, [allTargets, user?.id, directReportIds]);

  if (!user) return null;

  const fmt = (amt: number) => formatTenantCurrency(tenant, amt);
  const showRevenue = canSeeSensitive('revenue');

  const teamTargetRec = targets.find(
    (t) => t.entityType === 'direct_reports' && t.entityId === user.id
  );
  const teamTarget = teamTargetRec?.targetAmount ?? 0;
  const teamAchieved = teamTargetRec ? computeAchieved(teamTargetRec, targetSettings) : 0;
  const teamPct = Math.round((teamAchieved / Math.max(1, teamTarget)) * 100);

  const openQuotes = quotations.filter((q) => q.status === 'Draft' || q.status === 'Sent').length;
  const acceptedQuotes = quotations.filter((q) => q.status === 'Accepted').length;
  const winRate = Math.round(
    (acceptedQuotes / Math.max(1, quotations.length)) * 100
  );

  const canApproveOrders = can('sales_orders', 'approve');
  const canApproveQuotes = can('quotations', 'approve');
  const canOpenApprovals = hasCapability('approveTransactions') || canApproveOrders || canApproveQuotes;
  const pendingOrderApprovals = canApproveOrders
    ? orders.filter((o) => o.status === 'Pending Approval').length
    : 0;
  const pendingQuoteApprovals = canApproveQuotes
    ? quotations.filter((q) => q.approvalStatus === 'Pending').length
    : 0;
  const totalPendingApprovals = pendingOrderApprovals + pendingQuoteApprovals;

  const repTargets = targets.filter((t) => t.entityType === 'employee');
  const currentMonth = getCurrentMonthLabel();
  const newCustomersThisMonth = customers.filter((c) =>
    c.createdAt.startsWith(currentMonth)
  ).length;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Dashboard"
        subtitle={`${tenant?.name} • Sales Manager`}
        rightAction={
          <Button
            label="Quote"
            size="sm"
            icon={<Plus size={14} color={COLORS.white} />}
            accentColor={accent}
            onPress={() => router.push('/(app)/quotations/create')}
          />
        }
      />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.greetingRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heading}>Sales Overview</Text>
            <Text style={styles.subheading}>
              Overview of your business performance and direct reports.
            </Text>
          </View>
        </View>

        {/* 4 KPI Stat Cards mirroring web TenantDashboardPage Sales Manager section */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiRow}>
            <StatCard
              label="Direct Reports Target Achievement"
              value={showRevenue ? fmt(teamAchieved) : `${teamPct}%`}
              delta={`${teamPct}% of Target`}
              deltaTone="positive"
              subtitle={`Target: ${showRevenue ? fmt(teamTarget) : 'Restricted'}`}
              icon={<Target size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/sales-targets')}
            />
            <StatCard
              label="Open Territory Quotations"
              value={openQuotes}
              delta={`${winRate}% Win Rate`}
              deltaTone="positive"
              subtitle="Quotations excluded from achieved sales"
              icon={<FileText size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/quotations')}
            />
          </View>
          <View style={styles.kpiRow}>
            {canOpenApprovals ? (
              <StatCard
                label="Pending Order & Quote Approvals"
                value={totalPendingApprovals}
                delta="Direct Reports Queue"
                deltaTone={totalPendingApprovals > 0 ? 'warning' : 'neutral'}
                subtitle="Requires manager sign-off"
                icon={<ClipboardCheck size={16} color={accent} />}
                accentSoft={accentSoft}
                onPress={() => router.push('/(app)/approvals')}
              />
            ) : null}
            <StatCard
              label="Active Accounts in Territory"
              value={customers.length}
              delta={newCustomersThisMonth > 0 ? `+${newCustomersThisMonth} This Month` : 'Active Scope'}
              deltaTone={newCustomersThisMonth > 0 ? 'positive' : 'neutral'}
              subtitle="Assigned commercial customers"
              icon={<Building2 size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/customers')}
            />
          </View>
        </View>

        {/* Orders vs Quotations Pipeline Chart */}
        <Card>
          <CardHeader
            title="Direct Reports Orders vs Quotations Pipeline"
            subtitle="Confirmed sales orders compared against quotation volume"
          />
          <OrdersVsQuotesChart data={salesTrend} accentColor={accent} />
        </Card>

        {/* Direct Reports Leaderboard */}
        <Card>
          <CardHeader
            title="Direct Reports Leaderboard"
            subtitle="Confirmed order achievement vs monthly target"
            right={
              <Button
                label="Targets"
                size="sm"
                variant="ghost"
                onPress={() => router.push('/(app)/sales-targets')}
              />
            }
          />
          <View style={{ gap: 16 }}>
            {repTargets.map((rep) => {
              const achieved = computeAchieved(rep, targetSettings);
              const pct = Math.round((achieved / Math.max(1, rep.targetAmount)) * 100);
              return (
                <TargetProgressBar
                  key={rep.id}
                  label={rep.entityName}
                  sublabel={rep.periodLabel}
                  rightText={showRevenue ? `${fmt(achieved)} (${pct}%)` : `${pct}%`}
                  percent={pct}
                  color={accent}
                />
              );
            })}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: 32 },
  greetingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.textHeading },
  subheading: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, marginTop: 2 },
  kpiGrid: { gap: SPACING.md },
  kpiRow: { flexDirection: 'row', alignItems: 'stretch', gap: SPACING.md },
});
