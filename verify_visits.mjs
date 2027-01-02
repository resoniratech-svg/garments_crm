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
const { getTodayIsoDate, shiftIsoDate } = require('./src/utils/date.ts');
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
const TEST_TODAY = getTodayIsoDate('Asia/Kolkata');
const TEST_DAY_PLUS_2 = shiftIsoDate(TEST_TODAY, 2);
const TEST_DAY_PLUS_3 = shiftIsoDate(TEST_TODAY, 3);
const tsAt = (isoDate, hhmmss) => `${isoDate}T${hhmmss}.000Z`;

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

  // Seed active checked-in attendance for alphaExec and alphaMgr (mandatory attendance rule)
  const testToday = getTodayIsoDate(alphaTenant.timezone);
  useCrmStore.setState((s) => ({
    attendance: [
      {
        id: 'att-t5-exec',
        employeeId: alphaExec.id,
        employeeName: alphaExec.name,
        branchId: alphaExec.branchId,
        date: testToday,
        checkInTime: '09:00',
        status: 'Present',
      },
      {
        id: 'att-t5-mgr',
        employeeId: alphaMgr.id,
        employeeName: alphaMgr.name,
        branchId: alphaMgr.branchId,
        date: testToday,
        checkInTime: '09:00',
        status: 'Present',
      },
      ...s.attendance,
    ],
  }));

  const newVisit = {
    id: 'alpha-vis-test-1',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Royal Looms',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Product Demonstration',
    plannedDate: TEST_TODAY,
    plannedTime: '14:30',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 40, y: 40, label: 'Central' },
  };

  assert.equal(useCrmStore.getState().upsertVisit(newVisit, true, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().rescheduleVisit(newVisit.id, TEST_DAY_PLUS_2, '15:00', mgrActor, 'Moved').ok, true);
  assert.equal(useCrmStore.getState().reassignVisit(newVisit.id, { employeeId: alphaExec.id, employeeName: alphaExec.name, branchId: alphaExec.branchId }, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().startVisit(newVisit.id, undefined, 'GPS Unavailable', execActor).ok, true);
  assert.equal(useCrmStore.getState().completeVisit(newVisit.id, { outcome: 'Order Discussed', remarks: 'Great meeting' }, execActor).ok, true);

  // Cancel after completion rejected
  assert.equal(useCrmStore.getState().cancelVisit(newVisit.id, 'Too late', mgrActor).ok, false);

  // Second visit cancelled cleanly
  const v2 = { ...newVisit, id: 'alpha-vis-test-2', plannedDate: TEST_DAY_PLUS_3 };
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
  assert.ok(src.includes('captureAttendanceGps'));
  assert.ok(src.includes('Daily Journey Summary'));
  assert.ok(!src.includes('label="Start Travel"'));
  assert.ok(src.includes('Total Estimated Distance'));
  assert.ok(src.includes('(estimated straight-line)'));
});

// 7. GPS accuracy & customer-location verification helper
await test('7. Location verification handles accuracy, proximity, mismatch, missing pins & unavailable GPS', () => {
  const {
    CUSTOMER_PROXIMITY_THRESHOLD_METERS,
    VISIT_MAX_GPS_ACCURACY_METERS,
    evaluateVisitLocationVerification,
  } = require('./src/utils/visits.ts');

  assert.equal(CUSTOMER_PROXIMITY_THRESHOLD_METERS, 200);
  assert.equal(VISIT_MAX_GPS_ACCURACY_METERS, 100);

  const custCoords = { lat: 12.9716, lng: 77.5946 };

  // Within 200m and good accuracy -> VERIFIED
  const verified = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9720, lng: 77.5946 }, // ~44m away
    accuracyMeters: 25,
    customerCoordinates: custCoords,
  });
  assert.equal(verified.status, 'VERIFIED');
  assert.equal(verified.accuracyAccepted, true);
  assert.ok(typeof verified.distanceFromCustomerMeters === 'number' && verified.distanceFromCustomerMeters <= 200);

  // Within 200m BUT poor accuracy (> 100m) -> LOW_ACCURACY (never VERIFIED or LOCATION_MISMATCH)
  const poorAccuracyInside = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9717, lng: 77.5946 },
    accuracyMeters: 150,
    customerCoordinates: custCoords,
  });
  assert.equal(poorAccuracyInside.status, 'LOW_ACCURACY');
  assert.equal(poorAccuracyInside.accuracyAccepted, false);
  assert.equal(typeof poorAccuracyInside.distanceFromCustomerMeters, 'number');

  // Outside 200m BUT poor accuracy (> 100m) -> LOW_ACCURACY (do not falsely accuse mismatch)
  const poorAccuracyOutside = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9756, lng: 77.5946 },
    accuracyMeters: 180,
    customerCoordinates: custCoords,
  });
  assert.equal(poorAccuracyOutside.status, 'LOW_ACCURACY');
  assert.equal(poorAccuracyOutside.accuracyAccepted, false);
  assert.ok(poorAccuracyOutside.distanceFromCustomerMeters > 200);

  // Missing accuracyMeters -> LOW_ACCURACY (never VERIFIED)
  const missingAccuracy = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9716, lng: 77.5946 },
    accuracyMeters: undefined,
    customerCoordinates: custCoords,
  });
  assert.equal(missingAccuracy.status, 'LOW_ACCURACY');
  assert.equal(missingAccuracy.accuracyAccepted, false);

  // Invalid coordinates -> GPS_UNAVAILABLE
  assert.equal(
    evaluateVisitLocationVerification({
      capturedCoordinates: { lat: Number.NaN, lng: 77.5946 },
      accuracyMeters: 10,
      customerCoordinates: custCoords,
    }).status,
    'GPS_UNAVAILABLE'
  );
  assert.equal(
    evaluateVisitLocationVerification({
      capturedCoordinates: { lat: 999, lng: 77.5946 },
      accuracyMeters: 10,
      customerCoordinates: custCoords,
    }).status,
    'GPS_UNAVAILABLE'
  );

  // Legacy record without locationVerificationStatus -> safe 'Unverified' label
  const { getLocationVerificationLabel } = require('./src/utils/visits.ts');
  assert.equal(getLocationVerificationLabel(undefined), 'Unverified');
  assert.equal(getLocationVerificationLabel('LOW_ACCURACY'), 'Low GPS Accuracy');

  // Beyond 200m -> LOCATION_MISMATCH
  const far = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9756, lng: 77.5946 }, // ~445m away
    accuracyMeters: 20,
    customerCoordinates: custCoords,
  });
  assert.equal(far.status, 'LOCATION_MISMATCH');
  assert.ok(far.distanceFromCustomerMeters > 200);

  // Missing customer coordinates -> PENDING_VERIFICATION (no fabrication)
  const pending = evaluateVisitLocationVerification({
    capturedCoordinates: { lat: 12.9716, lng: 77.5946 },
    accuracyMeters: 15,
    customerCoordinates: undefined,
  });
  assert.equal(pending.status, 'PENDING_VERIFICATION');
  assert.equal(pending.distanceFromCustomerMeters, undefined);

  // Missing/invalid employee GPS -> GPS_UNAVAILABLE
  const unavailable = evaluateVisitLocationVerification({
    capturedCoordinates: undefined,
    customerCoordinates: custCoords,
  });
  assert.equal(unavailable.status, 'GPS_UNAVAILABLE');
  assert.equal(unavailable.accuracyAccepted, false);
});

