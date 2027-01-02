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

const locationMock = {
  permissionStatus: 'denied',
  servicesEnabled: true,
  position: null,
  positionError: null,
  geocodeResult: [],
  geocodeError: null,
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
      requestForegroundPermissionsAsync: async () => ({ status: locationMock.permissionStatus }),
      hasServicesEnabledAsync: async () => locationMock.servicesEnabled,
      getCurrentPositionAsync: async () => {
        if (locationMock.positionError) throw locationMock.positionError;
        if (!locationMock.position) throw new Error('unavailable');
        return locationMock.position;
      },
      reverseGeocodeAsync: async () => {
        if (locationMock.geocodeError) throw locationMock.geocodeError;
        return locationMock.geocodeResult;
      },
    };
  }
  if (request === 'react-native') {
    return {
      Platform: { OS: 'android' },
      Linking: { canOpenURL: async () => false, openURL: async () => {} },
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

const compileTs = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  });
  module._compile(outputText, filename);
};
req.extensions['.ts'] = compileTs;
req.extensions['.tsx'] = compileTs;

const attUtil = req(path.join(SRC_ROOT, 'utils/attendance.ts'));
const { getTodayIsoDate, shiftIsoDate } = req(path.join(SRC_ROOT, 'utils/date.ts'));
const { DEMO_USERS } = req(path.join(SRC_ROOT, 'data/users.ts'));
const { DEFAULT_TENANT: ALPHA_TENANT } = req(path.join(SRC_ROOT, 'data/tenants.ts'));
const { useCrmStore } = req(path.join(SRC_ROOT, 'store/useCrmStore.ts'));

const today = getTodayIsoDate();
const yesterday = shiftIsoDate(today, -1);

let utilPassed = 0;
const ok = (cond, msg) => { assert.equal(cond, true, msg); utilPassed += 1; };

// 1. Thresholds & time validation
ok(!attUtil.isLateCheckIn('09:30'), '09:30 is NOT late');
ok(attUtil.isLateCheckIn('09:31'), '09:31 IS late');
ok(attUtil.isLateCheckIn('10:00'), '10:00 IS late');
ok(attUtil.getCheckInStatus('09:30') === 'Present', '09:30 -> Present');
ok(attUtil.getCheckInStatus('09:31') === 'Late Arrival', '09:31 -> Late Arrival');
ok(attUtil.isEarlyCheckOut('16:59'), '16:59 IS early checkout');
ok(!attUtil.isEarlyCheckOut('17:00'), '17:00 is NOT early checkout');
ok(!attUtil.isEarlyCheckOut('17:15'), '17:15 is NOT early checkout');
ok(attUtil.getCheckOutStatus('16:59') === 'Early Check-Out', '16:59 -> Early Check-Out');
ok(attUtil.getCheckOutStatus('17:00') === 'Checked Out', '17:00 -> Checked Out');
ok(attUtil.isValidAttendanceTime('00:00'), '00:00 valid');
ok(attUtil.isValidAttendanceTime('23:59'), '23:59 valid');
ok(!attUtil.isValidAttendanceTime('24:00'), '24:00 invalid');
ok(!attUtil.isValidAttendanceTime('18:60'), '18:60 invalid');
ok(!attUtil.isValidAttendanceTime('6:30 PM'), '6:30 PM invalid');

// 2. KPI calculations (mutually exclusive, no double counting)
const sample = [
  { id: 'r1', employeeId: 'e1', employeeName: 'Alice, "A"', branchId: 'b1', branchName: 'HQ\nMain', date: today, checkInTime: '09:10', status: 'Present', locationStatus: 'Verified', coordinates: { lat: 12.97, lng: 77.64 } },
  { id: 'r2', employeeId: 'e2', employeeName: 'Bob', branchId: 'b1', branchName: 'HQ', date: today, checkInTime: '09:45', status: 'Late Arrival', locationStatus: 'Verified' },
  { id: 'r3', employeeId: 'e3', employeeName: 'Carol', branchId: 'b1', branchName: 'HQ', date: yesterday, checkInTime: '09:00', status: 'Missed Check-Out', locationStatus: 'GPS Unavailable', correctionRequested: { requestedCheckOut: '18:30', reason: 'Forgot', approvalStatus: 'Pending' } },
  { id: 'r4', employeeId: 'e4', employeeName: 'Dan', branchId: 'b1', branchName: 'HQ', date: yesterday, checkInTime: '09:15', checkOutTime: '17:30', status: 'Checked Out', locationStatus: 'Verified' },
];
assert.deepEqual(attUtil.computeAttendanceKpis(sample), {
  recordsInScope: 4,
  onTimeCheckIns: 2,
  exceptions: 2,
  pendingCorrections: 1,
});
assert.deepEqual(attUtil.computeAttendanceKpis([]), {
  recordsInScope: 0,
  onTimeCheckIns: 0,
  exceptions: 0,
  pendingCorrections: 0,
});
utilPassed += 2;

// 3. Exact 9-column RFC-4180 CSV
const csv = attUtil.buildAttendanceCsvContent(sample);
assert.equal(csv.split('\n')[0], '"Date","Employee","Branch","Check-In","Check-Out","Location Status","Coordinates","Status","Correction"');
ok(csv.includes('"Alice, ""A"""'), 'escapes comma and double quotes');
ok(csv.includes('"HQ\nMain"'), 'quotes newline');
ok(csv.includes('"12.97, 77.64"'), 'exports coordinates');
ok(csv.includes('"18:30 (Pending)"'), 'exports correction info');
assert.equal(attUtil.buildAttendanceCsvContent([]).split('\n').length, 1, 'empty export has header only');
utilPassed += 2;

console.log(`ATTENDANCE_UTILS_PASSED=${utilPassed}`);

// 4. Production store security & workflow tests
let storePassed = 0;
const sCheck = (cond, msg) => { assert.equal(cond, true, msg); storePassed += 1; };

await useCrmStore.getState().hydrateForTenant('alpha');
const vikram = DEMO_USERS.find((u) => u.email === 'vikram.d@companyalpha.com');
const siddharth = DEMO_USERS.find((u) => u.email === 'siddharth.n@companyalpha.com');
const priya = DEMO_USERS.find((u) => u.email === 'priya.p@companyalpha.com');
const inactive = { ...siddharth, id: 'alpha-u-inactive', status: 'inactive' };
const vikramActor = { user: vikram, directReportIds: [siddharth.id, priya.id], tenant: ALPHA_TENANT };
const siddharthActor = { user: siddharth, directReportIds: [], tenant: ALPHA_TENANT };
const inactiveActor = { user: inactive, directReportIds: [], tenant: ALPHA_TENANT };

// Missing actor rejected on all 4 actions
sCheck(!useCrmStore.getState().checkIn({ employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'Bengaluru HQ', locationStatus: 'Verified' }, undefined).ok, 'checkIn without actor rejected');
sCheck(!useCrmStore.getState().checkOut('att-1', undefined, undefined).ok, 'checkOut without actor rejected');
sCheck(!useCrmStore.getState().requestAttendanceCorrection('att-1', '18:30', 'Forgot', undefined).ok, 'requestCorrection without actor rejected');
sCheck(!useCrmStore.getState().reviewAttendanceCorrection('att-1', 'Approved', undefined).ok, 'reviewCorrection without actor rejected');

