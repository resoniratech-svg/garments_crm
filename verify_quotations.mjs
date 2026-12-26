import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const ts = req('./node_modules/typescript/lib/typescript.js');

const MOBILE_ROOT = process.cwd();
const SRC_ROOT = path.join(MOBILE_ROOT, 'src');

const memStorage = new Map();
const mockAsyncStorage = {
  getItem: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: async (k, v) => { memStorage.set(k, v); },
  removeItem: async (k) => { memStorage.delete(k); },
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (
    request === '@react-native-async-storage/async-storage' ||
    request === 'expo-secure-store' ||
    request === 'expo-location' ||
    request === 'react-native'
  ) {
    return request;
  }
  if (request.startsWith('@/')) {
    const base = path.join(SRC_ROOT, request.slice(2));
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
        return base + ext;
      }
    }
  }
  return origResolve.call(this, request, parent, isMain, options);
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return { default: mockAsyncStorage, ...mockAsyncStorage };
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => null,
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
  }
  if (request === 'expo-location') {
    return {
      PermissionStatus: { GRANTED: 'granted' },
      Accuracy: { Balanced: 3, High: 5 },
      requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
      hasServicesEnabledAsync: async () => false,
      getCurrentPositionAsync: async () => { throw new Error('unavailable'); },
      reverseGeocodeAsync: async () => [],
    };
  }
  if (request === 'react-native') {
    return { Platform: { OS: 'android' }, StyleSheet: { create: (x) => x } };
  }
  return origLoad.call(this, request, parent, isMain);
};

const require = req;
for (const ext of ['.ts', '.tsx']) {
  require.extensions[ext] = (mod, filename) => {
    const src = fs.readFileSync(filename, 'utf8');
    const out = ts.transpileModule(src, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        strict: false,
      },
    });
    mod._compile(out.outputText, filename);
  };
}

const {
  computeLineTotalInclusive,
  DEFAULT_DELIVERY_TIMELINE,
  matchesQuotationSearch,
  requiresDiscountApproval,
  resolvePostHydrationSkuSelection,
  resolveQuotationDisplayDate,
  validateQuotationDates,
  validateQuotationLines,
  validateValidUntilDate,
} = require(path.join(SRC_ROOT, 'services/quotations.ts'));
const { getPermittedWarehousesForActor } = require(path.join(SRC_ROOT, 'services/salesOrders.ts'));
const { computeDocumentTotals } = require(path.join(SRC_ROOT, 'data/sampleData.ts'));
const { computeTargetAchieved } = require(path.join(SRC_ROOT, 'services/targets.ts'));
const { useSalesStore, WAREHOUSES } = require(path.join(SRC_ROOT, 'store/useSalesStore.ts'));
const { useCrmStore } = require(path.join(SRC_ROOT, 'store/useCrmStore.ts'));
const { DEMO_USERS } = require(path.join(SRC_ROOT, 'data/users.ts'));
const { getTodayIsoDate, shiftIsoDate } = require(path.join(SRC_ROOT, 'utils/date.ts'));

const TODAY = getTodayIsoDate('Asia/Kolkata');
const FUTURE = shiftIsoDate(TODAY, 14);
const PAST = shiftIsoDate(TODAY, -2);

const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const exec2 = DEMO_USERS.find((u) => u.id === 'alpha-u-se2');
const inactiveExec = { ...exec, status: 'inactive' };
const betaManager = { ...manager, id: 'beta-u-sm', tenantId: 'beta' };
const otherEmp = { ...exec, id: 'alpha-u-other', name: 'Other Rep', reportingManagerId: 'other-mgr' };
const allEmps = [manager, exec, exec2, otherEmp];

const alphaTenant = {
  id: 'alpha',
  code: 'ALPHA-ENT',
  name: 'Company Alpha',
  currency: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
  enabledModules: ['quotations', 'sales_orders', 'customers', 'sales_targets', 'dashboard'],
  branches: [{ id: 'alpha-b1', name: 'Bengaluru HQ' }],
  theme: { accent: '#4F46E5', accentSoft: '#EEF2FF', accentBorder: '#C7D2FE', accentFg: '#3730A3' },
};

