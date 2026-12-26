import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowUpRight,
  Building2,
  CheckSquare,
  FileText,
  Plus,
  Target,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { ShiftBanner } from '@/components/layout/ShiftBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { useCrmStore } from '@/store/useCrmStore';
import { computeAchieved, useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';
import { deriveTaskStatus, getTodayIsoDate } from '@/utils/date';

export const SalesExecutiveDashboard: React.FC = () => {
  const router = useRouter();
  const { user, tenant, accent, accentSoft, scopeOf } = usePermissions();
  const customers = useCrmStore((s) => s.customers);
  const tasks = useCrmStore((s) => s.tasks);
  const targets = useSalesStore((s) => s.targets);
  const targetSettings = useSalesStore((s) => s.targetSettings);
  const quotations = useSalesStore((s) => s.quotations);

  if (!user) return null;

  const fmt = (amt: number) => formatTenantCurrency(tenant, amt);

  const myTargetRec = targets.find(
    (t) => t.entityType === 'employee' && t.entityId === user.id && t.periodType === 'Monthly'
  );
  const myTarget = myTargetRec?.targetAmount ?? 0;
  const myAchieved = myTargetRec ? computeAchieved(myTargetRec, targetSettings) : 0;
  const myPct = Math.round((myAchieved / Math.max(1, myTarget)) * 100);

  const myCustomers = filterByDataScope(customers, user, scopeOf('customers'));
  const myQuotes = filterByDataScope(quotations, user, scopeOf('quotations'));
  const activeQuotes = myQuotes.filter((q) => q.status === 'Draft' || q.status === 'Sent').length;
  const today = getTodayIsoDate();
  const myTasks = filterByDataScope(tasks, user, scopeOf('tasks')).map((t) => ({
    ...t,
    status: deriveTaskStatus(t, today),
  }));
  const openTasks = myTasks.filter((t) => t.status !== 'Completed');
  const highPriorityCount = openTasks.filter((t) => t.priority === 'High').length;

  const previewTasks = [...myTasks].sort((a, b) => {
    const rank = (s: string) => (s === 'Overdue' ? 0 : s === 'In Progress' ? 1 : s === 'Pending' ? 2 : 3);
    return rank(a.status) - rank(b.status) || a.dueDate.localeCompare(b.dueDate);
  });

  const quickActions = [
    {
      label: 'Record Check-In / Attendance',
      desc: 'Log shift start with location consent notice',
      route: '/(app)/attendance',
    },
    {
      label: 'Log Customer Call',
      desc: 'User-entered call outcome & follow-up reminder',
      route: '/(app)/calls',
    },
    {
      label: 'Schedule Field Visit',
      desc: 'Plan customer site visit & capture remarks',
      route: '/(app)/visits',
    },
    {
      label: 'Create Customer Quotation',
      desc: 'Check stock availability & send quote',
      route: '/(app)/quotations/create',
    },
  ];

  return (
    <View style={styles.root}>
      <AppHeader
        title="Dashboard"
        subtitle={`${tenant?.name} • Sales Executive`}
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
        <ShiftBanner />

        <View>
          <Text style={styles.heading}>My Day</Text>
          <Text style={styles.subheading}>
            Overview of your monthly target, accounts, and daily field work.
          </Text>
        </View>

        {/* 4 KPI Stat Cards mirroring web TenantDashboardPage Sales Executive section */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiRow}>
            <StatCard
              label="My Monthly Target"
              value={fmt(myAchieved)}
              delta={`${myPct}% Achieved`}
              deltaTone="positive"
              subtitle={`Goal: ${fmt(myTarget)}`}
              icon={<Target size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/sales-targets')}
            />
            <StatCard
              label="Assigned Customers"
              value={myCustomers.length}
              delta="Own Scope"
              deltaTone="neutral"
              subtitle="Active commercial customers"
              icon={<Building2 size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/customers')}
            />
          </View>
          <View style={styles.kpiRow}>
            <StatCard
              label="My Quotations"
              value={myQuotes.length}
              delta={`${activeQuotes} Active`}
              deltaTone="neutral"
              subtitle="Convert accepted quotes to orders"
              icon={<FileText size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/quotations')}
            />
            <StatCard
              label="My Tasks"
              value={openTasks.length}
              delta={`${highPriorityCount} High Priority`}
              deltaTone={highPriorityCount > 0 ? 'warning' : 'neutral'}
              subtitle="Assigned to you"
              icon={<CheckSquare size={16} color={accent} />}
              accentSoft={accentSoft}
              onPress={() => router.push('/(app)/tasks')}
            />
          </View>
        </View>

        {/* Assigned Tasks & Follow-ups */}
        <Card>
          <CardHeader
            title="My Assigned Tasks & Customer Follow-ups"
            subtitle="Scoped strictly to your personal assignments"
            right={
              <Button
                label="All tasks"
                size="sm"
                variant="ghost"
                onPress={() => router.push('/(app)/tasks')}
              />
            }
          />
          <View style={{ gap: 10 }}>
            {previewTasks.slice(0, 4).map((t) => (
              <Pressable
                key={t.id}
                onPress={() => router.push('/(app)/tasks')}
                style={styles.taskRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.taskTitle}>{t.title}</Text>
                  <Text style={styles.taskMeta}>
                    {t.customerName ? `${t.customerName} • ` : ''}Due {t.dueDate} {t.dueTime}
                  </Text>
                </View>
                <StatusPill label={t.status} tone={mapStatusToTone(t.status)} />
              </Pressable>
            ))}
          </View>
        </Card>

        {/* Quick Field Actions */}
        <Card>
          <CardHeader
            title="Quick Field Actions"
            subtitle="Start common daily workflows"
          />
          <View style={{ gap: 10 }}>
            {quickActions.map((act) => (
              <Pressable
                key={act.label}
                onPress={() => router.push(act.route as any)}
                style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.8 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.actionLabel}>{act.label}</Text>
                  <Text style={styles.actionDesc}>{act.desc}</Text>
                </View>
                <ArrowUpRight size={18} color={accent} />
              </Pressable>
            ))}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: 32 },
  heading: { fontSize: FONT_SIZE.xl, fontWeight: '800', color: COLORS.textHeading },
  subheading: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted, marginTop: 2 },
  kpiGrid: { gap: SPACING.md },
  kpiRow: { flexDirection: 'row', alignItems: 'stretch', gap: SPACING.md },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  taskTitle: { fontSize: FONT_SIZE.xs + 1, fontWeight: '600', color: COLORS.textPrimary },
  taskMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 3 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  actionLabel: { fontSize: FONT_SIZE.xs + 1, fontWeight: '700', color: COLORS.textPrimary },
  actionDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
});
