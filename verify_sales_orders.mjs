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
  computeDueDateFromTerms,
  getPermittedWarehousesForActor,
  getTenantWarehouses,
  validateDeliveryDate,
  validateOrderLines,
} = require(path.join(SRC_ROOT, 'services/salesOrders.ts'));
const { resolvePostHydrationSkuSelection } = require(path.join(SRC_ROOT, 'services/quotations.ts'));
const { computeDocumentTotals, INITIAL_CUSTOMERS } = require(path.join(SRC_ROOT, 'data/sampleData.ts'));
const { mapStatusToTone } = require(path.join(SRC_ROOT, 'components/ui/StatusPill.tsx'));
const { useSalesStore, WAREHOUSES, getAvailableStock } = require(path.join(SRC_ROOT, 'store/useSalesStore.ts'));
const { useCrmStore } = require(path.join(SRC_ROOT, 'store/useCrmStore.ts'));
const { zustandAsyncStorage } = require(path.join(SRC_ROOT, 'services/storage.ts'));
const { DEMO_USERS } = require(path.join(SRC_ROOT, 'data/users.ts'));
const { TENANT_CONFIGS } = require(path.join(SRC_ROOT, 'data/tenants.ts'));
const { getTodayIsoDate, shiftIsoDate } = require(path.join(SRC_ROOT, 'utils/date.ts'));

const TENANT_ALPHA = TENANT_CONFIGS.alpha;
const TODAY = getTodayIsoDate(TENANT_ALPHA.timezone);
const DELIVERY = shiftIsoDate(TODAY, 4);
const PAST = shiftIsoDate(TODAY, -2);

const SM = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const SE = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const SE2 = DEMO_USERS.find((u) => u.id === 'alpha-u-se2');

const ADMIN_WITH_INVOICE = {
  ...SM,
  id: 'alpha-u-admin-test',
  name: 'Rohan Kulkarni',
  roleCategory: 'company_admin',
  roleLabel: 'Company Admin',
  permissions: {
    ...SM.permissions,
    modules: {
      ...SM.permissions.modules,
      sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      invoices: { actions: ['view', 'create'], scope: 'company' },
    },
  },
};

const SECOND_SM = {
  ...SM,
  id: 'alpha-u-sm2',
  name: 'Meera Krishnan',
  roleCategory: 'sales_manager',
  permissions: {
    ...SM.permissions,
    modules: {
      ...SM.permissions.modules,
      sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
    },
  },
};

const CAP_ONLY_APPROVER = {
  ...SE,
  id: 'alpha-u-cap',
  name: 'Capability Approver',
  permissions: {
    ...SE.permissions,
    modules: {
      ...SE.permissions.modules,
      sales_orders: { actions: ['view', 'create'], scope: 'company' },
    },
    specialCapabilities: {
      ...SE.permissions.specialCapabilities,
      approveTransactions: true,
    },
  },
};

const EMPLOYEES = [...DEMO_USERS, SECOND_SM, ADMIN_WITH_INVOICE];
const SE_CUST = INITIAL_CUSTOMERS.find((c) => c.assignedEmployeeId === SE.id && c.status === 'Active');
const SE2_CUST = INITIAL_CUSTOMERS.find((c) => c.assignedEmployeeId === SE2.id && c.status === 'Active');
assert.ok(SE_CUST, 'Seeded active SE customer required');
assert.ok(SE2_CUST, 'Seeded active SE2 customer required');

const INACTIVE_CUST = { ...SE_CUST, id: 'c-inactive', status: 'Inactive' };
const CUSTOMERS = [...INITIAL_CUSTOMERS, INACTIVE_CUST];

const BETA_TENANT = {
  ...TENANT_ALPHA,
  id: 'beta',
  code: 'BETA-ENT',
  name: 'Company Beta',
  branches: [{ ...TENANT_ALPHA.branches[0], id: 'beta-b1', name: 'Beta HQ' }],
};

