import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Building2, ChevronRight, Clock, Phone, Search, UserCheck } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { TargetProgressBar } from '@/components/charts/TargetProgressBar';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { computeAchieved, useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';

type StatusFilter = 'all' | 'active' | 'inactive';

export const TeamDirectoryScreen: React.FC<{ showBack?: boolean }> = ({ showBack = true }) => {
  const router = useRouter();
  const { user, tenant, accent, accentSoft, scopeOf, directReportIds, canSeeSensitive } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const targets = useSalesStore((s) => s.targets);
  const orders = useSalesStore((s) => s.orders);
  const targetSettings = useSalesStore((s) => s.targetSettings);
  const calls = useCrmStore((s) => s.calls);
  const visits = useCrmStore((s) => s.visits);

  const [tab, setTab] = useState<'directory' | 'performance'>('directory');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const empScope = scopeOf('employees');

  // Strict data-scope enforcement: never expose employees outside permitted scope
  const scopedEmployees = useMemo(() => {
    if (!user || !empScope) return [];
    if (empScope === 'company') return employees;
    if (empScope === 'branch') {
      return employees.filter((e) => !user.branchId || e.branchId === user.branchId);
    }
    if (empScope === 'direct_reports') {
      return employees.filter((e) => directReportIds.includes(e.id));
    }
    return employees.filter((e) => e.id === user.id);
  }, [employees, user, empScope, directReportIds]);

  const roleOptions = useMemo(() => {
    const unique = Array.from(new Set(scopedEmployees.map((e) => e.roleLabel).filter(Boolean)));
    return ['all', ...unique];
  }, [scopedEmployees]);

  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedEmployees.filter((e) => {
      if (roleFilter !== 'all' && e.roleLabel !== roleFilter) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (q) {
        const hay = [
          e.name,
          e.employeeCode,
          e.email,
          e.designation,
          e.roleLabel,
          e.reportingManagerName ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedEmployees, roleFilter, statusFilter, query]);

  const showRevenue = canSeeSensitive('revenue');

  return (
    <View style={styles.root}>
      <AppHeader
        title="Employees"
        subtitle={`${scopedEmployees.length} direct report${scopedEmployees.length === 1 ? '' : 's'}`}
        showBack={showBack}
      />

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Input
          placeholder="Search name, code, email, role, manager..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Role filter chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {roleOptions.map((rl) => {
            const active = roleFilter === rl;
            return (
              <Pressable
                key={rl}
                onPress={() => setRoleFilter(rl)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {rl === 'all' ? 'All Roles' : rl}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Status filter chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {([
            ['all', 'All Status'],
            ['active', 'Active'],
            ['inactive', 'Inactive'],
          ] as const).map(([key, label]) => {
            const active = statusFilter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setStatusFilter(key)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.tabRow}>
          {([
            ['directory', 'Directory'],
            ['performance', 'Team Performance'],
          ] as const).map(([key, label]) => {
            const active = tab === key;
            return (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                style={[styles.tabBtn, active && { backgroundColor: accent }]}
              >
                <Text style={[styles.tabText, active && { color: COLORS.white }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {filteredEmployees.length === 0 ? (
          <Card>
            <EmptyState
              title="No matching employees"
              description="Try clearing your search, role, or status filters."
            />
          </Card>
        ) : (
          filteredEmployees.map((emp) => {
            const tgt = targets.find((t) => t.entityType === 'employee' && t.entityId === emp.id);
            const achieved = tgt ? computeAchieved(tgt, targetSettings) : 0;
            const pct = tgt ? Math.round((achieved / Math.max(1, tgt.targetAmount)) * 100) : 0;
            const empOrders = orders.filter((o) => o.ownerId === emp.id).length;
            const empCalls = calls.filter((c) => c.employeeId === emp.id).length;
            const empVisits = visits.filter((v) => v.employeeId === emp.id && v.status === 'Completed').length;

            return (
              <Pressable key={emp.id} onPress={() => router.push(`/(app)/employees/${emp.id}`)}>
                <Card>
                  <View style={styles.row}>
                    <View style={[styles.avatar, { backgroundColor: accentSoft }]}>
                      <Text style={[styles.avatarText, { color: accent }]}>{emp.avatarInitials}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{emp.name}</Text>
                      <Text style={styles.meta}>
                        {emp.employeeCode} • {emp.designation}
                      </Text>
                      <Text style={styles.roleText}>{emp.roleLabel}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <StatusPill
                        label={emp.status === 'active' ? 'Active' : 'Inactive'}
                        tone={emp.status === 'active' ? 'success' : 'danger'}
                      />
                      <ChevronRight size={16} color={COLORS.textPlaceholder} />
                    </View>
                  </View>

                  {tab === 'directory' ? (
                    <View style={styles.detailsGrid}>
                      <View style={styles.detailRow}>
                        <Building2 size={12} color={COLORS.textMuted} />
                        <Text style={styles.detailText}>
                          {emp.branchName ?? 'HQ'}
                          {emp.storeName ? ` • ${emp.storeName}` : ''}
                        </Text>
                      </View>
                      <View style={styles.detailRow}>
                        <UserCheck size={12} color={COLORS.textMuted} />
                        <Text style={styles.detailText}>
                          Manager: {emp.reportingManagerName ?? 'Company Owner'}
                        </Text>
                      </View>
                      <View style={styles.detailRow}>
                        <Phone size={12} color={COLORS.textMuted} />
                        <Text style={styles.detailText}>{emp.phone || 'Not provided'}</Text>
                      </View>
                      <View style={styles.detailRow}>
                        <Clock size={12} color={COLORS.textMuted} />
                        <Text style={styles.detailText}>Last active: {emp.lastActiveAt}</Text>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.perfRow}>
                      <View style={styles.perfBox}>
                        <Text style={styles.perfVal}>{empOrders}</Text>
                        <Text style={styles.perfLab}>Orders</Text>
                      </View>
                      <View style={styles.perfBox}>
                        <Text style={styles.perfVal}>{empCalls}</Text>
                        <Text style={styles.perfLab}>Calls</Text>
                      </View>
                      <View style={styles.perfBox}>
                        <Text style={styles.perfVal}>{empVisits}</Text>
                        <Text style={styles.perfLab}>Visits Done</Text>
                      </View>
                    </View>
                  )}

                  {tgt ? (
                    <View style={{ marginTop: 14 }}>
                      <TargetProgressBar
                        label="Monthly Target"
                        rightText={showRevenue ? `${formatTenantCurrency(tenant, achieved)} (${pct}%)` : `${pct}%`}
                        percent={pct}
                        color={accent}
                      />
                    </View>
                  ) : null}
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
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  tabRow: { flexDirection: 'row', backgroundColor: COLORS.surfaceSubtle, borderRadius: RADIUS.lg, padding: 4, gap: 4 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: RADIUS.md, alignItems: 'center' },
  tabText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: FONT_SIZE.sm, fontWeight: '800' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  roleText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 },
  detailsGrid: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    gap: 5,
  },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  detailText: { fontSize: 11, color: COLORS.textSecondary, flex: 1 },
  perfRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  perfBox: { flex: 1, padding: 8, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, alignItems: 'center' },
  perfVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  perfLab: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted, marginTop: 2 },
});
