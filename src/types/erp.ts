export type EnvironmentMode = 'platform' | 'tenant';

export type TenantId = string;

export type RoleCategory =
  | 'platform_super_admin'
  | 'company_super_admin'
  | 'company_admin'
  | 'sales_manager'
  | 'field_sales_manager'
  | 'store_manager'
  | 'inventory_manager'
  | 'accounts_manager'
  | 'field_sales_executive'
  | 'store_sales_executive'
  | 'inventory_staff'
  | 'billing_staff'
  | 'custom';

export type TenantModuleKey =
  | 'dashboard'
  | 'employees'
  | 'roles_permissions'
  | 'branches'
  | 'stores'
  | 'warehouses'
  | 'leads'
  | 'customers'
  | 'calls'
  | 'attendance'
  | 'leaves'
  | 'visits'
  | 'tasks'
  | 'calendar'
  | 'sales_targets'
  | 'product_catalogue'
  | 'categories'
  | 'inventory'
  | 'stock_movements'
  | 'transfers'
  | 'qr_barcode'
  | 'quotations'
  | 'sales_orders'
  | 'dispatch'
  | 'invoices'
  | 'payments'
  | 'customer_ledger'
  | 'pos_billing'
  | 'sales_history'
  | 'returns_exchanges'
  | 'daily_closing'
  | 'reports'
  | 'analytics'
  | 'notifications'
  | 'audit_logs'
  | 'company_settings'
  | 'subscription'
  | 'profile_settings';

export type PlatformModuleKey =
  | 'platform_dashboard'
  | 'platform_companies'
  | 'platform_onboarding'
  | 'platform_plans'
  | 'platform_subscriptions'
  | 'platform_usage'
  | 'platform_admins'
  | 'platform_support_access'
  | 'platform_audit_log'
  | 'platform_settings';

export type ModuleKey = TenantModuleKey | PlatformModuleKey;

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'export'
  | 'manage';

export type DataScope =
  | 'own'
  | 'assigned'
  | 'direct_reports'
  | 'branch'
  | 'store'
  | 'warehouse'
  | 'company';

export type SensitiveField =
  | 'costPrice'
  | 'margins'
  | 'profit'
  | 'revenue'
  | 'paymentReports'
  | 'financialExports';

export type SpecialCapability =
  | 'createEmployees'
  | 'deactivateEmployees'
  | 'assignRoles'
  | 'delegatePermissions'
  | 'assignReportingManagers'
  | 'createAssignTasks'
  | 'monitorActivity'
  | 'viewAttendanceVisits'
  | 'approveTransactions'
  | 'viewSalesReports'
  | 'viewFinancialInfo'
  | 'manageCompanySettings';

export interface ModulePermissionGrant {
  actions: PermissionAction[];
  scope: DataScope;
}

export interface PermissionProfile {
  modules: Partial<Record<ModuleKey, ModulePermissionGrant>>;
  sensitiveFields: Record<SensitiveField, boolean>;
  specialCapabilities: Record<SpecialCapability, boolean>;
}

export interface DelegationCeiling {
  maxModules: Partial<Record<ModuleKey, ModulePermissionGrant>>;
  delegatableSensitiveFields: Record<SensitiveField, boolean>;
  delegatableCapabilities: Record<SpecialCapability, boolean>;
  manageableRoleCategories: RoleCategory[];
  allowedBranchIds: string[];
  note: string;
}

export interface TenantTheme {
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentBorder: string;
  accentFg: string;
}

export interface TenantBranch {
  id: string;
  name: string;
  code: string;
  branchType?: string;
  address?: string;
  city: string;
  state?: string;
  postalCode?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  managerId?: string;
  managerName: string;
  employeeCount: number;
  revenueMonthly: number;
  targetMonthly: number;
  status: 'active' | 'inactive' | 'maintenance';
}

export interface TenantConfig {
  id: TenantId;
  code: string;
  name: string;
  legalName: string;
  sectorDescriptor: string;
  logoVariant: 'hex' | 'prism' | 'orbit';
  logoUrl?: string;
  theme: TenantTheme;
  currency: string;
  currencySymbol: string;
  timezone: string;
  dateFormat: string;
  plan: 'Enterprise' | 'Growth' | 'Scale';
  subscriptionPrice?: number;
  billingCycle?: 'Monthly' | 'Annual';
  subscriptionStatus: 'Active' | 'Trial' | 'Expiring Soon';
  renewalDate: string;
  seatsUsed: number;
  seatsLimit: number;
  storageUsedGb: number;
  storageLimitGb: number;
  branches: TenantBranch[];
  enabledModules: TenantModuleKey[];
}

export type SalesWorkingMode = 'IN_HOUSE' | 'FIELD';
export type SalesChannel = 'IN_HOUSE' | 'FIELD' | 'UNATTRIBUTED';

export interface PosPaymentAllocation {
  method: PosPaymentMethod;
  amount: number;
  reference?: string;
}

