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
  computeCallKpiMetrics,
  formatDialableCallPhone,
  getCallEntityRoute,
  getCallFollowUpDisplayStatus,
  getSelectableLeadsForCall,
  isValidCallDuration,
  isValidCallTimeHHMM,
  matchesCallSearch,
} = require('./src/utils/calls.ts');
const { isValidIsoDate } = require('./src/services/targets.ts');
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
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');

// --- 1. KPI Metrics ---
await test('1. computeCallKpiMetrics calculates Total, Connected, Missed, and Call Back Required', () => {
  const sample = [
    { outcome: 'Connected' },
    { outcome: 'Connected' },
    { outcome: 'Not Connected' },
    { outcome: 'Not Reachable' },
    { outcome: 'Busy' },
    { outcome: 'Call Back Required' },
  ];
  assert.deepEqual(computeCallKpiMetrics(sample), {
    total: 6,
    connected: 2,
    missed: 3,
    callback: 1,
  });
  assert.deepEqual(computeCallKpiMetrics([]), {
    total: 0,
    connected: 0,
    missed: 0,
    callback: 0,
  });
});

// --- 2. Search incl. employeeName & digit-normalized phone ---
await test('2. matchesCallSearch searches all 6 fields including employeeName and normalized phone', () => {
  const c = {
    customerName: 'Royal Looms Boutique',
    leadName: '',
    contactPerson: 'Rajeshwari Menon',
    employeeName: 'Siddharth Nair',
    remarks: 'Confirmed festive kurta repeat order',
    phone: '+91 98450 12345',
  };
  assert.equal(matchesCallSearch(c, 'royal looms'), true);
  assert.equal(matchesCallSearch(c, 'rajeshwari'), true);
  assert.equal(matchesCallSearch(c, 'siddharth'), true);
  assert.equal(matchesCallSearch(c, 'festive kurta'), true);
  assert.equal(matchesCallSearch(c, '+91 98450 12345'), true);
  assert.equal(matchesCallSearch(c, '9845012345'), true);
  assert.equal(matchesCallSearch(c, '919845012345'), true);
  assert.equal(matchesCallSearch(c, 'nonexistent'), false);
});

// --- 3. Validation (Date, HH:MM, MM:SS, Redial) ---
await test('3. Date, strict HH:MM time, MM:SS duration, and Redial phone validators behave accurately', () => {
  assert.equal(isValidIsoDate('2026-12-25'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);

  assert.equal(isValidCallTimeHHMM('00:00'), true);
  assert.equal(isValidCallTimeHHMM('09:30'), true);
  assert.equal(isValidCallTimeHHMM('23:59'), true);
  assert.equal(isValidCallTimeHHMM('9:30'), false);
  assert.equal(isValidCallTimeHHMM('25:00'), false);
  assert.equal(isValidCallTimeHHMM('12:75'), false);
  assert.equal(isValidCallTimeHHMM('abc'), false);

  assert.equal(isValidCallDuration('00:00'), true);
  assert.equal(isValidCallDuration('01:45'), true);
  assert.equal(isValidCallDuration('59:59'), true);
  assert.equal(isValidCallDuration('-01:30'), false);
  assert.equal(isValidCallDuration('12:75'), false);
  assert.equal(isValidCallDuration('abc'), false);
  assert.equal(isValidCallDuration(''), false);

  assert.equal(formatDialableCallPhone('+91 98450 12345'), 'tel:+919845012345');
  assert.equal(formatDialableCallPhone('123'), null);
  assert.equal(formatDialableCallPhone(''), null);
});

// --- 4. Overdue Status, Converted Lead Picker & Entity Route ---
await test('4. Overdue follow-up status, Converted lead exclusion/preselection, and scoped route resolution', () => {
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: undefined }, '2026-12-25'), null);
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: '2026-12-20', followUpCompleted: true }, '2026-12-25'), 'Completed');
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: '2026-12-20', followUpCompleted: false }, '2026-12-25'), 'Overdue');
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: '2026-12-25', followUpCompleted: false }, '2026-12-25'), 'Due');
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: '2026-12-28', followUpCompleted: false }, '2026-12-25'), 'Due');
  assert.equal(getCallFollowUpDisplayStatus({ followUpDate: 'bad-date', followUpCompleted: false }, '2026-12-25'), 'Due');

  const leads = [
    { id: 'l1', status: 'New' },
    { id: 'l2', status: 'Qualified' },
    { id: 'l3', status: 'Converted' },
  ];
  assert.deepEqual(getSelectableLeadsForCall(leads, null).map((l) => l.id), ['l1', 'l2']);
  assert.deepEqual(getSelectableLeadsForCall(leads, 'l3').map((l) => l.id), ['l1', 'l2', 'l3']);

  const allowedC = new Set(['c-1']);
  const allowedL = new Set(['l-1']);
  assert.equal(getCallEntityRoute({ targetType: 'customer', customerId: 'c-1', leadId: '' }, allowedC, allowedL), '/(app)/customers/c-1');
  assert.equal(getCallEntityRoute({ targetType: 'lead', customerId: '', leadId: 'l-1' }, allowedC, allowedL), '/(app)/leads/l-1');
  assert.equal(getCallEntityRoute({ targetType: 'customer', customerId: 'c-out', leadId: '' }, allowedC, allowedL), null);
  assert.equal(getCallEntityRoute({ targetType: 'lead', customerId: '', leadId: 'l-out' }, allowedC, allowedL), null);
});

