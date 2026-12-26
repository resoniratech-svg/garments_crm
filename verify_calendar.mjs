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
  annotateCalendarConflicts,
  deriveCalendarStatus,
  filterSameTenantActiveEmployees,
  findTimeSlotConflict,
  getDefaultDurationForEventType,
  getOverdueFollowUps,
  getUpcomingNext7DaysEvents,
  groupCalendarEventsByDate,
  isValidCalendarTimeHHMM,
  isValidIsoDate,
  matchesCalendarEntityFilter,
} = require('./src/utils/calendar.ts');
const { addMinutesToTime, getTodayIsoDate } = require('./src/utils/date.ts');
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
const betaTenant = TENANT_CONFIGS.beta;
const alphaExec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');
const alphaMgr = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const betaExec = DEMO_USERS.find((u) => u.id === 'beta-u-se') || {
  ...alphaExec,
  id: 'beta-u-other',
  tenantId: 'beta',
};

// 1. Strict HH:MM validation
await test('1. isValidCalendarTimeHHMM accepts valid 24h times and rejects invalid values', () => {
  for (const ok of ['00:00', '09:30', '14:45', '23:59']) {
    assert.equal(isValidCalendarTimeHHMM(ok), true, ok);
  }
  for (const bad of ['25:99', '99:00', '12:60', '24:00', '9:30', 'ab:cd', '', null, undefined]) {
    assert.equal(isValidCalendarTimeHHMM(bad), false, String(bad));
  }
});

