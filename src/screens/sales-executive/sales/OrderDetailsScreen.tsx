import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, FileText, Info, Receipt, Share2, Truck, X } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { isRecordInScope } from '@/services/permissions';
import { canApproveSalesOrder, computeLineTotalInclusive } from '@/services/salesOrders';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';

export const OrderDetailsScreen: React.FC<{ orderId: string }> = ({ orderId }) => {
  const router = useRouter();
  const { user, tenant, can, accent, scopeOf, directReportIds } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allCustomers = useCrmStore((s) => s.customers);
  const salesTenantId = useSalesStore((s) => s.tenantId);
  const order = useSalesStore((s) => s.orders.find((o) => o.id === orderId));
  const confirmOrder = useSalesStore((s) => s.confirmOrder);
  const cancelOrder = useSalesStore((s) => s.cancelOrder);
  const createInvoiceFromOrder = useSalesStore((s) => s.createInvoiceFromOrder);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const activeTenantId = tenant?.id ?? null;
  const isSalesHydratedForTenant = Boolean(activeTenantId && salesTenantId === activeTenantId);
  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setCancelOpen(false);
      setCancelReason('');
    }
  }, [activeTenantId]);

  if (!isSalesHydratedForTenant || !order) {
    return (
      <View style={styles.root}>
        <AppHeader title="Order Details" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState title="Order not found" description="Unable to find this sales order." />
          </Card>
        </View>
      </View>
    );
  }

  if (!isRecordInScope(order, user, scopeOf('sales_orders'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Sales Order Record" />;
  }

  const fmt = (a: number) => formatTenantCurrency(tenant, a);
  const isAdmin =
    user?.roleCategory === 'company_super_admin' ||
    user?.roleCategory === 'company_admin';
  const canApprove = canApproveSalesOrder(user, tenant);
  const canEditOrder = can('sales_orders', 'edit');
  const canCreateOrder = can('sales_orders', 'create');
  const canCreateInvoice = can('invoices', 'create');
  const canViewInvoices = can('invoices', 'view');
  const canViewDispatch = can('dispatch', 'view');

  const isSelfOwnedPending =
    order.status === 'Pending Approval' && !isAdmin && order.ownerId === user?.id;

  const totalOrdered = order.lines.reduce((sum, l) => sum + l.quantity, 0);
  const totalDispatched = order.lines.reduce((sum, l) => sum + (l.dispatchedQty ?? 0), 0);
  const isFullyDispatched = totalOrdered > 0 && totalDispatched >= totalOrdered;

  const canConfirmDraft = order.status === 'Draft' && canApprove && !order.stockReserved;
  const canApprovePending =
    order.status === 'Pending Approval' && canApprove && !order.stockReserved && !isSelfOwnedPending;
  const canCancelUnconfirmed =
    (order.status === 'Draft' || order.status === 'Pending Approval') &&
    (canApprove || canEditOrder || (order.ownerId === user?.id && canCreateOrder));
  const canCancelActive =
    (order.status === 'Confirmed' || order.status === 'Processing' || order.status === 'Ready for Dispatch') &&
    (canApprove || canEditOrder) &&
    !isFullyDispatched;

  const invoiceEligible =
    !order.invoicedId &&
    canCreateInvoice &&
    ['Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Completed'].includes(order.status);

  const actionCtx = {
    actor: user,
    tenant,
    customers: allCustomers,
    directReportIds,
    employees,
    warehouses: WAREHOUSES,
  };

  const handleShare = async () => {
    const lines = order.lines
      .map(
        (l) =>
          `- ${l.productName} (${l.sku}): ${l.quantity} ${l.unit} @ ${fmt(l.unitPrice)} (Disc ${l.discountPct}%, Tax ${l.taxPct}%, Dispatched ${l.dispatchedQty ?? 0}) = ${fmt(computeLineTotalInclusive(l))}`
      )
      .join('\n');
    await Share.share({
      title: order.orderNumber,
      message: `${order.orderNumber} — ${order.customerName} (${order.source})\n${order.quotationNumber ? `Source Quotation: ${order.quotationNumber}\n` : ''}Status: ${order.status}\nWarehouse: ${order.warehouseName}\nDelivery: ${order.deliveryDate}\nPayment Terms: ${order.paymentTerms}\n\nLines:\n${lines}\n\nSubtotal: ${fmt(order.subtotal)}\nDiscount: -${fmt(order.discountTotal)}\nTax: ${fmt(order.taxTotal)}\nGrand Total: ${fmt(order.grandTotal)}`,
    });
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={order.orderNumber}
        subtitle={`${order.customerName} • ${order.source}`}
        showBack
        rightAction={
          <Button
            label="Share"
            size="sm"
            variant="outline"
            icon={<Share2 size={13} color={COLORS.textPrimary} />}
            onPress={handleShare}
          />
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{order.customerName}</Text>
              <Text style={styles.meta}>
                Source: {order.source}
                {order.quotationNumber ? ` (${order.quotationNumber})` : ''}
              </Text>
              <Text style={styles.meta}>
                Owner: {order.ownerName} • Delivery: {order.deliveryDate}
              </Text>
            </View>
            <StatusPill label={order.status} tone={mapStatusToTone(order.status)} />
          </View>
          <Text style={[styles.meta, { marginTop: 10 }]}>
            {order.warehouseName} • {order.paymentTerms}
          </Text>
          <Text style={styles.meta}>
            Created: {order.createdAt}
            {order.confirmedDate ? ` • Confirmed: ${order.confirmedDate}` : ''}
          </Text>

          <View style={styles.pillsRow}>
            <StatusPill
              label={order.stockReserved ? 'Stock Reserved' : 'Pending Reservation'}
              tone={order.stockReserved ? 'info' : 'neutral'}
              hideDot
            />
            {order.invoicedId ? (
              <StatusPill label="Invoiced" tone="success" hideDot />
            ) : null}
          </View>

          {order.rejectionReason ? (
            <Text style={styles.rejectBox}>Cancellation reason: {order.rejectionReason}</Text>
          ) : null}
        </Card>

        {isSelfOwnedPending && canApprove ? (
          <View style={styles.infoBanner}>
            <Info size={15} color={COLORS.warningFg} />
            <Text style={styles.infoBannerText}>
              Self-approval is blocked. Another authorized manager must approve your Pending Approval order.
            </Text>
          </View>
        ) : null}

        <Card>
          <CardHeader title={`Order Lines (${order.lines.length})`} />
          <View style={{ gap: 8 }}>
            {order.lines.map((l) => {
              const lineTotal = computeLineTotalInclusive(l);
              return (
                <View key={l.id} style={styles.line}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.lineTitle}>{l.productName}</Text>
                    <Text style={styles.meta}>
                      {l.sku} • {l.quantity} {l.unit} • Dispatched: {l.dispatchedQty ?? 0}
                    </Text>
                    <Text style={styles.meta}>
                      Unit {fmt(l.unitPrice)} • Disc {l.discountPct}% • Tax {l.taxPct}%
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.linePrice}>{fmt(lineTotal)}</Text>
                    <Text style={styles.meta}>incl. tax</Text>
                  </View>
                </View>
              );
            })}
          </View>
          <View style={styles.totals}>
            <View style={styles.totRow}>
              <Text style={styles.meta}>Subtotal</Text>
              <Text style={styles.totVal}>{fmt(order.subtotal)}</Text>
            </View>
            <View style={styles.totRow}>
              <Text style={styles.meta}>Discount</Text>
              <Text style={styles.totVal}>-{fmt(order.discountTotal)}</Text>
            </View>
            <View style={styles.totRow}>
              <Text style={styles.meta}>Tax</Text>
              <Text style={styles.totVal}>{fmt(order.taxTotal)}</Text>
            </View>
            <View style={[styles.totRow, styles.grandRow]}>
              <Text style={styles.grandLabel}>Grand Total</Text>
              <Text style={styles.grandVal}>{fmt(order.grandTotal)}</Text>
            </View>
          </View>
        </Card>

        {canConfirmDraft ? (
          <View style={styles.btnRow}>
            <Button
              label="Confirm & Reserve"
              variant="success"
              icon={<Check size={15} color={COLORS.white} />}
              style={{ flex: 1 }}
              onPress={() => {
                const res = confirmOrder(order.id, actionCtx);
                if (!res.ok) {
                  addToast({ title: 'Cannot confirm order', description: res.error, tone: 'error' });
                  return;
                }
                addToast({ title: 'Order confirmed & stock reserved', tone: 'success' });
              }}
            />
            {canCancelUnconfirmed ? (
              <Button
                label="Cancel"
                variant="danger"
                icon={<X size={15} color={COLORS.white} />}
                onPress={() => {
                  setCancelReason('');
                  setCancelOpen(true);
                }}
              />
            ) : null}
          </View>
        ) : null}

        {canApprovePending ? (
          <View style={styles.btnRow}>
            <Button
              label="Approve & Reserve Stock"
              variant="success"
              icon={<Check size={15} color={COLORS.white} />}
              style={{ flex: 1 }}
              onPress={() => {
                const res = confirmOrder(order.id, actionCtx);
                if (!res.ok) {
                  addToast({ title: 'Cannot confirm order', description: res.error, tone: 'error' });
                  return;
                }
                addToast({ title: 'Order confirmed & target updated', tone: 'success' });
              }}
            />
            {canCancelUnconfirmed ? (
              <Button
                label="Cancel"
                variant="danger"
                icon={<X size={15} color={COLORS.white} />}
                onPress={() => {
                  setCancelReason('');
                  setCancelOpen(true);
                }}
              />
            ) : null}
          </View>
        ) : null}

        {!canConfirmDraft && !canApprovePending && canCancelUnconfirmed ? (
          <Button
            label="Cancel Order"
            variant="danger"
            icon={<X size={15} color={COLORS.white} />}
            onPress={() => {
              setCancelReason('');
              setCancelOpen(true);
            }}
          />
        ) : null}

        {canCancelActive ? (
          <Button
            label="Cancel Sales Order"
            variant="danger"
            icon={<X size={15} color={COLORS.white} />}
            onPress={() => {
              setCancelReason('');
              setCancelOpen(true);
            }}
          />
        ) : null}

        {canViewDispatch &&
        (order.status === 'Confirmed' ||
          order.status === 'Processing' ||
          order.status === 'Ready for Dispatch') ? (
          <Button
            label="Open Dispatch"
            variant="outline"
            icon={<Truck size={15} color={COLORS.textPrimary} />}
            onPress={() => router.push('/(app)/dispatch')}
          />
        ) : null}

        {order.invoicedId && canViewInvoices ? (
          <Button
            label="View Invoices"
            variant="outline"
            icon={<Receipt size={15} color={COLORS.textPrimary} />}
            onPress={() => router.push('/(app)/invoices')}
          />
        ) : null}

        {invoiceEligible ? (
          <Button
            label="Generate Invoice"
            accentColor={accent}
            icon={<FileText size={15} color={COLORS.white} />}
            onPress={() => {
              const res = createInvoiceFromOrder(order.id, actionCtx);
              if (!res.ok || !res.data) {
                addToast({ title: 'Invoice blocked', description: res.error, tone: 'error' });
                return;
              }
              addToast({ title: `Created ${res.data.invoiceNumber}`, tone: 'success' });
            }}
          />
        ) : null}
      </ScrollView>

      <BottomSheet visible={cancelOpen} title="Cancel Sales Order" onClose={() => setCancelOpen(false)}>
        <Text style={styles.meta}>
          This will cancel {order.orderNumber} and release any reserved stock back to {order.warehouseName}.
        </Text>
        <Input
          label="Cancellation Reason *"
          value={cancelReason}
          onChangeText={setCancelReason}
          multiline
          placeholder="Customer revised order, stock issue..."
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label="Confirm Cancellation"
          variant="danger"
          fullWidth
          style={{ marginTop: 16 }}
          onPress={() => {
            if (!cancelReason.trim()) {
              addToast({ title: 'Enter cancellation reason', tone: 'warning' });
              return;
            }
            const res = cancelOrder(order.id, cancelReason.trim(), actionCtx);
            if (!res.ok) {
              addToast({ title: 'Cannot cancel', description: res.error, tone: 'error' });
              return;
            }
            setCancelOpen(false);
            addToast({ title: 'Order cancelled', tone: 'warning' });
          }}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  pillsRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 10 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.warningSoft,
    borderWidth: 1,
    borderColor: COLORS.warning,
  },
  infoBannerText: { flex: 1, fontSize: 11, fontWeight: '600', color: COLORS.warningFg },
  rejectBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.dangerSoft,
    color: COLORS.dangerFg,
    fontSize: 11,
    fontWeight: '600',
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  lineTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  linePrice: { fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totals: { marginTop: SPACING.md, gap: 6, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.borderLight },
  totRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  grandRow: { paddingTop: 6, marginTop: 4, borderTopWidth: 1, borderTopColor: COLORS.border },
  grandLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  grandVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  btnRow: { flexDirection: 'row', gap: 10 },
});
