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

const leavesUtil = req(path.join(SRC_ROOT, 'utils/leaves.ts'));
const attUtil = req(path.join(SRC_ROOT, 'utils/attendance.ts'));
const { calculateDaysBetween, getTodayIsoDate, shiftIsoDate } = req(path.join(SRC_ROOT, 'utils/date.ts'));
const { canAccessModule } = req(path.join(SRC_ROOT, 'services/permissions.ts'));
const { DEMO_USERS } = req(path.join(SRC_ROOT, 'data/users.ts'));
const { DEFAULT_TENANT: ALPHA_TENANT } = req(path.join(SRC_ROOT, 'data/tenants.ts'));
const { useCrmStore } = req(path.join(SRC_ROOT, 'store/useCrmStore.ts'));

// 1. Leave utility tests
let utilPassed = 0;
const uOk = (cond, msg) => { assert.equal(cond, true, msg); utilPassed += 1; };

uOk(leavesUtil.isValidLeaveIsoDate('2026-12-23'), 'valid ISO date accepted');
uOk(leavesUtil.isValidLeaveIsoDate('2028-02-29'), 'leap-year Feb 29 accepted');
uOk(!leavesUtil.isValidLeaveIsoDate('2026-02-29'), 'non-leap Feb 29 rejected');
uOk(!leavesUtil.isValidLeaveIsoDate('2026-02-30'), 'Feb 30 rejected');
uOk(!leavesUtil.isValidLeaveIsoDate('2026-13-01'), 'month 13 rejected');
uOk(!leavesUtil.isValidLeaveIsoDate('23-12-2026'), 'non-ISO format rejected');

uOk(leavesUtil.calculateLeaveDays('2026-12-20', '2026-12-22', 'Full Day') === 3, 'inclusive 3-day full leave');
uOk(leavesUtil.calculateLeaveDays('2026-12-30', '2027-01-02', 'Full Day') === 4, 'year boundary multi-day leave');
uOk(leavesUtil.calculateLeaveDays('2028-02-28', '2028-03-01', 'Full Day') === 3, 'leap-year boundary leave');
uOk(leavesUtil.calculateLeaveDays('2026-12-23', '2026-12-23', 'First Half') === 0.5, 'First Half is 0.5d');
uOk(leavesUtil.calculateLeaveDays('2026-12-23', '2026-12-23', 'Second Half') === 0.5, 'Second Half is 0.5d');
uOk(leavesUtil.calculateLeaveDays('2026-12-25', '2026-12-20', 'Full Day') === null, 'reversed range returns null');
uOk(leavesUtil.calculateLeaveDays('bad', '2026-12-20', 'Full Day') === null, 'invalid range returns null');
uOk(calculateDaysBetween('2026-12-25', '2026-12-20', false) === 0, 'calculateDaysBetween reversed returns 0 (not 1)');
uOk(calculateDaysBetween('2026-02-30', '2026-03-01', false) === 0, 'calculateDaysBetween invalid returns 0');

// Overlap detection
const existingList = [
  { id: 'l1', tenantId: 'alpha', employeeId: 'e1', status: 'Pending', fromDate: '2026-12-10', toDate: '2026-12-12' },
  { id: 'l2', tenantId: 'alpha', employeeId: 'e1', status: 'Rejected', fromDate: '2026-12-20', toDate: '2026-12-21' },
  { id: 'l3', tenantId: 'alpha', employeeId: 'e1', status: 'Cancelled', fromDate: '2026-12-25', toDate: '2026-12-25' },
  { id: 'l4', tenantId: 'alpha', employeeId: 'e1', status: 'Approved', fromDate: '2026-12-28', toDate: '2026-12-29' },
];
uOk(leavesUtil.hasOverlappingLeave(existingList, 'e1', 'alpha', '2026-12-12', '2026-12-14'), 'inclusive overlap with Pending detected');
uOk(leavesUtil.hasOverlappingLeave(existingList, 'e1', 'alpha', '2026-12-28', '2026-12-28'), 'overlap with Approved detected');
uOk(!leavesUtil.hasOverlappingLeave(existingList, 'e1', 'alpha', '2026-12-20', '2026-12-21'), 'Rejected excluded from overlap');
uOk(!leavesUtil.hasOverlappingLeave(existingList, 'e1', 'alpha', '2026-12-25', '2026-12-25'), 'Cancelled excluded from overlap');
uOk(!leavesUtil.hasOverlappingLeave(existingList, 'e2', 'alpha', '2026-12-10', '2026-12-12'), 'other employee excluded from overlap');
uOk(!leavesUtil.hasOverlappingLeave(existingList, 'e1', 'beta', '2026-12-10', '2026-12-12'), 'other tenant excluded from overlap');