export interface UserAccount {
  id: string;
  tenantId: TenantId | null; // null = Platform Super Admin
  environment: EnvironmentMode;
  employeeCode: string;
  name: string;
  email: string;
  username: string;
  avatarInitials: string;
  designation: string;
  branchId?: string;
  branchName?: string;
  storeName?: string;
  authorizedWorkingModes?: SalesWorkingMode[];
  defaultWorkingMode?: SalesWorkingMode;
  authorizedStoreIds?: string[];
  defaultStoreId?: string;
  roleCategory: RoleCategory;
  roleLabel: string;
  assignedRoles: string[];
  permissions: PermissionProfile;
  delegationCeiling?: DelegationCeiling;
  status: 'active' | 'inactive';
}

export interface TrendPoint {
  period: string;
  revenue: number;
  orders: number;
  quotations: number;
  collections: number;
}

export interface StockTrendPoint {
  period: string;
  inbound: number;
  outbound: number;
  adjustments: number;
}

export interface ActivityFeedItem {
  id: string;
  title: string;
  detail: string;
  actor: string;
  module: TenantModuleKey;
  timestamp: string;
  status: 'success' | 'warning' | 'info' | 'danger';
  requiresSensitiveFinance?: boolean;
}

export interface ApprovalQueueItem {
  id: string;
  type: 'Quotation' | 'Sales Order' | 'Stock Adjustment' | 'Return' | 'Attendance Correction';
  reference: string;
  subject: string;
  requestedBy: string;
  amount?: number;
  module: TenantModuleKey;
  submittedAt: string;
  priority: 'high' | 'medium' | 'low';
}

export interface EmployeeTaskPreview {
  id: string;
  title: string;
  relatedCustomer?: string;
  assigneeName: string;
  assigneeId: string;
  priority: 'High' | 'Medium' | 'Low';
  dueLabel: string;
  status: 'Pending' | 'In Progress' | 'Completed' | 'Overdue';
}

export interface LowStockPreview {
  sku: string;
  productName: string;
  category: string;
  warehouse: string;
  available: number;
  reorderLevel: number;
  status: 'Critical' | 'Low';
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  category: 'approval' | 'task' | 'inventory' | 'system' | 'sales';
  targetRoute: string;
  requiredModule?: ModuleKey;
}

export interface TenantDashboardData {
  kpis: {
    monthlyRevenue: number;
    revenueDelta: string;
    activeOrders: number;
    ordersPendingApproval: number;
    openQuotations: number;
    quotationConversionRate: string;
    receivablesOutstanding: number;
    overdueInvoicesCount: number;
    activeCustomers: number;
    newCustomersThisMonth: number;
    activeEmployees: number;
    checkedInToday: number;
    lowStockSkus: number;
    stockUnitsOnHand: number;
    stockValuation: number;
    pendingTasksCount: number;
    overdueTasksCount: number;
    posTodaySales: number;
    posTransactionsToday: number;
    pendingDispatches: number;
    myTargetAmount: number;
    myAchievedAmount: number;
    directReportsTargetAmount: number;
    directReportsAchievedAmount: number;
  };
  salesTrend: TrendPoint[];
  stockTrend: StockTrendPoint[];
  recentActivities: ActivityFeedItem[];
  approvalQueue: ApprovalQueueItem[];
  tasksPreview: EmployeeTaskPreview[];
  lowStockItems: LowStockPreview[];
  notifications: NotificationItem[];
  topPerformers: Array<{
    id: string;
    name: string;
    unitLabel: string;
    achieved: number;
    target: number;
    ordersCount: number;
  }>;
  storeTransactions: Array<{
    invoiceNo: string;
    customer: string;
    cashier: string;
    itemsCount: number;
    amount: number;
    method: 'Card' | 'UPI' | 'Cash' | 'Bank Transfer';
    time: string;
    status: 'Paid' | 'Partially Paid' | 'Overdue';
  }>;
}

export interface PlatformCompanyRecord {
  id: string;
  code: string;
  name: string;
  plan: 'Enterprise' | 'Scale' | 'Growth' | 'Starter';
  status: 'Active' | 'Trial' | 'Suspended' | 'Expiring Soon';
  activeUsers: number;
  seatLimit: number;
  storageGb: number;
  mrr: number;
  renewalDate: string;
  region: string;
  registeredAt: string;
}

export interface PlatformAuditItem {
  id: string;
  actor: string;
  action: string;
  targetTenant: string;
  category: 'Onboarding' | 'Subscription' | 'Support Access' | 'Security' | 'Plan Policy';
  timestamp: string;
  outcome: 'Approved' | 'Completed' | 'Flagged';
}

export interface SupportAccessRequest {
  id: string;
  tenantName: string;
  requestedBy: string;
  reason: string;
  approver: string;
  durationMinutes: number;
  status: 'Active' | 'Pending Approval' | 'Expired';
  expiresAt: string;
}

export interface PlatformDashboardData {
  summary: {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    suspendedCompanies: number;
    activeSubscriptions: number;
    expiringSoonSubscriptions: number;
    totalPlatformSeats: number;
    apiRequests24h: string;
    storageAllocatedTb: number;
  };
  planDistribution: Array<{
    plan: string;
    count: number;
    color: string;
  }>;
  usageTrend: Array<{
    month: string;
    activeTenants: number;
    activeUsers: number;
    apiCallsMillions: number;
  }>;
  companies: PlatformCompanyRecord[];
  recentActivity: PlatformAuditItem[];
  supportAccessRequests: SupportAccessRequest[];
}

