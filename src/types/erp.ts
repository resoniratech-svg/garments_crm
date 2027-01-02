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
  | 'admin_management'
  | 'notifications'
  | 'audit_logs'
  | 'company_settings'
  | 'subscription';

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
  subscriptionStatus: 'Active' | 'Trial' | 'Expiring Soon';
  renewalDate: string;
  seatsUsed: number;
  seatsLimit: number;
  storageUsedGb: number;
  storageLimitGb: number;
  branches: TenantBranch[];
  enabledModules: TenantModuleKey[];
}

export interface UserAccount {
  id: string;
  tenantId: TenantId | null;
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
  roleCategory: RoleCategory;
  roleLabel: string;
  assignedRoles: string[];
  permissions: PermissionProfile;
  delegationCeiling?: DelegationCeiling;
  status: 'active' | 'inactive';
}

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

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  category: 'approval' | 'task' | 'inventory' | 'system' | 'sales';
  targetRoute: string;
  requiredModule?: ModuleKey;
  requiredAction?: PermissionAction;
  recipientId?: string;
}

export interface NotificationPreferences {
  taskAssignments: boolean;
  overdueAlerts: boolean;
  meetingReminders: boolean;
  approvals: boolean;
  lowStock: boolean;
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

export interface TrendPoint {
  period: string;
  revenue: number;
  orders: number;
  quotations: number;
  collections: number;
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

export const DEFAULT_CUSTOMER_CATEGORIES = [
  'Enterprise',
  'Wholesale',
  'Retail Partner',
  'Commercial',
  'Direct',
] as const;

export const DEFAULT_LEAD_SOURCES = [
  'Walk-in',
  'Website',
  'Referral',
  'Trade Show',
  'Cold Call',
  'Social Media',
  'Partner',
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
  category: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state?: string;
  taxId: string;
  assignedEmployeeId: string;
  assignedEmployeeName: string;
  branchId: string;
  warehouseId?: string;
  warehouseName?: string;
  status: 'Active' | 'Inactive';
  tags: string[];
  notes: string;
  createdAt: string;
  additionalContacts?: CustomerContactPerson[];
  convertedFromLeadId?: string;
  convertedFromLeadCode?: string;
  leadSource?: string;
  leadConvertedAt?: string;
  coordinates?: { lat: number; lng: number };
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
  branchId?: string;
  outcome: CallOutcome;
  durationLabel: string;
  remarks: string;
  callDate?: string;
  followUpDate?: string;
  followUpTime?: string;
  followUpEmployeeId?: string;
  followUpEmployeeName?: string;
  followUpNotes?: string;
  reminderSet?: boolean;
  followUpCompleted?: boolean;
  timestamp: string;
  linkedTaskId?: string;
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
  date: string;
  time?: string;
  endTime?: string;
  durationMinutes?: number;
  location?: string;
  priority?: TaskPriority;
  reminderMinutes?: number;
  reminderSet?: boolean;
  attendees?: string[];
  timestamp: string;
  outcome?: string;
  outcomeRemarks?: string;
  linkedTaskId?: string;
  linkedVisitId?: string;
  status?: 'Scheduled' | 'Rescheduled' | 'Pending' | 'Completed' | 'Cancelled';
  completionNotes?: string;
  rescheduleReason?: string;
  cancelReason?: string;
}

export type AttendanceStatus =
  | 'Present'
  | 'Late Arrival'
  | 'Early Check-Out'
  | 'Missed Check-Out'
  | 'Checked Out';

export type AttendanceAddressStatus = 'resolved' | 'unavailable' | 'failed';

export interface AttendanceLocationSnapshot {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  address?: string;
  capturedAt?: string;
  locationStatus: AttendanceRecord['locationStatus'];
  addressStatus: AttendanceAddressStatus;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  branchName: string;
  date: string;
  checkInTime: string;
  checkOutTime?: string;
  checkOutDate?: string;
  checkOutTimestamp?: string;
  checkOutSource?: 'MANUAL' | 'AUTO_MIDNIGHT';
  autoClosedAt?: string;
  status: AttendanceStatus;
  locationStatus: 'Verified' | 'Permission Denied' | 'GPS Unavailable' | 'Office Terminal';
  coordinates?: { lat: number; lng: number };
  checkOutCoordinates?: { lat: number; lng: number };
  accuracyMeters?: number;
  checkInLocation?: AttendanceLocationSnapshot;
  checkOutLocation?: AttendanceLocationSnapshot;
  correctionRequested?: {
    reason: string;
    requestedCheckOut: string;
    approvalStatus: 'Pending' | 'Approved' | 'Rejected';
  };
}

export interface FieldVisitAuditEntry {
  at: string;
  by: string;
  action: string;
  details?: string;
}

export type LocationVerificationStatus =
  | 'VERIFIED'
  | 'LOCATION_MISMATCH'
  | 'LOW_ACCURACY'
  | 'GPS_UNAVAILABLE'
  | 'PENDING_VERIFICATION';

export type TravelSegmentStatus = 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface TravelSegmentRecord {
  id: string;
  tenantId?: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  date: string;
  attendanceId?: string;
  status: TravelSegmentStatus;
  fromVisitId?: string;
  toVisitId?: string;
  fromLabel: string;
  toLabel?: string;
  startCoordinates?: { lat: number; lng: number };
  endCoordinates?: { lat: number; lng: number };
  startAccuracyMeters?: number;
  endAccuracyMeters?: number;
  startedAtTimestamp: string;
  endedAtTimestamp?: string;
  straightLineDistanceKm?: number;
  elapsedDurationMinutes?: number;
  locationStatus?: 'Verified' | 'Permission Denied' | 'GPS Unavailable';
  cancelReason?: string;
}

export interface FieldVisitStop {
  id: string;
  sequence: number;
  locationName: string;
  taskTitle?: string;
  customerId?: string;
  customerName?: string;
  departedAt?: string;
  departedAtTimestamp?: string;
  departureCoordinates?: { lat: number; lng: number };
  departureAccuracyMeters?: number;
  arrivedAt?: string;
  arrivedAtTimestamp?: string;
  arrivalCoordinates?: { lat: number; lng: number };
  arrivalAccuracyMeters?: number;
  completedAt?: string;
  completedAtTimestamp?: string;
  completionCoordinates?: { lat: number; lng: number };
  completionAccuracyMeters?: number;
  distanceKm?: number;
  travelMinutes?: number;
  onSiteMinutes?: number;
  outcome?: string;
  remarks?: string;
  status?: 'Pending' | 'In Transit' | 'Arrived' | 'Completed';
}

export interface FieldVisitBreak {
  id: string;
  label: string;
  startedAt: string;
  startedAtTimestamp?: string;
  endedAt?: string;
  endedAtTimestamp?: string;
  durationMinutes?: number;
  coordinates?: { lat: number; lng: number };
}

export interface FieldVisitRecord {
  id: string;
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
  startLocationName?: string;
  stops?: FieldVisitStop[];
  breaks?: FieldVisitBreak[];
  startedAt?: string;
  startCoordinates?: { lat: number; lng: number };
  startAccuracyMeters?: number;
  startTimestamp?: string;
  actualTime?: string;
  endCoordinates?: { lat: number; lng: number };
  endAccuracyMeters?: number;
  endTimestamp?: string;
  customerStayMinutes?: number;
  locationVerificationStatus?: LocationVerificationStatus;
  distanceFromCustomerMeters?: number;
  attendanceId?: string;
  quotationId?: string;
  quotationNumber?: string;
  salesOrderId?: string;
  salesOrderNumber?: string;
  outcome?: string;
  cancelReason?: string;
  remarks: string;
  status: 'Planned' | 'In Progress' | 'Completed' | 'Cancelled' | 'Missed';
  mapZone: { x: number; y: number; label: string };
  coordinates?: { lat: number; lng: number };
  locationStatus?: 'Verified' | 'Permission Denied' | 'GPS Unavailable';
  followUpRequired?: boolean;
  nextFollowUpDate?: string;
  attachmentName?: string;
  auditHistory?: FieldVisitAuditEntry[];
}

export type TaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Overdue';
export type TaskPriority = 'High' | 'Medium' | 'Low';

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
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
  progressNote?: string;
  completionRemarks?: string;
  reviewStatus: 'Not Reviewed' | 'Verified' | 'Follow-up Requested';
  attachments?: string[];
  reminderSet: boolean;
  updatedAt: string;
}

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
  fromDate: string;
  toDate: string;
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

export type TargetBasis = 'confirmed_orders' | 'invoiced_value' | 'collected_payments';

export interface TenantTargetSettings {
  basis: TargetBasis;
  includeQuotations: boolean;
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
  periodLabel: string;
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
  appliedOrderIds?: string[];
  reversedOrderIds?: string[];
  targetAmount: number;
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
  costPrice: number;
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
  costPrice: number;
  lastUpdated: string;
}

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

export interface OrgStore {
  id: string;
  tenantId?: string;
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

export type QuotationStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired';

export interface QuotationRecord {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  branchId: string;
  storeId?: string;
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
  approvalStatus: 'Not Required' | 'Pending' | 'Approved' | 'Rejected';
  rejectionReason?: string;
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
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  branchId: string;
  storeId?: string;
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
  rejectionReason?: string;
  invoicedId?: string;
  createdAt: string;
}

export type StockMovementType =
  | 'Receipt'
  | 'Issue'
  | 'Transfer Out'
  | 'Transfer In'
  | 'Cycle Count'
  | 'Adjustment'
  | 'Damage / Write-Off';

export interface StockMovementRecord {
  id: string;
  tenantId?: string;
  reference: string;
  timestamp: string;
  date?: string;
  productId: string;
  productName: string;
  variantId?: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  type: StockMovementType;
  previousOnHand?: number;
  quantityDelta: number;
  balanceAfter: number;
  reservedSnapshot?: number;
  availableSnapshot?: number;
  reason: string;
  referenceNumber?: string;
  actorName: string;
  authorizedBy: string;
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
  isPartial: boolean;
  dispatchedBy: string;
  dispatchedAt: string;
}

export type InvoiceStatus = 'Unpaid' | 'Partially Paid' | 'Paid' | 'Overdue';

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  orderId?: string;
  orderNumber?: string;
  customerId: string;
  customerName: string;
  ownerId: string;
  ownerName: string;
  reportingManagerId?: string;
  branchId: string;
  storeId?: string;
  lines?: CommercialLineItem[];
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
