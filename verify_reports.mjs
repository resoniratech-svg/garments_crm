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
  getCalendarQuarterStart,
  getReportDateBounds,
  normalizeRecordIsoDate,
  isDateInReportRange,
  resolveOrderIsoDate,
  resolveCallIsoDate,
  getAuthorizedReportCategories,
  formatBranchFilterLabel,
  getAuthorizedReportBranches,
  computeSalesReportKpis,
  buildEmployeeActivityRows,
  computeTargetSummaryForReport,
  buildInventoryReportRows,
  csvEscape,
  buildSalesReportCsv,
  buildActivityReportCsv,
  buildTargetsReportCsv,
  buildInventoryReportCsv,
  executeReportCsvExport,
} = require('./src/services/reports.ts');
const {
  filterScopedSalesTargets,
  isTargetCurrentlyEffective,
} = require('./src/services/targets.ts');
const { filterByDataScope } = require('./src/services/permissions.ts');
const { getTodayIsoDate } = require('./src/utils/date.ts');
const {
  INITIAL_SALES_ORDERS,
  INITIAL_INVOICES,
  INITIAL_CALLS,
  INITIAL_VISITS,
  INITIAL_TASKS,
  INITIAL_ATTENDANCE,
  INITIAL_SALES_TARGETS,
  INITIAL_STOCK_BALANCES,
} = require('./src/data/sampleData.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');
const { useSalesStore, WAREHOUSES } = require('./src/store/useSalesStore.ts');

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
const today = getTodayIsoDate(alphaTenant.timezone);

const reportingMap = Object.fromEntries(DEMO_USERS.map((u) => [u.id, u.reportingManagerId]));
const storeMap = Object.fromEntries(DEMO_USERS.map((u) => [u.id, u.storeId]));

// --- Date and Filters ---
await test('1. Last 7 Days bounds cover exactly 7 inclusive calendar days', () => {
  const bounds = getReportDateBounds('7d', '2026-12-24');
  assert.equal(bounds.startDate, '2026-12-18');
  assert.equal(bounds.endDate, '2026-12-24');
  assert.equal(isDateInReportRange('2026-12-18', bounds.startDate, bounds.endDate), true);
  assert.equal(isDateInReportRange('2026-12-17', bounds.startDate, bounds.endDate), false);
});

await test('2. This Month bounds start on 1st of current calendar month', () => {
  const bounds = getReportDateBounds('month', '2026-12-24');
  assert.equal(bounds.startDate, '2026-12-01');
  assert.equal(bounds.endDate, '2026-12-24');
});

await test('3. Quarter to Date uses true calendar quarter boundaries (not rolling 90d)', () => {
  assert.equal(getCalendarQuarterStart('2026-02-15'), '2026-01-01');
  assert.equal(getCalendarQuarterStart('2026-05-10'), '2026-04-01');
  assert.equal(getCalendarQuarterStart('2026-08-31'), '2026-07-01');
  assert.equal(getCalendarQuarterStart('2026-11-20'), '2026-10-01');
  const q4 = getReportDateBounds('qtd', '2026-12-24');
  assert.equal(q4.startDate, '2026-10-01');
  assert.equal(q4.endDate, '2026-12-24');
});

