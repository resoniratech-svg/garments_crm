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
  getLedgerTypeTone,
  getClosingBalanceStatus,
  formatCustomerChipLabel,
  sortLedgerEntriesChronologically,
  buildLedgerRows,
  computeLedgerSummary,
  isLedgerExportAllowed,
} = require('./src/services/ledger.ts');
const { resolveLedgerCustomerSelection } = require('./src/services/invoices.ts');
const { filterByDataScope, canAccessModule } = require('./src/services/permissions.ts');
const { mapStatusToTone } = require('./src/components/ui/StatusPill.tsx');
const {
  INITIAL_CUSTOMERS,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
} = require('./src/data/sampleData.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');
const { useSalesStore } = require('./src/store/useSalesStore.ts');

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

const scopedCustomers = filterByDataScope(
  INITIAL_CUSTOMERS,
  manager,
  manager.permissions.modules.customer_ledger.scope,
  directReportIds
);
const allowedIds = new Set(scopedCustomers.map((c) => c.id));

// 1. Chronological sorting
await test('1. sortLedgerEntriesChronologically sorts ISO dates ascending', () => {
  const input = [
    { id: 'e3', customerId: 'c-1', customerName: 'A', date: '2026-12-20', type: 'Payment', reference: 'P1', debit: 0, credit: 50, notes: '' },
    { id: 'e1', customerId: 'c-1', customerName: 'A', date: '2026-12-01', type: 'Invoice', reference: 'I1', debit: 100, credit: 0, notes: '' },
    { id: 'e2', customerId: 'c-1', customerName: 'A', date: '2026-12-10', type: 'Invoice', reference: 'I2', debit: 200, credit: 0, notes: '' },
  ];
  const sorted = sortLedgerEntriesChronologically(input);
  assert.deepEqual(sorted.map((e) => e.id), ['e1', 'e2', 'e3']);
});

// 2. Out-of-order historical seed ledger entries are sorted chronologically without mutating seed
await test('2. Out-of-order INITIAL_LEDGER_ENTRIES sort chronologically without mutating input', () => {
  const originalFirstId = INITIAL_LEDGER_ENTRIES[0].id;
  const sorted = sortLedgerEntriesChronologically(INITIAL_LEDGER_ENTRIES);
  assert.deepEqual(sorted.map((e) => e.id), ['ldg-3', 'ldg-4', 'ldg-5', 'ldg-1', 'ldg-2']);
  assert.equal(INITIAL_LEDGER_ENTRIES[0].id, originalFirstId);
});

// 3. Same-date stable ordering (preserves insertion order, not arbitrary ID order)
await test('3. Same-date transactions preserve insertion order rather than ID sorting', () => {
  const sameDay = [
    { id: 'z-first', customerId: 'c-1', customerName: 'A', date: '2026-12-15', type: 'Invoice', reference: 'INV-1', debit: 500, credit: 0, notes: '' },
    { id: 'a-second', customerId: 'c-1', customerName: 'A', date: '2026-12-15', type: 'Payment', reference: 'PAY-1', debit: 0, credit: 200, notes: '' },
    { id: 'm-third', customerId: 'c-1', customerName: 'A', date: '2026-12-15', type: 'Adjustment', reference: 'ADJ-1', debit: 0, credit: 50, notes: '' },
  ];
  const sorted = sortLedgerEntriesChronologically(sameDay);
  assert.deepEqual(sorted.map((e) => e.id), ['z-first', 'a-second', 'm-third']);
});

// 4. Invoice ledger entry is appended (not prepended) in useSalesStore
await test('4. createInvoiceFromOrder appends ledger entry rather than prepending', async () => {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  const beforeLen = useSalesStore.getState().ledgerEntries.length;
  const order = useSalesStore.getState().orders.find((o) => o.status === 'Confirmed' && !o.invoicedId);
  assert.ok(order, 'Expected a confirmed un-invoiced order in Alpha seed');

  const invoiceCreator = {
    ...manager,
    id: 'alpha-u-admin-inv',
    roleCategory: 'company_admin',
    roleLabel: 'Company Admin',
    permissions: {
      ...manager.permissions,
      modules: {
        ...manager.permissions.modules,
        sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
        invoices: { actions: ['view', 'create'], scope: 'company' },
      },
    },
  };

  const res = useSalesStore.getState().createInvoiceFromOrder(order.id, {
    actor: invoiceCreator,
    tenant: alphaTenant,
    customers: INITIAL_CUSTOMERS,
    employees: DEMO_USERS,
    directReportIds,
  });
  assert.equal(res.ok, true);
  const afterEntries = useSalesStore.getState().ledgerEntries;
  assert.equal(afterEntries.length, beforeLen + 1);
  assert.equal(afterEntries[afterEntries.length - 1].reference, res.data.invoiceNumber);
  assert.equal(afterEntries[0].id, 'ldg-1');
});