/* -------------------------------------------------------------------------- */
/*                      Phase 2: Org, Employees & Governance                  */
/* -------------------------------------------------------------------------- */

export interface EmployeeRecord extends UserAccount {
  phone: string;
  password?: string;
  address: string;
  notes?: string;
  reportingManagerId?: string;
  reportingManagerName?: string;
  joiningDate: string;
  employmentStatus: 'Permanent' | 'Contract' | 'Probation';
  invitationStatus: 'Accepted' | 'Pending Invite' | 'Expired' | 'Not Sent';
  invitationSentDate?: string;
  storeId?: string;
  lastActiveAt: string;
}

export interface RoleTemplate {
  id: string;
  name: string;
  category: RoleCategory;
  description: string;
  isSystemTemplate: boolean;
  createdBy: string;
  profile: PermissionProfile;
}

export interface PermissionHistoryEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: string;
  targetName: string;
  category: 'Admin Delegation' | 'Role Template' | 'Employee Permission' | 'Account Status';
  action: string;
  summary: string;
}

/* -------------------------------------------------------------------------- */
/*                 Phase 3: Employee Operations, Locations & CRM              */
/* -------------------------------------------------------------------------- */

export interface OrgStore {
  id: string;
  name: string;
  code: string;
  storeType?: string;
  branchId: string;
  branchName: string;
  managerId?: string;
  managerName: string;
  address: string;
  city?: string;
  state?: string;
  postalCode?: string;
  phone?: string;
  email?: string;
  workingHours: string;
  staffCount: number;
  status: 'active' | 'inactive' | 'maintenance';
}

export interface OrgWarehouse {
  id: string;
  name: string;
  code: string;
  warehouseType?: string;
  branchId: string;
  branchName: string;
  supervisorId?: string;
  supervisorName: string;
  address: string;
  city?: string;
  state?: string;
  postalCode?: string;
  phone?: string;
  email?: string;
  zonesCount: number;
  utilizationPct: number;
  status: 'active' | 'inactive' | 'maintenance';
}

export type CustomerCategory = string;

export const DEFAULT_CUSTOMER_CATEGORIES = [
  'Enterprise',
  'Wholesale',
  'Retail Partner',
  'Commercial',
  'Direct',
] as const;

export const DEFAULT_CUSTOMER_SOURCES = [
  'Walk-in',
  'Referral',
  'Direct Enquiry',
  'Existing Relationship',
  'Other',
] as const;

export interface CustomerContactPerson {
  id: string;
  name: string;
  designation: string;
  phone: string;
  email: string;
  isPrimary?: boolean;
}

export interface CustomerRecord {
  id: string;
  code: string;
  businessName: string;
  contactPerson: string;
  category: CustomerCategory;
  phone: string;
  email: string;
  address: string;
  city: string;
  state?: string;
  taxId: string;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string;
  status: 'Active' | 'Inactive';
  tags: string[];
  notes: string;
  createdAt: string;
  additionalContacts?: CustomerContactPerson[];
  convertedFromLeadId?: string;
  convertedFromLeadCode?: string;
  leadSource?: string;
  leadConvertedAt?: string;
}

export type LeadStatus = 'New' | 'Interested' | 'Qualified' | 'Converted' | 'Lost';

export interface LeadRecord {
  id: string;
  code: string;
  leadName: string;
  companyName?: string;
  mobileNumber: string;
  email?: string;
  leadSource: string;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string;
  status: LeadStatus;
  notes: string;
  createdAt: string;
  convertedCustomerId?: string;
  convertedAt?: string;
  lostReason?: string;
}

export type CallOutcome =
  | 'Connected'
  | 'Not Connected'
  | 'Busy'
  | 'Not Reachable'
  | 'Call Back Required';

export interface CallLogRecord {
  id: string;
  targetType?: 'lead' | 'customer';
  leadId?: string;
  leadName?: string;
  customerId: string;
  customerName: string;
  contactPerson: string;
  phone: string;
  employeeId: string;
  employeeName: string;
  outcome: CallOutcome;
  durationLabel: string;
  remarks: string;
  callDate?: string; // YYYY-MM-DD
  followUpDate?: string;
  followUpTime?: string;
  followUpAssignedEmployeeId?: string;
  followUpAssignedEmployeeName?: string;
  followUpNotes?: string;
  reminderSet?: boolean;
  followUpCompleted?: boolean;
  timestamp: string;
  linkedTaskId?: string;
  linkedFollowUpActivityId?: string;
  userEntered: true;
}

export type CrmActivityType = 'call' | 'follow_up' | 'meeting' | 'visit' | 'note';

export type ScheduleEventType =
  | 'Customer meeting'
  | 'Sales appointment'
  | 'Follow-up'
  | 'Call-back'
  | 'Task deadline'
  | 'Field visit';

