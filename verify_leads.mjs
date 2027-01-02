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
  canConvertLeadStatus,
  computeLeadStatusCounts,
  extractLeadMobileTenDigits,
  formatDialablePhone,
  formatLeadMobileNumber,
  generateLeadCode,
  getFollowUpBucket,
  getNextFollowUpByLead,
  getScopedOpenLeadFollowUps,
  hasDuplicateOpenFollowUp,
  isValidFollowUpTime,
  matchesLeadSearch,
  resolveLeadAssignee,
  resolveLeadBranchName,
  validateLostReason,
} = require('./src/utils/leads.ts');
const {
  addCustomCategoryOption,
  CUSTOMER_EMAIL_REGEX,
  ensureUniqueCustomerCode,
  generateCustomerCode,
  isCustomerCodeTaken,
  mergeUniqueOptions,
  removeCustomCategoryOption,
} = require('./src/utils/customer.ts');
const { filterByDataScope, canAccessModule } = require('./src/services/permissions.ts');
const { useCrmStore } = require('./src/store/useCrmStore.ts');
const { DEMO_USERS } = require('./src/data/users.ts');
const { TENANT_CONFIGS } = require('./src/data/tenants.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const exec2 = DEMO_USERS.find((u) => u.id === 'alpha-u-se2');
const alphaTenant = TENANT_CONFIGS.alpha;

// --- 1. Follow-up bucket & scoping ---
await test('1. getFollowUpBucket classifies Overdue, Due Today, Upcoming, and rejects invalid dates', () => {
  assert.equal(getFollowUpBucket('2026-12-20', '2026-12-25'), 'Overdue');
  assert.equal(getFollowUpBucket('2026-12-25', '2026-12-25'), 'Due Today');
  assert.equal(getFollowUpBucket('2026-12-28', '2026-12-25'), 'Upcoming');
  assert.equal(getFollowUpBucket('bad-date', '2026-12-25'), null);
  assert.equal(getFollowUpBucket('', '2026-12-25'), null);
  assert.equal(getFollowUpBucket(null, '2026-12-25'), null);
});

await test('2. getScopedOpenLeadFollowUps scopes to authorized leads, excludes completed/cancelled/dups, and counts activities not unique leads', () => {
  const scopedLeads = [
    { id: 'ld-a', code: 'LD-1', leadName: 'A', mobileNumber: '9876543210', leadSource: 'Walk-in', assignedEmployeeId: exec.id, assignedEmployeeName: exec.name, branchId: 'alpha-b1', status: 'New', notes: '', createdAt: '2026-12-01' },
  ];
  const activities = [
    { id: 'f1', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Overdue call', description: '', date: '2026-12-20', time: '10:00', status: 'Pending', timestamp: '' },
    { id: 'f2', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Today call', description: '', date: '2026-12-25', time: '14:00', status: 'Pending', timestamp: '' },
    { id: 'f2', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Dup id', description: '', date: '2026-12-25', time: '14:00', status: 'Pending', timestamp: '' },
    { id: 'f3', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Upcoming call', description: '', date: '2026-12-28', time: '09:00', status: 'Pending', timestamp: '' },
    { id: 'f4', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Done', description: '', date: '2026-12-19', time: '09:00', status: 'Completed', timestamp: '' },
    { id: 'f5', type: 'follow_up', leadId: 'ld-other-rep', customerId: '', customerName: 'Other', employeeId: exec2.id, employeeName: exec2.name, branchId: 'alpha-b1', title: 'Unauthorized', description: '', date: '2026-12-20', time: '09:00', status: 'Pending', timestamp: '' },
    { id: 'f6', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Cancelled', description: '', date: '2026-12-21', time: '09:00', status: 'Cancelled', timestamp: '' },
    { id: 'f7', type: 'follow_up', leadId: 'ld-a', customerId: '', customerName: 'A', employeeId: exec.id, employeeName: exec.name, branchId: 'alpha-b1', title: 'Bad date', description: '', date: 'invalid', time: '09:00', status: 'Pending', timestamp: '' },
  ];

  const open = getScopedOpenLeadFollowUps(activities, scopedLeads, '2026-12-25');
  assert.deepEqual(open.map((f) => f.id), ['f1', 'f2', 'f3']);

  const counts = computeLeadStatusCounts(scopedLeads, open);
  assert.equal(counts.followUpsDue, 3); // 3 activities on 1 lead
  assert.equal(counts.overdue, 1);
  assert.equal(counts.dueToday, 1);
  assert.equal(counts.upcoming, 1);

  const nextMap = getNextFollowUpByLead(open);
  assert.equal(nextMap.get('ld-a').id, 'f1');
});

// --- 2. Search across all 6 Web fields ---
await test('3. matchesLeadSearch matches name, company, code, phone, source, and assigned employee', () => {
  const lead = {
    id: 'ld-1',
    code: 'LD-1042',
    leadName: 'Rajesh Verma',
    companyName: 'Heritage Apparel',
    mobileNumber: '+91 98450 12345',
    leadSource: 'Exhibition',
    assignedEmployeeId: exec.id,
    assignedEmployeeName: 'Siddharth Nair',
    branchId: 'alpha-b1',
    status: 'Qualified',
    notes: '',
    createdAt: '2026-12-01',
  };
  assert.equal(matchesLeadSearch(lead, 'rajesh'), true);
  assert.equal(matchesLeadSearch(lead, 'heritage'), true);
  assert.equal(matchesLeadSearch(lead, 'ld-1042'), true);
  assert.equal(matchesLeadSearch(lead, '9845012345'), true);
  assert.equal(matchesLeadSearch(lead, 'exhibition'), true);
  assert.equal(matchesLeadSearch(lead, 'siddharth'), true);
  assert.equal(matchesLeadSearch(lead, '   '), true);
  assert.equal(matchesLeadSearch(lead, 'nonexistent'), false);
});

// --- 3. Conversion & Lost Reason rules ---
await test('4. canConvertLeadStatus allows only Qualified leads and validateLostReason rejects whitespace', () => {
  assert.equal(canConvertLeadStatus('Qualified'), true);
  assert.equal(canConvertLeadStatus('New'), false);
  assert.equal(canConvertLeadStatus('Interested'), false);
  assert.equal(canConvertLeadStatus('Lost'), false);
  assert.equal(canConvertLeadStatus('Converted'), false);

  assert.equal(validateLostReason('Price too high'), 'Price too high');
  assert.equal(validateLostReason('  Competitor  '), 'Competitor');
  assert.equal(validateLostReason('   '), null);
  assert.equal(validateLostReason(''), null);
  assert.equal(validateLostReason(undefined), null);
});

// --- 4. Phone & Follow-up scheduling validation ---
await test('5. formatDialablePhone, isValidFollowUpTime, and hasDuplicateOpenFollowUp behave safely', () => {
  assert.equal(formatDialablePhone('+91 98450 12345'), 'tel:+919845012345');
  assert.equal(formatDialablePhone('123'), null);
  assert.equal(formatDialablePhone(''), null);
  assert.equal(formatDialablePhone(undefined), null);

  assert.equal(isValidFollowUpTime('09:30'), true);
  assert.equal(isValidFollowUpTime('23:59'), true);
  assert.equal(isValidFollowUpTime('24:00'), false);
  assert.equal(isValidFollowUpTime('9:5'), false);
  assert.equal(isValidFollowUpTime(''), false);

  const acts = [
    { id: 'f1', type: 'follow_up', leadId: 'ld-1', date: '2026-12-26', time: '10:30', title: 'Catalogue follow-up', status: 'Pending' },
    { id: 'f2', type: 'follow_up', leadId: 'ld-1', date: '2026-12-27', time: '11:00', title: 'Done item', status: 'Completed' },
  ];
  assert.equal(hasDuplicateOpenFollowUp(acts, 'ld-1', '2026-12-26', '10:30', 'catalogue follow-up'), true);
  assert.equal(hasDuplicateOpenFollowUp(acts, 'ld-1', '2026-12-26', '11:00', 'catalogue follow-up'), false);
  assert.equal(hasDuplicateOpenFollowUp(acts, 'ld-1', '2026-12-27', '11:00', 'Done item'), false);
});

// --- 5. Store persistence, follow-up completion & tenant isolation ---
await test('6. Store follow-up scheduling/completion updates live counts and isolates Alpha vs Beta', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  const { useAuthStore } = req('./src/store/useAuthStore.ts');
  const { TENANT_CONFIGS } = req('./src/data/tenants.ts');
  const { getTodayIsoDate } = req('./src/utils/date.ts');
  useAuthStore.setState({ currentUser: exec, activeTenant: TENANT_CONFIGS.alpha });
  useCrmStore.setState((s) => ({
    attendance: [
      { id: 'att-lead-test', employeeId: exec.id, employeeName: exec.name, branchId: exec.branchId, date: getTodayIsoDate(TENANT_CONFIGS.alpha.timezone), checkInTime: '09:00', status: 'Present' },
      ...s.attendance,
    ],
  }));
  const execLeads = filterByDataScope(useCrmStore.getState().leads, exec, 'assigned', []);
  assert.ok(execLeads.length > 0);
  const targetLead = execLeads[0];

  const added = useCrmStore.getState().addActivity({
    type: 'follow_up',
    eventCategory: 'Follow-up',
    targetType: 'lead',
    leadId: targetLead.id,
    leadName: targetLead.leadName,
    customerId: '',
    customerName: targetLead.companyName || targetLead.leadName,
    employeeId: exec.id,
    employeeName: exec.name,
    branchId: exec.branchId,
    title: 'Verify follow-up',
    description: 'Check catalogue feedback',
    date: '2026-12-26',
    time: '15:30',
    status: 'Pending',
  });
  const beforeOpen = getScopedOpenLeadFollowUps(useCrmStore.getState().activities, execLeads, '2026-12-25');
  assert.ok(beforeOpen.some((f) => f.id === added.id));

  useCrmStore.getState().updateActivityStatus(added.id, 'Completed', 'Done', 'Completed');
  const afterOpen = getScopedOpenLeadFollowUps(useCrmStore.getState().activities, execLeads, '2026-12-25');
  assert.ok(!afterOpen.some((f) => f.id === added.id));

  // Tenant isolation
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(useCrmStore.getState().leads.length, 0);
  assert.equal(useCrmStore.getState().activities.length, 0);
});

// --- 6. Security & UI bug-fix wiring ---
await test('7. Duplicate Lost Reason removed, create/edit/call guards wired, DatePickerField used', () => {
  assert.equal(canAccessModule(exec, 'leads', 'create', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'leads', 'edit', alphaTenant), true);
  assert.equal(canAccessModule(exec, 'calls', 'create', alphaTenant), true);

  const editSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/CreateEditLeadScreen.tsx'), 'utf8');
  const lostMatches = editSrc.match(/label="Lost Reason \*"/g) ?? [];
  assert.equal(lostMatches.length, 1);
  assert.ok(editSrc.includes("can('leads', 'create')"));
  assert.ok(editSrc.includes("can('leads', 'edit')"));

  const listSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/LeadsListScreen.tsx'), 'utf8');
  assert.ok(listSrc.includes('getScopedOpenLeadFollowUps'));
  assert.ok(listSrc.includes('matchesLeadSearch'));
  assert.ok(listSrc.includes("can('calls', 'create')"));
  assert.ok(listSrc.includes('formatDialablePhone'));

  const detailSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/LeadDetailsScreen.tsx'), 'utf8');
  assert.ok(detailSrc.includes('DatePickerField'));
  assert.ok(detailSrc.includes('canConvertLeadStatus'));
  assert.ok(detailSrc.includes('validateLostReason'));
  assert.ok(detailSrc.includes('hasDuplicateOpenFollowUp'));
  assert.ok(detailSrc.includes('isValidFollowUpTime'));
  assert.ok(detailSrc.includes("lead.status !== 'Converted' && canEditLead"));
  assert.ok(!detailSrc.includes("'Not specified'"));
  assert.ok(!listSrc.includes("if (statusFilter !== 'All' && lead?.status !== statusFilter)"));
});

// --- 7. Latest Web Parity: Sequential Customer Codes, Custom Sources, Branch Defaults ---
await test('8. Sequential generateCustomerCode, ensureUniqueCustomerCode, and isCustomerCodeTaken prevent collisions', async () => {
  // Starts at 101 when empty
  assert.equal(generateCustomerCode('ALP', []), 'CUST-ALP-101');
  // Scans Active + Inactive + reservedCodes, ignores malformed & other prefixes
  const existing = [
    { id: 'c1', code: 'CUST-ALP-105' },
    { id: 'c2', code: 'CUST-ALP-112' },
    { id: 'c3', code: 'CUST-BET-999' },
    { id: 'c4', code: 'INVALID-CODE' },
  ];
  assert.equal(generateCustomerCode('alpha', existing), 'CUST-ALP-113');
  assert.equal(generateCustomerCode('alpha', existing, ['CUST-ALP-120']), 'CUST-ALP-121');
  assert.equal(isCustomerCodeTaken('cust-alp-112', existing), true);
  assert.equal(isCustomerCodeTaken('CUST-ALP-112', existing, { excludeCustomerId: 'c2' }), false);
  assert.equal(ensureUniqueCustomerCode('ALP', 'CUST-ALP-112', existing), 'CUST-ALP-113');
  assert.equal(ensureUniqueCustomerCode('ALP', 'CUST-ALP-150', existing), 'CUST-ALP-150');
  assert.equal(ensureUniqueCustomerCode('ALP', 'BAD', existing), 'CUST-ALP-113');

  // mergeUniqueOptions trims and deduplicates case-insensitively
  assert.deepEqual(
    mergeUniqueOptions(['Retail', 'Wholesale'], [' retail ', 'Boutique', '', null, 'boutique']),
    ['Retail', 'Wholesale', 'Boutique']
  );

  // Store-level upsertCustomer revalidates colliding candidate codes
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  const { useAuthStore: authStoreT8 } = req('./src/store/useAuthStore.ts');
  const { TENANT_CONFIGS: tcT8 } = req('./src/data/tenants.ts');
  const { getTodayIsoDate: todayT8 } = req('./src/utils/date.ts');
  authStoreT8.setState({ currentUser: exec, activeTenant: tcT8.alpha });
  useCrmStore.setState((s) => ({
    attendance: [
      { id: 'att-lead-t8', employeeId: exec.id, employeeName: exec.name, branchId: exec.branchId, date: todayT8(tcT8.alpha.timezone), checkInTime: '09:00', status: 'Present' },
      ...s.attendance,
    ],
  }));
  const existingCode = useCrmStore.getState().customers[0].code;
  const expectedNext = generateCustomerCode('alpha', useCrmStore.getState().customers);
  useCrmStore.getState().upsertCustomer(
    {
      id: 'c-dup-test',
      code: existingCode,
      businessName: 'Test Duplicate Code Guard',
      contactPerson: 'Tester',
      category: 'Retail Partner',
      phone: '+91 90000 00099',
      email: 'dup@test.in',
      address: '',
      city: 'Bengaluru',
      assignedEmployeeId: exec.id,
      assignedEmployeeName: exec.name,
      branchId: 'alpha-b1',
      status: 'Active',
      tags: [],
      notes: '',
      createdAt: '2026-12-25',
    },
    true
  );
  const saved = useCrmStore.getState().customers.find((c) => c.id === 'c-dup-test');
  assert.equal(saved.code, expectedNext);
  assert.notEqual(saved.code, existingCode);

  // Verify Lead & Customer parity wiring
  const editLeadSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/CreateEditLeadScreen.tsx'), 'utf8');
  assert.ok(editLeadSrc.includes('Custom Lead Source *'));

  const detailLeadSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/LeadDetailsScreen.tsx'), 'utf8');
  assert.ok(!detailLeadSrc.includes("useState('Bengaluru')"));
  assert.ok(!detailLeadSrc.includes("useState('Karnataka')"));
  assert.ok(detailLeadSrc.includes('View Customer'));
  assert.ok(detailLeadSrc.includes('mergeUniqueOptions'));

  const editCustSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/customers/CreateEditCustomerScreen.tsx'), 'utf8');
  assert.ok(editCustSrc.includes('Custom Customer Source *'));
  assert.ok(editCustSrc.includes('ensureUniqueCustomerCode'));
  assert.ok(editCustSrc.includes('Open Existing Account'));
  assert.ok(editCustSrc.includes('Open Existing Lead'));
});

await test('9. Custom category add, duplicate prevention, select, remove, and existing preservation', () => {
  const existingOptions = ['Enterprise', 'Wholesale', 'Retail Partner', 'Existing Custom'];

  // Add new custom category
  const added1 = addCustomCategoryOption([], '  Institutional Buyer  ', existingOptions);
  assert.deepEqual(added1.next, ['Institutional Buyer']);
  assert.equal(added1.added, 'Institutional Buyer');

  // Reject duplicate (case-insensitive) against predefined or existing tenant categories
  const dupPredef = addCustomCategoryOption(added1.next, 'retail partner', [...existingOptions, ...added1.next]);
  assert.equal(dupPredef.added, null);
  assert.deepEqual(dupPredef.next, ['Institutional Buyer']);

  const dupCustom = addCustomCategoryOption(added1.next, 'institutional buyer', [...existingOptions, ...added1.next]);
  assert.equal(dupCustom.added, null);
  assert.deepEqual(dupCustom.next, ['Institutional Buyer']);

  // Empty/whitespace rejected
  const emptyAdd = addCustomCategoryOption(added1.next, '   ', existingOptions);
  assert.equal(emptyAdd.added, null);

  // Removing selected custom category resets selected state to fallback
  const removedSelected = removeCustomCategoryOption(
    ['Institutional Buyer', 'Pop-Up Store'],
    'Institutional Buyer',
    'Institutional Buyer',
    'Enterprise'
  );
  assert.deepEqual(removedSelected.next, ['Pop-Up Store']);
  assert.equal(removedSelected.nextSelected, 'Enterprise');

  // Removing unselected custom category preserves current selection
  const removedOther = removeCustomCategoryOption(
    ['Institutional Buyer', 'Pop-Up Store'],
    'Pop-Up Store',
    'Institutional Buyer',
    'Enterprise'
  );
  assert.deepEqual(removedOther.next, ['Institutional Buyer']);
  assert.equal(removedOther.nextSelected, 'Institutional Buyer');

  // Wire check for explicit remove (x) button & Add Category action
  const editCustSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/customers/CreateEditCustomerScreen.tsx'), 'utf8');
  assert.ok(editCustSrc.includes('handleRemoveCustomCategory'));
  assert.ok(editCustSrc.includes('Remove custom category'));
  assert.ok(editCustSrc.includes('Add Category'));
});

await test('10. Lead code prefix, +91 phone formatting, email regex, branch name, and standalone note timeline', async () => {
  // Tenant-prefixed sequential lead codes
  assert.equal(generateLeadCode('ALP', []), 'LD-ALP-101');
  assert.equal(
    generateLeadCode('alpha', [
      { code: 'LD-ALP-105' },
      { code: 'LD-ALP-112' },
      { code: 'LD-BET-999' },
      { code: 'LD-1046' },
    ]),
    'LD-ALP-113'
  );

  // Indian mobile extraction & formatting (no double +91)
  assert.equal(extractLeadMobileTenDigits('+91 98450 12345'), '9845012345');
  assert.equal(extractLeadMobileTenDigits('9845012345'), '9845012345');
  assert.equal(extractLeadMobileTenDigits('+91 98450 1234599'), '9845012345');
  assert.equal(formatLeadMobileNumber('9845012345'), '+91 98450 12345');
  assert.equal(formatLeadMobileNumber('98450'), null);
  assert.equal(formatLeadMobileNumber('98450123456'), null);
  assert.equal(formatLeadMobileNumber('abc1234567'), null);

  // Email validation reuses CUSTOMER_EMAIL_REGEX
  assert.equal(CUSTOMER_EMAIL_REGEX.test('buyer@store.in'), true);
  assert.equal(CUSTOMER_EMAIL_REGEX.test('bad-email'), false);
  assert.equal(CUSTOMER_EMAIL_REGEX.test('a@b'), false);

  // Safe tenant-scoped branch lookup
  assert.equal(resolveLeadBranchName(alphaTenant.branches, 'alpha-b1'), alphaTenant.branches[0].name);
  assert.equal(resolveLeadBranchName(alphaTenant.branches, 'missing-b'), null);
  assert.equal(resolveLeadBranchName([], 'alpha-b1'), null);

  // Standalone note persists as type: 'note' and does NOT inflate open follow-up counts
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  const { useAuthStore } = req('./src/store/useAuthStore.ts');
  const { TENANT_CONFIGS } = req('./src/data/tenants.ts');
  const { getTodayIsoDate } = req('./src/utils/date.ts');
  useAuthStore.setState({ currentUser: exec, activeTenant: TENANT_CONFIGS.alpha });
  useCrmStore.setState((s) => ({
    attendance: [
      { id: 'att-lead-test', employeeId: exec.id, employeeName: exec.name, branchId: exec.branchId, date: getTodayIsoDate(TENANT_CONFIGS.alpha.timezone), checkInTime: '09:00', status: 'Present' },
      ...s.attendance,
    ],
  }));
  const execLeads = filterByDataScope(useCrmStore.getState().leads, exec, 'assigned', []);
  const targetLead = execLeads[0];
  const openBefore = getScopedOpenLeadFollowUps(useCrmStore.getState().activities, execLeads, '2026-12-25').length;
  const noteAct = useCrmStore.getState().addActivity({
    type: 'note',
    targetType: 'lead',
    leadId: targetLead.id,
    leadName: targetLead.leadName,
    customerId: '',
    customerName: targetLead.companyName || targetLead.leadName,
    employeeId: exec.id,
    employeeName: exec.name,
    branchId: exec.branchId,
    title: 'Lead Note',
    description: 'Discussed Q1 festive assortment',
    date: '2026-12-25',
    status: 'Completed',
  });
  assert.equal(noteAct.type, 'note');
  const openAfter = getScopedOpenLeadFollowUps(useCrmStore.getState().activities, execLeads, '2026-12-25').length;
  assert.equal(openAfter, openBefore);
  assert.ok(useCrmStore.getState().activities.some((a) => a.id === noteAct.id && a.leadId === targetLead.id));

  // Wiring checks
  const editLeadSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/CreateEditLeadScreen.tsx'), 'utf8');
  assert.ok(editLeadSrc.includes('generateLeadCode'));
  assert.ok(editLeadSrc.includes('CUSTOMER_EMAIL_REGEX'));
  assert.ok(editLeadSrc.includes('formatLeadMobileNumber'));
  assert.ok(editLeadSrc.includes('+91'));

  const detailLeadSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/LeadDetailsScreen.tsx'), 'utf8');
  assert.ok(detailLeadSrc.includes('resolveLeadBranchName'));
  assert.ok(detailLeadSrc.includes('Add Note'));
  assert.ok(detailLeadSrc.includes('Save Note'));
});

await test('11. Assigned Employee read-only display, role-aware resolution, and removal of hardcoded fallbacks', () => {
  const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
  const allEmployees = DEMO_USERS;

  // Sales Exec creating a lead -> always assigned to self even if another ID is passed
  const execCreate = resolveLeadAssignee({
    canAssign: false,
    selectedAssigneeId: exec2.id,
    assignableEmployees: [],
    existing: null,
    user: exec,
    tenantEmployees: allEmployees,
    tenantId: 'alpha',
  });
  assert.deepEqual(execCreate, { id: exec.id, name: exec.name });

  // Sales Exec editing an existing lead -> preserves existing assignee (ignores arbitrary selected ID)
  const execEdit = resolveLeadAssignee({
    canAssign: false,
    selectedAssigneeId: manager.id,
    assignableEmployees: [],
    existing: { assignedEmployeeId: exec.id, assignedEmployeeName: exec.name },
    user: exec,
    tenantEmployees: allEmployees,
    tenantId: 'alpha',
  });
  assert.deepEqual(execEdit, { id: exec.id, name: exec.name });

  // Sales Manager selecting permitted direct report -> accepted
  const allowedForMgr = [
    { id: manager.id, name: manager.name },
    { id: exec.id, name: exec.name },
    { id: exec2.id, name: exec2.name },
  ];
  const mgrValid = resolveLeadAssignee({
    canAssign: true,
    selectedAssigneeId: exec2.id,
    assignableEmployees: allowedForMgr,
    existing: null,
    user: manager,
    tenantEmployees: allEmployees,
    tenantId: 'alpha',
  });
  assert.deepEqual(mgrValid, { id: exec2.id, name: exec2.name });

  // Sales Manager passing out-of-scope / arbitrary employee ID -> rejected, falls back safely to self
  const mgrInvalid = resolveLeadAssignee({
    canAssign: true,
    selectedAssigneeId: 'beta-u-se',
    assignableEmployees: allowedForMgr,
    existing: null,
    user: manager,
    tenantEmployees: allEmployees,
    tenantId: 'alpha',
  });
  assert.deepEqual(mgrInvalid, { id: manager.id, name: manager.name });

  // Missing user and no existing lead -> returns null (no hardcoded fallback)
  const missing = resolveLeadAssignee({
    canAssign: false,
    selectedAssigneeId: 'alpha-u-se',
    assignableEmployees: [],
    existing: null,
    user: null,
    tenantEmployees: [],
    tenantId: 'alpha',
  });
  assert.equal(missing, null);

  // Source wiring checks: read-only field for !canAssign & no hardcoded identities
  const editLeadSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/leads/CreateEditLeadScreen.tsx'), 'utf8');
  assert.ok(editLeadSrc.includes('label="Assigned Employee"'));
  assert.ok(editLeadSrc.includes('editable={false}'));
  assert.ok(editLeadSrc.includes('resolveLeadAssignee'));
  assert.ok(!editLeadSrc.includes('alpha-u-se'));
  assert.ok(!editLeadSrc.includes('Siddharth Nair'));
});

console.log(`\nALL ${passed}/${passed} LEADS VERIFICATION TESTS PASSED`);
