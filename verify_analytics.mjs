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
  canShowSalesAnalyticsCharts,
  getAuthorizedAnalyticsBranches,
  computeTrendPercentage,
  computeSalesTrendSummary,
  buildMonthlySalesAnalytics,
  computeQuoteWinRate,
  buildBranchPerformanceRows,
  buildBranchOrderBreakdown,
  buildOperationalActivityMetrics,
  buildWarehouseStockDistribution,
  filterScopedLedgerEntriesForAnalytics,
  toggleChartSelection,
} = require('./src/services/analytics.ts');
const { getModuleScope } = require('./src/services/permissions.ts');
const {
  SALES_TREND_DATA,
  INITIAL_QUOTATIONS,
  INITIAL_SALES_ORDERS,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_LEADS,
  INITIAL_TASKS,
  INITIAL_CALLS,
  INITIAL_VISITS,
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

// --- Sales Trend ---
await test('1. computeSalesTrendSummary calculates 6-month revenue, collections, rate, and real MoM trend', () => {
  const s = computeSalesTrendSummary(SALES_TREND_DATA);
  // 1380000+1520000+1640000+1710000+1850000+1930000 = 10030000
  assert.equal(s.totalRevenue, 10030000);
  // 1290000+1410000+1530000+1620000+1740000+1780000 = 9370000
  assert.equal(s.totalCollections, 9370000);
  assert.equal(s.collectionRatePct, 93);
  // Nov (1850000) -> Dec (1930000) = +4.3%
  assert.equal(s.momDeltaPct, 4.3);
  assert.equal(s.momDirection, 'up');
  assert.equal(s.momLabel, '+4.3% MoM (Nov→Dec)');
  assert.ok(!s.momLabel.includes('14.2'));
  // Jul (1380000) -> Dec (1930000) = +39.9%
  assert.equal(s.periodDeltaPct, 39.9);
});

await test('2. computeTrendPercentage and computeSalesTrendSummary handle empty, 1-month, zero prev, and missing values', () => {
  assert.equal(computeTrendPercentage(0, 1000), null);
  assert.equal(computeTrendPercentage(-50, 100), null);
  assert.equal(computeTrendPercentage(NaN, 100), null);
  assert.equal(computeTrendPercentage(100, 80), -20);
  assert.equal(computeTrendPercentage(100, 100), 0);

  const empty = computeSalesTrendSummary([]);
  assert.equal(empty.totalRevenue, 0);
  assert.equal(empty.momDeltaPct, null);
  assert.equal(empty.momDirection, 'unavailable');

  const single = computeSalesTrendSummary([{ period: 'Dec', revenue: 5000, collections: 4000, orders: 5, quotations: 8 }]);
  assert.equal(single.totalRevenue, 5000);
  assert.equal(single.momDeltaPct, null);
  assert.equal(single.momLabel, null);
});

await test('3. buildMonthlySalesAnalytics uses live rollup when >=2 months exist and prototype_trend otherwise', () => {
  // Seed records only span 1 month -> prototype_trend fallback (no silent mixing)
  const fallback = buildMonthlySalesAnalytics({
    trend: SALES_TREND_DATA,
    invoices: INITIAL_INVOICES,
    ledgerEntries: INITIAL_LEDGER_ENTRIES,
    orders: INITIAL_SALES_ORDERS,
    quotations: INITIAL_QUOTATIONS,
    today: '2026-12-25',
  });
  assert.equal(fallback.dataSource, 'prototype_trend');
  assert.equal(fallback.points.length, 6);

  // Live multi-month fixture
  const live = buildMonthlySalesAnalytics({
    trend: SALES_TREND_DATA,
    invoices: [
      { ...INITIAL_INVOICES[0], id: 'm1', issueDate: '2026-11-10', grandTotal: 50000 },
      { ...INITIAL_INVOICES[0], id: 'm2', issueDate: '2026-12-05', grandTotal: 80000 },
    ],
    ledgerEntries: [
      { id: 'p1', customerId: 'c-1', customerName: 'A', date: '2026-11-15', type: 'Payment', reference: 'P1', debit: 0, credit: 40000, notes: '' },
      { id: 'p2', customerId: 'c-1', customerName: 'A', date: '2026-12-10', type: 'Payment', reference: 'P2', debit: 0, credit: 60000, notes: '' },
    ],
    orders: [{ ...INITIAL_SALES_ORDERS[0], confirmedDate: '2026-12-02', status: 'Confirmed' }],
    quotations: [{ ...INITIAL_QUOTATIONS[0], createdAt: '2026-11-08', status: 'Accepted' }],
    today: '2026-12-25',
  });
  assert.equal(live.dataSource, 'live');
  assert.equal(live.points.length, 6);
  const nov = live.points.find((p) => p.period === 'Nov');
  const dec = live.points.find((p) => p.period === 'Dec');
  assert.equal(nov.revenue, 50000);
  assert.equal(nov.collections, 40000);
  assert.equal(nov.quotations, 1);
  assert.equal(dec.revenue, 80000);
  assert.equal(dec.collections, 60000);
  assert.equal(dec.orders, 1);

  const empty = buildMonthlySalesAnalytics({
    trend: [],
    invoices: [],
    ledgerEntries: [],
    orders: [],
    quotations: [],
    today: '2026-12-25',
  });
  assert.equal(empty.dataSource, 'empty');
  assert.equal(empty.points.length, 0);
});

// --- Branch Revenue vs Target & Branch Orders ---
await test('4. buildBranchPerformanceRows computes achievement %, remaining, zero target, and scopes branches', () => {
  const smBranches = getAuthorizedAnalyticsBranches(alphaTenant, manager, 'direct_reports');
  assert.deepEqual(smBranches.map((b) => b.id), ['alpha-b1']);

  const perf = buildBranchPerformanceRows([
    ...smBranches,
    { ...smBranches[0], id: 'b-zero', code: 'Z-01', name: 'Zero Branch', revenueMonthly: 1000, targetMonthly: 0 },
  ]);
  // BLR-01: 4250000 / 4500000 = 94%, remaining 250000
  assert.equal(perf[0].achievementPct, 94);
  assert.equal(perf[0].remaining, 250000);
  // Zero target -> 0%, no NaN/Infinity
  assert.equal(perf[1].achievementPct, 0);
  assert.equal(perf[1].remaining, 0);

  const orderRows = buildBranchOrderBreakdown(smBranches, [
    ...INITIAL_SALES_ORDERS,
    { ...INITIAL_SALES_ORDERS[0], id: 'o-cancel', status: 'Cancelled', grandTotal: 999999 },
    { ...INITIAL_SALES_ORDERS[0], id: 'o-draft', status: 'Draft', grandTotal: 555555 },
  ]);
  assert.equal(orderRows.length, 1);
  assert.equal(orderRows[0].count, 2);
  assert.equal(orderRows[0].total, 265844);
});

// --- Operational Activity ---
await test('5. buildOperationalActivityMetrics scopes activity, excludes Missed/inactive, and gates by module', () => {
  const visitsWithMissed = [
    ...INITIAL_VISITS,
    { ...INITIAL_VISITS[0], id: 'v-missed', status: 'Missed' },
  ];
  const employeesWithInactive = [
    ...DEMO_USERS,
    { ...exec, id: 'alpha-u-inactive', reportingManagerId: manager.id, status: 'inactive' },
    { ...exec, id: 'alpha-u-other', reportingManagerId: 'other-mgr', branchId: 'alpha-b2', status: 'active' },
  ];
  const metrics = buildOperationalActivityMetrics({
    tasks: INITIAL_TASKS,
    calls: INITIAL_CALLS,
    visits: visitsWithMissed,
    employees: employeesWithInactive,
    user: manager,
    tenant: alphaTenant,
    directReportIds,
    analyticsScope: 'direct_reports',
    getScope: (m) => getModuleScope(manager, m),
  });
  const byKey = Object.fromEntries(metrics.map((m) => [m.key, m.count]));
  assert.equal(byKey.calls, 3);
  assert.equal(byKey.visits, 3); // Missed excluded
  assert.equal(byKey.active_staff, 3); // Vikram + Siddharth + Priya (excludes inactive & other-mgr)

  // Restricted user without tasks/calls/visits/employees sees none of those cards
  const restricted = {
    ...exec,
    permissions: { ...exec.permissions, modules: { analytics: { actions: ['view'], scope: 'own' } } },
  };
  const restrictedMetrics = buildOperationalActivityMetrics({
    tasks: INITIAL_TASKS,
    calls: INITIAL_CALLS,
    visits: INITIAL_VISITS,
    employees: DEMO_USERS,
    user: restricted,
    tenant: alphaTenant,
    directReportIds: [],
    analyticsScope: 'own',
    getScope: () => null,
  });
  assert.equal(restrictedMetrics.length, 0);
});

// --- Warehouse Stock Distribution ---
await test('6. buildWarehouseStockDistribution enforces inventory:view, branch scope, and computeAvailableStock', () => {
  const smWh = buildWarehouseStockDistribution({
    warehouses: WAREHOUSES,
    balances: INITIAL_STOCK_BALANCES,
    user: manager,
    inventoryScope: 'branch',
    tenant: alphaTenant,
  });
  assert.deepEqual(smWh.map((w) => w.id), ['wh-1']);
  // Sum of INITIAL_STOCK_BALANCES: onHand=680, reserved=132, damaged=7, avail=541
  assert.equal(smWh[0].onHand, 680);
  assert.equal(smWh[0].reserved, 132);
  assert.equal(smWh[0].damaged, 7);
  assert.equal(smWh[0].available, 541);

  // Admin sees all 3 Alpha warehouses incl. alpha-wh3 (zero balances, no fake stock)
  const adminWh = buildWarehouseStockDistribution({
    warehouses: WAREHOUSES,
    balances: [
      ...INITIAL_STOCK_BALANCES,
      { ...INITIAL_STOCK_BALANCES[0], id: 'sb-neg', warehouseId: 'alpha-wh3', onHand: 5, reserved: 6, damaged: 2 },
    ],
    user: { ...manager, roleCategory: 'company_admin' },
    inventoryScope: 'company',
    tenant: alphaTenant,
  });
  assert.equal(adminWh.length, 3);
  const maa = adminWh.find((w) => w.id === 'alpha-wh3');
  assert.equal(maa.code, 'MAA-03');
  assert.equal(maa.available, -3);

  // User without inventory:view gets empty array
  const noInvUser = {
    ...manager,
    permissions: { ...manager.permissions, modules: { analytics: { actions: ['view'], scope: 'direct_reports' } } },
  };
  assert.deepEqual(
    buildWarehouseStockDistribution({
      warehouses: WAREHOUSES,
      balances: INITIAL_STOCK_BALANCES,
      user: noInvUser,
      inventoryScope: null,
      tenant: alphaTenant,
    }),
    []
  );
});

// --- Quote Win Rate & Converted Leads ---
await test('7. computeQuoteWinRate excludes Draft and handles zero quotes safely', () => {
  const res = computeQuoteWinRate(
    [
      { ...INITIAL_QUOTATIONS[0], id: 'q1', status: 'Draft' },
      { ...INITIAL_QUOTATIONS[0], id: 'q2', status: 'Accepted' },
      { ...INITIAL_QUOTATIONS[0], id: 'q3', status: 'Sent' },
    ],
    INITIAL_LEADS
  );
  assert.equal(res.totalCount, 3);
  assert.equal(res.eligibleCount, 2);
  assert.equal(res.acceptedCount, 1);
  assert.equal(res.winRatePct, 50);

  const empty = computeQuoteWinRate([], []);
  assert.equal(empty.winRatePct, 0);
  assert.equal(empty.eligibleCount, 0);
});

// --- Permissions & Tenant Isolation ---
await test('8. canShowSalesAnalyticsCharts and tenant isolation enforce security', async () => {
  assert.equal(canShowSalesAnalyticsCharts(manager), true);
  assert.equal(canShowSalesAnalyticsCharts(exec), false);

  const noRevManager = {
    ...manager,
    permissions: {
      ...manager.permissions,
      sensitiveFields: { ...manager.permissions.sensitiveFields, revenue: false },
    },
  };
  assert.equal(canShowSalesAnalyticsCharts(noRevManager), false);

  await useSalesStore.getState().hydrateForTenant('beta');
  assert.equal(useSalesStore.getState().salesTrend.length, 0);
  assert.equal(useSalesStore.getState().stockBalances.length, 0);
});

// --- Chart zero-height & empty state safety ---
await test('9. OrdersVsQuotesChart fixes zero-height stub bars and includes empty state + a11y', () => {
  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'components/charts/OrdersVsQuotesChart.tsx'),
    'utf8'
  );
  assert.ok(src.includes('safeQ > 0 ? Math.max(2,'));
  assert.ok(src.includes('EmptyState'));
  assert.ok(src.includes('accessibilityLabel'));
  assert.ok(src.includes('toggleChartSelection'));
  assert.ok(src.includes('accessibilityState'));
});

