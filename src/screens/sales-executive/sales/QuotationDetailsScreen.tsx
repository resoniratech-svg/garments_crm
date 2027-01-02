import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, ClipboardCheck, Clock, Edit3, FileText, Send, Share2, X } from 'lucide-react-native';
import { TenantLogoMark } from '@/components/branding/Logos';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { isRecordInScope } from '@/services/permissions';
import { computeLineTotalInclusive, resolveQuotationDisplayDate } from '@/services/quotations';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';

export const QuotationDetailsScreen: React.FC<{ quoteId: string }> = ({ quoteId }) => {
  const router = useRouter();
  const { user, tenant, can, accent, scopeOf, directReportIds } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const allCustomers = useCrmStore((s) => s.customers);
  const addToast = useAuthStore((s) => s.addToast);
  const quote = useSalesStore((s) => s.quotations.find((q) => q.id === quoteId));
  const linkedOrder = useSalesStore((s) =>
    quote?.convertedOrderId ? s.orders.find((o) => o.id === quote.convertedOrderId) : undefined
  );
  const updateStatus = useSalesStore((s) => s.updateQuotationStatus);
  const convertToOrder = useSalesStore((s) => s.convertQuotationToOrder);

  const [rejectMode, setRejectMode] = useState<'discount' | 'customer' | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [expireConfirmOpen, setExpireConfirmOpen] = useState(false);

  const activeTenantId = tenant?.id ?? null;
  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setRejectMode(null);
      setRejectReason('');
      setPreviewOpen(false);
      setExpireConfirmOpen(false);
    }
  }, [activeTenantId]);

  if (!quote) {
    return (
      <View style={styles.root}>
        <AppHeader title="Quotation Details" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card><EmptyState title="Quotation not found" description="Unable to locate this record." /></Card>
        </View>
      </View>
    );
  }

  if (!isRecordInScope(quote, user, scopeOf('quotations'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Quotation Record" />;
  }

  const canApprove = can('quotations', 'approve');
  const canEdit = can('quotations', 'edit');
  const canConvert = can('sales_orders', 'create');
  const isOwner = user?.id === quote.ownerId;
  const isAdmin =
    user?.roleCategory === 'company_super_admin' || user?.roleCategory === 'company_admin';
  const fmt = (amt: number) => formatTenantCurrency(tenant, amt);

  const ctx = {
    actor: user,
    tenant,
    customers: allCustomers,
    directReportIds,
    employees,
    warehouses: WAREHOUSES,
  };

  const customer = allCustomers.find((c) => c.id === quote.customerId);
  const displayQuoteDate = resolveQuotationDisplayDate(quote);
  const customerContactLine = [customer?.city, customer?.phone].filter(Boolean).join(' • ');

  const handleShare = async () => {
    const linesText = quote.lines
      .map(
        (l) =>
          `- ${l.productName} (${l.sku}): ${l.quantity} ${l.unit} × ${fmt(l.unitPrice)} | Disc ${l.discountPct}% | Tax ${l.taxPct}% | Total ${fmt(computeLineTotalInclusive(l))}`
      )
      .join('\n');
    const headerLines = [
      tenant?.name ?? '',
      tenant?.legalName ? `${tenant.legalName}` : '',
      `${quote.quoteNumber} — ${quote.customerName}`,
      customerContactLine ? `Customer: ${customerContactLine}` : '',
      customer?.taxId ? `GSTIN / Tax ID: ${customer.taxId}` : '',
      `Status: ${quote.status}`,
      `Quote Date: ${displayQuoteDate}`,
      `Valid Until: ${quote.validUntil}`,
      quote.warehouseName ? `Warehouse: ${quote.warehouseName}` : '',
      `Sales Rep: ${quote.ownerName}`,
      `Payment Terms: ${quote.terms}`,
      quote.deliveryTimeline ? `Delivery Timeline: ${quote.deliveryTimeline}` : '',
      quote.notes ? `Notes: ${quote.notes}` : '',
    ].filter(Boolean);
    await Share.share({
      title: quote.quoteNumber,
      message: `${headerLines.join('\n')}\n\nLine Items:\n${linesText}\n\nSubtotal: ${fmt(quote.subtotal)}\nDiscount: -${fmt(quote.discountTotal)}\nTax: ${fmt(quote.taxTotal)}\nGrand Total: ${fmt(quote.grandTotal)}\n\nTerms & Conditions:\n1. Prices are valid until ${quote.validUntil}.\n2. Stock is reserved upon Sales Order confirmation.`,
    });
  };

  const handleConfirmReject = () => {
    if (!rejectReason.trim()) {
      addToast({ title: 'Enter rejection reason', tone: 'warning' });
      return;
    }
    const res = updateStatus(
      quote.id,
      'Rejected',
      rejectMode === 'discount' ? 'Rejected' : undefined,
      rejectReason.trim(),
      ctx
    );
    if (!res.ok) {
      addToast({ title: 'Action blocked', description: res.error, tone: 'error' });
      return;
    }
    setRejectMode(null);
    setRejectReason('');
    addToast({ title: 'Quotation rejected', tone: 'warning' });
  };

  const handleConfirmExpire = () => {
    setExpireConfirmOpen(false);
    const res = updateStatus(quote.id, 'Expired', undefined, undefined, ctx);
    if (!res.ok) {
      addToast({ title: 'Cannot expire', description: res.error, tone: 'error' });
      return;
    }
    addToast({ title: `${quote.quoteNumber} marked Expired`, tone: 'warning' });
  };

  const showDiscountActions =
    canApprove &&
    quote.status === 'Draft' &&
    quote.approvalStatus === 'Pending' &&
    !quote.convertedOrderId &&
    (isAdmin || !isOwner);

  const showMarkSent =
    canEdit &&
    quote.status === 'Draft' &&
    quote.approvalStatus !== 'Pending' &&
    quote.approvalStatus !== 'Rejected' &&
    !quote.convertedOrderId;

  const showSentActions =
    canEdit && quote.status === 'Sent' && !quote.convertedOrderId;

  const showConvert =
    canConvert &&
    !quote.convertedOrderId &&
    quote.status === 'Accepted' &&
    quote.approvalStatus !== 'Pending' &&
    quote.approvalStatus !== 'Rejected';

  return (
    <View style={styles.root}>
      <AppHeader
        title={quote.quoteNumber}
        subtitle={quote.customerName}
        showBack
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button
              label="Preview"
              size="sm"
              variant="outline"
              icon={<FileText size={13} color={COLORS.textPrimary} />}
              onPress={() => setPreviewOpen(true)}
            />
            {canEdit && quote.status === 'Draft' && !quote.convertedOrderId ? (
              <Button
                label="Edit"
                size="sm"
                variant="outline"
                icon={<Edit3 size={13} color={COLORS.textPrimary} />}
                onPress={() => router.push(`/(app)/quotations/create?id=${quote.id}`)}
              />
            ) : null}
          </View>
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{quote.customerName}</Text>
              <Text style={styles.meta}>
                Owner: {quote.ownerName} • Quote Date: {displayQuoteDate} • Valid until {quote.validUntil}
                {quote.warehouseName ? ` • ${quote.warehouseName}` : ''}
              </Text>
            </View>
            <StatusPill label={quote.status} tone={mapStatusToTone(quote.status)} />
          </View>
          <View style={styles.badgeRow}>
            {quote.approvalRequired ? (
              <StatusPill
                label={`Discount Approval: ${quote.approvalStatus}`}
                tone={
                  quote.approvalStatus === 'Approved'
                    ? 'success'
                    : quote.approvalStatus === 'Rejected'
                      ? 'danger'
                      : 'warning'
                }
              />
            ) : null}
            {quote.convertedOrderId ? (
              <StatusPill
                label={linkedOrder ? `Converted • ${linkedOrder.orderNumber}` : 'Converted'}
                tone="success"
                hideDot
              />
            ) : null}
          </View>
          {quote.rejectionReason ? (
            <Text style={styles.rejectBox}>Reason: {quote.rejectionReason}</Text>
          ) : null}
          <Text style={[styles.meta, { marginTop: 10 }]}>Terms: {quote.terms}</Text>
          {quote.deliveryTimeline ? (
            <Text style={[styles.meta, { marginTop: 4 }]}>Delivery Timeline: {quote.deliveryTimeline}</Text>
          ) : null}
          {quote.notes ? <Text style={[styles.notes, { marginTop: 6 }]}>{quote.notes}</Text> : null}
        </Card>

        <Card>
          <CardHeader title="Line Items" subtitle="Amounts shown include tax" />
          <View style={{ gap: 8 }}>
            {quote.lines.map((l) => (
              <View key={l.id} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lineTitle}>{l.productName}</Text>
                  <Text style={styles.meta}>
                    {l.sku} • {l.quantity} {l.unit}s × {fmt(l.unitPrice)} • Disc {l.discountPct}% • Tax {l.taxPct}%
                  </Text>
                </View>
                <Text style={styles.linePrice}>{fmt(computeLineTotalInclusive(l))}</Text>
              </View>
            ))}
          </View>

          <View style={styles.totals}>
            <View style={styles.totRow}><Text style={styles.totLabel}>Subtotal</Text><Text style={styles.totVal}>{fmt(quote.subtotal)}</Text></View>
            <View style={styles.totRow}><Text style={styles.totLabel}>Discount</Text><Text style={styles.totVal}>-{fmt(quote.discountTotal)}</Text></View>
            <View style={styles.totRow}><Text style={styles.totLabel}>Tax</Text><Text style={styles.totVal}>{fmt(quote.taxTotal)}</Text></View>
            <View style={[styles.totRow, styles.totGrand]}><Text style={styles.grandLabel}>Grand Total</Text><Text style={styles.grandVal}>{fmt(quote.grandTotal)}</Text></View>
          </View>
        </Card>

        <View style={{ gap: 10 }}>
          {showDiscountActions ? (
            <View style={styles.btnRow}>
              <Button
                label="Approve Discount"
                variant="success"
                icon={<Check size={15} color={COLORS.white} />}
                style={{ flex: 1 }}
                onPress={() => {
                  const res = updateStatus(quote.id, 'Draft', 'Approved', undefined, ctx);
                  if (!res.ok) {
                    addToast({ title: 'Approval failed', description: res.error, tone: 'error' });
                    return;
                  }
                  addToast({ title: 'Discount approved — ready to send', tone: 'success' });
                }}
              />
              <Button
                label="Reject"
                variant="danger"
                icon={<X size={15} color={COLORS.white} />}
                style={{ flex: 1 }}
                onPress={() => {
                  setRejectReason('');
                  setRejectMode('discount');
                }}
              />
            </View>
          ) : null}

          {showMarkSent ? (
            <Button
              label="Mark as Sent"
              accentColor={accent}
              icon={<Send size={15} color={COLORS.white} />}
              onPress={() => {
                const res = updateStatus(quote.id, 'Sent', undefined, undefined, ctx);
                if (!res.ok) {
                  addToast({ title: 'Cannot send', description: res.error, tone: 'error' });
                  return;
                }
                addToast({ title: 'Quotation marked Sent', tone: 'info' });
              }}
            />
          ) : null}

          {showSentActions ? (
            <>
              <View style={styles.btnRow}>
                <Button
                  label="Customer Accepted"
                  variant="success"
                  icon={<Check size={15} color={COLORS.white} />}
                  style={{ flex: 1 }}
                  onPress={() => {
                    const res = updateStatus(quote.id, 'Accepted', undefined, undefined, ctx);
                    if (!res.ok) {
                      addToast({ title: 'Cannot accept', description: res.error, tone: 'error' });
                      return;
                    }
                    addToast({ title: 'Marked Accepted — ready to convert', tone: 'success' });
                  }}
                />
                <Button
                  label="Customer Rejected"
                  variant="danger"
                  icon={<X size={15} color={COLORS.white} />}
                  style={{ flex: 1 }}
                  onPress={() => {
                    setRejectReason('');
                    setRejectMode('customer');
                  }}
                />
              </View>
              <Button
                label="Mark Expired"
                variant="outline"
                icon={<Clock size={15} color={COLORS.textPrimary} />}
                onPress={() => setExpireConfirmOpen(true)}
              />
            </>
          ) : null}

          {showConvert ? (
            <Button
              label="Convert to Sales Order"
              variant="primary"
              accentColor={accent}
              icon={<ClipboardCheck size={15} color={COLORS.white} />}
              onPress={() => {
                const res = convertToOrder(quote.id, ctx);
                if (!res.ok || !res.data) {
                  addToast({ title: 'Conversion blocked', description: res.error, tone: 'error' });
                  return;
                }
                addToast({ title: `Converted to ${res.data.orderNumber}`, tone: 'success' });
                router.replace(`/(app)/sales-orders/${res.data.id}`);
              }}
            />
          ) : quote.convertedOrderId ? (
            <Button
              label={linkedOrder ? `View Sales Order (${linkedOrder.orderNumber})` : 'View Linked Sales Order'}
              variant="outline"
              onPress={() => router.push(`/(app)/sales-orders/${quote.convertedOrderId}`)}
            />
          ) : null}
        </View>
      </ScrollView>

      {/* Formatted Quotation Preview BottomSheet */}
      <BottomSheet
        visible={previewOpen}
        title={`Quotation Preview — ${quote.quoteNumber}`}
        subtitle="Formatted summary (shareable as text)"
        onClose={() => setPreviewOpen(false)}
      >
        <View style={styles.docSheet}>
          <View style={styles.docHeader}>
            <View style={styles.docBrand}>
              <TenantLogoMark tenant={tenant} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.docCompany} numberOfLines={2}>
                  {tenant?.name ?? 'Company'}
                </Text>
                {tenant?.legalName ? (
                  <Text style={styles.docSub} numberOfLines={2}>
                    {tenant.legalName}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.docQuoteNo}>{quote.quoteNumber}</Text>
              <Text style={styles.docSub}>Date: {displayQuoteDate}</Text>
              <Text style={styles.docSub}>Valid: {quote.validUntil}</Text>
            </View>
          </View>

          <View style={styles.docMeta}>
            <Text style={styles.docLabel}>Prepared For</Text>
            <Text style={styles.docCustomer}>{quote.customerName}</Text>
            {customerContactLine ? <Text style={styles.docSub}>{customerContactLine}</Text> : null}
            {customer?.taxId ? <Text style={styles.docSub}>GSTIN / Tax ID: {customer.taxId}</Text> : null}
            {quote.warehouseName ? <Text style={styles.docSub}>Warehouse: {quote.warehouseName}</Text> : null}
            <Text style={styles.docSub}>Sales Rep: {quote.ownerName}</Text>
            <Text style={styles.docSub}>Payment Terms: {quote.terms}</Text>
            {quote.deliveryTimeline ? (
              <Text style={styles.docSub}>Delivery Timeline: {quote.deliveryTimeline}</Text>
            ) : null}
            {quote.notes ? <Text style={styles.docSub}>Notes: {quote.notes}</Text> : null}
            <View style={[styles.badgeRow, { marginTop: 6 }]}>
              <StatusPill label={quote.status} tone={mapStatusToTone(quote.status)} />
              {quote.approvalRequired ? (
                <StatusPill
                  label={`Approval: ${quote.approvalStatus}`}
                  tone={
                    quote.approvalStatus === 'Approved'
                      ? 'success'
                      : quote.approvalStatus === 'Rejected'
                        ? 'danger'
                        : 'warning'
                  }
                  hideDot
                />
              ) : null}
            </View>
          </View>

          <View style={styles.docTable}>
            <View style={styles.docTableHead}>
              <Text style={[styles.docTh, { flex: 1.5 }]}>Item</Text>
              <Text style={[styles.docTh, { width: 40, textAlign: 'right' }]}>Qty</Text>
              <Text style={[styles.docTh, { width: 78, textAlign: 'right' }]}>Total</Text>
            </View>
            {quote.lines.map((l) => (
              <View key={l.id} style={styles.docTableRow}>
                <View style={{ flex: 1.5 }}>
                  <Text style={styles.docTdBold}>{l.productName}</Text>
                  <Text style={styles.docSub}>
                    {l.sku} • {fmt(l.unitPrice)} • D {l.discountPct}% • T {l.taxPct}%
                  </Text>
                </View>
                <Text style={[styles.docTd, { width: 40, textAlign: 'right' }]}>{l.quantity}</Text>
                <Text style={[styles.docTdBold, { width: 78, textAlign: 'right' }]}>
                  {fmt(computeLineTotalInclusive(l))}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.docTotals}>
            <View style={styles.totRow}><Text style={styles.totLabel}>Subtotal</Text><Text style={styles.totVal}>{fmt(quote.subtotal)}</Text></View>
            <View style={styles.totRow}><Text style={styles.totLabel}>Discount</Text><Text style={styles.totVal}>-{fmt(quote.discountTotal)}</Text></View>
            <View style={styles.totRow}><Text style={styles.totLabel}>Tax</Text><Text style={styles.totVal}>{fmt(quote.taxTotal)}</Text></View>
            <View style={[styles.totRow, styles.totGrand]}><Text style={styles.grandLabel}>Grand Total</Text><Text style={styles.grandVal}>{fmt(quote.grandTotal)}</Text></View>
          </View>

          <View style={styles.docFooterTerms}>
            <Text style={styles.docLabel}>Terms & Conditions</Text>
            <Text style={styles.docSub}>1. Prices are valid until {quote.validUntil}.</Text>
            <Text style={styles.docSub}>2. Stock is reserved upon Sales Order confirmation.</Text>
          </View>

          {tenant?.name ? (
            <View style={styles.docSignRow}>
              <View style={styles.docSignCol}>
                <Text style={styles.docSignTitle}>Customer Acceptance</Text>
                <View style={styles.docSignLine} />
                <Text style={styles.docSub}>Signature & Stamp</Text>
              </View>
              <View style={[styles.docSignCol, { alignItems: 'flex-end' }]}>
                <Text style={styles.docSignTitle}>For {tenant.name}</Text>
                <View style={styles.docSignLine} />
                <Text style={styles.docSub}>Authorized Signatory</Text>
              </View>
            </View>
          ) : null}
        </View>

        <Button
          label="Share Summary"
          fullWidth
          accentColor={accent}
          icon={<Share2 size={15} color={COLORS.white} />}
          style={{ marginTop: 14 }}
          onPress={handleShare}
        />
      </BottomSheet>

      {/* Mark Expired Confirmation */}
      <ConfirmDialog
        visible={expireConfirmOpen}
        title="Mark Quotation Expired"
        description={`Mark ${quote.quoteNumber} as Expired? Expired quotations can no longer be accepted, rejected, or converted to a Sales Order.`}
        confirmLabel="Mark Expired"
        destructive
        onConfirm={handleConfirmExpire}
        onCancel={() => setExpireConfirmOpen(false)}
      />

      {/* Reject Reason Sheet */}
      <BottomSheet
        visible={!!rejectMode}
        title={rejectMode === 'discount' ? 'Reject Discount Approval' : 'Customer Rejection'}
        onClose={() => setRejectMode(null)}
      >
        <Input
          label="Rejection Reason *"
          value={rejectReason}
          onChangeText={setRejectReason}
          multiline
          placeholder="Specify why this quotation was rejected..."
        />
        <Button
          label="Confirm Rejection"
          variant="danger"
          fullWidth
          style={{ marginTop: 16 }}
          onPress={handleConfirmReject}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  name: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  notes: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 18 },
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
  linePrice: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totals: { marginTop: SPACING.md, gap: 6, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.borderLight },
  totRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  totVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totGrand: { marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  grandLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  grandVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  btnRow: { flexDirection: 'row', gap: 10 },
  docSheet: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 12,
  },
  docHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  docBrand: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  docCompany: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary },
  docQuoteNo: { fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.textPrimary },
  docSub: { fontSize: 10, color: COLORS.textMuted, marginTop: 1 },
  docMeta: { gap: 2 },
  docLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  docCustomer: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  docTable: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, overflow: 'hidden' },
  docTableHead: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  docTh: { fontSize: 10, fontWeight: '700', color: COLORS.textSecondary },
  docTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  docTd: { fontSize: 11, color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  docTdBold: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  docTotals: { gap: 4, paddingTop: 4 },
  docFooterTerms: {
    gap: 2,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  docSignRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  docSignCol: { flex: 1 },
  docSignTitle: { fontSize: 10, fontWeight: '700', color: COLORS.textPrimary },
  docSignLine: {
    height: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    marginBottom: 4,
    width: '85%',
  },
});
