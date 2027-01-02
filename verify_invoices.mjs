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
  INVOICE_STATUS_FILTERS,
  getInvoiceStatusTone,
  computeInvoiceKpis,
  countOverdueInvoices,
  getInvoiceStatusCounts,
  filterInvoices,
  buildInvoiceShareMessage,
  getInvoiceTenantDisplay,
  formatInvoiceLineQty,
  resolveSelectedInvoice,
  resolveLedgerCustomerSelection,
} = require('./src/services/invoices.ts');

const { mapStatusToTone } = require('./src/components/ui/StatusPill.tsx');
const { computeLineTotalInclusive } = require('./src/services/quotations.ts');
const { filterByDataScope, canAccessModule } = require('./src/services/permissions.ts');
const { INITIAL_INVOICES, computeDocumentTotals } = require('./src/data/sampleData.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');
const { formatTenantCurrency } = require('./src/utils/currency.ts');
const { useSalesStore } = require('./src/store/useSalesStore.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const alphaTenant = TENANT_CONFIGS.alpha;
const betaTenant = TENANT_CONFIGS.beta;
const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');

// Use actual EmployeeRecord schema field `reportingManagerId`
const directReportIds = DEMO_USERS
  .filter((u) => u.tenantId === 'alpha' && u.reportingManagerId === manager.id)
  .map((u) => u.id);

const scopedAlphaInvoices = filterByDataScope(
  INITIAL_INVOICES,
  manager,
  manager.permissions.modules.invoices.scope,
  directReportIds
);

// 1. Tax-inclusive line total calculation
await test('1. computeLineTotalInclusive computes tax-inclusive line total', () => {
  const line = {
    id: 'l1',
    productId: 'p1',
    sku: 'SKU-1',
    productName: 'Test Item',
    quantity: 10,
    unitPrice: 1000,
    discountPct: 0,
    taxPct: 12,
  };
  assert.equal(computeLineTotalInclusive(line), 11200);
});

// 2. Tax-inclusive line total with discount + tax
await test('2. computeLineTotalInclusive applies discount before tax', () => {
  const line = {
    id: 'l2',
    productId: 'p2',
    sku: 'SKU-2',
    productName: 'Discounted Item',
    quantity: 10,
    unitPrice: 1000,
    discountPct: 10,
    taxPct: 12,
  };
  assert.equal(computeLineTotalInclusive(line), 10080);
});

// 3. Seeded invoices inv-1, inv-2, inv-3 line items reconcile stored totals exactly
await test('3. Seeded Alpha invoices reconcile stored totals and remain unchanged', () => {
  assert.equal(INITIAL_INVOICES.length, 3);
  for (const inv of INITIAL_INVOICES) {
    assert.ok(Array.isArray(inv.lines) && inv.lines.length > 0, `${inv.invoiceNumber} should have lines`);
    const totals = computeDocumentTotals(inv.lines);
    assert.equal(totals.subtotal, inv.subtotal, `${inv.invoiceNumber} subtotal mismatch`);
    assert.equal(totals.discountTotal, inv.discountTotal, `${inv.invoiceNumber} discountTotal mismatch`);
    assert.equal(totals.taxTotal, inv.taxTotal, `${inv.invoiceNumber} taxTotal mismatch`);
    assert.equal(totals.grandTotal, inv.grandTotal, `${inv.invoiceNumber} grandTotal mismatch`);
    const sumInclusive = inv.lines.reduce((s, l) => s + computeLineTotalInclusive(l), 0);
    assert.equal(sumInclusive, inv.grandTotal, `${inv.invoiceNumber} inclusive sum mismatch`);
  }
  // Independent stored-value snapshot checks
  const inv1 = INITIAL_INVOICES.find((i) => i.id === 'inv-1');
  const inv2 = INITIAL_INVOICES.find((i) => i.id === 'inv-2');
  const inv3 = INITIAL_INVOICES.find((i) => i.id === 'inv-3');
  assert.equal(inv1.grandTotal, 117466);
  assert.equal(inv1.paidAmount, 60000);
  assert.equal(inv1.outstandingAmount, 57466);
  assert.equal(inv2.grandTotal, 77280);
  assert.equal(inv2.paidAmount, 0);
  assert.equal(inv2.outstandingAmount, 77280);
  assert.equal(inv3.grandTotal, 175560);
  assert.equal(inv3.paidAmount, 175560);
  assert.equal(inv3.outstandingAmount, 0);
});

// 4. KPI calculations and overdue count against independent expected values (known fixture + seed)
await test('4. computeInvoiceKpis and countOverdueInvoices match independent expected values', () => {
  const alphaKpis = computeInvoiceKpis(scopedAlphaInvoices);
  assert.equal(alphaKpis.count, 3);
  assert.equal(alphaKpis.totalBilled, 370306);
  assert.equal(alphaKpis.totalPaid, 235560);
  assert.equal(alphaKpis.totalOutstanding, 134746);
  assert.equal(countOverdueInvoices(scopedAlphaInvoices), 1);

  const fixture = [
    { ...INITIAL_INVOICES[0], id: 'fx-1', status: 'Overdue', grandTotal: 1000, paidAmount: 200, outstandingAmount: 800 },
    { ...INITIAL_INVOICES[1], id: 'fx-2', status: 'Overdue', grandTotal: 2500, paidAmount: 0, outstandingAmount: 2500 },
    { ...INITIAL_INVOICES[2], id: 'fx-3', status: 'Paid', grandTotal: 500, paidAmount: 500, outstandingAmount: 0 },
    { ...INITIAL_INVOICES[2], id: 'fx-4', status: 'Unpaid', grandTotal: 750, paidAmount: 0, outstandingAmount: 750 },
  ];
  const fxKpis = computeInvoiceKpis(fixture);
  assert.equal(fxKpis.count, 4);
  assert.equal(fxKpis.totalBilled, 4750);
  assert.equal(fxKpis.totalPaid, 700);
  assert.equal(fxKpis.totalOutstanding, 4050);
  assert.equal(countOverdueInvoices(fixture), 2);
});

// 5. Direct-report relationship uses reportingManagerId and excludes other managers' reps
await test('5. directReportIds uses reportingManagerId and excludes other managers\' employees', () => {
  assert.deepEqual(directReportIds.sort(), ['alpha-u-se', 'alpha-u-se2']);

  const otherManagerRepInvoiceSameBranch = {
    ...INITIAL_INVOICES[0],
    id: 'inv-other-mgr-same-branch',
    invoiceNumber: 'INV-OTHER-9001',
    ownerId: 'alpha-u-se-other-mgr',
    ownerName: 'Other Rep',
    reportingManagerId: 'alpha-u-sm-other',
    branchId: 'alpha-b1',
  };
  const otherManagerRepInvoiceDiffBranch = {
    ...INITIAL_INVOICES[0],
    id: 'inv-other-mgr-diff-branch',
    invoiceNumber: 'INV-OTHER-9002',
    ownerId: 'alpha-u-se-hyd',
    ownerName: 'Hyderabad Rep',
    reportingManagerId: 'alpha-u-sm-hyd',
    branchId: 'alpha-b2',
  };

  const mixed = [...INITIAL_INVOICES, otherManagerRepInvoiceSameBranch, otherManagerRepInvoiceDiffBranch];
  const scoped = filterByDataScope(mixed, manager, manager.permissions.modules.invoices.scope, directReportIds);
  assert.equal(scoped.length, 3);
  assert.equal(scoped.some((i) => i.id === 'inv-other-mgr-same-branch'), false);
  assert.equal(scoped.some((i) => i.id === 'inv-other-mgr-diff-branch'), false);
});

// 6. Search by invoiceNumber, customerName, orderNumber, ownerName, SKU, productName
await test('6. filterInvoices matches all 6 fields case-insensitively with trim', () => {
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, '  inv-alpha-2104  ', 'All').map((i) => i.id), ['inv-1']);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'royal looms', 'All').map((i) => i.id), ['inv-1']);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'so-alpha-4821', 'All').map((i) => i.id), ['inv-1']);
  assert.equal(filterInvoices(scopedAlphaInvoices, 'siddharth nair', 'All').length, 2);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'alp-tr-kh-32', 'All').map((i) => i.id), ['inv-3']);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'oxford casual shirt', 'All').map((i) => i.id), ['inv-1']);
});