// Cross-tenant, inactive, cross-employee check-in rejected
sCheck(!useCrmStore.getState().checkIn({ employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' }, { ...siddharthActor, tenant: { ...ALPHA_TENANT, id: 'beta' } }).ok, 'tenant mismatch rejected');
sCheck(!useCrmStore.getState().checkIn({ employeeId: inactive.id, employeeName: inactive.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' }, inactiveActor).ok, 'inactive check-in rejected');
sCheck(!useCrmStore.getState().checkIn({ employeeId: priya.id, employeeName: priya.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' }, siddharthActor).ok, 'SE cannot check in for Priya');

// Clear existing attendance for today for test determinism inside in-memory state only
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));

// Approved full-day leave blocks check-in
const leaveRes = useCrmStore.getState().applyLeave({
  tenantId: 'alpha',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  reportingManagerId: vikram.id,
  branchId: 'alpha-b1',
  leaveType: 'Casual',
  dayMode: 'Full Day',
  fromDate: today,
  toDate: today,
  reason: 'Personal',
}, siddharthActor);
useCrmStore.getState().reviewLeave(leaveRes.leave.id, 'Approved', vikramActor);
sCheck(!useCrmStore.getState().checkIn({ employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' }, siddharthActor).ok, 'approved full-day leave blocks check-in');

// Cancel leave so Siddharth can check in
useCrmStore.getState().cancelLeave(leaveRes.leave.id, siddharthActor);
const ciRes = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
  coordinates: { lat: 12.9716, lng: 77.6412 },
  accuracyMeters: 12,
  timeOverride: '09:30',
}, siddharthActor);
sCheck(ciRes.ok && ciRes.record.status === 'Present', '09:30 check-in is Present');
sCheck(!useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
}, siddharthActor).ok, 'duplicate check-in blocked');

// Cross-employee check-out blocked
sCheck(!useCrmStore.getState().checkOut(ciRes.record.id, undefined, vikramActor).ok, 'SM cannot check out for Siddharth');

// Pre-seed checkOutCoordinates then test checkOut with undefined preserves it
useCrmStore.setState((s) => ({
  attendance: s.attendance.map((a) =>
    a.id === ciRes.record.id ? { ...a, checkOutCoordinates: { lat: 12.95, lng: 77.62 } } : a
  ),
}));
const coRes = useCrmStore.getState().checkOut(ciRes.record.id, undefined, siddharthActor, '16:59');
sCheck(coRes.ok && coRes.record.status === 'Early Check-Out', '16:59 checkout is Early Check-Out');
sCheck(coRes.record.checkOutCoordinates?.lat === 12.95, 'undefined new coords preserves existing checkOutCoordinates');
sCheck(!useCrmStore.getState().checkOut(ciRes.record.id, undefined, siddharthActor, '18:00').ok, 'duplicate check-out blocked');

// Correction workflow on open shift (Vikram's own shift)
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === vikram.id && a.date === today)),
}));
const vCi = useCrmStore.getState().checkIn({
  employeeId: vikram.id,
  employeeName: vikram.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
  timeOverride: '09:45',
}, vikramActor);
sCheck(vCi.ok && vCi.record.status === 'Late Arrival', '09:45 SM personal check-in is Late Arrival');
sCheck(!useCrmStore.getState().requestAttendanceCorrection(vCi.record.id, '25:00', 'Bad time', vikramActor).ok, 'invalid correction time rejected');
sCheck(!useCrmStore.getState().requestAttendanceCorrection(vCi.record.id, '18:30', '   ', vikramActor).ok, 'empty correction reason rejected');
sCheck(!useCrmStore.getState().requestAttendanceCorrection(vCi.record.id, '18:30', 'Attempt', siddharthActor).ok, 'SE cannot request correction for SM');

const notifBefore = useCrmStore.getState().notifications.length;
sCheck(useCrmStore.getState().requestAttendanceCorrection(vCi.record.id, '18:30', 'Forgot checkout', vikramActor).ok, 'open shift correction request succeeds');
sCheck(useCrmStore.getState().notifications.length === notifBefore + 1, 'manager notification dispatched');
sCheck(!useCrmStore.getState().requestAttendanceCorrection(vCi.record.id, '19:00', 'Duplicate', vikramActor).ok, 'duplicate pending correction blocked');
sCheck(!useCrmStore.getState().reviewAttendanceCorrection(vCi.record.id, 'Approved', vikramActor).ok, 'self-approval blocked');
sCheck(!useCrmStore.getState().reviewAttendanceCorrection(vCi.record.id, 'Approved', siddharthActor).ok, 'SE blocked from approving correction');

// Add an eligible Siddharth Missed Check-Out record for Vikram to approve
const missedRec = {
  id: 'att-missed-test',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  date: yesterday,
  checkInTime: '09:10',
  status: 'Missed Check-Out',
  locationStatus: 'Verified',
};
useCrmStore.setState((s) => ({ attendance: [missedRec, ...s.attendance] }));
sCheck(useCrmStore.getState().requestAttendanceCorrection('att-missed-test', '18:00', 'Battery died', siddharthActor).ok, 'SE submits correction');
sCheck(useCrmStore.getState().reviewAttendanceCorrection('att-missed-test', 'Approved', vikramActor).ok, 'Vikram approves SE correction');
const approvedRec = useCrmStore.getState().attendance.find((a) => a.id === 'att-missed-test');
sCheck(approvedRec?.status === 'Checked Out' && approvedRec?.checkOutTime === '18:00' && approvedRec?.correctionRequested?.approvalStatus === 'Approved', 'Approval sets Checked Out and updates checkOutTime');
sCheck(!useCrmStore.getState().reviewAttendanceCorrection('att-missed-test', 'Rejected', vikramActor).ok, 'Cannot re-review non-pending correction');

// Tenant isolation
await new Promise((r) => setTimeout(r, 20));
await useCrmStore.getState().hydrateForTenant('beta');
sCheck(!useCrmStore.getState().attendance.some((a) => a.id === 'att-missed-test'), 'alpha attendance does not leak to beta');

// Re-hydrate alpha for new final-audit security & workflow checks
await useCrmStore.getState().hydrateForTenant('alpha');
const { canAccessModule } = req(path.join(SRC_ROOT, 'services/permissions.ts'));

// Pure view-only user (NOT create, NOT sales_manager with approve) must be blocked
const viewOnlyUser = {
  ...siddharth,
  id: 'alpha-u-viewonly',
  roleCategory: 'company_admin',
  roleLabel: 'Read-Only Viewer',
  permissions: {
    ...siddharth.permissions,
    modules: {
      ...siddharth.permissions.modules,
      attendance: { actions: ['view'], scope: 'branch' },
    },
  },
};
const viewOnlyActor = { user: viewOnlyUser, directReportIds: [], tenant: ALPHA_TENANT };
sCheck(attUtil.canPerformPersonalAttendanceShift(siddharth, ALPHA_TENANT) === true, 'SE can perform personal shift');
sCheck(attUtil.canPerformPersonalAttendanceShift(vikram, ALPHA_TENANT) === true, 'SM can perform personal shift');
sCheck(attUtil.canPerformPersonalAttendanceShift(viewOnlyUser, ALPHA_TENANT) === false, 'view-only user blocked from personal shift');
sCheck(attUtil.canPerformPersonalAttendanceShift({ ...vikram, roleCategory: 'company_super_admin' }, ALPHA_TENANT) === false, 'super admin blocked from personal shift');
sCheck(attUtil.canPerformPersonalAttendanceShift(inactive, ALPHA_TENANT) === false, 'inactive user blocked from personal shift');
// Mandatory field-sales managers can always perform personal check-in even without
// attendance:approve or with company scope, without granting manager approval rights.
sCheck(
  attUtil.canPerformPersonalAttendanceShift({ ...vikram, roleCategory: 'sales_manager', rolePermissions: {} }, ALPHA_TENANT) === true,
  'SM lacking attendance:approve can still perform personal shift'
);
sCheck(
  attUtil.canPerformPersonalAttendanceShift({ ...vikram, roleCategory: 'field_sales_manager' }, ALPHA_TENANT) === true,
  'FSM can perform personal shift'
);

// Store rejects view-only user on checkIn
sCheck(!useCrmStore.getState().checkIn({
  employeeId: viewOnlyUser.id,
  employeeName: viewOnlyUser.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
}, viewOnlyActor).ok, 'store checkIn rejects view-only user');

// Store rejects cross-tenant & inactive on checkOut, requestCorrection, reviewCorrection
const seedRec = {
  id: 'att-audit-open',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  date: today,
  checkInTime: '09:15',
  status: 'Present',
  locationStatus: 'Verified',
  coordinates: { lat: 12.9716, lng: 77.6412 },
  checkOutCoordinates: { lat: 12.96, lng: 77.63 },
  accuracyMeters: 15,
};
useCrmStore.setState((s) => ({ attendance: [seedRec, ...s.attendance] }));
sCheck(!useCrmStore.getState().checkOut('att-audit-open', undefined, { ...siddharthActor, tenant: { ...ALPHA_TENANT, id: 'beta' } }).ok, 'checkOut rejects tenant mismatch');
sCheck(!useCrmStore.getState().checkOut('att-audit-open', undefined, { ...viewOnlyActor, user: { ...viewOnlyUser, id: siddharth.id } }).ok, 'checkOut rejects view-only role');
sCheck(!useCrmStore.getState().requestAttendanceCorrection('att-audit-open', '18:30', 'Reason', { ...inactiveActor, user: { ...inactive, id: siddharth.id } }).ok, 'requestCorrection rejects inactive user');
sCheck(!useCrmStore.getState().requestAttendanceCorrection('att-audit-open', '18:30', 'Reason', { ...viewOnlyActor, user: { ...viewOnlyUser, id: siddharth.id } }).ok, 'requestCorrection rejects view-only role');

// Invalid coords do NOT overwrite existing checkOutCoordinates; 17:00 is Checked Out (not Early)
const coInvalid = useCrmStore.getState().checkOut('att-audit-open', { lat: 999, lng: 77.6 }, siddharthActor, '17:00');
sCheck(coInvalid.ok && coInvalid.record.status === 'Checked Out', '17:00 exact checkout is Checked Out');
sCheck(coInvalid.record.checkOutCoordinates?.lat === 12.96 && coInvalid.record.accuracyMeters === 15, 'invalid checkout coords preserve existing coords and accuracyMeters');

// GPS unavailable & permission denied drop/handle coords on checkIn
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const ciDenied = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Permission Denied',
  coordinates: { lat: 12.97, lng: 77.64 },
}, siddharthActor);
sCheck(ciDenied.ok && ciDenied.record.coordinates === undefined && ciDenied.record.locationStatus === 'Permission Denied', 'Permission Denied drops coordinates');

useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const ciBadCoords = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'GPS Unavailable',
  coordinates: { lat: Number.NaN, lng: 77.64 },
}, siddharthActor);
sCheck(ciBadCoords.ok && ciBadCoords.record.coordinates === undefined && ciBadCoords.record.locationStatus === 'GPS Unavailable', 'GPS Unavailable with invalid coords stores undefined');

// Notification targeting & rejection preservation & review security
const missedAudit = {
  id: 'att-audit-missed',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  date: yesterday,
  checkInTime: '09:10',
  status: 'Missed Check-Out',
  locationStatus: 'Verified',
};
useCrmStore.setState((s) => ({ attendance: [missedAudit, ...s.attendance] }));
const reqOk = useCrmStore.getState().requestAttendanceCorrection('att-audit-missed', '18:45', 'Network dropped', siddharthActor);
sCheck(reqOk.ok, 'missed record correction succeeds');
const reqNotif = useCrmStore.getState().notifications[0];
const canFor = (u) => (m, a = 'view') => canAccessModule(u, m, a, ALPHA_TENANT);
sCheck(reqNotif.requiredAction === 'approve', 'correction request notification requires approve action');
sCheck(attUtil.isNotificationVisibleToUser(reqNotif, vikram, canFor(vikram)) === true, 'manager sees correction request notification');
sCheck(attUtil.isNotificationVisibleToUser(reqNotif, siddharth, canFor(siddharth)) === false, 'SE does not see manager approval notification');

// Cross-tenant & inactive review rejected
sCheck(!useCrmStore.getState().reviewAttendanceCorrection('att-audit-missed', 'Rejected', { ...vikramActor, tenant: { ...ALPHA_TENANT, id: 'beta' } }).ok, 'reviewCorrection rejects tenant mismatch');
sCheck(!useCrmStore.getState().reviewAttendanceCorrection('att-audit-missed', 'Rejected', { ...vikramActor, user: { ...vikram, status: 'inactive' } }).ok, 'reviewCorrection rejects inactive manager');

// Rejection preserves existing status, checkOutTime, and reason; notifies only requesting employee
sCheck(useCrmStore.getState().reviewAttendanceCorrection('att-audit-missed', 'Rejected', vikramActor).ok, 'manager rejects correction');
const rejectedRec = useCrmStore.getState().attendance.find((a) => a.id === 'att-audit-missed');
sCheck(
  rejectedRec?.status === 'Missed Check-Out' &&
    rejectedRec?.checkOutTime === undefined &&
    rejectedRec?.correctionRequested?.reason === 'Network dropped' &&
    rejectedRec?.correctionRequested?.approvalStatus === 'Rejected',
  'rejection preserves status, checkOutTime, and reason'
);
const revNotif = useCrmStore.getState().notifications[0];
sCheck(revNotif.recipientId === siddharth.id, 'review notification targets requesting employee');
sCheck(attUtil.isNotificationVisibleToUser(revNotif, siddharth, canFor(siddharth)) === true, 'requesting SE sees review notification');
sCheck(attUtil.isNotificationVisibleToUser(revNotif, priya, canFor(priya)) === false, 'unrelated SE does not see review notification');

// Unrelated notification without requiredAction/recipientId stays backward compatible
sCheck(attUtil.isNotificationVisibleToUser({
  id: 'legacy-1',
  title: 'Legacy',
  message: 'Old alert',
  timestamp: 'Now',
  read: false,
  category: 'system',
  targetRoute: '/(app)/attendance',
  requiredModule: 'attendance',
}, siddharth, canFor(siddharth)) === true, 'legacy notification remains visible');

console.log(`ATTENDANCE_STORE_TESTS_PASSED=${storePassed}`);

// 5. GPS capture, reverse geocoding, separate Check-In/Out locations & AsyncStorage persistence
const gpsSvc = req(path.join(SRC_ROOT, 'services/gps.ts'));
let gpsPassed = 0;
const gCheck = (cond, msg) => { assert.equal(cond, true, msg); gpsPassed += 1; };

// 5a. Format full address without fabricating missing parts
const fullAddr = gpsSvc.formatGeocodedAddress({
  street: 'MG Road',
  district: 'Ashok Nagar',
  city: 'Bengaluru',
  region: 'Karnataka',
  postalCode: '560001',
  country: 'India',
});
gCheck(fullAddr === 'MG Road, Ashok Nagar, Bengaluru, Karnataka 560001, India', 'formats full address cleanly');

// 5b. Partial address — no fabricated components
const partialAddr = gpsSvc.formatGeocodedAddress({ city: 'Mysuru', region: 'Karnataka' });
gCheck(partialAddr === 'Mysuru, Karnataka', 'formats partial address without fabricating missing fields');
gCheck(gpsSvc.formatGeocodedAddress({}) === undefined, 'empty geocode object returns undefined');

// 5c. Permission denied
locationMock.permissionStatus = 'denied';
locationMock.servicesEnabled = true;
const deniedRes = await gpsSvc.captureAttendanceGps();
gCheck(deniedRes.permissionDenied === true && deniedRes.locationStatus === 'Permission Denied' && deniedRes.coordinates === undefined && deniedRes.address === undefined, 'GPS permission denied yields no coords or address');

// 5d. Location services disabled
locationMock.permissionStatus = 'granted';
locationMock.servicesEnabled = false;
const disabledRes = await gpsSvc.captureAttendanceGps();
gCheck(disabledRes.servicesDisabled === true && disabledRes.locationStatus === 'GPS Unavailable' && disabledRes.coordinates === undefined, 'GPS services disabled detected cleanly');

