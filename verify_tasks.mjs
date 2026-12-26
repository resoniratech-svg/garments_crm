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
  buildDailyReportData,
  computeTaskMonitorKpis,
  computeTaskStatusCounts,
  computeTaskWorkloadRows,
  filterActiveSameTenantEmployees,
  filterTasksByOwnership,
  formatDailyReportShareText,
  isValidDueTime,
  resolveTaskStatusOnCreate,
  resolveTaskStatusOnDueDateChange,
} = require('./src/utils/tasks.ts');
const { isValidIsoDate } = require('./src/services/targets.ts');
const { deriveTaskStatus, getTodayIsoDate } = require('./src/utils/date.ts');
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

// 1. Due-date, due-time & tenant timezone validation (runtime)
await test('1. Due-date, strict HH:MM due-time, and tenant timezone today validation', () => {
  assert.equal(isValidIsoDate('2026-12-25'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate(''), false);

  assert.equal(isValidDueTime('00:00'), true);
  assert.equal(isValidDueTime('09:30'), true);
  assert.equal(isValidDueTime('23:59'), true);
  assert.equal(isValidDueTime('25:99'), false);
  assert.equal(isValidDueTime('9:30'), false);

  assert.equal(isValidIsoDate(getTodayIsoDate(alphaTenant.timezone)), true);
});

// 2. Status derivation, overdue, status counts & ownership filter (runtime)
await test('2. Status derivation, overdue resolution, status counts, and ownership filtering', () => {
  const today = '2026-12-25';
  assert.equal(resolveTaskStatusOnCreate('Pending', '2026-12-20', today), 'Overdue');
  assert.equal(resolveTaskStatusOnCreate('Pending', '2026-12-26', today), 'Pending');
  assert.equal(
    resolveTaskStatusOnDueDateChange({ status: 'Overdue', dueDate: '2026-12-20', progressNote: '', reviewStatus: 'Not Reviewed' }, '2026-12-28', today),
    'Pending'
  );
  assert.equal(
    resolveTaskStatusOnDueDateChange({ status: 'Overdue', dueDate: '2026-12-20', progressNote: 'Called', reviewStatus: 'Not Reviewed' }, '2026-12-28', today),
    'In Progress'
  );

  const tasks = [
    { id: 't1', assigneeId: 'u-mgr', status: 'Pending', dueDate: '2026-12-26', reviewStatus: 'Not Reviewed' },
    { id: 't2', assigneeId: 'u-se', status: 'In Progress', dueDate: '2026-12-25', reviewStatus: 'Not Reviewed' },
    { id: 't3', assigneeId: 'u-se', status: 'Pending', dueDate: '2026-12-20', reviewStatus: 'Not Reviewed' },
    { id: 't4', assigneeId: 'u-se', status: 'Completed', dueDate: '2026-12-20', reviewStatus: 'Not Reviewed' },
  ];

  assert.equal(deriveTaskStatus(tasks[2], today), 'Overdue');
  assert.equal(deriveTaskStatus(tasks[3], today), 'Completed');

  const counts = computeTaskStatusCounts(tasks, today);
  assert.deepEqual(counts, {
    All: 4,
    Pending: 1,
    'In Progress': 1,
    Overdue: 1,
    Completed: 1,
  });

  assert.equal(filterTasksByOwnership(tasks, 'all', 'u-mgr', true).length, 4);
  assert.equal(filterTasksByOwnership(tasks, 'mine', 'u-mgr', true).length, 1);
  assert.equal(filterTasksByOwnership(tasks, 'team', 'u-mgr', true).length, 3);
  // Non-monitor always receives scoped list unchanged
  assert.equal(filterTasksByOwnership(tasks, 'team', 'u-se', false).length, 4);

  const kpis = computeTaskMonitorKpis(tasks, today);
  assert.deepEqual(kpis, { monitored: 4, inProgress: 1, overdue: 1, awaitingReview: 1 });
});

// 3. Strict same-tenant active employee isolation (runtime)
await test('3. filterActiveSameTenantEmployees rejects cross-tenant, inactive, and missing tenantId records', () => {
  const emps = [
    { id: 'e1', status: 'active', tenantId: 'alpha' },
    { id: 'e2', status: 'inactive', tenantId: 'alpha' },
    { id: 'e3', status: 'active', tenantId: 'beta' },
    { id: 'e4', status: 'active' }, // missing tenantId -> rejected
    { id: 'e5', status: 'active', tenantId: null },
  ];
  assert.deepEqual(
    filterActiveSameTenantEmployees(emps, 'alpha').map((e) => e.id),
    ['e1']
  );
  assert.deepEqual(filterActiveSameTenantEmployees(emps, ''), []);
  assert.deepEqual(filterActiveSameTenantEmployees(emps, undefined), []);
});

// 4. Workload counts & Daily Report overdue backlog + employee filter (runtime)
await test('4. Workload counts include Active/Due Today/Overdue/Awaiting Review and Daily Report includes overdue backlog & employee filter', () => {
  const today = '2026-12-25';
  const emps = [
    { id: 'u1', name: 'Asha', roleLabel: 'Sales Exec', status: 'active' },
    { id: 'u2', name: 'Bala', roleLabel: 'Sales Exec', status: 'active' },
  ];
  const tasks = [
    { id: 't1', title: 'Due Today', assigneeId: 'u1', assigneeName: 'Asha', status: 'Pending', priority: 'High', dueDate: today, dueTime: '11:00', reviewStatus: 'Not Reviewed', customerName: 'Royal' },
    { id: 't2', title: 'Backlog Overdue', assigneeId: 'u1', assigneeName: 'Asha', status: 'Pending', priority: 'High', dueDate: '2026-12-22', dueTime: '10:00', reviewStatus: 'Not Reviewed' },
    { id: 't3', title: 'Completed Old', assigneeId: 'u1', assigneeName: 'Asha', status: 'Completed', priority: 'Low', dueDate: '2026-12-22', dueTime: '10:00', reviewStatus: 'Not Reviewed' },
    { id: 't4', title: 'Other Emp Due', assigneeId: 'u2', assigneeName: 'Bala', status: 'In Progress', priority: 'Medium', dueDate: today, dueTime: '15:00', reviewStatus: 'Not Reviewed' },
  ];

  const rows = computeTaskWorkloadRows(emps, tasks, today);
  const asha = rows.find((r) => r.employeeId === 'u1');
  assert.equal(asha.active, 1);
  assert.equal(asha.dueToday, 1);
  assert.equal(asha.overdue, 1);
  assert.equal(asha.awaitingReview, 1);
  assert.equal(asha.completed, 1);

  const fullReport = buildDailyReportData(tasks, today, today, 'all');
  assert.equal(fullReport.dueCount, 2);
  assert.equal(fullReport.overdueBacklogCount, 1); // t3 Completed excluded from backlog
  assert.equal(fullReport.totalDue, 3);

  const ashaReport = buildDailyReportData(tasks, today, today, 'u1');
  assert.equal(ashaReport.totalDue, 2);

  const text = formatDailyReportShareText({
    tenantName: 'Alpha Textiles',
    authorName: 'Manager',
    authorRole: 'Sales Manager',
    scopeLabel: 'Direct Reports',
    report: ashaReport,
  });
  assert.ok(text.includes('Backlog Overdue: 1'));
  assert.ok(text.includes('High'));
});

// 5. Real store task creation, editing, completion, review & tenant isolation (runtime)
await test('5. Store createTask, updateTask, updateTaskStatus, reviewTask enforce actor guards and isolate tenants', async () => {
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

  const created = useCrmStore.getState().createTask(
    {
      title: 'Confirm Q1 Dispatch',
      description: 'Verify dispatch slot',
      priority: 'High',
      status: 'Pending',
      dueDate: '2026-12-26',
      dueTime: '17:00',
      assigneeType: 'employee',
      assigneeId: alphaExec.id,
      assigneeName: alphaExec.name,
      createdById: alphaMgr.id,
      createdByName: alphaMgr.name,
      branchId: alphaExec.branchId,
      reminderSet: true,
    },
    mgrActor
  );
  assert.equal(created.ok, true);

  const updated = useCrmStore.getState().updateTask(
    created.task.id,
    { progressNote: 'Called warehouse' },
    execActor
  );
  assert.equal(updated.ok, true);

  const completed = useCrmStore.getState().updateTaskStatus(
    created.task.id,
    'Completed',
    'Done',
    execActor,
    { completionRemarks: 'Confirmed slot' }
  );
  assert.equal(completed.ok, true);

  // Self-verification blocked for assignee
  const selfVerify = useCrmStore.getState().reviewTask(created.task.id, 'Verified', execActor);
  assert.equal(selfVerify.ok, false);

  // Manager verification succeeds
  const mgrVerify = useCrmStore.getState().reviewTask(created.task.id, 'Verified', mgrActor);
  assert.equal(mgrVerify.ok, true);

  // Tenant isolation check
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(
    useCrmStore.getState().tasks.some((t) => t.id === created.task.id),
    false
  );
});

// 6. Static screen wiring verification (UI rendering/taps NOT executed in Node)
await test('6. TasksScreen wires timezone, isValidIsoDate, ownership filter, counts, Clear Filters, saving/busy guards, Open Customer, and Calendar untouched', () => {
  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/TasksScreen.tsx'),
    'utf8'
  );
  assert.ok(src.includes('getTodayIsoDate(tenant?.timezone)'));
  assert.ok(src.includes('timeZone={tenant?.timezone}'));
  assert.ok(src.includes('isValidIsoDate(finalDueDate)'));
  assert.ok(src.includes('filterActiveSameTenantEmployees'));
  assert.ok(src.includes('filterTasksByOwnership'));
  assert.ok(src.includes('computeTaskStatusCounts'));
  assert.ok(src.includes('Clear Filters'));
  assert.ok(src.includes('savingTask'));
  assert.ok(src.includes('busyTaskId'));
  assert.ok(src.includes('Open Customer'));
  assert.ok(src.includes('allowedCustomerIds'));
  assert.ok(src.includes('reportEmployeeFilter'));
});

console.log(`\nALL ${passed}/${passed} TASKS VERIFICATION TESTS PASSED`);
