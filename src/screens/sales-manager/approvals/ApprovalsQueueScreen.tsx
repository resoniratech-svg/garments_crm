import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  X,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { canApproveSalesOrder } from '@/services/salesOrders';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, SPACING } from '@/theme';
import {
  formatApprovalTimestamp,
  formatQuotationDiscountSummary,
  getPendingApprovalsTotal,
} from '@/utils/approvals';
import { formatTenantCurrency } from '@/utils/currency';
import { getConflictingTasksForLeave } from '@/utils/leaves';

type RejectTarget =
  | { kind: 'quote'; id: string; label: string }
  | { kind: 'order'; id: string; label: string }
  | { kind: 'leave'; id: string; label: string };

export const ApprovalsQueueScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, can, canSeeSensitive, scopeOf, directReportIds } =
    usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);

  const canApproveQuotes = can('quotations', 'approve');
  const canApproveOrders = canApproveSalesOrder(user, tenant);
  // Consistent with route guard in src/app/(app)/approvals.tsx
  const canApproveLeaves = can('leaves', 'approve');
  const canApproveAttendance = can('attendance', 'approve');
  const showRevenue = canSeeSensitive('revenue');

  const allQuotations = useSalesStore((s) => s.quotations);
  const allOrders = useSalesStore((s) => s.orders);
  const updateQuoteStatus = useSalesStore((s) => s.updateQuotationStatus);
  const confirmOrder = useSalesStore((s) => s.confirmOrder);
  const cancelOrder = useSalesStore((s) => s.cancelOrder);

  const allLeaves = useCrmStore((s) => s.leaves);
  const allTasks = useCrmStore((s) => s.tasks);
  const reviewLeave = useCrmStore((s) => s.reviewLeave);
  const allAttendance = useCrmStore((s) => s.attendance);
  const reviewAttendance = useCrmStore((s) => s.reviewAttendanceCorrection);

  const [rejectTarget, setRejectTarget] = useState<RejectTarget | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const pendingQuotes = useMemo(
    () =>
      canApproveQuotes
        ? filterByDataScope(
            allQuotations,
            user,
            scopeOf('quotations'),
            directReportIds
          ).filter(
            (q) =>
              q.status === 'Draft' &&
              q.approvalStatus === 'Pending' &&
              q.ownerId !== user?.id &&
              !q.convertedOrderId
          )
        : [],
    [canApproveQuotes, allQuotations, user, scopeOf, directReportIds]
  );
  const pendingOrders = useMemo(
    () =>
      canApproveOrders
        ? filterByDataScope(
            allOrders,
            user,
            scopeOf('sales_orders'),
            directReportIds
          ).filter(
            (o) =>
              o.status === 'Pending Approval' &&
              o.ownerId !== user?.id &&
              !o.stockReserved
          )
        : [],
    [canApproveOrders, allOrders, user, scopeOf, directReportIds]
  );
  const pendingLeaves = useMemo(
    () =>
      canApproveLeaves
        ? filterByDataScope(
            allLeaves,
            user,
            scopeOf('leaves'),
            directReportIds
          ).filter((l) => l.status === 'Pending' && l.employeeId !== user?.id)
        : [],
    [canApproveLeaves, allLeaves, user, scopeOf, directReportIds]
  );
  const pendingAttendance = useMemo(
    () =>
      canApproveAttendance
        ? filterByDataScope(
            allAttendance,
            user,
            scopeOf('attendance'),
            directReportIds
          ).filter(
            (a) =>
              a.correctionRequested?.approvalStatus === 'Pending' &&
              a.employeeId !== user?.id
          )
        : [],
    [canApproveAttendance, allAttendance, user, scopeOf, directReportIds]
  );

  const totalCount = getPendingApprovalsTotal({
    quotes: pendingQuotes.length,
    orders: pendingOrders.length,
    leaves: pendingLeaves.length,
    attendance: pendingAttendance.length,
  });
  const fmt = (n: number) => formatTenantCurrency(tenant, n);

  const runWithGuard = (id: string, action: () => void) => {
    if (submittingId === id) return;
    setSubmittingId(id);
    try {
      action();
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCloseReject = () => {
    if (submittingId && rejectTarget?.id === submittingId) return;
    setRejectTarget(null);
    setRejectReason('');
  };

  const handleConfirmReject = () => {
    if (!rejectTarget) return;
    if (submittingId === rejectTarget.id) return;
    if (!rejectReason.trim()) {
      addToast({ title: 'Please provide a reason', tone: 'warning' });
      return;
    }
    const target = rejectTarget;
    const reason = rejectReason.trim();
    setSubmittingId(target.id);
    try {
      if (target.kind === 'quote') {
        const res = updateQuoteStatus(target.id, 'Rejected', 'Rejected', reason, {
          actor: user,
          tenant,
          directReportIds,
          employees,
        });
        if (!res.ok) {
          addToast({ title: 'Failed to reject', description: res.error, tone: 'error' });
          return;
        }
        addToast({ title: `${target.label} rejected`, tone: 'warning' });
      } else if (target.kind === 'order') {
        const res = cancelOrder(target.id, reason, {
          actor: user,
          tenant,
          directReportIds,
          employees,
        });
        if (!res.ok) {
          addToast({ title: 'Failed to cancel', description: res.error, tone: 'error' });
          return;
        }
        addToast({ title: `${target.label} cancelled`, tone: 'warning' });
      } else if (target.kind === 'leave' && user) {
        const res = reviewLeave(
          target.id,
          'Rejected',
          { user, directReportIds, tenant },
          reason
        );
        if (!res.ok) {
          addToast({
            title: 'Failed to reject leave',
            description: res.error,
            tone: 'error',
          });
          return;
        }
        addToast({ title: 'Leave rejected', tone: 'warning' });
      }
      setRejectTarget(null);
      setRejectReason('');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Approvals Queue"
        subtitle={`${totalCount} pending sign-off${totalCount === 1 ? '' : 's'}`}
        showBack
      />
      <ScrollView contentContainerStyle={styles.body}>
        {totalCount === 0 ? (
          <Card>
            <EmptyState
              icon={<CheckCircle2 size={26} color={COLORS.success} />}
              title="All approvals cleared"
              description="No pending quotations, orders, leaves, or attendance corrections."
            />
          </Card>
        ) : null}

        {pendingQuotes.map((q) => {
          const isBusy = submittingId === q.id;
          const submittedAt = formatApprovalTimestamp(q.createdAt);
          const discountSummary = formatQuotationDiscountSummary(q.lines);
          return (
            <Card key={q.id}>
              <Pressable
                onPress={() => router.push(`/(app)/quotations/${q.id}` as any)}
                accessibilityRole="button"
                accessibilityLabel={
                  showRevenue
                    ? `Open quotation ${q.quoteNumber} for ${q.customerName}, ${fmt(q.grandTotal)}`
                    : `Open quotation ${q.quoteNumber} for ${q.customerName}, amount restricted`
                }
                style={styles.cardBodyPressable}
              >
                <View style={styles.topRow}>
                  <StatusPill label="Quotation Discount" tone="warning" hideDot />
                  <View style={styles.amountRow}>
                    <Text style={showRevenue ? styles.amount : styles.restrictedText}>
                      {showRevenue ? fmt(q.grandTotal) : 'Restricted'}
                    </Text>
                    <ChevronRight size={15} color={COLORS.textMuted} />
                  </View>
                </View>
                <Text style={styles.title}>
                  {q.quoteNumber} • {q.customerName}
                </Text>
                <Text style={styles.meta}>
                  By {q.ownerName}
                  {submittedAt ? ` • ${submittedAt}` : ''}
                </Text>
                {discountSummary ? (
                  <Text style={styles.metaStrong}>{discountSummary}</Text>
                ) : null}
                {q.notes ? <Text style={styles.meta}>{q.notes}</Text> : null}
              </Pressable>
              <View style={styles.btnRow}>
                <Button
                  label={isBusy ? 'Processing…' : 'Approve'}
                  size="sm"
                  variant="success"
                  disabled={isBusy}
                  icon={
                    isBusy ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <Check size={14} color={COLORS.white} />
                    )
                  }
                  onPress={() =>
                    runWithGuard(q.id, () => {
                      const res = updateQuoteStatus(
                        q.id,
                        'Draft',
                        'Approved',
                        undefined,
                        {
                          actor: user,
                          tenant,
                          directReportIds,
                          employees,
                        }
                      );
                      if (!res.ok) {
                        addToast({
                          title: 'Approval failed',
                          description: res.error,
                          tone: 'error',
                        });
                        return;
                      }
                      addToast({
                        title: `${q.quoteNumber} discount approved — ready to send`,
                        tone: 'success',
                      });
                    })
                  }
                />
                <Button
                  label="Reject"
                  size="sm"
                  variant="danger"
                  disabled={isBusy}
                  icon={<X size={14} color={COLORS.white} />}
                  onPress={() => {
                    if (isBusy) return;
                    setRejectReason('');
                    setRejectTarget({
                      kind: 'quote',
                      id: q.id,
                      label: q.quoteNumber,
                    });
                  }}
                />
              </View>
            </Card>
          );
        })}

        {pendingOrders.map((o) => {
          const isBusy = submittingId === o.id;
          const submittedAt = formatApprovalTimestamp(o.createdAt);
          return (
            <Card key={o.id}>
              <Pressable
                onPress={() => router.push(`/(app)/sales-orders/${o.id}` as any)}
                accessibilityRole="button"
                accessibilityLabel={
                  showRevenue
                    ? `Open sales order ${o.orderNumber} for ${o.customerName}, ${fmt(o.grandTotal)}`
                    : `Open sales order ${o.orderNumber} for ${o.customerName}, amount restricted`
                }
                style={styles.cardBodyPressable}
              >
                <View style={styles.topRow}>
                  <StatusPill label="Sales Order" tone="info" hideDot />
                  <View style={styles.amountRow}>
                    <Text style={showRevenue ? styles.amount : styles.restrictedText}>
                      {showRevenue ? fmt(o.grandTotal) : 'Restricted'}
                    </Text>
                    <ChevronRight size={15} color={COLORS.textMuted} />
                  </View>
                </View>
                <Text style={styles.title}>
                  {o.orderNumber} • {o.customerName}
                </Text>
                <Text style={styles.meta}>
                  By {o.ownerName}
                  {submittedAt ? ` • ${submittedAt}` : ''}
                </Text>
                <Text style={styles.meta}>
                  {o.warehouseName} • {o.paymentTerms} • Delivery {o.deliveryDate}
                </Text>
              </Pressable>
              <View style={styles.btnRow}>
                <Button
                  label={isBusy ? 'Processing…' : 'Confirm & Reserve'}
                  size="sm"
                  variant="success"
                  disabled={isBusy}
                  icon={
                    isBusy ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <Check size={14} color={COLORS.white} />
                    )
                  }
                  onPress={() =>
                    runWithGuard(o.id, () => {
                      const res = confirmOrder(o.id, {
                        actor: user,
                        tenant,
                        directReportIds,
                        employees,
                      });
                      if (!res.ok) {
                        addToast({
                          title: 'Cannot confirm order',
                          description: res.error,
                          tone: 'error',
                        });
                        return;
                      }
                      addToast({
                        title: `${o.orderNumber} confirmed`,
                        tone: 'success',
                      });
                    })
                  }
                />
                <Button
                  label="Cancel"
                  size="sm"
                  variant="danger"
                  disabled={isBusy}
                  icon={<X size={14} color={COLORS.white} />}
                  onPress={() => {
                    if (isBusy) return;
                    setRejectReason('');
                    setRejectTarget({
                      kind: 'order',
                      id: o.id,
                      label: o.orderNumber,
                    });
                  }}
                />
              </View>
            </Card>
          );
        })}

        {pendingLeaves.map((lv) => {
          const isBusy = submittingId === lv.id;
          const appliedAt = formatApprovalTimestamp(lv.appliedAt);
          const handover = formatApprovalTimestamp(lv.handoverNote);
          const conflicts = getConflictingTasksForLeave(
            allTasks,
            lv.employeeId,
            lv.fromDate,
            lv.toDate
          );
          const hasConflicts = conflicts.length > 0;
          return (
            <Card key={lv.id}>
              <StatusPill label="Leave Request" tone="accent" hideDot />
              <Text style={styles.title}>
                {lv.employeeName} — {lv.leaveType} ({lv.daysCount}d)
              </Text>
              <Text style={styles.meta}>
                {lv.fromDate} → {lv.toDate}
                {appliedAt ? ` • Applied ${appliedAt}` : ''}
              </Text>
              {lv.reason ? <Text style={styles.meta}>{lv.reason}</Text> : null}
              {handover ? (
                <Text style={styles.metaStrong}>Handover: {handover}</Text>
              ) : null}
              {hasConflicts ? (
                <View style={styles.conflictRow}>
                  <AlertTriangle size={12} color={COLORS.warningFg} />
                  <Text style={styles.conflictText}>
                    {conflicts.length} conflicting task
                    {conflicts.length === 1 ? '' : 's'} — resolve before approving
                  </Text>
                </View>
              ) : null}
              <View style={styles.btnRow}>
                <Button
                  label={
                    isBusy
                      ? 'Processing…'
                      : hasConflicts
                      ? 'Review Conflicts'
                      : 'Approve'
                  }
                  size="sm"
                  variant={hasConflicts ? 'outline' : 'success'}
                  disabled={isBusy}
                  icon={
                    isBusy ? (
                      <ActivityIndicator
                        size="small"
                        color={hasConflicts ? COLORS.warningFg : COLORS.white}
                      />
                    ) : hasConflicts ? (
                      <AlertTriangle size={14} color={COLORS.warningFg} />
                    ) : (
                      <Check size={14} color={COLORS.white} />
                    )
                  }
                  onPress={() => {
                    if (!user || isBusy) return;
                    if (hasConflicts) {
                      router.push({
                        pathname: '/(app)/leaves',
                        params: { reviewLeaveId: lv.id },
                      } as any);
                      return;
                    }
                    runWithGuard(lv.id, () => {
                      const res = reviewLeave(
                        lv.id,
                        'Approved',
                        { user, directReportIds, tenant },
                        'Approved'
                      );
                      if (!res.ok) {
                        addToast({
                          title: 'Failed to approve leave',
                          description: res.error,
                          tone: 'error',
                        });
                        return;
                      }
                      addToast({ title: 'Leave approved', tone: 'success' });
                    });
                  }}
                />
                <Button
                  label="Reject"
                  size="sm"
                  variant="danger"
                  disabled={isBusy}
                  icon={<X size={14} color={COLORS.white} />}
                  onPress={() => {
                    if (isBusy) return;
                    setRejectReason('');
                    setRejectTarget({
                      kind: 'leave',
                      id: lv.id,
                      label: lv.employeeName,
                    });
                  }}
                />
              </View>
            </Card>
          );
        })}

        {pendingAttendance.map((a) => {
          const isBusy = submittingId === a.id;
          return (
            <Card key={a.id}>
              <StatusPill label="Attendance Correction" tone="warning" hideDot />
              <Text style={styles.title}>
                {a.employeeName} • {a.date}
              </Text>
              <Text style={styles.meta}>
                Requested Out: {a.correctionRequested?.requestedCheckOut} •{' '}
                {a.correctionRequested?.reason}
              </Text>
              <View style={styles.btnRow}>
                <Button
                  label={isBusy ? 'Processing…' : 'Approve'}
                  size="sm"
                  variant="success"
                  disabled={isBusy}
                  icon={
                    isBusy ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <Check size={14} color={COLORS.white} />
                    )
                  }
                  onPress={() => {
                    if (!user || isBusy) return;
                    runWithGuard(a.id, () => {
                      const res = reviewAttendance(a.id, 'Approved', {
                        user,
                        directReportIds,
                        tenant,
                      });
                      if (!res.ok) {
                        addToast({
                          title: res.error ?? 'Unable to approve correction',
                          tone: 'error',
                        });
                        return;
                      }
                      addToast({ title: 'Attendance updated', tone: 'success' });
                    });
                  }}
                />
                <Button
                  label="Reject"
                  size="sm"
                  variant="danger"
                  disabled={isBusy}
                  icon={<X size={14} color={COLORS.white} />}
                  onPress={() => {
                    if (!user || isBusy) return;
                    runWithGuard(a.id, () => {
                      const res = reviewAttendance(a.id, 'Rejected', {
                        user,
                        directReportIds,
                        tenant,
                      });
                      if (!res.ok) {
                        addToast({
                          title: res.error ?? 'Unable to reject correction',
                          tone: 'error',
                        });
                        return;
                      }
                      addToast({
                        title: 'Correction rejected',
                        tone: 'warning',
                      });
                    });
                  }}
                />
              </View>
            </Card>
          );
        })}
      </ScrollView>

      <BottomSheet
        visible={!!rejectTarget}
        title={
          rejectTarget?.kind === 'order'
            ? `Cancel ${rejectTarget.label}`
            : `Reject ${rejectTarget?.label ?? ''}`
        }
        onClose={handleCloseReject}
      >
        <Input
          label="Reason *"
          value={rejectReason}
          onChangeText={setRejectReason}
          multiline
          placeholder="Specify reason for declining..."
        />
        <Button
          label={
            rejectTarget?.kind === 'order'
              ? 'Confirm Cancellation'
              : 'Confirm Rejection'
          }
          variant="danger"
          fullWidth
          disabled={!!submittingId && rejectTarget?.id === submittingId}
          style={{ marginTop: 16 }}
          onPress={handleConfirmReject}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  cardBodyPressable: { gap: 2 },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  amount: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  restrictedText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  title: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 6,
  },
  meta: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  metaStrong: {
    fontSize: 11,
    color: COLORS.textPrimary,
    fontWeight: '600',
    marginTop: 3,
    lineHeight: 16,
  },
  conflictRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  conflictText: {
    fontSize: 11,
    color: COLORS.warningFg,
    fontWeight: '600',
    flex: 1,
  },
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
});