// 5. Running balance after every transaction (All Customers seed)
await test('5. buildLedgerRows computes exact running balance after every transaction', () => {
  const rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'ALL');
  assert.deepEqual(
    rows.map((r) => ({ id: r.id, balance: r.balance })),
    [
      { id: 'ldg-3', balance: 77280 },
      { id: 'ldg-4', balance: 252840 },
      { id: 'ldg-5', balance: 77280 },
      { id: 'ldg-1', balance: 194746 },
      { id: 'ldg-2', balance: 134746 },
    ]
  );
});

// 6. Final running balance equals totalDebit - totalCredit
await test('6. Final running balance matches summary.closingBalance', () => {
  const rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'ALL');
  const summary = computeLedgerSummary(rows);
  assert.equal(rows[rows.length - 1].balance, summary.closingBalance);
  assert.equal(summary.totalDebit, 370306);
  assert.equal(summary.totalCredit, 235560);
  assert.equal(summary.closingBalance, 134746);
  assert.deepEqual(summary.status, { label: 'Receivable', tone: 'warning' });
});

// 7. Customer-specific running balance isolates other customers
await test('7. Customer-specific running balance excludes other customers\' rows', () => {
  const c1Rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'c-1');
  assert.deepEqual(c1Rows.map((r) => r.id), ['ldg-1', 'ldg-2']);
  assert.deepEqual(c1Rows.map((r) => r.balance), [117466, 57466]);
  assert.equal(computeLedgerSummary(c1Rows).closingBalance, 57466);

  const c2Rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'c-2');
  assert.deepEqual(c2Rows.map((r) => r.balance), [77280]);
});

// 8. All Customers running balance covers full scoped dataset
await test('8. All Customers running balance aggregates all permitted customers', () => {
  const rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'ALL');
  assert.equal(rows.length, 5);
  assert.equal(computeLedgerSummary(rows).closingBalance, 134746);
});

// 9. Negative / credit balance
await test('9. Negative balance reports Credit Balance status with info tone', () => {
  const creditEntries = [
    { id: 'n1', customerId: 'c-1', customerName: 'Royal', date: '2026-12-01', type: 'Invoice', reference: 'INV-1', debit: 1000, credit: 0, notes: '' },
    { id: 'n2', customerId: 'c-1', customerName: 'Royal', date: '2026-12-02', type: 'Payment', reference: 'PAY-1', debit: 0, credit: 1500, notes: 'Advance' },
  ];
  const rows = buildLedgerRows(creditEntries, allowedIds, 'c-1');
  assert.deepEqual(rows.map((r) => r.balance), [1000, -500]);
  const summary = computeLedgerSummary(rows);
  assert.equal(summary.closingBalance, -500);
  assert.deepEqual(summary.status, { label: 'Credit Balance', tone: 'info' });
});

// 10. Zero-balance account
await test('10. Zero-balance account (c-3 Style Hub) reports Settled with success tone', () => {
  const c3Rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'c-3');
  const summary = computeLedgerSummary(c3Rows);
  assert.equal(summary.totalDebit, 175560);
  assert.equal(summary.totalCredit, 175560);
  assert.equal(summary.closingBalance, 0);
  assert.deepEqual(summary.status, { label: 'Settled', tone: 'success' });
});

// 11. Empty ledger
await test('11. Empty ledger produces zero totals and Settled status', () => {
  const c4Rows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, 'c-4');
  assert.equal(c4Rows.length, 0);
  const summary = computeLedgerSummary(c4Rows);
  assert.deepEqual(summary, {
    totalDebit: 0,
    totalCredit: 0,
    closingBalance: 0,
    status: { label: 'Settled', tone: 'success' },
  });
});