await test('4. Tenant timezone resolves getTodayIsoDate without error', () => {
  const ist = getTodayIsoDate('Asia/Kolkata');
  const ny = getTodayIsoDate('America/New_York');
  assert.match(ist, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(ny, /^\d{4}-\d{2}-\d{2}$/);
});

await test('5. normalizeRecordIsoDate resolves Today/Yesterday strings and ISO timestamps', () => {
  assert.equal(normalizeRecordIsoDate('Today, 10:50', '2026-12-24'), '2026-12-24');
  assert.equal(normalizeRecordIsoDate('Yesterday, 17:15', '2026-12-24'), '2026-12-23');
  assert.equal(normalizeRecordIsoDate('2026-12-10T14:30:00Z', '2026-12-24'), '2026-12-10');
  assert.equal(normalizeRecordIsoDate('2026-12-10', '2026-12-24'), '2026-12-10');
  assert.equal(resolveOrderIsoDate({ createdAt: 'Today, 10:50', confirmedDate: undefined }, '2026-12-24'), '2026-12-24');
});

await test('6. Invalid and missing dates return null and are excluded from ranges', () => {
  assert.equal(normalizeRecordIsoDate('', '2026-12-24'), null);
  assert.equal(normalizeRecordIsoDate(undefined, '2026-12-24'), null);
  assert.equal(normalizeRecordIsoDate('not-a-date', '2026-12-24'), null);
  assert.equal(normalizeRecordIsoDate('2026-02-31', '2026-12-24'), null);
  assert.equal(isDateInReportRange(null, '2026-12-01', '2026-12-24'), false);
  assert.equal(isDateInReportRange('2026-99-99', '2026-12-01', '2026-12-24'), false);
});

await test('7. Combined period and branch filtering works on orders and calls', () => {
  const bounds = getReportDateBounds('7d', today);
  const filteredOrders = INITIAL_SALES_ORDERS.filter(
    (o) =>
      o.branchId === 'alpha-b1' &&
      isDateInReportRange(resolveOrderIsoDate(o, today), bounds.startDate, bounds.endDate)
  );
  assert.equal(filteredOrders.length, 2);
  const wrongBranch = INITIAL_SALES_ORDERS.filter(
    (o) =>
      o.branchId === 'alpha-b2' &&
      isDateInReportRange(resolveOrderIsoDate(o, today), bounds.startDate, bounds.endDate)
  );
  assert.equal(wrongBranch.length, 0);
  const callIso = resolveCallIsoDate(INITIAL_CALLS[0], today);
  assert.equal(callIso, today);
});

// --- Sales ---
await test('8. computeSalesReportKpis calculates Orders Value, count, Confirmed rule, and Invoiced Value', () => {
  const kpis = computeSalesReportKpis(INITIAL_SALES_ORDERS, INITIAL_INVOICES);
  assert.equal(kpis.orderCount, 2);
  assert.equal(kpis.ordersValue, 265844);
  // Web rule: status !== 'Cancelled' && status !== 'Draft' (so Confirmed + Pending Approval = 2)
  assert.equal(kpis.confirmedOrdersCount, 2);
  assert.equal(kpis.invoicedValue, 370306);

  const mixed = [
    { ...INITIAL_SALES_ORDERS[0], status: 'Draft', grandTotal: 100 },
    { ...INITIAL_SALES_ORDERS[0], status: 'Cancelled', grandTotal: 200 },
    { ...INITIAL_SALES_ORDERS[0], status: 'Pending Approval', grandTotal: 300 },
    { ...INITIAL_SALES_ORDERS[0], status: 'Confirmed', grandTotal: 400 },
  ];
  const mk = computeSalesReportKpis(mixed, []);
  assert.equal(mk.orderCount, 4);
  assert.equal(mk.ordersValue, 1000);
  assert.equal(mk.confirmedOrdersCount, 2);
  assert.equal(mk.invoicedValue, 0);
});

// --- Employee Activity ---
await test('9. buildEmployeeActivityRows aggregates Calls, Visits, Tasks and excludes other managers & inactive reps', () => {
  const extraOtherMgr = {
    ...exec,
    id: 'alpha-u-other-mgr-rep',
    name: 'Other Rep',
    reportingManagerId: 'alpha-u-sm-2',
    branchId: 'alpha-b2',
  };
  const inactiveDirect = {
    ...exec,
    id: 'alpha-u-inactive',
    name: 'Inactive Rep',
    reportingManagerId: manager.id,
    status: 'inactive',
  };
  const rows = buildEmployeeActivityRows({
    employees: [...DEMO_USERS, extraOtherMgr, inactiveDirect],
    calls: INITIAL_CALLS,
    visits: INITIAL_VISITS,
    tasks: INITIAL_TASKS,
    user: manager,
    scope: 'direct_reports',
    directReportIds,
    branchFilter: 'All',
  });
  assert.equal(rows.some((r) => r.employeeId === 'alpha-u-other-mgr-rep'), false);
  assert.equal(rows.some((r) => r.employeeId === 'alpha-u-inactive'), false);

  const sid = rows.find((r) => r.employeeId === 'alpha-u-se');
  const priya = rows.find((r) => r.employeeId === 'alpha-u-se2');
  assert.ok(sid && priya);
  assert.equal(sid.calls, 2);
  assert.equal(sid.visits, 2);
  assert.equal(priya.calls, 1);
  assert.equal(priya.visits, 1);
  assert.equal(
    INITIAL_ATTENDANCE.filter((a) => a.branchId === 'alpha-b1').length,
    3
  );
});

// --- Targets ---
await test('10. Target report enforces effective/approved filter, store scope, and storeMap deduplication', () => {
  const draftTarget = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-draft',
    status: 'Draft',
    targetAmount: 999999,
  };
  const storeTarget = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-store',
    entityType: 'store',
    entityId: 'alpha-st1',
    storeId: 'alpha-st1',
    entityName: 'Flagship Store',
    targetAmount: 1500000,
    confirmedOrdersValue: 600000,
  };
  const dailyTarget = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-daily',
    periodType: 'Daily',
    periodLabel: today,
    effectiveFrom: today,
    effectiveTo: today,
    targetAmount: 50000,
    confirmedOrdersValue: 20000,
  };
  const allFixture = [...INITIAL_SALES_TARGETS, draftTarget, storeTarget, dailyTarget];

  const scoped = filterScopedSalesTargets({
    targets: allFixture,
    user: manager,
    scope: 'direct_reports',
    directReportIds,
  }).filter((t) => isTargetCurrentlyEffective(t, today));

  assert.equal(scoped.some((t) => t.id === 'tgt-draft'), false);
  assert.equal(scoped.some((t) => t.id === 'tgt-store'), true);

  const monthlyRollup = computeTargetSummaryForReport({
    targets: scoped,
    filteredRows: scoped.filter((t) => t.periodType === 'Monthly'),
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    periodFilter: 'Monthly',
    scopeFilter: 'all',
    reportingMap,
    storeMap,
    today,
  });
  assert.equal(monthlyRollup.mode, 'single');
  // direct_reports (2,500,000) + store (1,500,000); employees covered by manager/store are NOT double-counted
  assert.equal(monthlyRollup.summary.totalTarget, 4000000);
  assert.equal(monthlyRollup.summary.totalAchieved, 2530000);

  // All period returns split monthly + daily summaries (never silently falls back to Monthly)
  const splitRollup = computeTargetSummaryForReport({
    targets: scoped,
    filteredRows: scoped,
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    periodFilter: 'All',
    scopeFilter: 'all',
    reportingMap,
    storeMap,
    today,
  });
  assert.equal(splitRollup.mode, 'split');
  assert.equal(splitRollup.monthly.totalTarget, 4000000);
  assert.equal(splitRollup.daily.totalTarget, 50000);
});

