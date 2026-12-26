import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, Plus, Search, Trash2 } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import {
  computeLineTotalInclusive,
  DEFAULT_DELIVERY_TIMELINE,
  DISCOUNT_APPROVAL_THRESHOLD,
  MAX_DISCOUNT_PCT,
  requiresDiscountApproval,
  resolvePostHydrationSkuSelection,
  validateQuotationDates,
  validateQuotationLine,
  validateQuotationLines,
} from '@/services/quotations';
import { getPermittedWarehousesForActor } from '@/services/salesOrders';
import { computeDocumentTotals } from '@/data/sampleData';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { getAvailableStock, useSalesStore, WAREHOUSES } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { CommercialLineItem } from '@/types/erp';
import { formatTenantCurrency } from '@/utils/currency';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';

interface LineDraftText {
  quantity: string;
  unitPrice: string;
  discountPct: string;
}

export const CreateQuotationScreen: React.FC<{ quoteId?: string; initialCustomerId?: string }> = ({
  quoteId,
  initialCustomerId,
}) => {
  const router = useRouter();
  const { user, tenant, accent, scopeOf, directReportIds } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allCustomers = useCrmStore((s) => s.customers);
  const customers = useMemo(
    () =>
      filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds).filter(
        (c) => c.status === 'Active'
      ),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const products = useSalesStore((s) => s.products);
  const salesTenantId = useSalesStore((s) => s.tenantId);
  const stockBalances = useSalesStore((s) => s.stockBalances);
  const existingQuote = useSalesStore((s) =>
    quoteId ? s.quotations.find((q) => q.id === quoteId) : undefined
  );
  const createQuotation = useSalesStore((s) => s.createQuotation);
  const updateDraftQuotation = useSalesStore((s) => s.updateDraftQuotation);

  const isEdit = !!quoteId;
  const today = getTodayIsoDate(tenant?.timezone);
  const fmt = (amt: number) => formatTenantCurrency(tenant, amt);

  const qScope = scopeOf('quotations');
  const existingWarehouseSet = useMemo(
    () => new Set(existingQuote?.warehouseId ? [existingQuote.warehouseId] : []),
    [existingQuote?.warehouseId]
  );
  const warehouseOptions = useMemo(
    () =>
      getPermittedWarehousesForActor(
        tenant,
        user,
        qScope,
        WAREHOUSES,
        existingWarehouseSet
      ),
    [tenant, user, qScope, existingWarehouseSet]
  );

  const resolvedInitialCustomerId =
    existingQuote?.customerId ??
    (initialCustomerId && customers.some((c) => c.id === initialCustomerId)
      ? initialCustomerId
      : customers[0]?.id ?? '');
  const [customerId, setCustomerId] = useState(resolvedInitialCustomerId);
  const [warehouseId, setWarehouseId] = useState<string>(
    existingQuote?.warehouseId ?? warehouseOptions[0]?.id ?? ''
  );
  const [quoteDate, setQuoteDate] = useState(existingQuote?.quoteDate ?? today);
  const [validUntil, setValidUntil] = useState(existingQuote?.validUntil ?? shiftIsoDate(today, 14));
  const [skuSearch, setSkuSearch] = useState('');
  const [selectedSku, setSelectedSku] = useState(products[0]?.variants[0]?.id ?? '');
  const [qty, setQty] = useState('20');
  const [priceInput, setPriceInput] = useState(
    products[0]?.variants[0] ? String(products[0].variants[0].sellingPrice) : ''
  );
  const [discPct, setDiscPct] = useState('0');
  const [terms, setTerms] = useState(existingQuote?.terms ?? 'Net 30 Days');
  const [deliveryTimeline, setDeliveryTimeline] = useState(
    existingQuote?.deliveryTimeline ?? DEFAULT_DELIVERY_TIMELINE
  );
  const [notes, setNotes] = useState(existingQuote?.notes ?? '');
  const [lines, setLines] = useState<CommercialLineItem[]>(existingQuote?.lines ?? []);
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraftText>>(() => {
    const map: Record<string, LineDraftText> = {};
    (existingQuote?.lines ?? []).forEach((l) => {
      map[l.id] = {
        quantity: String(l.quantity),
        unitPrice: String(l.unitPrice),
        discountPct: String(l.discountPct),
      };
    });
    return map;
  });
  const [formError, setFormError] = useState<string | null>(null);

  const activeTenantId = tenant?.id ?? null;
  const isSalesHydratedForTenant = Boolean(activeTenantId && salesTenantId === activeTenantId);
  const tenantProducts = useMemo(
    () => (isSalesHydratedForTenant ? products : []),
    [isSalesHydratedForTenant, products]
  );

  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      const nextToday = getTodayIsoDate(tenant?.timezone);
      setCustomerId('');
      setWarehouseId(warehouseOptions[0]?.id ?? '');
      setQuoteDate(nextToday);
      setValidUntil(shiftIsoDate(nextToday, 14));
      setSkuSearch('');
      setSelectedSku('');
      setQty('20');
      setPriceInput('');
      setDiscPct('0');
      setTerms('Net 30 Days');
      setDeliveryTimeline(DEFAULT_DELIVERY_TIMELINE);
      setNotes('');
      setLines([]);
      setLineDrafts({});
      setFormError(null);
    }
  }, [activeTenantId, tenant?.timezone, warehouseOptions]);

  useEffect(() => {
    const next = resolvePostHydrationSkuSelection({
      isHydratedForTenant: isSalesHydratedForTenant,
      products: tenantProducts,
      selectedSku,
      priceInput,
    });
    if (next.changed) {
      setSelectedSku(next.selectedSku);
      setPriceInput(next.priceInput);
    }
  }, [isSalesHydratedForTenant, tenantProducts, selectedSku, priceInput]);

  useEffect(() => {
    if (!isEdit && !customers.some((c) => c.id === customerId)) {
      setCustomerId(customers[0]?.id ?? '');
    }
  }, [customers, customerId, isEdit]);

  useEffect(() => {
    if (!isEdit && warehouseOptions.length > 0 && !warehouseOptions.some((w) => w.id === warehouseId)) {
      setWarehouseId(warehouseOptions[0].id);
    }
  }, [warehouseOptions, warehouseId, isEdit]);

  const variantChoices = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    return tenantProducts.flatMap((p) =>
      p.variants
        .filter((v) => !q || v.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        .map((v) => ({ product: p, variant: v, avail: getAvailableStock(stockBalances, v.id, warehouseId) }))
    );
  }, [tenantProducts, stockBalances, warehouseId, skuSearch]);

  // Edit guards: do not trust route ID
  if (isEdit && !existingQuote) {
    return (
      <View style={styles.root}>
        <AppHeader title="Edit Quotation" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState
              title="Quotation not found"
              description="This draft could not be located in the active tenant."
              action={
                <Button
                  label="Back to Quotations"
                  size="sm"
                  accentColor={accent}
                  onPress={() => router.replace('/(app)/quotations')}
                />
              }
            />
          </Card>
        </View>
      </View>
    );
  }
  if (isEdit && existingQuote && !isRecordInScope(existingQuote, user, scopeOf('quotations'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Edit Quotation" />;
  }
  if (isEdit && existingQuote && (existingQuote.status !== 'Draft' || existingQuote.convertedOrderId)) {
    return (
      <View style={styles.root}>
        <AppHeader title="Edit Not Allowed" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState
              title="Only Draft quotations can be edited"
              description={`${existingQuote.quoteNumber} is currently "${existingQuote.convertedOrderId ? 'Converted' : existingQuote.status}" and cannot be edited.`}
              action={
                <Button
                  label="View Quotation"
                  size="sm"
                  accentColor={accent}
                  onPress={() => router.replace(`/(app)/quotations/${existingQuote.id}`)}
                />
              }
            />
          </Card>
        </View>
      </View>
    );
  }

  const handleSelectSku = (variantId: string) => {
    setSelectedSku(variantId);
    const hit = variantChoices.find((c) => c.variant.id === variantId);
    if (hit) {
      setPriceInput(String(hit.variant.sellingPrice));
    }
    setFormError(null);
  };

  const handleAddLine = () => {
    setFormError(null);
    const hit = variantChoices.find((c) => c.variant.id === selectedSku);
    if (!hit) {
      setFormError('Select a valid garment SKU before adding a line item.');
      return;
    }
    const parsedQty = Number(qty.trim());
    const parsedPrice = priceInput.trim() === '' ? hit.variant.sellingPrice : Number(priceInput.trim());
    const parsedDisc = discPct.trim() === '' ? 0 : Number(discPct.trim());

    const candidate: CommercialLineItem = {
      id: `ql-${Date.now()}-${lines.length}`,
      productId: hit.product.id,
      productName: hit.product.name,
      variantId: hit.variant.id,
      sku: hit.variant.sku,
      unit: hit.product.unit,
      quantity: parsedQty,
      unitPrice: parsedPrice,
      discountPct: parsedDisc,
      taxPct: hit.product.taxPercent,
    };

    const lineCheck = validateQuotationLine(candidate);
    if (!lineCheck.ok) {
      setFormError(lineCheck.error);
      return;
    }

    setLines((prev) => [...prev, candidate]);
    setLineDrafts((prev) => ({
      ...prev,
      [candidate.id]: {
        quantity: String(parsedQty),
        unitPrice: String(parsedPrice),
        discountPct: String(parsedDisc),
      },
    }));
  };

  const updateLineField = (lineId: string, field: keyof LineDraftText, raw: string) => {
    setFormError(null);
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        ...(prev[lineId] ?? { quantity: '', unitPrice: '', discountPct: '' }),
        [field]: raw,
      },
    }));
    const trimmed = raw.trim();
    const numeric = trimmed === '' ? NaN : Number(trimmed);
    setLines((prev) =>
      prev.map((l) => (l.id === lineId ? { ...l, [field]: numeric } : l))
    );
  };

  const removeLine = (lineId: string) => {
    setLines((prev) => prev.filter((x) => x.id !== lineId));
    setLineDrafts((prev) => {
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setFormError(null);
  };

  const totals = computeDocumentTotals(
    lines.map((l) => ({
      ...l,
      quantity: Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 0,
      unitPrice: Number.isFinite(l.unitPrice) && l.unitPrice >= 0 ? l.unitPrice : 0,
      discountPct: Number.isFinite(l.discountPct) && l.discountPct >= 0 && l.discountPct <= MAX_DISCOUNT_PCT ? l.discountPct : 0,
    }))
  );
  const needsApproval = requiresDiscountApproval(lines);
  const selectedWarehouse = warehouseOptions.find((w) => w.id === warehouseId);

  const handleSave = () => {
    setFormError(null);
    if (!user || !tenant) {
      setFormError('Authentication required.');
      return;
    }
    const cust = customers.find((c) => c.id === customerId);
    if (!cust) {
      setFormError('Please select an active customer within your scope.');
      return;
    }
    if (!selectedWarehouse) {
      setFormError('Please select a fulfilment warehouse.');
      return;
    }
    const dateCheck = validateQuotationDates({ quoteDate, validUntil, today });
    if (!dateCheck.ok) {
      setFormError(dateCheck.error);
      return;
    }
    const linesCheck = validateQuotationLines(lines);
    if (!linesCheck.ok) {
      setFormError(linesCheck.error);
      return;
    }

    const ctx = {
      actor: user,
      tenant,
      customers: allCustomers,
      directReportIds,
      employees,
    };

    if (isEdit && existingQuote) {
      const res = updateDraftQuotation(
        existingQuote.id,
        {
          customerId: cust.id,
          customerName: cust.businessName,
          warehouseId: selectedWarehouse.id,
          warehouseName: selectedWarehouse.name,
          quoteDate: dateCheck.quoteDate,
          validUntil: dateCheck.validUntil,
          deliveryTimeline: deliveryTimeline.trim(),
          lines,
          terms: terms.trim() || 'Net 30 Days',
          notes,
        },
        ctx
      );
      if (!res.ok) {
        setFormError(res.error ?? 'Cannot update quotation.');
        addToast({ title: 'Cannot update quotation', description: res.error, tone: 'error' });
        return;
      }
      addToast({ title: `Updated ${existingQuote.quoteNumber}`, tone: 'success' });
      router.replace(`/(app)/quotations/${existingQuote.id}`);
      return;
    }

    const resolvedBranchId = user.branchId ?? tenant.branches[0]?.id ?? '';
    if (!resolvedBranchId) {
      setFormError('No valid branch is configured for your account or tenant.');
      return;
    }

    const res = createQuotation(
      {
        customerId: cust.id,
        customerName: cust.businessName,
        ownerId: user.id,
        ownerName: user.name,
        reportingManagerId: user.reportingManagerId,
        branchId: resolvedBranchId,
        storeId: user.storeId,
        warehouseId: selectedWarehouse.id,
        warehouseName: selectedWarehouse.name,
        quoteDate: dateCheck.quoteDate,
        validUntil: dateCheck.validUntil,
        deliveryTimeline: deliveryTimeline.trim() || DEFAULT_DELIVERY_TIMELINE,
        lines,
        terms: terms.trim() || 'Net 30 Days',
        notes,
      },
      ctx
    );
    if (!res.ok || !res.data) {
      setFormError(res.error ?? 'Could not create quotation.');
      addToast({ title: 'Could not create quotation', description: res.error, tone: 'error' });
      return;
    }
    addToast({
      title: `Created ${res.data.quoteNumber}`,
      description: needsApproval
        ? `Discount > ${DISCOUNT_APPROVAL_THRESHOLD}% flagged for manager approval.`
        : 'Ready to send to customer.',
      tone: 'success',
    });
    router.replace(`/(app)/quotations/${res.data.id}`);
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isEdit ? `Edit ${existingQuote?.quoteNumber ?? 'Draft'}` : 'New Quotation'}
        subtitle={`Discounts above ${DISCOUNT_APPROVAL_THRESHOLD}% require approval (max ${MAX_DISCOUNT_PCT}%)`}
        showBack
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {formError ? (
            <View style={styles.errorBanner}>
              <AlertTriangle size={15} color={COLORS.dangerFg} />
              <Text style={styles.errorBannerText}>{formError}</Text>
            </View>
          ) : null}

          <Card style={{ gap: 12 }}>
            <CardHeader title="1. Customer & Warehouse" />
            <Text style={styles.fieldLabel}>Customer</Text>
            <View style={styles.chips}>
              {customers.length === 0 ? (
                <Text style={styles.lineMeta}>No active customers in your scope.</Text>
              ) : (
                customers.map((c) => {
                  const active = c.id === customerId;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => {
                        setCustomerId(c.id);
                        setFormError(null);
                      }}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                        {c.businessName}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>

            <Text style={styles.fieldLabel}>Fulfilment Warehouse</Text>
            <View style={styles.chips}>
              {warehouseOptions.length === 0 ? (
                <Text style={styles.lineMeta}>No warehouses available in your scope.</Text>
              ) : (
                warehouseOptions.map((w) => {
                  const active = w.id === warehouseId;
                  return (
                    <Pressable
                      key={w.id}
                      onPress={() => {
                        setWarehouseId(w.id);
                        setFormError(null);
                      }}
                      style={[
                        styles.chip,
                        active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                      ]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{w.name}</Text>
                    </Pressable>
                  );
                })
              )}
            </View>

            <View style={styles.inlineRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.fieldLabel}>Quote Date</Text>
                <DatePickerField
                  value={quoteDate}
                  allowClear={false}
                  accentColor={accent}
                  timeZone={tenant?.timezone}
                  accessibilityLabel="Select Quote Date"
                  onChange={(iso) => {
                    setQuoteDate(iso);
                    const check = validateQuotationDates({ quoteDate: iso, validUntil, today });
                    setFormError(check.ok ? null : check.error);
                  }}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.fieldLabel}>Valid Until</Text>
                <DatePickerField
                  value={validUntil}
                  allowClear={false}
                  accentColor={accent}
                  timeZone={tenant?.timezone}
                  accessibilityLabel="Select Valid Until Date"
                  onChange={(iso) => {
                    setValidUntil(iso);
                    const check = validateQuotationDates({ quoteDate, validUntil: iso, today });
                    setFormError(check.ok ? null : check.error);
                  }}
                />
              </View>
            </View>
          </Card>

          <Card style={{ gap: 12 }}>
            <CardHeader
              title="2. Add Garment SKUs"
              subtitle={`Stock shown for ${selectedWarehouse?.name ?? 'selected warehouse'}`}
            />
            <Input
              placeholder="Search SKU or product name..."
              value={skuSearch}
              onChangeText={setSkuSearch}
              leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {variantChoices.map(({ variant, avail }) => {
                const active = variant.id === selectedSku;
                return (
                  <Pressable
                    key={variant.id}
                    onPress={() => handleSelectSku(variant.id)}
                    style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                      {variant.sku} • {fmt(variant.sellingPrice)} • Avail: {avail}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.inlineRow}>
              <Input
                label="Quantity"
                value={qty}
                onChangeText={(val) => {
                  setQty(val);
                  setFormError(null);
                }}
                keyboardType="number-pad"
                containerStyle={{ flex: 1 }}
              />
              <Input
                label="Unit Price"
                value={priceInput}
                onChangeText={(val) => {
                  setPriceInput(val);
                  setFormError(null);
                }}
                keyboardType="decimal-pad"
                containerStyle={{ flex: 1 }}
              />
              <Input
                label={`Disc % (≤${MAX_DISCOUNT_PCT})`}
                value={discPct}
                onChangeText={(val) => {
                  setDiscPct(val);
                  setFormError(null);
                }}
                keyboardType="decimal-pad"
                containerStyle={{ flex: 1 }}
              />
            </View>

            {(() => {
              const hit = variantChoices.find((c) => c.variant.id === selectedSku);
              if (!hit) return null;
              const pQty = Number(qty.trim());
              const pPrice = priceInput.trim() === '' ? hit.variant.sellingPrice : Number(priceInput.trim());
              const pDisc = discPct.trim() === '' ? 0 : Number(discPct.trim());
              const valid =
                Number.isFinite(pQty) &&
                pQty > 0 &&
                Number.isFinite(pPrice) &&
                pPrice >= 0 &&
                Number.isFinite(pDisc) &&
                pDisc >= 0 &&
                pDisc <= MAX_DISCOUNT_PCT;
              return (
                <View style={styles.lineTotalRow}>
                  <Text style={styles.lineMeta}>
                    Tax {hit.product.taxPercent}% • Preview Line Total (incl. tax)
                  </Text>
                  <Text style={styles.lineTotalVal}>
                    {valid
                      ? fmt(
                          computeLineTotalInclusive({
                            quantity: pQty,
                            unitPrice: pPrice,
                            discountPct: pDisc,
                            taxPct: hit.product.taxPercent,
                          })
                        )
                      : '—'}
                  </Text>
                </View>
              );
            })()}

            <Button
              label="Add Line Item"
              variant="outline"
              icon={<Plus size={15} color={COLORS.textPrimary} />}
              onPress={handleAddLine}
            />

            {lines.length > 0 ? (
              <View style={{ gap: 8, marginTop: 4 }}>
                {lines.map((l) => {
                  const avail = getAvailableStock(stockBalances, l.variantId, warehouseId);
                  const draft = lineDrafts[l.id] ?? {
                    quantity: String(l.quantity),
                    unitPrice: String(l.unitPrice),
                    discountPct: String(l.discountPct),
                  };
                  const lineCheck = validateQuotationLine(l);
                  const lineTotal = lineCheck.ok ? computeLineTotalInclusive(l) : null;
                  return (
                    <View key={l.id} style={styles.lineItem}>
                      <View style={styles.lineTop}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.lineTitle}>{l.productName} ({l.sku})</Text>
                          <Text style={styles.lineMeta}>
                            {l.unit} • Tax {l.taxPct}% • Avail {avail}
                          </Text>
                        </View>
                        <Pressable onPress={() => removeLine(l.id)} accessibilityLabel={`Remove ${l.sku}`}>
                          <Trash2 size={16} color={COLORS.danger} />
                        </Pressable>
                      </View>
                      <View style={styles.inlineRow}>
                        <Input
                          label="Qty"
                          value={draft.quantity}
                          keyboardType="number-pad"
                          onChangeText={(val) => updateLineField(l.id, 'quantity', val)}
                          containerStyle={{ flex: 1 }}
                        />
                        <Input
                          label="Unit Price"
                          value={draft.unitPrice}
                          keyboardType="decimal-pad"
                          onChangeText={(val) => updateLineField(l.id, 'unitPrice', val)}
                          containerStyle={{ flex: 1 }}
                        />
                        <Input
                          label="Disc %"
                          value={draft.discountPct}
                          keyboardType="decimal-pad"
                          onChangeText={(val) => updateLineField(l.id, 'discountPct', val)}
                          containerStyle={{ flex: 1 }}
                        />
                      </View>
                      <View style={styles.lineTotalRow}>
                        <Text style={lineTotal === null ? styles.lineErrText : styles.lineMeta}>
                          {lineTotal === null
                            ? validateQuotationLine(l).ok
                              ? ''
                              : (validateQuotationLine(l) as { ok: false; error: string }).error
                            : `Line Total (incl. ${l.taxPct}% tax)`}
                        </Text>
                        <Text style={styles.lineTotalVal}>
                          {lineTotal === null ? '—' : fmt(lineTotal)}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </Card>

          <Card style={{ gap: 12 }}>
            <CardHeader title="3. Terms & Summary" />
            <Input label="Payment Terms" value={terms} onChangeText={setTerms} />
            <Input
              label="Delivery Timeline"
              value={deliveryTimeline}
              onChangeText={setDeliveryTimeline}
              placeholder={DEFAULT_DELIVERY_TIMELINE}
            />
            <Input
              label="Notes"
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholder="Delivery notes or discount reason..."
            />

            <View style={styles.totalsBox}>
              <View style={styles.totRow}>
                <Text style={styles.totLabel}>Subtotal</Text>
                <Text style={styles.totVal}>{fmt(totals.subtotal)}</Text>
              </View>
              <View style={styles.totRow}>
                <Text style={styles.totLabel}>Discount</Text>
                <Text style={styles.totVal}>-{fmt(totals.discountTotal)}</Text>
              </View>
              <View style={styles.totRow}>
                <Text style={styles.totLabel}>GST Tax</Text>
                <Text style={styles.totVal}>{fmt(totals.taxTotal)}</Text>
              </View>
              <View style={[styles.totRow, styles.totGrand]}>
                <Text style={styles.grandLabel}>Grand Total</Text>
                <Text style={styles.grandVal}>{fmt(totals.grandTotal)}</Text>
              </View>
            </View>

            {needsApproval ? (
              <Text style={styles.warnText}>
                Note: Discount exceeds {DISCOUNT_APPROVAL_THRESHOLD}% threshold. Sales Manager approval will be required before sending or conversion.
              </Text>
            ) : null}

            <Button
              label={isEdit ? 'Save Draft Changes' : 'Save Draft Quotation'}
              size="lg"
              fullWidth
              accentColor={accent}
              onPress={handleSave}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerFg,
  },
  errorBannerText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.dangerFg },
  fieldLabel: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  inlineRow: { flexDirection: 'row', gap: 8 },
  lineItem: {
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  lineTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  lineTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  lineMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  lineErrText: { flex: 1, fontSize: 11, color: COLORS.dangerFg, fontWeight: '600', marginRight: 8 },
  lineTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  lineTotalVal: { fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totalsBox: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: 6,
  },
  totRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  totVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totGrand: { marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  grandLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  grandVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  warnText: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.warningFg,
    backgroundColor: COLORS.warningSoft,
    padding: 10,
    borderRadius: RADIUS.md,
  },
});