// --- Tap-to-select helper ---
await test('10. toggleChartSelection selects, switches, and dismisses cleanly', () => {
  assert.equal(toggleChartSelection(null, 2), 2);
  assert.equal(toggleChartSelection(2, 4), 4);
  assert.equal(toggleChartSelection(4, 4), null);
  assert.equal(toggleChartSelection(null, 'wh-1'), 'wh-1');
  assert.equal(toggleChartSelection('wh-1', 'wh-2'), 'wh-2');
  assert.equal(toggleChartSelection('wh-2', 'wh-2'), null);
});

// --- Ledger customer-scope isolation ---
await test('11. filterScopedLedgerEntriesForAnalytics enforces allowedCustomerIds & excludes cross-tenant/out-of-scope entries', () => {
  const entries = [
    { id: 'e1', customerId: 'cust-in', customerName: 'In Scope', date: '2026-11-15', type: 'Payment', reference: 'P1', debit: 0, credit: 25000, notes: '' },
    { id: 'e2', customerId: 'cust-out', customerName: 'Out of Scope', date: '2026-11-16', type: 'Payment', reference: 'P2', debit: 0, credit: 90000, notes: '' },
    { id: 'e3', customerId: 'beta-cust', customerName: 'Other Tenant', date: '2026-12-01', type: 'Payment', reference: 'P3', debit: 0, credit: 50000, notes: '' },
    { id: 'e4', customerId: 'cust-in', customerName: 'In Scope', date: '2026-12-10', type: 'Payment', reference: 'P4', debit: 0, credit: 35000, notes: '' },
  ];
  const allowed = new Set(['cust-in']);
  const scoped = filterScopedLedgerEntriesForAnalytics(entries, allowed);
  assert.deepEqual(scoped.map((e) => e.id), ['e1', 'e4']);
  assert.deepEqual(filterScopedLedgerEntriesForAnalytics(entries, new Set()), []);

  const live = buildMonthlySalesAnalytics({
    trend: [],
    invoices: [
      { ...INITIAL_INVOICES[0], id: 'i1', issueDate: '2026-11-10', grandTotal: 40000 },
      { ...INITIAL_INVOICES[0], id: 'i2', issueDate: '2026-12-05', grandTotal: 60000 },
    ],
    ledgerEntries: scoped,
    orders: [],
    quotations: [],
    today: '2026-12-25',
  });
  assert.equal(live.dataSource, 'live');
  assert.equal(live.points.find((p) => p.period === 'Nov').collections, 25000);
  assert.equal(live.points.find((p) => p.period === 'Dec').collections, 35000);
});