await test('11. Target basis switching computes invoiced_value & collected_payments accurately', () => {
  const t = INITIAL_SALES_TARGETS[0];
  const invRes = computeTargetSummaryForReport({
    targets: [t],
    filteredRows: [t],
    settings: { basis: 'invoiced_value', includeQuotations: false },
    periodFilter: 'Monthly',
    scopeFilter: 'employee',
    reportingMap,
    storeMap,
    today,
  });
  assert.equal(invRes.summary.totalAchieved, 860000);
  assert.equal(Math.max(0, invRes.summary.totalTarget - invRes.summary.totalAchieved), 340000);

  const colRes = computeTargetSummaryForReport({
    targets: [t],
    filteredRows: [t],
    settings: { basis: 'collected_payments', includeQuotations: false },
    periodFilter: 'Monthly',
    scopeFilter: 'employee',
    reportingMap,
    storeMap,
    today,
  });
  assert.equal(colRes.summary.totalAchieved, 740000);
});

// --- Inventory ---
await test('12. Inventory report lists all scoped SKUs, strict < reorderLevel, and safe warehouse fallback', () => {
  const eqReorder = {
    ...INITIAL_STOCK_BALANCES[0],
    id: 'sb-eq',
    sku: 'EQ-TEST',
    onHand: 50,
    reserved: 10,
    damaged: 0,
    reorderLevel: 40, // available === 40 === reorderLevel -> NOT low stock
    warehouseId: 'wh-unknown',
    warehouseName: '',
  };
  const rows = buildInventoryReportRows({
    balances: [...INITIAL_STOCK_BALANCES, eqReorder],
    warehouses: WAREHOUSES,
    user: { ...manager, roleCategory: 'company_admin' },
    reportScope: 'company',
    branchFilter: 'All',
  });
  assert.equal(rows.length, 7);
  const eqRow = rows.find((r) => r.balance.id === 'sb-eq');
  assert.equal(eqRow.available, 40);
  assert.equal(eqRow.isLowStock, false);
  assert.equal(eqRow.warehouseName, 'Unknown Warehouse');

  const polo = rows.find((r) => r.balance.id === 'sb-6');
  assert.equal(polo.available, 20);
  assert.equal(polo.isLowStock, true);
  assert.equal(polo.valuation, 28 * 320);

  // Scoped SM only sees alpha-b1 rows (wh-unknown has no branch -> excluded)
  const smRows = buildInventoryReportRows({
    balances: [...INITIAL_STOCK_BALANCES, eqReorder],
    warehouses: WAREHOUSES,
    user: manager,
    reportScope: 'branch',
    branchFilter: 'All',
  });
  assert.equal(smRows.some((r) => r.balance.id === 'sb-eq'), false);
  assert.equal(smRows.length, 6);
});