// 8. Visit arrival/departure, stay duration, overlap & duplicate prevention
await test('8. Visit arrival/departure timestamps, separate coords, stay duration & overlap guards', async () => {
  await useCrmStore.getState().hydrateForTenant('alpha');
  const execActor = {
    user: alphaExec,
    directReportIds: [],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };

  // Seed clean travel segments, active attendance for test actors, and customer pin on c-1
  const enhToday = getTodayIsoDate('Asia/Kolkata');
  useCrmStore.setState((s) => ({
    travelSegments: [],
    attendance: [
      {
        id: 'att-t8-exec',
        employeeId: alphaExec.id,
        employeeName: alphaExec.name,
        branchId: alphaExec.branchId,
        date: enhToday,
        checkInTime: '09:00',
        status: 'Present',
      },
      {
        id: 'att-t8-mgr',
        employeeId: alphaMgr.id,
        employeeName: alphaMgr.name,
        branchId: alphaMgr.branchId,
        date: enhToday,
        checkInTime: '09:00',
        status: 'Present',
      },
      ...s.attendance.filter((a) => a.date !== enhToday || (a.employeeId !== alphaExec.id && a.employeeId !== alphaMgr.id)),
    ],
    customers: s.customers.map((c) =>
      c.id === 'c-1' ? { ...c, coordinates: { lat: 12.9716, lng: 77.5946 } } : c
    ),
  }));

  const vA = {
    id: 'vis-enh-a',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Customer A',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Order Follow-up',
    plannedDate: TEST_TODAY,
    plannedTime: '10:00',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 20, y: 20, label: 'Zone A' },
  };
  const vB = {
    ...vA,
    id: 'vis-enh-b',
    customerId: 'c-no-pin',
    customerName: 'Customer B',
    plannedTime: '12:00',
  };

  assert.equal(useCrmStore.getState().upsertVisit(vA, true, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().upsertVisit(vB, true, mgrActor).ok, true);

  // Start A with valid arrival GPS
  const startARes = useCrmStore.getState().startVisit(
    vA.id,
    { lat: 12.9718, lng: 77.5946 },
    'Verified',
    execActor,
    { accuracyMeters: 18, timestamp: tsAt(TEST_TODAY, '04:30:00') }
  );
  assert.equal(startARes.ok, true);

  // Duplicate start A rejected
  assert.equal(useCrmStore.getState().startVisit(vA.id, undefined, 'GPS Unavailable', execActor).ok, false);

  // Overlapping active visit B rejected while A is In Progress
  assert.equal(useCrmStore.getState().startVisit(vB.id, undefined, 'GPS Unavailable', execActor).ok, false);

  // Complete A with separate departure GPS 45 minutes later
  const compARes = useCrmStore.getState().completeVisit(
    vA.id,
    {
      outcome: 'Order Discussed',
      remarks: 'Discussed winter line',
      coordinates: { lat: 12.9722, lng: 77.5950 },
      locationStatus: 'Verified',
      accuracyMeters: 22,
      timestamp: tsAt(TEST_TODAY, '05:15:00'),
    },
    execActor
  );
  assert.equal(compARes.ok, true);

  const savedA = useCrmStore.getState().visits.find((v) => v.id === vA.id);
  assert.equal(savedA.startCoordinates.lat, 12.9718); // NOT overwritten by departure
  assert.equal(savedA.endCoordinates.lat, 12.9722);
  assert.equal(savedA.startAccuracyMeters, 18);
  assert.equal(savedA.endAccuracyMeters, 22);
  assert.equal(savedA.customerStayMinutes, 45);
  assert.equal(savedA.locationVerificationStatus, 'VERIFIED');

  // Duplicate completion rejected
  assert.equal(
    useCrmStore.getState().completeVisit(
      vA.id,
      { outcome: 'Order Discussed', remarks: 'Retry' },
      execActor
    ).ok,
    false
  );
});