export interface CrmActivityRecord {
  id: string;
  type: CrmActivityType;
  eventCategory?: Exclude<ScheduleEventType, 'Task deadline'>;
  targetType?: 'lead' | 'customer';
  leadId?: string;
  leadName?: string;
  customerId: string;
  customerName: string;
  employeeId: string;
  employeeName: string;
  branchId?: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD (used for date filters & derived Overdue follow-ups)
  time?: string; // HH:MM
  endTime?: string; // HH:MM
  durationMinutes?: number;
  location?: string;
  priority?: TaskPriority;
  attendees?: string[];
  timestamp: string;
  outcome?: CallOutcome | string;
  outcomeRemarks?: string;
  rescheduleReason?: string;
  cancelReason?: string;
  durationLabel?: string;
  userEntered?: boolean;
  reminderSet?: boolean;
  reminderMinutes?: number;
  status?: 'Scheduled' | 'Rescheduled' | 'Pending' | 'Completed' | 'Cancelled';
  completedAt?: string;
  completionNotes?: string;
  linkedCallId?: string;
  linkedFollowUpId?: string;
  linkedTaskId?: string;
  linkedVisitId?: string;
  linkedStopId?: string;
  linkedMeetingId?: string;
}

export type AttendanceStatus =
  | 'Present'
  | 'Late Arrival'
  | 'Early Check-Out'
  | 'Missed Check-Out'
  | 'Checked Out';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  branchName: string;
  date: string;
  checkInTime: string;
  checkOutTime?: string;
  status: AttendanceStatus;
  locationStatus: 'Verified' | 'Low Accuracy' | 'Permission Denied' | 'GPS Unavailable' | 'Office Terminal';
  coordinates?: { lat: number; lng: number };
  accuracyMeters?: number;
  capturedAddress?: string;
  checkOutCoordinates?: { lat: number; lng: number };
  checkOutAccuracyMeters?: number;
  checkOutCapturedAddress?: string;
  correctionRequested?: {
    reason: string;
    requestedCheckOut: string;
    approvalStatus: 'Pending' | 'Approved' | 'Rejected';
  };
}

export type JourneyStatus =
  | 'Planned'
  | 'Started'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled'
  | 'Missed';

export type StopDestinationType =
  | 'Customer'
  | 'Lead'
  | 'Supplier'
  | 'Other Business Location';

export type StopExecutionStatus =
  | 'Planned'
  | 'Travel Started'
  | 'Arrived'
  | 'Meeting Started'
  | 'Meeting Completed'
  | 'Unable to Complete'
  | 'Skipped'
  | 'Cancelled'
  | 'Rescheduled'
  // Legacy transitional statuses normalized on load
  | 'Pending'
  | 'In Transit'
  | 'Completed';

export type GpsCaptureStatus =
  | 'Verified'
  | 'Low Accuracy'
  | 'Permission Denied'
  | 'GPS Unavailable';

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  capturedAtIso?: string;
  captureStatus?: GpsCaptureStatus;
  capturedAddress?: string;
}

export interface JourneyEventLog {
  id: string;
  idempotencyKey: string;
  tenantId: string;
  journeyId: string;
  stopId?: string;
  employeeId: string;
  eventType:
    | 'journey_planned'
    | 'journey_started'
    | 'journey_completed'
    | 'journey_cancelled'
    | 'stop_reordered'
    | 'stop_rescheduled'
    | 'travel_started'
    | 'stop_arrived'
    | 'meeting_started'
    | 'meeting_completed'
    | 'stop_exception'
    | 'break_started'
    | 'break_ended';
  occurredAtIso: string;
  occurredTimeLocal: string;
  actorName: string;
  gps?: GeoPoint;
  gpsStatus: GpsCaptureStatus | 'Not Required';
  details?: string;
}

export interface FieldVisitAuditEntry {
  at: string;
  by: string;
  action: string;
  details?: string;
}

export interface FieldVisitStop {
  id: string;
  journeyId?: string;
  tenantId?: string;
  sequence: number;
  destinationType?: StopDestinationType;
  locationName: string;
  destinationName?: string;
  address?: string;
  alternateAddressUsed?: boolean;
  contactPerson?: string;
  phone?: string;
  purpose?: string;
  plannedDate?: string;
  plannedArrivalTime?: string;
  estimatedMeetingMinutes?: number;
  instructions?: string;
  taskTitle?: string;
  customerId?: string;
  leadId?: string;
  customerName?: string;
  departedAt?: string;
  departedAtIso?: string;
  departureCoordinates?: { lat: number; lng: number };
  departureGps?: GeoPoint;
  departureGpsStatus?: GpsCaptureStatus;
  arrivedAt?: string;
  arrivedAtIso?: string;
  arrivalCoordinates?: { lat: number; lng: number };
  arrivalGps?: GeoPoint;
  arrivalGpsStatus?: GpsCaptureStatus;
  meetingStartedAt?: string;
  meetingStartedAtIso?: string;
  meetingEndedAt?: string;
  meetingEndedAtIso?: string;
  completedAt?: string;
  completionCoordinates?: { lat: number; lng: number };
  meetingCompletionGps?: GeoPoint;
  meetingCompletionGpsStatus?: GpsCaptureStatus;
  distanceKm?: number;
  travelMinutes?: number;
  meetingMinutes?: number;
  onSiteMinutes?: number;
  isDelayed?: boolean;
  delayMinutes?: number;
  delayReason?: string;
  exceptionReason?: string;
  outcome?: string;
  outcomeRemarks?: string;
  remarks?: string;
  followUpRequired?: boolean;
  nextFollowUpDate?: string;
  reorderHistory?: Array<{ at: string; by: string; fromSeq: number; toSeq: number }>;
  rescheduleHistory?: Array<{ at: string; by: string; from: string; to: string; reason?: string }>;
  status: StopExecutionStatus;
}