// --- Export & Security ---
await test('13. RFC-4180 csvEscape handles commas, quotes, newlines, null, and Unicode', () => {
  assert.equal(csvEscape('Simple'), 'Simple');
  assert.equal(csvEscape('A, B'), '"A, B"');
  assert.equal(csvEscape('He said "Hi"'), '"He said ""Hi"""');
  assert.equal(csvEscape('Line1\nLine2'), '"Line1\nLine2"');
  assert.equal(csvEscape('₹1,200'), '"₹1,200"');
  assert.equal(csvEscape(null), '');
});

await test('14. CSV builders mask revenue & valuation when unauthorized', () => {
  const salesCsvMasked = buildSalesReportCsv(INITIAL_SALES_ORDERS, false, today);
  assert.ok(salesCsvMasked.includes('RESTRICTED'));
  assert.ok(!salesCsvMasked.includes('117466'));

  const targetCsvMasked = buildTargetsReportCsv(
    [INITIAL_SALES_TARGETS[0]],
    { basis: 'confirmed_orders', includeQuotations: false },
    false
  );
  assert.ok(targetCsvMasked.includes('Scope Type'));
  assert.ok(targetCsvMasked.includes('Remaining'));
  assert.ok(targetCsvMasked.includes('RESTRICTED'));
  assert.ok(!targetCsvMasked.includes('1200000'));

  const invRows = buildInventoryReportRows({
    balances: [INITIAL_STOCK_BALANCES[0]],
    warehouses: WAREHOUSES,
    user: manager,
    reportScope: 'branch',
    branchFilter: 'All',
  });
  const invCsvNoVal = buildInventoryReportCsv(invRows, false);
  assert.ok(invCsvNoVal.includes('Warehouse'));
  assert.ok(!invCsvNoVal.includes('Valuation'));

  const invCsvWithVal = buildInventoryReportCsv(invRows, true);
  assert.ok(invCsvWithVal.includes('Valuation'));
  assert.ok(invCsvWithVal.includes(String(184 * 590)));

  const actCsv = buildActivityReportCsv(
    [{ employeeId: 'alpha-u-se', name: 'Siddharth, Nair', designation: 'Exec', calls: 2, visits: 1, completedTasks: 0, totalTasks: 1 }],
    { showCalls: true, showVisits: true, showTasks: true, showAttendance: true, attendance: INITIAL_ATTENDANCE }
  );
  assert.ok(actCsv.includes('"Siddharth, Nair"'));
  assert.ok(actCsv.includes('AttendanceRecords'));
});

await test('15. Per-category permission gating and branch authorization enforce RBAC', () => {
  const smCats = getAuthorizedReportCategories(manager, alphaTenant).map((c) => c.id);
  assert.deepEqual(smCats, ['sales', 'employee', 'targets', 'inventory']);

  const execCats = getAuthorizedReportCategories(exec, alphaTenant).map((c) => c.id);
  assert.equal(execCats.includes('sales'), false);

  const smBranches = getAuthorizedReportBranches(alphaTenant, manager, 'direct_reports');
  assert.deepEqual(smBranches.map((b) => b.id), ['alpha-b1']);
  assert.equal(formatBranchFilterLabel(smBranches[0]), 'BLR-01 • Bengaluru HQ');

  const adminBranches = getAuthorizedReportBranches(alphaTenant, manager, 'company');
  assert.equal(adminBranches.length, 3);
});

