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
  buildVisitCsvContent,
  computeVisitKpis,
  filterActiveSameTenantEmployees,
  formatDialableVisitPhone,
  getEffectiveVisitStatus,
  getVisitEntityAccess,
  isValidIsoDate,
  isValidVisitTime,
} = require('./src/utils/visits.ts');
const { getTodayIsoDate } = require('./src/utils/date.ts');
const { canAccessModule } = require('./src/services/permissions.ts');
const { useCrmStore } = require('./src/store/useCrmStore.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const alphaTenant = TENANT_CONFIGS.alpha;
const alphaExec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const alphaMgr = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');

// 1. Date, time & timezone validation (runtime)
await test('1. isValidIsoDate, isValidVisitTime, and tenant timezone today validation', () => {
  assert.equal(isValidIsoDate('2026-12-25'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate(''), false);

  assert.equal(isValidVisitTime('00:00'), true);
  assert.equal(isValidVisitTime('14:30'), true);
  assert.equal(isValidVisitTime('23:59'), true);
  assert.equal(isValidVisitTime('25:99'), false);
  assert.equal(isValidVisitTime('9:30'), false);

  assert.equal(isValidIsoDate(getTodayIsoDate(alphaTenant.timezone)), true);
});

// 2. KPIs, effective status & 14-column CSV export (runtime)
await test('2. computeVisitKpis, getEffectiveVisitStatus, and 14-column buildVisitCsvContent', () => {
  const today = '2026-12-25';
  const sample = [
    {
      id: 'v1', customerName: 'Royal Looms', entityType: 'customer', customerAddress: 'MG Road',
      employeeName: 'Siddharth', purpose: 'Order Follow-up', plannedDate: today, plannedTime: '10:00',
      remarks: '', status: 'Planned', mapZone: { x: 10, y: 20, label: 'Central' },
    },
    {
      id: 'v2', customerName: 'Silk House', entityType: 'customer', employeeName: 'Siddharth',
      purpose: 'Demo', plannedDate: '2026-12-20', plannedTime: '11:00', remarks: '',
      status: 'Planned', mapZone: { x: 10, y: 20, label: 'North' },
    },
    {
      id: 'v3', customerName: 'Loom Hub', entityType: 'lead', employeeName: 'Asha',
      purpose: 'Intro', plannedDate: today, plannedTime: '15:00', remarks: 'Good',
      outcome: 'Order Discussed', status: 'Completed', mapZone: { x: 10, y: 20, label: 'South' },
      coordinates: { lat: 12.97, lng: 77.59 },
    },
    {
      id: 'v4', customerName: 'Cotton Co', entityType: 'customer', employeeName: 'Asha',
      purpose: 'Check', plannedDate: today, plannedTime: '16:00', remarks: '',
      cancelReason: 'Closed', status: 'Cancelled', mapZone: { x: 10, y: 20, label: 'East' },
    },
  ];

  assert.equal(getEffectiveVisitStatus(sample[1], today), 'Missed');
  assert.equal(getEffectiveVisitStatus(sample[2], today), 'Completed');
  assert.deepEqual(computeVisitKpis(sample, today), {
    todayCount: 3,
    totalCount: 4,
    planned: 1,
    inProgress: 0,
    completed: 1,
    missed: 1,
    cancelled: 1,
  });

  const csv = buildVisitCsvContent(sample, today);
  const lines = csv.split('\n');
  assert.equal(lines.length, 5);
  assert.equal(lines[0].split(',').length, 14);
  assert.ok(lines[2].includes('"Missed"'));
  assert.ok(lines[4].includes('"Closed"'));
});

// 3. Strict same-tenant employee isolation (runtime)
await test('3. filterActiveSameTenantEmployees rejects cross-tenant, inactive, and missing tenantId records', () => {
  const emps = [
    { id: 'e1', status: 'active', tenantId: 'alpha' },
    { id: 'e2', status: 'inactive', tenantId: 'alpha' },
    { id: 'e3', status: 'active', tenantId: 'beta' },
    { id: 'e4', status: 'active' },
    { id: 'e5', status: 'active', tenantId: null },
  ];
  assert.deepEqual(
    filterActiveSameTenantEmployees(emps, 'alpha').map((e) => e.id),
    ['e1']
  );
  assert.deepEqual(filterActiveSameTenantEmployees(emps, null), []);
});

// 4. Safe phone normalization & scoped entity access (runtime)
await test('4. formatDialableVisitPhone and getVisitEntityAccess behave strictly', () => {
  assert.equal(formatDialableVisitPhone('+91 98450-12345'), 'tel:+919845012345');
  assert.equal(formatDialableVisitPhone('(080) 2345 6789'), 'tel:08023456789');
  assert.equal(formatDialableVisitPhone('123'), null);
  assert.equal(formatDialableVisitPhone('abc1234567'), null);
  assert.equal(formatDialableVisitPhone(''), null);
  assert.equal(formatDialableVisitPhone(null), null);

  const allowedC = new Set(['c-1']);
  const allowedL = new Set(['l-1']);
  assert.deepEqual(getVisitEntityAccess({ customerId: 'c-1', leadId: undefined }, allowedC, allowedL), {
    canOpenCustomer: true,
    canOpenLead: false,
  });
  assert.deepEqual(getVisitEntityAccess({ customerId: 'c-out', leadId: 'l-1' }, allowedC, allowedL), {
    canOpenCustomer: false,
    canOpenLead: true,
  });
  assert.deepEqual(getVisitEntityAccess({ customerId: 'c-out', leadId: 'l-out' }, allowedC, allowedL), {
    canOpenCustomer: false,
    canOpenLead: false,
  });
});

// 5. Real store visit lifecycle & tenant isolation (runtime)
await test('5. Store upsertVisit, startVisit, completeVisit, reassignVisit, rescheduleVisit, cancelVisit enforce guards and isolate tenants', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  const execActor = {
    user: alphaExec,
    directReportIds: [],
    tenant: alphaTenant,
    activeEmployeeIds: [alphaExec.id],
  };
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: alphaTenant,
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };

  const newVisit = {
    id: 'alpha-vis-test-1',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Royal Looms',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Product Demonstration',
    plannedDate: '2026-12-26',
    plannedTime: '14:30',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 40, y: 40, label: 'Central' },
  };

  assert.equal(useCrmStore.getState().upsertVisit(newVisit, true, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().rescheduleVisit(newVisit.id, '2026-12-27', '15:00', mgrActor, 'Moved').ok, true);
  assert.equal(useCrmStore.getState().reassignVisit(newVisit.id, { employeeId: alphaExec.id, employeeName: alphaExec.name, branchId: alphaExec.branchId }, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().startVisit(newVisit.id, undefined, 'GPS Unavailable', execActor).ok, true);
  assert.equal(useCrmStore.getState().completeVisit(newVisit.id, { outcome: 'Order Discussed', remarks: 'Great meeting' }, execActor).ok, true);

  // Cancel after completion rejected
  assert.equal(useCrmStore.getState().cancelVisit(newVisit.id, 'Too late', mgrActor).ok, false);

  // Second visit cancelled cleanly
  const v2 = { ...newVisit, id: 'alpha-vis-test-2', plannedDate: '2026-12-28' };
  assert.equal(useCrmStore.getState().upsertVisit(v2, true, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().cancelVisit(v2.id, 'Client requested', mgrActor).ok, true);

  // Tenant isolation check
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(useCrmStore.getState().visits.some((v) => v.id === newVisit.id), false);
});

// 6. Permission checks & static screen wiring (UI rendering/taps NOT executed in Node)
await test('6. Permission helpers and VisitsScreen wiring verified', () => {
  assert.equal(typeof canAccessModule(alphaExec, 'quotations', 'create', alphaTenant), 'boolean');
  assert.equal(typeof canAccessModule(alphaExec, 'sales_orders', 'create', alphaTenant), 'boolean');

  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/VisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(src.includes('getTodayIsoDate(tenant?.timezone)'));
  assert.ok(src.includes('timeZone={tenant?.timezone}'));
  assert.ok(src.includes('filterActiveSameTenantEmployees'));
  assert.ok(src.includes("can('quotations', 'create')"));
  assert.ok(src.includes("can('sales_orders', 'create')"));
  assert.ok(src.includes('customerId=${cid}'));
  assert.ok(src.includes('Open Customer'));
  assert.ok(src.includes('Open Lead'));
  assert.ok(src.includes('formatDialableVisitPhone'));
  assert.ok(src.includes('getVisitEntityAccess'));
  assert.ok(src.includes('(Read-only)'));
});

console.log(`\nALL ${passed}/${passed} VISITS VERIFICATION TESTS PASSED`);