// --- 5. Store addCallLog, completeCallFollowUp & Tenant Isolation ---
await test('5. Store addCallLog and completeCallFollowUp preserve outcome and isolate Alpha vs Beta', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  const { useAuthStore } = req('./src/store/useAuthStore.ts');
  const { TENANT_CONFIGS } = req('./src/data/tenants.ts');
  const { getTodayIsoDate } = req('./src/utils/date.ts');
  useAuthStore.setState({ currentUser: exec, activeTenant: TENANT_CONFIGS.alpha });
  useCrmStore.setState((s) => ({
    attendance: [
      { id: 'att-call-test', employeeId: exec.id, employeeName: exec.name, branchId: exec.branchId, date: getTodayIsoDate(TENANT_CONFIGS.alpha.timezone), checkInTime: '09:00', status: 'Present' },
      ...s.attendance,
    ],
  }));
  const before = useCrmStore.getState().calls.length;
  useCrmStore.getState().addCallLog(
    {
      targetType: 'customer',
      customerId: 'c-1',
      customerName: 'Royal Looms',
      contactPerson: 'Rajeshwari Menon',
      phone: '+91 98450 12345',
      employeeId: exec.id,
      employeeName: exec.name,
      branchId: exec.branchId,
      outcome: 'Call Back Required',
      durationLabel: '02:30',
      remarks: 'Call back tomorrow',
      callDate: '2026-12-25',
      followUpDate: '2026-12-26',
      followUpTime: '11:00',
    },
    true
  );
  assert.equal(useCrmStore.getState().calls.length, before + 1);
  const latest = useCrmStore.getState().calls[0];
  assert.equal(latest.outcome, 'Call Back Required');
  useCrmStore.getState().completeCallFollowUp(latest.id);
  const after = useCrmStore.getState().calls.find((c) => c.id === latest.id);
  assert.equal(after.followUpCompleted, true);
  assert.equal(after.outcome, 'Call Back Required');

  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(useCrmStore.getState().calls.length, 0);
});

// --- 6. Permission & Screen Wiring Checks ---
await test('6. CallsScreen wires permission guards, duplicate guards, KPI cards, DatePickerField, and Clear Filters', () => {
  assert.equal(canAccessModule(exec, 'calls', 'create', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'calls', 'edit', alphaTenant), true);

  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/CallsScreen.tsx'),
    'utf8'
  );
  assert.ok(src.includes("can('calls', 'create')"));
  assert.ok(src.includes("can('calls', 'edit')"));
  assert.ok(src.includes('savingCall'));
  assert.ok(src.includes('completingId'));
  assert.ok(src.includes('Total Calls Logged'));
  assert.ok(src.includes('Connected Calls'));
  assert.ok(src.includes('Not Connected / Missed'));
  assert.ok(src.includes('Call Back Required'));
  assert.ok(src.includes('Clear Filters'));
  assert.ok(src.includes('getCallEntityRoute'));
  assert.ok(src.includes('getCallFollowUpDisplayStatus'));
  assert.ok(src.includes('getSelectableLeadsForCall'));
  assert.ok(src.includes('formatDialableCallPhone'));
});

console.log(`\nALL ${passed}/${passed} CALLS VERIFICATION TESTS PASSED`);