await test('16. Tenant isolation separates Alpha and Beta report data in useSalesStore', async () => {
  await useSalesStore.getState().hydrateForTenant('alpha');
  assert.ok(useSalesStore.getState().orders.length >= 2);

  await useSalesStore.getState().hydrateForTenant('beta');
  assert.equal(useSalesStore.getState().orders.length, 0);
  assert.equal(useSalesStore.getState().stockBalances.length, 0);
});

// --- Fix 1: MAA-03 Warehouse Mapping ---
await test('17. MAA-03 (alpha-b3) uses authoritative alpha-wh3 Chennai Coastal Depot with no fake stock', () => {
  const maaWh = WAREHOUSES.find((w) => w.branchId === 'alpha-b3');
  assert.deepEqual(maaWh, {
    id: 'alpha-wh3',
    name: 'Chennai Coastal Depot',
    branchId: 'alpha-b3',
    tenantId: 'alpha',
  });
  // No fabricated seed stock balances for alpha-wh3
  assert.equal(INITIAL_STOCK_BALANCES.some((b) => b.warehouseId === 'alpha-wh3'), false);

  const syntheticMaaStock = {
    ...INITIAL_STOCK_BALANCES[0],
    id: 'sb-maa-test',
    warehouseId: 'alpha-wh3',
    warehouseName: 'Chennai Coastal Depot',
  };
  const adminRows = buildInventoryReportRows({
    balances: [syntheticMaaStock],
    warehouses: WAREHOUSES,
    user: { ...manager, roleCategory: 'company_admin' },
    reportScope: 'company',
    branchFilter: 'alpha-b3',
  });
  assert.equal(adminRows.length, 1);
  assert.equal(adminRows[0].warehouseName, 'Chennai Coastal Depot');

  // Sales Manager on alpha-b1 cannot view alpha-b3 warehouse stock
  const smRows = buildInventoryReportRows({
    balances: [syntheticMaaStock],
    warehouses: WAREHOUSES,
    user: manager,
    reportScope: 'branch',
    branchFilter: 'All',
  });
  assert.equal(smRows.length, 0);
});

// --- Fix 2: Strengthened Inventory CSV Tests ---
await test('18. buildInventoryReportCsv handles damaged>0, zero/negative avail, Unicode, escaping, missing fields, and masking', () => {
  const damagedItem = {
    ...INITIAL_STOCK_BALANCES[0],
    id: 'sb-dmg',
    sku: 'SKU, "DMG"',
    productName: 'Kurta — “Festive” Edition\nLine2',
    warehouseId: 'wh-1',
    warehouseName: 'Bengaluru Central Warehouse',
    onHand: 10,
    reserved: 6,
    damaged: 7, // available = 10 - 6 - 7 = -3
    reorderLevel: 5,
    costPrice: 500,
  };
  const missingOptional = {
    ...INITIAL_STOCK_BALANCES[0],
    id: 'sb-miss',
    sku: 'SKU-ZERO',
    productName: '',
    warehouseId: 'wh-none',
    warehouseName: '',
    onHand: 5,
    reserved: 5,
    damaged: 0, // available = 0
    reorderLevel: 5,
    costPrice: 200,
  };
  const rows = buildInventoryReportRows({
    balances: [damagedItem, missingOptional],
    warehouses: WAREHOUSES,
    user: { ...manager, roleCategory: 'company_admin' },
    reportScope: 'company',
    branchFilter: 'All',
  });
  assert.equal(rows[0].available, -3);
  assert.equal(rows[1].available, 0);
  assert.equal(rows[1].warehouseName, 'Unknown Warehouse');

  const csvMasked = buildInventoryReportCsv(rows, false);
  assert.ok(!csvMasked.includes('Valuation'));
  assert.ok(!csvMasked.includes('5000'));
  assert.ok(csvMasked.includes('"SKU, ""DMG"""'));
  assert.ok(csvMasked.includes('"Kurta — “Festive” Edition\nLine2"'));
  assert.ok(csvMasked.includes(',7,-3,'));
  assert.ok(csvMasked.includes('Unknown Warehouse'));

  const csvWithVal = buildInventoryReportCsv(rows, true);
  assert.ok(csvWithVal.includes('Valuation'));
  assert.ok(csvWithVal.includes('5000')); // 10 * 500
  assert.ok(csvWithVal.includes('1000')); // 5 * 200
});