// Custom leave type filtering
uOk(leavesUtil.matchesLeaveTypeFilter('Marriage Leave', 'Other'), 'Other filter matches custom Marriage Leave');
uOk(leavesUtil.matchesLeaveTypeFilter('Bereavement', 'Other'), 'Other filter matches Bereavement');
uOk(!leavesUtil.matchesLeaveTypeFilter('Casual', 'Other'), 'Other filter excludes built-in Casual');
uOk(leavesUtil.matchesLeaveTypeFilter('Casual', 'Casual'), 'exact Casual filter matches');
uOk(leavesUtil.matchesLeaveTypeFilter('Marriage Leave', 'All'), 'All filter matches custom type');

// Balance fallback & math
const fb = leavesUtil.getLeaveBalanceWithFallback({}, 'missing-emp');
uOk(fb.casualTotal === 12 && fb.sickTotal === 8 && fb.earnedTotal === 15, 'missing balance returns Web defaults');
const deducted = leavesUtil.adjustLeaveBalance(fb, 'Sick', 0.5);
const refunded = leavesUtil.adjustLeaveBalance(deducted, 'Sick', -2);
uOk(deducted.sickUsed === 0.5 && refunded.sickUsed === 0, 'half-day deduct and clamped non-negative refund');

console.log(`LEAVE_UTILS_PASSED=${utilPassed}`);

// 2. Store security, workflow, balance, notification & integration tests
let storePassed = 0;
const sOk = (cond, msg) => { assert.equal(cond, true, msg); storePassed += 1; };

await useCrmStore.getState().hydrateForTenant('alpha');
const vikram = DEMO_USERS.find((u) => u.email === 'vikram.d@companyalpha.com');
const siddharth = DEMO_USERS.find((u) => u.email === 'siddharth.n@companyalpha.com');
const priya = DEMO_USERS.find((u) => u.email === 'priya.p@companyalpha.com');
const inactiveEmp = { ...priya, id: 'alpha-u-inactive', status: 'inactive' };
const superAdmin = { ...vikram, id: 'alpha-u-sa', roleCategory: 'company_super_admin' };
const noPermUser = {
  ...siddharth,
  id: 'alpha-u-noperm',
  permissions: {
    ...siddharth.permissions,
    modules: {
      ...siddharth.permissions.modules,
      leaves: { actions: ['view'], scope: 'own' },
    },
  },
};

const vikramActor = {
  user: vikram,
  directReportIds: [siddharth.id, priya.id],
  tenant: ALPHA_TENANT,
  activeEmployeeIds: [vikram.id, siddharth.id, priya.id],
};
const siddharthActor = {
  user: siddharth,
  directReportIds: [],
  tenant: ALPHA_TENANT,
  activeEmployeeIds: [vikram.id, siddharth.id, priya.id],
};
const inactiveActor = { user: inactiveEmp, directReportIds: [], tenant: ALPHA_TENANT };
const superAdminActor = { user: superAdmin, directReportIds: [], tenant: ALPHA_TENANT };
const noPermActor = { user: noPermUser, directReportIds: [], tenant: ALPHA_TENANT };
const canFor = (u) => (m, a = 'view') => canAccessModule(u, m, a, ALPHA_TENANT);

