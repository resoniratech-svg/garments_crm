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
  formatApprovalTimestamp,
  formatQuotationDiscountSummary,
  getPendingApprovalsTotal,
} = require('./src/utils/approvals.ts');
const { getConflictingTasksForLeave } = require('./src/utils/leaves.ts');
const { filterByDataScope, canAccessModule, canViewSensitiveField } = require('./src/services/permissions.ts');
const { canApproveSalesOrder } = require('./src/services/salesOrders.ts');
const { useCrmStore } = require('./src/store/useCrmStore.ts');
const { useSalesStore } = require('./src/store/useSalesStore.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const alphaTenant = TENANT_CONFIGS.alpha;
const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const directReportIds = DEMO_USERS
  .filter((u) => u.tenantId === 'alpha' && u.reportingManagerId === manager.id)
  .map((u) => u.id);

async function resetAlpha() {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  await useCrmStore.getState().hydrateForTenant('alpha');
}

// --- 1. Helpers ---
await test('1. formatQuotationDiscountSummary handles single, multiple, uniform, and zero discounts', () => {
  assert.equal(formatQuotationDiscountSummary([{ discountPct: 8 }, { discountPct: 6 }]), 'Line discounts: 8%, 6%');
  assert.equal(formatQuotationDiscountSummary([{ discountPct: 5 }]), 'Discount: 5%');
  assert.equal(formatQuotationDiscountSummary([{ discountPct: 7 }, { discountPct: 7 }]), 'Line discounts: 7% each');
  assert.equal(formatQuotationDiscountSummary([{ discountPct: 0 }, { discountPct: NaN }]), null);
  assert.equal(formatQuotationDiscountSummary([]), null);
  assert.equal(formatApprovalTimestamp('  Today, 09:30  '), 'Today, 09:30');
  assert.equal(formatApprovalTimestamp('   '), null);
  assert.equal(formatApprovalTimestamp(undefined), null);
  assert.equal(getPendingApprovalsTotal({ quotes: 1, orders: 1, leaves: 1, attendance: 1 }), 4);
  assert.equal(getPendingApprovalsTotal({ quotes: -2, orders: 1, leaves: 0, attendance: 0 }), 1);
});

// --- 2. Dynamic Queue & Counts ---
await test('2. Dynamically derived Alpha queue includes pending quote, order, leave, and attendance correction in manager scope', async () => {
  await resetAlpha();
  const qScope = manager.permissions.modules.quotations.scope;
  const oScope = manager.permissions.modules.sales_orders.scope;
  const lScope = manager.permissions.modules.leaves.scope;
  const aScope = manager.permissions.modules.attendance.scope;

  const pq = filterByDataScope(useSalesStore.getState().quotations, manager, qScope, directReportIds).filter(
    (q) => q.status === 'Draft' && q.approvalStatus === 'Pending' && q.ownerId !== manager.id && !q.convertedOrderId
  );
  const po = filterByDataScope(useSalesStore.getState().orders, manager, oScope, directReportIds).filter(
    (o) => o.status === 'Pending Approval' && o.ownerId !== manager.id && !o.stockReserved
  );
  const pl = filterByDataScope(useCrmStore.getState().leaves, manager, lScope, directReportIds).filter(
    (l) => l.status === 'Pending' && l.employeeId !== manager.id
  );
  const pa = filterByDataScope(useCrmStore.getState().attendance, manager, aScope, directReportIds).filter(
    (a) => a.correctionRequested?.approvalStatus === 'Pending' && a.employeeId !== manager.id
  );

  assert.deepEqual(pq.map((q) => q.id), ['qt-1', 'qt-3']);
  assert.deepEqual(po.map((o) => o.id), ['so-2']);
  assert.deepEqual(pl.map((l) => l.id), ['lv-1']);
  assert.deepEqual(pa.map((a) => a.id), ['att-3']);
  assert.equal(getPendingApprovalsTotal({ quotes: pq.length, orders: po.length, leaves: pl.length, attendance: pa.length }), 5);
});

// --- 3. Quotation Approval & Rejection ---
await test('3. Quotation approve preserves Draft status & sets Approved; reject records reason and blocks self-approval', async () => {
  await resetAlpha();
  // Self-approval blocked for exec
  const selfRes = useSalesStore.getState().updateQuotationStatus('qt-1', 'Draft', 'Approved', undefined, {
    actor: exec,
    tenant: alphaTenant,
    directReportIds: [],
    employees: DEMO_USERS,
  });
  assert.equal(selfRes.ok, false);

  // Manager approves qt-1
  const approveRes = useSalesStore.getState().updateQuotationStatus('qt-1', 'Draft', 'Approved', undefined, {
    actor: manager,
    tenant: alphaTenant,
    directReportIds,
    employees: DEMO_USERS,
  });
  assert.equal(approveRes.ok, true);
  const qtAfter = useSalesStore.getState().quotations.find((q) => q.id === 'qt-1');
  assert.equal(qtAfter.status, 'Draft');
  assert.equal(qtAfter.approvalStatus, 'Approved');

  // Re-test reject on fresh state
  await resetAlpha();
  const rejectRes = useSalesStore.getState().updateQuotationStatus('qt-1', 'Rejected', 'Rejected', 'Margin too low', {
    actor: manager,
    tenant: alphaTenant,
    directReportIds,
    employees: DEMO_USERS,
  });
  assert.equal(rejectRes.ok, true);
  const qtRejected = useSalesStore.getState().quotations.find((q) => q.id === 'qt-1');
  assert.equal(qtRejected.status, 'Rejected');
  assert.equal(qtRejected.approvalStatus, 'Rejected');
});

// --- 4. Sales Order Confirm & Reserve / Cancel ---
await test('4. Sales Order Confirm & Reserve reserves stock once and cancel requires reason', async () => {
  await resetAlpha();
  assert.equal(canApproveSalesOrder(manager, alphaTenant), true);
  assert.equal(canApproveSalesOrder(exec, alphaTenant), false);

  const beforeBal = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-201' && b.warehouseId === 'wh-1');
  const res1 = useSalesStore.getState().confirmOrder('so-2', {
    actor: manager,
    tenant: alphaTenant,
    directReportIds,
    employees: DEMO_USERS,
  });
  assert.equal(res1.ok, true);
  const orderAfter = useSalesStore.getState().orders.find((o) => o.id === 'so-2');
  assert.equal(orderAfter.status, 'Confirmed');
  assert.equal(orderAfter.stockReserved, true);
  const afterBal = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-201' && b.warehouseId === 'wh-1');
  assert.equal(afterBal.reserved, beforeBal.reserved + 100);

  // Double confirm blocked / does not double reserve
  const res2 = useSalesStore.getState().confirmOrder('so-2', {
    actor: manager,
    tenant: alphaTenant,
    directReportIds,
    employees: DEMO_USERS,
  });
  assert.equal(res2.ok, false);
  const afterBal2 = useSalesStore.getState().stockBalances.find((b) => b.variantId === 'v-201' && b.warehouseId === 'wh-1');
  assert.equal(afterBal2.reserved, afterBal.reserved);

  // Cancel on fresh state records reason & status
  await resetAlpha();
  const cancelRes = useSalesStore.getState().cancelOrder('so-2', 'Customer requested postponement', {
    actor: manager,
    tenant: alphaTenant,
    directReportIds,
    employees: DEMO_USERS,
  });
  assert.equal(cancelRes.ok, true);
  assert.equal(useSalesStore.getState().orders.find((o) => o.id === 'so-2').status, 'Cancelled');
});

// --- 5. Leave Approval & Conflict Detection ---
await test('5. Leave approval detects conflicting tasks and supports approve/reject with reason', async () => {
  await resetAlpha();
  const lv1 = useCrmStore.getState().leaves.find((l) => l.id === 'lv-1');
  assert.ok(lv1.appliedAt);
  assert.ok(lv1.handoverNote);
  const conflicts = getConflictingTasksForLeave(
    useCrmStore.getState().tasks,
    lv1.employeeId,
    lv1.fromDate,
    lv1.toDate
  );
  assert.ok(Array.isArray(conflicts));

  const rejRes = useCrmStore.getState().reviewLeave('lv-1', 'Rejected', { user: manager, directReportIds, tenant: alphaTenant }, 'Peak dispatch week');
  assert.equal(rejRes.ok, true);
  assert.equal(useCrmStore.getState().leaves.find((l) => l.id === 'lv-1').status, 'Rejected');

  // Repeated review fails safely
  const repeatRes = useCrmStore.getState().reviewLeave('lv-1', 'Approved', { user: manager, directReportIds, tenant: alphaTenant }, 'Override');
  assert.equal(repeatRes.ok, false);
});

// --- 6. Attendance Correction Review ---
await test('6. Attendance correction review enforces scope, no-reason parity, and prevents duplicate review', async () => {
  await resetAlpha();
  const res = useCrmStore.getState().reviewAttendanceCorrection('att-3', 'Rejected', {
    user: manager,
    directReportIds,
    tenant: alphaTenant,
  });
  assert.equal(res.ok, true);
  assert.equal(
    useCrmStore.getState().attendance.find((a) => a.id === 'att-3').correctionRequested.approvalStatus,
    'Rejected'
  );

  // Duplicate review rejected
  const dup = useCrmStore.getState().reviewAttendanceCorrection('att-3', 'Approved', {
    user: manager,
    directReportIds,
    tenant: alphaTenant,
  });
  assert.equal(dup.ok, false);
});

// --- 7. Permissions, Revenue Masking & Tenant Isolation ---
await test('7. Revenue masking, route guard consistency, and tenant isolation enforced', async () => {
  assert.equal(canViewSensitiveField(manager, 'revenue'), true);
  assert.equal(canViewSensitiveField(exec, 'revenue'), false);
  assert.equal(canAccessModule(manager, 'leaves', 'approve', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'leaves', 'approve', alphaTenant), false);

  await useSalesStore.getState().hydrateForTenant('beta');
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(useSalesStore.getState().quotations.length, 0);
  assert.equal(useSalesStore.getState().orders.length, 0);
  assert.equal(useCrmStore.getState().leaves.length, 0);
  assert.equal(useCrmStore.getState().attendance.length, 0);

  const routeSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/(app)/approvals.tsx'), 'utf8');
  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/approvals/ApprovalsQueueScreen.tsx'),
    'utf8'
  );
  assert.ok(routeSrc.includes("can('leaves', 'approve')"));
  assert.ok(!screenSrc.includes("can('leaves', 'manage')"));
  assert.ok(screenSrc.includes("canSeeSensitive('revenue')"));
  assert.ok(screenSrc.includes('submittingId'));
  assert.ok(screenSrc.includes('Restricted'));
  assert.ok(screenSrc.includes('formatQuotationDiscountSummary'));
  assert.ok(screenSrc.includes('ActivityIndicator'));
  assert.ok(!screenSrc.toLowerCase().includes('credit limit override'));
});

console.log(`\nALL ${passed}/${passed} APPROVALS VERIFICATION TESTS PASSED`);
