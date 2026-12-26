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
  canExecuteDispatch,
  getOrderQuantities,
  isOrderPendingFulfilment,
} = require(path.join(SRC_ROOT, 'services/dispatch.ts'));
const { useSalesStore, WAREHOUSES } = require(path.join(SRC_ROOT, 'store/useSalesStore.ts'));
const { useCrmStore } = require(path.join(SRC_ROOT, 'store/useCrmStore.ts'));
const { DEMO_USERS } = require(path.join(SRC_ROOT, 'data/users.ts'));
const { TENANT_CONFIGS } = require(path.join(SRC_ROOT, 'data/tenants.ts'));
const { getTodayIsoDate, shiftIsoDate } = require(path.join(SRC_ROOT, 'utils/date.ts'));

const TENANT_ALPHA = TENANT_CONFIGS.alpha;
const TODAY = getTodayIsoDate(TENANT_ALPHA.timezone);
const DELIVERY = shiftIsoDate(TODAY, 3);

const SM = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const SE = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const SM_B2 = { ...SM, id: 'alpha-u-sm-b2', name: 'Hyderabad Manager', branchId: 'alpha-b2' };
const EMPLOYEES = [...DEMO_USERS, SM_B2];

const makeCtx = (actor, overrides = {}) => ({
  actor,
  tenant: TENANT_ALPHA,
  directReportIds: [SE.id],
  employees: EMPLOYEES,
  warehouses: WAREHOUSES,
  ...overrides,
});

const seedOrder = (overrides = {}) => {
  const order = {
    id: 'ord-dsp-test',
    orderNumber: 'SO-ALP-9001',
    source: 'Direct',
    customerId: 'c-1',
    customerName: 'Royal Looms Boutique',
    ownerId: SE.id,
    ownerName: SE.name,
    reportingManagerId: SM.id,
    branchId: 'alpha-b1',
    warehouseId: 'wh-1',
    warehouseName: 'Bengaluru Central Warehouse',
    lines: [
      {
        id: 'ln-a',
        productId: 'p-1',
        productName: "Men's Oxford Casual Shirt",
        variantId: 'v-101',
        sku: 'ALP-SH-NV-M',
        unit: 'Piece',
        quantity: 20,
        unitPrice: 920,
        discountPct: 0,
        taxPct: 12,
        dispatchedQty: 0,
      },
      {
        id: 'ln-b',
        productId: 'p-2',
        productName: 'Classic Slim Denim Jeans',
        variantId: 'v-201',
        sku: 'ALP-DN-IN-32',
        unit: 'Piece',
        quantity: 10,
        unitPrice: 1380,
        discountPct: 0,
        taxPct: 12,
        dispatchedQty: 0,
      },
    ],
    subtotal: 32200,
    discountTotal: 0,
    taxTotal: 3864,
    grandTotal: 36064,
    paymentTerms: 'Net 30 Days',
    deliveryDate: DELIVERY,
    confirmedDate: TODAY,
    status: 'Confirmed',
    stockReserved: true,
    createdAt: TODAY,
    ...overrides,
  };
  useSalesStore.setState((s) => ({ orders: [order, ...s.orders] }));
  return order;
};