// 5e. Fresh GPS + reverse geocode success
locationMock.servicesEnabled = true;
locationMock.positionError = null;
locationMock.geocodeError = null;
locationMock.position = { coords: { latitude: 12.97562, longitude: 77.60654, accuracy: 18.4 } };
locationMock.geocodeResult = [{
  street: 'MG Road',
  district: 'Ashok Nagar',
  city: 'Bengaluru',
  region: 'Karnataka',
  postalCode: '560001',
  country: 'India',
}];
const inGps = await gpsSvc.captureAttendanceGps();
gCheck(inGps.locationStatus === 'Verified' && inGps.addressStatus === 'resolved' && inGps.isInaccurate === false, 'fresh GPS capture resolves status and address');
gCheck(inGps.coordinates?.lat === 12.97562 && inGps.coordinates?.lng === 77.60654 && inGps.accuracyMeters === 18, 'valid coords and rounded accuracyMeters captured');
gCheck(typeof inGps.capturedAt === 'string' && inGps.capturedAt.includes('T'), 'ISO capture timestamp captured');
gCheck(inGps.address === 'MG Road, Ashok Nagar, Bengaluru, Karnataka 560001, India', 'readable physical address captured');

// 5f. Inaccurate GPS warning (> 100m)
locationMock.position = { coords: { latitude: 12.97562, longitude: 77.60654, accuracy: 240 } };
const inaccGps = await gpsSvc.captureAttendanceGps();
gCheck(inaccGps.isInaccurate === true && inaccGps.accuracyMeters === 240, 'inaccurate GPS (>100m) flagged for retry warning');

// 5g. Reverse geocoding failure / network error preserves valid coords
locationMock.position = { coords: { latitude: 12.93521, longitude: 77.62451, accuracy: 12 } };
locationMock.geocodeError = new Error('Network unavailable');
const geoFailGps = await gpsSvc.captureAttendanceGps();
gCheck(geoFailGps.locationStatus === 'Verified' && geoFailGps.coordinates?.lat === 12.93521 && geoFailGps.address === undefined && geoFailGps.addressStatus === 'failed', 'reverse geocode failure preserves valid coords and marks failed');

// 5h. Empty geocode result sets unavailable
locationMock.geocodeError = null;
locationMock.geocodeResult = [];
const geoEmptyGps = await gpsSvc.captureAttendanceGps();
gCheck(geoEmptyGps.locationStatus === 'Verified' && geoEmptyGps.address === undefined && geoEmptyGps.addressStatus === 'unavailable', 'empty reverse geocode sets addressStatus unavailable');

// 5i. Invalid GPS coords rejected
locationMock.position = { coords: { latitude: 999, longitude: 77.6, accuracy: 10 } };
const badPosGps = await gpsSvc.captureAttendanceGps();
gCheck(badPosGps.unavailable === true && badPosGps.coordinates === undefined && badPosGps.locationStatus === 'GPS Unavailable', 'invalid GPS coords rejected without fabricating');

// 5j. Independent Check-In & Check-Out locations + NO branch substitution + AsyncStorage persistence
await useCrmStore.getState().hydrateForTenant('alpha');
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const ciLocRes = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: inGps.locationStatus,
  coordinates: inGps.coordinates,
  accuracyMeters: inGps.accuracyMeters,
  checkInLocation: inGps.snapshot,
  timeOverride: '09:20',
}, siddharthActor);
gCheck(ciLocRes.ok && ciLocRes.record?.checkInLocation?.address === 'MG Road, Ashok Nagar, Bengaluru, Karnataka 560001, India', 'Check In stores physical address in checkInLocation');
gCheck(ciLocRes.record?.checkInLocation?.address !== 'Bengaluru HQ', 'Check In does not substitute branch name as address');

const outSnapshot = {
  latitude: 12.93521,
  longitude: 77.62451,
  accuracyMeters: 15,
  address: 'Koramangala 4th Block, Bengaluru, Karnataka 560034, India',
  capturedAt: new Date().toISOString(),
  locationStatus: 'Verified',
  addressStatus: 'resolved',
};
const coLocRes = useCrmStore.getState().checkOut(
  ciLocRes.record.id,
  { lat: 12.93521, lng: 77.62451 },
  siddharthActor,
  '18:10',
  outSnapshot
);
gCheck(coLocRes.ok && coLocRes.record?.checkOutLocation?.address === 'Koramangala 4th Block, Bengaluru, Karnataka 560034, India', 'Check Out stores independent address');
gCheck(coLocRes.record?.checkInLocation?.latitude === 12.97562 && coLocRes.record?.checkOutLocation?.latitude === 12.93521, 'Check In and Check Out retain separate coordinates');
gCheck(coLocRes.record?.checkOutLocation?.accuracyMeters === 15, 'Check Out accuracy stored separately');

// 5k. Google Maps URL helpers & null on missing/invalid
const inUrl = attUtil.getSafeLocationMapsUrl(coLocRes.record.checkInLocation);
const outUrl = attUtil.getSafeLocationMapsUrl(coLocRes.record.checkOutLocation);
gCheck(inUrl === 'https://maps.google.com/?q=12.97562,77.60654', 'Check In Google Maps URL uses exact coords');
gCheck(outUrl === 'https://maps.google.com/?q=12.93521,77.62451', 'Check Out Google Maps URL uses exact coords');
gCheck(attUtil.getSafeLocationMapsUrl({ latitude: undefined, longitude: undefined }) === null, 'no Maps URL when coords missing');
gCheck(attUtil.getSafeLocationMapsUrl({ latitude: 95, longitude: 77 }) === null, 'no Maps URL when coords invalid');

// 5l. Legacy record compatibility (no checkInLocation / checkOutLocation, no Check-In reuse)
const legacyNoOut = {
  id: 'legacy-att-1',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  date: yesterday,
  checkInTime: '09:10',
  status: 'Present',
  locationStatus: 'Verified',
  coordinates: { lat: 12.97, lng: 77.64 },
  accuracyMeters: 20,
};
const legIn = attUtil.getResolvedCheckInLocation(legacyNoOut);
const legOut = attUtil.getResolvedCheckOutLocation(legacyNoOut);
gCheck(legIn.latitude === 12.97 && attUtil.getDisplayAddress(legIn) === 'Address unavailable', 'legacy record falls back cleanly with Address unavailable');
gCheck(legOut === null, 'legacy record without Check Out never reuses Check In coords');

// 5m. AsyncStorage persistence contains both locations
await new Promise((r) => setTimeout(r, 20));
const persistedRaw = [...memStorage.entries()].find(([k]) => k.endsWith('alpha'))?.[1];
const persisted = persistedRaw ? JSON.parse(persistedRaw) : null;
const persistedRec = persisted?.attendance?.find((a) => a.id === ciLocRes.record.id);
gCheck(
  Boolean(
    persistedRec?.checkInLocation?.address &&
      persistedRec?.checkOutLocation?.address &&
      persistedRec?.checkInLocation?.latitude !== persistedRec?.checkOutLocation?.latitude
  ),
  'AsyncStorage persists separate Check In and Check Out addresses and coords'
);

// 5n. Check Out without new valid coords never reuses Check In coords
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const ciOnlyRes = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
  coordinates: { lat: 12.97, lng: 77.64 },
  accuracyMeters: 14,
  checkInLocation: inGps.snapshot,
  timeOverride: '09:15',
}, siddharthActor);
const coNoGpsRes = useCrmStore.getState().checkOut(
  ciOnlyRes.record.id,
  undefined,
  siddharthActor,
  '17:30',
  { capturedAt: new Date().toISOString(), locationStatus: 'GPS Unavailable', addressStatus: 'unavailable' }
);
gCheck(coNoGpsRes.ok && coNoGpsRes.record?.checkOutCoordinates === undefined && coNoGpsRes.record?.checkOutLocation?.latitude === undefined, 'failed Check Out GPS never reuses Check In coords');

console.log(`ATTENDANCE_GPS_TESTS_PASSED=${gpsPassed}`);

// 6. Parity helpers: Ownership filter, Status counts, Timezones, Company Admin guard & Screen wiring checks
let parityPassed = 0;
const pCheck = (cond, msg) => { assert.equal(cond, true, msg); parityPassed += 1; };

