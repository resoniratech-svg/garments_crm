import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { resolveLedgerCustomerSelection } from '@/services/invoices';
import {
  buildLedgerRows,
  computeLedgerSummary,
  formatCustomerChipLabel,
  getLedgerTypeTone,
} from '@/services/ledger';
import { filterByDataScope } from '@/services/permissions';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';

export const CustomerLedgerScreen: React.FC = () => {
  const {
    user,
    tenant,
    accent,
    can,
    canSeeSensitive,
    scopeOf,
    directReportIds,
  } = usePermissions();
  const allCustomers = useCrmStore((s) => s.customers);
  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customer_ledger'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const entries = useSalesStore((s) => s.ledgerEntries);
  const { customerId: paramCustomerId } = useLocalSearchParams<{ customerId?: string }>();
  const [selectedId, setSelectedId] = useState<string>('ALL');
  const lastAppliedParamRef = useRef<string | undefined>(undefined);

  const allowedCustomerIds = useMemo(() => new Set(customers.map((c) => c.id)), [customers]);
  const canExport =
    can('customer_ledger', 'export') && canSeeSensitive('financialExports');

  useEffect(() => {
    if (typeof paramCustomerId === 'string') {
      const next = resolveLedgerCustomerSelection(paramCustomerId, allowedCustomerIds);
      setSelectedId(next);
      lastAppliedParamRef.current = paramCustomerId;
      return;
    }
    if (lastAppliedParamRef.current !== undefined) {
      setSelectedId('ALL');
      lastAppliedParamRef.current = undefined;
      return;
    }
    setSelectedId((prev) => (prev !== 'ALL' && !allowedCustomerIds.has(prev) ? 'ALL' : prev));
  }, [paramCustomerId, allowedCustomerIds]);

  const rows = useMemo(
    () => buildLedgerRows(entries, allowedCustomerIds, selectedId),
    [entries, allowedCustomerIds, selectedId]
  );

  const summary = useMemo(() => computeLedgerSummary(rows), [rows]);
  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const closingValueColor =
    summary.closingBalance > 0
      ? COLORS.dangerFg
      : summary.closingBalance < 0
      ? COLORS.infoFg
      : COLORS.successFg;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Customer Ledger"
        subtitle="Chronological statement of posted invoices, payments, credits & adjustments"
        showBack
      />
      <ScrollView contentContainerStyle={styles.body}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <Pressable
            onPress={() => setSelectedId('ALL')}
            accessibilityRole="button"
            accessibilityState={{ selected: selectedId === 'ALL' }}
            accessibilityLabel="Select All Customers"
            style={[
              styles.chip,
              selectedId === 'ALL' && { backgroundColor: accent, borderColor: accent },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                selectedId === 'ALL' && { color: COLORS.white },
              ]}
              numberOfLines={1}
            >
              All Customers
            </Text>
          </Pressable>
          {customers.map((c) => {
            const active = c.id === selectedId;
            const chipLabel = formatCustomerChipLabel(c);
            return (
              <Pressable
                key={c.id}
                onPress={() => setSelectedId(c.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Select customer ${chipLabel}`}
                style={[
                  styles.chip,
                  active && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text
                  style={[styles.chipText, active && { color: COLORS.white }]}
                  numberOfLines={1}
                >
                  {chipLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!canExport ? (
          <View style={styles.exportStatusRow}>
            <StatusPill label="Financial Export Restricted" tone="locked" />
          </View>
        ) : null}

        <View style={styles.summaryRow}>
          <Card style={styles.summaryCard}>
            <Text style={styles.sumLabel}>Total Billed (Debit)</Text>
            <Text style={[styles.sumVal, { color: COLORS.warningFg }]}>
              {fmt(summary.totalDebit)}
            </Text>
          </Card>
          <Card style={styles.summaryCard}>
            <Text style={styles.sumLabel}>Total Settled (Credit)</Text>
            <Text style={[styles.sumVal, { color: COLORS.successFg }]}>
              {fmt(summary.totalCredit)}
            </Text>
          </Card>
        </View>
        <Card>
          <View style={styles.closingHeaderRow}>
            <Text style={styles.sumLabel}>Net Closing Balance</Text>
            <StatusPill
              label={summary.status.label}
              tone={summary.status.tone}
            />
          </View>
          <Text style={[styles.closing, { color: closingValueColor }]}>
            {fmt(summary.closingBalance)}
          </Text>
        </Card>

        {rows.length === 0 ? (
          <Card>
            <EmptyState
              title="No ledger entries"
              description="No transactions recorded for this selection."
            />
          </Card>
        ) : (
          rows.map((r) => (
            <Card key={r.id}>
              <View style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ref}>
                    {r.reference} • {r.date || '—'}
                  </Text>
                  <Text style={styles.notes}>
                    {r.customerName}
                    {r.notes ? ` — ${r.notes}` : ''}
                  </Text>
                </View>
                <StatusPill
                  label={r.type}
                  tone={getLedgerTypeTone(r.type)}
                  hideDot
                />
              </View>
              <View style={styles.grid}>
                <Text style={styles.meta}>Dr: {r.debit > 0 ? fmt(r.debit) : '—'}</Text>
                <Text style={styles.meta}>Cr: {r.credit > 0 ? fmt(r.credit) : '—'}</Text>
                <Text style={styles.bal}>Bal: {fmt(r.balance)}</Text>
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  chips: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    maxWidth: 260,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  exportStatusRow: { flexDirection: 'row', justifyContent: 'flex-start' },
  summaryRow: { flexDirection: 'row', gap: SPACING.md },
  summaryCard: { flex: 1 },
  sumLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  sumVal: { fontSize: FONT_SIZE.md, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'] },
  closingHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  closing: { fontSize: FONT_SIZE.xxl, fontWeight: '800', marginTop: 6, fontVariant: ['tabular-nums'] },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  ref: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  notes: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  grid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  meta: { fontSize: 11, color: COLORS.textSecondary, fontVariant: ['tabular-nums'] },
  bal: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
});