const activeCustomer = {
  id: 'c-1',
  customerCode: 'CUST-ALP-101',
  businessName: 'Royal Looms Boutique',
  ownerId: exec.id,
  branchId: 'alpha-b1',
  status: 'Active',
};
const otherCustomer = {
  id: 'c-other',
  customerCode: 'CUST-ALP-999',
  businessName: 'Unrelated Store',
  ownerId: otherEmp.id,
  branchId: 'alpha-b1',
  status: 'Active',
};
const inactiveCustomer = {
  id: 'c-inact',
  customerCode: 'CUST-ALP-888',
  businessName: 'Closed Account',
  ownerId: exec.id,
  branchId: 'alpha-b1',
  status: 'Inactive',
};
const allCustomers = [activeCustomer, otherCustomer, inactiveCustomer];

const baseLine = {
  id: 'ln-1',
  productId: 'p-1',
  productName: "Men's Oxford Casual Shirt",
  variantId: 'v-101',
  sku: 'ALP-SH-NV-M',
  unit: 'Piece',
  quantity: 2,
  unitPrice: 1000,
  discountPct: 0,
  taxPct: 12,
};

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

const makeCtx = (actor, extra = {}) => ({
  actor,
  tenant: alphaTenant,
  customers: allCustomers,
  employees: allEmps,
  ...extra,
});