// 6a. Timezone resolution & captured-time formatting
pCheck(attUtil.resolveSafeTimeZone('Asia/Kolkata') === 'Asia/Kolkata', 'valid Asia/Kolkata timezone accepted');
pCheck(attUtil.resolveSafeTimeZone('Asia/Kathmandu') === 'Asia/Kathmandu', 'valid Asia/Kathmandu timezone accepted');
pCheck(attUtil.resolveSafeTimeZone('UTC') === 'UTC', 'valid UTC timezone accepted');
pCheck(attUtil.resolveSafeTimeZone('America/New_York') === 'America/New_York', 'valid DST timezone accepted');
pCheck(attUtil.resolveSafeTimeZone('') === 'Asia/Kolkata', 'empty timezone falls back to Asia/Kolkata');
pCheck(attUtil.resolveSafeTimeZone(undefined) === 'Asia/Kolkata', 'missing timezone falls back to Asia/Kolkata');
pCheck(attUtil.resolveSafeTimeZone('Invalid/Zone_XYZ') === 'Asia/Kolkata', 'invalid timezone falls back to Asia/Kolkata');

pCheck(attUtil.formatCapturedTimeInTimeZone('2026-12-25T03:30:00.000Z', 'Asia/Kolkata') === '09:00', 'UTC 03:30 -> IST 09:00 (+05:30)');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-12-25T03:30:00.000Z', 'Asia/Kathmandu') === '09:15', 'UTC 03:30 -> Kathmandu 09:15 (+05:45)');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-12-25T00:00:00.000Z', 'UTC') === '00:00', 'UTC midnight formats as 00:00');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-12-25T23:30:00.000Z', 'Asia/Kolkata') === '05:00', 'UTC 23:30 rolls across midnight to IST 05:00');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-01-15T14:00:00.000Z', 'America/New_York') === '09:00', 'EST winter DST offset (-05:00)');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-07-15T14:00:00.000Z', 'America/New_York') === '10:00', 'EDT summer DST offset (-04:00)');
pCheck(attUtil.formatCapturedTimeInTimeZone('2026-12-25T03:30:00.000Z', 'Invalid/Zone') === '09:00', 'invalid TZ falls back to IST cleanly');
pCheck(attUtil.formatCapturedTimeInTimeZone(undefined, 'Asia/Kolkata') === null, 'missing timestamp returns null');
pCheck(attUtil.formatCapturedTimeInTimeZone('not-a-date', 'Asia/Kolkata') === null, 'invalid timestamp returns null');

// 6b. checkIn uses actor.tenant.timezone for Attendance date (e.g. Pacific/Kiritimati vs Pacific/Honolulu)
await useCrmStore.getState().hydrateForTenant('alpha');
const kiritimatiDate = getTodayIsoDate('Pacific/Kiritimati');
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === kiritimatiDate)),
}));
const tzCiRes = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
  timeOverride: '09:05',
}, { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Pacific/Kiritimati' } });
pCheck(tzCiRes.ok && tzCiRes.record?.date === kiritimatiDate, 'checkIn stores tenant-local date for Pacific/Kiritimati');

// 6c. Ownership filter options & filtering by role/scope
const ownershipRecords = [
  { id: 'o1', employeeId: vikram.id, employeeName: vikram.name, branchId: 'alpha-b1', branchName: 'HQ', date: today, checkInTime: '09:00', status: 'Present', locationStatus: 'Verified' },
  { id: 'o2', employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', date: today, checkInTime: '09:40', status: 'Late Arrival', locationStatus: 'Verified' },
  { id: 'o3', employeeId: priya.id, employeeName: priya.name, branchId: 'alpha-b1', branchName: 'HQ', date: yesterday, checkInTime: '09:05', checkOutTime: '16:30', status: 'Early Check-Out', locationStatus: 'Verified' },
];
pCheck(attUtil.getAttendanceOwnershipOptions(ownershipRecords, siddharth, 'own', true).length === 0, 'SE own scope hides ownership filter');
const smOpts = attUtil.getAttendanceOwnershipOptions(ownershipRecords, vikram, 'direct_reports', true);
assert.deepEqual(
  smOpts.map((o) => ({ key: o.key, label: o.label, count: o.count })),
  [
    { key: 'all', label: 'All Attendance', count: 3 },
    { key: 'mine', label: 'My Attendance', count: 1 },
    { key: 'team', label: 'Team Attendance', count: 2 },
  ]
);
parityPassed += 1;

const branchOpts = attUtil.getAttendanceOwnershipOptions(ownershipRecords, vikram, 'branch', false);
pCheck(branchOpts.length === 2 && branchOpts[1].label === 'Branch Attendance' && branchOpts[1].count === 2, 'branch scope shows Branch Attendance without My when personal shift disabled');

const companyOpts = attUtil.getAttendanceOwnershipOptions(ownershipRecords, { ...vikram, roleCategory: 'company_super_admin' }, 'company', false);
pCheck(companyOpts.length === 2 && companyOpts[1].label === 'Company Attendance', 'company scope shows Company Attendance');

pCheck(attUtil.filterAttendanceByOwnership(ownershipRecords, vikram, 'direct_reports', 'mine').length === 1, 'SM mine filter returns only own record');
pCheck(attUtil.filterAttendanceByOwnership(ownershipRecords, vikram, 'direct_reports', 'team').length === 2, 'SM team filter excludes own record');
pCheck(attUtil.filterAttendanceByOwnership(ownershipRecords, siddharth, 'own', 'team').length === 3, 'own scope ignores non-all ownership override');

// 6d. Live status counts (no double counting)
const sc = attUtil.computeAttendanceStatusCounts([
  ...ownershipRecords,
  { id: 'o4', employeeId: priya.id, employeeName: priya.name, branchId: 'alpha-b1', branchName: 'HQ', date: yesterday, checkInTime: '09:00', status: 'Missed Check-Out', locationStatus: 'Verified' },
  { id: 'o5', employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', date: yesterday, checkInTime: '09:00', checkOutTime: '18:00', status: 'Checked Out', locationStatus: 'Verified' },
]);
assert.deepEqual(sc, {
  All: 5,
  Present: 1,
  'Late Arrival': 1,
  'Early Check-Out': 1,
  'Missed Check-Out': 1,
  'Checked Out': 1,
});
parityPassed += 1;

// 6e. Company admin permission guard
const caUser = { ...vikram, roleCategory: 'company_admin' };
pCheck(attUtil.isUnpermittedCompanyAdminForAttendance(caUser, () => false) === true, 'company_admin without monitorActivity or viewAttendanceVisits is blocked');
pCheck(attUtil.isUnpermittedCompanyAdminForAttendance(caUser, (c) => c === 'monitorActivity') === false, 'company_admin with monitorActivity is allowed');
pCheck(attUtil.isUnpermittedCompanyAdminForAttendance(caUser, (c) => c === 'viewAttendanceVisits') === false, 'company_admin with viewAttendanceVisits is allowed');
pCheck(attUtil.isUnpermittedCompanyAdminForAttendance(siddharth, () => false) === false, 'non-company_admin is not blocked by company_admin guard');

// 6f. Static source wiring checks on AttendanceScreen.tsx
const screenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/attendance/AttendanceScreen.tsx'), 'utf8');
pCheck(screenSrc.includes('isUnpermittedCompanyAdminForAttendance') && screenSrc.includes('<AccessDeniedScreen moduleName="Attendance" />'), 'AttendanceScreen enforces unpermitted company_admin guard');
pCheck(screenSrc.includes('prevTenantIdRef') && screenSrc.includes("setOwnershipFilter('all')") && screenSrc.includes('setCorrId(null)') && screenSrc.includes('setGpsWarning(null)'), 'AttendanceScreen resets local UI state on tenant switch');
pCheck(screenSrc.includes('const targetRecord = scoped.find((r) => r.id === corrId);') && screenSrc.includes('targetRecord.employeeId !== user?.id'), 'AttendanceScreen guards correction submit against stale tenant record');
pCheck(screenSrc.includes('timeZone={tenantTimeZone}'), 'DatePickerField receives tenantTimeZone');
pCheck(screenSrc.includes('formatCapturedTimeInTimeZone(iso, tenantTimeZone)'), 'formatCapturedTime uses tenantTimeZone helper');
pCheck(screenSrc.includes('user?.id && a.employeeId === user.id') && screenSrc.includes('(You)'), '(You) indicator matches by employee ID, not name');
pCheck(screenSrc.includes('statusCounts[st]'), 'status chips render live counts');

console.log(`ATTENDANCE_PARITY_TESTS_PASSED=${parityPassed}`);

// 7. Deterministic controlled-clock timezone alignment tests for checkIn & checkOut
let tzAlignPassed = 0;
const tCheck = (cond, msg) => { assert.equal(cond, true, msg); tzAlignPassed += 1; };

const RealDate = globalThis.Date;
const withFixedClock = (isoInstant, fn) => {
  const fixedMs = new RealDate(isoInstant).getTime();
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) {
        super(fixedMs);
      } else {
        super(...args);
      }
    }
    static now() {
      return fixedMs;
    }
  }
  globalThis.Date = MockDate;
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
};