// 7. Search with missing orderNumber and lines: undefined does not crash
await test('7. filterInvoices handles missing orderNumber and undefined lines safely', () => {
  const noMeta = {
    ...INITIAL_INVOICES[1],
    id: 'inv-no-meta',
    invoiceNumber: 'INV-NOMETA-1',
    customerName: 'Bare Customer',
    ownerName: 'Siddharth Nair',
    orderNumber: undefined,
    lines: undefined,
  };
  assert.deepEqual(filterInvoices([noMeta], 'so-alpha', 'All'), []);
  assert.deepEqual(filterInvoices([noMeta], 'sku-missing', 'All'), []);
  assert.deepEqual(filterInvoices([noMeta], 'bare customer', 'All').map((i) => i.id), ['inv-no-meta']);
  assert.deepEqual(filterInvoices([noMeta], '  ', 'All').map((i) => i.id), ['inv-no-meta']);
});

// 8. Status filter chip counts computed from full scoped dataset + combined status/search filter
await test('8. getInvoiceStatusCounts stays stable and filterInvoices combines status + search', () => {
  const counts = getInvoiceStatusCounts(scopedAlphaInvoices);
  assert.deepEqual(counts, {
    All: 3,
    Unpaid: 0,
    'Partially Paid': 1,
    Paid: 1,
    Overdue: 1,
  });
  assert.deepEqual(INVOICE_STATUS_FILTERS, ['All', 'Unpaid', 'Partially Paid', 'Paid', 'Overdue']);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, '', 'Overdue').map((i) => i.id), ['inv-2']);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'royal looms', 'Overdue'), []);
  assert.deepEqual(filterInvoices(scopedAlphaInvoices, 'fabric corner', 'Overdue').map((i) => i.id), ['inv-2']);
});