export interface FieldVisitBreak {
  id: string;
  journeyId?: string;
  label: string;
  reason?: string;
  startedAt: string;
  startedAtIso?: string;
  endedAt?: string;
  endedAtIso?: string;
  durationMinutes?: number;
  coordinates?: { lat: number; lng: number };
  startGps?: GeoPoint;
  endGps?: GeoPoint;
}

export interface FieldVisitRecord {
  id: string;
  tenantId?: string;
  recordKind?: 'journey' | 'single_visit';
  entityType?: 'customer' | 'lead';
  customerId: string;
  leadId?: string;
  customerName: string;
  customerAddress?: string;
  customerPhone?: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  purpose: string;
  instructions?: string;
  plannedDate: string;
  plannedTime: string;
  plannedDepartureTime?: string;
  startLocationName?: string;
  stops?: FieldVisitStop[];
  breaks?: FieldVisitBreak[];
  startedAt?: string;
  startedAtIso?: string;
  startCoordinates?: { lat: number; lng: number };
  startGps?: GeoPoint;
  startGpsStatus?: GpsCaptureStatus;
  actualTime?: string;
  completedAt?: string;
  completedAtIso?: string;
  endGps?: GeoPoint;
  endGpsStatus?: GpsCaptureStatus;
  outcome?: string;
  cancelReason?: string;
  remarks: string;
  status: JourneyStatus;
  mapZone: { x: number; y: number; label: string };
  coordinates?: { lat: number; lng: number };
  locationStatus?: GpsCaptureStatus;
  followUpRequired?: boolean;
  nextFollowUpDate?: string;
  attachmentName?: string;
  auditHistory?: FieldVisitAuditEntry[];
  eventLogs?: JourneyEventLog[];
  processedEventKeys?: string[];
}

export type TaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Overdue';
export type TaskPriority = 'High' | 'Medium' | 'Low';

export interface TeamRecord {
  id: string;
  name: string;
  description?: string;
  leadId?: string;
  leadName?: string;
  memberIds: string[];
  branchId?: string;
  createdBy: string;
  createdAt: string;
  status: 'Active' | 'Inactive';
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string; // YYYY-MM-DD
  dueTime: string;
  assigneeType: 'employee' | 'direct_reports';
  assigneeId: string;
  assigneeName: string;
  teamId?: string;
  teamName?: string;
  createdById: string;
  createdByName: string;
  branchId: string;
  customerId?: string;
  customerName?: string;
  attachments: string[];
  progressNote?: string;
  completionRemarks?: string;
  reviewStatus: 'Not Reviewed' | 'Verified' | 'Follow-up Requested';
  reminderSet: boolean;
  updatedAt: string;
}

export interface CalendarMeetingRecord {
  id: string;
  title: string;
  meetingKind?: 'Customer meeting' | 'Sales appointment';
  date: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  customerId?: string;
  customerName?: string;
  ownerId: string;
  ownerName: string;
  attendees: string[];
  location: string;
  agenda: string;
  reminderMinutes: number;
  status: 'Scheduled' | 'Completed' | 'Rescheduled' | 'Cancelled';
  outcome?: string;
  outcomeRemarks?: string;
  rescheduleReason?: string;
  cancelReason?: string;
  linkedTaskId?: string;
}

export interface NotificationPreferences {
  taskAssignments: boolean;
  overdueAlerts: boolean;
  meetingReminders: boolean;
  approvals: boolean;
  lowStock: boolean;
}

/* -------------------------------------------------------------------------- */
/*                     Phase 4: Targets, Catalogue & QR                       */
/* -------------------------------------------------------------------------- */

export type TargetBasis = 'confirmed_orders' | 'invoiced_value' | 'collected_payments';

export interface TenantTargetSettings {
  basis: TargetBasis;
  includeQuotations: boolean; // False by default
}

export type SalesTargetStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected' | 'Closed';

export interface SalesTargetAuditEntry {
  at: string;
  by: string;
  action: string;
  status?: SalesTargetStatus;
  effectiveFrom?: string;
  effectiveTo?: string;
  previousAmount?: number;
  newAmount?: number;
  previousOwnerId?: string;
  newOwnerId?: string;
  reason?: string;
}