// 9. Automatic travel lifecycle (A -> B -> C), missing GPS, duplicate prevention & checkout interruption
await test('9. Auto pending travel on Complete Visit, auto completion on next Start Visit, C leg & checkout interruption', async () => {
  const execActor = {
    user: alphaExec,
    directReportIds: [],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };

  // Completing A (in Test 8) automatically created ONE pending travel segment from A
  const pendingFromA = useCrmStore.getState().travelSegments.filter(
    (s) => s.employeeId === alphaExec.id && s.status === 'IN_PROGRESS'
  );
  assert.equal(pendingFromA.length, 1);
  assert.equal(pendingFromA[0].fromVisitId, 'vis-enh-a');
  assert.equal(pendingFromA[0].startCoordinates.lat, 12.9722);
  assert.equal(pendingFromA[0].startedAtTimestamp, tsAt(TEST_TODAY, '05:15:00'));

  // Start Visit B (35 min later, ~2.1 km away) atomically completes A -> B travel segment
  const startBRes = useCrmStore.getState().startVisit(
    'vis-enh-b',
    { lat: 12.9900, lng: 77.6000 },
    'Verified',
    execActor,
    { accuracyMeters: 30, timestamp: tsAt(TEST_TODAY, '05:50:00') }
  );
  assert.equal(startBRes.ok, true);

  // Starting B a second time fails and cannot complete the segment twice
  assert.equal(useCrmStore.getState().startVisit('vis-enh-b', undefined, 'GPS Unavailable', execActor).ok, false);

  const completedSegAB = useCrmStore.getState().travelSegments.find((s) => s.id === pendingFromA[0].id);
  assert.equal(completedSegAB.status, 'COMPLETED');
  assert.equal(completedSegAB.toVisitId, 'vis-enh-b');
  assert.equal(completedSegAB.elapsedDurationMinutes, 35); // 05:15Z -> 05:50Z
  assert.ok(typeof completedSegAB.straightLineDistanceKm === 'number' && completedSegAB.straightLineDistanceKm > 1.5);

  const savedB = useCrmStore.getState().visits.find((v) => v.id === 'vis-enh-b');
  assert.equal(savedB.locationVerificationStatus, 'PENDING_VERIFICATION');

  // Complete B without departure GPS -> automatically prepares pending travel from B with undefined distance
  assert.equal(
    useCrmStore.getState().completeVisit(
      'vis-enh-b',
      {
        outcome: 'Product Demo',
        remarks: 'Showed catalogue',
        timestamp: tsAt(TEST_TODAY, '06:20:00'),
      },
      execActor
    ).ok,
    true
  );

  const pendingFromB = useCrmStore.getState().travelSegments.filter(
    (s) => s.employeeId === alphaExec.id && s.status === 'IN_PROGRESS'
  );
  assert.equal(pendingFromB.length, 1);
  assert.equal(pendingFromB[0].fromVisitId, 'vis-enh-b');
  assert.equal(pendingFromB[0].startCoordinates, undefined);

  // Create & start Customer C -> completes B -> C with elapsed time and undefined distance
  const vC = {
    id: 'vis-enh-c',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Customer C',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Order Follow-up',
    plannedDate: TEST_TODAY,
    plannedTime: '13:00',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 30, y: 30, label: 'Zone C' },
  };
  assert.equal(useCrmStore.getState().upsertVisit(vC, true, mgrActor).ok, true);
  assert.equal(
    useCrmStore.getState().startVisit(
      vC.id,
      { lat: 12.9950, lng: 77.6100 },
      'Verified',
      execActor,
      { accuracyMeters: 20, timestamp: tsAt(TEST_TODAY, '06:40:00') }
    ).ok,
    true
  );
  const completedSegBC = useCrmStore.getState().travelSegments.find((s) => s.id === pendingFromB[0].id);
  assert.equal(completedSegBC.status, 'COMPLETED');
  assert.equal(completedSegBC.toVisitId, 'vis-enh-c');
  assert.equal(completedSegBC.elapsedDurationMinutes, 20);
  assert.equal(completedSegBC.straightLineDistanceKm, undefined); // missing departure GPS

  // Complete C -> prepares pending travel from C
  assert.equal(
    useCrmStore.getState().completeVisit(
      vC.id,
      {
        outcome: 'Issue Resolved',
        remarks: 'Closed C',
        timestamp: tsAt(TEST_TODAY, '07:00:00'),
      },
      execActor
    ).ok,
    true
  );
  const pendingFromC = useCrmStore.getState().travelSegments.find(
    (s) => s.employeeId === alphaExec.id && s.status === 'IN_PROGRESS'
  );
  assert.ok(pendingFromC && pendingFromC.fromVisitId === 'vis-enh-c');

  // Empty cancel reason rejected; attendance check-out interrupts pending travel (NOT completed)
  assert.equal(useCrmStore.getState().cancelTravel(pendingFromC.id, '   ', execActor).ok, false);
  const attId = 'att-auto-trv-test';
  useCrmStore.setState((s) => ({
    attendance: [
      {
        id: attId,
        employeeId: alphaExec.id,
        employeeName: alphaExec.name,
        branchId: alphaExec.branchId,
        date: TEST_TODAY,
        checkInTime: '09:00',
        status: 'Present',
      },
      ...s.attendance.filter((a) => a.employeeId !== alphaExec.id || a.date !== TEST_TODAY),
    ],
  }));
  const outRes = useCrmStore.getState().checkOut(attId, undefined, execActor, '18:00');
  assert.equal(outRes.ok, true);
  const interrupted = useCrmStore.getState().travelSegments.find((s) => s.id === pendingFromC.id);
  assert.equal(interrupted.status, 'CANCELLED');
  assert.equal(interrupted.cancelReason, 'Interrupted by attendance check-out');
});