const clearEmpAttendanceForDate = (empId, date) => {
  useCrmStore.setState((s) => ({
    attendance: s.attendance.filter((a) => !(a.employeeId === empId && a.date === date)),
  }));
};

await useCrmStore.getState().hydrateForTenant('alpha');

// 7a. Asia/Kolkata check-in (04:00Z = 09:30 IST -> Present; 04:01Z = 09:31 IST -> Late Arrival)
withFixedClock('2026-12-25T04:00:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-25');
  const res = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  tCheck(res.ok && res.record?.date === '2026-12-25' && res.record?.checkInTime === '09:30' && res.record?.status === 'Present', 'IST 04:00Z checkIn -> 2026-12-25 09:30 Present');
});

withFixedClock('2026-12-25T04:01:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-25');
  const res = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  tCheck(res.ok && res.record?.date === '2026-12-25' && res.record?.checkInTime === '09:31' && res.record?.status === 'Late Arrival', 'IST 04:01Z checkIn -> 2026-12-25 09:31 Late Arrival');

  // 7b. Asia/Kolkata check-out (11:29Z = 16:59 IST -> Early Check-Out)
  const outRes = withFixedClock('2026-12-25T11:29:00.000Z', () =>
    useCrmStore.getState().checkOut(
      res.record.id,
      undefined,
      { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
    )
  );
  tCheck(outRes.ok && outRes.record?.checkOutTime === '16:59' && outRes.record?.status === 'Early Check-Out', 'IST 11:29Z checkOut -> 16:59 Early Check-Out');
});

// 7c. Asia/Kolkata check-out at exact 17:00 IST (11:30Z -> Checked Out)
withFixedClock('2026-12-25T03:45:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-25');
  const inRes = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  const outRes = withFixedClock('2026-12-25T11:30:00.000Z', () =>
    useCrmStore.getState().checkOut(
      inRes.record.id,
      undefined,
      { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
    )
  );
  tCheck(outRes.ok && outRes.record?.checkOutTime === '17:00' && outRes.record?.status === 'Checked Out', 'IST 11:30Z checkOut -> 17:00 Checked Out');
});

// 7d. UTC tenant timezone vs Asia/Kolkata (same UTC instant yields different date/time cleanly)
withFixedClock('2026-12-25T09:30:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-25');
  const utcIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'UTC' } }
  );
  tCheck(utcIn.ok && utcIn.record?.date === '2026-12-25' && utcIn.record?.checkInTime === '09:30' && utcIn.record?.status === 'Present', 'UTC 09:30Z checkIn -> 09:30 Present');
});

// 7e. Asia/Kathmandu non-whole-hour offset (+05:45): 03:46Z = 09:31 NPT -> Late Arrival
withFixedClock('2026-12-25T03:46:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-25');
  const nptIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kathmandu' } }
  );
  tCheck(nptIn.ok && nptIn.record?.date === '2026-12-25' && nptIn.record?.checkInTime === '09:31' && nptIn.record?.status === 'Late Arrival', 'Kathmandu 03:46Z checkIn -> 09:31 Late Arrival');
});

// 7f. Date boundary around tenant midnight: 2026-12-25T18:35:00.000Z -> IST is 2026-12-26 00:05
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-26');
  const midnightIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  tCheck(midnightIn.ok && midnightIn.record?.date === '2026-12-26' && midnightIn.record?.checkInTime === '00:05' && midnightIn.record?.status === 'Present', 'IST midnight boundary: date 2026-12-26 and time 00:05 stay aligned');
});

// 7g. Explicit timeOverride stays unchanged regardless of clock
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-26');
  const ovIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified', timeOverride: '09:15' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  tCheck(ovIn.ok && ovIn.record?.checkInTime === '09:15' && ovIn.record?.status === 'Present', 'explicit timeOverride preserved on checkIn');
  const ovOut = useCrmStore.getState().checkOut(
    ovIn.record.id,
    undefined,
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } },
    '17:45'
  );
  tCheck(ovOut.ok && ovOut.record?.checkOutTime === '17:45' && ovOut.record?.status === 'Checked Out', 'explicit timeOverride preserved on checkOut');
});

// 7h. Missing or invalid timezone falls back cleanly to Asia/Kolkata for both date and time
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  clearEmpAttendanceForDate(siddharth.id, '2026-12-26');
  const fbMissing = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: undefined } }
  );
  tCheck(fbMissing.ok && fbMissing.record?.date === '2026-12-26' && fbMissing.record?.checkInTime === '00:05', 'missing timezone falls back to Asia/Kolkata for date and time');

  clearEmpAttendanceForDate(siddharth.id, '2026-12-26');
  const fbInvalid = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Not/A_Timezone' } }
  );
  tCheck(fbInvalid.ok && fbInvalid.record?.date === '2026-12-26' && fbInvalid.record?.checkInTime === '00:05', 'invalid timezone falls back to Asia/Kolkata for date and time');
});

console.log(`ATTENDANCE_TZ_ALIGNMENT_TESTS_PASSED=${tzAlignPassed}`);

// 8. Mandatory attendance enforcement & midnight auto-checkout reconciliation tests
let mandatoryPassed = 0;
const mCheck = (cond, msg) => { assert.equal(cond, true, msg); mandatoryPassed += 1; };

// 8a. Applicable roles
mCheck(attUtil.isMandatoryAttendanceRole(siddharth) === true, 'Sales Executive requires mandatory attendance');
mCheck(attUtil.isMandatoryAttendanceRole(vikram) === true, 'Sales Manager requires mandatory attendance');
mCheck(attUtil.isMandatoryAttendanceRole({ ...vikram, roleCategory: 'company_admin' }) === false, 'company_admin exempt');
mCheck(attUtil.isMandatoryAttendanceRole({ ...siddharth, status: 'inactive' }) === false, 'inactive user exempt');

// 8b. Exempt vs blocked routes
mCheck(attUtil.isAttendanceExemptRoute('/(app)/attendance') === true, '/(app)/attendance exempt');
mCheck(attUtil.isAttendanceExemptRoute('/attendance') === true, '/attendance exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/profile') === true, '/(app)/profile exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/access-denied') === true, '/(app)/access-denied exempt');
mCheck(attUtil.isAttendanceExemptRoute('/more') === true, '/more exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/(tabs)/more') === true, '/(app)/(tabs)/more exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(tabs)/more') === true, '/(tabs)/more exempt');
mCheck(attUtil.isAttendanceExemptRoute('/more-settings') === false, '/more-settings NOT exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/customers') === false, '/(app)/customers blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/leads') === false, '/(app)/leads blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/visits') === false, '/(app)/visits blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/quotations') === false, '/(app)/quotations blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/sales-orders') === false, '/(app)/sales-orders blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/tasks') === false, '/(app)/tasks blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(auth)/login') === true, '/(auth)/login exempt');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/leads/create') === false, '/(app)/leads/create blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/customers/create') === false, '/(app)/customers/create blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/quotations/create') === false, '/(app)/quotations/create blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/sales-orders/create') === false, '/(app)/sales-orders/create blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/dispatch') === false, '/(app)/dispatch blocked');
mCheck(attUtil.isAttendanceExemptRoute('/(app)/(tabs)') === false, '/(app)/(tabs) blocked');