export interface SalesTargetRecord {
  id: string;
  entityType: 'employee' | 'direct_reports' | 'store';
  entityId: string;
  entityName: string;
  periodType: 'Daily' | 'Monthly' | 'Yearly';
  periodLabel: string; // e.g. '2026-12', '2026-12-10', or '2026'
  branchId: string;
  storeId?: string;
  reportingManagerId?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  status?: SalesTargetStatus;
  createdById?: string;
  lastModifiedById?: string;
  approvedBy?: string;
  approvedAt?: string;
  validationNote?: string;
  appliedEventKeys?: string[];
  auditHistory?: SalesTargetAuditEntry[];
  targetAmount: number;
  // Separate raw achievement pools so switching target basis updates numbers live
  confirmedOrdersValue: number;
  invoicedValue: number;
  collectedPaymentsValue: number;
  quotationsValue: number;
  history: Array<{
    date: string;
    note: string;
    deltaAmount: number;
  }>;
}

export type ProductAttributeType = 'dropdown' | 'text' | 'number';

export interface ProductAttributeDef {
  id: string;
  categoryId: string;
  name: string;
  type: ProductAttributeType;
  options: string[];
  required: boolean;
  active: boolean;
}

export interface ProductCategory {
  id: string;
  code: string;
  name: string;
  parentId?: string;
  description: string;
  status: 'Active' | 'Inactive' | 'Archived';
}

export interface ProductVariant {
  id: string;
  sku: string;
  barcodeValue: string;
  qrCodeValue: string;
  colour?: string;
  size?: string;
  mrp?: number;
  attributes: Record<string, string>;
  sellingPrice: number;
  costPrice: number; // Strictly gated by canSeeSensitive('costPrice')
  stockOnHand: number;
  status: 'Active' | 'Inactive';
}

export interface ProductRecord {
  id: string;
  code: string;
  name: string;
  imageUrl?: string;
  description: string;
  categoryId: string;
  categoryName: string;
  brand: string;
  supplier: string;
  unit: string;
  taxPercent: number;
  status: 'Active' | 'Inactive' | 'Draft' | 'Discontinued';
  attributes?: Record<string, string>;
  variants: ProductVariant[];
}

export interface LabelHistoryRecord {
  id: string;
  timestamp: string;
  sku: string;
  productName: string;
  action: 'Generated' | 'PNG' | 'SVG' | 'PDF Sheet' | 'Print' | 'Regenerated';
  template: string;
  copies: number;
  userName: string;
}

/* -------------------------------------------------------------------------- */
/*                     Phase 5: Inventory & Transfers                         */
/* -------------------------------------------------------------------------- */

export interface StockBalanceRecord {
  id: string;
  productId: string;
  productCode?: string;
  productName: string;
  variantId: string;
  sku: string;
  colour?: string;
  size?: string;
  attributesLabel: string;
  unit: string;
  warehouseId: string;
  warehouseName: string;
  onHand: number;
  reserved: number;
  damaged: number;
  reorderLevel: number;
  costPrice: number; // Strictly gated by canSeeSensitive('costPrice')
  lastUpdated: string;
}

export interface ReorderFulfilmentEntry {
  id: string;
  fulfilledQty: number;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  fulfilledById: string;
  fulfilledByName: string;
  fulfilledAt: string;
  warehouseMovementId: string;
  storeMovementId: string;
  notes?: string;
}

export interface ReorderRequestRecord {
  id: string;
  reorderNumber: string;
  tenantId: string;
  storeId: string;
  storeName: string;
  locationType?: 'Store' | 'Warehouse';
  balanceId: string;
  productId: string;
  variantId: string;
  sku: string;
  productName: string;
  attributesLabel?: string;
  availableAtRequest: number;
  reorderLevel: number;
  requestedQty: number;
  fulfilledQty: number;
  remainingQty: number;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  remarks?: string;
  fulfilmentHistory: ReorderFulfilmentEntry[];
  // Legacy read-only reference for pre-migration records (never triggers transfers)
  legacyLinkedTransferId?: string;
  migratedFromLegacy?: boolean;
}

export type StockMovementType =
  | 'Receipt'
  | 'Issue'
  | 'Transfer Out'
  | 'Transfer In'
  | 'Cycle Count'
  | 'Adjustment'
  | 'Damage / Write-Off';

export type MovementApprovalStatus =
  | 'Approved'
  | 'Pending Approval'
  | 'Rejected'
  | 'Not Required';

export type MovementPostedStatus = 'Draft' | 'Unposted' | 'Posted' | 'Reversed';

export interface MovementAuditEntry {
  timestamp: string;
  actor: string;
  action: string;
  summary: string;
}

export interface StockMovementRecord {
  id: string;
  reference: string;
  timestamp: string;
  date?: string;
  productId: string;
  productName: string;
  variantId?: string;
  sku: string;
  colour?: string;
  size?: string;
  warehouseId: string;
  warehouseName: string;
  type: StockMovementType;
  previousOnHand?: number;
  quantityDelta: number;
  balanceAfter: number;
  damagedDelta?: number;
  reservedSnapshot?: number;
  availableSnapshot?: number;
  reason: string;
  referenceNumber?: string;
  reorderId?: string;
  fulfilmentTransactionId?: string;
  remarks?: string;
  issueToType?: 'Store' | 'Branch' | 'Department' | 'Employee' | 'Other';
  issueToTarget?: string;
  adjustmentDirection?: 'Increase' | 'Decrease';
  actorName: string;
  authorizedBy: string;
  approvedBy?: string;
  approvalStatus?: MovementApprovalStatus;
  postedStatus?: MovementPostedStatus;
  auditHistory?: MovementAuditEntry[];
}