const today = getTodayIsoDate();
const d1 = shiftIsoDate(today, 10);
const d2 = shiftIsoDate(today, 12);
const dHalf = shiftIsoDate(today, 20);

const baseParams = {
  tenantId: 'alpha',
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  reportingManagerId: vikram.id,
  branchId: 'alpha-b1',
  leaveType: 'Casual',
  dayMode: 'Full Day',
  fromDate: d1,
  toDate: d2,
  reason: 'Family trip',
};

// Security rejections on applyLeave
sOk(!useCrmStore.getState().applyLeave(baseParams, undefined).ok, 'missing actor rejected on applyLeave');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, employeeId: inactiveEmp.id }, inactiveActor).ok, 'inactive actor rejected on applyLeave');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, employeeId: noPermUser.id }, noPermActor).ok, 'missing create permission rejected');
sOk(!useCrmStore.getState().applyLeave(baseParams, superAdminActor).ok, 'company super admin blocked from applyLeave');
sOk(!useCrmStore.getState().applyLeave(baseParams, { ...siddharthActor, tenant: { ...ALPHA_TENANT, id: 'beta' } }).ok, 'tenant mismatch rejected on applyLeave');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, employeeId: priya.id }, siddharthActor).ok, 'SE cannot apply for Priya');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, reason: '   ' }, siddharthActor).ok, 'blank reason rejected');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, toDate: shiftIsoDate(d1, -1) }, siddharthActor).ok, 'reversed dates rejected');
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, fromDate: '2026-02-30', toDate: '2026-03-01' }, siddharthActor).ok, 'invalid calendar date rejected');

// Balance before applying
const balStart = useCrmStore.getState().leaveBalances[siddharth.id].casualUsed;

// Valid multi-day apply (3 days) — balance NOT deducted yet, manager notification created
const applyRes = useCrmStore.getState().applyLeave(baseParams, siddharthActor);
sOk(applyRes.ok && applyRes.leave?.daysCount === 3, 'valid 3-day leave applied');
sOk(useCrmStore.getState().leaveBalances[siddharth.id].casualUsed === balStart, 'Pending leave does not deduct balance');
const reqNotif = useCrmStore.getState().notifications[0];
sOk(reqNotif.requiredAction === 'approve' && reqNotif.recipientId === vikram.id, 'leave request notification targets reporting manager');
sOk(attUtil.isNotificationVisibleToUser(reqNotif, vikram, canFor(vikram)) === true, 'manager sees leave request notification');
sOk(attUtil.isNotificationVisibleToUser(reqNotif, siddharth, canFor(siddharth)) === false, 'SE does not see manager approval notification');

// Overlapping duplicate blocked
sOk(!useCrmStore.getState().applyLeave({ ...baseParams, fromDate: d2, toDate: shiftIsoDate(d2, 1) }, siddharthActor).ok, 'overlapping Pending leave blocked');

// Half-day forces toDate = fromDate and daysCount = 0.5
const halfRes = useCrmStore.getState().applyLeave({
  ...baseParams,
  leaveType: 'Sick',
  dayMode: 'First Half',
  fromDate: dHalf,
  toDate: shiftIsoDate(dHalf, 3),
  reason: 'Doctor checkup',
}, siddharthActor);
sOk(halfRes.ok && halfRes.leave?.toDate === dHalf && halfRes.leave?.daysCount === 0.5, 'half-day forces toDate=fromDate and 0.5d');

// Review security checks
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', undefined).ok, 'missing actor rejected on reviewLeave');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', inactiveActor).ok, 'inactive actor rejected on reviewLeave');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', siddharthActor).ok, 'SE missing approve permission rejected');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', { ...vikramActor, tenant: { ...ALPHA_TENANT, id: 'beta' } }).ok, 'tenant mismatch rejected on reviewLeave');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Rejected', vikramActor, '   ').ok, 'rejection requires remarks');

