import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BookOpen, RotateCcw, Search, Share2 } from 'lucide-react-native';
import { TenantLogoMark } from '@/components/branding/Logos';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import {
  buildInvoiceShareMessage,
  computeInvoiceKpis,
  countOverdueInvoices,
  filterInvoices,
  formatInvoiceLineQty,
  getInvoiceStatusCounts,
  getInvoiceStatusTone,
  getInvoiceTenantDisplay,
  INVOICE_STATUS_FILTERS,
  resolveSelectedInvoice,
} from '@/services/invoices';
import { filterByDataScope } from '@/services/permissions';
import { computeLineTotalInclusive } from '@/services/quotations';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { InvoiceRecord, InvoiceStatus } from '@/types/erp';
import { formatTenantCurrency } from '@/utils/currency';

export const InvoicesScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, can, scopeOf, directReportIds, accent } = usePermissions();
  const allInvoices = useSalesStore((s) => s.invoices);
  const invoices = useMemo(
    () => filterByDataScope(allInvoices, user, scopeOf('invoices'), directReportIds),
    [allInvoices, user, scopeOf, directReportIds]
  );

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | InvoiceStatus>('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(
    () => resolveSelectedInvoice(invoices, selectedId),
    [invoices, selectedId]
  );

  useEffect(() => {
    if (selectedId && !selected) {
      setSelectedId(null);
    }
  }, [selectedId, selected]);

  const fmt = (amount: number) => formatTenantCurrency(tenant, amount);
  const canViewLedger = can('customer_ledger', 'view');
  const tenantDisplay = useMemo(() => getInvoiceTenantDisplay(tenant), [tenant]);

  const kpis = useMemo(() => computeInvoiceKpis(invoices), [invoices]);
  const overdueCount = useMemo(() => countOverdueInvoices(invoices), [invoices]);
  const statusCounts = useMemo(() => getInvoiceStatusCounts(invoices), [invoices]);
  const filtered = useMemo(
    () => filterInvoices(invoices, query, statusFilter),
    [invoices, query, statusFilter]
  );

  const hasActiveFilters = query.trim().length > 0 || statusFilter !== 'All';

  const handleResetFilters = () => {
    setQuery('');
    setStatusFilter('All');
  };

  const handleShareInvoice = async (inv: InvoiceRecord) => {
    try {
      await Share.share({
        message: buildInvoiceShareMessage(inv, tenant, fmt),
      });
    } catch {
      // User cancelled share sheet or native share failed silently
    }
  };

  const handleViewCustomerLedger = (inv: InvoiceRecord) => {
    if (!canViewLedger || !inv.customerId) return;
    setSelectedId(null);
    router.push({
      pathname: '/(app)/customer-ledger',
      params: { customerId: inv.customerId },
    });
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Invoices"
        subtitle={`${invoices.length} invoices`}
        showBack
      />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.kpiRow}>
          <View style={styles.kpi}>
            <StatCard label="Total Billed" value={fmt(kpis.totalBilled)} />
          </View>
          <View style={styles.kpi}>
            <StatCard label="Collected" value={fmt(kpis.totalPaid)} />
          </View>
        </View>
        <View style={styles.kpiRow}>
          <View style={styles.kpi}>
            <StatCard label="Outstanding" value={fmt(kpis.totalOutstanding)} />
          </View>
          <View style={styles.kpi}>
            <StatCard label="Overdue" value={`${overdueCount}`} />
          </View>
        </View>

        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Search invoice #, customer, order #, SKU, product, owner..."
          leftIcon={<Search size={16} color={COLORS.textMuted} />}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {INVOICE_STATUS_FILTERS.map((s) => {
            const active = statusFilter === s;
            const count = statusCounts[s] ?? 0;
            return (
              <Pressable
                key={s}
                onPress={() => setStatusFilter(s)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Filter ${s}, ${count} invoices`}
                style={[
                  styles.chip,
                  active && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {s} ({count})
                </Text>
              </Pressable>
            );
          })}
          {hasActiveFilters ? (
            <Pressable
              onPress={handleResetFilters}
              accessibilityRole="button"
              accessibilityLabel="Reset Filters"
              style={styles.resetChip}
            >
              <RotateCcw size={13} color={COLORS.textSecondary} />
              <Text style={styles.resetChipText}>Reset Filters</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        {filtered.length === 0 ? (
          <EmptyState
            title="No invoices found"
            description="No invoices match your active search or status filter."
            action={
              hasActiveFilters ? (
                <Button
                  label="Reset Filters"
                  variant="outline"
                  size="sm"
                  onPress={handleResetFilters}
                />
              ) : undefined
            }
          />
        ) : (
          filtered.map((inv) => (
            <Pressable key={inv.id} onPress={() => setSelectedId(inv.id)}>
              <Card style={styles.card}>
                <View style={styles.row}>
                  <View style={styles.cardTitleBlock}>
                    <Text style={styles.num}>{inv.invoiceNumber}</Text>
                    {inv.orderNumber ? (
                      <Text style={styles.orderMeta}>Order: {inv.orderNumber}</Text>
                    ) : null}
                  </View>
                  <StatusPill
                    label={inv.status}
                    tone={getInvoiceStatusTone(inv.status)}
                  />
                </View>
                <Text style={styles.customer}>{inv.customerName}</Text>
                <View style={styles.metaRow}>
                  <Text style={styles.meta}>Issue: {inv.issueDate}</Text>
                  <Text style={styles.meta}>Due: {inv.dueDate}</Text>
                </View>
                <View style={styles.amountsRow}>
                  <View>
                    <Text style={styles.amtLabel}>Grand Total</Text>
                    <Text style={styles.amtValue}>{fmt(inv.grandTotal)}</Text>
                  </View>
                  <View>
                    <Text style={styles.amtLabel}>Paid</Text>
                    <Text style={[styles.amtValue, { color: COLORS.success }]}>
                      {fmt(inv.paidAmount)}
                    </Text>
                  </View>
                  <View>
                    <Text style={styles.amtLabel}>Balance</Text>
                    <Text
                      style={[
                        styles.amtValue,
                        {
                          color:
                            inv.outstandingAmount > 0
                              ? COLORS.danger
                              : COLORS.success,
                        },
                      ]}
                    >
                      {fmt(inv.outstandingAmount)}
                    </Text>
                  </View>
                </View>
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>

      <BottomSheet
        visible={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected?.invoiceNumber ?? 'Invoice Details'}
      >
        {selected ? (
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderTop}>
                <View style={styles.sheetTenantBlock}>
                  <View style={styles.sheetBrandRow}>
                    <TenantLogoMark tenant={tenant} size={34} />
                    <View style={styles.sheetBrandText}>
                      <Text style={styles.sheetTenantName} numberOfLines={2}>
                        {tenantDisplay.businessName}
                      </Text>
                      {tenantDisplay.legalName ? (
                        <Text style={styles.sheetTenantLegal} numberOfLines={2}>
                          {tenantDisplay.legalName}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Text style={styles.sheetCustomer}>{selected.customerName}</Text>
                </View>
                <StatusPill
                  label={selected.status}
                  tone={getInvoiceStatusTone(selected.status)}
                />
              </View>
              <View style={styles.sheetSubMetaRow}>
                {selected.orderNumber ? (
                  <Text style={styles.sheetSubMeta}>
                    Order: {selected.orderNumber}
                  </Text>
                ) : null}
                <Text style={styles.sheetSubMeta}>
                  Salesperson: {selected.ownerName || '—'}
                </Text>
              </View>
            </View>

            <View style={styles.infoGrid}>
              <View style={styles.infoCell}>
                <Text style={styles.infoLabel}>Issue Date</Text>
                <Text style={styles.infoValue}>{selected.issueDate}</Text>
              </View>
              <View style={styles.infoCell}>
                <Text style={styles.infoLabel}>Due Date</Text>
                <Text style={styles.infoValue}>{selected.dueDate}</Text>
              </View>
              <View style={styles.infoCell}>
                <Text style={styles.infoLabel}>Terms</Text>
                <Text style={styles.infoValue}>{selected.terms}</Text>
              </View>
              <View style={styles.infoCell}>
                <Text style={styles.infoLabel}>Status</Text>
                <Text style={styles.infoValue}>{selected.status}</Text>
              </View>
            </View>

            <Text style={styles.sectionLabel}>Line Items</Text>
            {(selected.lines ?? []).length === 0 ? (
              <Text style={styles.emptyLinesText}>No line items recorded.</Text>
            ) : (
              (selected.lines ?? []).map((line) => (
                <View key={line.id} style={styles.lineItemCard}>
                  <View style={styles.lineItemTop}>
                    <View style={styles.lineItemNameBlock}>
                      <Text style={styles.lineTitle}>{line.productName}</Text>
                      <Text style={styles.lineSku}>{line.sku}</Text>
                    </View>
                    <Text style={styles.lineTotal}>
                      {fmt(computeLineTotalInclusive(line))}
                    </Text>
                  </View>
                  <View style={styles.lineMetricsRow}>
                    <Text style={styles.lineMeta}>{formatInvoiceLineQty(line)}</Text>
                    <Text style={styles.lineMeta}>
                      Price: {fmt(line.unitPrice)}
                    </Text>
                    <Text style={styles.lineMeta}>
                      Disc: {line.discountPct}%
                    </Text>
                    <Text style={styles.lineMeta}>Tax: {line.taxPct}%</Text>
                  </View>
                </View>
              ))
            )}

            <View style={styles.breakdownCard}>
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Subtotal</Text>
                <Text style={styles.breakdownVal}>{fmt(selected.subtotal)}</Text>
              </View>
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Discount Total</Text>
                <Text style={styles.breakdownVal}>
                  -{fmt(selected.discountTotal)}
                </Text>
              </View>
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Tax Total</Text>
                <Text style={styles.breakdownVal}>{fmt(selected.taxTotal)}</Text>
              </View>
              <View style={[styles.breakdownRow, styles.breakdownDivider]}>
                <Text style={styles.breakdownTotalLabel}>Grand Total</Text>
                <Text style={styles.breakdownTotalVal}>
                  {fmt(selected.grandTotal)}
                </Text>
              </View>
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Paid Amount</Text>
                <Text style={[styles.breakdownVal, { color: COLORS.success }]}>
                  {fmt(selected.paidAmount)}
                </Text>
              </View>
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownTotalLabel}>Outstanding Amount</Text>
                <Text
                  style={[
                    styles.breakdownTotalVal,
                    {
                      color:
                        selected.outstandingAmount > 0
                          ? COLORS.danger
                          : COLORS.success,
                    },
                  ]}
                >
                  {fmt(selected.outstandingAmount)}
                </Text>
              </View>
            </View>

            <View style={styles.sheetActions}>
              <Button
                label="Share Invoice Summary"
                variant="outline"
                onPress={() => handleShareInvoice(selected)}
                icon={<Share2 size={15} color={accent} />}
              />
              {canViewLedger && Boolean(selected.customerId) ? (
                <Button
                  label="View Customer Ledger"
                  variant="ghost"
                  onPress={() => handleViewCustomerLedger(selected)}
                  icon={<BookOpen size={15} color={COLORS.textPrimary} />}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  scroll: { padding: SPACING.lg, paddingBottom: 40, gap: SPACING.md },
  kpiRow: { flexDirection: 'row', gap: SPACING.md },
  kpi: { flex: 1 },
  chips: { gap: SPACING.sm, paddingVertical: 4, alignItems: 'center' },
  chip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  chipTextActive: { color: '#fff' },
  resetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resetChipText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  card: { gap: SPACING.xs + 2 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  cardTitleBlock: { flex: 1, gap: 2 },
  num: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  orderMeta: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  customer: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textSecondary },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between' },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  amountsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  amtLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  amtValue: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  sheet: { gap: SPACING.md, paddingBottom: SPACING.lg },
  sheetHeader: { gap: SPACING.xs },
  sheetHeaderTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  sheetTenantBlock: { flex: 1, minWidth: 0, gap: 6 },
  sheetBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetBrandText: { flex: 1, minWidth: 0, gap: 1 },
  sheetTenantName: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  sheetTenantLegal: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textSecondary,
  },
  sheetCustomer: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  sheetSubMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  sheetSubMeta: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, fontWeight: '600' },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  infoCell: { width: '47%', gap: 2 },
  infoLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  infoValue: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  sectionLabel: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  emptyLinesText: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textMuted,
    fontStyle: 'italic',
  },
  lineItemCard: {
    gap: 6,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  lineItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  lineItemNameBlock: { flex: 1, gap: 2 },
  lineTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  lineSku: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  lineTotal: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  lineMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  lineMeta: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  breakdownCard: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: SPACING.xs + 2,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.xs + 2,
    marginTop: 2,
  },
  breakdownLabel: { fontSize: FONT_SIZE.sm, color: COLORS.textSecondary },
  breakdownVal: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textPrimary },
  breakdownTotalLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  breakdownTotalVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  sheetActions: { gap: SPACING.sm },
});