async function run() {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  useCrmStore.setState({
    tenantId: 'alpha',
    attendance: [manager, exec, exec2, otherEmp].filter(Boolean).map((u) => ({
      id: `seed-att-${u.id}`,
      employeeId: u.id,
      employeeName: u.name,
      branchId: u.branchId ?? 'alpha-b1',
      branchName: u.branchName ?? 'HQ',
      date: TODAY,
      checkInTime: '09:00',
      status: 'Present',
      locationStatus: 'Verified',
    })),
  });

  // --- A. SECURITY & PERMISSIONS ---
  await test('1-3. Missing, inactive, and wrong-tenant actor rejected', () => {
    const params = {
      customerId: activeCustomer.id,
      customerName: activeCustomer.businessName,
      ownerId: exec.id,
      ownerName: exec.name,
      branchId: 'alpha-b1',
      warehouseId: 'wh-1',
      warehouseName: 'Bengaluru Central Warehouse',
      validUntil: FUTURE,
      lines: [baseLine],
      notes: '',
      terms: 'Net 30 Days',
    };
    assert.equal(useSalesStore.getState().createQuotation(params, makeCtx(null)).ok, false);
    assert.equal(useSalesStore.getState().createQuotation(params, makeCtx(inactiveExec)).ok, false);
    assert.equal(useSalesStore.getState().createQuotation(params, makeCtx(betaManager)).ok, false);
  });

  // Create quote owned by exec (5% discount — no approval) and quote with 8% discount (pending approval)
  let qNormal;
  let qPendingDisc;
  let qOther;

  await test('35-36. Exactly 5% does NOT require approval; >5% requires approval', () => {
    const r5 = useSalesStore.getState().createQuotation(
      {
        customerId: activeCustomer.id,
        customerName: activeCustomer.businessName,
        ownerId: exec.id,
        ownerName: exec.name,
        reportingManagerId: exec.reportingManagerId,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: FUTURE,
        lines: [{ ...baseLine, discountPct: 5 }],
        notes: 'Exactly 5%',
        terms: 'Net 30 Days',
      },
      makeCtx(exec)
    );
    assert.equal(r5.ok, true);
    assert.equal(r5.data.approvalRequired, false);
    assert.equal(r5.data.approvalStatus, 'Not Required');
    assert.match(r5.data.quoteNumber, /^QT-ALP-/);
    qNormal = r5.data;

    const r8 = useSalesStore.getState().createQuotation(
      {
        customerId: activeCustomer.id,
        customerName: activeCustomer.businessName,
        ownerId: exec.id,
        ownerName: exec.name,
        reportingManagerId: exec.reportingManagerId,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: FUTURE,
        lines: [{ ...baseLine, discountPct: 8 }],
        notes: 'Festive bulk discount',
        terms: 'Net 30 Days',
      },
      makeCtx(exec)
    );
    assert.equal(r8.ok, true);
    assert.equal(r8.data.approvalRequired, true);
    assert.equal(r8.data.approvalStatus, 'Pending');
    qPendingDisc = r8.data;

    const rOther = useSalesStore.getState().createQuotation(
      {
        customerId: otherCustomer.id,
        customerName: otherCustomer.businessName,
        ownerId: otherEmp.id,
        ownerName: otherEmp.name,
        reportingManagerId: otherEmp.reportingManagerId,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: FUTURE,
        lines: [baseLine],
        notes: '',
        terms: 'Net 30 Days',
      },
      makeCtx({ ...otherEmp, permissions: exec.permissions })
    );
    assert.equal(rOther.ok, true);
    qOther = rOther.data;
  });

  await test('4-10. Scope, cross-tenant, unauthorized approval/convert/status, and customer ownership', () => {
    // SE cannot access another rep's quote
    assert.equal(useSalesStore.getState().updateQuotationStatus(qOther.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, false);
    // SM cannot access unrelated rep's quote
    assert.equal(useSalesStore.getState().updateQuotationStatus(qOther.id, 'Sent', undefined, undefined, makeCtx(manager)).ok, false);
    // Cross-tenant status update rejected
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Sent', undefined, undefined, makeCtx(betaManager)).ok, false);
    // SE cannot approve discount
    assert.equal(useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Draft', 'Approved', undefined, makeCtx(exec)).ok, false);
    // SE cannot send unapproved >5% discount
    assert.equal(useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, false);
    // SE cannot convert quotation (no sales_orders:create? check actual profile)
    assert.equal(useSalesStore.getState().convertQuotationToOrder(qNormal.id, makeCtx(exec)).ok, false);
    // Invalid / inactive / out-of-scope customer rejected
    const badCustBase = {
      ownerId: exec.id,
      ownerName: exec.name,
      branchId: 'alpha-b1',
      warehouseId: 'wh-1',
      warehouseName: 'Bengaluru Central Warehouse',
      validUntil: FUTURE,
      lines: [baseLine],
      notes: '',
      terms: 'Net 30 Days',
    };
    assert.equal(
      useSalesStore.getState().createQuotation({ ...badCustBase, customerId: otherCustomer.id, customerName: 'X' }, makeCtx(exec)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createQuotation({ ...badCustBase, customerId: inactiveCustomer.id, customerName: 'X' }, makeCtx(exec)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createQuotation({ ...badCustBase, customerId: 'ghost-c', customerName: 'X' }, makeCtx(exec)).ok,
      false
    );
  });

  // --- B. STATUS & LIFECYCLE ---
  await test('19-20. Discount approval keeps status Draft and sets approvalStatus Approved (no auto-send)', () => {
    // Reject auto-send during approval
    assert.equal(
      useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Sent', 'Approved', undefined, makeCtx(manager)).ok,
      false
    );
    // Valid approval keeps Draft
    const ok = useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Draft', 'Approved', undefined, makeCtx(manager));
    assert.equal(ok.ok, true);
    const updated = useSalesStore.getState().quotations.find((q) => q.id === qPendingDisc.id);
    assert.equal(updated.status, 'Draft');
    assert.equal(updated.approvalStatus, 'Approved');

    // Now Draft -> Sent allowed
    assert.equal(
      useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Sent', undefined, undefined, makeCtx(exec)).ok,
      true
    );
  });

  await test('11-18, 21. Valid & invalid status transitions + mandatory rejection reason', () => {
    // Draft -> Expired rejected
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Expired', undefined, undefined, makeCtx(exec)).ok, false);
    // Draft -> Accepted rejected
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Accepted', undefined, undefined, makeCtx(exec)).ok, false);
    // Draft -> Sent allowed
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, true);
    // Sent -> Accepted allowed
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Accepted', undefined, undefined, makeCtx(exec)).ok, true);
    // Accepted -> Sent / Expired rejected
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, false);
    assert.equal(useSalesStore.getState().updateQuotationStatus(qNormal.id, 'Expired', undefined, undefined, makeCtx(exec)).ok, false);

    // Sent -> Rejected requires reason; Rejected -> Sent rejected
    assert.equal(useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Rejected', undefined, '   ', makeCtx(manager)).ok, false);
    assert.equal(useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Rejected', undefined, 'Price too high', makeCtx(manager)).ok, true);
    assert.equal(useSalesStore.getState().updateQuotationStatus(qPendingDisc.id, 'Sent', undefined, undefined, makeCtx(manager)).ok, false);

    // Sent -> Expired allowed; Expired -> Sent rejected
    const qExp = useSalesStore.getState().createQuotation(
      {
        customerId: activeCustomer.id,
        customerName: activeCustomer.businessName,
        ownerId: exec.id,
        ownerName: exec.name,
        reportingManagerId: exec.reportingManagerId,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: FUTURE,
        lines: [baseLine],
        notes: '',
        terms: 'Net 30 Days',
      },
      makeCtx(exec)
    ).data;
    assert.equal(useSalesStore.getState().updateQuotationStatus(qExp.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, true);
    assert.equal(useSalesStore.getState().updateQuotationStatus(qExp.id, 'Expired', undefined, undefined, makeCtx(exec)).ok, true);
    assert.equal(useSalesStore.getState().updateQuotationStatus(qExp.id, 'Sent', undefined, undefined, makeCtx(exec)).ok, false);
  });

  await test('22, 39, 44-45. Conversion: expired blocked, orphan order avoided on low stock, duplicate conversion blocked', () => {
    // Low stock blocks conversion without creating orphan order
    const ordersBefore = useSalesStore.getState().orders.length;
    const qHuge = useSalesStore.getState().createQuotation(
      {
        customerId: activeCustomer.id,
        customerName: activeCustomer.businessName,
        ownerId: manager.id,
        ownerName: manager.name,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: FUTURE,
        lines: [{ ...baseLine, quantity: 999999 }],
        notes: '',
        terms: 'Net 30 Days',
      },
      makeCtx(manager)
    ).data;
    useSalesStore.getState().updateQuotationStatus(qHuge.id, 'Sent', undefined, undefined, makeCtx(manager));
    useSalesStore.getState().updateQuotationStatus(qHuge.id, 'Accepted', undefined, undefined, makeCtx(manager));
    const failStock = useSalesStore.getState().convertQuotationToOrder(qHuge.id, makeCtx(manager));
    assert.equal(failStock.ok, false);
    assert.equal(useSalesStore.getState().orders.length, ordersBefore, 'No orphan Sales Order created');

    // Past validUntil blocks conversion even if status is Accepted
    const pastAccepted = { ...qNormal, id: 'qt-past-acc', status: 'Accepted', validUntil: PAST, convertedOrderId: undefined };
    useSalesStore.setState((s) => ({ quotations: [pastAccepted, ...s.quotations] }));
    assert.equal(useSalesStore.getState().convertQuotationToOrder(pastAccepted.id, makeCtx(manager)).ok, false);

    // Valid manager conversion succeeds once, uses tenant prefix SO-ALP-, duplicate blocked
    const conv1 = useSalesStore.getState().convertQuotationToOrder(qNormal.id, makeCtx(manager));
    assert.equal(conv1.ok, true);
    assert.match(conv1.data.orderNumber, /^SO-ALP-/);
    assert.equal(conv1.data.status, 'Confirmed');
    const conv2 = useSalesStore.getState().convertQuotationToOrder(qNormal.id, makeCtx(manager));
    assert.equal(conv2.ok, false);
  });

  // --- C. CALCULATIONS ---
  await test('23-30. Line totals (incl. tax), document totals & rounding edge cases', () => {
    assert.equal(computeLineTotalInclusive({ quantity: 10, unitPrice: 1000, discountPct: 0, taxPct: 12 }), 11200);
    assert.equal(computeLineTotalInclusive({ quantity: 10, unitPrice: 1000, discountPct: 10, taxPct: 12 }), 10080);
    const lines = [
      { quantity: 3, unitPrice: 333.33, discountPct: 10, taxPct: 12 },
      { quantity: 5, unitPrice: 500, discountPct: 5, taxPct: 18 },
    ];
    const t = computeDocumentTotals(lines);
    assert.equal(t.subtotal, Math.round(999.99 + 2500));
    assert.equal(t.discountTotal, Math.round(99.999 + 125));
    assert.equal(t.taxTotal, Math.round(899.991 * 0.12 + 2375 * 0.18));
    assert.equal(t.grandTotal, Math.round((999.99 + 2500) - (99.999 + 125) + (899.991 * 0.12 + 2375 * 0.18)));
    assert.equal(requiresDiscountApproval([{ discountPct: 5 }]), false);
    assert.equal(requiresDiscountApproval([{ discountPct: 5.01 }]), true);
  });

  // --- D. VALIDATION ---
  await test('31-34, 37-38, 40. Strict line, date, and empty quotation validation', () => {
    assert.equal(validateQuotationLines([]).ok, false);
    assert.equal(validateQuotationLines([{ ...baseLine, quantity: 0 }]).ok, false);
    assert.equal(validateQuotationLines([{ ...baseLine, quantity: -3 }]).ok, false);
    assert.equal(validateQuotationLines([{ ...baseLine, unitPrice: -10 }]).ok, false);
    assert.equal(validateQuotationLines([{ ...baseLine, discountPct: 51 }]).ok, false);
    assert.equal(validateQuotationLines([{ ...baseLine, discountPct: 50 }]).ok, true);
    assert.equal(validateQuotationLines([{ ...baseLine, taxPct: 101 }]).ok, false);
    assert.equal(validateValidUntilDate('2026-02-30', TODAY).ok, false);
    assert.equal(validateValidUntilDate(PAST, TODAY).ok, false);
    assert.equal(validateValidUntilDate(TODAY, TODAY).ok, true);
  });

  // --- E. PERSISTENCE & TARGET EXCLUSION ---
  await test('41-43. AsyncStorage persistence & tenant isolation', async () => {
    await new Promise((r) => setTimeout(r, 20));
    const savedRaw = await mockAsyncStorage.getItem('resonira-mobile-sales-v2:alpha');
    assert.ok(savedRaw);
    const saved = JSON.parse(savedRaw);
    assert.ok(saved.quotations.some((q) => q.id === qNormal.id));
    // Hydrate beta — must NOT see alpha quotations
    await useSalesStore.getState().hydrateForTenant('beta');
    assert.equal(useSalesStore.getState().quotations.length, 0);
    // Re-hydrate alpha — persists intact
    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.ok(useSalesStore.getState().quotations.some((q) => q.id === qNormal.id));
  });

  await test('46. Sales Target excludes quotations by default', () => {
    const tgt = {
      id: 't-exc',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: TODAY.slice(0, 7),
      branchId: 'alpha-b1',
      status: 'Approved',
      targetAmount: 100000,
      confirmedOrdersValue: 20000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 50000,
      history: [],
    };
    assert.equal(computeTargetAchieved(tgt, { basis: 'confirmed_orders', includeQuotations: false }), 20000);
    assert.equal(computeTargetAchieved(tgt, { basis: 'confirmed_orders', includeQuotations: true }), 70000);
  });

  await test('47. Prompt worked example: 20 x 920, 5% disc, 12% GST => Line Total & Grand Total = 19,578', () => {
    const sample = { quantity: 20, unitPrice: 920, discountPct: 5, taxPct: 12 };
    assert.equal(computeLineTotalInclusive(sample), 19578);
    const doc = computeDocumentTotals([sample]);
    assert.equal(doc.subtotal, 18400);
    assert.equal(doc.discountTotal, 920);
    assert.equal(doc.taxTotal, 2098);
    assert.equal(doc.grandTotal, 19578);
    assert.equal(requiresDiscountApproval([sample]), false, 'Exactly 5% does not trigger approval');
  });

  await test('48. Omitted customers directory rejected in createQuotation & updateDraftQuotation', () => {
    const baseParams = {
      customerId: activeCustomer.id,
      customerName: activeCustomer.businessName,
      ownerId: exec.id,
      ownerName: exec.name,
      branchId: 'alpha-b1',
      warehouseId: 'wh-1',
      warehouseName: 'Bengaluru Central Warehouse',
      validUntil: FUTURE,
      lines: [baseLine],
      notes: '',
      terms: 'Net 30 Days',
    };
    assert.equal(
      useSalesStore.getState().createQuotation(baseParams, { actor: exec, tenant: alphaTenant, employees: allEmps }).ok,
      false
    );
    const draft = useSalesStore.getState().createQuotation(baseParams, makeCtx(exec)).data;
    assert.equal(
      useSalesStore.getState().updateDraftQuotation(
        draft.id,
        { lines: [baseLine], notes: 'Edit', terms: 'Net 30 Days' },
        { actor: exec, tenant: alphaTenant, employees: allEmps }
      ).ok,
      false
    );
  });

  // --- F. PHASE 2 PARITY TESTS ---
  await test('49. Quote Date & Delivery Timeline defaults, custom values, persistence, draft edit & historical fallback', async () => {
    const baseInput = {
      customerId: activeCustomer.id,
      customerName: activeCustomer.businessName,
      ownerId: exec.id,
      ownerName: exec.name,
      reportingManagerId: exec.reportingManagerId,
      branchId: 'alpha-b1',
      warehouseId: 'wh-1',
      warehouseName: 'Bengaluru Central Warehouse',
      lines: [baseLine],
      notes: '',
      terms: 'Net 30 Days',
    };

    // Defaults
    const rDef = useSalesStore.getState().createQuotation(baseInput, makeCtx(exec));
    assert.equal(rDef.ok, true);
    assert.equal(rDef.data.quoteDate, TODAY);
    assert.equal(rDef.data.validUntil, shiftIsoDate(TODAY, 14));
    assert.equal(rDef.data.deliveryTimeline, DEFAULT_DELIVERY_TIMELINE);

    // Custom quoteDate & deliveryTimeline persisted
    const customQuoteDate = shiftIsoDate(TODAY, -3);
    const customValidUntil = shiftIsoDate(customQuoteDate, 10);
    const rCust = useSalesStore.getState().createQuotation(
      {
        ...baseInput,
        quoteDate: customQuoteDate,
        validUntil: customValidUntil,
        deliveryTimeline: '10-12 business days',
      },
      makeCtx(exec)
    );
    assert.equal(rCust.ok, true);
    assert.equal(rCust.data.quoteDate, customQuoteDate);
    assert.equal(rCust.data.validUntil, customValidUntil);
    assert.equal(rCust.data.deliveryTimeline, '10-12 business days');

    // Draft edit preserves custom values & rejects invalid validUntil < quoteDate
    const badEdit = useSalesStore.getState().updateDraftQuotation(
      rCust.data.id,
      {
        quoteDate: shiftIsoDate(customValidUntil, 2),
        validUntil: customValidUntil,
        lines: [baseLine],
        notes: 'Bad date order',
        terms: 'Net 30 Days',
      },
      makeCtx(exec)
    );
    assert.equal(badEdit.ok, false);
    assert.match(badEdit.error, /earlier than Quote Date/i);

    const goodEdit = useSalesStore.getState().updateDraftQuotation(
      rCust.data.id,
      {
        quoteDate: customQuoteDate,
        validUntil: customValidUntil,
        deliveryTimeline: '14 business days',
        lines: [baseLine],
        notes: 'Updated',
        terms: 'Net 45 Days',
      },
      makeCtx(exec)
    );
    assert.equal(goodEdit.ok, true);
    assert.equal(goodEdit.data.quoteDate, customQuoteDate);
    assert.equal(goodEdit.data.deliveryTimeline, '14 business days');

    // Historical record without quoteDate falls back to createdAt for display only
    const legacy = { quoteDate: undefined, createdAt: '12 Dec 2026' };
    assert.equal(resolveQuotationDisplayDate(legacy), '12 Dec 2026');
    assert.equal(resolveQuotationDisplayDate({ quoteDate: '2026-12-20', createdAt: '12 Dec 2026' }), '2026-12-20');

    // Reload from AsyncStorage preserves quoteDate & deliveryTimeline
    await new Promise((r) => setTimeout(r, 20));
    await useSalesStore.getState().hydrateForTenant('alpha');
    const reloaded = useSalesStore.getState().quotations.find((q) => q.id === rCust.data.id);
    assert.equal(reloaded.quoteDate, customQuoteDate);
    assert.equal(reloaded.deliveryTimeline, '14 business days');
  });

  await test('50. validateQuotationDates enforces validUntil >= quoteDate and rejects invalid dates', () => {
    assert.equal(validateQuotationDates({ quoteDate: '2026-12-10', validUntil: '2026-12-10' }).ok, true);
    assert.equal(validateQuotationDates({ quoteDate: '2026-12-10', validUntil: '2026-12-20' }).ok, true);
    const rev = validateQuotationDates({ quoteDate: '2026-12-20', validUntil: '2026-12-10' });
    assert.equal(rev.ok, false);
    assert.match(rev.error, /earlier than Quote Date/i);
    assert.equal(validateQuotationDates({ quoteDate: '2026-02-30', validUntil: '2026-03-01' }).ok, false);
    assert.equal(validateQuotationDates({ quoteDate: '2026-12-10', validUntil: '2026-13-01' }).ok, false);

    // Store rejects create when validUntil < quoteDate
    const storeBad = useSalesStore.getState().createQuotation(
      {
        customerId: activeCustomer.id,
        customerName: activeCustomer.businessName,
        ownerId: exec.id,
        ownerName: exec.name,
        branchId: 'alpha-b1',
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        quoteDate: '2026-12-20',
        validUntil: '2026-12-19',
        lines: [baseLine],
        notes: '',
        terms: 'Net 30 Days',
      },
      makeCtx(exec)
    );
    assert.equal(storeBad.ok, false);
  });

  await test('51. matchesQuotationSearch covers quote#, customer, owner, warehouse, line SKU & productName', () => {
    const sampleQuote = {
      quoteNumber: 'QT-ALP-1200',
      customerName: 'Apex Garments Hub',
      ownerName: 'Priya Menon',
      warehouseName: 'Chennai Coastal Depot',
      lines: [
        { sku: 'ALP-SH-NV-M', productName: 'Oxford Casual Shirt' },
        { sku: 'ALP-TR-BK-32', productName: 'Slim Chino Trouser' },
      ],
    };
    assert.equal(matchesQuotationSearch(sampleQuote, ''), true);
    assert.equal(matchesQuotationSearch(sampleQuote, '1200'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'apex'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'PRIYA'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'coastal depot'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'alp-tr-bk-32'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'chino trouser'), true);
    assert.equal(matchesQuotationSearch(sampleQuote, 'does-not-exist'), false);

    // Missing optional fields handled safely
    const sparse = {
      quoteNumber: undefined,
      customerName: undefined,
      ownerName: undefined,
      warehouseName: undefined,
      lines: undefined,
    };
    assert.equal(matchesQuotationSearch(sparse, 'abc'), false);
    assert.equal(matchesQuotationSearch(sparse, ''), true);
  });

  await test('52. Tenant-scoped warehouse filter options fail closed', () => {
    const betaTenant = { ...alphaTenant, id: 'beta', branches: [{ id: 'beta-b1', name: 'Beta HQ' }] };
    assert.equal(getPermittedWarehousesForActor(null, manager, 'company', WAREHOUSES).length, 0);
    assert.equal(getPermittedWarehousesForActor(betaTenant, betaManager, 'company', WAREHOUSES).length, 0);
    const alphaBranchOnly = getPermittedWarehousesForActor(
      { ...alphaTenant, branches: [{ id: 'alpha-b1', name: 'BLR' }, { id: 'alpha-b2', name: 'HYD' }] },
      { branchId: 'alpha-b1', roleCategory: 'field_sales_executive' },
      'own',
      WAREHOUSES
    );
    assert.deepEqual(alphaBranchOnly.map((w) => w.id), ['wh-1']);
  });

  await test('53. Timezone safety for Asia/Kolkata, UTC, and Asia/Kathmandu', () => {
    for (const tz of ['Asia/Kolkata', 'UTC', 'Asia/Kathmandu']) {
      const tzToday = getTodayIsoDate(tz);
      assert.match(tzToday, /^\d{4}-\d{2}-\d{2}$/);
      const tzNext = shiftIsoDate(tzToday, 14);
      const check = validateQuotationDates({ quoteDate: tzToday, validUntil: tzNext, today: tzToday });
      assert.equal(check.ok, true);
      assert.equal(check.quoteDate, tzToday);
      assert.equal(check.validUntil, tzNext);
    }
  });

  await test('54. Static screen contracts: tenant resets, warehouse filter, timeZone props, preview & share fields', () => {
    const listSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/QuotationsScreen.tsx'), 'utf8');
    assert.match(listSrc, /prevTenantIdRef/);
    assert.match(listSrc, /matchesQuotationSearch/);
    assert.match(listSrc, /getPermittedWarehousesForActor/);
    assert.match(listSrc, /All Warehouses/);
    assert.match(listSrc, /setWarehouseFilter\('All'\)/);

    const createSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/CreateQuotationScreen.tsx'), 'utf8');
    assert.match(createSrc, /prevTenantIdRef/);
    assert.match(createSrc, /label="Delivery Timeline"/);
    assert.match(createSrc, /Select Quote Date/);
    assert.match(createSrc, /validateQuotationDates/);
    const tzMatches = createSrc.match(/timeZone=\{tenant\?\.timezone\}/g) ?? [];
    assert.equal(tzMatches.length, 2, 'Both Quote Date and Valid Until DatePickerField must pass tenant timezone');

    const detailsSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/QuotationDetailsScreen.tsx'), 'utf8');
    assert.match(detailsSrc, /prevTenantIdRef/);
    assert.match(detailsSrc, /resolveQuotationDisplayDate/);
    assert.match(detailsSrc, /GSTIN \/ Tax ID/);
    assert.match(detailsSrc, /Delivery Timeline/);
    assert.match(detailsSrc, /Sales Rep:/);
    assert.match(detailsSrc, /Terms & Conditions/);
    assert.match(detailsSrc, /Customer Acceptance/);
    assert.match(detailsSrc, /Authorized Signatory/);
  });

  await test('55. Post-hydration SKU & price sync clears stale tenant state and preserves active user edits', () => {
    const tenantAProducts = [
      { variants: [{ id: 'a-v1', sellingPrice: 1200 }, { id: 'a-v2', sellingPrice: 1500 }] },
    ];
    const tenantBProducts = [
      { variants: [{ id: 'b-v1', sellingPrice: 850 }, { id: 'b-v2', sellingPrice: 990 }] },
    ];
    const tenantCProducts = [];

    // 1. Tenant A -> B while B is still hydrating: clears previous SKU & price
    const pendingHydration = resolvePostHydrationSkuSelection({
      isHydratedForTenant: false,
      products: tenantAProducts,
      selectedSku: 'a-v2',
      priceInput: '1450',
    });
    assert.deepEqual(pendingHydration, { changed: true, selectedSku: '', priceInput: '' });

    // 2. Already cleared while awaiting hydration: no redundant state churn
    const pendingStable = resolvePostHydrationSkuSelection({
      isHydratedForTenant: false,
      products: [],
      selectedSku: '',
      priceInput: '',
    });
    assert.equal(pendingStable.changed, false);

    // 3. Tenant B hydrates: never restores Tenant A selection; picks B's first variant
    const bHydrated = resolvePostHydrationSkuSelection({
      isHydratedForTenant: true,
      products: tenantBProducts,
      selectedSku: 'a-v2',
      priceInput: '1450',
    });
    assert.deepEqual(bHydrated, { changed: true, selectedSku: 'b-v1', priceInput: '850' });

    // 4. User selects another SKU & enters custom price: ordinary rerender preserves input
    const userEdited = resolvePostHydrationSkuSelection({
      isHydratedForTenant: true,
      products: tenantBProducts,
      selectedSku: 'b-v2',
      priceInput: '925',
    });
    assert.deepEqual(userEdited, { changed: false, selectedSku: 'b-v2', priceInput: '925' });

    // 5. Tenant B -> C (no products): clears selection & price
    const cEmpty = resolvePostHydrationSkuSelection({
      isHydratedForTenant: true,
      products: tenantCProducts,
      selectedSku: 'b-v2',
      priceInput: '925',
    });
    assert.deepEqual(cEmpty, { changed: true, selectedSku: '', priceInput: '' });

    // 6. Tenant -> null: stays cleared
    const toNull = resolvePostHydrationSkuSelection({
      isHydratedForTenant: false,
      products: tenantBProducts,
      selectedSku: 'b-v1',
      priceInput: '850',
    });
    assert.deepEqual(toNull, { changed: true, selectedSku: '', priceInput: '' });

    // 7. null -> valid tenant A hydration: selects A's first variant
    const nullToA = resolvePostHydrationSkuSelection({
      isHydratedForTenant: true,
      products: tenantAProducts,
      selectedSku: '',
      priceInput: '',
    });
    assert.deepEqual(nullToA, { changed: true, selectedSku: 'a-v1', priceInput: '1200' });

    // 8. Static wiring check in CreateQuotationScreen.tsx
    const createSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/CreateQuotationScreen.tsx'), 'utf8');
    assert.match(createSrc, /const salesTenantId = useSalesStore\(\(s\) => s\.tenantId\)/);
    assert.match(createSrc, /resolvePostHydrationSkuSelection/);
    assert.match(createSrc, /setSelectedSku\(''\)/);
    assert.match(createSrc, /setPriceInput\(''\)/);
  });

  console.log(`verify_quotations: ${passed}/${passed} PASS`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