// Self-approval blocked (Vikram applies then tries to approve own leave)
const vApply = useCrmStore.getState().applyLeave({
  tenantId: 'alpha',
  employeeId: vikram.id,
  employeeName: vikram.name,
  reportingManagerId: 'alpha-u-sa',
  branchId: 'alpha-b1',
  leaveType: 'Earned',
  dayMode: 'Full Day',
  fromDate: shiftIsoDate(today, 30),
  toDate: shiftIsoDate(today, 30),
  reason: 'Personal day',
}, vikramActor);
sOk(vApply.ok, 'SM can apply own leave');
sOk(!useCrmStore.getState().reviewLeave(vApply.leave.id, 'Approved', vikramActor).ok, 'SM cannot self-approve own leave');

// Task conflict workflow: seed conflicting task, test invalid reassignment, inactive target, self-reassign, then valid reschedule
const conflictTask = {
  id: 'task-lv-conflict-1',
  title: 'Client follow-up during leave',
  description: 'Confirm order',
  assigneeId: siddharth.id,
  assigneeName: siddharth.name,
  assignedById: vikram.id,
  assignedByName: vikram.name,
  dueDate: d1,
  priority: 'High',
  status: 'Pending',
  branchId: 'alpha-b1',
  reviewStatus: 'Not Reviewed',
  reminderSet: false,
  updatedAt: today,
};
useCrmStore.setState((s) => ({ tasks: [conflictTask, ...s.tasks] }));
sOk(leavesUtil.getConflictingTasksForLeave(useCrmStore.getState().tasks, siddharth.id, d1, d2).length === 1, 'detects conflicting open task');

sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', vikramActor, 'ok', [{ taskId: conflictTask.id, action: 'reschedule', newDueDate: 'bad-date' }]).ok, 'invalid reschedule date blocks approval atomically');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', vikramActor, 'ok', [{ taskId: conflictTask.id, action: 'reassign', newAssigneeId: siddharth.id }]).ok, 'cannot reassign task to employee on leave');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', vikramActor, 'ok', [{ taskId: conflictTask.id, action: 'reassign', newAssigneeId: inactiveEmp.id }]).ok, 'cannot reassign task to inactive teammate');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', vikramActor, 'ok', [{ taskId: conflictTask.id, action: 'reassign', newAssigneeId: 'outside-emp' }]).ok, 'cannot reassign task outside scope');
sOk(useCrmStore.getState().leaves.find((l) => l.id === applyRes.leave.id)?.status === 'Pending', 'failed task validation leaves leave Pending atomically');

const nextDue = shiftIsoDate(d2, 1);
const approveRes = useCrmStore.getState().reviewLeave(
  applyRes.leave.id,
  'Approved',
  vikramActor,
  'Approved with reschedule',
  [{ taskId: conflictTask.id, action: 'reschedule', newDueDate: nextDue }]
);
sOk(approveRes.ok && approveRes.leave?.status === 'Approved', 'manager approves leave with rescheduled task');
sOk(useCrmStore.getState().tasks.find((t) => t.id === conflictTask.id)?.dueDate === nextDue && useCrmStore.getState().tasks.find((t) => t.id === conflictTask.id)?.status === 'Pending', 'conflicting task rescheduled with valid status');
sOk(useCrmStore.getState().leaveBalances[siddharth.id].casualUsed === balStart + 3, 'Approved leave deducts 3d once');
sOk(!useCrmStore.getState().reviewLeave(applyRes.leave.id, 'Approved', vikramActor).ok, 'cannot double-approve leave');
const revNotif = useCrmStore.getState().notifications[0];
sOk(revNotif.recipientId === siddharth.id && attUtil.isNotificationVisibleToUser(revNotif, priya, canFor(priya)) === false, 'approval notification targets only requesting SE');