export type TransferStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Dispatched'
  | 'In Transit'
  | 'Partially Received'
  | 'Received'
  | 'Completed'
  | 'Cancelled';

export interface StockTransferItem {
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  colour?: string;
  size?: string;
  quantity: number;
  receivedQuantity?: number;
}

export type DispatchMode = 'Own Fleet' | 'Courier / Parcel' | 'Transport / Lorry' | 'Other';

export interface TransportDetails {
  dispatchMode?: DispatchMode;
  customDispatchMode?: string;
  carrierName?: string;
  trackingOrVehicleRef?: string;
  driverName?: string;
  driverPhone?: string;
  driverContact?: string;
  dispatchNotes?: string;
}

export interface StockTransferRecord {
  id: string;
  transferNumber: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  destWarehouseId: string;
  destWarehouseName: string;
  items: StockTransferItem[];
  status: TransferStatus;
  requiresApproval: boolean;
  reason?: string;
  transferDate?: string;
  expectedArrivalDate?: string;
  carrierRef?: string;
  transport?: TransportDetails;
  receiptRemarks?: string;
  requestedBy: string;
  approvedBy?: string;
  dispatchedBy?: string;
  receivedBy?: string;
  confirmedBy?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/*                     Phase 6: Sales, Billing & Ledger                       */
/* -------------------------------------------------------------------------- */

export interface CommercialLineItem {
  id: string;
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  taxPct: number;
  dispatchedQty?: number;
}

export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired';

export interface QuotationRecord {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName: string;
  customerAddress?: string;
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  storeId?: string;
  salesChannel?: SalesChannel;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  lines: CommercialLineItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  quoteDate?: string;
  validUntil: string;
  deliveryTimeline?: string;
  terms: string;
  notes: string;
  status: QuotationStatus;
  approvalRequired: boolean;
  approvalStatus: 'Not Required' | 'Pending' | 'Approved';
  convertedOrderId?: string;
  createdAt: string;
}

export type SalesOrderStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Confirmed'
  | 'Processing'
  | 'Ready for Dispatch'
  | 'Dispatched'
  | 'Completed'
  | 'Cancelled';

export interface SalesOrderRecord {
  id: string;
  orderNumber: string;
  source: 'Quotation' | 'Direct';
  quotationId?: string;
  quotationNumber?: string;
  customerId: string;
  customerName: string;
  customerAddress?: string;
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  storeId?: string;
  salesChannel?: SalesChannel;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  lines: CommercialLineItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paymentTerms: string;
  deliveryDate: string;
  confirmedDate?: string;
  status: SalesOrderStatus;
  stockReserved: boolean;
  invoicedId?: string;
  createdAt: string;
}

export interface DispatchRecord {
  id: string;
  dispatchNumber: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  items: Array<{
    variantId: string;
    sku: string;
    productName: string;
    dispatchedQty: number;
  }>;
  deliveryReference: string;
  carrier: string;
  transport?: TransportDetails;
  isPartial: boolean;
  dispatchedBy: string;
  dispatchedAt: string;
  deliveryStatus?: 'Dispatched' | 'Delivered';
  deliveredAt?: string;
  podRemarks?: string;
}

export type InvoiceStatus = 'Unpaid' | 'Partially Paid' | 'Paid' | 'Overdue';

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  orderId?: string;
  orderNumber?: string;
  customerId: string;
  customerName: string;
  customerAddress?: string;
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  storeId?: string;
  salesChannel?: SalesChannel;
  branchId: string;
  lines: CommercialLineItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidAmount: number;
  outstandingAmount: number;
  issueDate: string;
  dueDate: string;
  terms: string;
  status: InvoiceStatus;
}

export interface PaymentAllocation {
  invoiceId: string;
  invoiceNumber: string;
  allocatedAmount: number;
}

export interface PaymentRecord {
  id: string;
  paymentNumber: string;
  customerId: string;
  customerName: string;
  amount: number;
  date: string;
  method: 'Bank Transfer' | 'Card' | 'UPI' | 'Cash' | 'Cheque';
  reference: string;
  notes: string;
  allocations: PaymentAllocation[];
  recordedBy: string;
  ownerId?: string;
  reportingManagerId?: string;
  storeId?: string;
  isRefund?: boolean;
}

export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  customerName: string;
  date: string;
  type: 'Invoice' | 'Payment' | 'Credit Note' | 'Adjustment';
  reference: string;
  debit: number;
  credit: number;
  notes: string;
}

/* -------------------------------------------------------------------------- */
/*                     Phase 7: Store Operations & POS                        */
/* -------------------------------------------------------------------------- */

export type PosPaymentMethod = 'Card' | 'UPI' | 'Cash' | 'Store Credit' | 'Bank Transfer';

