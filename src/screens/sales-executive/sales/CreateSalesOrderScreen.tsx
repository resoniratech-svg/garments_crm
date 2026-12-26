import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, Check, ChevronDown, Plus, Search, Trash2, Warehouse } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { resolvePostHydrationSkuSelection } from '@/services/quotations';
import {
  computeLineTotalInclusive,
  getPermittedWarehousesForActor,
  MAX_DISCOUNT_PCT,
  validateDeliveryDate,
  validateOrderLine,
  validateOrderLines,
} from '@/services/salesOrders';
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

export const CreateSalesOrderScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, accent, scopeOf, directReportIds } = usePermissions();
  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allCustomers = useCrmStore((s) => s.customers);
  const crmTenantId = useCrmStore((s) => s.tenantId);

  const isCrmHydratedForTenant = Boolean(tenant?.id && crmTenantId === tenant.id);
  const customers = useMemo(
    () =>
      isCrmHydratedForTenant
        ? filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds).filter(
            (c) => c.status === 'Active'
          )
        : [],
    [isCrmHydratedForTenant, allCustomers, user, scopeOf, directReportIds]
  );

  const tenantWarehouses = useMemo(
    () =>
      getPermittedWarehousesForActor(
        tenant,
        user,
        scopeOf('sales_orders'),
        WAREHOUSES
      ),
    [tenant, user, scopeOf]
  );

  const products = useSalesStore((s) => s.products);
  const salesTenantId = useSalesStore((s) => s.tenantId);
  const stockBalances = useSalesStore((s) => s.stockBalances);
  const createDirectOrder = useSalesStore((s) => s.createDirectOrder);

  const activeTenantId = tenant?.id ?? null;
  const isSalesHydratedForTenant = Boolean(activeTenantId && salesTenantId === activeTenantId);
  const tenantProducts = useMemo(
    () => (isSalesHydratedForTenant ? products : []),
    [isSalesHydratedForTenant, products]
  );

  const today = getTodayIsoDate(tenant?.timezone);
  const fmt = (amt: number) => formatTenantCurrency(tenant, amt);

  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [customerSheetOpen, setCustomerSheetOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [skuSheetOpen, setSkuSheetOpen] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');

  const [selectedSku, setSelectedSku] = useState(products[0]?.variants[0]?.id ?? '');
  const [qty, setQty] = useState('30');
  const [priceInput, setPriceInput] = useState(
    products[0]?.variants[0] ? String(products[0].variants[0].sellingPrice) : ''
  );
  const [discPct, setDiscPct] = useState('0');

  const lineSeqRef = useRef(0);
  const prevTenantIdRef = useRef<string | null>(tenant?.id ?? null);

  const [paymentTerms, setPaymentTerms] = useState('Net 30 Days');
  const [deliveryDate, setDeliveryDate] = useState(shiftIsoDate(today, 4));
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [lines, setLines] = useState<CommercialLineItem[]>([]);
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraftText>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!customers.some((c) => c.id === customerId)) {
      setCustomerId(customers[0]?.id ?? '');
    }
  }, [customers, customerId]);

  useEffect(() => {
    if (!tenantWarehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId(tenantWarehouses[0]?.id ?? '');
    }
  }, [tenantWarehouses, warehouseId]);

  // Reset form state only on tenant switch so stale cross-tenant selections never persist.
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      const nextToday = getTodayIsoDate(tenant?.timezone);
      setCustomerId('');
      setWarehouseId('');
      setCustomerSheetOpen(false);
      setCustomerSearch('');
      setSkuSheetOpen(false);
      setSkuSearch('');
      setSelectedSku('');
      setQty('30');
      setPriceInput('');
      setDiscPct('0');
      setPaymentTerms('Net 30 Days');
      setDeliveryDate(shiftIsoDate(nextToday, 4));
      setSubmitForApproval(false);
      setLines([]);
      setLineDrafts({});
      setFormError(null);
    }
  }, [activeTenantId, tenant?.timezone]);

  // Synchronize SKU selection and unit price once the active tenant's catalogue hydrates.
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

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const selectedWarehouse = tenantWarehouses.find((w) => w.id === warehouseId);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        (c.city ?? '').toLowerCase().includes(q) ||
        (c.category ?? '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const allVariantChoices = useMemo(
    () =>
      tenantProducts.flatMap((p) =>
        p.variants.map((v) => ({
          product: p,
          variant: v,
          avail: warehouseId ? getAvailableStock(stockBalances, v.id, warehouseId) : 0,
        }))
      ),
    [tenantProducts, stockBalances, warehouseId]
  );

  const filteredVariantChoices = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return allVariantChoices;
    return allVariantChoices.filter(
      (c) =>
        c.product.name.toLowerCase().includes(q) ||
        c.variant.sku.toLowerCase().includes(q)
    );
  }, [allVariantChoices, skuSearch]);

  const selectedVariantChoice = allVariantChoices.find((c) => c.variant.id === selectedSku);

  const handleSelectSku = (variantId: string) => {
    setSelectedSku(variantId);
    const hit = allVariantChoices.find((c) => c.variant.id === variantId);
    if (hit) {
      setPriceInput(String(hit.variant.sellingPrice));
    }
    setSkuSheetOpen(false);
    setFormError(null);
  };

  // Aggregated requested quantity per variant across existing lines
  const requestedByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) {
      if (Number.isFinite(l.quantity) && l.quantity > 0) {
        map.set(l.variantId, (map.get(l.variantId) ?? 0) + l.quantity);
      }
    }
    return map;
  }, [lines]);

  // Live preview for the Add-Line inputs
  const addLinePreview = useMemo(() => {
    if (!selectedVariantChoice) return null;
    const pQty = qty.trim() === '' ? NaN : Number(qty.trim());
    const pPrice = priceInput.trim() === '' ? NaN : Number(priceInput.trim());
    const pDisc = discPct.trim() === '' ? NaN : Number(discPct.trim());
    const pTax = selectedVariantChoice.product.taxPercent;
    const candidate: CommercialLineItem = {
      id: 'preview',
      productId: selectedVariantChoice.product.id,
      productName: selectedVariantChoice.product.name,
      variantId: selectedVariantChoice.variant.id,
      sku: selectedVariantChoice.variant.sku,
      unit: selectedVariantChoice.product.unit,
      quantity: pQty,
      unitPrice: pPrice,
      discountPct: pDisc,
      taxPct: pTax,
    };
    const check = validateOrderLine(candidate, tenantProducts);
    return {
      valid: check.ok,
      error: check.ok ? null : check.error,
      lineTotal: check.ok ? computeLineTotalInclusive(candidate) : null,
      taxPct: pTax,
    };
  }, [selectedVariantChoice, qty, priceInput, discPct, tenantProducts]);

  const handleAddLine = () => {
    setFormError(null);
    if (!selectedVariantChoice) {
      setFormError('Please select a valid product / SKU.');
      return;
    }
    const pQty = qty.trim() === '' ? NaN : Number(qty.trim());
    const pPrice = priceInput.trim() === '' ? NaN : Number(priceInput.trim());
    const pDisc = discPct.trim() === '' ? NaN : Number(discPct.trim());
    const pTax = selectedVariantChoice.product.taxPercent;

    lineSeqRef.current += 1;
    const lineId = `sol-${tenant?.id ?? 't'}-${Date.now()}-${lineSeqRef.current}`;
    const nextLine: CommercialLineItem = {
      id: lineId,
      productId: selectedVariantChoice.product.id,
      productName: selectedVariantChoice.product.name,
      variantId: selectedVariantChoice.variant.id,
      sku: selectedVariantChoice.variant.sku,
      unit: selectedVariantChoice.product.unit,
      quantity: pQty,
      unitPrice: pPrice,
      discountPct: pDisc,
      taxPct: pTax,
      dispatchedQty: 0,
    };

    const check = validateOrderLine(nextLine, tenantProducts);
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setLines((prev) => [...prev, nextLine]);
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        quantity: String(pQty),
        unitPrice: String(pPrice),
        discountPct: String(pDisc),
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

  const hasInvalidLine = useMemo(
    () => lines.some((l, idx) => !validateOrderLine(l, tenantProducts, idx).ok),
    [lines, tenantProducts]
  );

  const totals = useMemo(
    () =>
      hasInvalidLine
        ? null
        : computeDocumentTotals(lines),
    [lines, hasInvalidLine]
  );

  const stockShortageError = useMemo(() => {
    if (!selectedWarehouse) return null;
    for (const [variantId, totalReq] of requestedByVariant.entries()) {
      const avail = getAvailableStock(stockBalances, variantId, selectedWarehouse.id);
      if (totalReq > avail) {
        const sku = lines.find((l) => l.variantId === variantId)?.sku ?? variantId;
        return `Insufficient stock for ${sku}: requested ${totalReq}, available ${avail} at ${selectedWarehouse.name}.`;
      }
    }
    return null;
  }, [requestedByVariant, stockBalances, selectedWarehouse, lines]);

  const handleSubmit = () => {
    setFormError(null);
    if (!user || !tenant) {
      setFormError('Authentication required.');
      return;
    }
    if (!selectedCustomer) {
      setFormError('Please select an active customer within your scope.');
      return;
    }
    if (!selectedWarehouse) {
      setFormError('No permitted fulfilment warehouse is configured for this tenant.');
      return;
    }
    const dateCheck = validateDeliveryDate(deliveryDate, today, false);
    if (!dateCheck.ok) {
      setFormError(dateCheck.error);
      return;
    }
    const linesCheck = validateOrderLines(lines, tenantProducts);
    if (!linesCheck.ok) {
      setFormError(linesCheck.error);
      return;
    }
    if (stockShortageError) {
      setFormError(stockShortageError);
      return;
    }

    const res = createDirectOrder(
      {
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.businessName,
        ownerId: user.id,
        ownerName: user.name,
        branchId: selectedWarehouse.branchId,
        warehouseId: selectedWarehouse.id,
        warehouseName: selectedWarehouse.name,
        lines,
        paymentTerms: paymentTerms.trim() || 'Net 30 Days',
        deliveryDate: dateCheck.value,
        submitForApproval,
      },
      {
        actor: user,
        tenant,
        customers: allCustomers,
        directReportIds,
        employees,
        warehouses: tenantWarehouses,
      }
    );

    if (!res.ok || !res.data) {
      setFormError(res.error ?? 'Order rejected.');
      addToast({ title: 'Order rejected', description: res.error, tone: 'error' });
      return;
    }

    addToast({
      title: `Order ${res.data.orderNumber} created`,
      description: submitForApproval
        ? 'Submitted for manager approval before stock reservation.'
        : 'Saved as Draft — ready to confirm & reserve stock.',
      tone: 'success',
    });
    router.replace(`/(app)/sales-orders/${res.data.id}`);
  };

  if (tenantWarehouses.length === 0) {
    return (
      <View style={styles.root}>
        <AppHeader title="Direct Sales Order" subtitle="Create sales order" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState
              icon={<Warehouse size={26} color={COLORS.textMuted} />}
              title="No warehouse available"
              description="No fulfilment warehouse is configured for your tenant or branch scope."
              action={
                <Button
                  label="Back to Sales Orders"
                  size="sm"
                  accentColor={accent}
                  onPress={() => router.replace('/(app)/sales-orders')}
                />
              }
            />
          </Card>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AppHeader
        title="Direct Sales Order"
        subtitle="Check warehouse stock & confirm to reserve"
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

            <View>
              <Text style={styles.fieldLabel}>Customer *</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select Customer"
                onPress={() => {
                  setCustomerSearch('');
                  setCustomerSheetOpen(true);
                }}
                style={styles.selectorBtn}
              >
                <View style={{ flex: 1 }}>
                  <Text style={selectedCustomer ? styles.selectorTitle : styles.selectorPlaceholder}>
                    {selectedCustomer ? selectedCustomer.businessName : 'Select active customer...'}
                  </Text>
                  {selectedCustomer ? (
                    <Text style={styles.meta}>
                      {[selectedCustomer.city, selectedCustomer.category].filter(Boolean).join(' • ')}
                    </Text>
                  ) : null}
                </View>
                <ChevronDown size={16} color={COLORS.textMuted} />
              </Pressable>
            </View>

            <View>
              <Text style={styles.fieldLabel}>Fulfilment Warehouse *</Text>
              <View style={styles.chips}>
                {tenantWarehouses.map((w) => {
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
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                        {w.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </Card>

          <Card style={{ gap: 12 }}>
            <CardHeader
              title="2. Garment Line Items"
              subtitle={selectedWarehouse ? `Live stock at ${selectedWarehouse.name}` : undefined}
            />

            {tenantProducts.length === 0 ? (
              <EmptyState
                title="No products in catalogue"
                description="Add products to this tenant's catalogue before creating a direct sales order."
              />
            ) : (
              <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select Product or SKU"
              onPress={() => {
                setSkuSearch('');
                setSkuSheetOpen(true);
              }}
              style={styles.selectorBtn}
            >
              <View style={{ flex: 1 }}>
                <Text style={selectedVariantChoice ? styles.selectorTitle : styles.selectorPlaceholder}>
                  {selectedVariantChoice
                    ? `${selectedVariantChoice.variant.sku} — ${selectedVariantChoice.product.name}`
                    : 'Select garment product / SKU...'}
                </Text>
                {selectedVariantChoice ? (
                  <Text style={styles.meta}>
                    {fmt(selectedVariantChoice.variant.sellingPrice)}/{selectedVariantChoice.product.unit} • Tax {selectedVariantChoice.product.taxPercent}% • Avail: {selectedVariantChoice.avail}
                  </Text>
                ) : null}
              </View>
              <ChevronDown size={16} color={COLORS.textMuted} />
            </Pressable>

            <View style={styles.inlineRow}>
              <Input
                label="Quantity"
                value={qty}
                onChangeText={(v) => {
                  setQty(v);
                  setFormError(null);
                }}
                keyboardType="number-pad"
                containerStyle={{ flex: 1 }}
              />
              <Input
                label="Unit Price"
                value={priceInput}
                onChangeText={(v) => {
                  setPriceInput(v);
                  setFormError(null);
                }}
                keyboardType="decimal-pad"
                containerStyle={{ flex: 1 }}
              />
            </View>
            <Input
              label={`Discount % (0–${MAX_DISCOUNT_PCT})`}
              value={discPct}
              onChangeText={(v) => {
                setDiscPct(v);
                setFormError(null);
              }}
              keyboardType="decimal-pad"
            />

            {addLinePreview ? (
              <View style={styles.previewRow}>
                <Text style={styles.meta}>
                  Preview Line Total (incl. {addLinePreview.taxPct}% product tax)
                </Text>
                <Text
                  style={[
                    styles.totVal,
                    !addLinePreview.valid && { color: COLORS.dangerFg },
                  ]}
                >
                  {addLinePreview.valid && addLinePreview.lineTotal !== null
                    ? fmt(addLinePreview.lineTotal)
                    : '—'}
                </Text>
              </View>
            ) : null}
            {addLinePreview && !addLinePreview.valid && addLinePreview.error ? (
              <Text style={styles.inlineError}>{addLinePreview.error}</Text>
            ) : null}

            <Button
              label="Add Item"
              variant="outline"
              icon={<Plus size={15} color={COLORS.textPrimary} />}
              onPress={handleAddLine}
            />

            {lines.map((l, idx) => {
              const draft = lineDrafts[l.id] ?? {
                quantity: String(l.quantity),
                unitPrice: String(l.unitPrice),
                discountPct: String(l.discountPct),
              };
              const avail = selectedWarehouse
                ? getAvailableStock(stockBalances, l.variantId, selectedWarehouse.id)
                : 0;
              const aggQty = requestedByVariant.get(l.variantId) ?? l.quantity;
              const short = Number.isFinite(aggQty) && aggQty > avail;
              const lineCheck = validateOrderLine(l, tenantProducts, idx);
              const lineTotal = lineCheck.ok ? computeLineTotalInclusive(l) : null;

              return (
                <View key={l.id} style={styles.line}>
                  <View style={styles.lineTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lineTitle}>
                        {l.productName} ({l.sku})
                      </Text>
                      <Text style={[styles.meta, short && { color: COLORS.dangerFg, fontWeight: '700' }]}>
                        Avail: {avail} {l.unit} • Tax: {l.taxPct}%
                        {short ? ` • Insufficient! (Total req: ${aggQty})` : ''}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${l.sku}`}
                      onPress={() => removeLine(l.id)}
                    >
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
                  </View>
                  <Input
                    label="Disc %"
                    value={draft.discountPct}
                    keyboardType="decimal-pad"
                    onChangeText={(val) => updateLineField(l.id, 'discountPct', val)}
                  />

                  <View style={styles.lineFooter}>
                    <Text style={styles.meta}>Line Total (incl. {l.taxPct}% tax)</Text>
                    <Text style={[styles.lineTotalVal, !lineCheck.ok && { color: COLORS.dangerFg }]}>
                      {lineTotal !== null ? fmt(lineTotal) : '—'}
                    </Text>
                  </View>
                  {!lineCheck.ok ? <Text style={styles.inlineError}>{lineCheck.error}</Text> : null}
                </View>
              );
            })}
              </>
            )}
          </Card>

          <Card style={{ gap: 12 }}>
            <CardHeader title="3. Terms & Summary" />
            <Input label="Payment Terms" value={paymentTerms} onChangeText={setPaymentTerms} />
            <View>
              <Text style={styles.fieldLabel}>Delivery Date *</Text>
              <DatePickerField
                value={deliveryDate}
                allowClear={false}
                timeZone={tenant?.timezone}
                accentColor={accent}
                accessibilityLabel="Select Delivery Date"
                onChange={(iso) => {
                  setDeliveryDate(iso);
                  setFormError(null);
                }}
              />
            </View>

            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: submitForApproval }}
              onPress={() => setSubmitForApproval((prev) => !prev)}
              style={[
                styles.checkboxRow,
                submitForApproval && { borderColor: accent, backgroundColor: `${accent}0D` },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.checkboxTitle}>Require manager approval before confirming</Text>
                <Text style={styles.meta}>
                  {submitForApproval
                    ? 'Creates as Pending Approval. Stock is not reserved until approved.'
                    : 'Creates as Draft. Stock is not reserved until confirmed.'}
                </Text>
              </View>
              <View
                style={[
                  styles.checkboxBox,
                  submitForApproval && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                {submitForApproval ? <Check size={14} color={COLORS.white} /> : null}
              </View>
            </Pressable>

            <View style={styles.totalsBox}>
              {hasInvalidLine || !totals ? (
                <Text style={styles.inlineError}>
                  One or more line items need correction before order totals can be calculated.
                </Text>
              ) : (
                <>
                  <View style={styles.totRow}>
                    <Text style={styles.meta}>Subtotal</Text>
                    <Text style={styles.totVal}>{fmt(totals.subtotal)}</Text>
                  </View>
                  <View style={styles.totRow}>
                    <Text style={styles.meta}>Discount</Text>
                    <Text style={styles.totVal}>-{fmt(totals.discountTotal)}</Text>
                  </View>
                  <View style={styles.totRow}>
                    <Text style={styles.meta}>Tax</Text>
                    <Text style={styles.totVal}>{fmt(totals.taxTotal)}</Text>
                  </View>
                  <View style={[styles.totRow, styles.grandRow]}>
                    <Text style={styles.grandLabel}>Order Total</Text>
                    <Text style={styles.grandVal}>{fmt(totals.grandTotal)}</Text>
                  </View>
                </>
              )}
            </View>

            {stockShortageError ? (
              <Text style={styles.inlineError}>{stockShortageError}</Text>
            ) : null}

            <Button
              label={submitForApproval ? 'Submit for Approval' : 'Create Direct Order'}
              size="lg"
              fullWidth
              accentColor={accent}
              onPress={handleSubmit}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>

      <BottomSheet
        visible={customerSheetOpen}
        title="Select Customer"
        onClose={() => setCustomerSheetOpen(false)}
      >
        <Input
          placeholder="Search customer, city, or category..."
          value={customerSearch}
          onChangeText={setCustomerSearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <ScrollView style={{ maxHeight: 320, marginTop: 10 }}>
          {filteredCustomers.length === 0 ? (
            <Text style={[styles.meta, { paddingVertical: 16, textAlign: 'center' }]}>
              No active customers match your search.
            </Text>
          ) : (
            filteredCustomers.map((c) => {
              const active = c.id === customerId;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setCustomerId(c.id);
                    setCustomerSheetOpen(false);
                    setFormError(null);
                  }}
                  style={[styles.pickerRow, active && { backgroundColor: `${accent}12` }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerTitle}>{c.businessName}</Text>
                    <Text style={styles.meta}>
                      {[c.city, c.category].filter(Boolean).join(' • ') || 'Active Customer'}
                    </Text>
                  </View>
                  {active ? <Check size={16} color={accent} /> : null}
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </BottomSheet>

      <BottomSheet
        visible={skuSheetOpen}
        title="Select Product / SKU"
        onClose={() => setSkuSheetOpen(false)}
      >
        <Input
          placeholder="Search product name or SKU..."
          value={skuSearch}
          onChangeText={setSkuSearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <ScrollView style={{ maxHeight: 340, marginTop: 10 }}>
          {filteredVariantChoices.length === 0 ? (
            <Text style={[styles.meta, { paddingVertical: 16, textAlign: 'center' }]}>
              No matching products or SKUs.
            </Text>
          ) : (
            filteredVariantChoices.map(({ product, variant, avail }) => {
              const active = variant.id === selectedSku;
              return (
                <Pressable
                  key={variant.id}
                  onPress={() => handleSelectSku(variant.id)}
                  style={[styles.pickerRow, active && { backgroundColor: `${accent}12` }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickerTitle}>{product.name}</Text>
                    <Text style={styles.meta}>
                      {variant.sku} • {fmt(variant.sellingPrice)}/{product.unit} • Avail: {avail}
                    </Text>
                  </View>
                  {active ? <Check size={16} color={accent} /> : null}
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </BottomSheet>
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
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  errorBannerText: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.dangerFg },
  fieldLabel: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary, marginBottom: 6 },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  selectorTitle: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textPrimary },
  selectorPlaceholder: { fontSize: FONT_SIZE.sm, color: COLORS.textPlaceholder },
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
  inlineRow: { flexDirection: 'row', gap: 10 },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  inlineError: { fontSize: 11, fontWeight: '600', color: COLORS.dangerFg },
  line: {
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  lineTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  lineTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  lineFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  lineTotalVal: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  meta: { fontSize: 11, color: COLORS.textMuted },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  checkboxTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, marginBottom: 2 },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  totalsBox: { backgroundColor: COLORS.surfaceSubtle, borderRadius: RADIUS.lg, padding: SPACING.md, gap: 6 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between' },
  totVal: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  grandRow: { paddingTop: 6, marginTop: 4, borderTopWidth: 1, borderTopColor: COLORS.border },
  grandLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  grandVal: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  pickerTitle: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textPrimary },
});