// Reject half-day leave — balance unchanged, cannot re-approve rejected
const sickBefore = useCrmStore.getState().leaveBalances[siddharth.id].sickUsed;
const rejRes = useCrmStore.getState().reviewLeave(halfRes.leave.id, 'Rejected', vikramActor, 'Peak store day');
sOk(rejRes.ok && rejRes.leave?.status === 'Rejected', 'manager rejects half-day leave');
sOk(useCrmStore.getState().leaveBalances[siddharth.id].sickUsed === sickBefore, 'Rejected leave does not deduct balance');
sOk(!useCrmStore.getState().reviewLeave(halfRes.leave.id, 'Approved', vikramActor).ok, 'Rejected leave cannot be approved later');

// Cancel security & balance refund
sOk(!useCrmStore.getState().cancelLeave(applyRes.leave.id, undefined).ok, 'missing actor rejected on cancelLeave');
sOk(!useCrmStore.getState().cancelLeave(applyRes.leave.id, { user: priya, directReportIds: [], tenant: ALPHA_TENANT }).ok, 'unrelated SE cannot cancel Siddharth leave');
sOk(!useCrmStore.getState().cancelLeave(halfRes.leave.id, siddharthActor).ok, 'cannot cancel Rejected leave');

// Pending cancellation does NOT refund
const earnedStart = useCrmStore.getState().leaveBalances[vikram.id].earnedUsed;
sOk(useCrmStore.getState().cancelLeave(vApply.leave.id, vikramActor).ok, 'owner cancels Pending leave');
sOk(useCrmStore.getState().leaveBalances[vikram.id].earnedUsed === earnedStart, 'Pending cancel does not alter balance');

// Approved cancellation REFUNDS exact daysCount once; repeat cancel blocked
const cancelApproved = useCrmStore.getState().cancelLeave(applyRes.leave.id, siddharthActor);
sOk(cancelApproved.ok && cancelApproved.leave?.status === 'Cancelled', 'owner cancels Approved leave');
sOk(useCrmStore.getState().leaveBalances[siddharth.id].casualUsed === balStart, 'Approved cancel refunds 3d cleanly');
sOk(!useCrmStore.getState().cancelLeave(applyRes.leave.id, siddharthActor).ok, 'duplicate cancel blocked (no double refund)');

// Attendance integration: approved full-day blocks check-in; half-day allows check-in; cancelled restores check-in
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const todayHalf = useCrmStore.getState().applyLeave({
  ...baseParams,
  leaveType: 'Casual',
  dayMode: 'Second Half',
  fromDate: today,
  toDate: today,
  reason: 'Afternoon errand',
}, siddharthActor);
useCrmStore.getState().reviewLeave(todayHalf.leave.id, 'Approved', vikramActor);
const ciHalf = useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
}, siddharthActor);
sOk(ciHalf.ok, 'approved half-day leave does NOT block attendance check-in');

// Cancel half-day so Siddharth has no overlap, apply full-day on today, approve, verify check-in blocked
useCrmStore.getState().cancelLeave(todayHalf.leave.id, siddharthActor);
useCrmStore.setState((s) => ({
  attendance: s.attendance.filter((a) => !(a.employeeId === siddharth.id && a.date === today)),
}));
const todayFull = useCrmStore.getState().applyLeave({
  ...baseParams,
  leaveType: 'Casual',
  dayMode: 'Full Day',
  fromDate: today,
  toDate: today,
  reason: 'Full day off',
}, siddharthActor);
useCrmStore.getState().reviewLeave(todayFull.leave.id, 'Approved', vikramActor);
sOk(!useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
}, siddharthActor).ok, 'approved full-day leave blocks attendance check-in');
useCrmStore.getState().cancelLeave(todayFull.leave.id, siddharthActor);
sOk(useCrmStore.getState().checkIn({
  employeeId: siddharth.id,
  employeeName: siddharth.name,
  branchId: 'alpha-b1',
  branchName: 'Bengaluru HQ',
  locationStatus: 'Verified',
}, siddharthActor).ok, 'cancelling approved full-day leave restores check-in');

