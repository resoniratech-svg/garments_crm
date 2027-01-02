import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock,
  CreditCard,
  Lock,
  Minus,
  Package,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  ScanLine,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import {
  getAuthorizedStoreIdsForUser,
  isSalesExecutiveRole,
  useAppStore,
} from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { printPosReceiptHtml } from '@/utils/posPrint';
import { computeDocumentTotals } from '@/data/salesBillingData';
import { computeAvailableStock } from '@/data/inventoryData';
import { apiRequest } from '@/services/apiClient';
import {
  BackendStoreSalePayload,
  backendStoreSaleToFrontend,
  frontendPosPaymentMethodToBackend,
} from '@/services/storeOpsMapper';
import { BackendCustomerPayload, backendCustomerToFrontend } from '@/services/crmMapper';
import {
  BackendCategoryPayload,
  backendCategoryToFrontend,
  BackendProductPayload,
  backendProductToFrontend,
  BackendStockBalancePayload,
  backendBalanceToFrontend,
} from '@/services/catalogInventoryMapper';
import { BackendStorePayload, backendStoreToOrgStore, to10DigitPhone } from '@/services/rbacMapper';
import {
  CommercialLineItem,
  CustomerRecord,
  OrgStore,
  PosPaymentMethod,
  PosSaleRecord,
  ProductCategory,
  ProductRecord,
  StockBalanceRecord,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

export const PosBillingPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const { user, tenant, can } = usePermissions();
  const canViewPos = can('pos_billing', 'view');

  const [stores, setStores] = useState<OrgStore[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [storeCredits, setStoreCredits] = useState<Record<string, number>>({});
  const [heldBills, setHeldBills] = useState<BackendStoreSalePayload[]>([]);
  const [holdsOpen, setHoldsOpen] = useState(false);
  const [activeHoldId, setActiveHoldId] = useState<string | null>(null);
  const [holdingSaving, setHoldingSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [storeId, setStoreId] = useState(() => activeStoreId || '');
  const permittedStores = useMemo(() => {
    if (!user) return stores;
    if (isSalesExecutiveRole(user.roleCategory)) {
      const authIds = getAuthorizedStoreIdsForUser(user, stores);
      return stores.filter((s) => authIds.includes(s.id));
    }
    return stores;
  }, [user, stores]);

  const effectiveStoreId =
    permittedStores.some((s) => s.id === (activeStoreId || storeId))
      ? (activeStoreId || storeId)
      : (permittedStores[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [scanCode, setScanCode] = useState('');
  const [cart, setCart] = useState<CommercialLineItem[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [walkInPhone, setWalkInPhone] = useState<string>('');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [orderDiscountPct, setOrderDiscountPct] = useState<number>(0);
  const [applyStoreCredit, setApplyStoreCredit] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('Card');
  const [splitPaymentMode, setSplitPaymentMode] = useState(false);
  const [splitMethod2, setSplitMethod2] = useState<PosPaymentMethod>('UPI');
  const [splitAmount1, setSplitAmount1] = useState<string>('');
  const [splitAmount2, setSplitAmount2] = useState<string>('');
  const [receiptSale, setReceiptSale] = useState<PosSaleRecord | null>(null);

  const loadData = useCallback(async () => {
    if (!canViewPos) return;
    try {
      const [sRes, pRes, catRes, cRes, bRes, wRes, hRes] = await Promise.allSettled([
        apiRequest<BackendStorePayload[] | { items?: BackendStorePayload[] }>('/stores'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100'),
        apiRequest<BackendCategoryPayload[] | { items?: BackendCategoryPayload[] }>('/catalog/categories?status=ALL'),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100'),
        apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=500'),
        apiRequest<{ balances: Record<string, number> }>('/pos/store-credits'),
        apiRequest<{ items: BackendStoreSalePayload[] }>('/pos/holds'),
      ]);
      if (sRes.status === 'fulfilled') {
        const sItems = Array.isArray(sRes.value) ? sRes.value : sRes.value.items ?? [];
        const list = sItems.map(backendStoreToOrgStore);
        setStores(list);
        setStoreId((prev) => prev || list[0]?.id || '');
      }
      if (pRes.status === 'fulfilled') {
        setProducts((pRes.value.items ?? []).map((p: BackendProductPayload) => backendProductToFrontend(p)));
      }
      if (catRes.status === 'fulfilled') {
        const catItems = Array.isArray(catRes.value) ? catRes.value : catRes.value.items ?? [];
        setCategories(catItems.map(backendCategoryToFrontend));
      }
      if (cRes.status === 'fulfilled') {
        setCustomers((cRes.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
      }
      if (bRes.status === 'fulfilled') {
        setBalances((bRes.value.items ?? []).map(backendBalanceToFrontend));
      }
      if (wRes.status === 'fulfilled') {
        setStoreCredits(wRes.value.balances ?? {});
      }
      if (hRes.status === 'fulfilled') {
        setHeldBills(hRes.value.items ?? []);
      }
    } catch (err) {
      addToast({
        title: 'Failed to load POS catalog',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewPos, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const flatVariants = useMemo(
    () =>
      products.flatMap((p) =>
        p.variants.map((v) => ({ product: p, variant: v }))
      ),
    [products]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const storeVariantIds = new Set(
      balances
        .filter((b) => effectiveStoreId && b.warehouseId === effectiveStoreId)
        .map((b) => b.variantId)
    );
    return flatVariants.filter(({ product, variant }) => {
      if (!effectiveStoreId || !storeVariantIds.has(variant.id)) return false;
      if (catFilter !== 'all' && product.categoryId !== catFilter) return false;
      if (q) {
        const hay = `${product.name} ${variant.sku} ${product.brand} ${Object.values(variant.attributes).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [flatVariants, balances, effectiveStoreId, catFilter, search]);

  if (!tenant || !user) return null;

  if (!can('pos_billing', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'POS / Billing' }]} title="POS / Store Billing" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="POS Counter Restricted" description="Your role does not permit operating the POS billing counter." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const maxPermittedDiscount =
    user.roleCategory === 'billing_staff' || user.roleCategory === 'store_sales_executive' ? 15 : 30;

  const getAvailableForVariant = (variantId: string) => {
    if (!effectiveStoreId) return 0;
    const match = balances.find(
      (b) => b.variantId === variantId && b.warehouseId === effectiveStoreId
    );
    return match ? computeAvailableStock(match) : 0;
  };

  const addToCart = (variantId: string) => {
    const entry = flatVariants.find((x) => x.variant.id === variantId);
    if (!entry) return;
    const avail = getAvailableForVariant(variantId);
    const existing = cart.find((c) => c.variantId === variantId);
    const nextQty = (existing?.quantity ?? 0) + 1;
    if (nextQty > avail) {
      addToast({
        title: `Stock limit reached for ${entry.variant.sku}`,
        description: `Only ${avail} unreserved unit(s) available.`,
        tone: 'warning',
      });
      return;
    }
    if (existing) {
      setCart(
        cart.map((c) => (c.variantId === variantId ? { ...c, quantity: nextQty } : c))
      );
    } else {
      setCart([
        ...cart,
        {
          id: `pos-ln-${Date.now()}-${variantId}`,
          productId: entry.product.id,
          productName: entry.product.name,
          variantId: entry.variant.id,
          sku: entry.variant.sku,
          unit: entry.product.unit,
          quantity: 1,
          unitPrice: entry.variant.sellingPrice,
          discountPct: 0,
          taxPct: entry.product.taxPercent,
        },
      ]);
    }
  };

  const handleScan = (raw?: string) => {
    const code = (raw ?? scanCode).trim();
    if (!code) return;
    const match = flatVariants.find(
      (x) =>
        x.variant.sku.toLowerCase() === code.toLowerCase() ||
        x.variant.qrCodeValue.toLowerCase() === code.toLowerCase() ||
        x.variant.barcodeValue === code
    );
    if (!match) {
      addToast({
        title: 'Scan failed — Item not found in tenant',
        description: `"${code}" did not match any SKU in ${tenant.name}.`,
        tone: 'error',
      });
      return;
    }
    const avail = getAvailableForVariant(match.variant.id);
    if (avail <= 0) {
      const storeLabel =
        permittedStores.find((s) => s.id === effectiveStoreId)?.name ?? 'this store';
      addToast({
        title: `${match.variant.sku} unavailable in ${storeLabel}`,
        description: 'No available stock for this SKU in the selected store.',
        tone: 'warning',
      });
      return;
    }
    addToCart(match.variant.id);
    setScanCode('');
    addToast({
      title: `Scanned ${match.variant.sku}`,
      description: `${match.product.name} added to cart.`,
      tone: 'success',
    });
  };

  const adjustedLines = cart.map((l) => ({
    ...l,
    discountPct: Math.max(l.discountPct || 0, Math.min(maxPermittedDiscount, orderDiscountPct)),
  }));
  const totals = computeDocumentTotals(adjustedLines);
  const customerCredit = customerId ? storeCredits[customerId] ?? 0 : 0;
  const creditApplied = applyStoreCredit && customerId ? Math.min(customerCredit, totals.grandTotal) : 0;
  const netDue = Math.max(0, totals.grandTotal - creditApplied);

  const walkInPhoneInvalid =
    !customerId &&
    walkInPhone.trim().length > 0 &&
    !/^\+91[0-9]{10}$/.test(walkInPhone.trim());

  const handleWalkInPhoneChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d+]/g, '');
    let next = cleaned;
    if (cleaned.length > 0) {
      if (cleaned.startsWith('+91')) {
        next = '+91' + cleaned.slice(3).replace(/\D/g, '').slice(0, 10);
      } else if (cleaned.startsWith('91') && cleaned.length > 2) {
        next = '+91' + cleaned.slice(2).replace(/\D/g, '').slice(0, 10);
      } else if (!cleaned.startsWith('+')) {
        next = '+91' + cleaned.replace(/\D/g, '').slice(0, 10);
      }
    }
    setWalkInPhone(next);
  };

  const storeHeldBills = useMemo(
    () =>
      heldBills.filter((h) => !effectiveStoreId || h.storeId === effectiveStoreId),
    [heldBills, effectiveStoreId]
  );

  const resetActiveCart = () => {
    setCart([]);
    setCustomerId('');
    setWalkInPhone('');
    setCashTendered('');
    setSplitPaymentMode(false);
    setSplitAmount1('');
    setSplitAmount2('');
    setOrderDiscountPct(0);
    setApplyStoreCredit(false);
    setActiveHoldId(null);
  };

  const saveCurrentCartAsHold = async (): Promise<boolean> => {
    if (!effectiveStoreId || cart.length === 0) return false;
    if (walkInPhoneInvalid) {
      addToast({
        title: 'Invalid walk-in mobile',
        description: 'Mobile number must start with +91 followed by 10 digits.',
        tone: 'error',
      });
      return false;
    }
    const rawWalkIn = !customerId && walkInPhone.trim() ? to10DigitPhone(walkInPhone) : undefined;
    setHoldingSaving(true);
    try {
      const saved = await apiRequest<BackendStoreSalePayload>('/pos/holds', {
        method: 'POST',
        body: {
          storeId: effectiveStoreId,
          holdId: activeHoldId ?? undefined,
          customerId: customerId || undefined,
          walkInCustomerPhone: rawWalkIn,
          orderDiscountPct: Math.min(maxPermittedDiscount, orderDiscountPct),
          lines: cart.map((l) => ({
            productId: l.productId,
            productVariantId: l.variantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct || 0,
            taxPct: l.taxPct || 0,
          })),
        },
      });
      setHeldBills((prev) => [saved, ...prev.filter((h) => h.id !== saved.id)]);
      resetActiveCart();
      addToast({
        title: `Bill ${saved.saleNumber} placed on hold`,
        description: 'Counter cleared for the next customer.',
        tone: 'info',
      });
      return true;
    } catch (err) {
      addToast({
        title: 'Could not hold bill',
        description: err instanceof Error ? err.message : 'Unable to save held bill.',
        tone: 'error',
      });
      return false;
    } finally {
      setHoldingSaving(false);
    }
  };

  const handleResumeHold = async (hold: BackendStoreSalePayload) => {
    if (cart.length > 0) {
      const saved = await saveCurrentCartAsHold();
      if (!saved) return;
    }

    const mappedCart: CommercialLineItem[] = [];
    const stockWarnings: string[] = [];

    for (const line of hold.lines ?? []) {
      const bal = balances.find(
        (b) => b.variantId === line.productVariantId && b.warehouseId === hold.storeId
      );
      const avail = bal ? computeAvailableStock(bal) : 0;
      const desiredQty = Math.max(1, Number(line.quantity));
      if (avail <= 0) {
        stockWarnings.push(`${line.sku} is currently out of stock`);
        continue;
      }
      const qty = Math.min(desiredQty, avail);
      if (qty < desiredQty) {
        stockWarnings.push(`${line.sku} reduced to ${qty} (available stock)`);
      }
      mappedCart.push({
        id: `pos-ln-${Date.now()}-${line.productVariantId}`,
        productId: line.productId,
        productName: line.productName,
        variantId: line.productVariantId,
        sku: line.sku,
        unit: line.unit || 'Pcs',
        quantity: qty,
        unitPrice: Number(line.unitPrice),
        discountPct: Number(line.discountPct || 0),
        taxPct: Number(line.taxPct || 0),
      });
    }

    if (hold.storeId && hold.storeId !== effectiveStoreId) {
      setStoreId(hold.storeId);
      if (isSalesExecutiveRole(user.roleCategory)) {
        setActiveStore(hold.storeId);
      }
    }
    setCustomerId(hold.customerId ?? '');
    setWalkInPhone(
      !hold.customerId && hold.customerPhone ? `+91${to10DigitPhone(hold.customerPhone)}` : ''
    );
    setOrderDiscountPct(
      Math.min(maxPermittedDiscount, Number(hold.orderDiscountPct ?? 0))
    );
    setApplyStoreCredit(false);
    setCart(mappedCart);
    setActiveHoldId(hold.id);
    setHoldsOpen(false);

    if (stockWarnings.length > 0) {
      addToast({
        title: `Resumed ${hold.saleNumber} with stock adjustments`,
        description: stockWarnings.join('; '),
        tone: 'warning',
      });
    } else {
      addToast({
        title: `Resumed ${hold.saleNumber}`,
        description: `${hold.customerName} loaded back into active cart.`,
        tone: 'success',
      });
    }
  };

  const handleDiscardHold = async (holdId: string) => {
    try {
      await apiRequest(`/pos/holds/${holdId}`, { method: 'DELETE' });
      setHeldBills((prev) => prev.filter((h) => h.id !== holdId));
      if (activeHoldId === holdId) {
        setActiveHoldId(null);
      }
      addToast({ title: 'Held bill discarded', tone: 'info' });
    } catch (err) {
      addToast({
        title: 'Failed to discard held bill',
        description: err instanceof Error ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const handleCheckout = async () => {
    const resolvedStoreId = storeId || stores[0]?.id || '';
    if (!resolvedStoreId) {
      addToast({ title: 'Store required', description: 'Select a retail store counter.', tone: 'error' });
      return;
    }
    if (walkInPhoneInvalid) {
      addToast({
        title: 'Invalid walk-in mobile',
        description: 'Mobile number must start with +91 followed by 10 digits.',
        tone: 'error',
      });
      return;
    }
    const rawWalkIn = !customerId && walkInPhone.trim() ? to10DigitPhone(walkInPhone) : undefined;
    setSubmitting(true);
    try {
      const created = await apiRequest<BackendStoreSalePayload>('/pos/sales', {
        method: 'POST',
        body: {
          storeId: effectiveStoreId,
          holdId: activeHoldId ?? undefined,
          customerId: customerId || undefined,
          walkInCustomerPhone: rawWalkIn,
          orderDiscountPct: Math.min(maxPermittedDiscount, orderDiscountPct),
          applyStoreCredit,
          paymentMethod: frontendPosPaymentMethodToBackend(paymentMethod),
          cashTendered:
            paymentMethod === 'Cash' && cashTendered.trim() ? Number(cashTendered) : undefined,
          lines: cart.map((l) => ({
            productId: l.productId,
            productVariantId: l.variantId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct || 0,
            taxPct: l.taxPct || 0,
          })),
        },
      });
      const mapped = backendStoreSaleToFrontend(created);
      addToast({ title: `Bill ${mapped.billNumber} completed`, tone: 'success' });
      setReceiptSale(mapped);
      if (activeHoldId) {
        setHeldBills((prev) => prev.filter((h) => h.id !== activeHoldId));
      }
      resetActiveCart();
      await loadData();
    } catch (err) {
      addToast({
        title: 'Checkout blocked',
        description: err instanceof Error ? err.message : 'Unable to complete POS sale.',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const printPosReceipt = (sale: PosSaleRecord) =>
    printPosReceiptHtml({ sale, tenant, formatMoney: fmt });

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Store Operations' }, { label: 'POS / Billing' }]}
        title="POS / Store Counter Billing"
        description="Fast large-target billing with SKU scan, permitted discounts, store credit, and instant receipt."
        badge={<StatusPill tone="accent">{permittedStores.find((s) => s.id === effectiveStoreId)?.name ?? 'No Store Selected'}</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setHoldsOpen(true)}
              className="relative"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Held Bills</span>
              {storeHeldBills.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                  {storeHeldBills.length}
                </span>
              )}
            </Button>
            <select
              value={effectiveStoreId}
              onChange={(e) => {
                const nextId = e.target.value;
                setStoreId(nextId);
                resetActiveCart();
                if (isSalesExecutiveRole(user.roleCategory)) {
                  setActiveStore(nextId);
                }
              }}
              aria-label="Select POS Store"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-medium"
            >
              {permittedStores.length === 0 ? (
                <option value="">No authorized stores</option>
              ) : (
                permittedStores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))
              )}
            </select>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Fast Search, Scan & Large Product Tiles */}
        <div className="lg:col-span-7 space-y-4">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search product or SKU..."
                    className="w-full min-w-0 h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs bg-white"
                  />
                </div>
                <div className="flex gap-1.5 min-w-0">
                  <input
                    type="text"
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleScan())}
                    placeholder="Scan QR / Barcode / SKU..."
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono bg-white"
                  />
                  <Button type="button" size="md" className="shrink-0" onClick={() => handleScan()}>
                    <ScanLine className="w-4 h-4" /> Scan
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setCatFilter('all')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-medium border',
                    catFilter === 'all' ? 'bg-accent text-white border-accent' : 'bg-white border-slate-200 text-slate-600'
                  )}
                >
                  All Items
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatFilter(c.id)}
                    className={cn(
                      'px-3 py-1 rounded-lg text-xs font-medium border',
                      catFilter === c.id ? 'bg-accent text-white border-accent' : 'bg-white border-slate-200 text-slate-600'
                    )}
                  >
                    {c.name}
                  </button>
                ))}
                {filteredCatalog[0] && (
                  <button
                    type="button"
                    onClick={() => handleScan(filteredCatalog[0].variant.qrCodeValue)}
                    className="ml-auto px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                  >
                    Quick Scan: {filteredCatalog[0].variant.sku}
                  </button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            {filteredCatalog.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState
                  icon={<Package className="w-6 h-6" />}
                  title="No matching products"
                  description="Try a different SKU, product name, or category filter."
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-100 text-[11.5px] font-semibold uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4">Product &amp; Variant</th>
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3 text-right">Price</th>
                      <th className="py-2.5 px-3">Stock</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredCatalog.map(({ product, variant }) => {
                      const avail = getAvailableForVariant(variant.id);
                      const variantLabel =
                        Object.values(variant.attributes).join(' • ') || product.unit;
                      return (
                        <tr
                          key={variant.id}
                          onClick={() => {
                            if (avail > 0) addToCart(variant.id);
                          }}
                          className={cn(
                            'transition-colors',
                            avail > 0
                              ? 'hover:bg-slate-50/90 cursor-pointer'
                              : 'opacity-55 cursor-not-allowed bg-slate-50/40'
                          )}
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">{product.name}</div>
                            <div className="text-xs text-slate-500">{variantLabel}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-accent-fg whitespace-nowrap">
                            {variant.sku}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {fmt(variant.sellingPrice)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <StatusPill
                              tone={avail > 5 ? 'success' : avail > 0 ? 'warning' : 'danger'}
                              hideIcon
                            >
                              {avail} avail
                            </StatusPill>
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={avail <= 0}
                              onClick={() => addToCart(variant.id)}
                            >
                              <Plus className="w-3.5 h-3.5" /> Add
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Right: Active Cart & Checkout */}
        <Card className="lg:col-span-5 sticky top-20">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingBag className="w-4 h-4 text-accent shrink-0" />
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Active Cart ({cart.length})
              </h3>
              {activeHoldId && (
                <StatusPill tone="warning" hideIcon>
                  Resumed Hold
                </StatusPill>
              )}
            </div>
            {cart.length > 0 && (
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={holdingSaving || submitting}
                  onClick={() => void saveCurrentCartAsHold()}
                  className="inline-flex items-center gap-1 text-xs text-amber-700 hover:underline font-semibold disabled:opacity-50"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  Hold Bill
                </button>
                <button
                  type="button"
                  onClick={resetActiveCart}
                  className="text-xs text-rose-600 hover:underline font-medium"
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          <CardContent className="p-5 space-y-4 text-sm">
            {/* Customer Picker */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Customer</label>
              <select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setApplyStoreCredit(false);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.businessName}</option>
                ))}
              </select>
              {!customerId && (
                <div className="mt-2">
                  <input
                    type="tel"
                    value={walkInPhone}
                    onChange={(e) => handleWalkInPhoneChange(e.target.value)}
                    placeholder="Walk-in Mobile (Optional, e.g. +919876543210)"
                    className={`w-full h-9 px-3 rounded-lg border bg-white text-xs font-mono ${
                      walkInPhoneInvalid ? 'border-rose-400' : 'border-slate-200'
                    }`}
                  />
                  {walkInPhoneInvalid && (
                    <p className="text-[11px] text-rose-600 mt-1">
                      Must start with +91 followed by 10 digits.
                    </p>
                  )}
                </div>
              )}
              {customerCredit > 0 && (
                <div className="mt-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                  <span className="text-emerald-800 font-semibold">
                    Store Credit Available: {fmt(customerCredit)}
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-emerald-900 font-medium">
                    <input
                      type="checkbox"
                      checked={applyStoreCredit}
                      onChange={(e) => setApplyStoreCredit(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-600"
                    />
                    Apply
                  </label>
                </div>
              )}
            </div>

            {/* Cart Items */}
            {cart.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag className="w-5 h-5" />}
                title="Cart is empty"
                description="Tap any product tile or scan a barcode/QR to add items."
              />
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {cart.map((line) => (
                  <div
                    key={line.id}
                    className="p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 truncate">{line.productName}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {line.sku} • {fmt(line.unitPrice)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCart(
                            line.quantity <= 1
                              ? cart.filter((c) => c.id !== line.id)
                              : cart.map((c) =>
                                  c.id === line.id ? { ...c, quantity: c.quantity - 1 } : c
                                )
                          )
                        }
                        className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-bold tabular-nums">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => addToCart(line.variantId)}
                        className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart(cart.filter((c) => c.id !== line.id))}
                        className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Permitted Discount */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <span className="font-semibold text-slate-700">
                Order Discount % (Max {maxPermittedDiscount}%)
              </span>
              <input
                type="number"
                min={0}
                max={maxPermittedDiscount}
                value={orderDiscountPct}
                onChange={(e) =>
                  setOrderDiscountPct(
                    Math.min(maxPermittedDiscount, Math.max(0, Number(e.target.value)))
                  )
                }
                className="w-20 h-8 px-2.5 rounded-lg border border-slate-200 text-right tabular-nums"
              />
            </div>

            {/* Totals */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{fmt(totals.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="tabular-nums">-{fmt(totals.discountTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Tax</span>
                <span className="tabular-nums">{fmt(totals.taxTotal)}</span>
              </div>
              {creditApplied > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Store Credit Applied</span>
                  <span className="tabular-nums">-{fmt(creditApplied)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Payable Total</span>
                <span className="tabular-nums">{fmt(netDue)}</span>
              </div>
            </div>

            {/* Payment Method & Split/Partial Payment */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block font-semibold text-slate-700">Payment Method</label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={splitPaymentMode}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSplitPaymentMode(checked);
                      if (checked && !splitAmount1) {
                        setSplitAmount1(String(netDue));
                        setSplitAmount2('0');
                      }
                    }}
                    className="rounded border-slate-300"
                  />
                  Split / Partial Payment
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['Card', 'UPI', 'Cash', 'Bank Transfer'] as PosPaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={cn(
                      'py-2 px-2 rounded-lg border text-[11px] font-semibold transition-colors',
                      paymentMethod === m
                        ? 'bg-accent text-white border-accent'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {splitPaymentMode && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {paymentMethod} Amount
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={netDue}
                        value={splitAmount1}
                        onChange={(e) => setSplitAmount1(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        2nd Method ({splitMethod2})
                      </label>
                      <div className="flex gap-1">
                        <select
                          value={splitMethod2}
                          onChange={(e) => setSplitMethod2(e.target.value as PosPaymentMethod)}
                          className="h-8 px-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                        >
                          {(['UPI', 'Card', 'Cash', 'Bank Transfer'] as PosPaymentMethod[]).map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={netDue}
                          value={splitAmount2}
                          onChange={(e) => setSplitAmount2(e.target.value)}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                  {(() => {
                    const paid = Math.max(0, Number(splitAmount1 || 0)) + Math.max(0, Number(splitAmount2 || 0));
                    const due = Math.max(0, netDue - paid);
                    return (
                      <div className="flex justify-between text-[11px] font-medium pt-1 border-t border-slate-200">
                        <span className="text-slate-600">Paid Now: {fmt(paid)}</span>
                        <span className={due > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                          {due > 0 ? `Balance Due: ${fmt(due)}` : 'Settled in Full'}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}
              {!splitPaymentMode && paymentMethod === 'Cash' && (
                <div className="mt-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 gap-2.5 items-center text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Cash Received
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={cashTendered}
                      onChange={(e) => setCashTendered(e.target.value)}
                      placeholder={String(netDue)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                    />
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Change Due</p>
                    <p className="text-sm font-bold text-emerald-700 tabular-nums mt-0.5">
                      {fmt(Math.max(0, Number(cashTendered || 0) - netDue))}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 text-sm border-amber-300 text-amber-800 hover:bg-amber-50"
                disabled={cart.length === 0 || holdingSaving || submitting}
                onClick={() => void saveCurrentCartAsHold()}
              >
                <PauseCircle className="w-4 h-4" />
                {holdingSaving ? 'Holding...' : 'Hold Bill'}
              </Button>
              <Button
                size="lg"
                className="sm:col-span-2 h-11 text-sm"
                disabled={cart.length === 0 || submitting || holdingSaving}
                onClick={() => void handleCheckout()}
              >
                <CreditCard className="w-4 h-4" />
                {submitting ? 'Processing...' : `Complete Sale & Issue Receipt (${fmt(netDue)})`}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Held Bills Drawer */}
      <Drawer
        open={holdsOpen}
        onClose={() => setHoldsOpen(false)}
        title={`Held Bills (${storeHeldBills.length})`}
        subtitle={
          permittedStores.find((s) => s.id === effectiveStoreId)?.name ??
          'Paused customer carts waiting to resume'
        }
      >
        {storeHeldBills.length === 0 ? (
          <EmptyState
            icon={<PauseCircle className="w-6 h-6" />}
            title="No bills on hold"
            description="Click Hold Bill on an active cart to pause a customer's checkout and serve the next customer."
          />
        ) : (
          <div className="space-y-3 text-sm">
            {storeHeldBills.map((hold) => {
              const itemsCount = (hold.lines ?? []).reduce((s, l) => s + Number(l.quantity), 0);
              const heldAt = new Date(hold.saleDate).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  key={hold.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {hold.saleNumber}
                        </span>
                        <StatusPill tone="warning" hideIcon>
                          On Hold
                        </StatusPill>
                      </div>
                      <p className="font-semibold text-slate-800 mt-1">
                        {hold.customerName}
                        {hold.customerPhone ? ` (${hold.customerPhone})` : ''}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {itemsCount} item(s) • Held {heldAt} by {hold.employeeName}
                      </p>
                    </div>
                    <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {fmt(Number(hold.totalAmount))}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2 space-y-1">
                    {(hold.lines ?? []).map((ln) => (
                      <div key={ln.id} className="flex justify-between gap-2">
                        <span className="truncate">
                          {ln.quantity}x {ln.productName} ({ln.sku})
                        </span>
                        <span className="tabular-nums shrink-0">
                          {fmt(Number(ln.quantity) * Number(ln.unitPrice))}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                      onClick={() => void handleDiscardHold(hold.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Discard
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={holdingSaving}
                      onClick={() => void handleResumeHold(hold)}
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> Resume Bill
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Drawer>

      {/* Store Receipt Drawer */}
      <Drawer
        open={Boolean(receiptSale)}
        onClose={() => setReceiptSale(null)}
        title={`Store Receipt — ${receiptSale?.billNumber ?? ''}`}
        subtitle={receiptSale ? `${receiptSale.storeName} • ${receiptSale.timestamp}` : undefined}
        footer={
          <Button
            size="sm"
            onClick={() => receiptSale && printPosReceipt(receiptSale)}
          >
            <Printer className="w-3.5 h-3.5" /> Print Receipt
          </Button>
        }
      >
        {receiptSale && (
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-4 text-xs font-mono">
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <p className="text-sm font-bold text-slate-900 font-sans">{tenant.name}</p>
              <p className="text-[13px] text-slate-600 font-sans">{receiptSale.storeName}</p>
              <p className="mt-1 font-bold">{receiptSale.billNumber}</p>
            </div>
            <div className="space-y-1 text-[11px] font-sans">
              <p>Customer: <strong>{receiptSale.customerName}</strong></p>
              <p>Cashier: {receiptSale.cashierName}</p>
              <p>Payment: {receiptSale.paymentMethod}</p>
            </div>
            <div className="border-y border-dashed border-slate-300 py-2.5 space-y-1.5">
              {receiptSale.lines.map((l) => (
                <div key={l.id} className="flex justify-between">
                  <span>{l.quantity}x {l.sku}</span>
                  <span>{fmt(l.quantity * l.unitPrice)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-right">
              <p>Discount: -{fmt(receiptSale.discountTotal)}</p>
              <p>Tax: {fmt(receiptSale.taxTotal)}</p>
              {receiptSale.storeCreditApplied > 0 && (
                <p>Store Credit: -{fmt(receiptSale.storeCreditApplied)}</p>
              )}
              <p className="text-sm font-bold text-slate-900 pt-1">
                NET PAID: {fmt(receiptSale.grandTotal)}
              </p>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