// 8c. Access evaluation before check-in, after check-in, after checkout, and tenant mismatch
const sampleAtt = [
  {
    id: 'm-att-1',
    employeeId: siddharth.id,
    employeeName: siddharth.name,
    branchId: 'alpha-b1',
    branchName: 'HQ',
    date: '2026-12-26',
    checkInTime: '09:00',
    status: 'Present',
    locationStatus: 'Verified',
    coordinates: { lat: 12.97, lng: 77.59 },
  },
];

mCheck(
  attUtil.evaluateMandatoryAttendanceAccess({
    user: siddharth,
    tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' },
    crmTenantId: 'alpha',
    attendance: [],
    nowIso: '2026-12-26T04:00:00.000Z',
  }).allowed === false,
  'Blocked before check-in'
);
mCheck(
  attUtil.evaluateMandatoryAttendanceAccess({
    user: siddharth,
    tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' },
    crmTenantId: 'alpha',
    attendance: sampleAtt,
    nowIso: '2026-12-26T05:00:00.000Z',
  }).allowed === true,
  'Allowed while checked in'
);
mCheck(
  attUtil.evaluateMandatoryAttendanceAccess({
    user: siddharth,
    tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' },
    crmTenantId: 'beta',
    attendance: sampleAtt,
    nowIso: '2026-12-26T05:00:00.000Z',
  }).allowed === false,
  'Blocked on tenant hydration mismatch'
);
mCheck(
  attUtil.evaluateMandatoryAttendanceAccess({
    user: siddharth,
    tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' },
    crmTenantId: 'alpha',
    attendance: [{ ...sampleAtt[0], checkOutTime: '18:00', checkOutSource: 'MANUAL' }],
    nowIso: '2026-12-26T13:00:00.000Z',
  }).allowed === false,
  'Blocked after manual checkout'
);

// 8d. Midnight auto-checkout respects tenant timezone (2026-12-26T19:00Z = 2026-12-26 in UTC, 2026-12-27 00:30 in IST)
const utcRun = attUtil.reconcileMidnightAutoCheckOutRecords({
  attendance: sampleAtt,
  timeZone: 'UTC',
  nowIso: '2026-12-26T19:00:00.000Z',
});
mCheck(utcRun.closedCount === 0 && !utcRun.updated[0].checkOutTime, 'Still same day in UTC -> NOT auto-closed');

const istRun = attUtil.reconcileMidnightAutoCheckOutRecords({
  attendance: sampleAtt,
  timeZone: 'Asia/Kolkata',
  nowIso: '2026-12-27T03:30:00.000Z', // Reopened at 09:00 AM IST
});
mCheck(
  istRun.closedCount === 1 &&
    istRun.updated[0].checkOutTime === '00:00' &&
    istRun.updated[0].checkOutDate === '2026-12-27' &&
    istRun.updated[0].checkOutTimestamp === '2026-12-26T18:30:00.000Z' &&
    istRun.updated[0].autoClosedAt === '2026-12-27T03:30:00.000Z' &&
    istRun.updated[0].autoClosedAt !== istRun.updated[0].checkOutTimestamp &&
    istRun.updated[0].checkOutSource === 'AUTO_MIDNIGHT' &&
    istRun.updated[0].checkInTime === '09:00' &&
    istRun.updated[0].coordinates?.lat === 12.97,
  'Reopened at 09:00 AM IST -> checkOutTimestamp is exact midnight UTC (2026-12-26T18:30:00.000Z), distinct from autoClosedAt'
);

// Non-whole-hour timezone (Asia/Kathmandu +05:45): 2026-12-27 00:00 NPT = 2026-12-26T18:15:00.000Z
const nptMidnight = attUtil.resolveTenantMidnightCheckoutUtcIso('2026-12-26', 'Asia/Kathmandu');
mCheck(
  nptMidnight.checkOutDate === '2026-12-27' &&
    nptMidnight.checkOutTimestamp === '2026-12-26T18:15:00.000Z',
  'Kathmandu (+05:45) midnight boundary resolves to 2026-12-26T18:15:00.000Z'
);

// UTC midnight: 2026-12-27 00:00 UTC = 2026-12-27T00:00:00.000Z
const utcMidnight = attUtil.resolveTenantMidnightCheckoutUtcIso('2026-12-26', 'UTC');
mCheck(
  utcMidnight.checkOutDate === '2026-12-27' &&
    utcMidnight.checkOutTimestamp === '2026-12-27T00:00:00.000Z',
  'UTC midnight boundary resolves to 2026-12-27T00:00:00.000Z'
);

// Idempotency
const istRun2 = attUtil.reconcileMidnightAutoCheckOutRecords({
  attendance: istRun.updated,
  timeZone: 'Asia/Kolkata',
  nowIso: '2026-12-27T02:00:00.000Z',
});
mCheck(istRun2.closedCount === 0, 'Repeated auto-midnight reconciliation is idempotent');

// Manual checkout never overwritten
const manualRun = attUtil.reconcileMidnightAutoCheckOutRecords({
  attendance: [{ ...sampleAtt[0], checkOutTime: '17:30', checkOutSource: 'MANUAL', status: 'Checked Out' }],
  timeZone: 'Asia/Kolkata',
  nowIso: '2026-12-27T02:00:00.000Z',
});
mCheck(
  manualRun.closedCount === 0 &&
    manualRun.updated[0].checkOutTime === '17:30' &&
    manualRun.updated[0].checkOutSource === 'MANUAL',
  'Manual checkout is never overwritten by auto-midnight'
);

// 8e. Store integration: reconcileMidnightAutoCheckOut + new-day check-in + duplicate prevention
useCrmStore.setState({ attendance: sampleAtt, tenantId: 'alpha' });
const closedInStore = useCrmStore.getState().reconcileMidnightAutoCheckOut('Asia/Kolkata', '2026-12-26T19:00:00.000Z');
mCheck(closedInStore === 1, 'useCrmStore.reconcileMidnightAutoCheckOut closes open prior-day record');
const storeRec = useCrmStore.getState().attendance[0];
mCheck(storeRec.checkOutTime === '00:00' && storeRec.checkOutSource === 'AUTO_MIDNIGHT', 'store persists AUTO_MIDNIGHT at 00:00');