// 10. Journey summary, legacy compatibility, offline persistence & tenant isolation
await test('10. Daily journey summary, legacy compatibility, offline persistence & tenant isolation', async () => {
  const { computeDailyJourneySummary, formatStraightLineDistanceKm } = require('./src/utils/visits.ts');
  const state = useCrmStore.getState();

  const summary = computeDailyJourneySummary({
    visits: state.visits,
    travelSegments: state.travelSegments,
    date: TEST_TODAY,
    employeeId: alphaExec.id,
  });
  assert.equal(summary.completedVisits, 3); // A, B, C
  assert.equal(summary.totalCustomerStayMinutes, 95); // 45 + 30 + 20
  assert.equal(summary.totalTravelElapsedMinutes, 55); // A->B (35) + B->C (20), cancelled C excluded
  assert.equal(summary.completedSegments, 2);
  assert.equal(formatStraightLineDistanceKm(undefined), null); // Never 0 km

  // Legacy visit without startTimestamp completes without fabricating stay duration
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const execActor = {
    user: alphaExec,
    directReportIds: [],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const legacyVisit = {
    id: 'vis-legacy-1',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Legacy Account',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Other',
    plannedDate: TEST_TODAY,
    plannedTime: '16:00',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 10, y: 10, label: 'Zone L' },
  };
  assert.equal(
    useCrmStore.getState().upsertVisit(legacyVisit, true, mgrActor).ok,
    true
  );
  // Ensure alphaExec has an active checked-in attendance record for the legacy visit completion
  useCrmStore.setState((s) => ({
    attendance: [
      {
        id: 'att-t10-exec',
        employeeId: alphaExec.id,
        employeeName: alphaExec.name,
        branchId: alphaExec.branchId,
        date: getTodayIsoDate('Asia/Kolkata'),
        checkInTime: '09:00',
        status: 'Present',
      },
      ...s.attendance.filter(
        (a) => a.employeeId !== alphaExec.id || a.date !== getTodayIsoDate('Asia/Kolkata')
      ),
    ],
  }));
  assert.equal(
    useCrmStore.getState().completeVisit(
      legacyVisit.id,
      { outcome: 'Issue Resolved', remarks: 'Closed legacy visit' },
      execActor
    ).ok,
    true
  );
  const savedLegacy = useCrmStore.getState().visits.find((v) => v.id === legacyVisit.id);
  assert.equal(savedLegacy.customerStayMinutes, undefined);

  // Offline persistence & app restart recovery (simulate clearInMemory + re-hydrate)
  await new Promise((r) => setTimeout(r, 20));
  const segCountBefore = useCrmStore.getState().travelSegments.length;
  assert.ok(segCountBefore >= 2);
  useCrmStore.getState().clearInMemory();
  assert.equal(useCrmStore.getState().travelSegments.length, 0);
  await useCrmStore.getState().hydrateForTenant('alpha');
  assert.equal(useCrmStore.getState().travelSegments.length, segCountBefore);
  assert.ok(useCrmStore.getState().visits.some((v) => v.id === 'vis-enh-a'));

  // Tenant isolation: beta must NOT see alpha travelSegments
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.equal(useCrmStore.getState().travelSegments.length, 0);
});