export interface PosSaleRecord {
  id: string;
  billNumber: string;
  storeId: string;
  storeName: string;
  salesChannel?: SalesChannel;
  cashierId: string;
  cashierName: string;
  reportingManagerId?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  lines: CommercialLineItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  storeCreditApplied: number;
  grandTotal: number;
  paidAmount?: number;
  balanceDue?: number;
  paymentStatus?: 'Paid' | 'Partial';
  paymentMethod: PosPaymentMethod;
  paymentBreakdown?: PosPaymentAllocation[];
  timestamp: string;
  date: string;
  status: 'Completed' | 'Partially Returned' | 'Returned' | 'Draft';
}

export type ReturnResolution = 'Refund' | 'Store Credit' | 'Exchange';
export type ReturnStatus =
  | 'Pending Inspection'
  | 'Inspected - Accepted'
  | 'Inspected - Damaged'
  | 'Approved & Settled'
  | 'Rejected';

export interface ReturnExchangeRecord {
  id: string;
  returnNumber: string;
  sourceBillNumber: string;
  sourceSaleId?: string;
  storeId?: string;
  salesChannel?: SalesChannel;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  variantId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
  lines?: Array<{
    id: string;
    storeSaleLineId?: string | null;
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    refundAmount: number;
  }>;
  exchanges?: Array<{
    id: string;
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
  reason: string;
  resolution: ReturnResolution;
  exchangeVariantId?: string;
  exchangeSku?: string;
  exchangeProductName?: string;
  exchangeReason?: string;
  inspectionOutcome?: 'Accepted for Restock' | 'Damaged / Non-Sellable' | 'Rejected';
  inspectionNotes?: string;
  inspectedBy?: string;
  approvedBy?: string;
  creditNoteNumber?: string;
  stockRestored: boolean;
  status: ReturnStatus;
  createdAt: string;
  approvedDate?: string;
}

export interface CreditNoteRecord {
  id: string;
  creditNoteNumber: string;
  returnNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  amount: number;
  resolution: ReturnResolution;
  issuedAt: string;
  issuedBy: string;
}

export interface DailyClosingRecord {
  id: string;
  closingNumber: string;
  storeId: string;
  storeName: string;
  date: string;
  cashierName: string;
  transactionsCount: number;
  cashTotal: number;
  cardTotal: number;
  upiTotal: number;
  otherTotal: number;
  grossSales: number;
  refundsTotal: number;
  openingFloat: number;
  expectedCash: number;
  countedCash: number;
  variance: number;
  notes: string;
  status: 'Submitted' | 'Approved';
  closedAt: string;
}

/* -------------------------------------------------------------------------- */
/*                  Phase 8: Audit, Settings & Platform Admin                 */
/* -------------------------------------------------------------------------- */

export interface TenantAuditLogEntry {
  id: string;
  timestamp: string;
  userName: string;
  userRole: string;
  action: string;
  module: string;
  recordRef: string;
  outcome: 'Success' | 'Blocked' | 'Approved' | 'Exported';
  changeSummary: string;
}

export interface TenantExtendedSettings {
  taxLabel: string;
  defaultTaxRate: number;
  workingHours: string;
  quotePrefix: string;
  orderPrefix: string;
  invoicePrefix: string;
  paymentPrefix: string;
  invoiceFooterNote: string;
  quoteApprovalDiscountThreshold: number;
  transferRequiresApproval: boolean;
  sessionTimeoutMinutes: number;
  requireMfaForAdmins: boolean;
  attendanceConsentNotice: boolean;
}

export interface PlatformPlanDef {
  id: 'Starter' | 'Growth' | 'Scale' | 'Enterprise';
  seatLimit: number;
  storageLimitGb: number;
  monthlyFeePlaceholder: string;
  highlights: string[];
  includesMultiBranch: boolean;
  includesAdvancedAnalytics: boolean;
}

export interface PlatformAdminUser {
  id: string;
  name: string;
  email: string;
  role: 'Platform Super Admin' | 'Platform Operations' | 'Billing Operator';
  status: 'Active' | 'Inactive';
  lastLogin: string;
}

/* -------------------------------------------------------------------------- */
/*                     Leave Management                                       */
/* -------------------------------------------------------------------------- */

export type LeaveType = 'Casual' | 'Sick' | 'Earned' | 'Unpaid' | 'Other' | (string & {});
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
export type LeaveDayMode = 'Full Day' | 'First Half' | 'Second Half';

export interface LeaveRecord {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeName: string;
  reportingManagerId?: string;
  branchId?: string;
  leaveType: LeaveType;
  dayMode: LeaveDayMode;
  fromDate: string; // YYYY-MM-DD
  toDate: string;   // YYYY-MM-DD
  daysCount: number;
  reason: string;
  handoverNote?: string;
  status: LeaveStatus;
  appliedAt: string;
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewRemarks?: string;
  rescheduledTaskIds?: string[];
}

export interface LeaveBalanceRecord {
  casualTotal: number;
  casualUsed: number;
  sickTotal: number;
  sickUsed: number;
  earnedTotal: number;
  earnedUsed: number;
}








