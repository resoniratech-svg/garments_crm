import {
  AttendanceRecord,
  AttendanceStatus,
  CallLogRecord,
  CallOutcome,
  CrmActivityRecord,
  CustomerContactPerson,
  CustomerRecord,
  EmployeeRecord,
  FieldVisitBreak,
  FieldVisitRecord,
  FieldVisitStop,
  LeadRecord,
  LeadStatus,
  LeaveDayMode,
  LeaveRecord,
  LeaveStatus,
  LeaveType,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  UserAccount,
} from '@/types/erp';

export function userAccountToEmployeeFallback(u: UserAccount): EmployeeRecord {
  return {
    ...u,
    phone: '',
    address: '',
    joiningDate: '',
    employmentStatus: 'Permanent',
    invitationStatus: 'Accepted',
    lastActiveAt: '',
  };
}
import { to10DigitPhone } from '@/services/rbacMapper';

export function formatIndianPhoneDisplay(raw?: string | null): string {
  const d = to10DigitPhone(raw);
  if (d.length === 10) {
    return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  }
  return raw ?? '';
}

function formatDateTimeLabel(val?: string | Date | null): string {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeHHMM(val?: string | Date | null): string {
  if (!val) return '';
  if (/^\d{2}:\d{2}/.test(String(val))) return String(val).slice(0, 5);
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(11, 16);
}

function toIsoDateOnly(val?: string | Date | null): string {
  if (!val) return new Date().toISOString().slice(0, 10);
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  return dt.toISOString().slice(0, 10);
}

/* -------------------------------------------------------------------------- */
/*                                    Leads                                   */
/* -------------------------------------------------------------------------- */

export interface BackendLeadPayload {
  id: string;
  tenantId: string;
  leadCode: string;
  code: string;
  leadName: string;
  companyName: string | null;
  phone: string;
  mobileNumber: string;
  email: string | null;
  leadSource: string;
  customLeadSource: string | null;
  leadSourceLabel: string;
  status: 'NEW' | 'INTERESTED' | 'QUALIFIED' | 'CONVERTED' | 'LOST';
  statusLabel?: string;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string | null;
  branchName: string | null;
  notes: string | null;
  convertedCustomerId: string | null;
  convertedAt: string | null;
  lostReason: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

const LEAD_STATUS_MAP: Record<BackendLeadPayload['status'], LeadStatus> = {
  NEW: 'New',
  INTERESTED: 'Interested',
  QUALIFIED: 'Qualified',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};

export const FRONTEND_TO_BACKEND_LEAD_STATUS: Record<
  LeadStatus,
  BackendLeadPayload['status']
> = {
  New: 'NEW',
  Interested: 'INTERESTED',
  Qualified: 'QUALIFIED',
  Converted: 'CONVERTED',
  Lost: 'LOST',
};

export function backendLeadToFrontend(l: BackendLeadPayload): LeadRecord {
  return {
    id: l.id,
    code: l.leadCode || l.code,
    leadName: l.leadName,
    companyName: l.companyName ?? undefined,
    mobileNumber: formatIndianPhoneDisplay(l.phone || l.mobileNumber),
    email: l.email ?? undefined,
    leadSource: l.leadSourceLabel || l.customLeadSource || l.leadSource || 'Walk-in',
    assignedEmployeeId: l.assignedEmployeeId,
    assignedEmployeeName: l.assignedEmployeeName || 'Assigned Rep',
    branchId: l.branchId ?? '',
    status: LEAD_STATUS_MAP[l.status] ?? 'New',
    notes: l.notes ?? '',
    createdAt: toIsoDateOnly(l.createdAt),
    convertedCustomerId: l.convertedCustomerId ?? undefined,
    convertedAt: l.convertedAt ? toIsoDateOnly(l.convertedAt) : undefined,
    lostReason: l.lostReason ?? undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                                  Customers                                 */
/* -------------------------------------------------------------------------- */

export interface BackendCustomerContactPayload {
  id: string;
  name: string;
  designation: string | null;
  phone: string;
  email: string | null;
  isPrimary: boolean;
}

export interface BackendCustomerPayload {
  id: string;
  tenantId: string;
  customerCode: string;
  code: string;
  businessName: string;
  contactPerson: string;
  category: string;
  customerSource: string | null;
  leadSource: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  taxId: string | null;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string | null;
  branchName: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  tags: string[];
  notes: string | null;
  convertedFromLeadId: string | null;
  convertedFromLeadCode: string | null;
  convertedAt: string | null;
  createdAt: string;
  followUpSummary?: { pending: number; overdue: number; nextDueAt: string | null };
  contacts?: BackendCustomerContactPayload[];
}

export function backendCustomerToFrontend(
  c: BackendCustomerPayload
): CustomerRecord & {
  followUpSummary?: { pending: number; overdue: number; nextDueAt: string | null };
} {
  const additionalContacts: CustomerContactPerson[] | undefined = c.contacts?.map((ct) => ({
    id: ct.id,
    name: ct.name,
    designation: ct.designation ?? '',
    phone: formatIndianPhoneDisplay(ct.phone),
    email: ct.email ?? '',
    isPrimary: ct.isPrimary,
  }));

  return {
    id: c.id,
    code: c.customerCode || c.code,
    businessName: c.businessName,
    contactPerson: c.contactPerson,
    category: c.category || 'Enterprise',
    phone: formatIndianPhoneDisplay(c.phone),
    email: c.email ?? '',
    address: c.address ?? '',
    city: c.city ?? '',
    state: c.state ?? undefined,
    taxId: c.taxId ?? '',
    assignedEmployeeId: c.assignedEmployeeId,
    assignedEmployeeName: c.assignedEmployeeName || 'Assigned Rep',
    branchId: c.branchId ?? '',
    status: c.status === 'INACTIVE' ? 'Inactive' : 'Active',
    tags: c.tags ?? [],
    notes: c.notes ?? '',
    createdAt: toIsoDateOnly(c.createdAt),
    additionalContacts,
    convertedFromLeadId: c.convertedFromLeadId ?? undefined,
    convertedFromLeadCode: c.convertedFromLeadCode ?? undefined,
    leadSource: c.customerSource ?? c.leadSource ?? undefined,
    leadConvertedAt: c.convertedAt ? toIsoDateOnly(c.convertedAt) : undefined,
    followUpSummary: c.followUpSummary,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Calls & Follow-ups                            */
/* -------------------------------------------------------------------------- */

export interface BackendCallLogPayload {
  id: string;
  targetType: 'LEAD' | 'CUSTOMER';
  leadId: string | null;
  leadCode: string | null;
  leadName: string | null;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  contactPerson: string;
  phone: string;
  employeeId: string;
  employeeName: string;
  branchId: string | null;
  outcome:
    | 'CONNECTED'
    | 'NOT_CONNECTED'
    | 'BUSY'
    | 'NOT_REACHABLE'
    | 'CALL_BACK_REQUIRED';
  outcomeLabel: string;
  durationSeconds: number | null;
  durationLabel: string;
  remarks: string | null;
  callDate: string;
  calledAt: string;
  linkedFollowUpId: string | null;
  linkedTaskId: string | null;
  linkedFollowUp: {
    id: string;
    title: string;
    dueDate: string;
    dueTime: string | null;
    status: string;
    derivedStatus: 'PENDING' | 'OVERDUE' | 'COMPLETED' | 'CANCELLED';
  } | null;
}

const CALL_OUTCOME_MAP: Record<BackendCallLogPayload['outcome'], CallOutcome> = {
  CONNECTED: 'Connected',
  NOT_CONNECTED: 'Not Connected',
  BUSY: 'Busy',
  NOT_REACHABLE: 'Not Reachable',
  CALL_BACK_REQUIRED: 'Call Back Required',
};

export function backendCallToFrontend(c: BackendCallLogPayload): CallLogRecord {
  return {
    id: c.id,
    targetType: c.targetType === 'LEAD' ? 'lead' : 'customer',
    leadId: c.leadId ?? undefined,
    leadName: c.leadName ?? undefined,
    customerId: c.customerId ?? '',
    customerName: c.customerName ?? c.leadName ?? 'Contact',
    contactPerson: c.contactPerson,
    phone: formatIndianPhoneDisplay(c.phone),
    employeeId: c.employeeId,
    employeeName: c.employeeName,
    outcome: CALL_OUTCOME_MAP[c.outcome] ?? 'Connected',
    durationLabel: c.durationLabel || '00m 00s',
    remarks: c.remarks ?? '',
    callDate: c.callDate,
    followUpDate: c.linkedFollowUp?.dueDate,
    followUpTime: c.linkedFollowUp?.dueTime ?? undefined,
    followUpNotes: c.linkedFollowUp?.title,
    followUpCompleted: c.linkedFollowUp?.status === 'COMPLETED',
    reminderSet: Boolean(c.linkedFollowUp),
    timestamp: formatDateTimeLabel(c.calledAt),
    linkedTaskId: c.linkedTaskId ?? undefined,
    linkedFollowUpActivityId: c.linkedFollowUpId ?? undefined,
    userEntered: true,
  };
}

export interface BackendFollowUpPayload {
  id: string;
  targetType: 'LEAD' | 'CUSTOMER';
  leadId: string | null;
  leadCode: string | null;
  leadName: string | null;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string | null;
  title: string;
  description: string | null;
  dueDate: string;
  dueTime: string | null;
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  derivedStatus: 'PENDING' | 'OVERDUE' | 'COMPLETED' | 'CANCELLED';
  reminderSet: boolean;
  completedAt: string | null;
  completionNotes: string | null;
  createdAt: string;
}

export function backendFollowUpToActivity(f: BackendFollowUpPayload): CrmActivityRecord {
  const statusMap: Record<BackendFollowUpPayload['status'], CrmActivityRecord['status']> = {
    PENDING: 'Pending',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
  };
  return {
    id: f.id,
    type: 'follow_up',
    eventCategory: 'Follow-up',
    targetType: f.targetType === 'LEAD' ? 'lead' : 'customer',
    leadId: f.leadId ?? undefined,
    leadName: f.leadName ?? undefined,
    customerId: f.customerId ?? '',
    customerName: f.customerName ?? f.leadName ?? 'Account',
    employeeId: f.assignedEmployeeId,
    employeeName: f.assignedEmployeeName,
    branchId: f.branchId ?? undefined,
    title: f.title,
    description: f.description ?? '',
    date: f.dueDate,
    time: f.dueTime ?? '11:00',
    timestamp: `${f.dueDate}${f.dueTime ? ` ${f.dueTime}` : ''}`,
    reminderSet: f.reminderSet,
    status: statusMap[f.status] ?? 'Pending',
    completedAt: f.completedAt ? toIsoDateOnly(f.completedAt) : undefined,
    completionNotes: f.completionNotes ?? undefined,
    linkedFollowUpId: f.id,
  };
}

/* -------------------------------------------------------------------------- */
/*                                    Tasks                                   */
/* -------------------------------------------------------------------------- */

export interface BackendTaskPayload {
  id: string;
  taskCode: string;
  title: string;
  description: string | null;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
  derivedStatus: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE';
  dueDate: string;
  dueTime: string | null;
  assigneeId: string;
  assigneeName: string;
  branchId: string | null;
  branchName: string | null;
  customerId: string | null;
  customerName: string | null;
  leadId: string | null;
  leadName: string | null;
  attachmentName: string | null;
  progressNote: string | null;
  completionRemarks: string | null;
  reviewStatus: 'NOT_REVIEWED' | 'VERIFIED' | 'FOLLOW_UP_REQUESTED';
  reviewedByName: string | null;
  reminderSet: boolean;
  expectedMinutes: number | null;
  createdByUserId: string;
  createdByName: string;
  updatedAt: string;
}

export function backendTaskToFrontend(t: BackendTaskPayload): TaskRecord {
  const priorityMap: Record<BackendTaskPayload['priority'], TaskPriority> = {
    HIGH: 'High',
    MEDIUM: 'Medium',
    LOW: 'Low',
  };
  const statusMap: Record<BackendTaskPayload['status'], TaskStatus> = {
    PENDING: 'Pending',
    IN_PROGRESS: 'In Progress',
    COMPLETED: 'Completed',
  };
  const reviewMap: Record<BackendTaskPayload['reviewStatus'], TaskRecord['reviewStatus']> = {
    NOT_REVIEWED: 'Not Reviewed',
    VERIFIED: 'Verified',
    FOLLOW_UP_REQUESTED: 'Follow-up Requested',
  };

  return {
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    priority: priorityMap[t.priority] ?? 'Medium',
    status: statusMap[t.status] ?? 'Pending',
    dueDate: t.dueDate,
    dueTime: t.dueTime ?? '17:00',
    assigneeType: 'employee',
    assigneeId: t.assigneeId,
    assigneeName: t.assigneeName,
    createdById: t.createdByUserId,
    createdByName: t.createdByName,
    branchId: t.branchId ?? '',
    customerId: t.customerId ?? undefined,
    customerName: t.customerName ?? undefined,
    attachments: t.attachmentName ? [t.attachmentName] : [],
    progressNote: t.progressNote ?? undefined,
    completionRemarks: t.completionRemarks ?? undefined,
    reviewStatus: reviewMap[t.reviewStatus] ?? 'Not Reviewed',
    reminderSet: t.reminderSet,
    updatedAt: toIsoDateOnly(t.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Attendance                                 */
/* -------------------------------------------------------------------------- */

export interface BackendAttendancePayload {
  id: string;
  employeeId: string;
  employeeName: string;
  branchId: string | null;
  branchName: string;
  date: string;
  checkInAt: string;
  checkOutAt: string | null;
  status:
    | 'PRESENT'
    | 'LATE_ARRIVAL'
    | 'EARLY_CHECK_OUT'
    | 'MISSED_CHECK_OUT'
    | 'CHECKED_OUT';
  locationStatus:
    | 'VERIFIED'
    | 'PERMISSION_DENIED'
    | 'GPS_UNAVAILABLE'
    | 'OFFICE_TERMINAL';
  coordinates: { lat: number; lng: number } | null;
  checkOutCoordinates: { lat: number; lng: number } | null;
  correctionStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  correctionReason: string | null;
  requestedCheckOutAt: string | null;
}

export function backendAttendanceToFrontend(a: BackendAttendancePayload): AttendanceRecord {
  const statusMap: Record<BackendAttendancePayload['status'], AttendanceStatus> = {
    PRESENT: 'Present',
    LATE_ARRIVAL: 'Late Arrival',
    EARLY_CHECK_OUT: 'Early Check-Out',
    MISSED_CHECK_OUT: 'Missed Check-Out',
    CHECKED_OUT: 'Checked Out',
  };
  const locMap: Record<
    BackendAttendancePayload['locationStatus'],
    AttendanceRecord['locationStatus']
  > = {
    VERIFIED: 'Verified',
    PERMISSION_DENIED: 'Permission Denied',
    GPS_UNAVAILABLE: 'GPS Unavailable',
    OFFICE_TERMINAL: 'Office Terminal',
  };
  const corrMap: Record<'PENDING' | 'APPROVED' | 'REJECTED', 'Pending' | 'Approved' | 'Rejected'> = {
    PENDING: 'Pending',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
  };

  return {
    id: a.id,
    employeeId: a.employeeId,
    employeeName: a.employeeName,
    branchId: a.branchId ?? '',
    branchName: a.branchName || 'Main Branch',
    date: a.date,
    checkInTime: formatTimeHHMM(a.checkInAt),
    checkOutTime: a.checkOutAt ? formatTimeHHMM(a.checkOutAt) : undefined,
    status: statusMap[a.status] ?? 'Present',
    locationStatus: locMap[a.locationStatus] ?? 'Office Terminal',
    coordinates: a.coordinates ?? undefined,
    checkOutCoordinates: a.checkOutCoordinates ?? undefined,
    correctionRequested:
      a.correctionStatus !== 'NONE' && a.requestedCheckOutAt
        ? {
            reason: a.correctionReason ?? '',
            requestedCheckOut: formatTimeHHMM(a.requestedCheckOutAt),
            approvalStatus:
              corrMap[a.correctionStatus as 'PENDING' | 'APPROVED' | 'REJECTED'] ?? 'Pending',
          }
        : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                                Field Visits                                */
/* -------------------------------------------------------------------------- */

export interface BackendFieldVisitPayload {
  id: string;
  visitCode: string;
  entityType: 'CUSTOMER' | 'LEAD';
  customerId: string | null;
  leadId: string | null;
  targetName: string;
  customerAddress: string | null;
  customerPhone: string | null;
  employeeId: string;
  employeeName: string;
  branchId: string | null;
  purpose: string;
  instructions: string | null;
  plannedDate: string;
  plannedTime: string;
  startLocationName: string | null;
  startedAt: string | null;
  completedAt: string | null;
  startCoordinates: { lat: number; lng: number } | null;
  coordinates: { lat: number; lng: number } | null;
  locationStatus: 'VERIFIED' | 'PERMISSION_DENIED' | 'GPS_UNAVAILABLE' | 'OFFICE_TERMINAL' | null;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'MISSED';
  effectiveStatus: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'MISSED';
  outcome: string | null;
  cancelReason: string | null;
  remarks: string | null;
  followUpRequired: boolean;
  nextFollowUpDate: string | null;
  attachmentName: string | null;
  mapZone: { x?: number; y?: number; label?: string } | null;
  stops: Array<{
    id: string;
    sequenceOrder: number;
    locationName: string;
    taskTitle: string;
    customerId: string | null;
    customerName: string | null;
    departedAt: string | null;
    departureCoordinates: { lat: number; lng: number } | null;
    arrivedAt: string | null;
    arrivalCoordinates: { lat: number; lng: number } | null;
    completedAt: string | null;
    completionCoordinates: { lat: number; lng: number } | null;
    distanceKm: number | null;
    travelMinutes: number | null;
    onSiteMinutes: number | null;
    outcome: string | null;
    remarks: string | null;
    status: 'PENDING' | 'IN_TRANSIT' | 'ARRIVED' | 'COMPLETED';
  }>;
  breaks: Array<{
    id: string;
    label: string;
    startedAt: string;
    endedAt: string | null;
    durationMinutes: number | null;
    coordinates: { lat: number; lng: number } | null;
  }>;
  auditHistory: unknown;
}

export function backendVisitToFrontend(v: BackendFieldVisitPayload): FieldVisitRecord {
  const statusMap: Record<BackendFieldVisitPayload['status'], FieldVisitRecord['status']> = {
    PLANNED: 'Planned',
    IN_PROGRESS: 'In Progress',
    COMPLETED: 'Completed',
    CANCELLED: 'Cancelled',
    MISSED: 'Missed',
  };
  const stopStatusMap: Record<
    BackendFieldVisitPayload['stops'][number]['status'],
    FieldVisitStop['status']
  > = {
    PENDING: 'Pending',
    IN_TRANSIT: 'In Transit',
    ARRIVED: 'Arrived',
    COMPLETED: 'Completed',
  };

  const stops: FieldVisitStop[] = (v.stops ?? []).map((s) => ({
    id: s.id,
    sequence: s.sequenceOrder,
    locationName: s.locationName,
    taskTitle: s.taskTitle,
    customerId: s.customerId ?? undefined,
    customerName: s.customerName ?? undefined,
    departedAt: s.departedAt ? formatTimeHHMM(s.departedAt) : undefined,
    departureCoordinates: s.departureCoordinates ?? undefined,
    arrivedAt: s.arrivedAt ? formatTimeHHMM(s.arrivedAt) : undefined,
    arrivalCoordinates: s.arrivalCoordinates ?? undefined,
    completedAt: s.completedAt ? formatTimeHHMM(s.completedAt) : undefined,
    completionCoordinates: s.completionCoordinates ?? undefined,
    distanceKm: s.distanceKm ?? undefined,
    travelMinutes: s.travelMinutes ?? undefined,
    onSiteMinutes: s.onSiteMinutes ?? undefined,
    outcome: s.outcome ?? undefined,
    remarks: s.remarks ?? undefined,
    status: stopStatusMap[s.status] ?? 'Pending',
  }));

  const breaks: FieldVisitBreak[] = (v.breaks ?? []).map((b) => ({
    id: b.id,
    label: b.label,
    startedAt: formatTimeHHMM(b.startedAt),
    endedAt: b.endedAt ? formatTimeHHMM(b.endedAt) : undefined,
    durationMinutes: b.durationMinutes ?? undefined,
    coordinates: b.coordinates ?? undefined,
  }));

  return {
    id: v.id,
    entityType: v.entityType === 'LEAD' ? 'lead' : 'customer',
    customerId: v.customerId ?? '',
    leadId: v.leadId ?? undefined,
    customerName: v.targetName,
    customerAddress: v.customerAddress ?? undefined,
    customerPhone: v.customerPhone ? formatIndianPhoneDisplay(v.customerPhone) : undefined,
    employeeId: v.employeeId,
    employeeName: v.employeeName,
    branchId: v.branchId ?? '',
    purpose: v.purpose,
    instructions: v.instructions ?? undefined,
    plannedDate: v.plannedDate,
    plannedTime: v.plannedTime,
    startLocationName: v.startLocationName ?? undefined,
    stops,
    breaks,
    startedAt: v.startedAt ? formatTimeHHMM(v.startedAt) : undefined,
    startCoordinates: v.startCoordinates ?? undefined,
    actualTime: v.completedAt ? formatTimeHHMM(v.completedAt) : undefined,
    outcome: v.outcome ?? undefined,
    cancelReason: v.cancelReason ?? undefined,
    remarks: v.remarks ?? '',
    status: statusMap[v.effectiveStatus || v.status] ?? 'Planned',
    mapZone: {
      x: typeof v.mapZone?.x === 'number' ? v.mapZone.x : 50,
      y: typeof v.mapZone?.y === 'number' ? v.mapZone.y : 50,
      label: typeof v.mapZone?.label === 'string' ? v.mapZone.label : v.targetName,
    },
    coordinates: v.coordinates ?? undefined,
    locationStatus:
      v.locationStatus && v.locationStatus !== 'OFFICE_TERMINAL'
        ? v.locationStatus === 'VERIFIED'
          ? 'Verified'
          : v.locationStatus === 'PERMISSION_DENIED'
          ? 'Permission Denied'
          : 'GPS Unavailable'
        : undefined,
    followUpRequired: v.followUpRequired,
    nextFollowUpDate: v.nextFollowUpDate ?? undefined,
    attachmentName: v.attachmentName ?? undefined,
    auditHistory: Array.isArray(v.auditHistory)
      ? (v.auditHistory as FieldVisitRecord['auditHistory'])
      : undefined,
  };
}

/* -------------------------------------------------------------------------- */
/*                                   Leaves                                   */
/* -------------------------------------------------------------------------- */

export interface BackendLeavePayload {
  id: string;
  tenantId: string;
  leaveCode: string;
  employeeId: string;
  employeeName: string;
  designation: string | null;
  branchId: string | null;
  branchName: string | null;
  leaveType: 'CASUAL' | 'SICK' | 'EARNED' | 'EMERGENCY' | 'UNPAID' | 'OTHER';
  customLeaveType: string | null;
  dayMode: 'FULL_DAY' | 'HALF_DAY' | 'FIRST_HALF' | 'SECOND_HALF';
  fromDate: string;
  toDate: string;
  daysCount: number;
  reason: string;
  handoverNote: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewRemarks: string | null;
  createdAt: string;
}

export function backendLeaveToFrontend(l: BackendLeavePayload): LeaveRecord {
  const typeMap: Record<BackendLeavePayload['leaveType'], LeaveType> = {
    CASUAL: 'Casual',
    SICK: 'Sick',
    EARNED: 'Earned',
    EMERGENCY: 'Emergency',
    UNPAID: 'Unpaid',
    OTHER: l.customLeaveType?.trim() || 'Other',
  };
  const dayModeMap: Record<BackendLeavePayload['dayMode'], LeaveDayMode> = {
    FULL_DAY: 'Full Day',
    HALF_DAY: 'First Half',
    FIRST_HALF: 'First Half',
    SECOND_HALF: 'Second Half',
  };
  const statusMap: Record<BackendLeavePayload['status'], LeaveStatus> = {
    PENDING: 'Pending',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    CANCELLED: 'Cancelled',
  };

  return {
    id: l.id,
    tenantId: l.tenantId,
    employeeId: l.employeeId,
    employeeName: l.employeeName,
    branchId: l.branchId ?? undefined,
    leaveType: typeMap[l.leaveType] ?? 'Casual',
    dayMode: dayModeMap[l.dayMode] ?? 'Full Day',
    fromDate: l.fromDate,
    toDate: l.toDate,
    daysCount: l.daysCount,
    reason: l.reason,
    handoverNote: l.handoverNote ?? undefined,
    status: statusMap[l.status] ?? 'Pending',
    appliedAt: toIsoDateOnly(l.createdAt),
    reviewedById: l.reviewedByUserId ?? undefined,
    reviewedByName: l.reviewedByName ?? undefined,
    reviewedAt: l.reviewedAt ? toIsoDateOnly(l.reviewedAt) : undefined,
    reviewRemarks: l.reviewRemarks ?? undefined,
  };
}