// 9. Invoice-specific status tones AND global mapStatusToTone runtime check
await test('9. getInvoiceStatusTone matches Web and global mapStatusToTone remains unchanged', () => {
  assert.equal(getInvoiceStatusTone('Unpaid'), 'warning');
  assert.equal(getInvoiceStatusTone('Partially Paid'), 'info');
  assert.equal(getInvoiceStatusTone('Paid'), 'success');
  assert.equal(getInvoiceStatusTone('Overdue'), 'danger');

  // Direct runtime assertions against shared StatusPill helper
  assert.equal(mapStatusToTone('Partially Paid'), 'warning');
  assert.equal(mapStatusToTone('Paid'), 'success');
  assert.equal(mapStatusToTone('Overdue'), 'danger');
  assert.equal(mapStatusToTone('Draft'), 'warning');
});

// 10. Tenant/business name and legal name display handling
await test('10. getInvoiceTenantDisplay shows both distinct names and avoids duplicates', () => {
  assert.deepEqual(getInvoiceTenantDisplay(alphaTenant), {
    businessName: 'Company Alpha',
    legalName: 'Alpha Garments & Apparel Pvt. Ltd.',
  });
  assert.deepEqual(
    getInvoiceTenantDisplay({ name: 'Acme Textiles', legalName: 'acme textiles' }),
    { businessName: 'Acme Textiles', legalName: null }
  );
  assert.deepEqual(
    getInvoiceTenantDisplay({ name: 'Only Name', legalName: '' }),
    { businessName: 'Only Name', legalName: null }
  );
  assert.deepEqual(
    getInvoiceTenantDisplay({ name: '', legalName: 'Only Legal Pvt Ltd' }),
    { businessName: 'Only Legal Pvt Ltd', legalName: null }
  );
  assert.deepEqual(
    getInvoiceTenantDisplay(null),
    { businessName: 'Garments CRM', legalName: null }
  );
});

