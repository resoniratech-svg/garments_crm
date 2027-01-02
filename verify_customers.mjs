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
  addCustomCategoryOption,
  ensureUniqueCustomerCode,
  generateCustomerCode,
  hasDuplicateCustomerFollowUp,
  isCustomerCodeTaken,
  isStrictHHMMTime,
  matchesCustomerSearch,
  mergeUniqueOptions,
  removeCustomCategoryOption,
  resolveBranchLocationDefaults,
  resolveCustomerBranchName,
  resolveCustomerOwner,
} = require('./src/utils/customer.ts');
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
const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const exec2 = DEMO_USERS.find((u) => u.id === 'alpha-u-se2');

// --- 1. Permissions & Assigned Owner ---
await test('1. resolveCustomerOwner enforces Sales Exec read-only self/existing, Manager direct reports, and no hardcoded fallback', () => {
  // Sales Exec creating -> always self even if another ID supplied
  assert.deepEqual(
    resolveCustomerOwner({
      canAssign: false,
      selectedOwnerId: exec2.id,
      assignableEmployees: [],
      existing: null,
      user: exec,
      tenantEmployees: DEMO_USERS,
      tenantId: 'alpha',
    }),
    { id: exec.id, name: exec.name }
  );

  // Sales Exec editing -> preserves existing owner
  assert.deepEqual(
    resolveCustomerOwner({
      canAssign: false,
      selectedOwnerId: manager.id,
      assignableEmployees: [],
      existing: { assignedEmployeeId: exec.id, assignedEmployeeName: exec.name },
      user: exec,
      tenantEmployees: DEMO_USERS,
      tenantId: 'alpha',
    }),
    { id: exec.id, name: exec.name }
  );

  // Manager valid direct report
  const allowed = [
    { id: manager.id, name: manager.name },
    { id: exec.id, name: exec.name },
    { id: exec2.id, name: exec2.name },
  ];
  assert.deepEqual(
    resolveCustomerOwner({
      canAssign: true,
      selectedOwnerId: exec2.id,
      assignableEmployees: allowed,
      existing: null,
      user: manager,
      tenantEmployees: DEMO_USERS,
      tenantId: 'alpha',
    }),
    { id: exec2.id, name: exec2.name }
  );

  // Manager invalid/cross-tenant owner ID rejected
  assert.deepEqual(
    resolveCustomerOwner({
      canAssign: true,
      selectedOwnerId: 'beta-u-se',
      assignableEmployees: allowed,
      existing: null,
      user: manager,
      tenantEmployees: DEMO_USERS,
      tenantId: 'alpha',
    }),
    { id: manager.id, name: manager.name }
  );

  // Missing user & no existing -> null (no hardcoded identity)
  assert.equal(
    resolveCustomerOwner({
      canAssign: false,
      selectedOwnerId: 'alpha-u-se',
      assignableEmployees: [],
      existing: null,
      user: null,
      tenantEmployees: [],
      tenantId: 'alpha',
    }),
    null
  );

  assert.equal(canAccessModule(exec, 'customers', 'create', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'customers', 'edit', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'calls', 'create', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'calendar', 'create', alphaTenant), true);
});

// --- 2. Customer Search (incl. email + normalized phone) ---
await test('2. matchesCustomerSearch supports all fields including email and digit-normalized phone', () => {
  const c = {
    businessName: 'Royal Looms Boutique',
    contactPerson: 'Rajeshwari Menon',
    code: 'CUST-ALP-101',
    city: 'Bengaluru',
    phone: '+91 98450 12345',
    email: 'buying@royallooms.in',
    tags: ['Festive', 'VIP'],
  };
  assert.equal(matchesCustomerSearch(c, 'royal looms'), true);
  assert.equal(matchesCustomerSearch(c, 'rajeshwari'), true);
  assert.equal(matchesCustomerSearch(c, 'cust-alp-101'), true);
  assert.equal(matchesCustomerSearch(c, 'bengaluru'), true);
  assert.equal(matchesCustomerSearch(c, 'royallooms.in'), true);
  assert.equal(matchesCustomerSearch(c, 'vip'), true);
  assert.equal(matchesCustomerSearch(c, '+91 98450 12345'), true);
  assert.equal(matchesCustomerSearch(c, '9845012345'), true);
  assert.equal(matchesCustomerSearch(c, '919845012345'), true);
  assert.equal(matchesCustomerSearch(c, 'notfound@nowhere.test'), false);
});