// Positive Reassign happy-path & ApprovalsQueue conflict-routing / half-day lock checks
const dReassign = shiftIsoDate(today, 40);
const reassignTask = {
  id: 'task-lv-reassign-1',
  title: 'Store audit during leave',
  description: 'Cover boutique visit',
  assigneeId: siddharth.id,
  assigneeName: siddharth.name,
  assignedById: vikram.id,
  assignedByName: vikram.name,
  dueDate: dReassign,
  priority: 'Medium',
  status: 'Pending',
  branchId: 'alpha-b1',
  reviewStatus: 'Not Reviewed',
  reminderSet: false,
  updatedAt: today,
};
useCrmStore.setState((s) => ({ tasks: [reassignTask, ...s.tasks] }));
const reassignLeave = useCrmStore.getState().applyLeave({
  ...baseParams,
  leaveType: 'Casual',
  dayMode: 'Full Day',
  fromDate: dReassign,
  toDate: dReassign,
  reason: 'Appointment',
}, siddharthActor);
sOk(reassignLeave.ok, 'reassign test leave created');
sOk(leavesUtil.getConflictingTasksForLeave(useCrmStore.getState().tasks, siddharth.id, dReassign, dReassign).length === 1, 'queue detects conflicting task and routes to conflict review');
const casualBeforeReassign = useCrmStore.getState().leaveBalances[siddharth.id].casualUsed;
const reassignApprove = useCrmStore.getState().reviewLeave(
  reassignLeave.leave.id,
  'Approved',
  vikramActor,
  'Reassigned to Priya',
  [{ taskId: reassignTask.id, action: 'reassign', newAssigneeId: priya.id, newAssigneeName: priya.name }]
);
const reassignedTask = useCrmStore.getState().tasks.find((t) => t.id === reassignTask.id);
sOk(reassignApprove.ok && reassignedTask?.assigneeId === priya.id && reassignedTask?.assigneeName === priya.name, 'positive reassign updates assigneeId and assigneeName');
sOk(reassignApprove.leave?.rescheduledTaskIds?.includes(reassignTask.id) === true, 'rescheduledTaskIds records reassigned task');
sOk(useCrmStore.getState().leaveBalances[siddharth.id].casualUsed === casualBeforeReassign + 1, 'reassigned leave approval deducts 1d once');
sOk(!useCrmStore.getState().reviewLeave(reassignLeave.leave.id, 'Approved', siddharthActor).ok, 'unauthorized SE cannot approve via deep-link route');
sOk(!useCrmStore.getState().reviewLeave(reassignLeave.leave.id, 'Approved', vikramActor).ok, 'duplicate approval blocked');

// AsyncStorage persistence & tenant isolation
await new Promise((r) => setTimeout(r, 20));
const persistedRaw = [...memStorage.entries()].find(([k]) => k.endsWith('alpha'))?.[1];
const persisted = persistedRaw ? JSON.parse(persistedRaw) : null;
sOk(Boolean(persisted?.leaves?.some((l) => l.id === applyRes.leave.id && l.status === 'Cancelled')), 'cancelled leave persisted in AsyncStorage');
await useCrmStore.getState().hydrateForTenant('beta');
sOk(!useCrmStore.getState().leaves.some((l) => l.id === applyRes.leave.id), 'alpha leave does not leak into beta tenant');

console.log(`LEAVE_STORE_TESTS_PASSED=${storePassed}`);

// 3. Timezone timestamp tests (runtime, controlled clock) + LeaveRequestsScreen wiring checks (static)
let parityPassed = 0;
const pOk = (cond, msg) => { assert.equal(cond, true, msg); parityPassed += 1; };

const RealDate = globalThis.Date;
const withFixedClock = (isoInstant, fn) => {
  const fixedMs = new RealDate(isoInstant).getTime();
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixedMs);
      else super(...args);
    }
    static now() { return fixedMs; }
  }
  globalThis.Date = MockDate;
  try { return fn(); } finally { globalThis.Date = RealDate; }
};

await useCrmStore.getState().hydrateForTenant('alpha');