// 11. Invoice line quantity and unit display
await test('11. formatInvoiceLineQty uses actual stored unit and handles missing unit gracefully', () => {
  assert.equal(formatInvoiceLineQty({ quantity: 120, unit: 'Piece' }), 'Qty: 120 Piece');
  assert.equal(formatInvoiceLineQty({ quantity: 24, unit: 'Set' }), 'Qty: 24 Set');
  assert.equal(formatInvoiceLineQty({ quantity: 10, unit: '' }), 'Qty: 10');
  assert.equal(formatInvoiceLineQty({ quantity: 10, unit: '   ' }), 'Qty: 10');
  assert.equal(formatInvoiceLineQty({ quantity: 5, unit: undefined }), 'Qty: 5');
});

// 12. Selected invoice derived from latest scoped dataset; closes safely if removed/out-of-scope
await test('12. resolveSelectedInvoice returns latest record and null when removed from scope', () => {
  const freshInv = { ...INITIAL_INVOICES[0], paidAmount: 70000, outstandingAmount: 47466 };
  const resolved = resolveSelectedInvoice([freshInv, INITIAL_INVOICES[1]], 'inv-1');
  assert.equal(resolved.paidAmount, 70000);
  assert.equal(resolveSelectedInvoice([INITIAL_INVOICES[1]], 'inv-1'), null);
  assert.equal(resolveSelectedInvoice(INITIAL_INVOICES, null), null);
});

// 13. Customer Ledger route parameter validation & stale selection clearing
await test('13. resolveLedgerCustomerSelection rejects unauthorized/invalid IDs and clears stale selection', () => {
  const allowed = new Set(['c-1', 'c-2']);
  // Valid selection
  assert.equal(resolveLedgerCustomerSelection('c-1', allowed), 'c-1');
  // Unauthorized customerId -> resets to ALL (clears stale valid selection)
  assert.equal(resolveLedgerCustomerSelection('c-unauthorized', allowed), 'ALL');
  // Empty / whitespace / array / undefined -> resets to ALL
  assert.equal(resolveLedgerCustomerSelection('', allowed), 'ALL');
  assert.equal(resolveLedgerCustomerSelection('   ', allowed), 'ALL');
  assert.equal(resolveLedgerCustomerSelection(['c-1'], allowed), 'ALL');
  assert.equal(resolveLedgerCustomerSelection(undefined, allowed), 'ALL');
  // Shrunk scope invalidates previously valid customer
  assert.equal(resolveLedgerCustomerSelection('c-2', new Set(['c-1'])), 'ALL');
});

// 14. Share message formatting with full and minimal invoice
await test('14. buildInvoiceShareMessage formats complete summary and handles missing optional fields', () => {
  const inv = scopedAlphaInvoices[0];
  const fmt = (amt) => formatTenantCurrency(alphaTenant, amt);
  const msg = buildInvoiceShareMessage(inv, alphaTenant, fmt);
  assert.ok(msg.includes(alphaTenant.name));
  assert.ok(msg.includes(alphaTenant.legalName));
  assert.ok(msg.includes(inv.invoiceNumber));
  assert.ok(msg.includes(inv.orderNumber));
  assert.ok(msg.includes(inv.lines[0].sku));
  assert.ok(msg.includes('Subtotal:'));
  assert.ok(msg.includes('Discount: -'));
  assert.ok(msg.includes('Outstanding:'));

  const minimalInv = {
    ...INITIAL_INVOICES[1],
    id: 'inv-min',
    invoiceNumber: 'INV-MIN-1',
    orderNumber: undefined,
    ownerName: '',
    lines: undefined,
    discountTotal: 0,
  };
  const minMsg = buildInvoiceShareMessage(minimalInv, null, (a) => `INR ${a}`);
  assert.ok(minMsg.includes('INV-MIN-1'));
  assert.ok(!minMsg.includes('Order:'));
  assert.ok(!minMsg.includes('Salesperson:'));
  assert.ok(!minMsg.includes('Line Items:'));
});

