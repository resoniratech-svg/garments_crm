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

function registerTs(ext) {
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
const require = req;
registerTs('.ts');
registerTs('.tsx');

const {
  applyTargetTransactionDelta,
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  creditTargetsForConfirmedOrder,
  deriveTargetEffectiveStatus,
  filterScopedSalesTargets,
  findDuplicateActiveTarget,
  formatTargetOwnerName,
  formatTargetPeriodLabel,
  isTargetCurrentlyEffective,
  isValidIsoDate,
  isValidIsoYear,
  reverseTargetsForCancelledOrder,
  syncPeriodDates,
  validateTargetInput,
} = require(path.join(SRC_ROOT, 'services/targets.ts'));

const { useSalesStore } = require(path.join(SRC_ROOT, 'store/useSalesStore.ts'));
const { DEMO_USERS } = require(path.join(SRC_ROOT, 'data/users.ts'));
const { getTodayIsoDate } = require(path.join(SRC_ROOT, 'utils/date.ts'));
const { formatTenantCurrency } = require(path.join(SRC_ROOT, 'utils/currency.ts'));
const { TENANT_CONFIGS } = require(path.join(SRC_ROOT, 'data/tenants.ts'));
const { INITIAL_CUSTOMERS } = require(path.join(SRC_ROOT, 'data/sampleData.ts'));

const TODAY = getTodayIsoDate('Asia/Kolkata');
const MONTH = TODAY.slice(0, 7);

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const exec2 = DEMO_USERS.find((u) => u.id === 'alpha-u-se2');
const inactiveManager = { ...manager, status: 'inactive' };
const betaManager = { ...manager, id: 'beta-u-sm', tenantId: 'beta' };
const alphaTenant = {
  id: 'alpha',
  name: 'Company Alpha',
  code: 'ALPHA',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  enabledModules: ['sales_targets', 'sales_orders', 'invoices', 'quotations', 'dashboard'],
  branches: [
    { id: 'alpha-b1', name: 'Bengaluru HQ' },
    { id: 'alpha-b2', name: 'Hyderabad Hub' },
  ],
  theme: { accent: '#4F46E5', accentSoft: '#EEF2FF', accentBorder: '#C7D2FE', accentFg: '#3730A3' },
};
const otherEmp = {
  ...exec,
  id: 'alpha-u-other',
  name: 'Other Team Rep',
  reportingManagerId: 'alpha-u-other-mgr',
};
const allEmps = [manager, exec, exec2, otherEmp];
const directReportIds = [exec.id, exec2.id];

async function run() {
  // Hydrate store cleanly for alpha
  await useSalesStore.getState().hydrateForTenant('alpha');

  // --- SECURITY TESTS ---
  await test('1. Missing actor rejected for settings and upsert', () => {
    assert.equal(useSalesStore.getState().setTargetBasis('invoiced_value', null, alphaTenant).ok, false);
    assert.equal(useSalesStore.getState().setIncludeQuotations(true, undefined, alphaTenant).ok, false);
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-no-actor',
        entityType: 'employee',
        entityId: exec.id,
        entityName: exec.name,
        periodType: 'Monthly',
        periodLabel: MONTH,
        branchId: 'alpha-b1',
        targetAmount: 500000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: null, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
  });

  await test('2. Inactive actor rejected', () => {
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-inactive',
        entityType: 'employee',
        entityId: exec.id,
        entityName: exec.name,
        periodType: 'Monthly',
        periodLabel: MONTH,
        branchId: 'alpha-b1',
        targetAmount: 500000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: inactiveManager, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
  });

  await test('3. Cross-tenant mutation rejected', () => {
    assert.equal(useSalesStore.getState().setTargetBasis('collected_payments', betaManager, alphaTenant).ok, false);
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-xtenant',
        entityType: 'employee',
        entityId: exec.id,
        entityName: exec.name,
        periodType: 'Monthly',
        periodLabel: MONTH,
        branchId: 'alpha-b1',
        targetAmount: 500000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: betaManager, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
  });

  await test('4. Sales Executive cannot edit or create targets', () => {
    const existing = useSalesStore.getState().targets.find((t) => t.entityId === exec.id);
    assert.ok(existing);
    const resEdit = useSalesStore.getState().upsertTarget(
      { ...existing, targetAmount: 999999 },
      false,
      { actor: exec, tenant: alphaTenant, directReportIds: [], employees: allEmps, reason: 'Try edit' }
    );
    assert.equal(resEdit.ok, false);
    const resCreate = useSalesStore.getState().upsertTarget(
      { ...existing, id: 'tgt-se-create' },
      true,
      { actor: exec, tenant: alphaTenant, directReportIds: [], employees: allEmps }
    );
    assert.equal(resCreate.ok, false);
  });

  await test('5. Sales Manager cannot create or edit outside direct-report scope', () => {
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-out-scope',
        entityType: 'employee',
        entityId: otherEmp.id,
        entityName: otherEmp.name,
        periodType: 'Daily',
        periodLabel: TODAY,
        branchId: 'alpha-b1',
        targetAmount: 100000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
  });

  await test('6. Achievement Basis & Include Quotations are read-only for SM and SE', () => {
    assert.equal(useSalesStore.getState().setTargetBasis('invoiced_value', manager, alphaTenant).ok, false);
    assert.equal(useSalesStore.getState().setIncludeQuotations(true, manager, alphaTenant).ok, false);
    assert.equal(useSalesStore.getState().setTargetBasis('invoiced_value', exec, alphaTenant).ok, false);
    assert.equal(useSalesStore.getState().setIncludeQuotations(true, exec, alphaTenant).ok, false);
    assert.equal(useSalesStore.getState().targetSettings.basis, 'confirmed_orders');
    assert.equal(useSalesStore.getState().targetSettings.includeQuotations, false);
  });

  await test('7. Closed target cannot be edited at store level', () => {
    const closedTarget = {
      id: 'tgt-closed-test',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2025-01',
      effectiveFrom: '2025-01-01',
      effectiveTo: '2025-01-31',
      branchId: 'alpha-b1',
      status: 'Approved',
      targetAmount: 500000,
      confirmedOrdersValue: 0,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    };
    useSalesStore.setState((s) => ({ targets: [closedTarget, ...s.targets] }));
    const res = useSalesStore.getState().upsertTarget(
      { ...closedTarget, targetAmount: 800000 },
      false,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, reason: 'Try closed edit' }
    );
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /closed/i);
  });

  await test('8. Unauthorized reassignment rejected', () => {
    const existing = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    const res = useSalesStore.getState().upsertTarget(
      { ...existing, entityId: otherEmp.id, entityName: otherEmp.name },
      false,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, reason: 'Handover' }
    );
    assert.equal(res.ok, false);
  });

  await test('9. Store targets deferred and rejected at store level', () => {
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-store-test',
        entityType: 'store',
        entityId: 'store-1',
        entityName: 'Flagship Store',
        periodType: 'Daily',
        periodLabel: TODAY,
        branchId: 'alpha-b1',
        targetAmount: 100000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
  });

  // --- LIFECYCLE TESTS ---
  await test('10. New target Save as Draft', () => {
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-daily-draft',
        entityType: 'employee',
        entityId: exec.id,
        entityName: exec.name,
        periodType: 'Daily',
        periodLabel: TODAY,
        effectiveFrom: TODAY,
        effectiveTo: TODAY,
        branchId: 'alpha-b1',
        targetAmount: 25000.5,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, saveAsDraft: true }
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.status, 'Draft');
    assert.equal(res.data.targetAmount, 25000.5);
    assert.equal(res.data.createdById, manager.id);
    assert.equal(res.data.auditHistory.length, 1);
    assert.equal(res.data.auditHistory[0].action, 'Created');
  });

  await test('11. New non-draft Manager target becomes Pending Approval (even if Approved passed)', () => {
    const res = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-daily-pending',
        entityType: 'employee',
        entityId: exec2.id,
        entityName: exec2.name,
        periodType: 'Daily',
        periodLabel: TODAY,
        effectiveFrom: TODAY,
        effectiveTo: TODAY,
        branchId: 'alpha-b1',
        status: 'Approved', // Attempted bypass
        targetAmount: 30000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, saveAsDraft: false }
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.status, 'Pending Approval');
  });

  await test('12. Editing requires Revision Reason', () => {
    const existing = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    const res = useSalesStore.getState().upsertTarget(
      { ...existing, targetAmount: 1300000 },
      false,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, reason: '   ' }
    );
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /reason/i);
  });

  await test('13. Editing moves target to Pending Approval & preserves contribution history', () => {
    const before = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    const origHistoryLen = before.history.length;
    const origConfirmed = before.confirmedOrdersValue;
    const res = useSalesStore.getState().upsertTarget(
      { ...before, targetAmount: 1350000, confirmedOrdersValue: 0 }, // Attempted wipe ignored
      false,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps, reason: 'Festival quota bump' }
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.status, 'Pending Approval');
    assert.equal(res.data.targetAmount, 1350000);
    assert.equal(res.data.confirmedOrdersValue, origConfirmed);
    assert.equal(res.data.history.length, origHistoryLen);
    assert.equal(res.data.auditHistory[0].action, 'Revised');
    assert.equal(res.data.auditHistory[0].previousAmount, before.targetAmount);
    assert.equal(res.data.auditHistory[0].newAmount, 1350000);
    assert.equal(res.data.lastModifiedById, manager.id);
  });

  await test('14. Duplicate target detection blocks second active target', () => {
    const dup = findDuplicateActiveTarget(
      useSalesStore.getState().targets,
      { entityType: 'employee', entityId: exec.id, periodType: 'Daily', periodLabel: TODAY },
      undefined,
      TODAY
    );
    assert.ok(dup);
    assert.equal(dup.id, 'tgt-daily-draft');

    const res = useSalesStore.getState().upsertTarget(
      { ...dup, id: 'tgt-daily-dup' },
      true,
      { actor: manager, tenant: alphaTenant, directReportIds, employees: allEmps }
    );
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /already exists/i);
  });

  await test('15. Reassignment requires reason, blocks duplicate collision, logs auditHistory, sets real reportingManagerId', () => {
    const t = useSalesStore.getState().targets.find((x) => x.id === 'tgt-2');
    const exec3 = { ...exec, id: 'alpha-u-se3', name: 'Ananya Verma', reportingManagerId: manager.id };
    const empsWith3 = [...allEmps, exec3];

    // Missing reason rejected
    const noReason = useSalesStore.getState().upsertTarget(
      { ...t, entityId: exec3.id, entityName: exec3.name },
      false,
      { actor: manager, tenant: alphaTenant, employees: empsWith3, reason: '' }
    );
    assert.equal(noReason.ok, false);

    // Reassigning onto exec who already has active tgt-1 for same period is rejected (Fix 3)
    const colliding = useSalesStore.getState().upsertTarget(
      { ...t, entityId: exec.id, entityName: exec.name },
      false,
      { actor: manager, tenant: alphaTenant, employees: empsWith3, reason: 'Territory handover' }
    );
    assert.equal(colliding.ok, false);
    assert.match(colliding.error ?? '', /already exists/i);

    // Reassigning to eligible direct report without active period collision succeeds
    const ok = useSalesStore.getState().upsertTarget(
      { ...t, entityId: exec3.id, entityName: exec3.name },
      false,
      { actor: manager, tenant: alphaTenant, employees: empsWith3, reason: 'Territory handover' }
    );
    assert.equal(ok.ok, true);
    assert.equal(ok.data.status, 'Pending Approval');
    assert.equal(ok.data.entityId, exec3.id);
    assert.equal(ok.data.reportingManagerId, exec3.reportingManagerId);
    assert.equal(ok.data.auditHistory[0].action, 'Reassigned');
    assert.equal(ok.data.auditHistory[0].previousOwnerId, exec2.id);
    assert.equal(ok.data.auditHistory[0].newOwnerId, exec3.id);
  });

  await test('16. Legacy AsyncStorage records load cleanly without audit fields', async () => {
    const legacy = {
      tenantId: 'alpha',
      targets: [
        {
          id: 'legacy-1',
          entityType: 'employee',
          entityId: exec.id,
          entityName: exec.name,
          periodType: 'Monthly',
          periodLabel: MONTH,
          branchId: 'alpha-b1',
          targetAmount: 600000,
          confirmedOrdersValue: 100000,
          invoicedValue: 50000,
          collectedPaymentsValue: 25000,
          quotationsValue: 10000,
          history: [],
        },
      ],
    };
    await mockAsyncStorage.setItem('resonira-mobile-sales-v2:alpha', JSON.stringify(legacy));
    await useSalesStore.getState().hydrateForTenant('alpha');
    const loaded = useSalesStore.getState().targets.find((t) => t.id === 'legacy-1');
    assert.ok(loaded);
    assert.equal(deriveTargetEffectiveStatus(loaded, TODAY), 'Approved');
    assert.equal(isTargetCurrentlyEffective(loaded, TODAY), true);
  });

  // --- DATES & CALCULATIONS ---
  await test('17. Monthly and Daily syncPeriodDates', () => {
    assert.deepEqual(syncPeriodDates('Monthly', '2026-02', TODAY), {
      periodLabel: '2026-02',
      effectiveFrom: '2026-02-01',
      effectiveTo: '2026-02-28',
    });
    assert.deepEqual(syncPeriodDates('Monthly', '2024-02', TODAY), {
      periodLabel: '2024-02',
      effectiveFrom: '2024-02-01',
      effectiveTo: '2024-02-29',
    });
    assert.deepEqual(syncPeriodDates('Daily', '2026-12-23', TODAY), {
      periodLabel: '2026-12-23',
      effectiveFrom: '2026-12-23',
      effectiveTo: '2026-12-23',
    });
  });

  await test('18. Invalid ISO date, reversed effective range, empty branch & decimal validation', () => {
    assert.equal(isValidIsoDate('2026-02-30'), false);
    assert.equal(isValidIsoDate('2026-12-23'), true);
    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: 'alpha-b1',
        periodType: 'Daily',
        periodLabel: '2026-02-30',
        targetAmount: 100,
        isNew: true,
      }).ok,
      false
    );
    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: 'alpha-b1',
        periodType: 'Monthly',
        periodLabel: '2026-12',
        effectiveFrom: '2026-12-20',
        effectiveTo: '2026-12-10',
        targetAmount: 100,
        isNew: true,
      }).ok,
      false
    );
    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: '',
        periodType: 'Monthly',
        periodLabel: '2026-12',
        targetAmount: 100,
        isNew: true,
      }).ok,
      false
    );
    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: 'alpha-b1',
        periodType: 'Monthly',
        periodLabel: '2026-12',
        targetAmount: 1234.56,
        isNew: true,
      }).ok,
      true
    );
  });

  await test('19. Negative achievement clamped to zero & quotation inclusion toggle', () => {
    const t = {
      id: 'calc-1',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 1000,
      confirmedOrdersValue: -500,
      invoicedValue: 200,
      collectedPaymentsValue: 150,
      quotationsValue: 300,
      history: [],
    };
    assert.equal(computeTargetAchieved(t, { basis: 'confirmed_orders', includeQuotations: false }), 0);
    assert.equal(computeTargetAchieved(t, { basis: 'invoiced_value', includeQuotations: false }), 200);
    assert.equal(computeTargetAchieved(t, { basis: 'invoiced_value', includeQuotations: true }), 500);
    assert.equal(computeTargetAchieved(t, { basis: 'collected_payments', includeQuotations: false }), 150);
  });

  await test('20. Non-overlapping summary matches Web gross subtotals + leaf total', () => {
    const list = [
      { id: 'e1', entityType: 'employee', entityId: exec.id, entityName: 'A', reportingManagerId: manager.id, periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b1', status: 'Approved', targetAmount: 100, confirmedOrdersValue: 40, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'e2', entityType: 'employee', entityId: exec2.id, entityName: 'B', reportingManagerId: manager.id, periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b1', status: 'Approved', targetAmount: 200, confirmedOrdersValue: 80, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'm1', entityType: 'direct_reports', entityId: manager.id, entityName: 'Team', periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b1', status: 'Approved', targetAmount: 400, confirmedOrdersValue: 120, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
    ];
    const sum = computeNonOverlappingTargetSummary(
      list,
      { basis: 'confirmed_orders', includeQuotations: false },
      'Monthly',
      { [exec.id]: manager.id, [exec2.id]: manager.id },
      '2026-12-23'
    );
    assert.equal(sum.totalTarget, 400);
    assert.equal(sum.totalAchieved, 120);
    assert.equal(sum.employeeTotalTarget, 300); // Web gross subtotal
    assert.equal(sum.directReportsTotalTarget, 400);
  });

  // --- ACHIEVEMENT TRANSACTIONS ---
  await test('21. Draft, Pending, Rejected, Closed & ineffective targets NOT credited', () => {
    const statuses = ['Draft', 'Pending Approval', 'Rejected', 'Closed'];
    const base = {
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 500000,
      confirmedOrdersValue: 1000,
      invoicedValue: 1000,
      collectedPaymentsValue: 1000,
      quotationsValue: 0,
      history: [],
    };
    const targets = [
      ...statuses.map((st) => ({ ...base, id: `st-${st}`, status: st })),
      { ...base, id: 'st-future', status: 'Approved', effectiveFrom: '2026-12-28', effectiveTo: '2026-12-31' },
      { ...base, id: 'st-expired', status: 'Approved', effectiveFrom: '2026-12-01', effectiveTo: '2026-12-10' },
      { ...base, id: 'st-ok', status: 'Approved', effectiveFrom: '2026-12-01', effectiveTo: '2026-12-31' },
    ];
    const order = {
      id: 'ord-st-1',
      orderNumber: 'SO-ST-1',
      ownerId: exec.id,
      reportingManagerId: manager.id,
      grandTotal: 5000,
      confirmedDate: '2026-12-23',
    };
    const afterCredit = creditTargetsForConfirmedOrder(targets, order, 'Confirmed');
    for (const t of afterCredit) {
      if (t.id === 'st-ok') {
        assert.equal(t.confirmedOrdersValue, 6000);
      } else {
        assert.equal(t.confirmedOrdersValue, 1000, `${t.id} should NOT be credited`);
      }
    }

    // Reversal idempotency + Approved-only check
    const afterRev = reverseTargetsForCancelledOrder(afterCredit, order, '2026-12-23');
    assert.equal(afterRev.find((t) => t.id === 'st-ok').confirmedOrdersValue, 1000);
    const afterRevDup = reverseTargetsForCancelledOrder(afterRev, order, '2026-12-23');
    assert.equal(afterRevDup.find((t) => t.id === 'st-ok').confirmedOrdersValue, 1000);

    // Invoice delta idempotency
    const afterInv1 = applyTargetTransactionDelta({
      targets,
      eventKey: 'inv:inv-1',
      ownerId: exec.id,
      milestoneDate: '2026-12-23',
      invoicedDelta: 7500,
      note: 'Invoiced INV-1',
    });
    assert.equal(afterInv1.find((t) => t.id === 'st-ok').invoicedValue, 8500);
    assert.equal(afterInv1.find((t) => t.id === 'st-Draft').invoicedValue, 1000);
    const afterInvDup = applyTargetTransactionDelta({
      targets: afterInv1,
      eventKey: 'inv:inv-1',
      ownerId: exec.id,
      milestoneDate: '2026-12-23',
      invoicedDelta: 7500,
      note: 'Invoiced INV-1',
    });
    assert.equal(afterInvDup.find((t) => t.id === 'st-ok').invoicedValue, 8500);
  });

  await test('22. createInvoiceFromOrder updates invoicedValue on Approved target only once', async () => {
    memStorage.clear();
    await useSalesStore.getState().hydrateForTenant('alpha');
    const beforeTgt = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    const confirmedOrder = useSalesStore.getState().orders.find(
      (o) =>
        o.ownerId === exec.id &&
        !o.invoicedId &&
        ['Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Completed'].includes(o.status)
    );
    assert.ok(confirmedOrder, 'Expected a confirmed un-invoiced order in seed data');
    const invoiceAdmin = {
      ...manager,
      id: 'alpha-u-inv-admin',
      roleCategory: 'company_admin',
      permissions: {
        ...manager.permissions,
        modules: {
          ...manager.permissions.modules,
          sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
          invoices: { actions: ['view', 'create'], scope: 'company' },
        },
      },
    };
    const invCtx = {
      actor: invoiceAdmin,
      tenant: TENANT_CONFIGS.alpha,
      customers: INITIAL_CUSTOMERS,
      directReportIds,
      employees: [...DEMO_USERS, invoiceAdmin],
    };
    const r1 = useSalesStore.getState().createInvoiceFromOrder(confirmedOrder.id, invCtx);
    assert.equal(r1.ok, true);
    const afterTgt = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    assert.equal(afterTgt.invoicedValue, beforeTgt.invoicedValue + confirmedOrder.grandTotal);
    // Calling again rejects duplicate invoice and does NOT double-credit
    const r2 = useSalesStore.getState().createInvoiceFromOrder(confirmedOrder.id, invCtx);
    assert.equal(r2.ok, false);
    const afterDup = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    assert.equal(afterDup.invoicedValue, afterTgt.invoicedValue);
  });

  // --- SCOPE & COMPARISON ---
  await test('23. filterScopedSalesTargets & Comparison eligibility / tie-breaker', () => {
    const targets = [
      { id: 'c1', entityType: 'employee', entityId: exec.id, entityName: 'A', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', targetAmount: 1000, confirmedOrdersValue: 500, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'c2', entityType: 'employee', entityId: exec2.id, entityName: 'B', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', targetAmount: 2000, confirmedOrdersValue: 1000, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'c3', entityType: 'employee', entityId: otherEmp.id, entityName: 'Other', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', targetAmount: 1000, confirmedOrdersValue: 900, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'c4', entityType: 'direct_reports', entityId: manager.id, entityName: 'Team', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Draft', targetAmount: 3000, confirmedOrdersValue: 1500, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
    ];
    const smScoped = filterScopedSalesTargets({ targets, user: manager, scope: 'direct_reports', directReportIds });
    assert.deepEqual(smScoped.map((t) => t.id), ['c1', 'c2', 'c4']);
    const seScoped = filterScopedSalesTargets({ targets, user: exec, scope: 'own', directReportIds: [] });
    assert.deepEqual(seScoped.map((t) => t.id), ['c1']);
    const compRows = smScoped
      .filter((t) => t.periodType === 'Monthly' && isTargetCurrentlyEffective(t, TODAY))
      .map((t) => {
        const achieved = computeTargetAchieved(t, { basis: 'confirmed_orders', includeQuotations: false });
        return { id: t.id, achieved, pct: Math.round((achieved / t.targetAmount) * 100) };
      })
      .sort((a, b) => b.pct - a.pct || b.achieved - a.achieved);
    // Both 50%; tie-breaker puts c2 (achieved 1000) before c1 (achieved 500); Draft c4 excluded
    assert.deepEqual(compRows.map((r) => r.id), ['c2', 'c1']);
  });

  await test('24. Comparison includes approved direct_reports targets and excludes Rejected/Closed', () => {
    const targets = [
      { id: 'd1', entityType: 'direct_reports', entityId: manager.id, entityName: 'Team', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', targetAmount: 1000, confirmedOrdersValue: 700, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'd2', entityType: 'employee', entityId: exec.id, entityName: 'Rejected Rep', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Rejected', targetAmount: 1000, confirmedOrdersValue: 900, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'd3', entityType: 'employee', entityId: exec2.id, entityName: 'Expired Rep', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', effectiveTo: '2025-01-01', targetAmount: 1000, confirmedOrdersValue: 900, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
    ];
    const eligible = targets.filter((t) => t.periodType === 'Monthly' && isTargetCurrentlyEffective(t, TODAY));
    assert.deepEqual(eligible.map((t) => t.id), ['d1']);
  });

  await test('25. Screen source parity checks (Rejected tone/filter, Monthly default, no alpha-b1 fallback, Details always visible)', () => {
    const screenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesTargetsScreen.tsx'), 'utf8');
    const pillSrc = fs.readFileSync(path.join(SRC_ROOT, 'components/ui/StatusPill.tsx'), 'utf8');
    assert.equal(screenSrc.includes("'alpha-b1'"), false, 'No hardcoded alpha-b1 branch fallback');
    assert.equal(screenSrc.includes("'Rejected'"), true, 'Rejected status filter present');
    assert.equal(screenSrc.includes("useState<'Monthly' | 'Daily' | 'Yearly' | 'All'>('Monthly')"), true, 'Default period is Monthly');
    assert.equal(screenSrc.includes('mapStatusToTone(effStatus)'), true, 'Uses mapStatusToTone for status colors');
    assert.equal(pillSrc.includes("'rejected'"), true, 'mapStatusToTone maps Rejected to danger');
    assert.equal(screenSrc.includes('label="Details"'), true, 'Details button always rendered');
    assert.equal(screenSrc.includes("t.history && t.history.length > 0 ?"), false, 'Details not hidden when history empty');
  });

  await test('26. Existing phase1.test.ts regression suite passes', () => {
    const { runPhase1Tests } = require(path.join(SRC_ROOT, 'services/__tests__/phase1.test.ts'));
    const res = runPhase1Tests();
    assert.ok(res && res.passed >= 28, `Expected >=28 phase1 assertions, got ${res?.passed}`);
  });

  // --- FINAL REMAINING FIXES REGRESSION TESTS ---
  await test('27. Fix 1: Approval metadata cleared on revision while preserved in auditHistory', async () => {
    memStorage.clear();
    await useSalesStore.getState().hydrateForTenant('alpha');
    const refNow = new Date();
    const futDate = new Date(Date.UTC(refNow.getUTCFullYear(), refNow.getUTCMonth() + 3, 1));
    const futYear = futDate.getUTCFullYear();
    const futMonth = String(futDate.getUTCMonth() + 1).padStart(2, '0');
    const futLastDay = String(new Date(Date.UTC(futYear, futDate.getUTCMonth() + 1, 0)).getUTCDate()).padStart(2, '0');
    const approvedTgt = {
      id: 'tgt-fix1-approved',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: `${futYear}-${futMonth}`,
      effectiveFrom: `${futYear}-${futMonth}-01`,
      effectiveTo: `${futYear}-${futMonth}-${futLastDay}`,
      branchId: 'alpha-b1',
      reportingManagerId: manager.id,
      status: 'Approved',
      approvedBy: 'Rohan Kulkarni',
      approvedAt: '2026-12-20 10:30',
      targetAmount: 800000,
      confirmedOrdersValue: 0,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      auditHistory: [],
      history: [],
    };
    useSalesStore.setState((s) => ({ targets: [approvedTgt, ...s.targets] }));
    const res = useSalesStore.getState().upsertTarget(
      { ...approvedTgt, targetAmount: 950000 },
      false,
      { actor: manager, tenant: alphaTenant, employees: allEmps, reason: 'Q1 uplift' }
    );
    assert.equal(res.ok, true);
    assert.equal(res.data.status, 'Pending Approval');
    assert.equal(res.data.approvedBy, undefined, 'Current approvedBy must be cleared');
    assert.equal(res.data.approvedAt, undefined, 'Current approvedAt must be cleared');
    const preserved = res.data.auditHistory.find((a) => a.action === 'Approved' && a.by === 'Rohan Kulkarni');
    assert.ok(preserved, 'Previous approval must be preserved in auditHistory');
    assert.equal(preserved.at, '2026-12-20 10:30');
    assert.equal(res.data.auditHistory[0].action, 'Revised');
  });

  await test('28. Fix 2: Previously credited order reverses even after target moves to Pending Approval (idempotent)', () => {
    const base = {
      id: 'tgt-fix2',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2026-12',
      effectiveFrom: '2026-12-01',
      effectiveTo: '2026-12-31',
      branchId: 'alpha-b1',
      status: 'Approved',
      targetAmount: 1000000,
      confirmedOrdersValue: 0,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    };
    const order = {
      id: 'so-fix2',
      orderNumber: 'SO-FIX2-101',
      ownerId: exec.id,
      reportingManagerId: manager.id,
      grandTotal: 45000,
      confirmedDate: '2026-12-23',
    };
    const credited = creditTargetsForConfirmedOrder([base], order, 'Confirmed');
    assert.equal(credited[0].confirmedOrdersValue, 45000);
    // Target is revised and becomes Pending Approval after order confirmation
    const pendingAfterRevision = [{ ...credited[0], status: 'Pending Approval' }];
    // Cross-tenant reversal must be rejected
    const crossTenant = reverseTargetsForCancelledOrder(pendingAfterRevision, order, '2026-12-24', {
      activeTenantId: 'beta',
      orderTenantId: 'alpha',
    });
    assert.equal(crossTenant[0].confirmedOrdersValue, 45000);
    // Same-tenant reversal MUST succeed once
    const reversed = reverseTargetsForCancelledOrder(pendingAfterRevision, order, '2026-12-24', {
      activeTenantId: 'alpha',
      orderTenantId: 'alpha',
    });
    assert.equal(reversed[0].confirmedOrdersValue, 0);
    assert.ok(reversed[0].reversedOrderIds.includes('so-fix2'));
    assert.ok(reversed[0].appliedEventKeys.includes('order:cancel:so-fix2'));
    assert.ok(reversed[0].appliedOrderIds.includes('so-fix2'));
    // Repeated cancellation is idempotent
    const reversedDup = reverseTargetsForCancelledOrder(reversed, order, '2026-12-25', {
      activeTenantId: 'alpha',
      orderTenantId: 'alpha',
    });
    assert.equal(reversedDup[0].confirmedOrdersValue, 0);
    assert.equal(reversedDup[0].history.length, reversed[0].history.length);
    // Uncredited order never modifies target or creates negative contribution
    const uncredited = reverseTargetsForCancelledOrder(
      pendingAfterRevision,
      { ...order, id: 'so-never', orderNumber: 'SO-NEVER', grandTotal: 9999 },
      '2026-12-24'
    );
    assert.equal(uncredited[0].confirmedOrdersValue, 45000);
    assert.equal(uncredited[0].history.length, pendingAfterRevision[0].history.length);
  });

  await test('29. Fix 2: New credit still blocked on Pending Approval target', () => {
    const pendingTgt = {
      id: 'tgt-fix2-pending',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      status: 'Pending Approval',
      targetAmount: 1000000,
      confirmedOrdersValue: 10000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    };
    const res = creditTargetsForConfirmedOrder([pendingTgt], {
      id: 'so-no-credit',
      orderNumber: 'SO-NO-1',
      ownerId: exec.id,
      reportingManagerId: manager.id,
      grandTotal: 25000,
      confirmedDate: '2026-12-23',
    });
    assert.equal(res[0].confirmedOrdersValue, 10000);
  });

  await test('30. Fix 3: Editing into another active target period is rejected; valid edit succeeds', async () => {
    memStorage.clear();
    await useSalesStore.getState().hydrateForTenant('alpha');
    const janTgt = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-fix3-jan',
        entityType: 'employee',
        entityId: exec.id,
        entityName: exec.name,
        periodType: 'Monthly',
        periodLabel: '2027-02',
        effectiveFrom: '2027-02-01',
        effectiveTo: '2027-02-28',
        branchId: 'alpha-b1',
        targetAmount: 500000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, employees: allEmps }
    );
    assert.equal(janTgt.ok, true);
    // Try editing tgt-fix3-jan into MONTH (where tgt-1 already exists for exec)
    const collide = useSalesStore.getState().upsertTarget(
      {
        ...janTgt.data,
        periodLabel: MONTH,
        effectiveFrom: `${MONTH}-01`,
        effectiveTo: `${MONTH}-28`,
      },
      false,
      { actor: manager, tenant: alphaTenant, employees: allEmps, reason: 'Move month' }
    );
    assert.equal(collide.ok, false);
    assert.match(collide.error ?? '', /already exists/i);
    // Valid edit staying on 2027-02 succeeds (self excluded)
    const valid = useSalesStore.getState().upsertTarget(
      { ...janTgt.data, targetAmount: 650000 },
      false,
      { actor: manager, tenant: alphaTenant, employees: allEmps, reason: 'Budget update' }
    );
    assert.equal(valid.ok, true);
    assert.equal(valid.data.targetAmount, 650000);
  });

  await test('31. Fix 4: Duplicate target ID on creation rejected without overwriting', () => {
    const before = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    const dupId = useSalesStore.getState().upsertTarget(
      {
        ...before,
        id: 'tgt-1',
        periodLabel: '2027-09',
        effectiveFrom: '2027-09-01',
        effectiveTo: '2027-09-30',
        targetAmount: 123456,
      },
      true,
      { actor: manager, tenant: alphaTenant, employees: allEmps }
    );
    assert.equal(dupId.ok, false);
    assert.match(dupId.error ?? '', /ID/i);
    const after = useSalesStore.getState().targets.find((t) => t.id === 'tgt-1');
    assert.equal(after.targetAmount, before.targetAmount);
  });

  await test('32. Fix 5: Missing employees dir, unknown owner, inactive owner & cross-tenant owner rejected', () => {
    const baseTgt = {
      id: 'tgt-fix5-new',
      entityType: 'employee',
      entityId: exec.id,
      entityName: exec.name,
      periodType: 'Monthly',
      periodLabel: '2027-05',
      effectiveFrom: '2027-05-01',
      effectiveTo: '2027-05-31',
      branchId: 'alpha-b1',
      targetAmount: 400000,
      confirmedOrdersValue: 0,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    };
    // Omitted employees directory
    assert.equal(
      useSalesStore.getState().upsertTarget(baseTgt, true, { actor: manager, tenant: alphaTenant }).ok,
      false
    );
    // Unknown owner
    assert.equal(
      useSalesStore.getState().upsertTarget(
        { ...baseTgt, entityId: 'ghost-emp' },
        true,
        { actor: manager, tenant: alphaTenant, employees: allEmps }
      ).ok,
      false
    );
    // Inactive employee owner
    const inactiveExec = { ...exec, id: 'alpha-u-inactive', status: 'inactive' };
    assert.equal(
      useSalesStore.getState().upsertTarget(
        { ...baseTgt, entityId: inactiveExec.id },
        true,
        { actor: manager, tenant: alphaTenant, employees: [...allEmps, inactiveExec] }
      ).ok,
      false
    );
    // Cross-tenant employee owner
    const betaExec = { ...exec, id: 'beta-u-se', tenantId: 'beta', reportingManagerId: manager.id };
    assert.equal(
      useSalesStore.getState().upsertTarget(
        { ...baseTgt, entityId: betaExec.id },
        true,
        { actor: manager, tenant: alphaTenant, employees: [...allEmps, betaExec] }
      ).ok,
      false
    );
  });

  await test('33. Tenant currency formatting matches Web (INR en-IN, EUR de-DE, USD en-US, 0 decimals)', () => {
    const inr = formatTenantCurrency({ currency: 'INR', currencySymbol: '₹' }, 1234567.6);
    assert.equal(inr, '₹12,34,568');
    const inrNeg = formatTenantCurrency({ currency: 'INR', currencySymbol: '₹' }, -500);
    assert.equal(inrNeg, '-₹500');

    const eur = formatTenantCurrency({ currency: 'EUR', currencySymbol: '€' }, 123456.4);
    const expectedEur = new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(123456);
    assert.equal(eur, expectedEur);

    const usd = formatTenantCurrency({ currency: 'USD', currencySymbol: '$' }, 98765);
    const expectedUsd = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    }).format(98765);
    assert.equal(usd, expectedUsd);
  });

  await test('34. Option B: Stores filter, Target Level, and dynamic store selection enabled in UI', () => {
    const screenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesTargetsScreen.tsx'), 'utf8');
    assert.equal(screenSrc.includes("(['all', 'employee', 'direct_reports', 'store'] as const)"), true);
    assert.equal(screenSrc.includes(": 'Stores'"), true);
    assert.equal(screenSrc.includes("type SupportedEntityType = 'employee' | 'direct_reports' | 'store';"), true);
    assert.equal(screenSrc.includes("eligibleStores.length > 0 || editingTarget?.entityType === 'store'"), true);
    assert.equal(screenSrc.includes('userStoreId: user?.storeId'), true);
    assert.equal(screenSrc.includes('buildStoreMap(employees)'), true);
  });

  await test('35. Option B: Dynamic store target creation, active-only, branch-scope, cross-tenant, and duplicate checks', async () => {
    memStorage.clear();
    await useSalesStore.getState().hydrateForTenant('alpha');
    const stores = useSalesStore.getState().stores;
    assert.ok(stores.some((s) => s.id === 'alpha-st1'), 'Alpha seed store alpha-st1 loaded');
    assert.ok(stores.some((s) => s.id === 'alpha-st2'), 'Alpha seed store alpha-st2 loaded');

    const inactiveStore = {
      ...stores[0],
      id: 'alpha-st-inactive',
      code: 'STR-BLR-99',
      name: 'Closed Counter',
      branchId: 'alpha-b1',
      status: 'inactive',
    };
    const betaStore = {
      ...stores[0],
      id: 'beta-st1',
      tenantId: 'beta',
      code: 'STR-NYC-01',
      name: 'SoHo Counter',
      branchId: 'beta-b1',
      status: 'active',
    };
    const testStores = [...stores, inactiveStore, betaStore];

    // Inactive store rejected
    assert.equal(
      useSalesStore.getState().upsertTarget(
        {
          id: 'tgt-st-inactive',
          entityType: 'store',
          entityId: inactiveStore.id,
          entityName: inactiveStore.name,
          periodType: 'Monthly',
          periodLabel: '2027-06',
          effectiveFrom: '2027-06-01',
          effectiveTo: '2027-06-30',
          branchId: 'alpha-b1',
          targetAmount: 200000,
          confirmedOrdersValue: 0,
          invoicedValue: 0,
          collectedPaymentsValue: 0,
          quotationsValue: 0,
          history: [],
        },
        true,
        { actor: manager, tenant: alphaTenant, employees: allEmps, stores: testStores }
      ).ok,
      false
    );

    // Cross-tenant store rejected
    assert.equal(
      useSalesStore.getState().upsertTarget(
        {
          id: 'tgt-st-xtenant',
          entityType: 'store',
          entityId: betaStore.id,
          entityName: betaStore.name,
          periodType: 'Monthly',
          periodLabel: '2027-06',
          effectiveFrom: '2027-06-01',
          effectiveTo: '2027-06-30',
          branchId: 'beta-b1',
          targetAmount: 200000,
          confirmedOrdersValue: 0,
          invoicedValue: 0,
          collectedPaymentsValue: 0,
          quotationsValue: 0,
          history: [],
        },
        true,
        { actor: manager, tenant: alphaTenant, employees: allEmps, stores: testStores }
      ).ok,
      false
    );

    // Out-of-branch store (alpha-st2 on alpha-b2) rejected for Bengaluru manager (alpha-b1)
    assert.equal(
      useSalesStore.getState().upsertTarget(
        {
          id: 'tgt-st-branch',
          entityType: 'store',
          entityId: 'alpha-st2',
          entityName: 'Banjara Trade Counter',
          periodType: 'Monthly',
          periodLabel: '2027-06',
          effectiveFrom: '2027-06-01',
          effectiveTo: '2027-06-30',
          branchId: 'alpha-b2',
          targetAmount: 200000,
          confirmedOrdersValue: 0,
          invoicedValue: 0,
          collectedPaymentsValue: 0,
          quotationsValue: 0,
          history: [],
        },
        true,
        { actor: manager, tenant: alphaTenant, employees: allEmps, stores: testStores }
      ).ok,
      false
    );

    // Valid active in-branch store target creates as Pending Approval
    const created = useSalesStore.getState().upsertTarget(
      {
        id: 'tgt-st-valid',
        entityType: 'store',
        entityId: 'alpha-st1',
        entityName: 'Indiranagar Flagship Counter',
        periodType: 'Monthly',
        periodLabel: '2027-06',
        effectiveFrom: '2027-06-01',
        effectiveTo: '2027-06-30',
        branchId: 'alpha-b1',
        targetAmount: 750000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
      true,
      { actor: manager, tenant: alphaTenant, employees: allEmps, stores: testStores }
    );
    assert.equal(created.ok, true);
    assert.equal(created.data.status, 'Pending Approval');
    assert.equal(created.data.storeId, 'alpha-st1');

    // Duplicate store target for same period rejected
    assert.equal(
      useSalesStore.getState().upsertTarget(
        { ...created.data, id: 'tgt-st-dup' },
        true,
        { actor: manager, tenant: alphaTenant, employees: allEmps, stores: testStores }
      ).ok,
      false
    );
  });

  await test('36. Option B: Store A vs Store B target visibility & Sales Manager branch visibility', () => {
    const storeTargets = [
      { id: 'st-a', entityType: 'store', entityId: 'alpha-st1', storeId: 'alpha-st1', entityName: 'Store A', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b1', status: 'Approved', targetAmount: 500000, confirmedOrdersValue: 0, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'st-b', entityType: 'store', entityId: 'alpha-st2', storeId: 'alpha-st2', entityName: 'Store B', periodType: 'Monthly', periodLabel: MONTH, branchId: 'alpha-b2', status: 'Approved', targetAmount: 400000, confirmedOrdersValue: 0, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
    ];
    const execA = filterScopedSalesTargets({
      targets: storeTargets,
      user: { id: 'alpha-u-se', roleCategory: 'field_sales_executive', branchId: 'alpha-b1' },
      scope: 'own',
      directReportIds: [],
      userStoreId: 'alpha-st1',
    });
    assert.deepEqual(execA.map((t) => t.id), ['st-a']);

    const execB = filterScopedSalesTargets({
      targets: storeTargets,
      user: { id: 'alpha-u-other', roleCategory: 'field_sales_executive', branchId: 'alpha-b2' },
      scope: 'own',
      directReportIds: [],
      userStoreId: 'alpha-st2',
    });
    assert.deepEqual(execB.map((t) => t.id), ['st-b']);

    const execNone = filterScopedSalesTargets({
      targets: storeTargets,
      user: { id: 'alpha-u-unassigned', roleCategory: 'field_sales_executive', branchId: 'alpha-b1' },
      scope: 'own',
      directReportIds: [],
      userStoreId: undefined,
    });
    assert.deepEqual(execNone.map((t) => t.id), []);

    const mgrB1 = filterScopedSalesTargets({
      targets: storeTargets,
      user: manager,
      scope: 'direct_reports',
      directReportIds,
    });
    assert.deepEqual(mgrB1.map((t) => t.id), ['st-a']);
  });

  await test('37. Option B: Store order credit, invoice delta, reversal idempotency & non-overlapping KPI', () => {
    const storeTargets = [
      { id: 'st-a', entityType: 'store', entityId: 'alpha-st1', storeId: 'alpha-st1', entityName: 'Store A', periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b1', status: 'Approved', targetAmount: 500000, confirmedOrdersValue: 0, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'st-b', entityType: 'store', entityId: 'alpha-st2', storeId: 'alpha-st2', entityName: 'Store B', periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b2', status: 'Approved', targetAmount: 400000, confirmedOrdersValue: 0, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
      { id: 'emp-a', entityType: 'employee', entityId: exec.id, storeId: 'alpha-st1', entityName: exec.name, periodType: 'Monthly', periodLabel: '2026-12', branchId: 'alpha-b1', status: 'Approved', targetAmount: 200000, confirmedOrdersValue: 0, invoicedValue: 0, collectedPaymentsValue: 0, quotationsValue: 0, history: [] },
    ];
    const order = {
      id: 'so-st-1',
      orderNumber: 'SO-ST-100',
      ownerId: exec.id,
      storeId: 'alpha-st1',
      grandTotal: 60000,
      confirmedDate: '2026-12-24',
    };
    const credited = creditTargetsForConfirmedOrder(storeTargets, order, 'Confirmed');
    assert.equal(credited.find((t) => t.id === 'st-a').confirmedOrdersValue, 60000);
    assert.equal(credited.find((t) => t.id === 'st-b').confirmedOrdersValue, 0);
    assert.equal(credited.find((t) => t.id === 'emp-a').confirmedOrdersValue, 60000);

    // Cancel reverses Store A once; Store B untouched
    const reversed = reverseTargetsForCancelledOrder(credited, order, '2026-12-24');
    assert.equal(reversed.find((t) => t.id === 'st-a').confirmedOrdersValue, 0);
    assert.equal(reversed.find((t) => t.id === 'st-b').confirmedOrdersValue, 0);
    const reversedDup = reverseTargetsForCancelledOrder(reversed, order, '2026-12-25');
    assert.equal(reversedDup.find((t) => t.id === 'st-a').confirmedOrdersValue, 0);

    // Non-overlapping rollup excludes emp-a covered by active Store A target
    const rollup = computeNonOverlappingTargetSummary(
      storeTargets,
      { basis: 'confirmed_orders', includeQuotations: false },
      'Monthly',
      {},
      '2026-12-24',
      { [exec.id]: 'alpha-st1' }
    );
    assert.equal(rollup.totalTarget, 900000); // st-a (500k) + st-b (400k); emp-a (200k) not double-counted
    assert.equal(rollup.storeTotalTarget, 900000);
    assert.equal(rollup.employeeTotalTarget, 200000);
  });

  await test('38. Option B: upsertStore RBAC & duplicate code enforcement + legacy hydration keeps seed stores', async () => {
    memStorage.clear();
    await mockAsyncStorage.setItem('resonira-mobile-sales-v2:alpha', JSON.stringify({ tenantId: 'alpha', targets: [] }));
    await useSalesStore.getState().hydrateForTenant('alpha');
    assert.ok(useSalesStore.getState().stores.length >= 2, 'Legacy payload without stores keeps seed stores');

    const newStore = {
      id: 'alpha-st-new',
      name: 'Koramangala Outlet',
      code: 'STR-BLR-01', // duplicate code
      branchId: 'alpha-b1',
      branchName: 'Bengaluru HQ',
      managerName: 'Divya Sharma',
      address: 'Koramangala',
      workingHours: '10:00 – 21:00',
      staffCount: 4,
      status: 'active',
    };
    // SE cannot manage stores
    assert.equal(useSalesStore.getState().upsertStore(newStore, true, { actor: exec, tenant: alphaTenant }).ok, false);
    // Admin rejected on duplicate code
    const adminActor = { ...manager, roleCategory: 'company_super_admin' };
    assert.equal(useSalesStore.getState().upsertStore(newStore, true, { actor: adminActor, tenant: alphaTenant }).ok, false);
    // Admin succeeds with unique code
    const ok = useSalesStore.getState().upsertStore({ ...newStore, code: 'STR-BLR-03' }, true, { actor: adminActor, tenant: alphaTenant });
    assert.equal(ok.ok, true);
    assert.equal(ok.data.tenantId, 'alpha');
  });

  await test('39. Yearly period support: syncPeriodDates, validation, duplicate, rollup, credit', () => {
    assert.equal(isValidIsoYear('2026'), true);
    assert.equal(isValidIsoYear('2028'), true);
    assert.equal(isValidIsoYear('26'), false);
    assert.equal(isValidIsoYear('1800'), false);

    assert.deepEqual(syncPeriodDates('Yearly', '2026', TODAY), {
      periodLabel: '2026',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
    });
    assert.deepEqual(syncPeriodDates('Yearly', '2028', TODAY), {
      periodLabel: '2028',
      effectiveFrom: '2028-01-01',
      effectiveTo: '2028-12-31',
    });

    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: 'alpha-b1',
        periodType: 'Yearly',
        periodLabel: '2026',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        targetAmount: 1000000,
        isNew: true,
      }).ok,
      true
    );
    assert.equal(
      validateTargetInput({
        entityType: 'employee',
        entityId: exec.id,
        branchId: 'alpha-b1',
        periodType: 'Yearly',
        periodLabel: '2026-12',
        targetAmount: 1000000,
        isNew: true,
      }).ok,
      false
    );

    const yrList = [
      {
        id: 'yr-e1',
        entityType: 'employee',
        entityId: exec.id,
        entityName: 'Siddharth Nair',
        reportingManagerId: manager.id,
        periodType: 'Yearly',
        periodLabel: '2026',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        branchId: 'alpha-b1',
        status: 'Approved',
        targetAmount: 1200000,
        confirmedOrdersValue: 0,
        invoicedValue: 0,
        collectedPaymentsValue: 0,
        quotationsValue: 0,
        history: [],
      },
    ];
    assert.ok(
      findDuplicateActiveTarget(
        yrList,
        { entityType: 'employee', entityId: exec.id, periodType: 'Yearly', periodLabel: '2026' },
        undefined,
        '2026-06-15'
      )
    );
    const yrCredited = creditTargetsForConfirmedOrder(
      yrList,
      {
        id: 'ord-yr-1',
        orderNumber: 'SO-YR-1',
        ownerId: exec.id,
        reportingManagerId: manager.id,
        grandTotal: 250000,
        confirmedDate: '2026-06-15',
      },
      'Confirmed'
    );
    assert.equal(yrCredited[0].confirmedOrdersValue, 250000);
    const yrSum = computeNonOverlappingTargetSummary(
      yrCredited,
      { basis: 'confirmed_orders', includeQuotations: false },
      'Yearly',
      {},
      '2026-06-15'
    );
    assert.equal(yrSum.totalTarget, 1200000);
    assert.equal(yrSum.totalAchieved, 250000);

    const yrInv = applyTargetTransactionDelta({
      targets: yrCredited,
      eventKey: 'inv:yr-1',
      ownerId: exec.id,
      milestoneDate: '2026-06-20',
      invoicedDelta: 100000,
      note: 'Invoiced INV-YR-1',
    });
    assert.equal(yrInv[0].invoicedValue, 100000);
  });

  await test('40. Period and owner display formatters match Web without mutating raw values', () => {
    assert.equal(formatTargetPeriodLabel('Daily', '2026-12-10'), '10 Dec 2026');
    assert.equal(formatTargetPeriodLabel('Monthly', '2026-12'), 'Dec 2026');
    assert.equal(formatTargetPeriodLabel('Yearly', '2026'), '2026');
    assert.equal(formatTargetOwnerName('Vikram Deshmukh — Direct Reports'), 'Vikram Deshmukh');
    assert.equal(formatTargetOwnerName('Direct Reports — Vikram Deshmukh'), 'Vikram Deshmukh');
    assert.equal(formatTargetOwnerName('Siddharth Nair'), 'Siddharth Nair');
  });

  await test('41. Static wiring checks: My Target, Performance Comparison, Yearly, tenant reset, Store alignment', () => {
    const screenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesTargetsScreen.tsx'), 'utf8');
    assert.equal(screenSrc.includes("tab === 'my_target'"), true, 'My Target tab rendered');
    assert.equal(screenSrc.includes('myTargetChartRows'), true, 'My Target chart data wired');
    assert.equal(screenSrc.includes('Performance Comparison'), true, 'Comparison tab renamed to Performance Comparison');
    assert.equal(screenSrc.includes('Team Comparison'), false, 'Old Team Comparison label removed');
    assert.equal(screenSrc.includes("(['Monthly', 'Daily', 'Yearly', 'All'] as const)"), true, 'Yearly added to period filter');
    assert.equal(screenSrc.includes("(['Monthly', 'Daily', 'Yearly'] as TargetPeriod[])"), true, 'Yearly added to Comparison and Editor');
    assert.equal(
      screenSrc.includes('prevTenantIdRef') &&
        screenSrc.includes("setQuery('')") &&
        screenSrc.includes("setPeriodFilter('Monthly')") &&
        screenSrc.includes("setStatusFilter('All')") &&
        screenSrc.includes('setEditorOpen(false)') &&
        screenSrc.includes('setDetailsTarget(null)') &&
        screenSrc.includes('setReassignTarget(null)'),
      true,
      'Tenant-switch reset effect clears all local UI state'
    );
    assert.equal(
      screenSrc.includes("targetScope !== 'direct_reports' ? ['store' as const] : []"),
      true,
      'Store hidden in direct_reports Performance Comparison'
    );
    assert.equal(
      screenSrc.includes("eligibleStores.length > 0 || editingTarget?.entityType === 'store'"),
      true,
      'Store hidden in Create modal when no eligible stores exist'
    );
  });

  await test('42. Phase 4 UI parity & Siddharth Nair seed data parity (₹12L / ₹9.45L / 79%)', async () => {
    const screenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/sales/SalesTargetsScreen.tsx'), 'utf8');
    assert.equal(screenSrc.includes("{tab === 'targets' ? (\n            <Card style={{ gap: 10 }}>"), true, 'Achievement Basis card hidden on My Target tab');
    assert.equal(screenSrc.includes("{targetScope !== 'own' ? (\n                <>\n                  <Text style={styles.filterGroupLabel}>Entity Scope</Text>"), true, 'Entity Scope hidden for own scope on Performance Comparison');

    // Fresh alpha seed hydration for Siddharth Nair (alpha-u-se, own scope)
    memStorage.clear();
    await useSalesStore.getState().hydrateForTenant('alpha');
    const freshTargets = useSalesStore.getState().targets;
    const seScoped = filterScopedSalesTargets({
      targets: freshTargets,
      user: exec,
      scope: 'own',
      directReportIds: [],
    });
    const seSummary = computeNonOverlappingTargetSummary(
      seScoped,
      { basis: 'confirmed_orders', includeQuotations: false },
      'Monthly',
      {},
      TODAY
    );
    assert.equal(seSummary.totalTarget, 1200000);
    assert.equal(seSummary.totalAchieved, 945000);
    assert.equal(seSummary.totalTarget - seSummary.totalAchieved, 255000);
    assert.equal(Math.round((seSummary.totalAchieved / seSummary.totalTarget) * 100), 79);
    const activeApproved = seScoped.filter((t) => t.periodType === 'Monthly' && isTargetCurrentlyEffective(t, TODAY));
    assert.equal(activeApproved.length, 1);
  });

  console.log(`verify_sales_targets: ${passed}/${passed} PASS`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