// --- 3. Follow-up Date/Time, Duplicate Guard & Completion ---
await test('3. Customer follow-up date, strict HH:MM time, duplicate guard, and completion work cleanly', async () => {
  assert.equal(isValidIsoDate('2026-12-25'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('bad'), false);

  assert.equal(isStrictHHMMTime('09:30'), true);
  assert.equal(isStrictHHMMTime('23:59'), true);
  assert.equal(isStrictHHMMTime('25:00'), false);
  assert.equal(isStrictHHMMTime('12:75'), false);
  assert.equal(isStrictHHMMTime('9:30'), false);

  const acts = [
    { type: 'follow_up', customerId: 'c-1', status: 'Scheduled', date: '2026-12-26', time: '11:00', title: 'Payment check' },
    { type: 'follow_up', customerId: 'c-1', status: 'Completed', date: '2026-12-27', time: '10:00', title: 'Done check' },
  ];
  assert.equal(hasDuplicateCustomerFollowUp(acts, 'c-1', '2026-12-26', '11:00', 'payment check'), true);
  assert.equal(hasDuplicateCustomerFollowUp(acts, 'c-1', '2026-12-26', '12:00', 'payment check'), false);
  assert.equal(hasDuplicateCustomerFollowUp(acts, 'c-1', '2026-12-27', '10:00', 'Done check'), false);

  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  const { useAuthStore } = req('./src/store/useAuthStore.ts');
  const { TENANT_CONFIGS } = req('./src/data/tenants.ts');
  const { getTodayIsoDate } = req('./src/utils/date.ts');
  useAuthStore.setState({ currentUser: exec, activeTenant: TENANT_CONFIGS.alpha });
  useCrmStore.setState((s) => ({
    attendance: [
      { id: 'att-cust-test', employeeId: exec.id, employeeName: exec.name, branchId: exec.branchId, date: getTodayIsoDate(TENANT_CONFIGS.alpha.timezone), checkInTime: '09:00', status: 'Present' },
      ...s.attendance,
    ],
  }));
  const created = useCrmStore.getState().addActivity({
    type: 'follow_up',
    eventCategory: 'Follow-up',
    targetType: 'customer',
    customerId: 'c-1',
    customerName: 'Royal Looms',
    employeeId: exec.id,
    employeeName: exec.name,
    branchId: exec.branchId,
    title: 'Sample follow-up',
    description: 'Check order',
    date: '2026-12-26',
    time: '14:30',
    status: 'Scheduled',
  });
  useCrmStore.getState().updateActivityStatus(created.id, 'Completed', 'Done', 'Completed');
  const after = useCrmStore.getState().activities.find((a) => a.id === created.id);
  assert.equal(after.status, 'Completed');
});

// --- 4. Branch Name, CSV Defaults, Codes & Categories ---
await test('4. Branch lookup, CSV defaults, sequential codes, and custom category helpers work cleanly', () => {
  assert.equal(resolveCustomerBranchName(alphaTenant.branches, 'alpha-b1'), alphaTenant.branches[0].name);
  assert.equal(resolveCustomerBranchName(alphaTenant.branches, 'missing'), null);
  assert.deepEqual(resolveBranchLocationDefaults(alphaTenant.branches, 'alpha-b1'), {
    city: alphaTenant.branches[0].city,
    state: alphaTenant.branches[0].state,
  });
  assert.deepEqual(resolveBranchLocationDefaults([], 'alpha-b1'), { city: '', state: '' });

  assert.equal(generateCustomerCode('ALP', []), 'CUST-ALP-101');
  assert.equal(isCustomerCodeTaken('CUST-ALP-101', [{ code: 'cust-alp-101' }]), true);
  assert.equal(ensureUniqueCustomerCode('ALP', 'CUST-ALP-101', [{ code: 'CUST-ALP-101' }]), 'CUST-ALP-102');

  const merged = mergeUniqueOptions(['Enterprise'], [' enterprise ', 'Boutique']);
  assert.deepEqual(merged, ['Enterprise', 'Boutique']);
  const added = addCustomCategoryOption([], 'Pop-Up', merged);
  assert.deepEqual(added.next, ['Pop-Up']);
  const removed = removeCustomCategoryOption(added.next, 'Pop-Up', 'Pop-Up', 'Enterprise');
  assert.deepEqual(removed.next, []);
  assert.equal(removed.nextSelected, 'Enterprise');
});

// --- 5. Screen & Route Wiring Checks ---
await test('5. Guards, DatePickerField, metadata, New Quote param, and CSV fallback wired in screens', () => {
  const editSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/customers/CreateEditCustomerScreen.tsx'), 'utf8');
  assert.ok(editSrc.includes("can('customers', 'create')"));
  assert.ok(editSrc.includes("can('customers', 'edit')"));
  assert.ok(editSrc.includes('resolveCustomerOwner'));
  assert.ok(editSrc.includes('label="Assigned Owner"'));
  assert.ok(!editSrc.includes('alpha-u-se'));

  const listSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/customers/CustomersListScreen.tsx'), 'utf8');
  assert.ok(listSrc.includes('matchesCustomerSearch'));
  assert.ok(listSrc.includes('resolveBranchLocationDefaults'));
  assert.ok(!listSrc.includes("|| 'Bengaluru'"));
  assert.ok(!listSrc.includes("|| 'Karnataka'"));
  assert.ok(!listSrc.includes('alpha-u-se'));

  const detailSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/customers/CustomerDetailsScreen.tsx'), 'utf8');
  assert.ok(detailSrc.includes("can('calls', 'create')"));
  assert.ok(detailSrc.includes("can('calendar', 'create')"));
  assert.ok(detailSrc.includes('DatePickerField'));
  assert.ok(detailSrc.includes('isStrictHHMMTime'));
  assert.ok(detailSrc.includes('hasDuplicateCustomerFollowUp'));
  assert.ok(detailSrc.includes('resolveCustomerBranchName'));
  assert.ok(detailSrc.includes('customer.leadSource'));
  assert.ok(detailSrc.includes('quotations/create?customerId='));

  const quoteRouteSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/(app)/quotations/create.tsx'), 'utf8');
  assert.ok(quoteRouteSrc.includes('initialCustomerId={customerId}'));
});

console.log(`\nALL ${passed}/${passed} CUSTOMERS VERIFICATION TESTS PASSED`);