// --- Fix 3: Strengthened Targets CSV Tests ---
await test('19. buildTargetsReportCsv handles revenue on/off, zero target/achieved, missing optionals, and escaping', () => {
  const zeroTarget = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-zero',
    entityName: 'Team, "North"\nQ4',
    targetAmount: 0,
    confirmedOrdersValue: 0,
    invoicedValue: 0,
    collectedPaymentsValue: 0,
    periodType: undefined,
    periodLabel: undefined,
  };
  const normalTarget = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-norm',
    entityName: 'Priya Patel',
    targetAmount: 100000,
    confirmedOrdersValue: 25000,
  };

  const csvUnmasked = buildTargetsReportCsv(
    [zeroTarget, normalTarget],
    { basis: 'confirmed_orders', includeQuotations: false },
    true
  );
  assert.ok(csvUnmasked.includes('"Team, ""North""\nQ4"'));
  assert.ok(!csvUnmasked.includes('NaN'));
  assert.ok(!csvUnmasked.includes('Infinity'));
  assert.ok(csvUnmasked.includes(',0,0,0,0%'));
  assert.ok(csvUnmasked.includes(',100000,25000,75000,25%'));

  const csvMasked = buildTargetsReportCsv(
    [normalTarget],
    { basis: 'confirmed_orders', includeQuotations: false },
    false
  );
  assert.ok(csvMasked.includes('RESTRICTED'));
  assert.ok(!csvMasked.includes('100000'));
  assert.ok(!csvMasked.includes('25000'));
  assert.ok(!csvMasked.includes('75000'));
});

// --- Fix 4: CSV Export Orchestrator (Success, Rapid Tap, Error, Empty) ---
await test('20. executeReportCsvExport invokes correct builder for each tab and respects masking', async () => {
  const calls = [];
  const fakeShare = async (payload) => { calls.push(payload); };
  const invRows = buildInventoryReportRows({
    balances: [INITIAL_STOCK_BALANCES[0]],
    warehouses: WAREHOUSES,
    user: manager,
    reportScope: 'branch',
    branchFilter: 'All',
  });
  const actRows = [{ employeeId: 'alpha-u-se', name: 'Siddharth', designation: 'Exec', calls: 1, visits: 1, completedTasks: 1, totalTasks: 1 }];

  for (const activeTab of ['sales', 'employee', 'targets', 'inventory']) {
    let started = 0;
    let ended = 0;
    const res = await executeReportCsvExport({
      canExport: true,
      isExporting: false,
      activeTab,
      dateRange: 'qtd',
      orders: INITIAL_SALES_ORDERS,
      activityRows: actRows,
      targets: [INITIAL_SALES_TARGETS[0]],
      inventoryRows: invRows,
      settings: { basis: 'confirmed_orders', includeQuotations: false },
      showRevenue: false,
      showValuation: false,
      showCalls: true,
      showVisits: true,
      showTasks: true,
      showAttendance: false,
      today,
      share: fakeShare,
      onStart: () => { started += 1; },
      onEnd: () => { ended += 1; },
    });
    assert.equal(res.status, 'shared');
    assert.equal(res.title, `sales-report-${activeTab}-qtd.csv`);
    assert.equal(started, 1);
    assert.equal(ended, 1);
  }
  assert.equal(calls.length, 4);
  assert.ok(calls[0].message.includes('RESTRICTED')); // sales revenue masked
  assert.ok(!calls[3].message.includes('Valuation')); // inventory valuation masked
});