// 3a. applyLeave & reviewLeave appliedAt / reviewedAt across timezones
const tzDay = '2027-03-10';
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  const istApply = useCrmStore.getState().applyLeave(
    { ...baseParams, fromDate: tzDay, toDate: tzDay, reason: 'IST midnight test' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } }
  );
  pOk(istApply.ok && istApply.leave?.appliedAt === '2026-12-26 00:05', 'applyLeave appliedAt uses Asia/Kolkata across midnight');

  const istRev = useCrmStore.getState().reviewLeave(
    istApply.leave.id,
    'Approved',
    { ...vikramActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kolkata' } },
    'Approved IST'
  );
  pOk(istRev.ok && istRev.leave?.reviewedAt === '2026-12-26 00:05', 'reviewLeave reviewedAt uses Asia/Kolkata across midnight');
});

const tzDay2 = '2027-03-12';
withFixedClock('2026-12-25T03:46:00.000Z', () => {
  const nptApply = useCrmStore.getState().applyLeave(
    { ...baseParams, fromDate: tzDay2, toDate: tzDay2, reason: 'NPT test' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Asia/Kathmandu' } }
  );
  pOk(nptApply.ok && nptApply.leave?.appliedAt === '2026-12-25 09:31', 'applyLeave appliedAt uses Asia/Kathmandu (+05:45)');
});

const tzDay3 = '2027-03-14';
withFixedClock('2026-07-15T14:00:00.000Z', () => {
  const edtApply = useCrmStore.getState().applyLeave(
    { ...baseParams, fromDate: tzDay3, toDate: tzDay3, reason: 'DST EDT test' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'America/New_York' } }
  );
  pOk(edtApply.ok && edtApply.leave?.appliedAt === '2026-07-15 10:00', 'applyLeave appliedAt uses America/New_York EDT (-04:00)');
});

const tzDay4 = '2027-03-16';
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  const utcApply = useCrmStore.getState().applyLeave(
    { ...baseParams, fromDate: tzDay4, toDate: tzDay4, reason: 'UTC test' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'UTC' } }
  );
  pOk(utcApply.ok && utcApply.leave?.appliedAt === '2026-12-25 18:35', 'applyLeave appliedAt uses UTC');
});

const tzDay5 = '2027-03-18';
withFixedClock('2026-12-25T18:35:00.000Z', () => {
  const invApply = useCrmStore.getState().applyLeave(
    { ...baseParams, fromDate: tzDay5, toDate: tzDay5, reason: 'Invalid TZ test' },
    { ...siddharthActor, tenant: { ...ALPHA_TENANT, timezone: 'Invalid/TZ' } }
  );
  pOk(invApply.ok && invApply.leave?.appliedAt === '2026-12-26 00:05', 'invalid timezone falls back safely to Asia/Kolkata');
});