let passed = 0;
async function test(name, fn) {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  useCrmStore.setState({
    tenantId: 'alpha',
    attendance: [SM, SE, SM_B2].filter(Boolean).map((u) => ({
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
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

(async () => {
  // 1. RBAC: SM can dispatch, SE cannot
  await test('RBAC: Sales Manager has dispatch create/edit; Sales Executive has none', () => {
    assert.equal(canExecuteDispatch(SM, TENANT_ALPHA), true);
    assert.equal(canExecuteDispatch(SE, TENANT_ALPHA), false);
    const ord = seedOrder();
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: ord.id, lineQtys: { 'ln-a': 5 }, carrier: 'BlueDart', deliveryReference: 'AWB-1' },
        makeCtx(SE)
      ).ok,
      false
    );
    const smRes = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 5 }, carrier: 'BlueDart', deliveryReference: 'AWB-1' },
      makeCtx(SM)
    );
    assert.equal(smRes.ok, true);
  });

  // 2. Security: missing/inactive/cross-tenant actor, out-of-scope, bad warehouse, cancelled/invalid status
  await test('Security: rejects missing, inactive, cross-tenant, out-of-scope, bad warehouse, and invalid status', () => {
    const ord = seedOrder();
    const params = { orderId: ord.id, lineQtys: { 'ln-a': 2 }, carrier: 'BlueDart', deliveryReference: 'AWB-SEC' };

    assert.equal(useSalesStore.getState().dispatchSalesOrder(params, makeCtx(null)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder(params, makeCtx({ ...SM, status: 'inactive' })).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder(params, makeCtx({ ...SM, tenantId: 'beta' })).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder(params, makeCtx(SM_B2)).ok, false);
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        params,
        makeCtx(SM, { warehouses: [{ id: 'wh-1', name: 'Other WH', branchId: 'alpha-b1', tenantId: 'beta' }] })
      ).ok,
      false
    );

    const cancelled = seedOrder({ id: 'ord-cancel', status: 'Cancelled' });
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder({ ...params, orderId: cancelled.id }, makeCtx(SM)).ok,
      false
    );
    const draft = seedOrder({ id: 'ord-draft', status: 'Draft' });
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder({ ...params, orderId: draft.id }, makeCtx(SM)).ok,
      false
    );
    const completed = seedOrder({ id: 'ord-comp', status: 'Completed' });
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder({ ...params, orderId: completed.id }, makeCtx(SM)).ok,
      false
    );
    const dispatched = seedOrder({ id: 'ord-dsp', status: 'Dispatched' });
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder({ ...params, orderId: dispatched.id }, makeCtx(SM)).ok,
      false
    );
  });

  // 3. Carrier & Delivery Reference required validation
  await test('Validates required Carrier / Fleet and Delivery Reference', () => {
    const ord = seedOrder();
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: ord.id, lineQtys: { 'ln-a': 2 }, carrier: '   ', deliveryReference: 'AWB-1' },
        makeCtx(SM)
      ).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: ord.id, lineQtys: { 'ln-a': 2 }, carrier: 'BlueDart', deliveryReference: '' },
        makeCtx(SM)
      ).ok,
      false
    );
  });

  // 4. Quantity & picking validations (0, neg, over-remaining, fractional, NaN, Infinity, fully dispatched line)
  await test('Rejects zero-all, negative, over-remaining, fractional, NaN, Infinity, and full-line additions', () => {
    const ord = seedOrder({
      lines: [
        { id: 'ln-1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 0 },
        { id: 'ln-done', productId: 'p-2', productName: 'Classic Slim Denim Jeans', variantId: 'v-201', sku: 'ALP-DN-IN-32', unit: 'Piece', quantity: 5, unitPrice: 1380, discountPct: 0, taxPct: 12, dispatchedQty: 5 },
      ],
    });
    const base = { orderId: ord.id, carrier: 'Express', deliveryReference: 'AWB-Q' };
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': 0, 'ln-done': 0 } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': -1 } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': 11 } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': 2.5 } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': NaN } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': Infinity } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-1': 'abc' } }, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().dispatchSalesOrder({ ...base, lineQtys: { 'ln-done': 1 } }, makeCtx(SM)).ok, false);
  });

  // 5. Partial -> second partial -> final full dispatch + immutable history + unique DSP numbers
  await test('Supports multi-step partial to full dispatch with immutable history and unique DSP numbers', () => {
    const ord = seedOrder();
    const d1 = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 8, 'ln-b': 0 }, carrier: 'BlueDart', deliveryReference: 'AWB-101', idempotencyKey: 'k1' },
      makeCtx(SM)
    );
    assert.equal(d1.ok, true);
    assert.equal(d1.data.isPartial, true);
    assert.match(d1.data.dispatchNumber, /^DSP-ALP-/);
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === ord.id).status, 'Processing');
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === ord.id).lines[0].dispatchedQty, 8);

    // Duplicate idempotencyKey rejected (dispatch, stock, and movement unchanged)
    const countBeforeRetry = useSalesStore.getState().dispatches.length;
    const mvBeforeRetry = useSalesStore.getState().stockMovements.length;
    const stockBeforeRetry = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-101' && b.warehouseId === 'wh-1').onHand;
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: ord.id, lineQtys: { 'ln-a': 8, 'ln-b': 0 }, carrier: 'BlueDart', deliveryReference: 'AWB-101', idempotencyKey: 'k1' },
        makeCtx(SM)
      ).ok,
      false
    );
    assert.equal(useSalesStore.getState().dispatches.length, countBeforeRetry);
    assert.equal(useSalesStore.getState().stockMovements.length, mvBeforeRetry);
    assert.equal(
      useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-101' && b.warehouseId === 'wh-1').onHand,
      stockBeforeRetry
    );

    // Legitimate subsequent partial dispatch with SAME carrier, deliveryReference, and qty using NEW request key SUCCEEDS
    const dSameRef = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 8, 'ln-b': 0 }, carrier: 'BlueDart', deliveryReference: 'AWB-101', idempotencyKey: 'k1-second' },
      makeCtx(SM)
    );
    assert.equal(dSameRef.ok, true);
    assert.equal(dSameRef.data.isPartial, true);
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === ord.id).lines[0].dispatchedQty, 16);

    const d2 = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 4, 'ln-b': 4 }, carrier: 'BlueDart', deliveryReference: 'AWB-102', idempotencyKey: 'k2' },
      makeCtx(SM)
    );
    assert.equal(d2.ok, true);
    assert.equal(d2.data.isPartial, true);
    assert.notEqual(d2.data.dispatchNumber, d1.data.dispatchNumber);
    assert.notEqual(d2.data.id, d1.data.id);
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === ord.id).status, 'Processing');

    const d3 = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 0, 'ln-b': 6 }, carrier: 'Delhivery', deliveryReference: 'AWB-103', idempotencyKey: 'k3' },
      makeCtx(SM)
    );
    assert.equal(d3.ok, true);
    assert.equal(d3.data.isPartial, false);
    const finalOrder = useSalesStore.getState().orders.find((o) => o.id === ord.id);
    assert.equal(finalOrder.status, 'Dispatched');
    assert.deepEqual(getOrderQuantities(finalOrder), { totalQty: 30, shippedQty: 30, remainingQty: 0 });
    assert.equal(isOrderPendingFulfilment(finalOrder), false);

    // Historical snapshot d1 unchanged
    const savedD1 = useSalesStore.getState().dispatches.find((d) => d.id === d1.data.id);
    assert.equal(savedD1.items[0].dispatchedQty, 8);
    assert.equal(savedD1.isPartial, true);
  });

  // 6. Duplicate variant lines keyed by line.id — aggregated stock check & single deduction
  await test('Duplicate variant lines use line.id independently and deduct aggregated stock exactly once', () => {
    const startBal = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-101' && b.warehouseId === 'wh-1');
    const ord = seedOrder({
      id: 'ord-dup-var',
      lines: [
        { id: 'dup-l1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 0 },
        { id: 'dup-l2', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 15, unitPrice: 920, discountPct: 5, taxPct: 12, dispatchedQty: 0 },
      ],
    });
    const res = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'dup-l1': 4, 'dup-l2': 6 }, carrier: 'BlueDart', deliveryReference: 'AWB-DUP' },
      makeCtx(SM)
    );
    assert.equal(res.ok, true);
    const afterBal = useSalesStore.getState().stockBalances.find((b) => b.id === startBal.id);
    assert.equal(afterBal.onHand, startBal.onHand - 10);
    assert.equal(afterBal.reserved, startBal.reserved - 10);
    assert.ok(afterBal.reserved >= 0);
    assert.equal(res.data.items.length, 1);
    assert.equal(res.data.items[0].dispatchedQty, 10);
    const updatedOrder = useSalesStore.getState().orders.find((o) => o.id === ord.id);
    assert.equal(updatedOrder.lines[0].dispatchedQty, 4);
    assert.equal(updatedOrder.lines[1].dispatchedQty, 6);
  });

  // 7. Non-reserved order preserves reserved; insufficient & missing stock row rejected atomically
  await test('Preserves reserved on non-reserved order and rejects insufficient or missing stock without mutating state', () => {
    const startBal = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-101' && b.warehouseId === 'wh-1');
    const nonResOrd = seedOrder({ id: 'ord-nonres', stockReserved: false });
    const okRes = useSalesStore.getState().dispatchSalesOrder(
      { orderId: nonResOrd.id, lineQtys: { 'ln-a': 5 }, carrier: 'DTDC', deliveryReference: 'AWB-NR' },
      makeCtx(SM)
    );
    assert.equal(okRes.ok, true);
    const afterBal = useSalesStore.getState().stockBalances.find((b) => b.id === startBal.id);
    assert.equal(afterBal.onHand, startBal.onHand - 5);
    assert.equal(afterBal.reserved, startBal.reserved);

    // Catalogue variant stockOnHand stays synced
    const prod = useSalesStore.getState().products.find((p) => p.id === 'p-1');
    const v101 = prod.variants.find((v) => v.id === 'v-101');
    const totalV101OnHand = useSalesStore.getState().stockBalances.filter((b) => b.variantId === 'v-101').reduce((s, b) => s + b.onHand, 0);
    assert.equal(v101.stockOnHand, totalV101OnHand);

    // Insufficient on-hand stock fails atomically
    useSalesStore.setState((s) => ({
      stockBalances: s.stockBalances.map((b) => (b.id === startBal.id ? { ...b, onHand: 1 } : b)),
    }));
    const dspCountBefore = useSalesStore.getState().dispatches.length;
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: nonResOrd.id, lineQtys: { 'ln-a': 5 }, carrier: 'DTDC', deliveryReference: 'AWB-LOW' },
        makeCtx(SM)
      ).ok,
      false
    );
    assert.equal(useSalesStore.getState().dispatches.length, dspCountBefore);
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === startBal.id).onHand, 1);

    // Missing stock row fails cleanly
    useSalesStore.setState((s) => ({
      stockBalances: s.stockBalances.filter((b) => b.id !== startBal.id),
    }));
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: nonResOrd.id, lineQtys: { 'ln-a': 2 }, carrier: 'DTDC', deliveryReference: 'AWB-MISS' },
        makeCtx(SM)
      ).ok,
      false
    );
  });

  // 8. AsyncStorage persistence & tenant isolation
  await test('Persists dispatches, stock updates, and order progress per tenant', async () => {
    const ord = seedOrder();
    const res = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 6 }, carrier: 'BlueDart', deliveryReference: 'AWB-PERSIST' },
      makeCtx(SM)
    );
    assert.equal(res.ok, true);
    await new Promise((r) => setTimeout(r, 20));
    const savedRaw = memStorage.get('resonira-mobile-sales-v2:alpha');
    assert.ok(savedRaw);
    const saved = JSON.parse(savedRaw);
    assert.ok(saved.dispatches.some((d) => d.id === res.data.id));

    await useSalesStore.getState().hydrateForTenant('beta');
    assert.equal(useSalesStore.getState().dispatches.length, 0);

    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.ok(useSalesStore.getState().dispatches.some((d) => d.id === res.data.id));
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === ord.id).lines[0].dispatchedQty, 6);
  });

  // 9. UI source parity assertions
  await test('Verifies DispatchScreen UI parity (Full Dispatch label, Pick & Dispatch, SKU search, counts, a11y, Reset Filters, safe key, Open Dispatch link)', () => {
    const dispSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-manager/sales/DispatchScreen.tsx'), 'utf8');
    const detailSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/OrderDetailsScreen.tsx'), 'utf8');

    assert.ok(dispSrc.includes('Pick & Dispatch'), 'Pick & Dispatch action must exist');
    assert.ok(dispSrc.includes('Confirm Dispatch'), 'Confirm Dispatch button must exist');
    assert.ok(dispSrc.includes("d.isPartial ? 'Partial Dispatch' : 'Full Dispatch'"), 'Must display Full Dispatch label');
    assert.ok(dispSrc.includes('d.warehouseName'), 'History card must display warehouseName');
    assert.ok(dispSrc.includes('item.sku.toLowerCase().includes(q)'), 'Search must cover SKU');
    assert.ok(dispSrc.includes('item.productName.toLowerCase().includes(q)'), 'Search must cover productName');
    assert.ok(dispSrc.includes('accessibilityState={{ selected: active }}'), 'Filter chips must expose selected state');
    assert.ok(dispSrc.includes('Reset Filters'), 'Empty state must include Reset Filters');
    assert.ok(dispSrc.includes('key={`${d.id}-${item.variantId}-${idx}`}'), 'History item keys must avoid variantId-only collision');
    assert.ok(detailSrc.includes('label="Open Dispatch"'), 'OrderDetailsScreen must provide Open Dispatch link');
    assert.ok(!dispSrc.includes('vehicleNumber') && !dispSrc.includes('driverName'), 'Must not invent unsupported vehicle/driver fields');

    // Pending queue helper excludes fully dispatched Confirmed order
    const fullButConfirmed = seedOrder({
      id: 'ord-full-confirmed',
      status: 'Confirmed',
      lines: [
        { id: 'f-1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 10 },
      ],
    });
    assert.equal(isOrderPendingFulfilment(fullButConfirmed), false);
  });

  // 10. Stock Movement Issue records, atomicity, legacy hydration, and tenant isolation
  await test('Creates atomic Issue StockMovementRecords, hydrates legacy storage safely, and isolates tenants', async () => {
    const ord = seedOrder();
    const startBal = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-101' && b.warehouseId === 'wh-1');

    // Failed dispatch creates zero movements
    const failRes = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 999 }, carrier: 'BlueDart', deliveryReference: 'AWB-FAIL', idempotencyKey: 'mv-fail' },
      makeCtx(SM)
    );
    assert.equal(failRes.ok, false);
    assert.equal(useSalesStore.getState().stockMovements.length, 0);

    // Successful dispatch creates Issue movement with exact fields
    const okRes = useSalesStore.getState().dispatchSalesOrder(
      { orderId: ord.id, lineQtys: { 'ln-a': 7, 'ln-b': 3 }, carrier: 'BlueDart', deliveryReference: 'AWB-MV1', idempotencyKey: 'mv-ok-1' },
      makeCtx(SM)
    );
    assert.equal(okRes.ok, true);
    const movements = useSalesStore.getState().stockMovements;
    assert.equal(movements.length, 2);
    const mvV101 = movements.find((m) => m.variantId === 'v-101');
    assert.ok(mvV101);
    assert.equal(mvV101.tenantId, 'alpha');
    assert.equal(mvV101.type, 'Issue');
    assert.equal(mvV101.reference, ord.orderNumber);
    assert.equal(mvV101.referenceNumber, okRes.data.dispatchNumber);
    assert.equal(mvV101.warehouseId, 'wh-1');
    assert.equal(mvV101.productId, 'p-1');
    assert.equal(mvV101.sku, 'ALP-SH-NV-M');
    assert.equal(mvV101.previousOnHand, startBal.onHand);
    assert.equal(mvV101.quantityDelta, -7);
    assert.equal(mvV101.balanceAfter, startBal.onHand - 7);
    assert.equal(mvV101.reservedSnapshot, startBal.reserved - 7);
    assert.equal(mvV101.actorName, SM.name);

    // Retry with same key creates no duplicate movement
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: ord.id, lineQtys: { 'ln-a': 7, 'ln-b': 3 }, carrier: 'BlueDart', deliveryReference: 'AWB-MV1', idempotencyKey: 'mv-ok-1' },
        makeCtx(SM)
      ).ok,
      false
    );
    assert.equal(useSalesStore.getState().stockMovements.length, 2);

    // Persistence & tenant isolation
    await new Promise((r) => setTimeout(r, 20));
    await useSalesStore.getState().hydrateForTenant('beta');
    assert.equal(useSalesStore.getState().stockMovements.length, 0);
    assert.equal(useSalesStore.getState().processedDispatchKeys.length, 0);

    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.equal(useSalesStore.getState().stockMovements.length, 2);
    assert.ok(useSalesStore.getState().processedDispatchKeys.includes('mv-ok-1'));

    // Legacy persisted payload missing stockMovements & processedDispatchKeys hydrates cleanly
    const legacyKey = 'resonira-mobile-sales-v2:alpha';
    const raw = JSON.parse(memStorage.get(legacyKey));
    delete raw.stockMovements;
    delete raw.processedDispatchKeys;
    memStorage.set(legacyKey, JSON.stringify(raw));
    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.deepEqual(useSalesStore.getState().stockMovements, []);
    assert.deepEqual(useSalesStore.getState().processedDispatchKeys, []);
    assert.ok(useSalesStore.getState().dispatches.some((d) => d.id === okRes.data.id));
  });

  // 11. Reserved-stock integrity (seed alignment, insufficient reserved rejection, multi-order aggregate)
  await test('Seed sb-1 reservation matches so-1 (60), rejects insufficient reservation atomically, and handles multiple orders', () => {
    const so1 = useSalesStore.getState().orders.find((o) => o.id === 'so-1');
    const sb1 = useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1');
    assert.equal(so1.lines[0].quantity - (so1.lines[0].dispatchedQty ?? 0), 60);
    assert.equal(sb1.reserved, 60, 'Seed sb-1.reserved must equal so-1 remaining reserved (60)');
    assert.equal(sb1.onHand, 184);

    // Full remaining dispatch of so-1 consumes all 60 reserved cleanly -> 0 reserved
    const fullSo1 = useSalesStore.getState().dispatchSalesOrder(
      { orderId: so1.id, lineQtys: { [so1.lines[0].id]: 60 }, carrier: 'BlueDart', deliveryReference: 'AWB-SO1-FINAL', idempotencyKey: 'so1-final' },
      makeCtx(SM)
    );
    assert.equal(fullSo1.ok, true);
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').reserved, 0);
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').onHand, 124);

    // Under-reserved balance rejects atomically (no stock, order, dispatch, or movement change)
    useSalesStore.setState((s) => ({
      stockBalances: s.stockBalances.map((b) => (b.id === 'sb-1' ? { ...b, onHand: 100, reserved: 5 } : b)),
    }));
    const multiOrd = seedOrder({
      id: 'ord-res-fail',
      stockReserved: true,
      lines: [
        { id: 'rf-1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 0 },
      ],
    });
    const dspBefore = useSalesStore.getState().dispatches.length;
    const mvBefore = useSalesStore.getState().stockMovements.length;
    const failRes = useSalesStore.getState().dispatchSalesOrder(
      { orderId: multiOrd.id, lineQtys: { 'rf-1': 8 }, carrier: 'BlueDart', deliveryReference: 'AWB-UNDER', idempotencyKey: 'under-res' },
      makeCtx(SM)
    );
    assert.equal(failRes.ok, false);
    assert.match(failRes.error, /Reserved stock is insufficient/i);
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').onHand, 100);
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').reserved, 5);
    assert.equal(useSalesStore.getState().orders.find((o) => o.id === multiOrd.id).lines[0].dispatchedQty, 0);
    assert.equal(useSalesStore.getState().dispatches.length, dspBefore);
    assert.equal(useSalesStore.getState().stockMovements.length, mvBefore);

    // Two reserved orders sharing same variant & warehouse
    useSalesStore.setState((s) => ({
      stockBalances: s.stockBalances.map((b) => (b.id === 'sb-1' ? { ...b, onHand: 100, reserved: 25 } : b)),
    }));
    const oA = seedOrder({
      id: 'ord-share-a',
      stockReserved: true,
      lines: [{ id: 'sa-1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 15, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 0 }],
    });
    const oB = seedOrder({
      id: 'ord-share-b',
      stockReserved: true,
      lines: [{ id: 'sb-l1', productId: 'p-1', productName: "Men's Oxford Casual Shirt", variantId: 'v-101', sku: 'ALP-SH-NV-M', unit: 'Piece', quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12, dispatchedQty: 0 }],
    });
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: oA.id, lineQtys: { 'sa-1': 15 }, carrier: 'BlueDart', deliveryReference: 'AWB-DC', idempotencyKey: 'share-a' },
        makeCtx(SM)
      ).ok,
      true
    );
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').reserved, 10);
    assert.equal(
      useSalesStore.getState().dispatchSalesOrder(
        { orderId: oB.id, lineQtys: { 'sb-l1': 10 }, carrier: 'BlueDart', deliveryReference: 'AWB-DC', idempotencyKey: 'share-b' },
        makeCtx(SM)
      ).ok,
      true
    );
    assert.equal(useSalesStore.getState().stockBalances.find((b) => b.id === 'sb-1').reserved, 0);
  });

  // 12. Verify DispatchScreen reuses requestKeyRef for retries and guards rapid double-taps
  await test('DispatchScreen generates request key per opened sheet and guards rapid double-taps', () => {
    const dispSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-manager/sales/DispatchScreen.tsx'), 'utf8');
    assert.ok(dispSrc.includes('requestKeyRef'), 'Must track request key per opened Pick & Dispatch session');
    assert.ok(dispSrc.includes('inFlightRef'), 'Must block rapid double taps');
  });

  console.log(`\nALL DISPATCH TESTS PASSED: ${passed}/${passed}`);
})().catch((err) => {
  console.error('DISPATCH TEST FAILED:', err);
  process.exit(1);
});