// New day check-in succeeds after prior day auto-close
withFixedClock('2026-12-27T03:30:00.000Z', () => {
  const newDayIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  mCheck(newDayIn.ok && newDayIn.record?.date === '2026-12-27', 'Next-day check-in succeeds after prior day auto-midnight close');
  const dupIn = useCrmStore.getState().checkIn(
    { employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', branchName: 'HQ', locationStatus: 'Verified' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  mCheck(!dupIn.ok, 'Duplicate check-in rejected');
  const manOut = useCrmStore.getState().checkOut(
    newDayIn.record.id,
    undefined,
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  mCheck(manOut.ok && manOut.record?.checkOutSource === 'MANUAL', 'Manual checkout sets checkOutSource=MANUAL');
  const dupOut = useCrmStore.getState().checkOut(
    newDayIn.record.id,
    undefined,
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  mCheck(!dupOut.ok, 'Duplicate checkout rejected');
});

// 8f. Static wiring checks on _layout.tsx and AttendanceScreen.tsx
const layoutSrc = fs.readFileSync(path.join(SRC_ROOT, 'app/(app)/_layout.tsx'), 'utf8');
mCheck(layoutSrc.includes('evaluateMandatoryAttendanceAccess'), 'AppLayout uses centralized attendance guard');
mCheck(layoutSrc.includes('isAttendanceExemptRoute'), 'AppLayout respects exempt routes');
mCheck(layoutSrc.includes('AppState.addEventListener'), 'AppLayout reconciles on app foreground resume');
mCheck(layoutSrc.includes('ConfirmDialog'), 'AppLayout shows attendance-required popup');
mCheck(screenSrc.includes('inFlightRef'), 'AttendanceScreen guards concurrent double-taps synchronously');

// 8d. Phase 8: Direct store-level enforcement on all 9 legacy no-actor CRM methods
(async () => {
  const { useAuthStore } = req('./src/store/useAuthStore.ts');
  const { getTodayIsoDate } = req('./src/utils/date.ts');
  const prevAuth = {
    currentUser: useAuthStore.getState().currentUser,
    activeTenant: useAuthStore.getState().activeTenant,
  };
  await useCrmStore.getState().hydrateForTenant('alpha');
  const legToday = getTodayIsoDate(ALPHA_TENANT.timezone);
  const legLead = {
    id: 'leg-lead-1', code: 'LD-900', leadName: 'Legacy Lead', companyName: 'Leg Co',
    mobileNumber: '+919999999999', email: 'l@test.com', leadSource: 'Direct',
    assignedEmployeeId: siddharth.id, assignedEmployeeName: siddharth.name,
    branchId: 'alpha-b1', status: 'Qualified', notes: '', createdAt: legToday,
  };
  const legCust = {
    id: 'leg-cust-1', code: 'CU-900', businessName: 'Leg Cust', contactPerson: 'Owner',
    category: 'Retail', phone: '+919999999999', email: 'c@test.com', address: '',
    city: 'Mumbai', taxId: '', assignedEmployeeId: siddharth.id,
    assignedEmployeeName: siddharth.name, branchId: 'alpha-b1', status: 'Active',
    tags: [], notes: '', createdAt: legToday,
  };
  const legCall = {
    targetType: 'customer', customerId: 'leg-cust-1', customerName: 'Leg Cust',
    contactPerson: 'Owner', phone: '+919999999999', employeeId: siddharth.id,
    employeeName: siddharth.name, branchId: 'alpha-b1', direction: 'Outbound',
    outcome: 'Connected', duration: '01:00', remarks: 'Test', date: legToday, time: '10:00',
  };
  const legAct = {
    type: 'meeting', customerId: 'leg-cust-1', customerName: 'Leg Cust',
    employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1',
    title: 'Leg Meeting', description: '', date: legToday, time: '11:00', status: 'Pending',
  };

  // Null / undefined currentUser & missing tenant fail closed (zero state mutation)
  useAuthStore.setState({ currentUser: null, activeTenant: ALPHA_TENANT });
  const snapNull = {
    leads: useCrmStore.getState().leads.length,
    customers: useCrmStore.getState().customers.length,
    calls: useCrmStore.getState().calls.length,
    activities: useCrmStore.getState().activities.length,
  };
  useCrmStore.getState().upsertLead(legLead, true);
  useCrmStore.getState().updateLeadStatus(legLead.id, 'Lost');
  mCheck(useCrmStore.getState().convertLeadToCustomer(legLead.id) === null, 'null currentUser rejects convertLeadToCustomer');
  useCrmStore.getState().upsertCustomer(legCust, true);
  useCrmStore.getState().reassignCustomerOwner(legCust.id, vikram.id, vikram.name);
  useCrmStore.getState().addCustomerNote(legCust.id, legCust.businessName, siddharth.id, siddharth.name, 'N', 'B');
  useCrmStore.getState().addCallLog(legCall, false);
  useCrmStore.getState().completeCallFollowUp('call-missing');
  useCrmStore.getState().addActivity(legAct);
  mCheck(
    useCrmStore.getState().leads.length === snapNull.leads &&
      useCrmStore.getState().customers.length === snapNull.customers &&
      useCrmStore.getState().calls.length === snapNull.calls &&
      useCrmStore.getState().activities.length === snapNull.activities,
    'all 9 legacy CRM methods fail closed when currentUser is null'
  );

  useAuthStore.setState({ currentUser: undefined, activeTenant: ALPHA_TENANT });
  useCrmStore.getState().upsertLead({ ...legLead, id: 'leg-undef' }, true);
  mCheck(useCrmStore.getState().leads.length === snapNull.leads, 'undefined currentUser rejected');

  useAuthStore.setState({ currentUser: siddharth, activeTenant: null });
  useCrmStore.getState().upsertCustomer({ ...legCust, id: 'leg-notenant' }, true);
  mCheck(useCrmStore.getState().customers.length === snapNull.customers, 'missing activeTenant rejected');

  // Unchecked-in SE blocked across all 9 methods (zero state mutation)
  useAuthStore.setState({ currentUser: siddharth, activeTenant: ALPHA_TENANT });
  useCrmStore.setState({ attendance: [] });
  const snap0 = {
    leads: useCrmStore.getState().leads.length,
    customers: useCrmStore.getState().customers.length,
    calls: useCrmStore.getState().calls.length,
    activities: useCrmStore.getState().activities.length,
  };
  useCrmStore.getState().upsertLead(legLead, true);
  useCrmStore.getState().updateLeadStatus(legLead.id, 'Lost');
  mCheck(useCrmStore.getState().convertLeadToCustomer(legLead.id) === null, 'legacy convertLeadToCustomer blocked before check-in');
  useCrmStore.getState().upsertCustomer(legCust, true);
  useCrmStore.getState().reassignCustomerOwner(legCust.id, vikram.id, vikram.name);
  useCrmStore.getState().addCustomerNote(legCust.id, legCust.businessName, siddharth.id, siddharth.name, 'Note', 'Body');
  useCrmStore.getState().addCallLog(legCall, false);
  useCrmStore.getState().completeCallFollowUp('call-missing');
  useCrmStore.getState().addActivity(legAct);
  mCheck(
    useCrmStore.getState().leads.length === snap0.leads &&
      useCrmStore.getState().customers.length === snap0.customers &&
      useCrmStore.getState().calls.length === snap0.calls &&
      useCrmStore.getState().activities.length === snap0.activities,
    'all 9 legacy CRM methods leave state untouched before check-in'
  );

  // Checked-in SE allowed across all 9 methods
  useCrmStore.setState({
    attendance: [
      { id: 'leg-att-1', employeeId: siddharth.id, employeeName: siddharth.name, branchId: 'alpha-b1', date: legToday, checkInTime: '09:00', status: 'Present' },
    ],
  });
  useCrmStore.getState().upsertLead(legLead, true);
  mCheck(useCrmStore.getState().leads.some((l) => l.id === legLead.id), 'legacy upsertLead succeeds when checked in');
  useCrmStore.getState().upsertCustomer(legCust, true);
  mCheck(useCrmStore.getState().customers.some((c) => c.id === legCust.id), 'legacy upsertCustomer succeeds when checked in');
  useCrmStore.getState().addCallLog(legCall, false);
  mCheck(useCrmStore.getState().calls.some((c) => c.customerId === legCust.id), 'legacy addCallLog succeeds when checked in');
  useCrmStore.getState().addActivity(legAct);
  mCheck(useCrmStore.getState().activities.some((a) => a.title === 'Leg Meeting'), 'legacy addActivity succeeds when checked in');

  // Checked-out SE blocked again
  useCrmStore.setState((s) => ({
    attendance: s.attendance.map((a) => (a.id === 'leg-att-1' ? { ...a, checkOutTime: '17:30' } : a)),
  }));
  const countAfterCheckout = useCrmStore.getState().leads.length;
  useCrmStore.getState().upsertLead({ ...legLead, id: 'leg-lead-2' }, true);
  mCheck(useCrmStore.getState().leads.length === countAfterCheckout, 'legacy upsertLead blocked after checkout');
  mCheck(useCrmStore.getState().convertLeadToCustomer(legLead.id) === null, 'legacy convertLeadToCustomer blocked after checkout');

  // Tenant mismatch fails closed
  useCrmStore.setState((s) => ({
    attendance: s.attendance.map((a) => (a.id === 'leg-att-1' ? { ...a, checkOutTime: undefined } : a)),
  }));
  useAuthStore.setState({ currentUser: siddharth, activeTenant: { ...ALPHA_TENANT, id: 'beta' } });
  const countMismatch = useCrmStore.getState().customers.length;
  useCrmStore.getState().upsertCustomer({ ...legCust, id: 'leg-cust-2' }, true);
  mCheck(useCrmStore.getState().customers.length === countMismatch, 'legacy upsertCustomer blocked on tenant mismatch');

  // Restore auth state
  useAuthStore.setState(prevAuth);
  console.log(`MANDATORY_ATTENDANCE_TESTS_PASSED=${mandatoryPassed}`);
})();
console.log('ALL_ATTENDANCE_VERIFICATION_OK=1');