// 3b. Static source-wiring checks on LeaveRequestsScreen.tsx
const leaveScreenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/sales-executive/attendance/LeaveRequestsScreen.tsx'), 'utf8');
pOk(
  leaveScreenSrc.includes('prevTenantIdRef') &&
    leaveScreenSrc.includes('setDetailsTarget(null)') &&
    leaveScreenSrc.includes('setCancelTarget(null)') &&
    leaveScreenSrc.includes('setReviewTarget(null)') &&
    leaveScreenSrc.includes('setTaskChoices({})') &&
    leaveScreenSrc.includes('setOpen(false)'),
  'LeaveRequestsScreen resets all tenant-specific local state on tenant switch'
);
const tzPropMatches = leaveScreenSrc.match(/timeZone=\{tenantTimeZone\}/g) ?? [];
pOk(tzPropMatches.length >= 3, 'all 3 Leave DatePickerField instances receive timeZone={tenantTimeZone}');
pOk(leaveScreenSrc.includes('canReviewDet') && leaveScreenSrc.includes('openReview(target, \'Approved\')') && leaveScreenSrc.includes('openReview(target, \'Rejected\')'), 'Details BottomSheet includes Approve and Reject actions reusing openReview');
pOk(leaveScreenSrc.includes("setSubmitting('apply')") && leaveScreenSrc.includes("setSubmitting('review')") && leaveScreenSrc.includes("setSubmitting('cancel')"), 'submitting double-tap guard wired for Apply, Review, and Cancel');
pOk(leaveScreenSrc.includes('!scoped.some((l) => l.id === reviewTarget.id)') && leaveScreenSrc.includes('!scoped.some((l) => l.id === cancelTarget.id)'), 'Review and Cancel handlers block stale previous-tenant records');
const tenantFilterMatches = leaveScreenSrc.match(/filterSameTenantColleagues\(/g) ?? [];
pOk(tenantFilterMatches.length >= 2 && !leaveScreenSrc.includes('!activeTenantId || e.tenantId === activeTenantId'), 'colleagueOptions and defaultColleague use fail-closed filterSameTenantColleagues (no fail-open check)');

// 3c. Runtime fail-closed tests for filterSameTenantColleagues
const mixEmployees = [
  { id: 'a-mgr', status: 'active', tenantId: 'alpha', branchId: 'alpha-b1', roleCategory: 'sales_manager' },
  { id: 'a-se1', status: 'active', tenantId: 'alpha', branchId: 'alpha-b1', roleCategory: 'field_sales_executive' },
  { id: 'a-se2', status: 'active', tenantId: 'alpha', branchId: 'alpha-b2', roleCategory: 'field_sales_executive' },
  { id: 'a-inact', status: 'inactive', tenantId: 'alpha', branchId: 'alpha-b1', roleCategory: 'field_sales_executive' },
  { id: 'b-se1', status: 'active', tenantId: 'beta', branchId: 'beta-b1', roleCategory: 'field_sales_executive' },
  { id: 'noten-se', status: 'active', tenantId: undefined, branchId: 'alpha-b1', roleCategory: 'field_sales_executive' },
];
const mgrUser = { id: 'a-mgr', branchId: 'alpha-b1', roleCategory: 'sales_manager' };

pOk(leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, undefined, 'a-se1', 'company', []).length === 0, 'undefined tenantId returns empty colleague list (fail-closed)');
pOk(leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, null, 'a-se1', 'company', []).length === 0, 'null tenantId returns empty colleague list (fail-closed)');
pOk(leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, '', 'a-se1', 'company', []).length === 0, 'empty tenantId returns empty colleague list (fail-closed)');
pOk(leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, '   ', 'a-se1', 'company', []).length === 0, 'whitespace tenantId returns empty colleague list (fail-closed)');
pOk(leavesUtil.filterSameTenantColleagues(mixEmployees, null, 'alpha', 'a-se1', 'company', []).length === 0, 'missing user returns empty colleague list');

const alphaCompany = leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, 'alpha', 'a-se1', 'company', []);
assert.deepEqual(alphaCompany.map((e) => e.id), ['a-mgr', 'a-se2']);
parityPassed += 1;

const alphaBranch = leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, 'alpha', undefined, 'branch', []);
assert.deepEqual(alphaBranch.map((e) => e.id), ['a-mgr', 'a-se1']);
parityPassed += 1;

const alphaDirect = leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, 'alpha', 'a-se1', 'direct_reports', ['a-se1', 'b-se1']);
assert.deepEqual(alphaDirect.map((e) => e.id), ['a-mgr']);
parityPassed += 1;

const defaultMissingTenant = leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, '', 'a-se1', 'company', [])[0]?.id;
const defaultValidTenant = leavesUtil.filterSameTenantColleagues(mixEmployees, mgrUser, 'alpha', 'a-se1', 'company', [])[0]?.id;
pOk(defaultMissingTenant === undefined, 'defaultColleague is undefined when tenant context is missing');
pOk(defaultValidTenant === 'a-mgr', 'defaultColleague comes strictly from matching tenant');

console.log(`LEAVE_PARITY_TESTS_PASSED=${parityPassed}`);
console.log('ALL_LEAVES_VERIFICATION_OK=1');