// 2. ISO date validation & timezone-aware today
await test('2. isValidIsoDate rejects impossible dates and getTodayIsoDate supports tenant timezone', () => {
  assert.equal(isValidIsoDate('2026-12-25'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('2026-04-31'), false);
  assert.equal(isValidIsoDate('bad'), false);

  const tzDate = getTodayIsoDate(alphaTenant.timezone);
  assert.equal(isValidIsoDate(tzDate), true);
  const fallbackDate = getTodayIsoDate('Invalid/Timezone');
  assert.equal(isValidIsoDate(fallbackDate), true);
});

// 3. Duration defaults & end-time calculation
await test('3. Duration defaults restore 45m/30m correctly and calculate end times accurately', () => {
  assert.equal(getDefaultDurationForEventType('Follow-up'), 30);
  assert.equal(getDefaultDurationForEventType('Call-back'), 30);
  assert.equal(getDefaultDurationForEventType('Customer meeting'), 45);
  assert.equal(getDefaultDurationForEventType('Sales appointment'), 45);
  assert.equal(getDefaultDurationForEventType('Field visit'), 45);
  assert.equal(addMinutesToTime('14:00', 45), '14:45');
  assert.equal(addMinutesToTime('10:30', 30), '11:00');
  assert.equal(addMinutesToTime('09:15', 120), '11:15');
});

// 4. Upcoming (>8 records) & Overdue counts + exclusion of Completed/Cancelled/Leave
await test('4. Upcoming Next 7 Days counts all >8 open events and Overdue excludes Completed/Cancelled', () => {
  const today = '2026-12-25';
  const makeEv = (i, date, status = 'Scheduled', eventType = 'Customer meeting', isLeave = false) => ({
    id: `ev-${i}`,
    sourceId: `ev-${i}`,
    source: isLeave ? 'leave' : 'activity',
    isLeave,
    eventType,
    title: `Event ${i}`,
    description: '',
    date,
    startTime: '10:00',
    endTime: '10:45',
    durationMinutes: 45,
    employeeId: 'e1',
    employeeName: 'Emp 1',
    status,
    reminderSet: false,
  });

  const list = [
    ...Array.from({ length: 11 }, (_, i) => makeEv(i, '2026-12-27')),
    makeEv(90, '2026-12-27', 'Completed'),
    makeEv(91, '2026-12-27', 'Cancelled'),
    makeEv(92, '2026-12-27', 'Scheduled', 'On Leave', true),
    makeEv(93, '2027-01-10', 'Scheduled'), // beyond 7 days
    makeEv(94, '2026-12-20', 'Overdue', 'Follow-up'),
    makeEv(95, '2026-12-20', 'Overdue', 'Call-back'),
    makeEv(96, '2026-12-20', 'Overdue', 'Task deadline'),
    makeEv(97, '2026-12-20', 'Completed', 'Follow-up'),
  ];

  const upcoming = getUpcomingNext7DaysEvents(list, today);
  assert.equal(upcoming.length, 11, 'Must return all 11 upcoming events without slicing at 8');

  const overdue = getOverdueFollowUps(list);
  assert.equal(overdue.length, 3);

  assert.equal(deriveCalendarStatus('Completed', '2026-12-01', today, true), 'Completed');
  assert.equal(deriveCalendarStatus('Cancelled', '2026-12-01', today, true), 'Cancelled');
  assert.equal(deriveCalendarStatus('Scheduled', '2026-12-01', today, true), 'Overdue');
  assert.equal(deriveCalendarStatus('Rescheduled', '2026-12-01', today, true), 'Overdue');
  assert.equal(deriveCalendarStatus('Rescheduled', '2026-12-28', today, true), 'Rescheduled');
});

// 5. Customer / Lead filtering by stable ID (duplicate names do not collide)
await test('5. matchesCalendarEntityFilter isolates duplicate customer names and distinguishes cust vs lead vs internal', () => {
  const custA = { customerId: 'c-1', leadId: undefined, customerName: 'Acme Fabrics' };
  const custB = { customerId: 'c-2', leadId: undefined, customerName: 'Acme Fabrics' };
  const leadA = { customerId: undefined, leadId: 'l-1', customerName: 'Acme Fabrics' };
  const internal = { customerId: undefined, leadId: undefined, customerName: undefined };

  assert.equal(matchesCalendarEntityFilter(custA, 'All'), true);
  assert.equal(matchesCalendarEntityFilter(custA, 'cust:c-1'), true);
  assert.equal(matchesCalendarEntityFilter(custB, 'cust:c-1'), false);
  assert.equal(matchesCalendarEntityFilter(leadA, 'cust:c-1'), false);
  assert.equal(matchesCalendarEntityFilter(leadA, 'lead:l-1'), true);
  assert.equal(matchesCalendarEntityFilter(custA, 'lead:l-1'), false);
  assert.equal(matchesCalendarEntityFilter(internal, 'internal'), true);
  assert.equal(matchesCalendarEntityFilter(custA, 'internal'), false);
  assert.equal(matchesCalendarEntityFilter(internal, 'cust:c-1'), false);
});

// 6. Same-tenant active employee filtering & cross-tenant rejection
await test('6. filterSameTenantActiveEmployees enforces active status and tenant isolation', () => {
  const emps = [
    { id: 'e1', status: 'active', tenantId: 'alpha' },
    { id: 'e2', status: 'inactive', tenantId: 'alpha' },
    { id: 'e3', status: 'active', tenantId: 'beta' },
    { id: 'e4', status: 'active' },
  ];
  assert.deepEqual(
    filterSameTenantActiveEmployees(emps, 'alpha').map((e) => e.id),
    ['e1', 'e4']
  );
  assert.deepEqual(filterSameTenantActiveEmployees(emps, null), []);
  assert.deepEqual(filterSameTenantActiveEmployees(emps, undefined), []);
});

// 7. Agenda grouping & conflict detection
await test('7. groupCalendarEventsByDate groups chronologically without empty buckets and detects real overlaps', () => {
  const events = annotateCalendarConflicts([
    {
      id: 'a1', sourceId: 'a1', source: 'activity', eventType: 'Customer meeting',
      title: 'Morning', description: '', date: '2026-12-26', startTime: '10:00', endTime: '10:45',
      durationMinutes: 45, employeeId: 'e1', employeeName: 'E1', status: 'Scheduled', reminderSet: false,
    },
    {
      id: 'a2', sourceId: 'a2', source: 'activity', eventType: 'Follow-up',
      title: 'Touching Boundary', description: '', date: '2026-12-26', startTime: '10:45', endTime: '11:15',
      durationMinutes: 30, employeeId: 'e1', employeeName: 'E1', status: 'Scheduled', reminderSet: false,
    },
    {
      id: 'a3', sourceId: 'a3', source: 'activity', eventType: 'Sales appointment',
      title: 'Overlap', description: '', date: '2026-12-26', startTime: '10:30', endTime: '11:00',
      durationMinutes: 30, employeeId: 'e1', employeeName: 'E1', status: 'Scheduled', reminderSet: false,
    },
    {
      id: 'a4', sourceId: 'a4', source: 'activity', eventType: 'Field visit',
      title: 'Earlier Day', description: '', date: '2026-12-25', startTime: '09:00', endTime: '09:45',
      durationMinutes: 45, employeeId: 'e1', employeeName: 'E1', status: 'Scheduled', reminderSet: false,
    },
  ]);

  const groups = groupCalendarEventsByDate(events);
  assert.deepEqual(groups.map((g) => g.date), ['2026-12-25', '2026-12-26']);
  assert.equal(groups[1].events.length, 3);
  assert.equal(events.find((e) => e.id === 'a1').hasConflict, true);
  assert.equal(events.find((e) => e.id === 'a3').hasConflict, true);
  assert.equal(findTimeSlotConflict(events, 'e1', '2026-12-26', '11:15', 30), null);
});

// 8. Store activity creation, reschedule validation, actor scope guards & tenant isolation
await test('8. Store addActivity, updateActivityStatus, rescheduleActivity enforce actor scope, strict HH:MM, and tenant isolation', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  const created = useCrmStore.getState().addActivity({
    type: 'meeting',
    eventCategory: 'Customer meeting',
    customerId: 'c-1',
    customerName: 'Royal Looms',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    title: 'Showroom Alignment',
    description: 'Discuss SS27 collection',
    date: '2026-12-26',
    time: '14:00',
    endTime: '14:45',
    durationMinutes: 45,
    status: 'Scheduled',
    priority: 'High',
    reminderMinutes: 15,
    reminderSet: true,
    attendees: ['Rajesh', 'Vikram'],
  });

  const actor = {
    user: alphaExec,
    directReportIds: [],
    tenant: alphaTenant,
    activeEmployeeIds: [alphaExec.id],
  };

  // Cross-tenant actor rejected
  const crossRes = useCrmStore.getState().updateActivityStatus(
    created.id,
    'Completed',
    'Done',
    'Completed Successfully',
    { user: betaExec, directReportIds: [], tenant: alphaTenant }
  );
  assert.equal(crossRes.ok, false);

  // Invalid reschedule time rejected
  const badTimeRes = useCrmStore.getState().rescheduleActivity(
    created.id,
    '2026-12-27',
    '25:99',
    'Bad time',
    45,
    actor
  );
  assert.equal(badTimeRes.ok, false);

  // Valid reschedule succeeds
  const reschedRes = useCrmStore.getState().rescheduleActivity(
    created.id,
    '2026-12-27',
    '15:30',
    'Client requested afternoon',
    60,
    actor
  );
  assert.equal(reschedRes.ok, true);
  const afterResched = useCrmStore.getState().activities.find((a) => a.id === created.id);
  assert.equal(afterResched.status, 'Rescheduled');
  assert.equal(afterResched.endTime, '16:30');
  assert.equal(afterResched.rescheduleReason, 'Client requested afternoon');

  // Complete succeeds; subsequent cancel rejected
  const compRes = useCrmStore.getState().updateActivityStatus(
    created.id,
    'Completed',
    'Signed off',
    'Completed Successfully',
    actor
  );
  assert.equal(compRes.ok, true);
  const cancelAfterComp = useCrmStore.getState().updateActivityStatus(
    created.id,
    'Cancelled',
    'Too late',
    undefined,
    actor
  );
  assert.equal(cancelAfterComp.ok, false);

  // Out-of-scope check on manager's event with own-scope executive
  const mgrEvent = useCrmStore.getState().addActivity({
    type: 'meeting',
    eventCategory: 'Customer meeting',
    customerId: '',
    customerName: '',
    employeeId: alphaMgr.id,
    employeeName: alphaMgr.name,
    branchId: alphaMgr.branchId,
    title: 'Manager Private Sync',
    description: 'Internal',
    date: '2026-12-28',
    time: '11:00',
    endTime: '11:45',
    durationMinutes: 45,
    status: 'Scheduled',
  });
  const oosRes = useCrmStore.getState().updateActivityStatus(
    mgrEvent.id,
    'Completed',
    'Sneak',
    'Completed Successfully',
    actor
  );
  assert.equal(oosRes.ok, false);

  // Tenant isolation check
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(
    useCrmStore.getState().activities.some((a) => a.id === created.id),
    false
  );
});