// 12. Missing optional transaction fields / empty date / NaN amount
await test('12. Missing dates and non-finite amounts are handled safely', () => {
  const weird = [
    { id: 'w1', customerId: 'c-1', customerName: 'A', date: '', type: 'Invoice', reference: 'INV-W1', debit: 100, credit: 0, notes: '' },
    { id: 'w2', customerId: 'c-1', customerName: 'A', date: '2026-12-01', type: 'Invoice', reference: 'INV-W2', debit: 50, credit: Number.NaN, notes: '' },
  ];
  const rows = buildLedgerRows(weird, allowedIds, 'c-1');
  assert.deepEqual(rows.map((r) => r.id), ['w2', 'w1']);
  assert.deepEqual(rows.map((r) => r.balance), [50, 150]);
});

// 13. Customer selection chip labels & route param validation
await test('13. formatCustomerChipLabel and resolveLedgerCustomerSelection handle codes and switching', () => {
  assert.equal(formatCustomerChipLabel({ businessName: 'Royal Looms Boutique', code: 'CUST-ALP-101' }), 'Royal Looms Boutique (CUST-ALP-101)');
  assert.equal(formatCustomerChipLabel({ businessName: 'No Code Account', code: '' }), 'No Code Account');
  assert.equal(formatCustomerChipLabel({ businessName: 'No Code Account', code: undefined }), 'No Code Account');
  assert.equal(resolveLedgerCustomerSelection('c-1', allowedIds), 'c-1');
  assert.equal(resolveLedgerCustomerSelection('c-bad', allowedIds), 'ALL');
  assert.equal(resolveLedgerCustomerSelection(undefined, allowedIds), 'ALL');
});

// 14. Direct-report scope
await test('14. Sales Manager direct_reports scope includes both direct reports\' customers', () => {
  assert.deepEqual(directReportIds.sort(), ['alpha-u-se', 'alpha-u-se2']);
  assert.deepEqual(scopedCustomers.map((c) => c.id).sort(), ['c-1', 'c-2', 'c-3', 'c-4']);
});

// 15. Cross-manager customer exclusion
await test('15. Cross-manager customers and their ledger entries are excluded', () => {
  const otherCust = {
    ...INITIAL_CUSTOMERS[0],
    id: 'c-other-mgr',
    businessName: 'Other Manager Corp',
    assignedEmployeeId: 'alpha-u-se-other',
    branchId: 'alpha-b2',
  };
  const nextScoped = filterByDataScope(
    [...INITIAL_CUSTOMERS, otherCust],
    manager,
    manager.permissions.modules.customer_ledger.scope,
    directReportIds
  );
  const nextAllowed = new Set(nextScoped.map((c) => c.id));
  assert.equal(nextAllowed.has('c-other-mgr'), false);

  const mixedEntries = [
    ...INITIAL_LEDGER_ENTRIES,
    { id: 'ldg-other', customerId: 'c-other-mgr', customerName: 'Other Manager Corp', date: '2026-12-01', type: 'Invoice', reference: 'INV-OTH-1', debit: 999999, credit: 0, notes: '' },
  ];
  const rows = buildLedgerRows(mixedEntries, nextAllowed, 'ALL');
  assert.equal(rows.some((r) => r.customerId === 'c-other-mgr'), false);
  assert.equal(computeLedgerSummary(rows).totalDebit, 370306);
});

// 16. Financial Export Restricted check
await test('16. isLedgerExportAllowed denies SM and SE; allows only export + financialExports', () => {
  assert.equal(isLedgerExportAllowed(manager, alphaTenant), false);
  assert.equal(isLedgerExportAllowed(exec, alphaTenant), false);
  assert.equal(canAccessModule(exec, 'customer_ledger', 'view'), false);

  const exportOnlyNoSensitive = {
    ...manager,
    permissions: {
      ...manager.permissions,
      modules: {
        ...manager.permissions.modules,
        customer_ledger: { actions: ['view', 'export'], scope: 'company' },
      },
      sensitiveFields: { ...manager.permissions.sensitiveFields, financialExports: false },
    },
  };
  assert.equal(isLedgerExportAllowed(exportOnlyNoSensitive, alphaTenant), false);

  const fullExportUser = {
    ...exportOnlyNoSensitive,
    permissions: {
      ...exportOnlyNoSensitive.permissions,
      sensitiveFields: { ...exportOnlyNoSensitive.permissions.sensitiveFields, financialExports: true },
    },
  };
  assert.equal(isLedgerExportAllowed(fullExportUser, alphaTenant), true);
});

// 17. Payment type tone
await test('17. getLedgerTypeTone maps Payment to success', () => {
  assert.equal(getLedgerTypeTone('Payment'), 'success');
});

