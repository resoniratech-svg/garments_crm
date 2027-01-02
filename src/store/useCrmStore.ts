import { create } from 'zustand';
import {
  INITIAL_ACTIVITIES,
  INITIAL_ATTENDANCE,
  INITIAL_CALLS,
  INITIAL_CUSTOMERS,
  INITIAL_LEADS,
  INITIAL_LEAVE_BALANCES,
  INITIAL_LEAVES,
  INITIAL_NOTIFICATIONS,
  INITIAL_TASKS,
  INITIAL_VISITS,
} from '@/data/sampleData';
import { zustandAsyncStorage } from '@/services/storage';
import {
  AttendanceLocationSnapshot,
  AttendanceRecord,
  CallLogRecord,
  CrmActivityRecord,
  CustomerRecord,
  FieldVisitBreak,
  FieldVisitRecord,
  FieldVisitStop,
  LeadRecord,
  LeadStatus,
  LeaveBalanceRecord,
  LeaveDayMode,
  LeaveRecord,
  LeaveType,
  NotificationItem,
  NotificationPreferences,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TravelSegmentRecord,
} from '@/types/erp';
import {
  addMinutesToTime,
  calculateDaysBetween,
  formatShortTimestamp,
  getCurrentTimeHHMM,
  getTodayIsoDate,
} from '@/utils/date';
import {
  ensureUniqueCustomerCode,
  generateCustomerCode,
} from '@/utils/customer';
import {
  DEFAULT_NOTIFICATION_PREFS,
  normalizeNotificationPrefs,
} from '@/utils/notifications';
import {
  canAccessModule,
  getModuleScope,
  hasSpecialCapability,
  isRecordInScope,
} from '@/services/permissions';
import { deriveTaskStatus } from '@/utils/date';
import { resolveTaskStatusOnCreate, resolveTaskStatusOnDueDateChange } from '@/utils/tasks';
import {
  calculateElapsedMinutesFromTimestamps,
  evaluateVisitLocationVerification,
  findActiveTravelForEmployee,
  findActiveVisitForEmployee,
  formatVisitAuditTimestamp,
  getEffectiveVisitStatus,
  isValidIsoDate,
  isValidVisitTime,
} from '@/utils/visits';
import {
  canPerformPersonalAttendanceShift,
  assertMandatoryAttendanceForActor,
  formatCapturedTimeInTimeZone,
  getCheckInStatus,
  getCheckOutStatus,
  isValidAttendanceTime,
  reconcileMidnightAutoCheckOutRecords,
  resolveSafeTimeZone,
  sanitizeAttendanceLocationSnapshot,
} from '@/utils/attendance';
import {
  adjustLeaveBalance,
  calculateLeaveDays,
  DEFAULT_LEAVE_BALANCE,
  hasOverlappingLeave,
  isValidLeaveIsoDate,
} from '@/utils/leaves';
import { calculateDistanceKm, isValidCoordinate } from '@/utils/routeMap';
import { TenantConfig, UserAccount } from '@/types/erp';

export interface TaskActionActor {
  user: UserAccount | null;
  directReportIds: string[];
  tenant?: TenantConfig | null;
  activeEmployeeIds?: string[];
}

export interface TaskActionResult {
  ok: boolean;
  error?: string;
}

export interface TaskCreateResult extends TaskActionResult {
  task?: TaskRecord;
}

export interface TaskBatchResult extends TaskActionResult {
  created: TaskRecord[];
  skippedDuplicates: number;
}

function makeNotif(title: string, message: string): NotificationItem {
  return {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    message,
    timestamp: formatShortTimestamp(),
    read: false,
    category: 'task',
    targetRoute: '/(app)/tasks',
    requiredModule: 'tasks',
  };
}