// 9. Permission separation & screen wiring sanity checks
await test('9. Task vs calendar permission separation and key screen wiring verified', () => {
  assert.equal(canAccessModule(alphaExec, 'calendar', 'edit', alphaTenant), true);
  assert.equal(canAccessModule(alphaExec, 'tasks', 'edit', alphaTenant), true);

  const calSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/CalendarScreen.tsx'),
    'utf8'
  );
  const sheetSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/calendar/EventDetailsSheet.tsx'),
    'utf8'
  );

  // Source-level wiring verification (UI rendering/taps not executed in Node)
  assert.ok(calSrc.includes("if (ev.source === 'task') {\n      if (!canEditTasks)"));
  assert.ok(calSrc.includes('savingEvent'));
  assert.ok(calSrc.includes('Clear Filters'));
  assert.ok(calSrc.includes('getTodayIsoDate(tenant?.timezone)'));
  assert.ok(calSrc.includes('timeZone={tenant?.timezone}'));
  assert.ok(calSrc.includes('allowedCustomerIds={allowedCustomerIds}'));
  assert.ok(calSrc.includes('groupCalendarEventsByDate'));
  assert.ok(sheetSrc.includes('isValidCalendarTimeHHMM'));
  assert.ok(sheetSrc.includes('isValidIsoDate'));
  assert.ok(sheetSrc.includes('submitting'));
  assert.ok(sheetSrc.includes('canOpenCustomer'));
  assert.ok(sheetSrc.includes('canOpenLead'));
});