await test('21. executeReportCsvExport ignores rapid repeated taps while exporting and denies !canExport', async () => {
  let shareCount = 0;
  const resInFlight = await executeReportCsvExport({
    canExport: true,
    isExporting: true,
    activeTab: 'sales',
    dateRange: 'month',
    orders: INITIAL_SALES_ORDERS,
    activityRows: [],
    targets: [],
    inventoryRows: [],
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    showRevenue: true,
    showValuation: false,
    showCalls: true,
    showVisits: true,
    showTasks: true,
    showAttendance: true,
    today,
    share: async () => { shareCount += 1; },
  });
  assert.equal(resInFlight.status, 'ignored');

  const resDenied = await executeReportCsvExport({
    canExport: false,
    isExporting: false,
    activeTab: 'sales',
    dateRange: 'month',
    orders: INITIAL_SALES_ORDERS,
    activityRows: [],
    targets: [],
    inventoryRows: [],
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    showRevenue: true,
    showValuation: false,
    showCalls: true,
    showVisits: true,
    showTasks: true,
    showAttendance: true,
    today,
    share: async () => { shareCount += 1; },
  });
  assert.equal(resDenied.status, 'ignored');
  assert.equal(shareCount, 0);
});

await test('22. executeReportCsvExport catches share failure, resets loading state, and avoids false success', async () => {
  let ended = false;
  const res = await executeReportCsvExport({
    canExport: true,
    isExporting: false,
    activeTab: 'sales',
    dateRange: '7d',
    orders: INITIAL_SALES_ORDERS,
    activityRows: [],
    targets: [],
    inventoryRows: [],
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    showRevenue: true,
    showValuation: false,
    showCalls: true,
    showVisits: true,
    showTasks: true,
    showAttendance: true,
    today,
    share: async () => { throw new Error('Share sheet unavailable'); },
    onEnd: () => { ended = true; },
  });
  assert.equal(res.status, 'error');
  assert.equal(ended, true);
  assert.ok(res.message.length > 0);
});

await test('23. executeReportCsvExport guards empty reports without calling share', async () => {
  let shareCount = 0;
  const res = await executeReportCsvExport({
    canExport: true,
    isExporting: false,
    activeTab: 'sales',
    dateRange: '7d',
    orders: [],
    activityRows: [],
    targets: [],
    inventoryRows: [],
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    showRevenue: true,
    showValuation: false,
    showCalls: true,
    showVisits: true,
    showTasks: true,
    showAttendance: true,
    today,
    share: async () => { shareCount += 1; },
  });
  assert.equal(res.status, 'empty');
  assert.equal(shareCount, 0);
});

// --- Fix 5: Store Target Scope & Exclusion Verification ---
await test('24. direct_reports manager includes same-branch store target, excludes other-branch store target, and avoids double-counting', () => {
  const sameBranchStore = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-st-b1',
    entityType: 'store',
    entityId: 'alpha-st1',
    storeId: 'alpha-st1',
    branchId: 'alpha-b1',
    targetAmount: 1000000,
    confirmedOrdersValue: 400000,
  };
  const otherBranchStore = {
    ...INITIAL_SALES_TARGETS[0],
    id: 'tgt-st-b2',
    entityType: 'store',
    entityId: 'alpha-st2',
    storeId: 'alpha-st2',
    branchId: 'alpha-b2',
    targetAmount: 800000,
    confirmedOrdersValue: 200000,
  };
  const scoped = filterScopedSalesTargets({
    targets: [...INITIAL_SALES_TARGETS, sameBranchStore, otherBranchStore],
    user: manager,
    scope: 'direct_reports',
    directReportIds,
  });
  assert.equal(scoped.some((t) => t.id === 'tgt-st-b1'), true);
  assert.equal(scoped.some((t) => t.id === 'tgt-st-b2'), false);

  const summary = computeTargetSummaryForReport({
    targets: scoped,
    filteredRows: scoped,
    settings: { basis: 'confirmed_orders', includeQuotations: false },
    periodFilter: 'Monthly',
    scopeFilter: 'all',
    reportingMap,
    storeMap,
    today,
  });
  // direct_reports (2,500,000) + same-branch store (1,000,000); employees covered by both excluded
  assert.equal(summary.summary.totalTarget, 3500000);
  assert.equal(summary.summary.totalAchieved, 2330000);
});

console.log(`\nALL ${passed}/${passed} SALES REPORTS VERIFICATION TESTS PASSED`);