// 18. Invoice type tone (isolated from global mapStatusToTone)
await test('18. getLedgerTypeTone maps Invoice to info without changing mapStatusToTone', () => {
  assert.equal(getLedgerTypeTone('Invoice'), 'info');
  assert.equal(mapStatusToTone('Partially Paid'), 'warning');
});

// 19. Credit Note, Adjustment, and unknown tone
await test('19. getLedgerTypeTone maps Credit Note & Adjustment to info and unknown to neutral', () => {
  assert.equal(getLedgerTypeTone('Credit Note'), 'info');
  assert.equal(getLedgerTypeTone('Adjustment'), 'info');
  assert.equal(getLedgerTypeTone('UnknownType'), 'neutral');
});

// 20. Existing invoice financial totals remain unchanged and match ledger
await test('20. Invoice totals reconcile customer-by-customer with INITIAL_LEDGER_ENTRIES', () => {
  for (const inv of INITIAL_INVOICES) {
    const custRows = buildLedgerRows(INITIAL_LEDGER_ENTRIES, allowedIds, inv.customerId);
    const summary = computeLedgerSummary(custRows);
    assert.equal(summary.totalDebit, inv.grandTotal, `${inv.invoiceNumber} debit mismatch`);
    assert.equal(summary.totalCredit, inv.paidAmount, `${inv.invoiceNumber} credit mismatch`);
    assert.equal(summary.closingBalance, inv.outstandingAmount, `${inv.invoiceNumber} balance mismatch`);
  }
});

// 21. No duplicate ledger entry after attempting duplicate invoice creation
await test('21. Re-invoicing an already-invoiced order is rejected and adds no duplicate ledger entry', async () => {
  memStorage.clear();
  await useSalesStore.getState().hydrateForTenant('alpha');
  const order = useSalesStore.getState().orders.find((o) => o.status === 'Confirmed' && !o.invoicedId);
  const invoiceCreator = {
    ...manager,
    id: 'alpha-u-admin-dup',
    roleCategory: 'company_admin',
    roleLabel: 'Company Admin',
    permissions: {
      ...manager.permissions,
      modules: {
        ...manager.permissions.modules,
        sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
        invoices: { actions: ['view', 'create'], scope: 'company' },
      },
    },
  };
  const first = useSalesStore.getState().createInvoiceFromOrder(order.id, {
    actor: invoiceCreator,
    tenant: alphaTenant,
    customers: INITIAL_CUSTOMERS,
    employees: DEMO_USERS,
    directReportIds,
  });
  assert.equal(first.ok, true);
  const countAfterFirst = useSalesStore.getState().ledgerEntries.length;

  const second = useSalesStore.getState().createInvoiceFromOrder(order.id, {
    actor: invoiceCreator,
    tenant: alphaTenant,
    customers: INITIAL_CUSTOMERS,
    employees: DEMO_USERS,
    directReportIds,
  });
  assert.equal(second.ok, false);
  assert.equal(useSalesStore.getState().ledgerEntries.length, countAfterFirst);
  const refs = useSalesStore.getState().ledgerEntries.filter((e) => e.reference === first.data.invoiceNumber);
  assert.equal(refs.length, 1);
});

// 22. Tenant isolation
await test('22. Tenant isolation keeps Alpha and Beta ledgerEntries completely separate', async () => {
  await useSalesStore.getState().hydrateForTenant('alpha');
  assert.ok(useSalesStore.getState().ledgerEntries.length >= 5);

  await useSalesStore.getState().hydrateForTenant('beta');
  assert.equal(useSalesStore.getState().ledgerEntries.length, 0);
  assert.equal(useSalesStore.getState().tenantId, 'beta');
});

// 23. Existing AsyncStorage persistence key compatibility
await test('23. Existing AsyncStorage key resonira-mobile-sales-v2:<tenantId> preserves ledger entries', async () => {
  memStorage.clear();
  const legacyPayload = {
    tenantId: 'alpha',
    ledgerEntries: INITIAL_LEDGER_ENTRIES,
  };
  memStorage.set('resonira-mobile-sales-v2:alpha', JSON.stringify(legacyPayload));
  await useSalesStore.getState().hydrateForTenant('alpha');
  assert.equal(useSalesStore.getState().ledgerEntries.length, 5);
  assert.equal(memStorage.has('resonira-mobile-sales-v2:alpha'), true);
});

console.log(`\nALL ${passed}/${passed} LEDGER VERIFICATION TESTS PASSED`);