// 10. Store-level ISO date validation, unauth/no-perm actor rejections, & caller wiring
await test('10. Store rescheduleActivity rejects invalid ISO dates without mutation, rejects unauth/no-perm actors, and callers pass taskActor', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  const ev = useCrmStore.getState().addActivity({
    type: 'meeting',
    eventCategory: 'Customer meeting',
    customerId: 'c-1',
    customerName: 'Royal Looms',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    title: 'Hardening Check Meeting',
    description: 'Verify store guards',
    date: '2026-12-26',
    time: '10:00',
    endTime: '10:45',
    durationMinutes: 45,
    status: 'Scheduled',
  });

  const actor = {
    user: alphaExec,
    directReportIds: [],
    tenant: alphaTenant,
    activeEmployeeIds: [alphaExec.id],
  };

  // Invalid ISO dates rejected without modifying existing record
  for (const badDate of ['2026-02-30', '2026-13-01', '2026-04-31', '', 'invalid']) {
    const badRes = useCrmStore.getState().rescheduleActivity(
      ev.id,
      badDate,
      '14:00',
      'Testing bad date',
      45,
      actor
    );
    assert.equal(badRes.ok, false, `Expected reject for ${badDate}`);
  }
  const unchanged = useCrmStore.getState().activities.find((a) => a.id === ev.id);
  assert.equal(unchanged.date, '2026-12-26');
  assert.equal(unchanged.time, '10:00');
  assert.equal(unchanged.status, 'Scheduled');

  // Unauthenticated actor rejected
  const unauthRes = useCrmStore.getState().updateActivityStatus(
    ev.id,
    'Completed',
    'No auth',
    'Completed',
    { user: null, directReportIds: [], tenant: alphaTenant }
  );
  assert.equal(unauthRes.ok, false);

  // Actor without calendar:edit permission rejected
  const noPermUser = {
    ...alphaExec,
    permissions: {
      ...alphaExec.permissions,
      modules: {
        ...alphaExec.permissions.modules,
        calendar: {
          ...alphaExec.permissions.modules.calendar,
          actions: ['view'],
        },
      },
    },
  };
  const noPermRes = useCrmStore.getState().updateActivityStatus(
    ev.id,
    'Completed',
    'No perm',
    'Completed',
    { user: noPermUser, directReportIds: [], tenant: alphaTenant }
  );
  assert.equal(noPermRes.ok, false);

  // Existing record remains unchanged after rejections
  const stillUnchanged = useCrmStore.getState().activities.find((a) => a.id === ev.id);
  assert.equal(stillUnchanged.status, 'Scheduled');

  // Valid authorized reschedule still succeeds
  const validRes = useCrmStore.getState().rescheduleActivity(
    ev.id,
    '2026-12-29',
    '11:30',
    'Moved safely',
    45,
    actor
  );
  assert.equal(validRes.ok, true);
  assert.equal(
    useCrmStore.getState().activities.find((a) => a.id === ev.id).date,
    '2026-12-29'
  );

  // Verify CustomerDetailsScreen, LeadDetailsScreen, LeadsListScreen pass taskActor and check !res.ok
  for (const rel of [
    'screens/sales-executive/customers/CustomerDetailsScreen.tsx',
    'screens/sales-executive/leads/LeadDetailsScreen.tsx',
    'screens/sales-executive/leads/LeadsListScreen.tsx',
  ]) {
    const src = fs.readFileSync(path.join(SRC_ROOT, rel), 'utf8');
    assert.ok(src.includes('taskActor'), `${rel} must build and pass taskActor`);
    assert.ok(src.includes('if (!res.ok)'), `${rel} must check !res.ok on updateActivityStatus`);
  }
});

console.log(`\nALL ${passed}/${passed} CALENDAR VERIFICATION TESTS PASSED`);