// --- Screen wiring, permissions, and duplicate cleanup ---
await test('12. SalesAnalyticsScreen and charts wire tap-to-select, permission masking, scoped ledger, and remove duplicate dividerList', () => {
  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/reports/SalesAnalyticsScreen.tsx'),
    'utf8'
  );
  assert.ok(screenSrc.includes('filterScopedLedgerEntriesForAnalytics'));
  assert.ok(screenSrc.includes('ledgerEntries: scopedLedgerEntries'));
  assert.ok(screenSrc.includes('showValues={showSalesCharts}'));
  assert.ok(screenSrc.includes('showRemainingDetail'));
  assert.ok(screenSrc.includes('remaining: b.remaining'));
  assert.ok(screenSrc.includes('toggleChartSelection(prev, w.id)'));
  assert.ok(!screenSrc.includes('dividerList'));

  const revSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/charts/RevenueVsCollectionsChart.tsx'),
    'utf8'
  );
  assert.ok(revSrc.includes('showValues'));
  assert.ok(revSrc.includes('Restricted'));
  assert.ok(revSrc.includes('toggleChartSelection'));

  const tgtSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/charts/TargetComparisonChart.tsx'),
    'utf8'
  );
  assert.ok(tgtSrc.includes('showRemainingDetail = false'));
  assert.ok(tgtSrc.includes('Remaining'));
  assert.ok(tgtSrc.includes('toggleChartSelection'));

  const actSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/charts/ActivityBarChart.tsx'),
    'utf8'
  );
  assert.ok(actSrc.includes('toggleChartSelection'));
  assert.ok(actSrc.includes('accessibilityState'));
});

console.log(`\nALL ${passed}/${passed} SALES ANALYTICS VERIFICATION TESTS PASSED`);