// 15. Sales Manager vs Sales Executive permissions
await test('15. Sales Manager has read-only invoices & customer_ledger; Sales Executive has none', () => {
  assert.equal(canAccessModule(manager, 'invoices', 'view'), true);
  assert.equal(canAccessModule(manager, 'customer_ledger', 'view'), true);
  assert.equal(canAccessModule(manager, 'invoices', 'create'), false);
  assert.equal(canAccessModule(manager, 'invoices', 'edit'), false);
  assert.equal(manager.permissions.modules.invoices.scope, 'direct_reports');
  assert.equal(manager.permissions.modules.customer_ledger.scope, 'direct_reports');
  assert.equal(manager.permissions.modules.payments, undefined);

  assert.equal(canAccessModule(exec, 'invoices', 'view'), false);
  assert.equal(canAccessModule(exec, 'customer_ledger', 'view'), false);
  assert.equal(exec.permissions.modules.payments, undefined);
});

// 16. Tenant isolation in useSalesStore
await test('16. Tenant isolation separates Alpha and Beta invoices in useSalesStore', async () => {
  await useSalesStore.getState().hydrateForTenant('alpha');
  const alphaInvoices = useSalesStore.getState().invoices;
  assert.equal(alphaInvoices.length, 3);
  assert.ok(alphaInvoices.some((i) => i.invoiceNumber === 'INV-ALPHA-2104'));

  await useSalesStore.getState().hydrateForTenant('beta');
  const betaInvoices = useSalesStore.getState().invoices;
  assert.equal(betaInvoices.some((i) => i.invoiceNumber === 'INV-ALPHA-2104'), false);
  if (betaInvoices.length > 0) {
    const betaMsg = buildInvoiceShareMessage(
      betaInvoices[0],
      betaTenant,
      (a) => formatTenantCurrency(betaTenant, a)
    );
    assert.ok(betaMsg.includes(betaTenant.legalName));
  }
});

// 17. KPI cards do not pass unused deltaTone props without delta, and screen wires helpers
await test('17. InvoicesScreen uses helpers cleanly and passes no unused deltaTone props', () => {
  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/sales/InvoicesScreen.tsx'),
    'utf8'
  );
  assert.ok(!screenSrc.includes('deltaTone='), 'InvoicesScreen should not pass unused deltaTone without delta');
  assert.ok(screenSrc.includes('getInvoiceTenantDisplay(tenant)'));
  assert.ok(screenSrc.includes('formatInvoiceLineQty(line)'));
  assert.ok(screenSrc.includes('resolveSelectedInvoice(invoices, selectedId)'));
  assert.ok(screenSrc.includes('countOverdueInvoices(invoices)'));
  assert.ok(screenSrc.includes('subtitle={`${invoices.length} invoices`}'));
  assert.ok(screenSrc.includes('accessibilityRole="button"'));
  assert.ok(screenSrc.includes('accessibilityState={{ selected: active }}'));
});

// 18. CustomerLedgerScreen wires resolveLedgerCustomerSelection and stale-param clearing
await test('18. CustomerLedgerScreen wires resolveLedgerCustomerSelection with ref-tracked param clearing', () => {
  const ledgerSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/sales/CustomerLedgerScreen.tsx'),
    'utf8'
  );
  const ledgerServiceSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'services/ledger.ts'),
    'utf8'
  );
  assert.ok(ledgerSrc.includes('resolveLedgerCustomerSelection(paramCustomerId, allowedCustomerIds)'));
  assert.ok(ledgerSrc.includes('lastAppliedParamRef'));
  assert.ok(ledgerSrc.includes('buildLedgerRows(entries, allowedCustomerIds, selectedId)'));
  assert.ok(ledgerServiceSrc.includes('allowedCustomerIds.has(e.customerId)'));
});

// 19. InvoicesScreen displays TenantLogoMark beside active tenant business/legal name in detail sheet
await test('19. InvoicesScreen renders TenantLogoMark in existing invoice details BottomSheet', () => {
  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/sales/InvoicesScreen.tsx'),
    'utf8'
  );
  assert.ok(screenSrc.includes("import { TenantLogoMark } from '@/components/branding/Logos';"));
  assert.ok(screenSrc.includes('<TenantLogoMark tenant={tenant} size={34} />'));
  assert.ok(screenSrc.includes('{tenantDisplay.businessName}'));
  assert.ok(screenSrc.includes('{tenantDisplay.legalName}'));
});

console.log(`\nALL ${passed}/${passed} INVOICE VERIFICATION TESTS PASSED`);