let passed = 0;
async function test(name, fn) {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  useCrmStore.setState({
    tenantId: 'alpha',
    attendance: [SM, SECOND_SM, CAP_ONLY_APPROVER, SE, SE2].filter(Boolean).map((u) => ({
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

const makeCtx = (actor, overrides = {}) => ({
  actor,
  tenant: TENANT_ALPHA,
  customers: CUSTOMERS,
  directReportIds: [SE.id, SE2.id],
  employees: EMPLOYEES,
  warehouses: WAREHOUSES,
  ...overrides,
});

const makeLine = (overrides = {}) => ({
  id: 'line-test-1',
  productId: 'p-1',
  productName: "Men's Oxford Casual Shirt",
  variantId: 'v-101',
  sku: 'ALP-SH-NV-M',
  unit: 'Piece',
  quantity: 10,
  unitPrice: 920,
  discountPct: 0,
  taxPct: 12,
  ...overrides,
});

(async () => {
  // 1. Valid direct-order creation (Draft by default)
  await test('Valid direct order creates Draft without reserving stock', () => {
    const before = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    const res = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 30, unitPrice: 920, discountPct: 0, taxPct: 12 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.status, 'Draft');
    assert.equal(res.data.stockReserved, false);
    assert.equal(res.data.grandTotal, 30912);
    assert.ok(res.data.orderNumber.startsWith('SO-ALP-'));
    assert.equal(res.data.reportingManagerId, SM.id);
    const after = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    assert.equal(after, before);
  });

  // 2. Missing actor, inactive actor, cross-tenant actor, unauthorized create
  await test('Rejects missing, inactive, cross-tenant, and unauthorized actors on createDirectOrder', () => {
    const base = {
      customerId: SE_CUST.id,
      warehouseId: 'wh-1',
      lines: [makeLine()],
      paymentTerms: 'Net 30 Days',
      deliveryDate: DELIVERY,
    };
    assert.equal(useSalesStore.getState().createDirectOrder(base, makeCtx(null)).ok, false);
    assert.equal(
      useSalesStore.getState().createDirectOrder(base, makeCtx({ ...SE, status: 'inactive' })).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder(base, makeCtx({ ...SE, tenantId: 'beta' })).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder(
        base,
        makeCtx({
          ...SE,
          permissions: {
            ...SE.permissions,
            modules: { ...SE.permissions.modules, sales_orders: { actions: ['view'], scope: 'own' } },
          },
        })
      ).ok,
      false
    );
  });

  // 3. Invalid customer, missing customer dir, inactive customer, out-of-scope customer
  await test('Rejects missing, inactive, unknown, and out-of-scope customers', () => {
    const base = {
      warehouseId: 'wh-1',
      lines: [makeLine()],
      paymentTerms: 'Net 30 Days',
      deliveryDate: DELIVERY,
    };
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, customerId: SE_CUST.id }, makeCtx(SE, { customers: undefined })).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, customerId: 'does-not-exist' }, makeCtx(SE)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, customerId: INACTIVE_CUST.id }, makeCtx(SE)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, customerId: SE2_CUST.id }, makeCtx(SE)).ok,
      false
    );
  });

  // 4. Invalid warehouse & cross-tenant warehouse
  await test('Rejects invalid and cross-tenant warehouses', () => {
    const base = {
      customerId: SE_CUST.id,
      lines: [makeLine()],
      paymentTerms: 'Net 30 Days',
      deliveryDate: DELIVERY,
    };
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, warehouseId: '' }, makeCtx(SE)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder({ ...base, warehouseId: 'wh-unknown' }, makeCtx(SE)).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder(
        { ...base, warehouseId: 'beta-wh1' },
        makeCtx(SE, { warehouses: [{ id: 'beta-wh1', name: 'Beta WH', branchId: 'beta-b1', tenantId: 'beta' }] })
      ).ok,
      false
    );
    assert.deepEqual(getTenantWarehouses(BETA_TENANT, WAREHOUSES), []);
  });

  // 5. Invalid product/variant, delivery date, numeric values, NaN, Infinity
  await test('Rejects invalid product, delivery date, qty, price, discount, tax, NaN, and Infinity', () => {
    const base = {
      customerId: SE_CUST.id,
      warehouseId: 'wh-1',
      paymentTerms: 'Net 30 Days',
      deliveryDate: DELIVERY,
    };
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ productId: 'bad-p' })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ variantId: 'bad-v' })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, deliveryDate: '2026-02-30', lines: [makeLine()] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, deliveryDate: PAST, lines: [makeLine()] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ quantity: 0 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ quantity: -5 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ quantity: NaN })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ unitPrice: -10 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ unitPrice: Infinity })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ discountPct: 51 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ discountPct: -1 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ taxPct: 101 })] }, makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().createDirectOrder({ ...base, lines: [makeLine({ taxPct: -1 })] }, makeCtx(SE)).ok, false);
    // Boundary checks pass
    assert.equal(validateOrderLines([makeLine({ discountPct: 50, taxPct: 100 })]).ok, true);
    assert.equal(validateDeliveryDate(TODAY, TODAY, false).ok, true);
  });

  // 6. submitForApproval false -> Draft, true -> Pending Approval (neither reserves stock)
  await test('submitForApproval toggles Draft vs Pending Approval without reserving stock', () => {
    const startAvail = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    const draft = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 5 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
        submitForApproval: false,
      },
      makeCtx(SE)
    );
    const pending = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 5 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
        submitForApproval: true,
      },
      makeCtx(SE)
    );
    assert.equal(draft.data.status, 'Draft');
    assert.equal(pending.data.status, 'Pending Approval');
    assert.equal(draft.data.stockReserved, false);
    assert.equal(pending.data.stockReserved, false);
    assert.notEqual(draft.data.id, pending.data.id, 'Same-ms order IDs must be unique');
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), startAvail);
  });

  // 7. Executive own-scope & Manager direct-report scope
  await test('Enforces Executive own scope and Manager direct-report scope on create', () => {
    assert.equal(
      useSalesStore.getState().createDirectOrder(
        {
          customerId: SE_CUST.id,
          ownerId: SE2.id,
          warehouseId: 'wh-1',
          lines: [makeLine()],
          paymentTerms: 'Net 30 Days',
          deliveryDate: DELIVERY,
        },
        makeCtx(SE)
      ).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder(
        {
          customerId: SE2_CUST.id,
          ownerId: SE2.id,
          warehouseId: 'wh-1',
          lines: [makeLine()],
          paymentTerms: 'Net 30 Days',
          deliveryDate: DELIVERY,
        },
        makeCtx(SM)
      ).ok,
      true
    );
    assert.equal(
      useSalesStore.getState().createDirectOrder(
        {
          customerId: SE_CUST.id,
          ownerId: 'outsider-emp',
          warehouseId: 'wh-1',
          lines: [makeLine()],
          paymentTerms: 'Net 30 Days',
          deliveryDate: DELIVERY,
        },
        makeCtx(SM)
      ).ok,
      false
    );
  });

  // 8. Sales Manager self-approval rejection & second manager / capability approval
  await test('Blocks Sales Manager self-approval on Pending Approval orders and allows other approvers', () => {
    const smPending = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 5 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
        submitForApproval: true,
      },
      makeCtx(SM)
    );
    assert.equal(smPending.ok, true);
    // Self-approval blocked
    const selfRes = useSalesStore.getState().confirmOrder(smPending.data.id, makeCtx(SM));
    assert.equal(selfRes.ok, false);
    assert.match(selfRes.error, /Self-approval/i);
    // Sales executive cannot confirm
    assert.equal(useSalesStore.getState().confirmOrder(smPending.data.id, makeCtx(SE)).ok, false);
    // Another manager can approve
    const otherRes = useSalesStore.getState().confirmOrder(smPending.data.id, makeCtx(SECOND_SM));
    assert.equal(otherRes.ok, true);
    assert.equal(otherRes.data.status, 'Confirmed');
    assert.equal(otherRes.data.stockReserved, true);
  });

  // 9. Draft confirmation via approveTransactions capability & double-reserve protection
  await test('Allows Draft confirmation via approveTransactions capability and prevents double reservation', () => {
    const draft = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 8 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
        submitForApproval: false,
      },
      makeCtx(SE)
    );
    const before = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    const c1 = useSalesStore.getState().confirmOrder(draft.data.id, makeCtx(CAP_ONLY_APPROVER));
    assert.equal(c1.ok, true);
    const after1 = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    assert.equal(after1, before - 8);
    // Second confirmation rejected
    assert.equal(useSalesStore.getState().confirmOrder(draft.data.id, makeCtx(SM)).ok, false);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), after1);

    // Corrupted Draft already flagged stockReserved: true cannot double reserve
    const badDraft = { ...draft.data, id: 'corrupt-draft', status: 'Draft', stockReserved: true };
    useSalesStore.setState((s) => ({ orders: [badDraft, ...s.orders] }));
    const corruptRes = useSalesStore.getState().confirmOrder('corrupt-draft', makeCtx(SM));
    assert.equal(corruptRes.ok, false);
    assert.match(corruptRes.error, /already reserved/i);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), after1);
  });

  // 10. Duplicate SKU quantity aggregation & insufficient stock rejection
  await test('Aggregates duplicate SKU lines for stock check and reservation', () => {
    const avail = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    const overOrder = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [
          makeLine({ id: 'dup-1', quantity: Math.floor(avail * 0.6) }),
          makeLine({ id: 'dup-2', quantity: Math.ceil(avail * 0.6) }),
        ],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(overOrder.ok, true);
    const res = useSalesStore.getState().confirmOrder(overOrder.data.id, makeCtx(SM));
    assert.equal(res.ok, false);
    assert.match(res.error, /Insufficient/i);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), avail);

    const exactOrder = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [
          makeLine({ id: 'ok-1', quantity: 5 }),
          makeLine({ id: 'ok-2', quantity: 7 }),
        ],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    const okRes = useSalesStore.getState().confirmOrder(exactOrder.data.id, makeCtx(SM));
    assert.equal(okRes.ok, true);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), avail - 12);
  });

  // 11. Cancellation stock release, duplicate cancel, Dispatched/Completed & reactivation blocks, target credit/reversal
  await test('Handles cancellation stock release, target reversal, duplicate/lifecycle guards, and owner Draft cancel', () => {
    // Owner can cancel own Draft with reason
    const ownDraft = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 4 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(useSalesStore.getState().cancelOrder(ownDraft.data.id, '', makeCtx(SE)).ok, false);
    assert.equal(useSalesStore.getState().cancelOrder(ownDraft.data.id, 'Customer changed mind', makeCtx(SE)).ok, true);
    // Duplicate cancel blocked
    assert.equal(useSalesStore.getState().cancelOrder(ownDraft.data.id, 'Again', makeCtx(SM)).ok, false);
    // Cancelled reactivation blocked
    assert.equal(useSalesStore.getState().confirmOrder(ownDraft.data.id, makeCtx(SM)).ok, false);

    // Confirm + target credit + cancel + stock release + target reversal
    const availBefore = getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1');
    const seTargetBefore = useSalesStore.getState().targets.find((t) => t.entityType === 'employee' && t.entityId === SE.id && t.periodType === 'Monthly');
    const smTargetBefore = useSalesStore.getState().targets.find((t) => t.entityType === 'direct_reports' && t.entityId === SM.id && t.periodType === 'Monthly');

    const order = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 10, unitPrice: 920, discountPct: 0, taxPct: 12 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
        submitForApproval: true,
      },
      makeCtx(SE)
    );
    const confirmed = useSalesStore.getState().confirmOrder(order.data.id, makeCtx(SM));
    assert.equal(confirmed.ok, true);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), availBefore - 10);

    const seTargetAfterConfirm = useSalesStore.getState().targets.find((t) => t.id === seTargetBefore.id);
    const smTargetAfterConfirm = useSalesStore.getState().targets.find((t) => t.id === smTargetBefore.id);
    assert.equal(seTargetAfterConfirm.confirmedOrdersValue, seTargetBefore.confirmedOrdersValue + confirmed.data.grandTotal);
    assert.equal(smTargetAfterConfirm.confirmedOrdersValue, smTargetBefore.confirmedOrdersValue + confirmed.data.grandTotal);

    // Executive cannot cancel Confirmed order
    assert.equal(useSalesStore.getState().cancelOrder(order.data.id, 'Want to cancel', makeCtx(SE)).ok, false);
    // Manager cancels Confirmed order
    assert.equal(useSalesStore.getState().cancelOrder(order.data.id, 'Cancelled by customer', makeCtx(SM)).ok, true);
    assert.equal(getAvailableStock(useSalesStore.getState().stockBalances, 'v-101', 'wh-1'), availBefore);
    assert.equal(
      useSalesStore.getState().targets.find((t) => t.id === seTargetBefore.id).confirmedOrdersValue,
      seTargetBefore.confirmedOrdersValue
    );
    assert.equal(
      useSalesStore.getState().targets.find((t) => t.id === smTargetBefore.id).confirmedOrdersValue,
      smTargetBefore.confirmedOrdersValue
    );

    // Dispatched & Completed orders cannot be cancelled
    useSalesStore.setState((s) => ({
      orders: [
        { ...confirmed.data, id: 'ord-disp', status: 'Dispatched', stockReserved: false },
        { ...confirmed.data, id: 'ord-comp', status: 'Completed', stockReserved: false },
        ...s.orders,
      ],
    }));
    assert.equal(useSalesStore.getState().cancelOrder('ord-disp', 'Nope', makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().cancelOrder('ord-comp', 'Nope', makeCtx(SM)).ok, false);
  });

  // 12. Tax-inclusive calculations & StatusPill tones
  await test('Matches Web tax-inclusive line totals, due-date terms, and StatusPill tones', () => {
    assert.equal(computeLineTotalInclusive({ quantity: 30, unitPrice: 920, discountPct: 0, taxPct: 12 }), 30912);
    assert.equal(computeLineTotalInclusive({ quantity: 20, unitPrice: 920, discountPct: 5, taxPct: 12 }), 19578);
    assert.equal(
      computeDocumentTotals([{ quantity: 30, unitPrice: 920, discountPct: 0, taxPct: 12 }]).grandTotal,
      30912
    );
    assert.equal(computeDueDateFromTerms('Net 15 Days', '2026-12-01'), '2026-12-16');
    assert.equal(computeDueDateFromTerms('COD', '2026-12-01'), '2026-12-01');
    assert.equal(mapStatusToTone('Draft'), 'warning');
    assert.equal(mapStatusToTone('Pending Approval'), 'warning');
    assert.equal(mapStatusToTone('Confirmed'), 'info');
    assert.equal(mapStatusToTone('Processing'), 'info');
    assert.equal(mapStatusToTone('Ready for Dispatch'), 'info');
    assert.equal(mapStatusToTone('Dispatched'), 'success');
    assert.equal(mapStatusToTone('Completed'), 'success');
    assert.equal(mapStatusToTone('Cancelled'), 'danger');
  });

  // 13. Invoice authorization, duplicate prevention, tenant prefix, Dispatched -> Completed
  await test('Enforces invoice permission, prevents duplicates, uses tenant prefix, and completes Dispatched orders', () => {
    const confirmed = useSalesStore.getState().orders.find((o) => o.id === 'so-1');
    assert.ok(confirmed);
    // Sales Manager and Executive lack invoices:create
    assert.equal(useSalesStore.getState().createInvoiceFromOrder(confirmed.id, makeCtx(SM)).ok, false);
    assert.equal(useSalesStore.getState().createInvoiceFromOrder(confirmed.id, makeCtx(SE)).ok, false);

    // Mark order Dispatched first
    useSalesStore.setState((s) => ({
      orders: s.orders.map((o) => (o.id === confirmed.id ? { ...o, status: 'Dispatched' } : o)),
    }));
    const invRes = useSalesStore.getState().createInvoiceFromOrder(
      confirmed.id,
      makeCtx(ADMIN_WITH_INVOICE)
    );
    assert.equal(invRes.ok, true);
    assert.ok(invRes.data.invoiceNumber.startsWith('INV-ALP-'));
    const updatedOrder = useSalesStore.getState().orders.find((o) => o.id === confirmed.id);
    assert.equal(updatedOrder.status, 'Completed');
    assert.equal(updatedOrder.invoicedId, invRes.data.id);

    // Duplicate invoice blocked
    const dupRes = useSalesStore.getState().createInvoiceFromOrder(
      confirmed.id,
      makeCtx(ADMIN_WITH_INVOICE)
    );
    assert.equal(dupRes.ok, false);
    assert.match(dupRes.error, /already been generated/i);
  });

  // 14. Quotation conversion regression
  await test('Quotation conversion remains atomic and sets source reference, prefix, stock, and targets', () => {
    const q = useSalesStore.getState().createQuotation(
      {
        customerId: SE_CUST.id,
        customerName: SE_CUST.businessName,
        ownerId: SE.id,
        ownerName: SE.name,
        branchId: SE.branchId,
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: DELIVERY,
        lines: [makeLine({ quantity: 20, unitPrice: 920, discountPct: 5, taxPct: 12 })],
        terms: 'Net 30 Days',
        notes: 'Regression check',
      },
      makeCtx(SE)
    );
    assert.equal(q.ok, true);
    assert.equal(useSalesStore.getState().updateQuotationStatus(q.data.id, 'Sent', undefined, undefined, makeCtx(SE)).ok, true);
    assert.equal(useSalesStore.getState().updateQuotationStatus(q.data.id, 'Accepted', undefined, undefined, makeCtx(SE)).ok, true);
    const conv = useSalesStore.getState().convertQuotationToOrder(q.data.id, makeCtx(SE));
    assert.equal(conv.ok, true);
    assert.equal(conv.data.source, 'Quotation');
    assert.equal(conv.data.quotationNumber, q.data.quoteNumber);
    assert.equal(conv.data.status, 'Confirmed');
    assert.equal(conv.data.stockReserved, true);
    assert.equal(conv.data.grandTotal, 19578);
    // Duplicate conversion blocked
    assert.equal(useSalesStore.getState().convertQuotationToOrder(q.data.id, makeCtx(SE)).ok, false);
  });

  // 15. AsyncStorage persistence & tenant isolation
  await test('Persists orders per tenant in AsyncStorage and isolates non-Alpha tenants', async () => {
    const created = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 3 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(created.ok, true);
    await new Promise((r) => setTimeout(r, 20));
    const persistedRaw = memStorage.get('resonira-mobile-sales-v2:alpha');
    assert.ok(persistedRaw);
    const parsed = JSON.parse(persistedRaw);
    assert.ok(parsed.orders.some((o) => o.id === created.data.id));

    useSalesStore.getState().clearInMemory();
    assert.equal(useSalesStore.getState().orders.length, 0);

    await useSalesStore.getState().hydrateForTenant('beta');
    assert.equal(useSalesStore.getState().orders.length, 0);

    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.ok(useSalesStore.getState().orders.some((o) => o.id === created.data.id));
  });

  // 16. Automatic product-based taxPct (Case A: Web parity) & multi-product mixed tax rates
  await test('Derives taxPct automatically from product catalogue (p-1=12%, p-5=5%) and verifies calculation formulas', () => {
    assert.equal(computeLineTotalInclusive({ quantity: 30, unitPrice: 920, discountPct: 0, taxPct: 12 }), 30912);
    assert.equal(computeLineTotalInclusive({ quantity: 20, unitPrice: 920, discountPct: 5, taxPct: 12 }), 19578);
    assert.equal(computeLineTotalInclusive({ quantity: 5, unitPrice: 1299, discountPct: 9, taxPct: 5 }), 6206);
    assert.equal(computeLineTotalInclusive({ quantity: 4, unitPrice: 500, discountPct: 0, taxPct: 0 }), 2000);
    assert.equal(computeLineTotalInclusive({ quantity: 4, unitPrice: 500, discountPct: 0, taxPct: 100 }), 4000);
    // Multi-product order: p-1 defaults to 12%, p-5 defaults to 5%; caller-supplied taxPct is overridden!
    const res = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [
          makeLine({ id: 'tx-1', productId: 'p-1', variantId: 'v-101', quantity: 5, unitPrice: 920, discountPct: 0, taxPct: 28 }),
          makeLine({ id: 'tx-2', productId: 'p-5', variantId: 'v-501', quantity: 5, unitPrice: 1299, discountPct: 9, taxPct: 28 }),
        ],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.lines[0].taxPct, 12);
    assert.equal(res.data.lines[1].taxPct, 5);
    const expected = computeDocumentTotals([
      { quantity: 5, unitPrice: 920, discountPct: 0, taxPct: 12 },
      { quantity: 5, unitPrice: 1299, discountPct: 9, taxPct: 5 },
    ]);
    assert.equal(res.data.subtotal, expected.subtotal);
    assert.equal(res.data.discountTotal, expected.discountTotal);
    assert.equal(res.data.taxTotal, expected.taxTotal);
    assert.equal(res.data.grandTotal, expected.grandTotal);
  });

  // 17. Phase 2 Security: caller-supplied metadata & line display spoofing ignored
  await test('Ignores spoofed customerName, ownerName, reportingManagerId, storeId, and SKU/product display strings', () => {
    const res = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        customerName: 'SPOOFED CUSTOMER NAME',
        ownerId: SE.id,
        ownerName: 'SPOOFED OWNER',
        reportingManagerId: 'spoofed-mgr',
        storeId: 'spoofed-store',
        warehouseId: 'wh-1',
        lines: [
          makeLine({
            productName: 'SPOOFED PRODUCT',
            sku: 'SPOOF-SKU',
            unit: 'Ton',
            quantity: 2,
          }),
        ],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.customerName, SE_CUST.businessName);
    assert.equal(res.data.ownerName, SE.name);
    assert.equal(res.data.reportingManagerId, SE.reportingManagerId);
    assert.equal(res.data.storeId, SE.storeId); // undefined stays undefined — no fallback to spoofed-store!
    assert.equal(res.data.lines[0].sku, 'ALP-SH-NV-M');
    assert.equal(res.data.lines[0].productName, "Men's Oxford Casual Shirt");
    assert.equal(res.data.lines[0].unit, 'Piece');
  });

  // 18. Phase 2 Security: external warehouse missing tenantId fails closed; invoice requires active customer
  await test('Rejects external warehouse missing tenantId and enforces mandatory active customer on invoice creation', () => {
    assert.deepEqual(
      getTenantWarehouses(TENANT_ALPHA, [{ id: 'fake-wh', name: 'Fake WH', branchId: 'alpha-b1' }]),
      []
    );
    const badWhRes = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'fake-wh',
        lines: [makeLine()],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE, { warehouses: [{ id: 'fake-wh', name: 'Fake WH', branchId: 'alpha-b1' }] })
    );
    assert.equal(badWhRes.ok, false);

    // Invoice missing / empty / inactive customer rejected
    const confirmed = useSalesStore.getState().orders.find((o) => o.id === 'so-1');
    assert.ok(confirmed);
    assert.equal(
      useSalesStore.getState().createInvoiceFromOrder(confirmed.id, makeCtx(ADMIN_WITH_INVOICE, { customers: undefined })).ok,
      false
    );
    assert.equal(
      useSalesStore.getState().createInvoiceFromOrder(confirmed.id, makeCtx(ADMIN_WITH_INVOICE, { customers: [] })).ok,
      false
    );
    const inactiveCustList = CUSTOMERS.map((c) => (c.id === confirmed.customerId ? { ...c, status: 'Inactive' } : c));
    assert.equal(
      useSalesStore.getState().createInvoiceFromOrder(confirmed.id, makeCtx(ADMIN_WITH_INVOICE, { customers: inactiveCustList })).ok,
      false
    );
  });

  // 19. Phase 2 Security: quotation conversion revalidates customer active/exists & warehouse tenant
  await test('Quotation conversion rejects deleted/inactive customers and cross-tenant warehouses', () => {
    const q = useSalesStore.getState().createQuotation(
      {
        customerId: SE_CUST.id,
        customerName: SE_CUST.businessName,
        ownerId: SE.id,
        ownerName: SE.name,
        branchId: SE.branchId,
        warehouseId: 'wh-1',
        warehouseName: 'Bengaluru Central Warehouse',
        validUntil: DELIVERY,
        lines: [makeLine({ quantity: 5 })],
        terms: 'Net 30 Days',
        notes: '',
      },
      makeCtx(SE)
    ).data;
    useSalesStore.getState().updateQuotationStatus(q.id, 'Sent', undefined, undefined, makeCtx(SE));
    useSalesStore.getState().updateQuotationStatus(q.id, 'Accepted', undefined, undefined, makeCtx(SE));

    // Missing customer dir / deleted customer
    assert.equal(
      useSalesStore.getState().convertQuotationToOrder(q.id, makeCtx(SE, { customers: [] })).ok,
      false
    );
    // Inactive customer at conversion time
    const inactiveList = CUSTOMERS.map((c) => (c.id === SE_CUST.id ? { ...c, status: 'Inactive' } : c));
    assert.equal(
      useSalesStore.getState().convertQuotationToOrder(q.id, makeCtx(SE, { customers: inactiveList })).ok,
      false
    );
    // Cross-tenant warehouse at conversion time
    assert.equal(
      useSalesStore.getState().convertQuotationToOrder(
        q.id,
        makeCtx(SE, { warehouses: [{ id: 'wh-1', name: 'Beta WH', branchId: 'alpha-b1', tenantId: 'beta' }] })
      ).ok,
      false
    );
  });

  // 20. Phase 3 UI & consistency source assertions (Case A: no editable Tax % input, read-only Tax % kept)
  await test('Verifies Case A Tax % removal, read-only Tax display, accessibility props, cancel label, queue helper, line ID counter, invalid totals, timezone, and branch scope', () => {
    const createSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/CreateSalesOrderScreen.tsx'), 'utf8');
    const listSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesOrdersScreen.tsx'), 'utf8');
    const detailSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/OrderDetailsScreen.tsx'), 'utf8');
    const queueSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-manager/approvals/ApprovalsQueueScreen.tsx'), 'utf8');
    const pickerSrc = fs.readFileSync(path.join(SRC_ROOT, 'components/ui/DatePickerField.tsx'), 'utf8');

    assert.ok(!createSrc.includes('label="Tax %"'), 'Editable Tax % field must be removed to match Web');
    assert.ok(!createSrc.includes('taxInput'), 'Manual taxInput state must be removed');
    assert.ok(createSrc.includes('selectedVariantChoice.product.taxPercent'), 'Tax % must derive from selected product');
    assert.ok(detailSrc.includes('Tax {l.taxPct}%'), 'OrderDetailsScreen must keep read-only Tax %');
    assert.ok(createSrc.includes('lineSeqRef'), 'Collision-resistant line ID counter required');
    assert.ok(createSrc.includes('prevTenantIdRef'), 'Tenant-switch reset guard required');
    assert.ok(createSrc.includes('hasInvalidLine'), 'Invalid totals guard required');
    assert.ok(createSrc.includes('timeZone={tenant?.timezone}'), 'DatePickerField must receive tenant timezone');
    assert.ok(createSrc.includes('No products in catalogue'), 'Empty catalogue state required');
    assert.ok(listSrc.includes('accessibilityState={{ selected: active }}'), 'Status filter chip a11y required');
    assert.ok(listSrc.includes('accessibilityLabel="Filter by all warehouses"'), 'Warehouse chip a11y required');
    assert.ok(detailSrc.includes('label="Cancel Sales Order"'), 'Generic Cancel Sales Order label required');
    assert.ok(!detailSrc.includes('Cancel Confirmed Order'), 'Old misleading label removed');
    assert.ok(queueSrc.includes('canApproveSalesOrder(user, tenant)'), 'ApprovalsQueue must reuse canApproveSalesOrder');
    assert.ok(queueSrc.includes('!o.stockReserved'), 'ApprovalsQueue must exclude already-reserved orders');
    assert.ok(pickerSrc.includes('timeZone?: string'), 'DatePickerField must accept optional timeZone');

    // Branch-scope warehouse helper fails closed when branchId missing
    assert.deepEqual(
      getPermittedWarehousesForActor(TENANT_ALPHA, { branchId: undefined, roleCategory: 'sales_manager' }, 'branch', WAREHOUSES),
      []
    );
    assert.deepEqual(
      getPermittedWarehousesForActor(TENANT_ALPHA, { branchId: 'alpha-b2', roleCategory: 'sales_manager' }, 'branch', WAREHOUSES).map((w) => w.id),
      ['wh-2']
    );
  });

  // 21. Phase 2 tenant-switch async hydration, complete form reset, and WAREHOUSE label
  await test('Verifies Phase 2 post-hydration SKU sync, tenant-switch resets across all 3 screens, and WAREHOUSE label', () => {
    const aProducts = [{ variants: [{ id: 'a-v1', sellingPrice: 1200 }, { id: 'a-v2', sellingPrice: 1500 }] }];
    const bProducts = [{ variants: [{ id: 'b-v1', sellingPrice: 800 }, { id: 'b-v2', sellingPrice: 950 }] }];

    // Runtime helper checks for tenant transitions A -> B -> C -> null -> A
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: false,
        products: aProducts,
        selectedSku: 'a-v2',
        priceInput: '1499',
      }),
      { changed: true, selectedSku: '', priceInput: '' }
    );
    assert.equal(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: false,
        products: [],
        selectedSku: '',
        priceInput: '',
      }).changed,
      false
    );
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: true,
        products: bProducts,
        selectedSku: 'a-v2',
        priceInput: '1499',
      }),
      { changed: true, selectedSku: 'b-v1', priceInput: '800' }
    );
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: true,
        products: bProducts,
        selectedSku: 'b-v2',
        priceInput: '910',
      }),
      { changed: false, selectedSku: 'b-v2', priceInput: '910' }
    );
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: true,
        products: [],
        selectedSku: 'b-v2',
        priceInput: '910',
      }),
      { changed: true, selectedSku: '', priceInput: '' }
    );
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: false,
        products: bProducts,
        selectedSku: 'b-v1',
        priceInput: '800',
      }),
      { changed: true, selectedSku: '', priceInput: '' }
    );
    assert.deepEqual(
      resolvePostHydrationSkuSelection({
        isHydratedForTenant: true,
        products: aProducts,
        selectedSku: '',
        priceInput: '',
      }),
      { changed: true, selectedSku: 'a-v1', priceInput: '1200' }
    );

    // Static wiring checks (clearly distinguished from runtime UI tests)
    const createSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/CreateSalesOrderScreen.tsx'), 'utf8');
    assert.match(createSrc, /const salesTenantId = useSalesStore\(\(s\) => s\.tenantId\)/);
    assert.match(createSrc, /isSalesHydratedForTenant/);
    assert.match(createSrc, /resolvePostHydrationSkuSelection/);
    assert.match(createSrc, /setCustomerId\(''\)/);
    assert.match(createSrc, /setWarehouseId\(''\)/);
    assert.match(createSrc, /setCustomerSheetOpen\(false\)/);
    assert.match(createSrc, /setSkuSheetOpen\(false\)/);
    assert.match(createSrc, /setSelectedSku\(''\)/);
    assert.match(createSrc, /setPriceInput\(''\)/);
    assert.match(createSrc, /setQty\('30'\)/);
    assert.match(createSrc, /setDiscPct\('0'\)/);
    assert.match(createSrc, /setPaymentTerms\('Net 30 Days'\)/);
    assert.match(createSrc, /setSubmitForApproval\(false\)/);
    assert.match(createSrc, /tenantProducts\.length === 0/);
    assert.match(createSrc, /const crmTenantId = useCrmStore\(\(s\) => s\.tenantId\)/);
    assert.match(createSrc, /isCrmHydratedForTenant/);

    const listSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesOrdersScreen.tsx'), 'utf8');
    assert.match(listSrc, /prevTenantIdRef/);
    assert.match(listSrc, /const salesTenantId = useSalesStore\(\(s\) => s\.tenantId\)/);
    assert.match(listSrc, /isSalesHydratedForTenant/);
    assert.match(listSrc, /setQuery\(''\)/);
    assert.match(listSrc, /setStatusFilter\('All'\)/);
    assert.match(listSrc, /setWarehouseFilter\('All'\)/);
    assert.match(listSrc, />WAREHOUSE</);

    const detailSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/OrderDetailsScreen.tsx'), 'utf8');
    assert.match(detailSrc, /prevTenantIdRef/);
    assert.match(detailSrc, /const salesTenantId = useSalesStore\(\(s\) => s\.tenantId\)/);
    assert.match(detailSrc, /!isSalesHydratedForTenant \|\| !order/);
    assert.match(detailSrc, /setCancelOpen\(false\)/);
    assert.match(detailSrc, /setCancelReason\(''\)/);
  });

  // 22. Runtime async out-of-order hydration race tests for useSalesStore
  await test('Guards useSalesStore.hydrateForTenant against out-of-order completion, clearInMemory, rapid switches, and errors', async () => {
    const deferred = () => {
      let resolve, reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
    const origGetItem = zustandAsyncStorage.getItem;
    const queue = new Map();
    zustandAsyncStorage.getItem = (key) => {
      const list = queue.get(key);
      if (list && list.length > 0) return list.shift().promise;
      return origGetItem(key);
    };
    const enqueue = (key) => {
      const d = deferred();
      if (!queue.has(key)) queue.set(key, []);
      queue.get(key).push(d);
      return d;
    };

    try {
      // Scenario 1: B starts first, C starts second, C resolves first, B resolves last -> C must win
      const b1 = enqueue('resonira-mobile-sales-v2:beta');
      const c1 = enqueue('resonira-mobile-sales-v2:gamma');
      const pB1 = useSalesStore.getState().hydrateForTenant('beta');
      const pC1 = useSalesStore.getState().hydrateForTenant('gamma');
      c1.resolve(JSON.stringify({ orders: [{ id: 'ord-gamma' }], quotations: [], products: [] }));
      await pC1;
      assert.equal(useSalesStore.getState().tenantId, 'gamma');
      assert.deepEqual(useSalesStore.getState().orders.map((o) => o.id), ['ord-gamma']);
      b1.resolve(JSON.stringify({ orders: [{ id: 'ord-beta-stale' }], quotations: [], products: [] }));
      await pB1;
      assert.equal(useSalesStore.getState().tenantId, 'gamma');
      assert.deepEqual(useSalesStore.getState().orders.map((o) => o.id), ['ord-gamma']);

      // Scenario 2: B starts, clearInMemory() runs, B resolves late -> stays cleared
      const b2 = enqueue('resonira-mobile-sales-v2:beta');
      const pB2 = useSalesStore.getState().hydrateForTenant('beta');
      useSalesStore.getState().clearInMemory();
      assert.equal(useSalesStore.getState().tenantId, null);
      assert.equal(useSalesStore.getState().orders.length, 0);
      b2.resolve(JSON.stringify({ orders: [{ id: 'ord-beta-ghost' }], quotations: [], products: [] }));
      await pB2;
      assert.equal(useSalesStore.getState().tenantId, null);
      assert.equal(useSalesStore.getState().orders.length, 0);

      // Scenario 3: Rapid A -> B -> C -> D resolving out of order -> only D sticks
      const rA = enqueue('resonira-mobile-sales-v2:alpha');
      const rB = enqueue('resonira-mobile-sales-v2:beta');
      const rC = enqueue('resonira-mobile-sales-v2:gamma');
      const rD = enqueue('resonira-mobile-sales-v2:delta');
      const pRA = useSalesStore.getState().hydrateForTenant('alpha');
      const pRB = useSalesStore.getState().hydrateForTenant('beta');
      const pRC = useSalesStore.getState().hydrateForTenant('gamma');
      const pRD = useSalesStore.getState().hydrateForTenant('delta');
      rD.resolve(JSON.stringify({ orders: [{ id: 'ord-d' }], quotations: [], products: [] }));
      await pRD;
      rB.resolve(JSON.stringify({ orders: [{ id: 'ord-b' }], quotations: [], products: [] }));
      rA.resolve(JSON.stringify({ orders: [{ id: 'ord-a' }], quotations: [], products: [] }));
      rC.resolve(JSON.stringify({ orders: [{ id: 'ord-c' }], quotations: [], products: [] }));
      await Promise.all([pRA, pRB, pRC]);
      assert.equal(useSalesStore.getState().tenantId, 'delta');
      assert.deepEqual(useSalesStore.getState().orders.map((o) => o.id), ['ord-d']);

      // Scenario 4: Same-tenant repeated hydration — stale first read cannot overwrite fresh second read
      const s1 = enqueue('resonira-mobile-sales-v2:beta');
      const s2 = enqueue('resonira-mobile-sales-v2:beta');
      const pS1 = useSalesStore.getState().hydrateForTenant('beta');
      const pS2 = useSalesStore.getState().hydrateForTenant('beta');
      s2.resolve(JSON.stringify({ orders: [{ id: 'ord-fresh' }], quotations: [], products: [] }));
      await pS2;
      s1.resolve(JSON.stringify({ orders: [{ id: 'ord-stale' }], quotations: [], products: [] }));
      await pS1;
      assert.equal(useSalesStore.getState().tenantId, 'beta');
      assert.deepEqual(useSalesStore.getState().orders.map((o) => o.id), ['ord-fresh']);

      // Scenario 5: Latest hydration rejects -> falls back cleanly to seed state for active tenant
      const e1 = enqueue('resonira-mobile-sales-v2:epsilon');
      const pE1 = useSalesStore.getState().hydrateForTenant('epsilon');
      e1.reject(new Error('storage read failure'));
      await pE1;
      assert.equal(useSalesStore.getState().tenantId, 'epsilon');
      assert.equal(useSalesStore.getState().orders.length, 0);
    } finally {
      zustandAsyncStorage.getItem = origGetItem;
    }
  });

  // 23. Runtime async out-of-order hydration race tests for useCrmStore
  await test('Guards useCrmStore.hydrateForTenant against out-of-order completion, clearInMemory, rapid switches, and errors', async () => {
    const deferred = () => {
      let resolve, reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
    const origGetItem = zustandAsyncStorage.getItem;
    const queue = new Map();
    zustandAsyncStorage.getItem = (key) => {
      const list = queue.get(key);
      if (list && list.length > 0) return list.shift().promise;
      return origGetItem(key);
    };
    const enqueue = (key) => {
      const d = deferred();
      if (!queue.has(key)) queue.set(key, []);
      queue.get(key).push(d);
      return d;
    };

    try {
      // Scenario 1: B starts first, C starts second, C resolves first, B resolves last -> C must win
      const b1 = enqueue('resonira-mobile-crm-v2:beta');
      const c1 = enqueue('resonira-mobile-crm-v2:gamma');
      const pB1 = useCrmStore.getState().hydrateForTenant('beta');
      const pC1 = useCrmStore.getState().hydrateForTenant('gamma');
      c1.resolve(JSON.stringify({ customers: [{ id: 'cust-gamma' }], leads: [{ id: 'lead-gamma' }] }));
      await pC1;
      assert.equal(useCrmStore.getState().tenantId, 'gamma');
      assert.deepEqual(useCrmStore.getState().customers.map((c) => c.id), ['cust-gamma']);
      assert.deepEqual(useCrmStore.getState().leads.map((l) => l.id), ['lead-gamma']);
      b1.resolve(JSON.stringify({ customers: [{ id: 'cust-beta-stale' }], leads: [{ id: 'lead-beta-stale' }] }));
      await pB1;
      assert.equal(useCrmStore.getState().tenantId, 'gamma');
      assert.deepEqual(useCrmStore.getState().customers.map((c) => c.id), ['cust-gamma']);
      assert.deepEqual(useCrmStore.getState().leads.map((l) => l.id), ['lead-gamma']);

      // Scenario 2: B starts, clearInMemory() runs, B resolves late -> stays cleared
      const b2 = enqueue('resonira-mobile-crm-v2:beta');
      const pB2 = useCrmStore.getState().hydrateForTenant('beta');
      useCrmStore.getState().clearInMemory();
      assert.equal(useCrmStore.getState().tenantId, null);
      assert.equal(useCrmStore.getState().customers.length, 0);
      b2.resolve(JSON.stringify({ customers: [{ id: 'cust-beta-ghost' }], leads: [{ id: 'lead-beta-ghost' }] }));
      await pB2;
      assert.equal(useCrmStore.getState().tenantId, null);
      assert.equal(useCrmStore.getState().customers.length, 0);
      assert.equal(useCrmStore.getState().leads.length, 0);

      // Scenario 3: Same-tenant repeated hydration — fresh read wins
      const s1 = enqueue('resonira-mobile-crm-v2:beta');
      const s2 = enqueue('resonira-mobile-crm-v2:beta');
      const pS1 = useCrmStore.getState().hydrateForTenant('beta');
      const pS2 = useCrmStore.getState().hydrateForTenant('beta');
      s2.resolve(JSON.stringify({ customers: [{ id: 'cust-fresh' }], leads: [] }));
      await pS2;
      s1.resolve(JSON.stringify({ customers: [{ id: 'cust-stale' }], leads: [{ id: 'lead-stale' }] }));
      await pS1;
      assert.equal(useCrmStore.getState().tenantId, 'beta');
      assert.deepEqual(useCrmStore.getState().customers.map((c) => c.id), ['cust-fresh']);
      assert.equal(useCrmStore.getState().leads.length, 0);

      // Scenario 4: Latest hydration rejects -> falls back cleanly to seed state
      const e1 = enqueue('resonira-mobile-crm-v2:epsilon');
      const pE1 = useCrmStore.getState().hydrateForTenant('epsilon');
      e1.reject(new Error('storage read failure'));
      await pE1;
      assert.equal(useCrmStore.getState().tenantId, 'epsilon');
      assert.equal(useCrmStore.getState().customers.length, 0);
    } finally {
      zustandAsyncStorage.getItem = origGetItem;
    }
  });

  // 24. Store-level mandatory attendance enforcement on protected Sales write actions
  await test('Blocks Sales write mutations before check-in, after manual checkout, and after AUTO_MIDNIGHT; allows checked-in and exempt roles', () => {
    const ordersBefore = useSalesStore.getState().orders.length;

    // 1. Not checked in -> rejected, no record written
    useCrmStore.setState({ tenantId: 'alpha', attendance: [] });
    const blockedNoIn = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 2 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(blockedNoIn.ok, false);
    assert.match(blockedNoIn.error, /check-in is required/i);
    assert.equal(useSalesStore.getState().orders.length, ordersBefore);

    // 2. Manual checkout -> rejected, no record written
    useCrmStore.setState({
      tenantId: 'alpha',
      attendance: [
        {
          id: 'att-se-out',
          employeeId: SE.id,
          employeeName: SE.name,
          branchId: SE.branchId,
          branchName: 'HQ',
          date: TODAY,
          checkInTime: '09:00',
          checkOutTime: '17:30',
          checkOutSource: 'MANUAL',
          status: 'Checked Out',
          locationStatus: 'Verified',
        },
      ],
    });
    const blockedOut = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 2 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(blockedOut.ok, false);
    assert.match(blockedOut.error, /already checked out/i);
    assert.equal(useSalesStore.getState().orders.length, ordersBefore);

    // 3. Delayed submission after AUTO_MIDNIGHT closes today's shift -> rejected
    useCrmStore.setState({
      tenantId: 'alpha',
      attendance: [
        {
          id: 'att-se-auto',
          employeeId: SE.id,
          employeeName: SE.name,
          branchId: SE.branchId,
          branchName: 'HQ',
          date: TODAY,
          checkInTime: '09:00',
          checkOutTime: '00:00',
          checkOutSource: 'AUTO_MIDNIGHT',
          status: 'Missed Check-Out',
          locationStatus: 'Verified',
        },
      ],
    });
    const blockedAuto = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 2 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(SE)
    );
    assert.equal(blockedAuto.ok, false);
    assert.equal(useSalesStore.getState().orders.length, ordersBefore);

    // 4. Exempt role (company_admin) remains allowed without attendance record
    useCrmStore.setState({ tenantId: 'alpha', attendance: [] });
    const adminAllowed = useSalesStore.getState().createDirectOrder(
      {
        customerId: SE_CUST.id,
        warehouseId: 'wh-1',
        lines: [makeLine({ quantity: 2 })],
        paymentTerms: 'Net 30 Days',
        deliveryDate: DELIVERY,
      },
      makeCtx(ADMIN_WITH_INVOICE)
    );
    assert.equal(adminAllowed.ok, true);
  });

  console.log(`\nALL SALES ORDERS TESTS PASSED: ${passed}/${passed}`);
})().catch((err) => {
  console.error('SALES ORDERS TEST FAILED:', err);
  process.exit(1);
});