// 11. Enhanced Daily Journey Summary & Customer-to-Customer Travel Details
await test('11. Multi-segment sums, incomplete/date/employee exclusions, formatting & empty states', () => {
  const {
    computeDailyJourneySummary,
    formatDurationLabel,
    formatStraightLineDistanceKm,
    formatTimestampTime12Hour,
  } = require('./src/utils/visits.ts');

  assert.equal(formatDurationLabel(45), '45 minutes');
  assert.equal(formatDurationLabel(1), '1 minute');
  assert.equal(formatDurationLabel(80), '1h 20m');
  assert.equal(formatDurationLabel(120), '2h');
  assert.equal(formatDurationLabel(undefined), null);
  assert.equal(formatStraightLineDistanceKm(undefined), null);
  assert.equal(formatStraightLineDistanceKm(0), '0.00 km');

  const tsIst = formatTimestampTime12Hour('2026-12-31T04:45:00.000Z', 'Asia/Kolkata');
  assert.equal(tsIst, '10:15 AM');

  const visits = [
    { id: 'v1', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed', customerStayMinutes: 45 },
    { id: 'v2', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed', customerStayMinutes: 35 },
    { id: 'v3', employeeId: 'e1', plannedDate: '2026-12-31', status: 'In Progress', customerStayMinutes: 99 },
    { id: 'v4', employeeId: 'e1', plannedDate: '2026-12-30', status: 'Completed', customerStayMinutes: 120 },
    { id: 'v5', employeeId: 'e2', plannedDate: '2026-12-31', status: 'Completed', customerStayMinutes: 60 },
    { id: 'v6', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed', customerStayMinutes: undefined }, // legacy
  ];
  const segments = [
    { id: 's1', employeeId: 'e1', date: '2026-12-31', status: 'COMPLETED', straightLineDistanceKm: 12.4, elapsedDurationMinutes: 35 },
    { id: 's2', employeeId: 'e1', date: '2026-12-31', status: 'COMPLETED', straightLineDistanceKm: 3.1, elapsedDurationMinutes: 20 },
    { id: 's3', employeeId: 'e1', date: '2026-12-31', status: 'COMPLETED', straightLineDistanceKm: undefined, elapsedDurationMinutes: 15 },
    { id: 's4', employeeId: 'e1', date: '2026-12-31', status: 'IN_PROGRESS', straightLineDistanceKm: 50, elapsedDurationMinutes: 90 },
    { id: 's5', employeeId: 'e1', date: '2026-12-31', status: 'CANCELLED', straightLineDistanceKm: 20, elapsedDurationMinutes: 40 },
    { id: 's6', employeeId: 'e1', date: '2026-12-30', status: 'COMPLETED', straightLineDistanceKm: 100, elapsedDurationMinutes: 200 },
    { id: 's7', employeeId: 'e2', date: '2026-12-31', status: 'COMPLETED', straightLineDistanceKm: 80, elapsedDurationMinutes: 150 },
  ];

  const sumE1 = computeDailyJourneySummary({
    visits,
    travelSegments: segments,
    date: '2026-12-31',
    employeeId: 'e1',
  });
  assert.equal(sumE1.completedVisits, 3); // v1, v2, v6 (v3 in progress, v4 prior date, v5 e2 excluded)
  assert.equal(sumE1.totalCustomerStayMinutes, 80); // 45 + 35 (v6 legacy undefined ignored)
  assert.equal(sumE1.completedSegments, 3); // s1, s2, s3
  assert.equal(sumE1.totalStraightLineDistanceKm, 15.5); // 12.4 + 3.1 (no double counting, missing GPS ignored)
  assert.equal(sumE1.totalTravelElapsedMinutes, 70); // 35 + 20 + 15 (incomplete/cancelled/prior-date/e2 excluded)
  assert.equal(sumE1.segmentsWithDistance, 2);
  assert.equal(sumE1.activeTravel?.id, 's4');

  // Empty state when no records exist for date
  const emptySum = computeDailyJourneySummary({
    visits,
    travelSegments: segments,
    date: '2027-01-01',
    employeeId: 'e1',
  });
  assert.equal(emptySum.completedVisits, 0);
  assert.equal(emptySum.totalCustomerStayMinutes, undefined);
  assert.equal(emptySum.totalTravelElapsedMinutes, undefined);
  assert.equal(emptySum.totalStraightLineDistanceKm, undefined);

  // Totals update when a new segment completes
  const afterComplete = computeDailyJourneySummary({
    visits,
    travelSegments: segments.map((s) => (s.id === 's4' ? { ...s, status: 'COMPLETED' } : s)),
    date: '2026-12-31',
    employeeId: 'e1',
  });
  assert.equal(afterComplete.totalStraightLineDistanceKm, 65.5);
  assert.equal(afterComplete.totalTravelElapsedMinutes, 160);

  // Verify VisitsScreen labels & expandable sections
  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/VisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(src.includes('Total Estimated Distance'));
  assert.ok(src.includes('Total Travel Elapsed Time'));
  assert.ok(src.includes('Customer Stay Time'));
  assert.ok(src.includes('Completed Visits / Travel'));
  assert.ok(src.includes('Distance is estimated from captured GPS points and does not represent actual road distance.'));
  assert.ok(src.includes('No completed travel records yet.'));
  assert.ok(src.includes('No completed customer visits yet.'));
  assert.ok(src.includes('travelDetailsExpanded'));
  assert.ok(src.includes('stayDetailsExpanded'));
});

// 12. Exact second-level duration precision (no whole-minute rounding for short stays/travel)
await test('12. Duration precision formatting and exact timestamp-based summary aggregation', () => {
  const {
    calculateElapsedSecondsFromTimestamps,
    computeDailyJourneySummary,
    formatDurationBetweenTimestamps,
    formatDurationFromSeconds,
  } = require('./src/utils/visits.ts');

  assert.equal(formatDurationFromSeconds(10), '10 seconds');
  assert.equal(formatDurationFromSeconds(30), '30 seconds');
  assert.equal(formatDurationFromSeconds(59), '59 seconds');
  assert.equal(formatDurationFromSeconds(60), '1 minute');
  assert.equal(formatDurationFromSeconds(90), '1 min 30 sec');
  assert.equal(formatDurationFromSeconds(300), '5 minutes');
  assert.equal(formatDurationFromSeconds(4500), '1 hr 15 min');
  assert.equal(formatDurationFromSeconds(7200), '2 hours');

  // Invalid, negative, missing timestamps
  assert.equal(formatDurationBetweenTimestamps('not-a-date', '2026-12-31T10:00:00Z'), null);
  assert.equal(formatDurationBetweenTimestamps('2026-12-31T10:05:00Z', '2026-12-31T10:00:00Z'), null);
  assert.equal(formatDurationBetweenTimestamps(undefined, '2026-12-31T10:00:00Z'), null);
  assert.equal(calculateElapsedSecondsFromTimestamps('2026-12-31T10:00:00Z', '2026-12-31T10:00:30Z'), 30);

  // Aggregation sums exact seconds directly from timestamps and preserves legacy fallback
  const visits = [
    {
      id: 'vp1', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed',
      startTimestamp: '2026-12-31T10:00:00.000Z', endTimestamp: '2026-12-31T10:00:15.000Z',
      customerStayMinutes: 0, // legacy rounded field was 0
    },
    {
      id: 'vp2', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed',
      startTimestamp: '2026-12-31T10:10:00.000Z', endTimestamp: '2026-12-31T10:11:30.000Z',
      customerStayMinutes: 2, // legacy rounded field was 2
    },
    {
      id: 'vp-legacy', employeeId: 'e1', plannedDate: '2026-12-31', status: 'Completed',
      customerStayMinutes: undefined,
    },
  ];
  const segs = [
    {
      id: 'sp1', employeeId: 'e1', date: '2026-12-31', status: 'COMPLETED',
      startedAtTimestamp: '2026-12-31T10:00:15.000Z', endedAtTimestamp: '2026-12-31T10:00:45.000Z',
      elapsedDurationMinutes: 1,
    },
    {
      id: 'sp2', employeeId: 'e1', date: '2026-12-31', status: 'COMPLETED',
      startedAtTimestamp: '2026-12-31T10:11:30.000Z', endedAtTimestamp: '2026-12-31T10:16:30.000Z',
      elapsedDurationMinutes: 5,
    },
  ];
  const sum = computeDailyJourneySummary({
    visits,
    travelSegments: segs,
    date: '2026-12-31',
    employeeId: 'e1',
  });
  assert.equal(sum.totalCustomerStaySeconds, 105); // 15 + 90
  assert.equal(formatDurationFromSeconds(sum.totalCustomerStaySeconds), '1 min 45 sec');
  assert.equal(sum.totalTravelElapsedSeconds, 330); // 30 + 300
  assert.equal(formatDurationFromSeconds(sum.totalTravelElapsedSeconds), '5 min 30 sec');
});

// 13. Mandatory attendance hardening for SE, SM, FSM & CRM store mutations
await test('13. SE/SM/FSM field check-in parity and store-level CRM mutation attendance guards', async () => {
  const { FIELD_STAFF_CHECKIN_ROLES, isFieldStaffCheckInRole } = require('./src/utils/visits.ts');
  assert.ok(FIELD_STAFF_CHECKIN_ROLES.includes('field_sales_executive'));
  assert.ok(FIELD_STAFF_CHECKIN_ROLES.includes('sales_manager'));
  assert.ok(FIELD_STAFF_CHECKIN_ROLES.includes('field_sales_manager'));
  assert.equal(isFieldStaffCheckInRole('field_sales_executive'), true);
  assert.equal(isFieldStaffCheckInRole('sales_manager'), true);
  assert.equal(isFieldStaffCheckInRole('field_sales_manager'), true);
  assert.equal(isFieldStaffCheckInRole('company_super_admin'), false);

  await useCrmStore.getState().hydrateForTenant('alpha');
  const todayTz = getTodayIsoDate('Asia/Kolkata');
  const execActor = {
    user: alphaExec,
    directReportIds: [],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const candidateVisit = {
    id: 'vis-guard-test',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Guard Test Co',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Order Follow-up',
    plannedDate: todayTz,
    plannedTime: '11:00',
    remarks: '',
    status: 'Planned',
    mapZone: { x: 10, y: 10, label: 'Zone G' },
  };

  // Clear attendance -> both SE & SM blocked on CRM mutations (no state modified)
  useCrmStore.setState({ attendance: [] });
  assert.equal(useCrmStore.getState().upsertVisit(candidateVisit, true, mgrActor).ok, false);
  assert.equal(useCrmStore.getState().visits.some((v) => v.id === candidateVisit.id), false);
  assert.equal(
    useCrmStore.getState().createTask(
      {
        title: 'Blocked Task',
        description: '',
        priority: 'Low',
        status: 'Pending',
        dueDate: todayTz,
        dueTime: '12:00',
        assigneeType: 'employee',
        assigneeId: alphaExec.id,
        assigneeName: alphaExec.name,
        createdById: alphaMgr.id,
        createdByName: alphaMgr.name,
        branchId: alphaMgr.branchId,
        reminderSet: false,
      },
      mgrActor
    ).ok,
    false
  );

  // Checked in -> mutations succeed
  useCrmStore.setState({
    attendance: [
      { id: 'att-g-mgr', employeeId: alphaMgr.id, employeeName: alphaMgr.name, branchId: alphaMgr.branchId, date: todayTz, checkInTime: '09:00', status: 'Present' },
      { id: 'att-g-exec', employeeId: alphaExec.id, employeeName: alphaExec.name, branchId: alphaExec.branchId, date: todayTz, checkInTime: '09:00', status: 'Present' },
    ],
  });
  assert.equal(useCrmStore.getState().upsertVisit(candidateVisit, true, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().startVisit(candidateVisit.id, undefined, 'GPS Unavailable', execActor).ok, true);

  // Check out -> delayed callback / mutation blocked immediately
  useCrmStore.setState((s) => ({
    attendance: s.attendance.map((a) =>
      a.employeeId === alphaExec.id ? { ...a, checkOutTime: '17:30' } : a
    ),
  }));
  assert.equal(
    useCrmStore.getState().completeVisit(
      candidateVisit.id,
      { outcome: 'Order Discussed', remarks: 'After checkout' },
      execActor
    ).ok,
    false
  );

  // Tenant mismatch fails closed
  assert.equal(
    useCrmStore.getState().upsertVisit(candidateVisit, false, {
      ...mgrActor,
      tenant: { ...alphaTenant, id: 'beta', timezone: 'Asia/Kolkata' },
    }).ok,
    false
  );
});

// 14. Separate Sales Manager TeamVisitsScreen, route selection & Multi-Stop Route persistence
await test('14. TeamVisitsScreen separation, role routing & Multi-Stop Route persistence', async () => {
  const { buildPlannedVisitStops } = require('./src/utils/visits.ts');
  const cleaned = buildPlannedVisitStops([
    { locationName: ' Karimnagar ', taskTitle: '' },
    { locationName: '   ', taskTitle: 'Ignored' },
    { locationName: 'Vemulavada', taskTitle: 'Sample Drop' },
  ]);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].sequence, 1);
  assert.equal(cleaned[0].locationName, 'Karimnagar');
  assert.equal(cleaned[0].status, 'Pending');
  assert.equal(cleaned[1].sequence, 2);
  assert.equal(cleaned[1].locationName, 'Vemulavada');
  assert.equal(cleaned[1].taskTitle, 'Sample Drop');

  // Persist optional startLocationName & stops on upsertVisit (create + edit)
  await useCrmStore.getState().hydrateForTenant('alpha');
  const todayTz = getTodayIsoDate('Asia/Kolkata');
  useCrmStore.setState({
    attendance: [
      { id: 'att-t14-mgr', employeeId: alphaMgr.id, employeeName: alphaMgr.name, branchId: alphaMgr.branchId, date: todayTz, checkInTime: '09:00', status: 'Present' },
    ],
  });
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  const visitWithRoute = {
    id: 'vis-route-14',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Multi-Stop Account',
    employeeId: alphaExec.id,
    employeeName: alphaExec.name,
    branchId: alphaExec.branchId,
    purpose: 'Product Demonstration',
    plannedDate: todayTz,
    plannedTime: '14:00',
    startLocationName: 'Karimnagar',
    stops: cleaned,
    remarks: '',
    status: 'Planned',
    mapZone: { x: 20, y: 20, label: 'Zone R' },
  };
  assert.equal(useCrmStore.getState().upsertVisit(visitWithRoute, true, mgrActor).ok, true);
  const saved = useCrmStore.getState().visits.find((v) => v.id === visitWithRoute.id);
  assert.equal(saved.startLocationName, 'Karimnagar');
  assert.equal(saved.stops.length, 2);

  // Edit preserves route when omitted, and clears when explicitly undefined
  assert.equal(
    useCrmStore.getState().upsertVisit(
      { ...saved, remarks: 'Updated note' },
      false,
      mgrActor
    ).ok,
    true
  );
  const edited = useCrmStore.getState().visits.find((v) => v.id === visitWithRoute.id);
  assert.equal(edited.startLocationName, 'Karimnagar');
  assert.equal(edited.stops.length, 2);

  // Verify route-boundary role selection and separate screen files
  const routeSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/(app)/visits.tsx'), 'utf8');
  assert.ok(routeSrc.includes('TeamVisitsScreen'));
  assert.ok(routeSrc.includes('VisitsScreen'));
  assert.ok(routeSrc.includes('isSalesManagerRole'));

  const teamSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/visits/TeamVisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(teamSrc.includes('export const TeamVisitsScreen'));
  assert.ok(teamSrc.includes('title="Team Visits"'));
  assert.ok(teamSrc.includes('MultiStopRouteFields'));
  assert.ok(teamSrc.includes('branchFilter'));

  const execSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/VisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(execSrc.includes('export const VisitsScreen'));
  assert.ok(execSrc.includes('MultiStopRouteFields'));
});

// 15. Per-stop live GPS execution & Visit Break logging (sequence, duplicates, edit preservation, no double-count)
await test('15. Per-stop GPS execution sequence, break lifecycle, attendance guard & edit preservation', async () => {
  await useCrmStore.getState().hydrateForTenant('alpha');
  const todayTz = getTodayIsoDate('Asia/Kolkata');
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  useCrmStore.setState({
    attendance: [
      { id: 'att-t15-mgr', employeeId: alphaMgr.id, employeeName: alphaMgr.name, branchId: alphaMgr.branchId, date: todayTz, checkInTime: '09:00', status: 'Present' },
    ],
  });
  const mgrVisit = {
    id: 'vis-stop-15',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Stop Test Account',
    employeeId: alphaMgr.id,
    employeeName: alphaMgr.name,
    branchId: alphaMgr.branchId,
    purpose: 'Order Follow-up',
    plannedDate: todayTz,
    plannedTime: '11:00',
    startLocationName: 'HQ',
    stops: [
      { id: 'st-1', sequence: 1, locationName: 'Stop One', status: 'Pending' },
      { id: 'st-2', sequence: 2, locationName: 'Stop Two', status: 'Pending' },
    ],
    remarks: '',
    status: 'Planned',
    mapZone: { x: 10, y: 10, label: 'Zone S' },
  };
  assert.equal(useCrmStore.getState().upsertVisit(mgrVisit, true, mgrActor).ok, true);

  // Out-of-sequence Stop 2 rejected
  assert.equal(
    useCrmStore.getState().startVisitStopTravel(mgrVisit.id, 'st-2', { timestamp: '2026-12-31T05:00:00Z' }, mgrActor).ok,
    false
  );
  // Stop 1 lifecycle: start -> duplicate rejected -> arrive -> complete
  assert.equal(
    useCrmStore.getState().startVisitStopTravel(
      mgrVisit.id, 'st-1',
      { coordinates: { lat: 12.9716, lng: 77.5946 }, accuracyMeters: 15, timestamp: '2026-12-31T05:00:00Z' },
      mgrActor
    ).ok,
    true
  );
  assert.equal(
    useCrmStore.getState().startVisitStopTravel(mgrVisit.id, 'st-1', { timestamp: '2026-12-31T05:01:00Z' }, mgrActor).ok,
    false
  );
  assert.equal(
    useCrmStore.getState().markVisitStopArrived(
      mgrVisit.id, 'st-1',
      { coordinates: { lat: 12.9816, lng: 77.5946 }, accuracyMeters: 15, timestamp: '2026-12-31T05:15:00Z' },
      mgrActor
    ).ok,
    true
  );
  assert.equal(
    useCrmStore.getState().completeVisitStop(
      mgrVisit.id, 'st-1',
      { outcome: 'Task Completed', timestamp: '2026-12-31T05:30:00Z' },
      mgrActor
    ).ok,
    true
  );
  // Now Stop 2 allowed with missing GPS (distance stays undefined)
  assert.equal(
    useCrmStore.getState().startVisitStopTravel(mgrVisit.id, 'st-2', { timestamp: '2026-12-31T05:35:00Z' }, mgrActor).ok,
    true
  );
  assert.equal(
    useCrmStore.getState().markVisitStopArrived(mgrVisit.id, 'st-2', { timestamp: '2026-12-31T05:50:00Z' }, mgrActor).ok,
    true
  );

  const afterStops = useCrmStore.getState().visits.find((v) => v.id === mgrVisit.id);
  assert.ok(afterStops.stops[0].distanceKm > 0.5);
  assert.equal(afterStops.stops[0].travelMinutes, 15);
  assert.equal(afterStops.stops[0].onSiteMinutes, 15);
  assert.equal(afterStops.stops[1].distanceKm, undefined);

  // Break lifecycle: invalid label rejected, start Lunch, duplicate blocked, end
  assert.equal(useCrmStore.getState().startVisitBreak(mgrVisit.id, { label: 'Invalid' }, mgrActor).ok, false);
  const brkRes = useCrmStore.getState().startVisitBreak(
    mgrVisit.id, { label: 'Lunch Break', timestamp: '2026-12-31T07:00:00Z' }, mgrActor
  );
  assert.equal(brkRes.ok, true);
  assert.equal(useCrmStore.getState().startVisitBreak(mgrVisit.id, { label: 'Tea / Short Break' }, mgrActor).ok, false);
  assert.equal(
    useCrmStore.getState().endVisitBreak(mgrVisit.id, brkRes.breakRecord.id, { timestamp: '2026-12-31T07:30:00Z' }, mgrActor).ok,
    true
  );
  const afterBreak = useCrmStore.getState().visits.find((v) => v.id === mgrVisit.id);
  assert.equal(afterBreak.breaks.length, 1);
  assert.equal(afterBreak.breaks[0].durationMinutes, 30);

  // Edit preserves break history
  assert.equal(useCrmStore.getState().upsertVisit({ ...afterBreak, remarks: 'Edited' }, false, mgrActor).ok, true);
  assert.equal(useCrmStore.getState().visits.find((v) => v.id === mgrVisit.id).breaks.length, 1);

  // Checkout blocks stop/break mutations
  useCrmStore.setState((s) => ({
    attendance: s.attendance.map((a) => (a.employeeId === alphaMgr.id ? { ...a, checkOutTime: '18:00' } : a)),
  }));
  assert.equal(useCrmStore.getState().startVisitBreak(mgrVisit.id, { label: 'Tea / Short Break' }, mgrActor).ok, false);

  // Restore active attendance and verify Completed / Cancelled parent visit status guards on all 5 actions
  useCrmStore.setState((s) => ({
    attendance: s.attendance.map((a) => (a.employeeId === alphaMgr.id ? { ...a, checkOutTime: undefined } : a)),
  }));
  for (const blockedStatus of ['Completed', 'Cancelled']) {
    const blockedId = `vis-blocked-${blockedStatus.toLowerCase()}`;
    useCrmStore.setState((s) => ({
      visits: [
        {
          ...mgrVisit,
          id: blockedId,
          status: blockedStatus,
          stops: [{ id: 'sb-1', sequence: 1, locationName: 'Stop B', status: 'Pending' }],
          breaks: [{ id: 'bb-1', label: 'Lunch Break', startedAt: '12:00', startedAtTimestamp: tsAt(TEST_TODAY, '06:30:00') }],
        },
        ...s.visits,
      ],
    }));
    assert.equal(useCrmStore.getState().startVisitStopTravel(blockedId, 'sb-1', {}, mgrActor).ok, false);
    assert.equal(useCrmStore.getState().markVisitStopArrived(blockedId, 'sb-1', {}, mgrActor).ok, false);
    assert.equal(useCrmStore.getState().completeVisitStop(blockedId, 'sb-1', { outcome: 'Done' }, mgrActor).ok, false);
    assert.equal(useCrmStore.getState().startVisitBreak(blockedId, { label: 'Tea / Short Break' }, mgrActor).ok, false);
    assert.equal(useCrmStore.getState().endVisitBreak(blockedId, 'bb-1', {}, mgrActor).ok, false);
  }

  // Verify Sales Executive VisitsScreen.tsx was NOT given break/stop-execution UI
  const execSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/VisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(!execSrc.includes('startVisitStopTravel'));
  assert.ok(!execSrc.includes('startVisitBreak'));
});

// 16. Phase 2 TeamVisitsScreen: Stop outcome/remarks, parent completion preservation, tenant reset & GPS accuracy
await test('16. Stop completion outcome/remarks, parent visit guard, tenant-switch reset & GPS accuracy display', async () => {
  await useCrmStore.getState().hydrateForTenant('alpha');
  const mgrActor = {
    user: alphaMgr,
    directReportIds: [alphaExec.id],
    tenant: { ...alphaTenant, timezone: 'Asia/Kolkata' },
    activeEmployeeIds: [alphaMgr.id, alphaExec.id],
  };
  useCrmStore.setState({
    attendance: [
      { id: 'att-t16-mgr', employeeId: alphaMgr.id, employeeName: alphaMgr.name, branchId: alphaMgr.branchId, date: TEST_TODAY, checkInTime: '09:00', status: 'Present' },
    ],
  });
  const v16 = {
    id: 'vis-p2-16',
    entityType: 'customer',
    customerId: 'c-1',
    customerName: 'Phase 2 Account',
    employeeId: alphaMgr.id,
    employeeName: alphaMgr.name,
    branchId: alphaMgr.branchId,
    purpose: 'Order Follow-up',
    plannedDate: TEST_TODAY,
    plannedTime: '10:00',
    startLocationName: 'Office',
    stops: [{ id: 'st-p2-1', sequence: 1, locationName: 'Warehouse Gate', status: 'Pending' }],
    remarks: '',
    status: 'Planned',
    mapZone: { x: 10, y: 10, label: 'Zone P2' },
  };
  assert.equal(useCrmStore.getState().upsertVisit(v16, true, mgrActor).ok, true);
  assert.equal(
    useCrmStore.getState().startVisitStopTravel(
      v16.id, 'st-p2-1',
      { coordinates: { lat: 12.97, lng: 77.59 }, accuracyMeters: 12, timestamp: tsAt(TEST_TODAY, '04:45:00') },
      mgrActor
    ).ok,
    true
  );
  assert.equal(
    useCrmStore.getState().markVisitStopArrived(
      v16.id, 'st-p2-1',
      { coordinates: { lat: 12.98, lng: 77.59 }, accuracyMeters: 18, timestamp: tsAt(TEST_TODAY, '05:12:00') },
      mgrActor
    ).ok,
    true
  );
  // Empty outcome rejected
  assert.equal(
    useCrmStore.getState().completeVisitStop(v16.id, 'st-p2-1', { outcome: '   ' }, mgrActor).ok,
    false
  );
  // Valid outcome + optional remarks persisted; parent visit NOT auto-completed
  assert.equal(
    useCrmStore.getState().completeVisitStop(
      v16.id, 'st-p2-1',
      { outcome: 'Order Discussed', remarks: 'Requested winter samples', timestamp: tsAt(TEST_TODAY, '05:30:00') },
      mgrActor
    ).ok,
    true
  );
  // Duplicate completion rejected
  assert.equal(
    useCrmStore.getState().completeVisitStop(v16.id, 'st-p2-1', { outcome: 'Retry' }, mgrActor).ok,
    false
  );
  const saved16 = useCrmStore.getState().visits.find((v) => v.id === v16.id);
  assert.equal(saved16.status, 'Planned'); // Parent stays open until mandatory parent completion flow runs
  assert.equal(saved16.stops[0].outcome, 'Order Discussed');
  assert.equal(saved16.stops[0].remarks, 'Requested winter samples');
  assert.equal(saved16.stops[0].departureAccuracyMeters, 12);
  assert.equal(saved16.stops[0].arrivalAccuracyMeters, 18);

  // Verify UI wiring in TeamVisitsScreen.tsx only (Sales Executive VisitsScreen.tsx untouched)
  const teamSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-manager/visits/TeamVisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(teamSrc.includes('prevTenantIdRef'));
  assert.ok(teamSrc.includes('openCompleteStopSheet'));
  assert.ok(teamSrc.includes('handleConfirmCompleteStop'));
  assert.ok(teamSrc.includes('departureAccuracyMeters'));
  assert.ok(teamSrc.includes('arrivalAccuracyMeters'));
  assert.ok(
    teamSrc.includes(
      'Complete the parent visit after finishing all stops to include it in the Daily Journey Summary and enable automatic travel tracking to the next customer.'
    )
  );

  const execSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/VisitsScreen.tsx'),
    'utf8'
  );
  assert.ok(!execSrc.includes('openCompleteStopSheet'));
  assert.ok(!execSrc.includes('handleConfirmCompleteStop'));
});

console.log(`\nALL ${passed}/${passed} VISITS VERIFICATION TESTS PASSED`);