function prependUniqueNotifications(
  existing: NotificationItem[],
  incoming: NotificationItem[]
): NotificationItem[] {
  const seen = new Set(existing.map((n) => `${n.category}|${n.title}|${n.message}`));
  const unique: NotificationItem[] = [];
  for (const n of incoming) {
    const key = `${n.category}|${n.title}|${n.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(n);
  }
  return unique.length > 0 ? [...unique, ...existing] : existing;
}

interface CrmState {
  tenantId: string | null;
  leads: LeadRecord[];
  customers: CustomerRecord[];
  calls: CallLogRecord[];
  activities: CrmActivityRecord[];
  tasks: TaskRecord[];
  attendance: AttendanceRecord[];
  visits: FieldVisitRecord[];
  travelSegments: TravelSegmentRecord[];
  leaves: LeaveRecord[];
  leaveBalances: Record<string, LeaveBalanceRecord>;
  notifications: NotificationItem[];
  notificationPrefs: NotificationPreferences;

  hydrateForTenant: (tenantId: string) => Promise<void>;
  clearInMemory: () => void;

  // Leads
  upsertLead: (lead: LeadRecord, isNew: boolean) => void;
  updateLeadStatus: (leadId: string, status: LeadStatus, lostReason?: string) => void;
  convertLeadToCustomer: (
    leadId: string,
    details?: {
      businessName?: string;
      category?: string;
      city?: string;
      state?: string;
      address?: string;
      taxId?: string;
      assignedEmployeeId?: string;
      assignedEmployeeName?: string;
      notes?: string;
    }
  ) => CustomerRecord | null;

  // Customers
  upsertCustomer: (customer: CustomerRecord, isNew: boolean, actor?: { id: string; name: string }) => void;
  reassignCustomerOwner: (customerId: string, employeeId: string, employeeName: string) => void;
  addCustomerNote: (customerId: string, customerName: string, employeeId: string, employeeName: string, title: string, description: string) => void;

  // Calls
  addCallLog: (call: Omit<CallLogRecord, 'id' | 'timestamp' | 'userEntered'>, createFollowUpTask?: boolean) => CallLogRecord;
  completeCallFollowUp: (callId: string) => void;

  // Calendar / Activities
  addActivity: (activity: Omit<CrmActivityRecord, 'id' | 'timestamp'>) => CrmActivityRecord;
  updateActivityStatus: (
    activityId: string,
    status: CrmActivityRecord['status'],
    note?: string,
    outcome?: string,
    actor?: TaskActionActor
  ) => TaskActionResult;
  rescheduleActivity: (
    activityId: string,
    date: string,
    time: string,
    reason: string,
    durationMinutes?: number,
    actor?: TaskActionActor
  ) => TaskActionResult;

  // Tasks (actor is required for store-level RBAC, scope, and self-verification checks)
  createTask: (
    task: Omit<TaskRecord, 'id' | 'updatedAt' | 'reviewStatus'>,
    actor: TaskActionActor
  ) => TaskCreateResult;
  createTasksBatch: (
    tasks: Array<Omit<TaskRecord, 'id' | 'updatedAt' | 'reviewStatus'>>,
    actor: TaskActionActor
  ) => TaskBatchResult;
  updateTask: (
    taskId: string,
    patch: Partial<
      Pick<
        TaskRecord,
        | 'title'
        | 'description'
        | 'priority'
        | 'dueDate'
        | 'dueTime'
        | 'assigneeId'
        | 'assigneeName'
        | 'teamId'
        | 'teamName'
        | 'customerId'
        | 'customerName'
        | 'progressNote'
        | 'completionRemarks'
        | 'reminderSet'
        | 'attachments'
      >
    >,
    actor: TaskActionActor
  ) => TaskActionResult;
  updateTaskStatus: (
    taskId: string,
    status: TaskStatus,
    note: string | undefined,
    actor: TaskActionActor,
    options?: { progressNote?: string; completionRemarks?: string }
  ) => TaskActionResult;
  reviewTask: (
    taskId: string,
    decision: 'Verified' | 'Follow-up Requested',
    actor: TaskActionActor,
    reviewNote?: string
  ) => TaskActionResult;

  // Attendance (actor required for ownership, scope, duplicate, leave & approval guards)
  checkIn: (
    params: {
      employeeId: string;
      employeeName: string;
      branchId: string;
      branchName: string;
      locationStatus: AttendanceRecord['locationStatus'];
      coordinates?: { lat: number; lng: number };
      accuracyMeters?: number;
      checkInLocation?: AttendanceLocationSnapshot;
      timeOverride?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult & { record?: AttendanceRecord };
  checkOut: (
    attendanceId: string,
    coordinates: { lat: number; lng: number } | undefined,
    actor: TaskActionActor,
    timeOverride?: string,
    checkOutLocation?: AttendanceLocationSnapshot
  ) => TaskActionResult & { record?: AttendanceRecord };
  reconcileMidnightAutoCheckOut: (tenantTimeZone?: string, nowIso?: string) => number;
  requestAttendanceCorrection: (
    attendanceId: string,
    requestedCheckOut: string,
    reason: string,
    actor: TaskActionActor
  ) => TaskActionResult;
  reviewAttendanceCorrection: (
    attendanceId: string,
    decision: 'Approved' | 'Rejected',
    actor: TaskActionActor
  ) => TaskActionResult;

  // Visits (actor required for RBAC, scope, ownership, and transition checks)
  upsertVisit: (
    visit: FieldVisitRecord,
    isNew: boolean,
    actor: TaskActionActor
  ) => TaskActionResult;
  startVisit: (
    visitId: string,
    coordinates: { lat: number; lng: number } | undefined,
    locationStatus: FieldVisitRecord['locationStatus'],
    actor: TaskActionActor,
    meta?: {
      accuracyMeters?: number;
      timestamp?: string;
    }
  ) => TaskActionResult;
  completeVisit: (
    visitId: string,
    params: {
      outcome: string;
      remarks: string;
      coordinates?: { lat: number; lng: number };
      locationStatus?: FieldVisitRecord['locationStatus'];
      followUpRequired?: boolean;
      nextFollowUpDate?: string;
      attachmentName?: string;
      accuracyMeters?: number;
      timestamp?: string;
      quotationId?: string;
      quotationNumber?: string;
      salesOrderId?: string;
      salesOrderNumber?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;
  startTravel: (
    params: {
      fromVisitId?: string;
      fromLabel: string;
      toVisitId?: string;
      toLabel?: string;
      coordinates?: { lat: number; lng: number };
      accuracyMeters?: number;
      locationStatus?: TravelSegmentRecord['locationStatus'];
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult & { segment?: TravelSegmentRecord };
  cancelTravel: (
    segmentId: string,
    reason: string,
    actor: TaskActionActor
  ) => TaskActionResult;
  reassignVisit: (
    visitId: string,
    params: {
      employeeId: string;
      employeeName: string;
      branchId?: string;
      note?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;
  rescheduleVisit: (
    visitId: string,
    plannedDate: string,
    plannedTime: string,
    actor: TaskActionActor,
    reason?: string
  ) => TaskActionResult;
  cancelVisit: (
    visitId: string,
    reason: string,
    actor: TaskActionActor
  ) => TaskActionResult;
  startVisitStopTravel: (
    visitId: string,
    stopId: string,
    params: {
      coordinates?: { lat: number; lng: number };
      accuracyMeters?: number;
      locationStatus?: FieldVisitRecord['locationStatus'];
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;
  markVisitStopArrived: (
    visitId: string,
    stopId: string,
    params: {
      coordinates?: { lat: number; lng: number };
      accuracyMeters?: number;
      locationStatus?: FieldVisitRecord['locationStatus'];
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;
  completeVisitStop: (
    visitId: string,
    stopId: string,
    params: {
      outcome: string;
      remarks?: string;
      coordinates?: { lat: number; lng: number };
      accuracyMeters?: number;
      locationStatus?: FieldVisitRecord['locationStatus'];
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;
  startVisitBreak: (
    visitId: string,
    params: {
      label: string;
      coordinates?: { lat: number; lng: number };
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult & { breakRecord?: FieldVisitBreak };
  endVisitBreak: (
    visitId: string,
    breakId: string,
    params: {
      timestamp?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult;

  // Leaves (actor required for RBAC, scope, overlap, self-approval, atomic task updates & refund guards)
  applyLeave: (
    params: {
      tenantId: string;
      employeeId: string;
      employeeName: string;
      reportingManagerId?: string;
      branchId?: string;
      leaveType: LeaveType;
      dayMode: LeaveDayMode;
      fromDate: string;
      toDate: string;
      reason: string;
      handoverNote?: string;
    },
    actor: TaskActionActor
  ) => TaskActionResult & { leave?: LeaveRecord };
  reviewLeave: (
    leaveId: string,
    decision: 'Approved' | 'Rejected',
    actor: TaskActionActor,
    remarks?: string,
    taskAdjustments?: Array<{
      taskId: string;
      action: 'reschedule' | 'reassign' | 'keep';
      newDueDate?: string;
      newAssigneeId?: string;
      newAssigneeName?: string;
    }>
  ) => TaskActionResult & { leave?: LeaveRecord };
  cancelLeave: (
    leaveId: string,
    actor: TaskActionActor
  ) => TaskActionResult & { leave?: LeaveRecord };

  // Notifications
  addNotification: (item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => void;
  markNotificationRead: (id: string) => void;
  toggleNotificationRead: (id: string) => void;
  markAllNotificationsRead: (visibleIds?: ReadonlyArray<string>) => number;
  updateNotificationPrefs: (prefs: NotificationPreferences) => void;
}

const CRM_STORAGE_PREFIX = 'resonira-mobile-crm-v2:';

function getCrmSeedState(tenantId: string) {
  if (tenantId === 'alpha') {
    return {
      tenantId,
      leads: INITIAL_LEADS,
      customers: INITIAL_CUSTOMERS,
      calls: INITIAL_CALLS,
      activities: INITIAL_ACTIVITIES,
      tasks: INITIAL_TASKS,
      attendance: INITIAL_ATTENDANCE,
      visits: INITIAL_VISITS,
      travelSegments: [],
      leaves: INITIAL_LEAVES,
      leaveBalances: INITIAL_LEAVE_BALANCES,
      notifications: INITIAL_NOTIFICATIONS,
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
    };
  }
  return {
    tenantId,
    leads: [],
    customers: [],
    calls: [],
    activities: [],
    tasks: [],
    attendance: [],
    visits: [],
    travelSegments: [],
    leaves: [],
    leaveBalances: {},
    notifications: [],
    notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
  };
}

const EMPTY_CRM_STATE = {
  tenantId: null as string | null,
  leads: [] as LeadRecord[],
  customers: [] as CustomerRecord[],
  calls: [] as CallLogRecord[],
  activities: [] as CrmActivityRecord[],
  tasks: [] as TaskRecord[],
  attendance: [] as AttendanceRecord[],
  visits: [] as FieldVisitRecord[],
  travelSegments: [] as TravelSegmentRecord[],
  leaves: [] as LeaveRecord[],
  leaveBalances: {} as Record<string, LeaveBalanceRecord>,
  notifications: [] as NotificationItem[],
  notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
};

let crmHydrationSeq = 0;

/**
 * Store-level mandatory attendance guard for legacy CRM mutations that do not
 * receive an explicit actor parameter. Uses lazy runtime lookup of useAuthStore
 * to avoid a circular module-load dependency while failing closed for any
 * authenticated mandatory-attendance role before check-in, after check-out,
 * or on tenant mismatch.
 */
function isLegacyCrmMutationAllowed(
  crmTenantId: string | null,
  attendance: AttendanceRecord[]
): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const authMod = require('@/store/useAuthStore') as typeof import('@/store/useAuthStore');
    const authState = authMod.useAuthStore?.getState?.();
    const user = authState?.currentUser ?? null;
    if (!user || user.status !== 'active') return false;
    const tenant = authState?.activeTenant ?? null;
    if (!tenant || !crmTenantId || tenant.id !== crmTenantId) return false;
    return assertMandatoryAttendanceForActor({
      user,
      tenant,
      crmTenantId,
      attendance,
    }).ok;
  } catch {
    return false;
  }
}

export const useCrmStore = create<CrmState>()((set, get) => ({
      ...EMPTY_CRM_STATE,

      hydrateForTenant: async (tenantId) => {
        crmHydrationSeq += 1;
        const seq = crmHydrationSeq;
        try {
          const raw = await zustandAsyncStorage.getItem(`${CRM_STORAGE_PREFIX}${tenantId}`);
          if (seq !== crmHydrationSeq) return;
          if (raw) {
            const parsed = JSON.parse(raw);
            if (seq !== crmHydrationSeq) return;
            set({
              ...getCrmSeedState(tenantId),
              ...parsed,
              travelSegments: Array.isArray(parsed?.travelSegments) ? parsed.travelSegments : [],
              notificationPrefs: normalizeNotificationPrefs(parsed?.notificationPrefs),
              tenantId,
            });
            return;
          }
        } catch {
          if (seq !== crmHydrationSeq) return;
          // Fall back to fresh tenant seed
        }
        if (seq !== crmHydrationSeq) return;
        set(getCrmSeedState(tenantId));
      },

      clearInMemory: () => {
        crmHydrationSeq += 1;
        set({ ...EMPTY_CRM_STATE });
      },

      upsertLead: (lead, isNew) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        set((s) => ({
          leads: isNew ? [lead, ...s.leads] : s.leads.map((l) => (l.id === lead.id ? lead : l)),
        }));
      },

      updateLeadStatus: (leadId, status, lostReason) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        set((s) => ({
          leads: s.leads.map((l) =>
            l.id === leadId ? { ...l, status, lostReason: lostReason ?? l.lostReason } : l
          ),
        }));
      },

      convertLeadToCustomer: (leadId, details) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return null;
        const lead = get().leads.find((l) => l.id === leadId);
        if (!lead) return null;
        if (lead.convertedCustomerId) {
          return get().customers.find((c) => c.id === lead.convertedCustomerId) ?? null;
        }
        const today = getTodayIsoDate();
        const newCust: CustomerRecord = {
          id: `c-${Date.now()}`,
          code: generateCustomerCode(get().tenantId, get().customers),
          businessName: details?.businessName?.trim() || lead.companyName || lead.leadName,
          contactPerson: lead.leadName,
          category: details?.category?.trim() || 'Retail Partner',
          phone: lead.mobileNumber,
          email: lead.email || '',
          address: details?.address?.trim() || '',
          city: details?.city?.trim() || 'Bengaluru',
          state: details?.state?.trim() || 'Karnataka',
          taxId: details?.taxId?.trim().toUpperCase() || '',
          assignedEmployeeId: details?.assignedEmployeeId || lead.assignedEmployeeId,
          assignedEmployeeName: details?.assignedEmployeeName || lead.assignedEmployeeName,
          branchId: lead.branchId,
          status: 'Active',
          tags: [lead.leadSource],
          notes: details?.notes?.trim() ?? lead.notes,
          createdAt: today,
          convertedFromLeadId: lead.id,
          convertedFromLeadCode: lead.code,
          leadSource: lead.leadSource,
          leadConvertedAt: today,
        };
        set((s) => ({
          customers: [newCust, ...s.customers],
          leads: s.leads.map((l) =>
            l.id === leadId
              ? { ...l, status: 'Converted', convertedCustomerId: newCust.id, convertedAt: today }
              : l
          ),
        }));
        return newCust;
      },

      upsertCustomer: (customer, isNew, actor) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        set((s) => {
          const finalCode = isNew
            ? ensureUniqueCustomerCode(s.tenantId, customer.code, s.customers)
            : customer.code;
          const recordToSave: CustomerRecord = { ...customer, code: finalCode };
          const nextActivities = isNew
            ? [
                {
                  id: `act-note-${Date.now().toString(36)}-${recordToSave.id}`,
                  type: 'note' as const,
                  customerId: recordToSave.id,
                  customerName: recordToSave.businessName,
                  employeeId: actor?.id ?? recordToSave.assignedEmployeeId,
                  employeeName: actor?.name ?? recordToSave.assignedEmployeeName,
                  branchId: recordToSave.branchId,
                  title: 'Customer Account Created',
                  description: `${recordToSave.category} account opened (${recordToSave.code}). Contact: ${recordToSave.contactPerson}.`,
                  date: getTodayIsoDate(),
                  time: 'Just now',
                  timestamp: formatShortTimestamp(),
                  status: 'Completed' as const,
                },
                ...s.activities,
              ]
            : s.activities;
          return {
            customers: isNew
              ? [recordToSave, ...s.customers]
              : s.customers.map((c) => (c.id === recordToSave.id ? recordToSave : c)),
            activities: nextActivities,
          };
        });
      },

      reassignCustomerOwner: (customerId, employeeId, employeeName) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        set((s) => ({
          customers: s.customers.map((c) =>
            c.id === customerId
              ? { ...c, assignedEmployeeId: employeeId, assignedEmployeeName: employeeName }
              : c
          ),
        }));
      },

      addCustomerNote: (customerId, customerName, employeeId, employeeName, title, description) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        const entry: CrmActivityRecord = {
          id: `act-${Date.now()}`,
          type: 'note',
          customerId,
          customerName,
          employeeId,
          employeeName,
          title,
          description,
          date: getTodayIsoDate(),
          timestamp: formatShortTimestamp(),
          status: 'Completed',
        };
        set((s) => ({ activities: [entry, ...s.activities] }));
      },

      addCallLog: (call, createFollowUpTask = false) => {
        const rec: CallLogRecord = {
          ...call,
          id: `call-${Date.now()}`,
          timestamp: formatShortTimestamp(),
          userEntered: true,
        };
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) {
          return rec;
        }
        let linkedTask: TaskRecord | undefined;
        if (createFollowUpTask && call.followUpDate) {
          linkedTask = {
            id: `tsk-${Date.now()}`,
            title: `Follow-up call: ${call.customerName || call.leadName || call.contactPerson}`,
            description: call.followUpNotes || call.remarks || `Callback regarding ${call.outcome}`,
            priority: 'Medium' as TaskPriority,
            status: 'Pending',
            dueDate: call.followUpDate,
            dueTime: call.followUpTime || '11:00',
            assigneeType: 'employee',
            assigneeId: call.followUpEmployeeId || call.employeeId,
            assigneeName: call.followUpEmployeeName || call.employeeName,
            createdById: call.employeeId,
            createdByName: call.employeeName,
            branchId: call.branchId || 'alpha-b1',
            customerId: call.customerId || undefined,
            customerName: call.customerName || call.leadName,
            reviewStatus: 'Not Reviewed',
            reminderSet: call.reminderSet ?? true,
            updatedAt: formatShortTimestamp(),
          };
          rec.linkedTaskId = linkedTask.id;
        }
        set((s) => ({
          calls: [rec, ...s.calls],
          tasks: linkedTask ? [linkedTask, ...s.tasks] : s.tasks,
        }));
        return rec;
      },

      completeCallFollowUp: (callId) => {
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) return;
        set((s) => ({
          calls: s.calls.map((c) => (c.id === callId ? { ...c, followUpCompleted: true } : c)),
        }));
      },

      addActivity: (activity) => {
        const rec: CrmActivityRecord = {
          ...activity,
          id: `act-${Date.now()}`,
          timestamp: formatShortTimestamp(),
        };
        if (!isLegacyCrmMutationAllowed(get().tenantId, get().attendance)) {
          return rec;
        }
        set((s) => ({ activities: [rec, ...s.activities] }));
        return rec;
      },

      updateActivityStatus: (activityId, status, note, outcome, actor) => {
        const target = get().activities.find((a) => a.id === activityId);
        if (!target) {
          return { ok: false, error: 'Activity not found.' };
        }
        if (actor) {
          if (!actor.user) {
            return { ok: false, error: 'Authentication required.' };
          }
          if (actor.tenant?.id && actor.user.tenantId && actor.user.tenantId !== actor.tenant.id) {
            return { ok: false, error: 'Cross-tenant access denied.' };
          }
          if (!canAccessModule(actor.user, 'calendar', 'edit', actor.tenant)) {
            return { ok: false, error: 'You do not have permission to update calendar events.' };
          }
          const calScope = getModuleScope(actor.user, 'calendar');
          if (!isRecordInScope(target, actor.user, calScope, actor.directReportIds)) {
            return { ok: false, error: 'You cannot modify an event outside your scope.' };
          }
          const attCheck = assertMandatoryAttendanceForActor({
            user: actor.user,
            tenant: actor.tenant,
            crmTenantId: get().tenantId,
            attendance: get().attendance,
          });
          if (!attCheck.ok) return attCheck;
        }
        if (status === 'Cancelled' && (target.status === 'Cancelled' || target.status === 'Completed')) {
          return { ok: false, error: 'Cannot cancel a completed or already cancelled event.' };
        }
        set((s) => ({
          activities: s.activities.map((a) => {
            if (a.id !== activityId) return a;
            return {
              ...a,
              status,
              outcome: status === 'Completed' ? (outcome ?? a.outcome) : a.outcome,
              outcomeRemarks: status === 'Completed' ? (note ?? a.outcomeRemarks) : a.outcomeRemarks,
              completionNotes: status === 'Completed' ? (note ?? a.completionNotes) : a.completionNotes,
              cancelReason: status === 'Cancelled' ? (note ?? a.cancelReason) : a.cancelReason,
            };
          }),
        }));
        return { ok: true };
      },

      rescheduleActivity: (activityId, date, time, reason, durationMinutes, actor) => {
        const target = get().activities.find((a) => a.id === activityId);
        if (!target) {
          return { ok: false, error: 'Activity not found.' };
        }
        if (actor) {
          if (!actor.user) {
            return { ok: false, error: 'Authentication required.' };
          }
          if (actor.tenant?.id && actor.user.tenantId && actor.user.tenantId !== actor.tenant.id) {
            return { ok: false, error: 'Cross-tenant access denied.' };
          }
          if (!canAccessModule(actor.user, 'calendar', 'edit', actor.tenant)) {
            return { ok: false, error: 'You do not have permission to reschedule calendar events.' };
          }
          const calScope = getModuleScope(actor.user, 'calendar');
          if (!isRecordInScope(target, actor.user, calScope, actor.directReportIds)) {
            return { ok: false, error: 'You cannot reschedule an event outside your scope.' };
          }
          const attCheck = assertMandatoryAttendanceForActor({
            user: actor.user,
            tenant: actor.tenant,
            crmTenantId: get().tenantId,
            attendance: get().attendance,
          });
          if (!attCheck.ok) return attCheck;
        }
        if (target.status === 'Cancelled' || target.status === 'Completed') {
          return { ok: false, error: 'Cannot reschedule a completed or cancelled event.' };
        }
        if (typeof date !== 'string' || !isValidIsoDate(date.trim())) {
          return { ok: false, error: 'Please select a valid reschedule date.' };
        }
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim())) {
          return { ok: false, error: 'Enter a valid start time in 24-hour HH:MM format.' };
        }
        const trimmedDate = date.trim();
        set((s) => ({
          activities: s.activities.map((a) => {
            if (a.id !== activityId) return a;
            const nextDuration = Math.max(15, durationMinutes ?? a.durationMinutes ?? 30);
            const nextEndTime = addMinutesToTime(time.trim(), nextDuration);
            return {
              ...a,
              date: trimmedDate,
              time: time.trim(),
              durationMinutes: nextDuration,
              endTime: nextEndTime,
              status: 'Rescheduled',
              rescheduleReason: reason,
            };
          }),
        }));
        return { ok: true };
      },

      createTask: (task, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const canCreate =
          canAccessModule(actor.user, 'tasks', 'create', actor.tenant) ||
          hasSpecialCapability(actor.user, 'createAssignTasks');
        if (!canCreate) {
          return { ok: false, error: 'You do not have permission to create or assign tasks.' };
        }
        if (actor.activeEmployeeIds && !actor.activeEmployeeIds.includes(task.assigneeId)) {
          return {
            ok: false,
            error: `Cannot assign task to inactive employee "${task.assigneeName}".`,
          };
        }
        const taskScope = getModuleScope(actor.user, 'tasks');
        if (
          !isRecordInScope(
            { assigneeId: task.assigneeId, branchId: task.branchId },
            actor.user,
            taskScope,
            actor.directReportIds
          )
        ) {
          return {
            ok: false,
            error: `Employee "${task.assigneeName}" is outside your permitted scope.`,
          };
        }

        const today = getTodayIsoDate();
        const resolvedStatus = resolveTaskStatusOnCreate(task.status, task.dueDate, today);
        const isDueToday = resolvedStatus !== 'Completed' && task.dueDate === today;
        const rec: TaskRecord = {
          ...task,
          status: resolvedStatus,
          id: `tsk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          reviewStatus: 'Not Reviewed',
          updatedAt: formatShortTimestamp(),
        };

        const notifs: NotificationItem[] = [
          makeNotif(
            `New task assigned: ${rec.title}`,
            `${actor.user.name} assigned "${rec.title}" (${rec.priority} priority) to ${rec.assigneeName}.`
          ),
        ];

        if (resolvedStatus === 'Overdue' && rec.reminderSet) {
          notifs.unshift(
            makeNotif(
              `Task overdue alert: ${rec.title}`,
              `Task for ${rec.assigneeName} has passed its due date (${rec.dueDate}).`
            )
          );
        } else if (isDueToday && rec.reminderSet) {
          notifs.unshift(
            makeNotif(
              `Task due today (${rec.dueTime}): ${rec.title}`,
              `Due today for ${rec.assigneeName}.`
            )
          );
        }

        set((s) => ({
          tasks: [rec, ...s.tasks],
          notifications: prependUniqueNotifications(s.notifications, notifs),
        }));
        return { ok: true, task: rec };
      },

      createTasksBatch: (tasksInput, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.', created: [], skippedDuplicates: 0 };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return { ok: false, error: attCheck.error, created: [], skippedDuplicates: 0 };
        const canCreate =
          canAccessModule(actor.user, 'tasks', 'create', actor.tenant) ||
          hasSpecialCapability(actor.user, 'createAssignTasks');
        if (!canCreate) {
          return {
            ok: false,
            error: 'You do not have permission to create or assign tasks.',
            created: [],
            skippedDuplicates: 0,
          };
        }

        const taskScope = getModuleScope(actor.user, 'tasks');
        const activeSet = actor.activeEmployeeIds ? new Set(actor.activeEmployeeIds) : null;
        const existingTasks = get().tasks;
        const today = getTodayIsoDate();
        const created: TaskRecord[] = [];
        const notifs: NotificationItem[] = [];
        let skippedDuplicates = 0;
        const seenAssigneesInBatch = new Set<string>();

        for (const raw of tasksInput) {
          if (seenAssigneesInBatch.has(raw.assigneeId)) {
            skippedDuplicates += 1;
            continue;
          }
          if (activeSet && !activeSet.has(raw.assigneeId)) {
            return {
              ok: false,
              error: `Cannot assign task to inactive employee "${raw.assigneeName}".`,
              created: [],
              skippedDuplicates,
            };
          }
          if (
            !isRecordInScope(
              { assigneeId: raw.assigneeId, branchId: raw.branchId },
              actor.user,
              taskScope,
              actor.directReportIds
            )
          ) {
            return {
              ok: false,
              error: `Employee "${raw.assigneeName}" is outside your permitted scope.`,
              created: [],
              skippedDuplicates,
            };
          }

          const titleNorm = raw.title.trim().toLowerCase();
          // Prevent duplicate open assignments for the same employee regardless of
          // individual vs group/overlapping-group assignment source.
          const isDup = existingTasks.some(
            (t) =>
              t.title.trim().toLowerCase() === titleNorm &&
              t.assigneeId === raw.assigneeId &&
              t.dueDate === raw.dueDate &&
              t.dueTime === raw.dueTime &&
              deriveTaskStatus(t, today) !== 'Completed'
          );
          if (isDup) {
            skippedDuplicates += 1;
            continue;
          }

          seenAssigneesInBatch.add(raw.assigneeId);
          const resolvedStatus = resolveTaskStatusOnCreate(raw.status, raw.dueDate, today);
          const isDueToday = resolvedStatus !== 'Completed' && raw.dueDate === today;
          const rec: TaskRecord = {
            ...raw,
            title: raw.title.trim(),
            status: resolvedStatus,
            id: `tsk-${Date.now()}-${created.length}-${Math.random().toString(36).slice(2, 5)}`,
            reviewStatus: 'Not Reviewed',
            updatedAt: formatShortTimestamp(),
          };
          created.push(rec);

          notifs.push(
            makeNotif(
              `New task assigned: ${rec.title}`,
              `${actor.user.name} assigned "${rec.title}" (${rec.priority} priority) to ${rec.assigneeName}.`
            )
          );
          if (resolvedStatus === 'Overdue' && rec.reminderSet) {
            notifs.unshift(
              makeNotif(
                `Task overdue alert: ${rec.title}`,
                `Task for ${rec.assigneeName} has passed its due date (${rec.dueDate}).`
              )
            );
          } else if (isDueToday && rec.reminderSet) {
            notifs.unshift(
              makeNotif(
                `Task due today (${rec.dueTime}): ${rec.title}`,
                `Due today for ${rec.assigneeName}.`
              )
            );
          }
        }

        if (created.length === 0) {
          return {
            ok: false,
            error:
              skippedDuplicates > 0
                ? 'Matching open task(s) already exist for the selected assignee(s).'
                : 'No eligible active employees selected.',
            created: [],
            skippedDuplicates,
          };
        }

        set((s) => ({
          tasks: [...created, ...s.tasks],
          notifications: prependUniqueNotifications(s.notifications, notifs),
        }));

        return { ok: true, created, skippedDuplicates };
      },

      updateTask: (taskId, patch, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().tasks.find((t) => t.id === taskId);
        if (!existing) return { ok: false, error: 'Task not found.' };

        if (!canAccessModule(actor.user, 'tasks', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to edit tasks.' };
        }
        const taskScope = getModuleScope(actor.user, 'tasks');
        if (!isRecordInScope(existing, actor.user, taskScope, actor.directReportIds)) {
          return { ok: false, error: 'This task is outside your permitted scope.' };
        }
        if (
          existing.reviewStatus === 'Verified' &&
          !canAccessModule(actor.user, 'tasks', 'approve', actor.tenant)
        ) {
          return {
            ok: false,
            error: 'Verified tasks can only be modified by an authorized reviewer.',
          };
        }
        if (patch.assigneeId && patch.assigneeId !== existing.assigneeId) {
          if (actor.activeEmployeeIds && !actor.activeEmployeeIds.includes(patch.assigneeId)) {
            return { ok: false, error: 'Cannot reassign task to an inactive employee.' };
          }
          if (
            !isRecordInScope(
              { assigneeId: patch.assigneeId, branchId: existing.branchId },
              actor.user,
              taskScope,
              actor.directReportIds
            )
          ) {
            return { ok: false, error: 'Selected assignee is outside your permitted scope.' };
          }
        }

        // Never silently overwrite existing completionRemarks with an empty string.
        const nextCompletionRemarks =
          patch.completionRemarks !== undefined && patch.completionRemarks.trim() !== ''
            ? patch.completionRemarks.trim()
            : existing.completionRemarks;

        const nextProgressNote =
          patch.progressNote !== undefined ? patch.progressNote : existing.progressNote;

        const today = getTodayIsoDate();
        const nextDueDate = patch.dueDate ?? existing.dueDate;
        const nextStatus =
          patch.dueDate !== undefined && patch.dueDate !== existing.dueDate
            ? resolveTaskStatusOnDueDateChange(
                { ...existing, progressNote: nextProgressNote },
                nextDueDate,
                today
              )
            : existing.status;

        const assigneeChanged = Boolean(patch.assigneeId && patch.assigneeId !== existing.assigneeId);
        const noteChanged =
          nextProgressNote !== existing.progressNote && Boolean(nextProgressNote?.trim());
        const remarksChanged =
          nextCompletionRemarks !== existing.completionRemarks &&
          Boolean(nextCompletionRemarks?.trim());

        const notifs: NotificationItem[] = [];
        const actorName = actor.user.name;
        if (assigneeChanged) {
          notifs.push(
            makeNotif(
              `Task reassigned: ${patch.title ?? existing.title}`,
              `${actorName} reassigned "${patch.title ?? existing.title}" to ${patch.assigneeName ?? existing.assigneeName}.`
            )
          );
        } else if (noteChanged || remarksChanged) {
          const detail = remarksChanged ? nextCompletionRemarks : nextProgressNote;
          notifs.push(
            makeNotif(
              `Task updated: ${patch.title ?? existing.title}`,
              `${actorName} updated "${patch.title ?? existing.title}" — "${detail}".`
            )
          );
        }

        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  ...patch,
                  status: nextStatus,
                  progressNote: nextProgressNote,
                  completionRemarks: nextCompletionRemarks,
                  updatedAt: formatShortTimestamp(),
                }
              : t
          ),
          notifications:
            notifs.length > 0
              ? prependUniqueNotifications(s.notifications, notifs)
              : s.notifications,
        }));
        return { ok: true };
      },

      updateTaskStatus: (taskId, status, note, actor, options) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().tasks.find((t) => t.id === taskId);
        if (!existing) return { ok: false, error: 'Task not found.' };

        const today = getTodayIsoDate();
        const derivedCurrent = deriveTaskStatus(existing, today);

        if (!canAccessModule(actor.user, 'tasks', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to update task status.' };
        }
        const taskScope = getModuleScope(actor.user, 'tasks');
        if (!isRecordInScope(existing, actor.user, taskScope, actor.directReportIds)) {
          return { ok: false, error: 'This task is outside your permitted scope.' };
        }
        if (
          existing.reviewStatus === 'Verified' &&
          !canAccessModule(actor.user, 'tasks', 'approve', actor.tenant)
        ) {
          return {
            ok: false,
            error: 'Verified tasks can only be modified by an authorized reviewer.',
          };
        }

        // Do not allow manually setting Overdue when dueDate is not past today.
        if (status === 'Overdue' && existing.dueDate >= today) {
          return {
            ok: false,
            error: 'Overdue status is automatically derived when a task is past its due date.',
          };
        }

        const rawProgress = options?.progressNote ?? (status !== 'Completed' ? note : undefined);
        const rawRemarks = options?.completionRemarks ?? (status === 'Completed' ? note : undefined);

        const nextProgressNote =
          rawProgress !== undefined ? rawProgress : existing.progressNote;
        // Preserve existing completionRemarks when reopening or saving empty input.
        const nextCompletionRemarks =
          rawRemarks !== undefined && rawRemarks.trim() !== ''
            ? rawRemarks.trim()
            : existing.completionRemarks;

        const meaningfulChange =
          existing.status !== status ||
          derivedCurrent !== status ||
          (rawProgress !== undefined && rawProgress !== existing.progressNote) ||
          (rawRemarks !== undefined &&
            rawRemarks.trim() !== '' &&
            rawRemarks.trim() !== existing.completionRemarks);

        if (!meaningfulChange) {
          return { ok: true };
        }

        const actorName = actor?.user?.name ?? existing.assigneeName;
        const detailText =
          status === 'Completed' && nextCompletionRemarks
            ? ` — "${nextCompletionRemarks}"`
            : nextProgressNote
            ? ` — "${nextProgressNote}"`
            : '.';

        const notif = makeNotif(
          `Task ${status}: ${existing.title}`,
          `${actorName} updated "${existing.title}" to ${status}${detailText}`
        );

        const doneLabel = `Completed ${formatShortTimestamp()}`;

        set((s) => {
          const matchedFuIds =
            status === 'Completed'
              ? s.activities
                  .filter(
                    (a) =>
                      a.type === 'follow_up' &&
                      a.linkedTaskId === taskId &&
                      a.status !== 'Completed'
                  )
                  .map((a) => a.id)
              : [];

          const hasLinkedCallsToUpdate =
            status === 'Completed' &&
            s.calls.some((c) => c.linkedTaskId === taskId && !c.followUpCompleted);

          return {
            tasks: s.tasks.map((t) =>
              t.id === taskId
                ? {
                    ...t,
                    status,
                    progressNote: nextProgressNote,
                    completionRemarks: nextCompletionRemarks,
                    updatedAt: formatShortTimestamp(),
                  }
                : t
            ),
            activities:
              matchedFuIds.length > 0
                ? s.activities.map((a) =>
                    matchedFuIds.includes(a.id)
                      ? {
                          ...a,
                          status: 'Completed',
                          completionNotes: nextCompletionRemarks ?? a.completionNotes,
                          outcomeRemarks: nextCompletionRemarks ?? a.outcomeRemarks,
                          timestamp: doneLabel,
                        }
                      : a
                  )
                : s.activities,
            calls: hasLinkedCallsToUpdate
              ? s.calls.map((c) =>
                  c.linkedTaskId === taskId && !c.followUpCompleted
                    ? { ...c, followUpCompleted: true }
                    : c
                )
              : s.calls,
            notifications: prependUniqueNotifications(s.notifications, [notif]),
          };
        });

        return { ok: true };
      },

      reviewTask: (taskId, decision, actor, reviewNote) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().tasks.find((t) => t.id === taskId);
        if (!existing) return { ok: false, error: 'Task not found.' };

        if (!canAccessModule(actor.user, 'tasks', 'approve', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to review tasks.' };
        }
        const taskScope = getModuleScope(actor.user, 'tasks');
        if (!isRecordInScope(existing, actor.user, taskScope, actor.directReportIds)) {
          return { ok: false, error: 'This task is outside your permitted scope.' };
        }
        if (actor.user.id === existing.assigneeId) {
          return {
            ok: false,
            error:
              'Self-verification is not allowed. A manager other than the assignee must review this task.',
          };
        }

        if (existing.reviewStatus === decision) {
          return { ok: false, error: `Task is already marked "${decision}".` };
        }

        const derived = deriveTaskStatus(existing, getTodayIsoDate());
        if (decision === 'Verified' && derived !== 'Completed') {
          return {
            ok: false,
            error: 'Verify Completion is only allowed once the task is marked Completed.',
          };
        }

        const trimmedNote = reviewNote?.trim();
        const nextProgressNote =
          decision === 'Follow-up Requested' && trimmedNote
            ? existing.progressNote
              ? `${existing.progressNote}\nFollow-up requested: ${trimmedNote}`
              : `Follow-up requested: ${trimmedNote}`
            : existing.progressNote;

        const actorName = actor?.user?.name ?? 'Manager';
        const notif = makeNotif(
          `Task review: ${decision}`,
          `${actorName} reviewed "${existing.title}" (${decision})${trimmedNote ? ` — "${trimmedNote}"` : '.'}`
        );

        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  reviewStatus: decision,
                  status: decision === 'Follow-up Requested' ? 'In Progress' : t.status,
                  progressNote: nextProgressNote,
                  updatedAt: formatShortTimestamp(),
                }
              : t
          ),
          notifications: prependUniqueNotifications(s.notifications, [notif]),
        }));

        return { ok: true };
      },

      checkIn: (
        {
          employeeId,
          employeeName,
          branchId,
          branchName,
          locationStatus,
          coordinates,
          accuracyMeters,
          checkInLocation,
          timeOverride,
        },
        actor
      ) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot check in.' };
        }
        if (actor.user.id !== employeeId) {
          return { ok: false, error: 'You can only check in for your own shift.' };
        }
        if (!canPerformPersonalAttendanceShift(actor.user, actor.tenant)) {
          return { ok: false, error: 'Your role cannot perform shift check-in.' };
        }

        const tenantTimeZone = resolveSafeTimeZone(actor.tenant?.timezone);
        // Close any open records from prior tenant-local days before checking today's record.
        const reconciled = reconcileMidnightAutoCheckOutRecords({
          attendance: get().attendance,
          timeZone: tenantTimeZone,
        });
        if (reconciled.closedCount > 0) {
          set({ attendance: reconciled.updated });
        }
        const today = getTodayIsoDate(tenantTimeZone);
        const existingToday = get().attendance.find(
          (a) => a.employeeId === employeeId && a.date === today
        );
        if (existingToday) {
          return { ok: false, error: 'You have already checked in today.' };
        }

        const approvedFullDayLeave = get().leaves.find(
          (l) =>
            l.employeeId === employeeId &&
            l.status === 'Approved' &&
            l.dayMode === 'Full Day' &&
            l.fromDate <= today &&
            l.toDate >= today
        );
        if (approvedFullDayLeave) {
          return {
            ok: false,
            error: `Check-in is blocked while on approved ${approvedFullDayLeave.leaveType} leave.`,
          };
        }

        const time =
          timeOverride && isValidAttendanceTime(timeOverride)
            ? timeOverride.trim()
            : formatCapturedTimeInTimeZone(new Date().toISOString(), tenantTimeZone) ??
              getCurrentTimeHHMM();
        const sanitizedInLocation = sanitizeAttendanceLocationSnapshot(
          checkInLocation,
          locationStatus,
          coordinates,
          accuracyMeters
        );
        const validCoords =
          typeof sanitizedInLocation.latitude === 'number' &&
          typeof sanitizedInLocation.longitude === 'number'
            ? { lat: sanitizedInLocation.latitude, lng: sanitizedInLocation.longitude }
            : undefined;

        const rec: AttendanceRecord = {
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          employeeId,
          employeeName,
          branchId,
          branchName,
          date: today,
          checkInTime: time,
          status: getCheckInStatus(time),
          locationStatus: sanitizedInLocation.locationStatus,
          coordinates: validCoords,
          accuracyMeters: sanitizedInLocation.accuracyMeters,
          checkInLocation: sanitizedInLocation,
        };
        set((s) => ({ attendance: [rec, ...s.attendance] }));
        return { ok: true, record: rec };
      },

      checkOut: (attendanceId, coordinates, actor, timeOverride, checkOutLocation) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        const existing = get().attendance.find((a) => a.id === attendanceId);
        if (!existing) {
          return { ok: false, error: 'Attendance record not found.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot check out.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'You can only check out of your own shift.' };
        }
        if (!canPerformPersonalAttendanceShift(actor.user, actor.tenant)) {
          return { ok: false, error: 'Your role cannot perform shift check-out.' };
        }
        if (existing.checkOutTime) {
          return { ok: false, error: 'You have already checked out for this shift.' };
        }

        const tenantTimeZone = resolveSafeTimeZone(actor.tenant?.timezone);
        const time =
          timeOverride && isValidAttendanceTime(timeOverride)
            ? timeOverride.trim()
            : formatCapturedTimeInTimeZone(new Date().toISOString(), tenantTimeZone) ??
              getCurrentTimeHHMM();
        const validNewCoords = isValidCoordinate(coordinates) ? coordinates : undefined;
        const incomingValidCoords =
          checkOutLocation &&
          typeof checkOutLocation.latitude === 'number' &&
          typeof checkOutLocation.longitude === 'number' &&
          isValidCoordinate({ lat: checkOutLocation.latitude, lng: checkOutLocation.longitude })
            ? { lat: checkOutLocation.latitude, lng: checkOutLocation.longitude }
            : validNewCoords;
        const nextStatus = getCheckOutStatus(time);

        let nextCheckOutLocation: AttendanceLocationSnapshot;
        if (incomingValidCoords) {
          nextCheckOutLocation = sanitizeAttendanceLocationSnapshot(
            checkOutLocation,
            checkOutLocation?.locationStatus ?? 'Verified',
            incomingValidCoords
          );
        } else if (
          existing.checkOutLocation &&
          typeof existing.checkOutLocation.latitude === 'number' &&
          typeof existing.checkOutLocation.longitude === 'number' &&
          isValidCoordinate({
            lat: existing.checkOutLocation.latitude,
            lng: existing.checkOutLocation.longitude,
          })
        ) {
          // Never overwrite existing valid Check-Out coordinates/address with failed capture.
          nextCheckOutLocation = existing.checkOutLocation;
        } else if (isValidCoordinate(existing.checkOutCoordinates)) {
          // Preserve legacy valid checkOutCoordinates without fabricating an address.
          nextCheckOutLocation = {
            latitude: existing.checkOutCoordinates.lat,
            longitude: existing.checkOutCoordinates.lng,
            capturedAt: checkOutLocation?.capturedAt ?? new Date().toISOString(),
            locationStatus: 'Verified',
            addressStatus: 'unavailable',
          };
        } else {
          // Never reuse Check-In coordinates as Check-Out coordinates.
          nextCheckOutLocation = sanitizeAttendanceLocationSnapshot(
            checkOutLocation,
            checkOutLocation?.locationStatus ?? 'GPS Unavailable',
            undefined
          );
        }

        const nextCheckOutCoords =
          typeof nextCheckOutLocation.latitude === 'number' &&
          typeof nextCheckOutLocation.longitude === 'number'
            ? { lat: nextCheckOutLocation.latitude, lng: nextCheckOutLocation.longitude }
            : undefined;

        const nowIso = new Date().toISOString();
        const updatedRecord: AttendanceRecord = {
          ...existing,
          checkOutTime: time,
          checkOutDate: getTodayIsoDate(tenantTimeZone),
          checkOutTimestamp: nowIso,
          checkOutSource: 'MANUAL',
          checkOutCoordinates: nextCheckOutCoords,
          checkOutLocation: nextCheckOutLocation,
          status: nextStatus,
        };

        set((s) => ({
          attendance: s.attendance.map((a) => (a.id === attendanceId ? updatedRecord : a)),
          travelSegments: s.travelSegments.map((seg) => {
            if (seg.employeeId !== existing.employeeId || seg.status !== 'IN_PROGRESS') {
              return seg;
            }
            const elapsedDurationMinutes = calculateElapsedMinutesFromTimestamps(
              seg.startedAtTimestamp,
              nowIso
            );
            return {
              ...seg,
              status: 'CANCELLED' as const,
              cancelReason: 'Interrupted by attendance check-out',
              endedAtTimestamp: nowIso,
              elapsedDurationMinutes,
            };
          }),
        }));
        return { ok: true, record: updatedRecord };
      },

      reconcileMidnightAutoCheckOut: (tenantTimeZone, nowIso) => {
        const current = get().attendance;
        const { updated, closedCount } = reconcileMidnightAutoCheckOutRecords({
          attendance: current,
          timeZone: tenantTimeZone,
          nowIso,
        });
        if (closedCount > 0) {
          set({ attendance: updated });
        }
        return closedCount;
      },

      requestAttendanceCorrection: (attendanceId, requestedCheckOut, reason, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot request attendance corrections.' };
        }
        if (!canPerformPersonalAttendanceShift(actor.user, actor.tenant)) {
          return { ok: false, error: 'Your role cannot request attendance corrections.' };
        }
        const existing = get().attendance.find((a) => a.id === attendanceId);
        if (!existing) {
          return { ok: false, error: 'Attendance record not found.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'You can only request correction for your own attendance.' };
        }
        if (existing.checkOutTime && existing.status !== 'Missed Check-Out') {
          return { ok: false, error: 'This attendance record is not eligible for correction.' };
        }
        if (existing.correctionRequested?.approvalStatus === 'Pending') {
          return { ok: false, error: 'A correction request is already pending for this record.' };
        }
        if (!isValidAttendanceTime(requestedCheckOut)) {
          return { ok: false, error: 'Enter a valid 24-hour time (HH:MM).' };
        }
        const reasonTrimmed = reason.trim();
        if (!reasonTrimmed) {
          return { ok: false, error: 'Correction reason is required.' };
        }

        const notif: NotificationItem = {
          id: `notif-att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title: 'Attendance correction requested',
          message: `${actor.user.name} requested check-out correction to ${requestedCheckOut.trim()} for ${existing.date} — "${reasonTrimmed}".`,
          timestamp: formatShortTimestamp(),
          read: false,
          category: 'approval',
          targetRoute: '/(app)/attendance',
          requiredModule: 'attendance',
          requiredAction: 'approve',
        };

        set((s) => ({
          attendance: s.attendance.map((a) =>
            a.id === attendanceId
              ? {
                  ...a,
                  correctionRequested: {
                    reason: reasonTrimmed,
                    requestedCheckOut: requestedCheckOut.trim(),
                    approvalStatus: 'Pending',
                  },
                }
              : a
          ),
          notifications: prependUniqueNotifications(s.notifications, [notif]),
        }));
        return { ok: true };
      },

      reviewAttendanceCorrection: (attendanceId, decision, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot review attendance corrections.' };
        }
        const existing = get().attendance.find((a) => a.id === attendanceId);
        if (!existing || !existing.correctionRequested) {
          return { ok: false, error: 'Correction request not found.' };
        }
        const canApprove =
          canAccessModule(actor.user, 'attendance', 'approve', actor.tenant) ||
          hasSpecialCapability(actor.user, 'viewAttendanceVisits');
        if (!canApprove) {
          return { ok: false, error: 'You do not have permission to review attendance corrections.' };
        }
        const attScope = getModuleScope(actor.user, 'attendance');
        if (!isRecordInScope(existing, actor.user, attScope, actor.directReportIds)) {
          return { ok: false, error: 'This attendance record is outside your permitted scope.' };
        }
        if (existing.employeeId === actor.user.id) {
          return { ok: false, error: 'Self-approval of attendance corrections is not allowed.' };
        }
        if (existing.correctionRequested.approvalStatus !== 'Pending') {
          return {
            ok: false,
            error: `Correction request is already ${existing.correctionRequested.approvalStatus}.`,
          };
        }

        const notif: NotificationItem = {
          id: `notif-att-rev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title: `Attendance correction ${decision.toLowerCase()}`,
          message: `${actor.user.name} ${decision.toLowerCase()} ${existing.employeeName}'s check-out correction for ${existing.date}.`,
          timestamp: formatShortTimestamp(),
          read: false,
          category: 'approval',
          targetRoute: '/(app)/attendance',
          requiredModule: 'attendance',
          recipientId: existing.employeeId,
        };

        set((s) => ({
          attendance: s.attendance.map((a) => {
            if (a.id !== attendanceId || !a.correctionRequested) return a;
            return {
              ...a,
              checkOutTime:
                decision === 'Approved' ? a.correctionRequested.requestedCheckOut : a.checkOutTime,
              status: decision === 'Approved' ? 'Checked Out' : a.status,
              correctionRequested: {
                ...a.correctionRequested,
                approvalStatus: decision,
              },
            };
          }),
          notifications: prependUniqueNotifications(s.notifications, [notif]),
        }));
        return { ok: true };
      },

      upsertVisit: (visit, isNew, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const action = isNew ? 'create' : 'edit';
        if (!canAccessModule(actor.user, 'visits', action, actor.tenant)) {
          return {
            ok: false,
            error: `You do not have permission to ${isNew ? 'schedule' : 'edit'} field visits.`,
          };
        }
        if (!visit.purpose.trim()) {
          return { ok: false, error: 'Visit purpose is required.' };
        }
        if (!isValidIsoDate(visit.plannedDate)) {
          return { ok: false, error: 'Enter a valid planned date (YYYY-MM-DD).' };
        }
        if (!isValidVisitTime(visit.plannedTime)) {
          return { ok: false, error: 'Enter a valid 24-hour time (HH:MM).' };
        }

        const visitScope = getModuleScope(actor.user, 'visits');
        if (
          !isRecordInScope(
            { employeeId: visit.employeeId, branchId: visit.branchId },
            actor.user,
            visitScope,
            actor.directReportIds
          )
        ) {
          return { ok: false, error: 'Selected employee is outside your permitted scope.' };
        }

        if (isNew) {
          if (actor.activeEmployeeIds && !actor.activeEmployeeIds.includes(visit.employeeId)) {
            return { ok: false, error: 'Cannot assign visit to an inactive employee.' };
          }
          set((s) => ({ visits: [visit, ...s.visits] }));
          return { ok: true };
        }

        const existing = get().visits.find((v) => v.id === visit.id);
        if (!existing) {
          return { ok: false, error: 'Field visit not found.' };
        }
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (
          visit.employeeId !== existing.employeeId &&
          actor.activeEmployeeIds &&
          !actor.activeEmployeeIds.includes(visit.employeeId)
        ) {
          return { ok: false, error: 'Cannot assign visit to an inactive employee.' };
        }

        // Safely preserve all existing visit properties not explicitly overridden
        const merged: FieldVisitRecord = {
          ...existing,
          ...visit,
          purpose: visit.purpose.trim(),
          startLocationName:
            'startLocationName' in visit ? visit.startLocationName : existing.startLocationName,
          stops: 'stops' in visit ? visit.stops : existing.stops,
          breaks: existing.breaks,
          coordinates: visit.coordinates ?? existing.coordinates,
          startCoordinates: visit.startCoordinates ?? existing.startCoordinates,
          startedAt: visit.startedAt ?? existing.startedAt,
          actualTime: visit.actualTime ?? existing.actualTime,
          outcome: visit.outcome ?? existing.outcome,
          locationStatus: visit.locationStatus ?? existing.locationStatus,
          followUpRequired: visit.followUpRequired ?? existing.followUpRequired,
          nextFollowUpDate: visit.nextFollowUpDate ?? existing.nextFollowUpDate,
          attachmentName: visit.attachmentName ?? existing.attachmentName,
          cancelReason: visit.cancelReason ?? existing.cancelReason,
          auditHistory: visit.auditHistory ?? existing.auditHistory,
        };

        set((s) => ({
          visits: s.visits.map((v) => (v.id === visit.id ? merged : v)),
        }));
        return { ok: true };
      },

      startVisit: (visitId, coordinates, locationStatus, actor, meta) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };

        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to start visits.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return {
            ok: false,
            error: 'Only the assigned representative can start their own field visit.',
          };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const effStatus = getEffectiveVisitStatus(existing, today);
        if (effStatus !== 'Planned') {
          return { ok: false, error: `Cannot start a visit with status "${effStatus}".` };
        }
        const activeOther = findActiveVisitForEmployee(state.visits, existing.employeeId, visitId);
        if (activeOther) {
          return {
            ok: false,
            error: `Complete your active visit with ${activeOther.customerName} before starting another visit.`,
          };
        }

        const startTimestamp = meta?.timestamp && Number.isFinite(Date.parse(meta.timestamp))
          ? meta.timestamp
          : new Date().toISOString();
        const startedAt =
          formatCapturedTimeInTimeZone(startTimestamp, tz) ?? getCurrentTimeHHMM();
        const startAccuracyMeters =
          typeof meta?.accuracyMeters === 'number' &&
          Number.isFinite(meta.accuracyMeters) &&
          meta.accuracyMeters >= 0
            ? Math.round(meta.accuracyMeters)
            : undefined;
        const validCoords = isValidCoordinate(coordinates) ? coordinates : undefined;
        const resolvedLocStatus: FieldVisitRecord['locationStatus'] = validCoords
          ? (locationStatus ?? 'Verified')
          : locationStatus === 'Permission Denied'
            ? 'Permission Denied'
            : (existing.locationStatus ?? 'GPS Unavailable');

        const customer = existing.customerId
          ? state.customers.find((c) => c.id === existing.customerId)
          : undefined;
        const verification = evaluateVisitLocationVerification({
          capturedCoordinates: validCoords,
          accuracyMeters: startAccuracyMeters,
          customerCoordinates: customer?.coordinates,
        });
        const activeAttendance = state.attendance.find(
          (a) => a.employeeId === existing.employeeId && a.date === today
        );
        const auditAt = formatVisitAuditTimestamp(today, startedAt);

        set((s) => {
          const activeTravel = findActiveTravelForEmployee(
            s.travelSegments,
            existing.employeeId
          );
          const nextTravelSegments = activeTravel
            ? s.travelSegments.map((seg) => {
                if (seg.id !== activeTravel.id) return seg;
                const sameTenant =
                  !seg.tenantId || !s.tenantId || seg.tenantId === s.tenantId;
                const sameDate = seg.date === today;
                const sameShift =
                  !seg.attendanceId ||
                  !activeAttendance?.id ||
                  seg.attendanceId === activeAttendance.id;
                const elapsedMins = calculateElapsedMinutesFromTimestamps(
                  seg.startedAtTimestamp,
                  startTimestamp
                );
                if (!sameTenant || !sameDate || !sameShift) {
                  return {
                    ...seg,
                    status: 'CANCELLED' as const,
                    cancelReason: 'Interrupted before next shift or visit',
                    endedAtTimestamp: startTimestamp,
                    elapsedDurationMinutes: elapsedMins,
                  };
                }
                const rawDistKm =
                  isValidCoordinate(seg.startCoordinates) && isValidCoordinate(validCoords)
                    ? calculateDistanceKm(seg.startCoordinates, validCoords)
                    : null;
                const distKm =
                  typeof rawDistKm === 'number' && Number.isFinite(rawDistKm)
                    ? Number(rawDistKm.toFixed(2))
                    : undefined;
                return {
                  ...seg,
                  status: 'COMPLETED' as const,
                  toVisitId: visitId,
                  toLabel: existing.customerName,
                  endCoordinates: validCoords,
                  endAccuracyMeters: startAccuracyMeters,
                  endedAtTimestamp: startTimestamp,
                  straightLineDistanceKm: distKm,
                  elapsedDurationMinutes: elapsedMins,
                };
              })
            : s.travelSegments;

          return {
            travelSegments: nextTravelSegments,
            visits: s.visits.map((v) =>
              v.id === visitId
                ? {
                    ...v,
                    status: 'In Progress',
                    startedAt,
                    startTimestamp,
                    startCoordinates: validCoords ?? v.startCoordinates,
                    startAccuracyMeters,
                    coordinates: validCoords ?? v.coordinates,
                    locationStatus: resolvedLocStatus,
                    locationVerificationStatus: verification.status,
                    distanceFromCustomerMeters: verification.distanceFromCustomerMeters,
                    attendanceId: activeAttendance?.id ?? v.attendanceId,
                    auditHistory: [
                      ...(v.auditHistory ?? []),
                      {
                        at: auditAt,
                        by: actor.user!.name,
                        action: 'Checked In / Started',
                        details: `Arrival at ${startedAt} (${resolvedLocStatus} • ${verification.status}${
                          typeof startAccuracyMeters === 'number' ? ` • ±${startAccuracyMeters}m` : ''
                        })`,
                      },
                    ],
                  }
                : v
            ),
          };
        });
        return { ok: true };
      },

      completeVisit: (
        visitId,
        {
          outcome,
          remarks,
          coordinates,
          locationStatus,
          followUpRequired,
          nextFollowUpDate,
          attachmentName,
          accuracyMeters,
          timestamp,
          quotationId,
          quotationNumber,
          salesOrderId,
          salesOrderNumber,
        },
        actor
      ) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };

        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to complete visits.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return {
            ok: false,
            error: 'Only the assigned representative can complete their own field visit.',
          };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const effStatus = getEffectiveVisitStatus(existing, today);
        if (effStatus !== 'Planned' && effStatus !== 'In Progress') {
          return {
            ok: false,
            error: `Cannot complete a visit with status "${effStatus}".`,
          };
        }
        if (!outcome.trim()) {
          return { ok: false, error: 'Visit outcome is required.' };
        }
        const remarksTrimmed = remarks.trim();
        if (!remarksTrimmed) {
          return { ok: false, error: 'Outcome remarks are required.' };
        }
        if (followUpRequired && !isValidIsoDate(nextFollowUpDate)) {
          return { ok: false, error: 'Select a valid next follow-up date (YYYY-MM-DD).' };
        }

        const endTimestamp = timestamp && Number.isFinite(Date.parse(timestamp))
          ? timestamp
          : new Date().toISOString();
        const completedAt =
          formatCapturedTimeInTimeZone(endTimestamp, tz) ?? getCurrentTimeHHMM();
        const endAccuracyMeters =
          typeof accuracyMeters === 'number' &&
          Number.isFinite(accuracyMeters) &&
          accuracyMeters >= 0
            ? Math.round(accuracyMeters)
            : undefined;
        const validEndCoords = isValidCoordinate(coordinates) ? coordinates : undefined;
        const customerStayMinutes = calculateElapsedMinutesFromTimestamps(
          existing.startTimestamp,
          endTimestamp
        );
        const auditAt = formatVisitAuditTimestamp(today, completedAt);
        const resolvedFollowUpDate = followUpRequired ? nextFollowUpDate!.trim() : undefined;
        const resolvedLocStatus = validEndCoords
          ? (locationStatus ?? 'Verified')
          : locationStatus === 'Permission Denied'
            ? 'Permission Denied'
            : (existing.locationStatus ?? locationStatus ?? 'GPS Unavailable');

        set((s) => {
          let nextActivities = s.activities;
          let nextTasks = s.tasks;

          if (followUpRequired && resolvedFollowUpDate) {
            const hasExistingFu = s.activities.some(
              (a) =>
                a.type === 'follow_up' &&
                a.linkedVisitId === visitId &&
                a.date === resolvedFollowUpDate
            );
            if (!hasExistingFu) {
              const linkedTaskId = `tsk-vis-${visitId}-${resolvedFollowUpDate}`;
              const fuActivity: CrmActivityRecord = {
                id: `act-vis-fu-${visitId}-${resolvedFollowUpDate}`,
                type: 'follow_up',
                eventCategory: 'Follow-up',
                targetType: existing.entityType === 'lead' ? 'lead' : 'customer',
                leadId: existing.entityType === 'lead' ? existing.leadId : undefined,
                leadName: existing.entityType === 'lead' ? existing.customerName : undefined,
                customerId: existing.entityType === 'lead' ? '' : existing.customerId,
                customerName: existing.customerName,
                employeeId: existing.employeeId,
                employeeName: existing.employeeName,
                branchId: existing.branchId,
                title: `Follow-up after visit: ${existing.customerName}`,
                description: `${outcome.trim()} — ${remarksTrimmed}`,
                date: resolvedFollowUpDate,
                time: '11:00',
                reminderSet: true,
                status: 'Pending',
                linkedVisitId: visitId,
                linkedTaskId,
                timestamp: auditAt,
              };
              const fuTask: TaskRecord = {
                id: linkedTaskId,
                title: `Follow-up after visit: ${existing.customerName}`,
                description: `${outcome.trim()} — ${remarksTrimmed}`,
                priority: 'Medium',
                status: resolveTaskStatusOnCreate('Pending', resolvedFollowUpDate, today),
                dueDate: resolvedFollowUpDate,
                dueTime: '11:00',
                assigneeType: 'employee',
                assigneeId: existing.employeeId,
                assigneeName: existing.employeeName,
                createdById: actor.user!.id,
                createdByName: actor.user!.name,
                branchId: existing.branchId,
                customerId: existing.entityType === 'lead' ? undefined : existing.customerId || undefined,
                customerName: existing.customerName,
                reviewStatus: 'Not Reviewed',
                reminderSet: true,
                updatedAt: auditAt,
              };
              nextActivities = [fuActivity, ...s.activities];
              if (!s.tasks.some((t) => t.id === linkedTaskId)) {
                nextTasks = [fuTask, ...s.tasks];
              }
            }
          }

          const activeAttendance = s.attendance.find(
            (a) => a.employeeId === existing.employeeId && a.date === today
          );
          const alreadyCheckedOut = Boolean(activeAttendance?.checkOutTime);
          let nextTravelSegments = s.travelSegments;
          if (!alreadyCheckedOut) {
            const superseded = s.travelSegments.map((seg) => {
              if (seg.employeeId !== existing.employeeId || seg.status !== 'IN_PROGRESS') {
                return seg;
              }
              return {
                ...seg,
                status: 'CANCELLED' as const,
                cancelReason: 'Superseded by next visit completion',
                endedAtTimestamp: endTimestamp,
                elapsedDurationMinutes: calculateElapsedMinutesFromTimestamps(
                  seg.startedAtTimestamp,
                  endTimestamp
                ),
              };
            });
            const pendingSegment: TravelSegmentRecord = {
              id: `trv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              tenantId: s.tenantId ?? actor.tenant?.id,
              employeeId: existing.employeeId,
              employeeName: existing.employeeName,
              branchId: existing.branchId,
              date: today,
              attendanceId: activeAttendance?.id ?? existing.attendanceId,
              status: 'IN_PROGRESS',
              fromVisitId: visitId,
              fromLabel: existing.customerName,
              startCoordinates: validEndCoords,
              startAccuracyMeters: endAccuracyMeters,
              startedAtTimestamp: endTimestamp,
              locationStatus: validEndCoords
                ? (locationStatus ?? 'Verified')
                : locationStatus === 'Permission Denied'
                  ? 'Permission Denied'
                  : 'GPS Unavailable',
            };
            nextTravelSegments = [pendingSegment, ...superseded];
          }

          return {
            activities: nextActivities,
            tasks: nextTasks,
            travelSegments: nextTravelSegments,
            visits: s.visits.map((v) =>
              v.id === visitId
                ? {
                    ...v,
                    status: 'Completed',
                    actualTime: completedAt,
                    endTimestamp,
                    endCoordinates: validEndCoords,
                    endAccuracyMeters,
                    customerStayMinutes,
                    quotationId: quotationId ?? v.quotationId,
                    quotationNumber: quotationNumber ?? v.quotationNumber,
                    salesOrderId: salesOrderId ?? v.salesOrderId,
                    salesOrderNumber: salesOrderNumber ?? v.salesOrderNumber,
                    outcome: outcome.trim(),
                    remarks: remarksTrimmed,
                    followUpRequired: Boolean(followUpRequired),
                    nextFollowUpDate: resolvedFollowUpDate,
                    attachmentName: attachmentName?.trim() || v.attachmentName,
                    coordinates: v.startCoordinates ?? validEndCoords ?? v.coordinates,
                    locationStatus: resolvedLocStatus,
                    auditHistory: [
                      ...(v.auditHistory ?? []),
                      {
                        at: auditAt,
                        by: actor.user!.name,
                        action: 'Completed',
                        details: `${outcome.trim()} at ${completedAt}${resolvedFollowUpDate ? ` • Follow-up ${resolvedFollowUpDate}` : ''}`,
                      },
                    ],
                  }
                : v
            ),
          };
        });
        return { ok: true };
      },

      reassignVisit: (visitId, { employeeId, employeeName, branchId, note }, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };

        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to reassign visits.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        const canReassignRole =
          hasSpecialCapability(actor.user, 'viewAttendanceVisits') ||
          hasSpecialCapability(actor.user, 'monitorActivity') ||
          (visitScope !== null && visitScope !== 'own');
        if (!canReassignRole) {
          return { ok: false, error: 'Your role cannot reassign field visits.' };
        }
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        const effStatus = getEffectiveVisitStatus(existing, getTodayIsoDate());
        if (effStatus !== 'Planned' && effStatus !== 'Missed') {
          return {
            ok: false,
            error: `Cannot reassign a visit with status "${effStatus}".`,
          };
        }
        if (!employeeId) {
          return { ok: false, error: 'Select a representative.' };
        }
        if (actor.activeEmployeeIds && !actor.activeEmployeeIds.includes(employeeId)) {
          return { ok: false, error: 'Cannot reassign visit to an inactive employee.' };
        }
        if (
          !isRecordInScope(
            { employeeId, branchId: branchId ?? existing.branchId },
            actor.user,
            visitScope,
            actor.directReportIds
          )
        ) {
          return { ok: false, error: 'Selected representative is outside your permitted scope.' };
        }

        const prevName = existing.employeeName;
        const noteTrimmed = note?.trim();
        const auditAt = formatVisitAuditTimestamp(getTodayIsoDate(), getCurrentTimeHHMM());
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  employeeId,
                  employeeName,
                  branchId: branchId ?? v.branchId,
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Reassigned',
                      details: `From ${prevName} → ${employeeName}${noteTrimmed ? ` (${noteTrimmed})` : ''}`,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      rescheduleVisit: (visitId, plannedDate, plannedTime, actor, reason) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };

        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to reschedule visits.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        const effStatus = getEffectiveVisitStatus(existing, getTodayIsoDate());
        if (effStatus !== 'Planned' && effStatus !== 'Missed') {
          return {
            ok: false,
            error: `Cannot reschedule a visit with status "${effStatus}".`,
          };
        }
        if (!isValidIsoDate(plannedDate)) {
          return { ok: false, error: 'Enter a valid new date (YYYY-MM-DD).' };
        }
        if (!isValidVisitTime(plannedTime)) {
          return { ok: false, error: 'Enter a valid 24-hour time (HH:MM).' };
        }

        const prevSchedule = `${existing.plannedDate} ${existing.plannedTime}`;
        const noteTrimmed = reason?.trim();
        const auditAt = formatVisitAuditTimestamp(getTodayIsoDate(), getCurrentTimeHHMM());
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  plannedDate: plannedDate.trim(),
                  plannedTime: plannedTime.trim(),
                  remarks: noteTrimmed ? noteTrimmed : v.remarks,
                  status: 'Planned',
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Rescheduled',
                      details: `From ${prevSchedule} → ${plannedDate.trim()} ${plannedTime.trim()}${noteTrimmed ? ` — ${noteTrimmed}` : ''}`,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      cancelVisit: (visitId, reason, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };

        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to cancel visits.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        const effStatus = getEffectiveVisitStatus(existing, getTodayIsoDate());
        if (effStatus !== 'Planned' && effStatus !== 'In Progress' && effStatus !== 'Missed') {
          return {
            ok: false,
            error: `Cannot cancel a visit with status "${effStatus}".`,
          };
        }
        const reasonTrimmed = reason.trim();
        if (!reasonTrimmed) {
          return { ok: false, error: 'Cancellation reason is required.' };
        }

        const auditAt = formatVisitAuditTimestamp(getTodayIsoDate(), getCurrentTimeHHMM());
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  status: 'Cancelled',
                  cancelReason: reasonTrimmed,
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Cancelled',
                      details: reasonTrimmed,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      applyLeave: (params, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot apply for leave.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        if (tenantId && params.tenantId !== tenantId) {
          return { ok: false, error: 'Leave request tenant does not match active workspace.' };
        }
        if (actor.user.roleCategory === 'company_super_admin') {
          return { ok: false, error: 'Company Super Admins cannot submit employee leave requests.' };
        }
        if (!canAccessModule(actor.user, 'leaves', 'create', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to apply for leave.' };
        }
        const leaveScope = getModuleScope(actor.user, 'leaves');
        if (params.employeeId !== actor.user.id) {
          if (leaveScope === 'own' || leaveScope === 'assigned') {
            return { ok: false, error: 'You can only apply for your own leave.' };
          }
          if (
            !isRecordInScope(
              { employeeId: params.employeeId, branchId: params.branchId },
              actor.user,
              leaveScope,
              actor.directReportIds
            )
          ) {
            return { ok: false, error: 'Target employee is outside your permitted scope.' };
          }
        }
        const leaveTypeClean = String(params.leaveType ?? '').trim();
        if (!leaveTypeClean) {
          return { ok: false, error: 'Please select or enter a valid leave type.' };
        }
        const reasonClean = String(params.reason ?? '').trim();
        if (!reasonClean) {
          return { ok: false, error: 'Please enter a reason for your leave request.' };
        }
        if (!isValidLeaveIsoDate(params.fromDate)) {
          return { ok: false, error: 'Please select a valid From Date (YYYY-MM-DD).' };
        }
        const effectiveToDate =
          params.dayMode === 'Full Day' ? params.toDate : params.fromDate;
        if (!isValidLeaveIsoDate(effectiveToDate)) {
          return { ok: false, error: 'Please select a valid To Date (YYYY-MM-DD).' };
        }
        if (effectiveToDate < params.fromDate) {
          return { ok: false, error: 'To Date cannot be earlier than From Date.' };
        }
        const daysCount = calculateLeaveDays(params.fromDate, effectiveToDate, params.dayMode);
        if (daysCount === null || daysCount <= 0) {
          return { ok: false, error: 'Invalid leave date range.' };
        }
        if (
          hasOverlappingLeave(
            get().leaves,
            params.employeeId,
            params.tenantId,
            params.fromDate,
            effectiveToDate
          )
        ) {
          return {
            ok: false,
            error: 'An overlapping Pending or Approved leave already exists for these dates.',
          };
        }

        const tenantTimeZone = resolveSafeTimeZone(actor.tenant?.timezone);
        const appliedTime =
          formatCapturedTimeInTimeZone(new Date().toISOString(), tenantTimeZone) ??
          getCurrentTimeHHMM();
        const appliedAt = `${getTodayIsoDate(tenantTimeZone)} ${appliedTime}`;
        const rec: LeaveRecord = {
          id: `LV-${(tenantId ?? params.tenantId).toUpperCase()}-${Date.now().toString(36).slice(-5)}-${Math.random().toString(36).slice(2, 4)}`,
          tenantId: params.tenantId,
          employeeId: params.employeeId,
          employeeName: params.employeeName,
          reportingManagerId: params.reportingManagerId,
          branchId: params.branchId,
          leaveType: leaveTypeClean,
          dayMode: params.dayMode,
          fromDate: params.fromDate,
          toDate: effectiveToDate,
          daysCount,
          reason: reasonClean,
          handoverNote: params.handoverNote?.trim() || undefined,
          status: 'Pending',
          appliedAt,
        };

        const notif: NotificationItem = {
          id: `notif-lv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title: `Leave request from ${rec.employeeName}`,
          message: `${rec.leaveType} (${rec.daysCount}d, ${rec.dayMode}) from ${rec.fromDate}${rec.toDate !== rec.fromDate ? ` to ${rec.toDate}` : ''}`,
          timestamp: formatShortTimestamp(),
          read: false,
          category: 'approval',
          targetRoute: '/leaves',
          requiredModule: 'leaves',
          requiredAction: 'approve',
          recipientId: rec.reportingManagerId || undefined,
        };

        set((s) => ({
          leaves: [rec, ...s.leaves],
          notifications: prependUniqueNotifications(s.notifications, [notif]),
        }));
        return { ok: true, leave: rec };
      },

      reviewLeave: (leaveId, decision, actor, remarks, taskAdjustments = []) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot review leave requests.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        if (!canAccessModule(actor.user, 'leaves', 'approve', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to approve or reject leave requests.' };
        }
        const target = get().leaves.find((l) => l.id === leaveId);
        if (!target) {
          return { ok: false, error: 'Leave request not found.' };
        }
        if (tenantId && target.tenantId !== tenantId) {
          return { ok: false, error: 'Leave request does not belong to the active workspace.' };
        }
        const leaveScope = getModuleScope(actor.user, 'leaves');
        if (!isRecordInScope(target, actor.user, leaveScope, actor.directReportIds)) {
          return { ok: false, error: 'This leave request is outside your permitted scope.' };
        }
        if (target.employeeId === actor.user.id) {
          return { ok: false, error: 'Self-approval or self-rejection of leave is not allowed.' };
        }
        if (target.status !== 'Pending') {
          return { ok: false, error: `This leave request is already ${target.status}.` };
        }
        const remarksClean = remarks?.trim() || undefined;
        if (decision === 'Rejected' && !remarksClean) {
          return { ok: false, error: 'Rejection remarks are required.' };
        }

        // Validate all requested task adjustments atomically BEFORE mutating state.
        const validatedAdjustments: Array<{
          taskId: string;
          action: 'keep' | 'reschedule' | 'reassign';
          newDueDate?: string;
          newAssigneeId?: string;
          newAssigneeName?: string;
        }> = [];

        if (decision === 'Approved' && taskAdjustments.length > 0) {
          const allTasks = get().tasks;
          const activeSet = actor.activeEmployeeIds ? new Set(actor.activeEmployeeIds) : null;
          const allowedAssignees =
            leaveScope === 'direct_reports'
              ? new Set([actor.user.id, ...actor.directReportIds])
              : null;

          for (const adj of taskAdjustments) {
            const task = allTasks.find((t) => t.id === adj.taskId);
            if (!task) {
              return { ok: false, error: `Conflicting task (${adj.taskId}) was not found.` };
            }
            if (adj.action === 'keep') {
              validatedAdjustments.push(adj);
              continue;
            }
            if (adj.action === 'reschedule') {
              if (!isValidLeaveIsoDate(adj.newDueDate)) {
                return {
                  ok: false,
                  error: `Invalid reschedule date for task "${task.title}".`,
                };
              }
              validatedAdjustments.push(adj);
              continue;
            }
            if (adj.action === 'reassign') {
              if (!adj.newAssigneeId) {
                return {
                  ok: false,
                  error: `Select a teammate to reassign "${task.title}".`,
                };
              }
              if (adj.newAssigneeId === target.employeeId) {
                return {
                  ok: false,
                  error: `Cannot reassign "${task.title}" to the employee going on leave.`,
                };
              }
              if (activeSet && !activeSet.has(adj.newAssigneeId)) {
                return {
                  ok: false,
                  error: `Selected teammate for "${task.title}" is inactive or unavailable.`,
                };
              }
              if (allowedAssignees && !allowedAssignees.has(adj.newAssigneeId)) {
                return {
                  ok: false,
                  error: `Selected teammate for "${task.title}" is outside your permitted scope.`,
                };
              }
              validatedAdjustments.push(adj);
            }
          }
        }

        const tenantTimeZone = resolveSafeTimeZone(actor.tenant?.timezone);
        const tenantToday = getTodayIsoDate(tenantTimeZone);
        const reviewedTime =
          formatCapturedTimeInTimeZone(new Date().toISOString(), tenantTimeZone) ??
          getCurrentTimeHHMM();
        const reviewedAt = `${tenantToday} ${reviewedTime}`;
        const adjMap = new Map(validatedAdjustments.map((a) => [a.taskId, a]));
        const rescheduledTaskIds: string[] = [];
        let updatedLeave: LeaveRecord | undefined;

        set((s) => {
          const curTarget = s.leaves.find((l) => l.id === leaveId);
          if (!curTarget || curTarget.status !== 'Pending') return s;

          const nextBalances = { ...s.leaveBalances };
          if (decision === 'Approved') {
            const curBal = nextBalances[curTarget.employeeId] ?? { ...DEFAULT_LEAVE_BALANCE };
            nextBalances[curTarget.employeeId] = adjustLeaveBalance(
              curBal,
              curTarget.leaveType,
              curTarget.daysCount
            );
          }

          const nextTasks =
            decision === 'Approved' && validatedAdjustments.length > 0
              ? s.tasks.map((t) => {
                  const adj = adjMap.get(t.id);
                  if (!adj || adj.action === 'keep') return t;
                  if (adj.action === 'reschedule' && adj.newDueDate) {
                    rescheduledTaskIds.push(t.id);
                    const nextStatus = resolveTaskStatusOnDueDateChange(
                      t,
                      adj.newDueDate,
                      tenantToday
                    );
                    return {
                      ...t,
                      dueDate: adj.newDueDate,
                      status: nextStatus,
                      updatedAt: formatShortTimestamp(),
                    };
                  }
                  if (adj.action === 'reassign' && adj.newAssigneeId) {
                    rescheduledTaskIds.push(t.id);
                    return {
                      ...t,
                      assigneeId: adj.newAssigneeId,
                      assigneeName: adj.newAssigneeName ?? t.assigneeName,
                      updatedAt: formatShortTimestamp(),
                    };
                  }
                  return t;
                })
              : s.tasks;

          const nextLeaves = s.leaves.map((l) => {
            if (l.id !== leaveId) return l;
            updatedLeave = {
              ...l,
              status: decision,
              reviewedById: actor.user!.id,
              reviewedByName: actor.user!.name,
              reviewedAt,
              reviewRemarks: remarksClean,
              rescheduledTaskIds:
                rescheduledTaskIds.length > 0 ? rescheduledTaskIds : l.rescheduledTaskIds,
            };
            return updatedLeave;
          });

          const empNotif: NotificationItem = {
            id: `notif-lv-rev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            title: `Leave ${decision}`,
            message:
              decision === 'Approved'
                ? `Your ${curTarget.leaveType} leave (${curTarget.fromDate}${curTarget.toDate !== curTarget.fromDate ? ` → ${curTarget.toDate}` : ''}) was approved by ${actor.user!.name}.${rescheduledTaskIds.length > 0 ? ` ${rescheduledTaskIds.length} task(s) updated.` : ''}`
                : `Your ${curTarget.leaveType} leave (${curTarget.fromDate}) was rejected by ${actor.user!.name}: ${remarksClean}`,
            timestamp: formatShortTimestamp(),
            read: false,
            category: 'approval',
            targetRoute: '/leaves',
            requiredModule: 'leaves',
            recipientId: curTarget.employeeId,
          };

          return {
            tasks: nextTasks,
            leaveBalances: nextBalances,
            leaves: nextLeaves,
            notifications: prependUniqueNotifications(s.notifications, [empNotif]),
          };
        });

        return { ok: true, leave: updatedLeave };
      },

      cancelLeave: (leaveId, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        if (actor.user.status !== 'active') {
          return { ok: false, error: 'Inactive employees cannot cancel leave requests.' };
        }
        const tenantId = get().tenantId;
        if (actor.tenant && tenantId && actor.tenant.id !== tenantId) {
          return { ok: false, error: 'Tenant mismatch detected.' };
        }
        const target = get().leaves.find((l) => l.id === leaveId);
        if (!target) {
          return { ok: false, error: 'Leave request not found.' };
        }
        if (tenantId && target.tenantId !== tenantId) {
          return { ok: false, error: 'Leave request does not belong to the active workspace.' };
        }
        const isOwner = target.employeeId === actor.user.id;
        const leaveScope = getModuleScope(actor.user, 'leaves');
        const isAuthorizedManager =
          canAccessModule(actor.user, 'leaves', 'approve', actor.tenant) &&
          isRecordInScope(target, actor.user, leaveScope, actor.directReportIds);
        if (!isOwner && !isAuthorizedManager) {
          return { ok: false, error: 'You are not authorized to cancel this leave request.' };
        }
        if (target.status !== 'Pending' && target.status !== 'Approved') {
          return {
            ok: false,
            error: `Cannot cancel a leave request with status "${target.status}".`,
          };
        }

        let updatedLeave: LeaveRecord | undefined;
        set((s) => {
          const curTarget = s.leaves.find((l) => l.id === leaveId);
          if (!curTarget || (curTarget.status !== 'Pending' && curTarget.status !== 'Approved')) {
            return s;
          }

          const nextBalances = { ...s.leaveBalances };
          if (curTarget.status === 'Approved') {
            const curBal = nextBalances[curTarget.employeeId] ?? { ...DEFAULT_LEAVE_BALANCE };
            nextBalances[curTarget.employeeId] = adjustLeaveBalance(
              curBal,
              curTarget.leaveType,
              -curTarget.daysCount
            );
          }

          const nextLeaves = s.leaves.map((l) => {
            if (l.id !== leaveId) return l;
            updatedLeave = { ...l, status: 'Cancelled' };
            return updatedLeave;
          });

          const notif: NotificationItem = isOwner
            ? {
                id: `notif-lv-cnl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                title: `Leave cancelled by ${actor.user!.name}`,
                message: `${curTarget.leaveType} (${curTarget.daysCount}d) for ${curTarget.fromDate}${curTarget.toDate !== curTarget.fromDate ? ` → ${curTarget.toDate}` : ''} was cancelled.`,
                timestamp: formatShortTimestamp(),
                read: false,
                category: 'approval',
                targetRoute: '/leaves',
                requiredModule: 'leaves',
                requiredAction: 'approve',
                recipientId: curTarget.reportingManagerId || undefined,
              }
            : {
                id: `notif-lv-cnl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                title: 'Leave cancelled by manager',
                message: `Your ${curTarget.leaveType} leave (${curTarget.fromDate}) was cancelled by ${actor.user!.name}.`,
                timestamp: formatShortTimestamp(),
                read: false,
                category: 'approval',
                targetRoute: '/leaves',
                requiredModule: 'leaves',
                recipientId: curTarget.employeeId,
              };

          return {
            leaveBalances: nextBalances,
            leaves: nextLeaves,
            notifications: prependUniqueNotifications(s.notifications, [notif]),
          };
        });

        return { ok: true, leave: updatedLeave };
      },

      addNotification: (item) => {
        const rec: NotificationItem = {
          ...item,
          id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatShortTimestamp(),
          read: false,
        };
        set((s) => ({ notifications: [rec, ...s.notifications] }));
      },

      startVisitStopTravel: (visitId, stopId, params, actor) => {
        if (!actor || !actor.user) return { ok: false, error: 'Authentication required.' };
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };
        if (existing.status === 'Completed' || existing.status === 'Cancelled') {
          return { ok: false, error: 'Cannot modify a completed or cancelled visit.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to update field stops.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can execute stops.' };
        }
        const stops = existing.stops ?? [];
        const idx = stops.findIndex((st) => st.id === stopId);
        if (idx < 0) return { ok: false, error: 'Planned stop not found.' };
        const target = stops[idx];
        const status = target.status ?? 'Pending';
        if (status !== 'Pending') {
          return { ok: false, error: `Cannot start travel for stop with status "${status}".` };
        }
        if (idx > 0 && stops.slice(0, idx).some((st) => st.status !== 'Completed')) {
          return { ok: false, error: 'Complete previous stop(s) before starting this stop.' };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const ts =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const nowTime = formatCapturedTimeInTimeZone(ts, tz) ?? getCurrentTimeHHMM();
        const validCoords = isValidCoordinate(params.coordinates) ? params.coordinates : undefined;
        const acc =
          typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters) && params.accuracyMeters >= 0
            ? Math.round(params.accuracyMeters)
            : undefined;
        const locStatus: FieldVisitRecord['locationStatus'] = validCoords
          ? (params.locationStatus ?? 'Verified')
          : params.locationStatus === 'Permission Denied'
            ? 'Permission Denied'
            : 'GPS Unavailable';
        const auditAt = formatVisitAuditTimestamp(today, nowTime);
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  locationStatus: locStatus,
                  stops: (v.stops ?? []).map((st) =>
                    st.id === stopId
                      ? {
                          ...st,
                          status: 'In Transit' as const,
                          departedAt: nowTime,
                          departedAtTimestamp: ts,
                          departureCoordinates: validCoords,
                          departureAccuracyMeters: acc,
                        }
                      : st
                  ),
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Stop Travel Started',
                      details: `Stop ${target.sequence}: ${target.locationName} at ${nowTime} (${locStatus})`,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      markVisitStopArrived: (visitId, stopId, params, actor) => {
        if (!actor || !actor.user) return { ok: false, error: 'Authentication required.' };
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };
        if (existing.status === 'Completed' || existing.status === 'Cancelled') {
          return { ok: false, error: 'Cannot modify a completed or cancelled visit.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to update field stops.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can execute stops.' };
        }
        const stops = existing.stops ?? [];
        const idx = stops.findIndex((st) => st.id === stopId);
        if (idx < 0) return { ok: false, error: 'Planned stop not found.' };
        const target = stops[idx];
        if (target.status !== 'In Transit') {
          return { ok: false, error: 'Start travel to this stop before marking arrived.' };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const ts =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const nowTime = formatCapturedTimeInTimeZone(ts, tz) ?? getCurrentTimeHHMM();
        const validCoords = isValidCoordinate(params.coordinates) ? params.coordinates : undefined;
        const acc =
          typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters) && params.accuracyMeters >= 0
            ? Math.round(params.accuracyMeters)
            : undefined;
        const prevCoords = target.departureCoordinates;
        const rawDist =
          isValidCoordinate(prevCoords) && isValidCoordinate(validCoords)
            ? calculateDistanceKm(prevCoords, validCoords)
            : null;
        const distanceKm =
          typeof rawDist === 'number' && Number.isFinite(rawDist)
            ? Number(rawDist.toFixed(2))
            : undefined;
        const travelMinutes = calculateElapsedMinutesFromTimestamps(target.departedAtTimestamp, ts);
        const locStatus: FieldVisitRecord['locationStatus'] = validCoords
          ? (params.locationStatus ?? 'Verified')
          : params.locationStatus === 'Permission Denied'
            ? 'Permission Denied'
            : 'GPS Unavailable';
        const auditAt = formatVisitAuditTimestamp(today, nowTime);
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  locationStatus: locStatus,
                  stops: (v.stops ?? []).map((st) =>
                    st.id === stopId
                      ? {
                          ...st,
                          status: 'Arrived' as const,
                          arrivedAt: nowTime,
                          arrivedAtTimestamp: ts,
                          arrivalCoordinates: validCoords,
                          arrivalAccuracyMeters: acc,
                          distanceKm,
                          travelMinutes,
                        }
                      : st
                  ),
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Stop Reached',
                      details: `Stop ${target.sequence}: ${target.locationName} at ${nowTime}${distanceKm !== undefined ? ` • ${distanceKm} km` : ''} (${locStatus})`,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      completeVisitStop: (visitId, stopId, params, actor) => {
        if (!actor || !actor.user) return { ok: false, error: 'Authentication required.' };
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };
        if (existing.status === 'Completed' || existing.status === 'Cancelled') {
          return { ok: false, error: 'Cannot modify a completed or cancelled visit.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to complete field stops.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can complete stops.' };
        }
        const stops = existing.stops ?? [];
        const target = stops.find((st) => st.id === stopId);
        if (!target) return { ok: false, error: 'Planned stop not found.' };
        if (target.status !== 'Arrived') {
          return { ok: false, error: 'Mark arrived at this stop before completing it.' };
        }
        const outcomeTrimmed = params.outcome.trim();
        if (!outcomeTrimmed) return { ok: false, error: 'Stop outcome is required.' };
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const ts =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const nowTime = formatCapturedTimeInTimeZone(ts, tz) ?? getCurrentTimeHHMM();
        const validCoords = isValidCoordinate(params.coordinates) ? params.coordinates : undefined;
        const acc =
          typeof params.accuracyMeters === 'number' && Number.isFinite(params.accuracyMeters) && params.accuracyMeters >= 0
            ? Math.round(params.accuracyMeters)
            : undefined;
        const onSiteMinutes = calculateElapsedMinutesFromTimestamps(target.arrivedAtTimestamp, ts);
        const auditAt = formatVisitAuditTimestamp(today, nowTime);
        set((s) => ({
          visits: s.visits.map((v) => {
            if (v.id !== visitId) return v;
            const nextStops: FieldVisitStop[] = (v.stops ?? []).map((st) =>
              st.id === stopId
                ? {
                    ...st,
                    status: 'Completed' as const,
                    completedAt: nowTime,
                    completedAtTimestamp: ts,
                    completionCoordinates: validCoords,
                    completionAccuracyMeters: acc,
                    onSiteMinutes,
                    outcome: outcomeTrimmed,
                    remarks: params.remarks?.trim() || undefined,
                  }
                : st
            );
            return {
              ...v,
              stops: nextStops,
              auditHistory: [
                ...(v.auditHistory ?? []),
                {
                  at: auditAt,
                  by: actor.user!.name,
                  action: 'Stop Completed',
                  details: `Stop ${target.sequence}: ${target.locationName} (${outcomeTrimmed}) at ${nowTime}`,
                },
              ],
            };
          }),
        }));
        return { ok: true };
      },

      startVisitBreak: (visitId, params, actor) => {
        if (!actor || !actor.user) return { ok: false, error: 'Authentication required.' };
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };
        if (existing.status === 'Completed' || existing.status === 'Cancelled') {
          return { ok: false, error: 'Cannot modify a completed or cancelled visit.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to log breaks.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can log breaks.' };
        }
        if ((existing.breaks ?? []).some((b) => !b.endedAt)) {
          return { ok: false, error: 'End the active break before starting another break.' };
        }
        const label = params.label.trim();
        if (label !== 'Lunch Break' && label !== 'Tea / Short Break') {
          return { ok: false, error: 'Select a valid break type (Lunch Break or Tea / Short Break).' };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const ts =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const nowTime = formatCapturedTimeInTimeZone(ts, tz) ?? getCurrentTimeHHMM();
        const breakRecord: FieldVisitBreak = {
          id: `brk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          label,
          startedAt: nowTime,
          startedAtTimestamp: ts,
          coordinates: isValidCoordinate(params.coordinates) ? params.coordinates : undefined,
        };
        const auditAt = formatVisitAuditTimestamp(today, nowTime);
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  breaks: [...(v.breaks ?? []), breakRecord],
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    { at: auditAt, by: actor.user!.name, action: 'Break Started', details: `${label} at ${nowTime}` },
                  ],
                }
              : v
          ),
        }));
        return { ok: true, breakRecord };
      },

      endVisitBreak: (visitId, breakId, params, actor) => {
        if (!actor || !actor.user) return { ok: false, error: 'Authentication required.' };
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = state.visits.find((v) => v.id === visitId);
        if (!existing) return { ok: false, error: 'Field visit not found.' };
        if (existing.status === 'Completed' || existing.status === 'Cancelled') {
          return { ok: false, error: 'Cannot modify a completed or cancelled visit.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to end breaks.' };
        }
        const visitScope = getModuleScope(actor.user, 'visits');
        if (!isRecordInScope(existing, actor.user, visitScope, actor.directReportIds)) {
          return { ok: false, error: 'This field visit is outside your permitted scope.' };
        }
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can end breaks.' };
        }
        const target = (existing.breaks ?? []).find((b) => b.id === breakId);
        if (!target) return { ok: false, error: 'Break record not found.' };
        if (target.endedAt) return { ok: false, error: 'This break has already ended.' };
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const ts =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const nowTime = formatCapturedTimeInTimeZone(ts, tz) ?? getCurrentTimeHHMM();
        const durationMinutes = calculateElapsedMinutesFromTimestamps(target.startedAtTimestamp, ts);
        const auditAt = formatVisitAuditTimestamp(today, nowTime);
        set((s) => ({
          visits: s.visits.map((v) =>
            v.id === visitId
              ? {
                  ...v,
                  breaks: (v.breaks ?? []).map((b) =>
                    b.id === breakId
                      ? { ...b, endedAt: nowTime, endedAtTimestamp: ts, durationMinutes }
                      : b
                  ),
                  auditHistory: [
                    ...(v.auditHistory ?? []),
                    {
                      at: auditAt,
                      by: actor.user!.name,
                      action: 'Break Ended',
                      details: `${target.label} ended at ${nowTime}${durationMinutes !== undefined ? ` (${durationMinutes}m)` : ''}`,
                    },
                  ],
                }
              : v
          ),
        }));
        return { ok: true };
      },

      startTravel: (params, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to record travel.' };
        }
        const state = get();
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: state.tenantId,
          attendance: state.attendance,
        });
        if (!attCheck.ok) return attCheck;
        const activeTravel = findActiveTravelForEmployee(state.travelSegments, actor.user.id);
        if (activeTravel) {
          return {
            ok: false,
            error: `Travel is already in progress from ${activeTravel.fromLabel}.`,
          };
        }
        const activeVisit = findActiveVisitForEmployee(state.visits, actor.user.id);
        if (activeVisit) {
          return {
            ok: false,
            error: `Complete your active visit with ${activeVisit.customerName} before starting travel.`,
          };
        }
        const tz = resolveSafeTimeZone(actor.tenant?.timezone);
        const today = getTodayIsoDate(tz);
        const startedAtTimestamp =
          params.timestamp && Number.isFinite(Date.parse(params.timestamp))
            ? params.timestamp
            : new Date().toISOString();
        const validCoords = isValidCoordinate(params.coordinates) ? params.coordinates : undefined;
        const startAccuracyMeters =
          typeof params.accuracyMeters === 'number' &&
          Number.isFinite(params.accuracyMeters) &&
          params.accuracyMeters >= 0
            ? Math.round(params.accuracyMeters)
            : undefined;
        const segment: TravelSegmentRecord = {
          id: `trv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          tenantId: state.tenantId ?? actor.tenant?.id,
          employeeId: actor.user.id,
          employeeName: actor.user.name,
          branchId: actor.user.branchId ?? '',
          date: today,
          status: 'IN_PROGRESS',
          fromVisitId: params.fromVisitId,
          toVisitId: params.toVisitId,
          fromLabel: params.fromLabel.trim() || 'Previous Location',
          toLabel: params.toLabel?.trim() || undefined,
          startCoordinates: validCoords,
          startAccuracyMeters,
          startedAtTimestamp,
          locationStatus: validCoords
            ? (params.locationStatus ?? 'Verified')
            : params.locationStatus === 'Permission Denied'
              ? 'Permission Denied'
              : 'GPS Unavailable',
        };
        set((s) => ({ travelSegments: [segment, ...s.travelSegments] }));
        return { ok: true, segment };
      },

      cancelTravel: (segmentId, reason, actor) => {
        if (!actor || !actor.user) {
          return { ok: false, error: 'Authentication required.' };
        }
        if (!canAccessModule(actor.user, 'visits', 'edit', actor.tenant)) {
          return { ok: false, error: 'You do not have permission to cancel travel.' };
        }
        const attCheck = assertMandatoryAttendanceForActor({
          user: actor.user,
          tenant: actor.tenant,
          crmTenantId: get().tenantId,
          attendance: get().attendance,
        });
        if (!attCheck.ok) return attCheck;
        const existing = get().travelSegments.find((seg) => seg.id === segmentId);
        if (!existing) return { ok: false, error: 'Travel segment not found.' };
        if (existing.employeeId !== actor.user.id) {
          return { ok: false, error: 'Only the assigned representative can cancel this travel segment.' };
        }
        if (existing.status !== 'IN_PROGRESS') {
          return { ok: false, error: `Cannot cancel travel with status "${existing.status}".` };
        }
        const trimmedReason = reason.trim();
        if (!trimmedReason) {
          return { ok: false, error: 'Cancellation reason is required.' };
        }
        const endedAtTimestamp = new Date().toISOString();
        const elapsedDurationMinutes = calculateElapsedMinutesFromTimestamps(
          existing.startedAtTimestamp,
          endedAtTimestamp
        );
        set((s) => ({
          travelSegments: s.travelSegments.map((seg) =>
            seg.id === segmentId
              ? {
                  ...seg,
                  status: 'CANCELLED',
                  cancelReason: trimmedReason,
                  endedAtTimestamp,
                  elapsedDurationMinutes,
                }
              : seg
          ),
        }));
        return { ok: true };
      },

      markNotificationRead: (id) => {
        if (!id) return;
        set((s) => {
          let changed = false;
          const next = s.notifications.map((n) => {
            if (n.id === id && !n.read) {
              changed = true;
              return { ...n, read: true };
            }
            return n;
          });
          return changed ? { notifications: next } : s;
        });
      },

      toggleNotificationRead: (id) => {
        if (!id) return;
        set((s) => {
          let changed = false;
          const next = s.notifications.map((n) => {
            if (n.id === id) {
              changed = true;
              return { ...n, read: !n.read };
            }
            return n;
          });
          return changed ? { notifications: next } : s;
        });
      },

      markAllNotificationsRead: (visibleIds) => {
        if (!Array.isArray(visibleIds) || visibleIds.length === 0) return 0;
        const allowedSet = new Set(visibleIds);
        let updatedCount = 0;
        set((s) => {
          const next = s.notifications.map((n) => {
            if (!n.read && allowedSet.has(n.id)) {
              updatedCount += 1;
              return { ...n, read: true };
            }
            return n;
          });
          return updatedCount > 0 ? { notifications: next } : s;
        });
        return updatedCount;
      },

      updateNotificationPrefs: (prefs) => {
        const normalized = normalizeNotificationPrefs(prefs);
        set({ notificationPrefs: normalized });
      },
}));

// Persist only when bound to an active tenant under that tenant's isolated storage key.
useCrmStore.subscribe((state) => {
  if (!state.tenantId) return;
  const payload = {
    tenantId: state.tenantId,
    leads: state.leads,
    customers: state.customers,
    calls: state.calls,
    activities: state.activities,
    tasks: state.tasks,
    attendance: state.attendance,
    visits: state.visits,
    travelSegments: state.travelSegments,
    leaves: state.leaves,
    leaveBalances: state.leaveBalances,
    notifications: state.notifications,
    notificationPrefs: state.notificationPrefs,
  };
  zustandAsyncStorage.setItem(`${CRM_STORAGE_PREFIX}${state.tenantId}`, JSON.stringify(payload)).catch(() => {});
});
