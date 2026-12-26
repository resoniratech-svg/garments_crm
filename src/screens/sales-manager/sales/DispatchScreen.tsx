import React, { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, RotateCcw, Search, Truck } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import {
  canExecuteDispatch,
  getOrderQuantities,
  isOrderPendingFulfilment,
} from '@/services/dispatch';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { SalesOrderRecord } from '@/types/erp';

export const DispatchScreen: React.FC = () => {
  const { user, tenant, scopeOf, directReportIds, accent } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allDispatches = useSalesStore((s) => s.dispatches);
  const allOrders = useSalesStore((s) => s.orders);
  const stockBalances = useSalesStore((s) => s.stockBalances);
  const dispatchSalesOrder = useSalesStore((s) => s.dispatchSalesOrder);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'full' | 'partial'>('all');

  // Pick & Dispatch BottomSheet state (keyed strictly by orderLine.id)
  const [pickingOrderId, setPickingOrderId] = useState<string | null>(null);
  const [pickDrafts, setPickDrafts] = useState<Record<string, string>>({});
  const [carrier, setCarrier] = useState('Express Logistics');
  const [deliveryRef, setDeliveryRef] = useState('');
  const [pickError, setPickError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitSeqRef = useRef(0);
  const requestKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);

  const canDispatch = canExecuteDispatch(user, tenant);

  const branchOrders = useMemo(
    () => filterByDataScope(allOrders, user, scopeOf('dispatch'), directReportIds),
    [allOrders, user, scopeOf, directReportIds]
  );

  const dispatches = useMemo(() => {
    const allowedOrderIds = new Set(branchOrders.map((o) => o.id));
    return allDispatches.filter((d) => allowedOrderIds.has(d.orderId));
  }, [allDispatches, branchOrders]);

  const dispatchesByOrderId = useMemo(() => {
    const map = new Map<string, typeof dispatches>();
    for (const d of dispatches) {
      const list = map.get(d.orderId) ?? [];
      list.push(d);
      map.set(d.orderId, list);
    }
    return map;
  }, [dispatches]);

  const pendingOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return branchOrders.filter((o) => {
      if (!isOrderPendingFulfilment(o)) return false;
      if (!q) return true;
      const priorDispatches = dispatchesByOrderId.get(o.id) ?? [];
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.warehouseName.toLowerCase().includes(q) ||
        o.lines.some(
          (l) =>
            l.sku.toLowerCase().includes(q) ||
            l.productName.toLowerCase().includes(q)
        ) ||
        priorDispatches.some(
          (d) =>
            d.carrier.toLowerCase().includes(q) ||
            d.deliveryReference.toLowerCase().includes(q)
        )
      );
    });
  }, [branchOrders, dispatchesByOrderId, query]);

  const historyCounts = useMemo(() => {
    let full = 0;
    let partial = 0;
    for (const d of dispatches) {
      if (d.isPartial) partial += 1;
      else full += 1;
    }
    return { all: dispatches.length, full, partial };
  }, [dispatches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dispatches.filter((d) => {
      if (typeFilter === 'partial' && !d.isPartial) return false;
      if (typeFilter === 'full' && d.isPartial) return false;
      if (!q) return true;
      return (
        d.dispatchNumber.toLowerCase().includes(q) ||
        d.orderNumber.toLowerCase().includes(q) ||
        d.customerName.toLowerCase().includes(q) ||
        d.carrier.toLowerCase().includes(q) ||
        d.deliveryReference.toLowerCase().includes(q) ||
        d.warehouseName.toLowerCase().includes(q) ||
        d.items.some(
          (item) =>
            item.sku.toLowerCase().includes(q) ||
            item.productName.toLowerCase().includes(q)
        )
      );
    });
  }, [dispatches, query, typeFilter]);

  const pickingOrder = useMemo(
    () => (pickingOrderId ? branchOrders.find((o) => o.id === pickingOrderId) ?? null : null),
    [branchOrders, pickingOrderId]
  );

  const openPicking = (order: SalesOrderRecord) => {
    const initial: Record<string, string> = {};
    for (const l of order.lines) {
      initial[l.id] = String(Math.max(0, l.quantity - (l.dispatchedQty ?? 0)));
    }
    const latestPrior = (dispatchesByOrderId.get(order.id) ?? [])[0];
    setPickDrafts(initial);
    setCarrier(latestPrior?.carrier || 'Express Logistics');
    setDeliveryRef(`AWB-${Date.now().toString().slice(-6)}`);
    setPickError(null);
    submitSeqRef.current += 1;
    requestKeyRef.current = `dsp-req-${order.id}-${Date.now()}-${submitSeqRef.current}`;
    setPickingOrderId(order.id);
  };

  const closePicking = () => {
    if (inFlightRef.current) return;
    requestKeyRef.current = null;
    setPickingOrderId(null);
    setPickError(null);
  };

  const livePickTotals = useMemo(() => {
    if (!pickingOrder) return { ordered: 0, shipped: 0, dispatchingNow: 0, hasInvalid: false };
    let ordered = 0;
    let shipped = 0;
    let dispatchingNow = 0;
    let hasInvalid = false;

    for (const line of pickingOrder.lines) {
      const rem = Math.max(0, line.quantity - (line.dispatchedQty ?? 0));
      ordered += line.quantity;
      shipped += line.dispatchedQty ?? 0;
      const raw = (pickDrafts[line.id] ?? '').trim();
      const val = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(val) || !Number.isInteger(val) || val < 0 || val > rem) {
        hasInvalid = true;
      } else {
        dispatchingNow += val;
      }
    }
    return { ordered, shipped, dispatchingNow, hasInvalid };
  }, [pickingOrder, pickDrafts]);

  const handleConfirmDispatch = () => {
    if (!pickingOrder || inFlightRef.current) return;
    setPickError(null);

    const parsedQtys: Record<string, number> = {};
    for (const line of pickingOrder.lines) {
      const raw = (pickDrafts[line.id] ?? '').trim();
      if (raw === '') {
        parsedQtys[line.id] = 0;
        continue;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || !Number.isInteger(num)) {
        setPickError(`Enter a valid whole number for ${line.sku}.`);
        return;
      }
      parsedQtys[line.id] = num;
    }

    if (!carrier.trim()) {
      setPickError('Carrier / Fleet is required.');
      return;
    }
    if (!deliveryRef.trim()) {
      setPickError('Delivery Reference is required.');
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    // Keep the same request key across retries of this opened Pick & Dispatch session.
    if (!requestKeyRef.current) {
      submitSeqRef.current += 1;
      requestKeyRef.current = `dsp-req-${pickingOrder.id}-${Date.now()}-${submitSeqRef.current}`;
    }
    const idempotencyKey = requestKeyRef.current;

    try {
      const res = dispatchSalesOrder(
        {
          orderId: pickingOrder.id,
          lineQtys: parsedQtys,
          carrier: carrier.trim(),
          deliveryReference: deliveryRef.trim(),
          idempotencyKey,
        },
        {
          actor: user,
          tenant,
          directReportIds,
          employees,
          warehouses: WAREHOUSES,
        }
      );
      if (!res.ok || !res.data) {
        setPickError(res.error ?? 'Dispatch failed.');
        return;
      }
      addToast({
        title: `${res.data.dispatchNumber} posted`,
        description: res.data.isPartial
          ? `Partial dispatch recorded for ${res.data.orderNumber}.`
          : `Full dispatch completed for ${res.data.orderNumber}.`,
        tone: 'success',
      });
      requestKeyRef.current = null;
      setPickingOrderId(null);
      setPickDrafts({});
      setPickError(null);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const hasActiveFilters = query.trim() !== '' || typeFilter !== 'all';

  const resetFilters = () => {
    setQuery('');
    setTypeFilter('all');
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Dispatch & Fulfilment"
        subtitle={`${pendingOrders.length} pending • ${dispatches.length} completed${canDispatch ? '' : ' (read-only)'}`}
        showBack
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Input
          placeholder="Search dispatch #, order #, customer, SKU, carrier..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Pending Fulfilment Orders Queue */}
        <Card>
          <CardHeader
            title="Pending Fulfilment Orders"
            subtitle={
              canDispatch
                ? 'Tap Pick & Dispatch to ship partial or full quantities'
                : 'Read-only branch queue awaiting warehouse dispatch'
            }
          />
          {pendingOrders.length === 0 ? (
            <Text style={styles.meta}>All confirmed branch orders have been dispatched.</Text>
          ) : (
            <View style={{ gap: 10 }}>
              {pendingOrders.map((o) => {
                const { totalQty, shippedQty, remainingQty } = getOrderQuantities(o);
                return (
                  <View key={o.id} style={styles.items}>
                    <View style={styles.topRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.code}>
                          {o.orderNumber} • {o.warehouseName}
                        </Text>
                        <Text style={styles.name}>{o.customerName}</Text>
                        <Text style={styles.meta}>
                          Pick progress: {shippedQty} / {totalQty} pcs • Remaining: {remainingQty} pcs
                        </Text>
                        <Text style={styles.meta}>Delivery: {o.deliveryDate}</Text>
                      </View>
                      <StatusPill label={o.status} tone={mapStatusToTone(o.status)} />
                    </View>
                    {canDispatch ? (
                      <Button
                        label="Pick & Dispatch"
                        size="sm"
                        accentColor={accent}
                        icon={<Truck size={14} color={COLORS.white} />}
                        style={{ marginTop: 8, alignSelf: 'flex-start' }}
                        onPress={() => openPicking(o)}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </Card>

        <Text style={styles.sectionTitle}>Completed Dispatch History</Text>

        <View style={styles.chips}>
          {([
            ['all', 'All', historyCounts.all],
            ['full', 'Full Dispatch', historyCounts.full],
            ['partial', 'Partial Dispatch', historyCounts.partial],
          ] as const).map(([key, label, count]) => {
            const active = typeFilter === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`Filter by ${label}, ${count} dispatches`}
                accessibilityState={{ selected: active }}
                onPress={() => setTypeFilter(key)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                  {label} ({count})
                </Text>
              </Pressable>
            );
          })}
        </View>

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Truck size={24} color={COLORS.textMuted} />}
              title="No dispatches found"
              description={
                hasActiveFilters
                  ? 'Try adjusting or resetting your active search and filters.'
                  : 'Warehouse dispatches for branch orders will appear here.'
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
          filtered.map((d) => {
            const totalShipped = d.items.reduce((sum, item) => sum + item.dispatchedQty, 0);
            return (
              <Card key={d.id}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.code}>
                      {d.dispatchNumber} • Order {d.orderNumber}
                    </Text>
                    <Text style={styles.name}>{d.customerName}</Text>
                    <Text style={styles.meta}>
                      {d.warehouseName} • {totalShipped} pcs shipped
                    </Text>
                    <Text style={styles.meta}>
                      {d.carrier} • Ref: {d.deliveryReference}
                    </Text>
                  </View>
                  <StatusPill
                    label={d.isPartial ? 'Partial Dispatch' : 'Full Dispatch'}
                    tone={d.isPartial ? 'warning' : 'success'}
                  />
                </View>
                <View style={styles.items}>
                  {d.items.map((item, idx) => (
                    <Text key={`${d.id}-${item.variantId}-${idx}`} style={styles.itemText}>
                      • {item.productName} ({item.sku}) — {item.dispatchedQty} pcs
                    </Text>
                  ))}
                </View>
                <Text style={styles.meta}>
                  By {d.dispatchedBy} • {d.dispatchedAt}
                </Text>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Pick & Dispatch BottomSheet */}
      <BottomSheet
        visible={Boolean(pickingOrder)}
        title={pickingOrder ? `Pick & Dispatch — ${pickingOrder.orderNumber}` : 'Pick & Dispatch'}
        subtitle={
          pickingOrder
            ? `${pickingOrder.customerName} • ${pickingOrder.warehouseName}`
            : undefined
        }
        onClose={closePicking}
      >
        {pickingOrder ? (
          <View style={{ gap: 12 }}>
            {pickError ? (
              <View style={styles.errorBanner}>
                <AlertTriangle size={15} color={COLORS.dangerFg} />
                <Text style={styles.errorBannerText}>{pickError}</Text>
              </View>
            ) : null}

            <View style={styles.progressBox}>
              <Text style={styles.progressLabel}>Picking Progress</Text>
              <Text style={styles.progressVal}>
                {livePickTotals.hasInvalid
                  ? 'Fix invalid quantities'
                  : `${livePickTotals.shipped + livePickTotals.dispatchingNow} / ${livePickTotals.ordered} pcs (+${livePickTotals.dispatchingNow} now)`}
              </Text>
            </View>

            <Text style={styles.subHeading}>Picking List (Supports Partial Dispatch)</Text>

            <View style={{ gap: 10 }}>
              {pickingOrder.lines.map((line) => {
                const alreadyDispatched = line.dispatchedQty ?? 0;
                const remaining = Math.max(0, line.quantity - alreadyDispatched);
                const bal = stockBalances.find(
                  (b) => b.variantId === line.variantId && b.warehouseId === pickingOrder.warehouseId
                );
                const rawDraft = pickDrafts[line.id] ?? '';
                const parsed = rawDraft.trim() === '' ? 0 : Number(rawDraft.trim());
                const lineInvalid =
                  !Number.isFinite(parsed) ||
                  !Number.isInteger(parsed) ||
                  parsed < 0 ||
                  parsed > remaining;

                return (
                  <View key={line.id} style={styles.pickCard}>
                    <View style={styles.topRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.pickTitle}>
                          {line.productName} ({line.sku})
                        </Text>
                        <Text style={styles.meta}>
                          Ordered: {line.quantity} • Dispatched: {alreadyDispatched} • Remaining: {remaining}
                        </Text>
                        <Text style={styles.meta}>
                          Warehouse on-hand: {bal ? bal.onHand : 0}
                          {pickingOrder.stockReserved && bal ? ` (Reserved: ${bal.reserved})` : ''}
                        </Text>
                      </View>
                    </View>
                    <Input
                      label={`Quantity to Dispatch Now (Max ${remaining})`}
                      value={rawDraft}
                      keyboardType="number-pad"
                      editable={remaining > 0 && !submitting}
                      onChangeText={(val) => {
                        setPickDrafts((prev) => ({ ...prev, [line.id]: val }));
                        setPickError(null);
                      }}
                    />
                    {lineInvalid ? (
                      <Text style={styles.inlineError}>
                        Enter a whole number between 0 and {remaining}.
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>

            <Input
              label="Carrier / Fleet *"
              value={carrier}
              onChangeText={(val) => {
                setCarrier(val);
                setPickError(null);
              }}
              placeholder="e.g. Express Logistics"
            />
            <Input
              label="Delivery Reference *"
              value={deliveryRef}
              onChangeText={(val) => {
                setDeliveryRef(val);
                setPickError(null);
              }}
              placeholder="e.g. AWB-123456"
            />

            <View style={styles.btnRow}>
              <Button
                label="Cancel"
                variant="outline"
                style={{ flex: 1 }}
                disabled={submitting}
                onPress={closePicking}
              />
              <Button
                label={submitting ? 'Dispatching...' : 'Confirm Dispatch'}
                accentColor={accent}
                style={{ flex: 1 }}
                disabled={submitting}
                icon={<Truck size={14} color={COLORS.white} />}
                onPress={handleConfirmDispatch}
              />
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  code: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  meta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 3 },
  items: { marginTop: 10, padding: 10, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, gap: 4 },
  itemText: { fontSize: FONT_SIZE.xs, color: COLORS.textPrimary },
  sectionTitle: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary, marginTop: 4 },
  subHeading: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  errorBannerText: { flex: 1, fontSize: 11, fontWeight: '600', color: COLORS.dangerFg },
  progressBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  progressLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  progressVal: { fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  pickCard: {
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  pickTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  inlineError: { fontSize: 11, fontWeight: '600', color: COLORS.dangerFg },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
