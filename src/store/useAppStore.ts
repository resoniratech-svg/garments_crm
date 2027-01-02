import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  createReorderRequestPure,
  fulfilReorderRequestPure,
  migrateLegacyReorderRecord,
} from './reorderHelpers';
import {
  getTodayIsoDate,
  hasSalesExecutiveCheckedInToday,
  isShiftRestrictedExecutiveRole,
} from '@/utils/gps';
import {
  AttendanceRecord,
  CalendarMeetingRecord,
  CallLogRecord,
  CommercialLineItem,
  CreditNoteRecord,
  CrmActivityRecord,
  CustomerLedgerEntry,
  CustomerRecord,
  DailyClosingRecord,
  DelegationCeiling,
  DispatchRecord,
  EmployeeRecord,
  EnvironmentMode,
  FieldVisitRecord,
  InvoiceRecord,
  LeadRecord,
  LeadStatus,
  LeaveBalanceRecord,
  LeaveDayMode,
  LeaveRecord,
  LeaveType,
  NotificationItem,
  NotificationPreferences,
  OrgStore,
  OrgWarehouse,
  PaymentAllocation,
  PaymentRecord,
  PermissionHistoryEntry,
  PermissionProfile,
  PlatformAdminUser,
  PlatformAuditItem,
  PlatformCompanyRecord,
  PlatformPlanDef,
  PosPaymentAllocation,
  PosPaymentMethod,
  PosSaleRecord,
  ProductAttributeDef,
  ProductCategory,
  ProductRecord,
  LabelHistoryRecord,
  QuotationRecord,
  QuotationStatus,
  ReorderFulfilmentEntry,
  ReorderRequestRecord,
  ReturnExchangeRecord,
  ReturnResolution,
  RoleCategory,
  RoleTemplate,
  SalesChannel,
  SalesOrderRecord,
  SalesTargetRecord,
  SalesWorkingMode,
  ScheduleEventType,
  StockBalanceRecord,
  StockMovementRecord,
  StockMovementType,
  StockTransferItem,
  StockTransferRecord,
  SupportAccessRequest,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TeamRecord,
  TenantAuditLogEntry,
  TenantBranch,
  TenantConfig,
  TenantDashboardData,
  TenantModuleKey,
  TenantExtendedSettings,
  TenantId,
  TenantTargetSettings,
  TransferStatus,
  UserAccount,
} from '@/types/erp';
import {
  INITIAL_PLATFORM_ADMINS,
  INITIAL_PLATFORM_PLANS,
  PLATFORM_DASHBOARD_DATA,
} from '@/data/platformData';
import {
  createDefaultAuditSettingsForTenant,
  INITIAL_TENANT_AUDIT_LOGS,
  INITIAL_TENANT_EXTENDED_SETTINGS,
} from '@/data/auditSettingsData';
import {
  computeDocumentTotals,
  createDefaultSalesBillingForTenant,
  INITIAL_DISPATCHES,
  INITIAL_INVOICES,
  INITIAL_LEDGER_ENTRIES,
  INITIAL_PAYMENTS,
  INITIAL_QUOTATIONS,
  INITIAL_SALES_ORDERS,
} from '@/data/salesBillingData';
import {
  createDefaultStoreOpsForTenant,
  INITIAL_CREDIT_NOTES,
  INITIAL_DAILY_CLOSINGS,
  INITIAL_POS_SALES,
  INITIAL_RETURNS,
  INITIAL_STORE_CREDITS,
} from '@/data/storeOpsData';
import {
  computeAvailableStock,
  createDefaultInventoryForTenant,
  INITIAL_STOCK_BALANCES,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_STOCK_TRANSFERS,
} from '@/data/inventoryData';
import {
  applyTargetTransactionDelta,
  createDefaultCatalogueTargetsForTenant,
  INITIAL_ATTRIBUTES,
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_SALES_TARGETS,
  INITIAL_TARGET_SETTINGS,
} from '@/data/catalogueTargetsData';
import { getTenantTodayDate } from '@/utils/date';
import {
  addMinutesToTime,
  CRM_TODAY_DATE,
  createDefaultCrmOpsForTenant,
  DEFAULT_NOTIFICATION_PREFS,
  INITIAL_ACTIVITIES,
  INITIAL_ATTENDANCE,
  INITIAL_CALLS,
  INITIAL_CUSTOMERS,
  INITIAL_LEADS,
  INITIAL_MEETINGS,
  INITIAL_STORES,
  INITIAL_TASKS,
  INITIAL_VISITS,
  INITIAL_WAREHOUSES,
} from '@/data/crmOpsData';
import { ALL_TENANT_MODULES, TENANT_CONFIGS } from '@/data/tenants';
import { TENANT_DASHBOARD_DATA } from '@/data/tenantDatasets';
import { buildCompanySuperAdminProfile, PLATFORM_SUPER_ADMIN } from '@/data/users';
import {
  ApiError,
  apiRequest,
  clearStoredTokens,
  fetchAuthorizedAssetBlobUrl,
  getStoredTokens,
  saveStoredTokens,
  setOnShiftGateError,
} from '@/services/apiClient';
import {
  type BackendAttendancePayload,
  backendAttendanceToFrontend,
} from '@/services/crmMapper';
import {
  type BackendPlatformAdminPayload,
  type BackendTenantAuthPayload,
  mapBackendPlatformAdminToUser,
  mapBackendTenantPayload,
} from '@/services/authHydration';
import {
  type BackendBranchPayload,
  type BackendStorePayload,
  type BackendUserPayload,
  type UsersListResponse,
  backendBranchToTenantBranch,
  backendStoreToOrgStore,
  backendUserToEmployeeRecord,
  unwrapUsersList,
} from '@/services/rbacMapper';
import {
  buildStandardRoleTemplates,
  INITIAL_EMPLOYEES,
  INITIAL_PERMISSION_HISTORY,
} from '@/data/orgData';
import { clampProfileToCeiling, hasSpecialCapability } from '@/services/permissions';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface OnboardTenantPayload {
  name: string;
  legalName: string;
  code: string;
  sectorDescriptor: string;
  region: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  dateFormat: string;
  logoVariant: TenantConfig['logoVariant'];
  theme: TenantConfig['theme'];
  plan: 'Enterprise' | 'Scale' | 'Growth' | 'Starter';
  seatsLimit: number;
  storageLimitGb: number;
  hqBranchName: string;
  hqCity: string;
  superAdminName: string;
  superAdminEmail: string;
  superAdminUsername: string;
  superAdminCode: string;
  superAdminPassword?: string;
  enabledModules?: TenantModuleKey[];
  subscriptionPrice?: number;
  billingCycle?: 'Monthly' | 'Annual';
}

interface AppState {
  currentUser: UserAccount | null;
  authBooting: boolean;
  activeTenantId: TenantId;
  environment: EnvironmentMode;
  activeWorkingMode: SalesWorkingMode | null;
  activeStoreId: string | null;
  lastUsedSalesPrefs: Record<string, { mode?: SalesWorkingMode; storeId?: string }>;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  commandSearchOpen: boolean;
  notificationsDrawerOpen: boolean;
  shiftGateModal: {
    open: boolean;
    mode: 'CHECK_IN_REQUIRED' | 'SHIFT_CHECKED_OUT';
    message: string;
  } | null;
  toasts: ToastMessage[];

  // Reactive Tenant & Platform State
  tenants: Record<string, TenantConfig>;
  tenantDatasets: Record<string, TenantDashboardData>;
  tenantEmployees: Record<string, EmployeeRecord[]>;
  tenantTeams: Record<string, TeamRecord[]>;
  tenantRoleTemplates: Record<string, RoleTemplate[]>;
  tenantPermissionHistory: Record<string, PermissionHistoryEntry[]>;
  tenantNotifications: Record<string, NotificationItem[]>;
  tenantNotificationPrefs: Record<string, NotificationPreferences>;
  resolvedApprovalIds: Record<string, string[]>;

  // Phase 3 Tenant-Keyed State
  tenantStores: Record<string, OrgStore[]>;
  tenantWarehouses: Record<string, OrgWarehouse[]>;
  tenantLeads: Record<string, LeadRecord[]>;
  tenantCustomers: Record<string, CustomerRecord[]>;
  tenantCalls: Record<string, CallLogRecord[]>;
  activities: Record<string, CrmActivityRecord[]>;
  tenantAttendance: Record<string, AttendanceRecord[]>;
  tenantLeaves: Record<string, LeaveRecord[]>;
  tenantLeaveBalances: Record<string, Record<string, LeaveBalanceRecord>>;
  tenantVisits: Record<string, FieldVisitRecord[]>;
  tenantTasks: Record<string, TaskRecord[]>;
  tenantMeetings: Record<string, CalendarMeetingRecord[]>;

  // Phase 4 Tenant-Keyed State
  tenantTargetSettings: Record<string, TenantTargetSettings>;
  tenantTargets: Record<string, SalesTargetRecord[]>;
  tenantAttributes: Record<string, ProductAttributeDef[]>;
  tenantCategories: Record<string, ProductCategory[]>;
  tenantProducts: Record<string, ProductRecord[]>;
  tenantLabelHistory: Record<string, LabelHistoryRecord[]>;

  // Phase 5 Tenant-Keyed Inventory State
  tenantStockBalances: Record<string, StockBalanceRecord[]>;
  tenantStockMovements: Record<string, StockMovementRecord[]>;
  tenantStockTransfers: Record<string, StockTransferRecord[]>;
  tenantReorderRequests: Record<string, ReorderRequestRecord[]>;

  // Phase 6 Tenant-Keyed Sales & Billing State
  tenantQuotations: Record<string, QuotationRecord[]>;
  tenantSalesOrders: Record<string, SalesOrderRecord[]>;
  tenantDispatches: Record<string, DispatchRecord[]>;
  tenantInvoices: Record<string, InvoiceRecord[]>;
  tenantPayments: Record<string, PaymentRecord[]>;
  tenantLedgerEntries: Record<string, CustomerLedgerEntry[]>;

  // Phase 7 Tenant-Keyed Store Operations State
  tenantPosSales: Record<string, PosSaleRecord[]>;
  tenantReturns: Record<string, ReturnExchangeRecord[]>;
  tenantCreditNotes: Record<string, CreditNoteRecord[]>;
  tenantStoreCredits: Record<string, Record<string, number>>;
  tenantDailyClosings: Record<string, DailyClosingRecord[]>;

  // Phase 8 Tenant & Platform State
  tenantAuditLogs: Record<string, TenantAuditLogEntry[]>;
  tenantExtendedSettings: Record<string, TenantExtendedSettings>;

  platformCompanies: PlatformCompanyRecord[];
  platformAuditLog: PlatformAuditItem[];
  platformPlans: PlatformPlanDef[];
  platformAdmins: PlatformAdminUser[];
  platformSupportRequests: SupportAccessRequest[];
  platformSettings: {
    defaultTrialDays: number;
    maxSupportMinutes: number;
    enforceMfa: boolean;
    defaultRegion: string;
  };

  // Session & Navigation Actions
  loginWithBackend: (params: {
    identifier: string;
    password: string;
    tenantSlug?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    requiresTenantSelection?: boolean;
    tenants?: Array<{ id: string; slug: string; displayName: string }>;
  }>;
  hydrateAuthSession: () => Promise<void>;
  loginAsDemoRole: (role: RoleCategory, tenantId?: TenantId, specificUserId?: string) => void;
  loginAsEmployee: (employeeId: string, tenantId?: TenantId) => void;
  loginWithCredentials: (params: {
    tenantCodeOrId: string;
    identifier: string;
    password: string;
  }) => { ok: boolean; error?: string };
  switchTenantDemo: (tenantId: TenantId) => void;
  setWorkingMode: (mode: SalesWorkingMode, storeId?: string | null) => { ok: boolean; error?: string };
  setActiveStore: (storeId: string) => { ok: boolean; error?: string };
  signOut: (silent?: boolean) => Promise<void>;
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setCommandSearchOpen: (open: boolean) => void;
  setNotificationsDrawerOpen: (open: boolean) => void;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  resolveApprovalItem: (approvalId: string, decision: 'approved' | 'rejected', ref: string) => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Phase 2 Actions
  syncTenantConfig: (tenantId: string, updates: Partial<TenantConfig>) => void;
  onboardNewTenant: (payload: OnboardTenantPayload) => { tenantId: string; adminUsername: string };
  updateTenantBranding: (
    tenantId: string,
    updates: Pick<TenantConfig, 'name' | 'legalName' | 'sectorDescriptor' | 'logoVariant' | 'logoUrl' | 'theme'>
  ) => void;
  upsertEmployee: (employee: EmployeeRecord, isNew: boolean) => void;
  upsertTeam: (team: TeamRecord, isNew: boolean) => { ok: boolean; error?: string };
  deleteTeam: (teamId: string) => void;
  toggleEmployeeStatus: (employeeId: string) => void;
  resendEmployeeInvitation: (employeeId: string) => void;
  updateEmployeePermissions: (
    employeeId: string,
    permissions: PermissionProfile,
    assignedRoles?: string[]
  ) => void;
  upsertCompanyAdmin: (params: {
    id?: string;
    name: string;
    email: string;
    username: string;
    employeeCode: string;
    designation: string;
    branchId: string;
    roleLabel: string;
    password?: string;
    permissions: PermissionProfile;
    delegationCeiling: DelegationCeiling;
  }) => EmployeeRecord;
  saveRoleTemplate: (template: RoleTemplate, isNew: boolean) => void;

  // Phase 3 Actions
  upsertBranch: (branch: TenantBranch, isNew: boolean) => void;
  upsertStore: (store: OrgStore, isNew: boolean) => void;
  upsertWarehouse: (wh: OrgWarehouse, isNew: boolean) => void;
  upsertLead: (lead: LeadRecord, isNew: boolean) => void;
  updateLeadStatus: (leadId: string, status: LeadStatus, lostReason?: string) => void;
  addLeadNote: (params: { leadId: string; title: string; description: string }) => void;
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
      notes?: string;
    }
  ) => CustomerRecord | null;
  upsertCustomer: (customer: CustomerRecord, isNew: boolean) => void;
  reassignCustomerOwner: (customerId: string, employeeId: string) => void;
  importCustomerContacts: (
    contacts: Array<{
      businessName: string;
      contactPerson: string;
      phone: string;
      email: string;
      city: string;
      state?: string;
      address?: string;
      taxId?: string;
      status?: CustomerRecord['status'];
      assignedEmployeeId?: string;
      assignedEmployeeName?: string;
      sourceLabel?: string;
      category: CustomerRecord['category'];
    }>
  ) => number;
  addCallLog: (call: CallLogRecord, createFollowUpTask?: boolean) => void;
  addCustomerNote: (params: { customerId: string; title: string; description: string }) => void;
  addFollowUpActivity: (params: {
    targetType?: 'lead' | 'customer';
    leadId?: string;
    customerId?: string;
    employeeId?: string;
    title: string;
    description: string;
    date: string;
    time: string;
    reminderSet: boolean;
  }) => void;
  completeFollowUpActivity: (activityId: string, completionNotes?: string) => void;
  syncMyShiftStatus: () => Promise<void>;
  openShiftGateModal: (
    mode: 'CHECK_IN_REQUIRED' | 'SHIFT_CHECKED_OUT',
    message?: string
  ) => void;
  closeShiftGateModal: () => void;
  requireActiveShift: () => boolean;
  updateCurrentUserProfile: (
    fields: Partial<Pick<UserAccount, 'name' | 'designation' | 'branchName' | 'storeName'>>
  ) => void;
  checkInAttendance: (
    locationDenied: boolean,
    simulatedTime?: string,
    coordinates?: { lat: number; lng: number },
    gpsUnavailable?: boolean,
    gpsMeta?: {
      accuracyMeters?: number;
      capturedAddress?: string;
      captureStatus?: AttendanceRecord['locationStatus'];
    }
  ) => Promise<{ ok: boolean; error?: string; record?: AttendanceRecord }>;
  checkOutAttendance: (
    attendanceId?: string,
    simulatedTime?: string,
    coordinates?: { lat: number; lng: number },
    gpsMeta?: {
      accuracyMeters?: number;
      capturedAddress?: string;
    }
  ) => Promise<{ ok: boolean; error?: string; record?: AttendanceRecord }>;
  requestAttendanceCorrection: (attendanceId: string, requestedCheckOut: string, reason: string) => void;
  reviewAttendanceCorrection: (attendanceId: string, decision: 'Approved' | 'Rejected') => void;
  requestLeave: (params: {
    leaveType: LeaveType;
    dayMode: LeaveDayMode;
    fromDate: string;
    toDate: string;
    reason: string;
    handoverNote?: string;
  }) => LeaveRecord | null;
  reviewLeave: (params: {
    leaveId: string;
    decision: 'Approved' | 'Rejected';
    remarks?: string;
    taskAdjustments?: Array<{
      taskId: string;
      action: 'reschedule' | 'reassign' | 'keep';
      newDueDate?: string;
      newAssigneeId?: string;
    }>;
  }) => boolean;
  cancelLeave: (leaveId: string) => void;
  upsertFieldVisit: (visit: FieldVisitRecord, isNew: boolean) => void;
  deleteFieldVisit: (visitId: string) => void;
  createTask: (task: Omit<TaskRecord, 'id' | 'updatedAt' | 'reviewStatus'>) => TaskRecord | null;
  updateTaskProgress: (params: {
    taskId: string;
    status: TaskStatus;
    progressNote?: string;
    completionRemarks?: string;
  }) => void;
  reviewTaskCompletion: (taskId: string, decision: 'Verified' | 'Follow-up Requested') => void;
  upsertMeeting: (meeting: CalendarMeetingRecord, isNew: boolean) => void;
  createScheduleEvent: (params: {
    eventType: ScheduleEventType;
    title: string;
    customerId?: string;
    leadId?: string;
    employeeId: string;
    date: string;
    startTime: string;
    durationMinutes: number;
    location?: string;
    notes?: string;
    reminderMinutes: number;
    priority?: TaskPriority;
    attendees?: string[];
  }) => void;
  updateScheduleEventStatus: (params: {
    source: 'activity' | 'task';
    id: string;
    action: 'complete' | 'reschedule' | 'cancel';
    outcome?: string;
    outcomeRemarks?: string;
    date?: string;
    startTime?: string;
    durationMinutes?: number;
    rescheduleReason?: string;
    cancelReason?: string;
  }) => void;
  updateNotificationPrefs: (prefs: NotificationPreferences) => void;
  toggleNotificationRead: (notificationId: string) => void;

  // Phase 4 Actions
  updateTargetSettings: (settings: TenantTargetSettings) => void;
  upsertSalesTarget: (target: SalesTargetRecord, isNew: boolean, reason?: string) => { ok: boolean; error?: string };
  approveSalesTarget: (targetId: string, decision: 'Approved' | 'Rejected', reason?: string) => { ok: boolean; error?: string };
  upsertCategory: (category: ProductCategory, isNew: boolean) => void;
  upsertAttributeDef: (attr: ProductAttributeDef, isNew: boolean) => void;
  upsertProduct: (product: ProductRecord, isNew: boolean) => void;
  deleteProduct: (productId: string) => void;
  addLabelHistory: (entry: Omit<LabelHistoryRecord, 'id' | 'timestamp' | 'userName'>) => void;

  // Phase 5 Actions
  recordStockOperation: (params: {
    variantId: string;
    warehouseId: string;
    type: StockMovementType;
    quantity: number; // positive magnitude for receipt/issue/damage; or physical count for Cycle Count; or signed delta for Adjustment
    reason: string;
    reference?: string;
    supplier?: string;
    date?: string;
    remarks?: string;
    allowNegative?: boolean;
    reorderLevel?: number;
    issueToType?: 'Store' | 'Branch' | 'Department' | 'Employee' | 'Other';
    issueToTarget?: string;
    adjustmentDirection?: 'Increase' | 'Decrease';
    classifyAsDamaged?: boolean;
    requiresApproval?: boolean;
    saveAsDraft?: boolean;
  }) => { ok: boolean; error?: string; movement?: StockMovementRecord };
  approveAndPostMovement: (movementId: string) => { ok: boolean; error?: string };
  updateMovementRecord: (
    movementId: string,
    patch: {
      quantityDelta?: number;
      reason?: string;
      remarks?: string;
      referenceNumber?: string;
      resubmitForApproval?: boolean;
    }
  ) => { ok: boolean; error?: string };
  reverseMovementRecord: (
    movementId: string,
    reason: string
  ) => { ok: boolean; error?: string };
  updateReorderLevel: (balanceId: string, reorderLevel: number) => void;
  createReorderRequest: (params: {
    balanceId: string;
    requestedQty: number;
    remarks?: string;
  }) => { ok: boolean; error?: string; record?: ReorderRequestRecord };
  fulfilReorderRequest: (params: {
    reorderId: string;
    sourceWarehouseId: string;
    fulfilledQty: number;
    fulfilmentTransactionId?: string;
    notes?: string;
  }) => { ok: boolean; error?: string; fulfilmentEntry?: ReorderFulfilmentEntry };
  createStockTransfer: (params: {
    sourceWarehouseId: string;
    destWarehouseId: string;
    items: StockTransferItem[];
    requiresApproval: boolean;
    saveAsDraft?: boolean;
    reason?: string;
    transferDate?: string;
    expectedArrivalDate?: string;
    notes: string;
  }) => { ok: boolean; error?: string; transfer?: StockTransferRecord };
  advanceStockTransfer: (params: {
    transferId: string;
    action: 'submit' | 'approve' | 'dispatch' | 'receive' | 'confirm' | 'cancel';
    receivedQuantities?: Record<string, number>;
    carrierRef?: string;
    transport?: import('@/types/erp').TransportDetails;
    receiptRemarks?: string;
  }) => { ok: boolean; error?: string };
  deleteStockTransfer: (transferId: string) => void;

  // Phase 6 Actions
  upsertQuotation: (quote: QuotationRecord, isNew: boolean) => void;
  updateQuotationStatus: (
    quoteId: string,
    status: QuotationStatus,
    approvalStatus?: QuotationRecord['approvalStatus']
  ) => void;
  convertQuotationToOrder: (quoteId: string) => {
    ok: boolean;
    error?: string;
    order?: SalesOrderRecord;
  };
  createDirectOrder: (params: {
    customerId: string;
    customerAddress?: string;
    warehouseId: string;
    lines: CommercialLineItem[];
    paymentTerms: string;
    deliveryDate: string;
    submitForApproval: boolean;
    initialStatus?: 'Draft' | 'Confirmed';
  }) => SalesOrderRecord | null;
  confirmSalesOrder: (orderId: string) => { ok: boolean; error?: string };
  cancelSalesOrder: (orderId: string) => void;
  deleteSalesOrder: (orderId: string) => void;
  dispatchSalesOrder: (params: {
    orderId: string;
    dispatchQtys: Record<string, number>;
    carrier: string;
    deliveryReference: string;
    transport?: import('@/types/erp').TransportDetails;
  }) => { ok: boolean; error?: string; dispatch?: DispatchRecord };
  markDispatchDelivered: (params: {
    dispatchId: string;
    podRemarks?: string;
  }) => { ok: boolean; error?: string };
  createInvoice: (params: {
    orderId?: string;
    customerId: string;
    lines: CommercialLineItem[];
    dueDate: string;
    terms: string;
  }) => InvoiceRecord;
  recordPayment: (params: {
    customerId: string;
    amount: number;
    method: PaymentRecord['method'];
    reference: string;
    notes: string;
    allocations: PaymentAllocation[];
    isRefund?: boolean;
  }) => { ok: boolean; error?: string; payment?: PaymentRecord };

  // Phase 7 Actions
  completePosSale: (params: {
    storeId: string;
    customerId?: string;
    customerPhone?: string;
    lines: CommercialLineItem[];
    orderDiscountPct: number;
    applyStoreCredit: boolean;
    paymentMethod: PosPaymentMethod;
    paymentBreakdown?: PosPaymentAllocation[];
    paidAmount?: number;
  }) => { ok: boolean; error?: string; sale?: PosSaleRecord };
  createReturnRequest: (params: {
    sourceBillNumber: string;
    sourceSaleId?: string;
    customerId?: string;
    customerName: string;
    variantId: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    refundAmount: number;
    reason: string;
    resolution: ReturnResolution;
    exchangeVariantId?: string;
    exchangeReason?: string;
  }) => ReturnExchangeRecord | null;
  inspectReturn: (params: {
    returnId: string;
    outcome: 'Accepted for Restock' | 'Damaged / Non-Sellable' | 'Rejected';
    notes: string;
  }) => void;
  approveReturnResolution: (returnId: string) => void;
  submitDailyClosing: (params: {
    storeId: string;
    openingFloat: number;
    countedCash: number;
    notes: string;
  }) => DailyClosingRecord;
  approveDailyClosing: (closingId: string) => void;

  // Phase 8 Actions
  logTenantAudit: (entry: Omit<TenantAuditLogEntry, 'id' | 'timestamp' | 'userName' | 'userRole'>) => void;
  updateTenantExtendedSettings: (
    updates: Partial<TenantExtendedSettings>,
    localeUpdates?: Partial<Pick<TenantConfig, 'currency' | 'currencySymbol' | 'timezone' | 'dateFormat'>>
  ) => void;
  requestSubscriptionChange: (requestedPlan: TenantConfig['plan'], note: string) => void;
  togglePlatformCompanyStatus: (companyId: string) => void;
  updateCompanySubscriptionPlan: (companyId: string, plan: PlatformCompanyRecord['plan']) => void;
  updatePlatformPlanDef: (plan: PlatformPlanDef) => void;
  addPlatformAdmin: (admin: Omit<PlatformAdminUser, 'id' | 'lastLogin'>) => void;
  togglePlatformAdminStatus: (adminId: string) => void;
  createSupportAccessRequest: (req: Omit<SupportAccessRequest, 'id' | 'status' | 'expiresAt'>) => void;
  updateSupportAccessStatus: (reqId: string, status: SupportAccessRequest['status']) => void;
  updatePlatformSettings: (updates: AppState['platformSettings']) => void;
}

export function applyTenantCssVariables(tenant: TenantConfig | null) {
  const root = document.documentElement;
  if (!tenant) {
    root.style.setProperty('--tenant-accent', '#4F46E5');
    root.style.setProperty('--tenant-accent-hover', '#4338CA');
    root.style.setProperty('--tenant-accent-soft', '#EEF2FF');
    root.style.setProperty('--tenant-accent-border', '#C7D2FE');
    root.style.setProperty('--tenant-accent-fg', '#3730A3');
    return;
  }
  root.style.setProperty('--tenant-accent', tenant.theme.accent);
  root.style.setProperty('--tenant-accent-hover', tenant.theme.accentHover);
  root.style.setProperty('--tenant-accent-soft', tenant.theme.accentSoft);
  root.style.setProperty('--tenant-accent-border', tenant.theme.accentBorder);
  root.style.setProperty('--tenant-accent-fg', tenant.theme.accentFg);
}

function nowLabel(): string {
  const d = new Date();
  return `Today, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const initialRoleTemplates: Record<string, RoleTemplate[]> = {
  alpha: buildStandardRoleTemplates(),
  beta: buildStandardRoleTemplates(),
  gamma: buildStandardRoleTemplates(),
};

function buildDueInvoiceNotifications(
  tenantId: string,
  invoices: InvoiceRecord[],
  currencySymbol: string
): NotificationItem[] {
  return invoices
    .filter((inv) => inv.outstandingAmount > 0 && inv.status !== 'Paid')
    .map((inv) => {
      const isOverdue = inv.status === 'Overdue';
      const amt = `${currencySymbol}${inv.outstandingAmount.toLocaleString()}`;
      return {
        id: `${tenantId}-due-inv-${inv.id}`,
        title: isOverdue
          ? `Overdue invoice — ${inv.customerName}`
          : `Payment due — ${inv.customerName}`,
        message: isOverdue
          ? `${inv.invoiceNumber} has ${amt} overdue (due ${inv.dueDate}).`
          : `${inv.customerName} has to pay ${amt} for ${inv.invoiceNumber} by ${inv.dueDate}.`,
        timestamp: inv.dueDate,
        read: false,
        category: isOverdue ? 'approval' : 'sales',
        targetRoute: '/invoices?tab=invoices',
        requiredModule: 'invoices',
      };
    });
}

const initialNotifications: Record<string, NotificationItem[]> = {
  alpha: [
    ...buildDueInvoiceNotifications('alpha', INITIAL_INVOICES.alpha ?? [], '₹'),
    ...TENANT_DASHBOARD_DATA.alpha.notifications,
  ],
  beta: [
    ...buildDueInvoiceNotifications('beta', INITIAL_INVOICES.beta ?? [], '$'),
    ...TENANT_DASHBOARD_DATA.beta.notifications,
  ],
  gamma: [
    ...buildDueInvoiceNotifications('gamma', INITIAL_INVOICES.gamma ?? [], '€'),
    ...TENANT_DASHBOARD_DATA.gamma.notifications,
  ],
};

export function isSalesExecutiveRole(role?: RoleCategory | null): boolean {
  return role === 'field_sales_executive' || role === 'store_sales_executive';
}

export function getAuthorizedModesForUser(user?: UserAccount | null): SalesWorkingMode[] {
  if (!user || !isSalesExecutiveRole(user.roleCategory)) return [];
  if (user.authorizedWorkingModes && user.authorizedWorkingModes.length > 0) {
    return user.authorizedWorkingModes;
  }
  return user.roleCategory === 'store_sales_executive' ? ['IN_HOUSE'] : ['FIELD'];
}

export function getAuthorizedStoreIdsForUser(
  user: UserAccount | null | undefined,
  tenantStores: OrgStore[]
): string[] {
  if (!user) return [];
  const validStoreSet = new Set(tenantStores.map((s) => s.id));
  if (user.authorizedStoreIds && user.authorizedStoreIds.length > 0) {
    return user.authorizedStoreIds.filter((id) => validStoreSet.has(id));
  }
  const legacyStoreId = (user as EmployeeRecord).storeId;
  if (legacyStoreId && validStoreSet.has(legacyStoreId)) {
    return [legacyStoreId];
  }
  return [];
}

export function resolveInitialSalesSession(
  user: UserAccount | null | undefined,
  tenantStores: OrgStore[],
  lastPref?: { mode?: SalesWorkingMode; storeId?: string }
): { activeWorkingMode: SalesWorkingMode | null; activeStoreId: string | null } {
  if (!user) return { activeWorkingMode: null, activeStoreId: null };
  if (!isSalesExecutiveRole(user.roleCategory)) {
    const legacyStoreId = (user as EmployeeRecord).storeId;
    return {
      activeWorkingMode: null,
      activeStoreId:
        legacyStoreId && tenantStores.some((s) => s.id === legacyStoreId)
          ? legacyStoreId
          : null,
    };
  }
  const modes = getAuthorizedModesForUser(user);
  const authStores = getAuthorizedStoreIdsForUser(user, tenantStores);

  const pickStoreForInHouse = (): string | null => {
    if (authStores.length === 1) return authStores[0];
    if (user.defaultStoreId && authStores.includes(user.defaultStoreId)) {
      return user.defaultStoreId;
    }
    if (lastPref?.storeId && authStores.includes(lastPref.storeId)) {
      return lastPref.storeId;
    }
    return null;
  };

  if (modes.length === 1) {
    if (modes[0] === 'FIELD') {
      return { activeWorkingMode: 'FIELD', activeStoreId: null };
    }
    return { activeWorkingMode: 'IN_HOUSE', activeStoreId: pickStoreForInHouse() };
  }

  // Both modes authorized: auto-select only if an explicit defaultWorkingMode is set
  if (user.defaultWorkingMode && modes.includes(user.defaultWorkingMode)) {
    if (user.defaultWorkingMode === 'FIELD') {
      return { activeWorkingMode: 'FIELD', activeStoreId: null };
    }
    return { activeWorkingMode: 'IN_HOUSE', activeStoreId: pickStoreForInHouse() };
  }

  return { activeWorkingMode: null, activeStoreId: null };
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
  currentUser: null,
  authBooting: Boolean(getStoredTokens()),
  activeTenantId: 'alpha',
  environment: 'tenant',
  activeWorkingMode: null,
  activeStoreId: null,
  lastUsedSalesPrefs: {},
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  commandSearchOpen: false,
  notificationsDrawerOpen: false,
  shiftGateModal: null,
  toasts: [],

  tenants: { ...TENANT_CONFIGS },
  tenantDatasets: { ...TENANT_DASHBOARD_DATA },
  tenantLabelHistory: { alpha: [], beta: [], gamma: [] },
  tenantEmployees: { ...INITIAL_EMPLOYEES },
  tenantTeams: { alpha: [], beta: [], gamma: [] },
  tenantRoleTemplates: initialRoleTemplates,
  tenantPermissionHistory: { ...INITIAL_PERMISSION_HISTORY },
  tenantNotifications: initialNotifications,
  tenantNotificationPrefs: {
    alpha: { ...DEFAULT_NOTIFICATION_PREFS },
    beta: { ...DEFAULT_NOTIFICATION_PREFS },
    gamma: { ...DEFAULT_NOTIFICATION_PREFS },
  },
  resolvedApprovalIds: { alpha: [], beta: [], gamma: [] },

  tenantStores: { ...INITIAL_STORES },
  tenantWarehouses: { ...INITIAL_WAREHOUSES },
  tenantLeads: { ...INITIAL_LEADS },
  tenantCustomers: { ...INITIAL_CUSTOMERS },
  tenantCalls: { ...INITIAL_CALLS },
  activities: { ...INITIAL_ACTIVITIES },
  tenantAttendance: { ...INITIAL_ATTENDANCE },
  tenantLeaves: {
    alpha: [
      {
        id: 'LV-ALPHA-101',
        tenantId: 'alpha',
        employeeId: 'alpha-u-se',
        employeeName: 'Siddharth Nair',
        reportingManagerId: 'alpha-u-sm',
        branchId: 'alpha-b1',
        leaveType: 'Casual',
        dayMode: 'Full Day',
        fromDate: '2026-12-11',
        toDate: '2026-12-11',
        daysCount: 1,
        reason: 'Family function in Mysuru',
        handoverNote: 'Vikram Deshmukh will cover urgent order confirmations.',
        status: 'Pending',
        appliedAt: '2026-12-10 09:30',
      },
      {
        id: 'LV-ALPHA-102',
        tenantId: 'alpha',
        employeeId: 'alpha-u-bs',
        employeeName: 'Divya Sharma',
        reportingManagerId: 'alpha-u-ca',
        branchId: 'alpha-b1',
        leaveType: 'Sick',
        dayMode: 'Full Day',
        fromDate: '2026-12-08',
        toDate: '2026-12-08',
        daysCount: 1,
        reason: 'Seasonal fever and doctor consultation',
        status: 'Approved',
        appliedAt: '2026-12-08 08:15',
        reviewedById: 'alpha-u-ca',
        reviewedByName: 'Ananya Iyer',
        reviewedAt: '2026-12-08 09:00',
        reviewRemarks: 'Approved. Take rest.',
      },
    ],
    beta: [],
    gamma: [],
  },
  tenantLeaveBalances: {
    alpha: {
      'alpha-u-se': { casualTotal: 12, casualUsed: 1, sickTotal: 8, sickUsed: 0, earnedTotal: 15, earnedUsed: 2 },
      'alpha-u-bs': { casualTotal: 12, casualUsed: 0, sickTotal: 8, sickUsed: 1, earnedTotal: 15, earnedUsed: 1 },
    },
    beta: {},
    gamma: {},
  },
  tenantVisits: { ...INITIAL_VISITS },
  tenantTasks: { ...INITIAL_TASKS },
  tenantMeetings: { ...INITIAL_MEETINGS },

  tenantTargetSettings: { ...INITIAL_TARGET_SETTINGS },
  tenantTargets: { ...INITIAL_SALES_TARGETS },
  tenantAttributes: { ...INITIAL_ATTRIBUTES },
  tenantCategories: { ...INITIAL_CATEGORIES },
  tenantProducts: { ...INITIAL_PRODUCTS },

  tenantStockBalances: { ...INITIAL_STOCK_BALANCES },
  tenantStockMovements: { ...INITIAL_STOCK_MOVEMENTS },
  tenantStockTransfers: { ...INITIAL_STOCK_TRANSFERS },
  tenantReorderRequests: {},

  tenantQuotations: { ...INITIAL_QUOTATIONS },
  tenantSalesOrders: { ...INITIAL_SALES_ORDERS },
  tenantDispatches: { ...INITIAL_DISPATCHES },
  tenantInvoices: { ...INITIAL_INVOICES },
  tenantPayments: { ...INITIAL_PAYMENTS },
  tenantLedgerEntries: { ...INITIAL_LEDGER_ENTRIES },

  tenantPosSales: { ...INITIAL_POS_SALES },
  tenantReturns: { ...INITIAL_RETURNS },
  tenantCreditNotes: { ...INITIAL_CREDIT_NOTES },
  tenantStoreCredits: { ...INITIAL_STORE_CREDITS },
  tenantDailyClosings: { ...INITIAL_DAILY_CLOSINGS },

  tenantAuditLogs: { ...INITIAL_TENANT_AUDIT_LOGS },
  tenantExtendedSettings: { ...INITIAL_TENANT_EXTENDED_SETTINGS },

  platformCompanies: [...PLATFORM_DASHBOARD_DATA.companies],
  platformAuditLog: [...PLATFORM_DASHBOARD_DATA.recentActivity],
  platformPlans: [...INITIAL_PLATFORM_PLANS],
  platformAdmins: [...INITIAL_PLATFORM_ADMINS],
  platformSupportRequests: [...PLATFORM_DASHBOARD_DATA.supportAccessRequests],
  platformSettings: {
    defaultTrialDays: 14,
    maxSupportMinutes: 60,
    enforceMfa: true,
    defaultRegion: 'APAC-South',
  },

  loginWithBackend: async ({ identifier, password, tenantSlug }) => {
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      return { ok: false, error: 'Please enter your email/employee code and password.' };
    }

    type PlatformLoginResp = {
      environment: 'platform';
      tokens: { accessToken: string; refreshToken: string };
      platformAdmin: BackendPlatformAdminPayload;
    };
    type TenantLoginResp = BackendTenantAuthPayload & {
      environment: 'tenant';
      tokens: { accessToken: string; refreshToken: string };
    };

    try {
      const data = await apiRequest<PlatformLoginResp | TenantLoginResp>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: {
          identifier: cleanId,
          password,
          ...(tenantSlug?.trim() ? { tenantSlug: tenantSlug.trim() } : {}),
        },
      });

      if (data.environment === 'platform') {
        saveStoredTokens({
          accessToken: data.tokens.accessToken,
          refreshToken: data.tokens.refreshToken,
          environment: 'platform',
        });
        const user = mapBackendPlatformAdminToUser(data.platformAdmin);
        applyTenantCssVariables(null);
        set({
          currentUser: user,
          environment: 'platform',
          authBooting: false,
          mobileMenuOpen: false,
        });
        get().addToast({
          title: 'Signed in to Resonira Platform Console',
          description: `${user.name} (${user.roleLabel})`,
          tone: 'info',
        });
        return { ok: true };
      }

      saveStoredTokens({
        accessToken: data.tokens.accessToken,
        refreshToken: data.tokens.refreshToken,
        environment: 'tenant',
      });
      const { user, tenant } = mapBackendTenantPayload(data);
      const state = get();
      const emptyCrm = createDefaultCrmOpsForTenant(tenant);
      const emptyCat = createDefaultCatalogueTargetsForTenant(tenant);
      const emptyInv = createDefaultInventoryForTenant(tenant);
      const emptySB = createDefaultSalesBillingForTenant(tenant);
      const emptySO = createDefaultStoreOpsForTenant(tenant);
      const emptyAS = createDefaultAuditSettingsForTenant(tenant);
      const emptyDataset: TenantDashboardData = state.tenantDatasets[tenant.id] ?? {
        kpis: {
          monthlyRevenue: 0,
          revenueDelta: 'Live Workspace',
          activeOrders: 0,
          ordersPendingApproval: 0,
          openQuotations: 0,
          quotationConversionRate: '0%',
          receivablesOutstanding: 0,
          overdueInvoicesCount: 0,
          activeCustomers: 0,
          newCustomersThisMonth: 0,
          activeEmployees: 1,
          checkedInToday: 0,
          lowStockSkus: 0,
          stockUnitsOnHand: 0,
          stockValuation: 0,
          pendingTasksCount: 0,
          overdueTasksCount: 0,
          posTodaySales: 0,
          posTransactionsToday: 0,
          pendingDispatches: 0,
          myTargetAmount: 0,
          myAchievedAmount: 0,
          directReportsTargetAmount: 0,
          directReportsAchievedAmount: 0,
        },
        salesTrend: [],
        stockTrend: [],
        recentActivities: [],
        approvalQueue: [],
        tasksPreview: [],
        lowStockItems: [],
        notifications: [],
        topPerformers: [],
        storeTransactions: [],
      };

      const initialStores = get().tenantStores[tenant.id] ?? emptyCrm.stores;
      const prefKey = `${tenant.id}:${user.id}`;
      const resolved = resolveInitialSalesSession(
        user,
        initialStores,
        get().lastUsedSalesPrefs[prefKey]
      );
      applyTenantCssVariables(tenant);
      set((s) => ({
        currentUser: user,
        activeTenantId: tenant.id,
        environment: 'tenant',
        authBooting: false,
        activeWorkingMode: resolved.activeWorkingMode,
        activeStoreId: resolved.activeStoreId,
        mobileMenuOpen: false,
        tenants: { ...s.tenants, [tenant.id]: tenant },
        tenantDatasets: { ...s.tenantDatasets, [tenant.id]: emptyDataset },
        tenantEmployees: { ...s.tenantEmployees, [tenant.id]: s.tenantEmployees[tenant.id] ?? [] },
        tenantTeams: { ...s.tenantTeams, [tenant.id]: s.tenantTeams[tenant.id] ?? [] },
        tenantRoleTemplates: { ...s.tenantRoleTemplates, [tenant.id]: s.tenantRoleTemplates[tenant.id] ?? [] },
        tenantPermissionHistory: { ...s.tenantPermissionHistory, [tenant.id]: s.tenantPermissionHistory[tenant.id] ?? [] },
        tenantLabelHistory: { ...s.tenantLabelHistory, [tenant.id]: s.tenantLabelHistory[tenant.id] ?? [] },
        tenantNotifications: { ...s.tenantNotifications, [tenant.id]: s.tenantNotifications[tenant.id] ?? [] },
        tenantNotificationPrefs: {
          ...s.tenantNotificationPrefs,
          [tenant.id]: s.tenantNotificationPrefs[tenant.id] ?? { ...DEFAULT_NOTIFICATION_PREFS },
        },
        tenantStores: { ...s.tenantStores, [tenant.id]: s.tenantStores[tenant.id] ?? emptyCrm.stores },
        tenantWarehouses: { ...s.tenantWarehouses, [tenant.id]: s.tenantWarehouses[tenant.id] ?? emptyCrm.warehouses },
        tenantLeads: { ...s.tenantLeads, [tenant.id]: s.tenantLeads[tenant.id] ?? emptyCrm.leads },
        tenantCustomers: { ...s.tenantCustomers, [tenant.id]: s.tenantCustomers[tenant.id] ?? emptyCrm.customers },
        tenantCalls: { ...s.tenantCalls, [tenant.id]: s.tenantCalls[tenant.id] ?? emptyCrm.calls },
        activities: { ...s.activities, [tenant.id]: s.activities[tenant.id] ?? emptyCrm.activities },
        tenantAttendance: { ...s.tenantAttendance, [tenant.id]: s.tenantAttendance[tenant.id] ?? emptyCrm.attendance },
        tenantLeaves: { ...s.tenantLeaves, [tenant.id]: s.tenantLeaves[tenant.id] ?? [] },
        tenantLeaveBalances: { ...s.tenantLeaveBalances, [tenant.id]: s.tenantLeaveBalances[tenant.id] ?? {} },
        tenantVisits: { ...s.tenantVisits, [tenant.id]: s.tenantVisits[tenant.id] ?? emptyCrm.visits },
        tenantTasks: { ...s.tenantTasks, [tenant.id]: s.tenantTasks[tenant.id] ?? emptyCrm.tasks },
        tenantMeetings: { ...s.tenantMeetings, [tenant.id]: s.tenantMeetings[tenant.id] ?? emptyCrm.meetings },
        tenantTargetSettings: { ...s.tenantTargetSettings, [tenant.id]: s.tenantTargetSettings[tenant.id] ?? emptyCat.targetSettings },
        tenantTargets: { ...s.tenantTargets, [tenant.id]: s.tenantTargets[tenant.id] ?? emptyCat.targets },
        tenantAttributes: { ...s.tenantAttributes, [tenant.id]: s.tenantAttributes[tenant.id] ?? emptyCat.attributes },
        tenantCategories: { ...s.tenantCategories, [tenant.id]: s.tenantCategories[tenant.id] ?? emptyCat.categories },
        tenantProducts: { ...s.tenantProducts, [tenant.id]: s.tenantProducts[tenant.id] ?? emptyCat.products },
        tenantStockBalances: { ...s.tenantStockBalances, [tenant.id]: s.tenantStockBalances[tenant.id] ?? emptyInv.balances },
        tenantStockMovements: { ...s.tenantStockMovements, [tenant.id]: s.tenantStockMovements[tenant.id] ?? emptyInv.movements },
        tenantStockTransfers: { ...s.tenantStockTransfers, [tenant.id]: s.tenantStockTransfers[tenant.id] ?? emptyInv.transfers },
        tenantQuotations: { ...s.tenantQuotations, [tenant.id]: s.tenantQuotations[tenant.id] ?? emptySB.quotations },
        tenantSalesOrders: { ...s.tenantSalesOrders, [tenant.id]: s.tenantSalesOrders[tenant.id] ?? emptySB.orders },
        tenantDispatches: { ...s.tenantDispatches, [tenant.id]: s.tenantDispatches[tenant.id] ?? emptySB.dispatches },
        tenantInvoices: { ...s.tenantInvoices, [tenant.id]: s.tenantInvoices[tenant.id] ?? emptySB.invoices },
        tenantPayments: { ...s.tenantPayments, [tenant.id]: s.tenantPayments[tenant.id] ?? emptySB.payments },
        tenantLedgerEntries: { ...s.tenantLedgerEntries, [tenant.id]: s.tenantLedgerEntries[tenant.id] ?? emptySB.ledger },
        tenantPosSales: { ...s.tenantPosSales, [tenant.id]: s.tenantPosSales[tenant.id] ?? emptySO.posSales },
        tenantReturns: { ...s.tenantReturns, [tenant.id]: s.tenantReturns[tenant.id] ?? emptySO.returns },
        tenantCreditNotes: { ...s.tenantCreditNotes, [tenant.id]: s.tenantCreditNotes[tenant.id] ?? emptySO.creditNotes },
        tenantStoreCredits: { ...s.tenantStoreCredits, [tenant.id]: s.tenantStoreCredits[tenant.id] ?? emptySO.storeCredits },
        tenantDailyClosings: { ...s.tenantDailyClosings, [tenant.id]: s.tenantDailyClosings[tenant.id] ?? emptySO.dailyClosings },
        tenantAuditLogs: { ...s.tenantAuditLogs, [tenant.id]: s.tenantAuditLogs[tenant.id] ?? emptyAS.auditLogs },
        tenantExtendedSettings: { ...s.tenantExtendedSettings, [tenant.id]: s.tenantExtendedSettings[tenant.id] ?? emptyAS.settings },
        resolvedApprovalIds: { ...s.resolvedApprovalIds, [tenant.id]: s.resolvedApprovalIds[tenant.id] ?? [] },
      }));
      await get().syncMyShiftStatus().catch(() => undefined);
      get().addToast({
        title: `Signed in to ${tenant.name}`,
        description: `${user.name} (${user.roleLabel})`,
        tone: 'success',
      });
      void (async () => {
        const patch: Partial<TenantConfig> = {};
        if (data.tenant.branding?.logoFileId) {
          const blobUrl = await fetchAuthorizedAssetBlobUrl('/company-settings/logo').catch(
            () => null
          );
          if (blobUrl) patch.logoUrl = blobUrl;
        }
        if (data.permissions.includes('org:read')) {
          const branches = await apiRequest<BackendBranchPayload[]>('/branches').catch(() => null);
          if (Array.isArray(branches)) {
            patch.branches = branches.map(backendBranchToTenantBranch);
          }
        }
        if (Object.keys(patch).length > 0) {
          get().syncTenantConfig(tenant.id, patch);
        }
        if (
          data.permissions.includes('org:read') ||
          data.permissions.includes('pos:read') ||
          data.permissions.includes('pos:create') ||
          isSalesExecutiveRole(user.roleCategory)
        ) {
          const stores = await apiRequest<BackendStorePayload[]>('/stores').catch(() => null);
          if (Array.isArray(stores)) {
            const mappedStores = stores.map(backendStoreToOrgStore);
            set((s) => {
              const updatedResolved = resolveInitialSalesSession(
                s.currentUser?.id === user.id ? s.currentUser : user,
                mappedStores,
                s.lastUsedSalesPrefs[prefKey]
              );
              return {
                tenantStores: { ...s.tenantStores, [tenant.id]: mappedStores },
                ...(s.currentUser?.id === user.id && s.activeTenantId === tenant.id
                  ? {
                      activeWorkingMode: updatedResolved.activeWorkingMode,
                      activeStoreId: updatedResolved.activeStoreId,
                    }
                  : {}),
              };
            });
          }
        }
        if (data.permissions.includes('users:read')) {
          const usersRes = await apiRequest<UsersListResponse>('/users?pageSize=200').catch(
            () => null
          );
          if (usersRes) {
            const mappedEmployees = unwrapUsersList(usersRes).map((u: BackendUserPayload) =>
              backendUserToEmployeeRecord(u)
            );
            set((s) => ({
              tenantEmployees: { ...s.tenantEmployees, [tenant.id]: mappedEmployees },
            }));
          }
        }
      })();
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError) {
        const details = err.details as
          | {
              requiresTenantSelection?: boolean;
              tenants?: Array<{ id: string; slug: string; displayName: string }>;
            }
          | undefined;
        if (err.status === 409 && details?.requiresTenantSelection) {
          return {
            ok: false,
            error: err.message,
            requiresTenantSelection: true,
            tenants: details.tenants ?? [],
          };
        }
        return { ok: false, error: err.message };
      }
      return { ok: false, error: 'Unable to reach authentication server.' };
    }
  },

  hydrateAuthSession: async () => {
    const stored = getStoredTokens();
    if (!stored) {
      if (get().currentUser) {
        applyTenantCssVariables(null);
        set({ currentUser: null, authBooting: false });
      } else {
        set({ authBooting: false });
      }
      return;
    }

    set({ authBooting: true });
    try {
      if (stored.environment === 'platform') {
        const admin = await apiRequest<BackendPlatformAdminPayload>('/platform/auth/me');
        const user = mapBackendPlatformAdminToUser(admin);
        applyTenantCssVariables(null);
        set({ currentUser: user, environment: 'platform', authBooting: false });
        return;
      }

      const payload = await apiRequest<BackendTenantAuthPayload>('/auth/me');
      const { user, tenant } = mapBackendTenantPayload(payload);
      const state = get();
      const emptyCrm = createDefaultCrmOpsForTenant(tenant);
      const emptyCat = createDefaultCatalogueTargetsForTenant(tenant);
      const emptyInv = createDefaultInventoryForTenant(tenant);
      const emptySB = createDefaultSalesBillingForTenant(tenant);
      const emptySO = createDefaultStoreOpsForTenant(tenant);
      const emptyAS = createDefaultAuditSettingsForTenant(tenant);
      const emptyDataset: TenantDashboardData = state.tenantDatasets[tenant.id] ?? {
        kpis: {
          monthlyRevenue: 0,
          revenueDelta: 'Live Workspace',
          activeOrders: 0,
          ordersPendingApproval: 0,
          openQuotations: 0,
          quotationConversionRate: '0%',
          receivablesOutstanding: 0,
          overdueInvoicesCount: 0,
          activeCustomers: 0,
          newCustomersThisMonth: 0,
          activeEmployees: 1,
          checkedInToday: 0,
          lowStockSkus: 0,
          stockUnitsOnHand: 0,
          stockValuation: 0,
          pendingTasksCount: 0,
          overdueTasksCount: 0,
          posTodaySales: 0,
          posTransactionsToday: 0,
          pendingDispatches: 0,
          myTargetAmount: 0,
          myAchievedAmount: 0,
          directReportsTargetAmount: 0,
          directReportsAchievedAmount: 0,
        },
        salesTrend: [],
        stockTrend: [],
        recentActivities: [],
        approvalQueue: [],
        tasksPreview: [],
        lowStockItems: [],
        notifications: [],
        topPerformers: [],
        storeTransactions: [],
      };
      const initialStores = get().tenantStores[tenant.id] ?? emptyCrm.stores;
      const prefKey = `${tenant.id}:${user.id}`;
      const resolved = resolveInitialSalesSession(
        user,
        initialStores,
        get().lastUsedSalesPrefs[prefKey]
      );
      applyTenantCssVariables(tenant);
      set((s) => ({
        currentUser: user,
        activeTenantId: tenant.id,
        environment: 'tenant',
        authBooting: false,
        activeWorkingMode: resolved.activeWorkingMode,
        activeStoreId: resolved.activeStoreId,
        tenants: { ...s.tenants, [tenant.id]: tenant },
        tenantDatasets: { ...s.tenantDatasets, [tenant.id]: emptyDataset },
        tenantEmployees: { ...s.tenantEmployees, [tenant.id]: s.tenantEmployees[tenant.id] ?? [] },
        tenantTeams: { ...s.tenantTeams, [tenant.id]: s.tenantTeams[tenant.id] ?? [] },
        tenantRoleTemplates: { ...s.tenantRoleTemplates, [tenant.id]: s.tenantRoleTemplates[tenant.id] ?? [] },
        tenantPermissionHistory: { ...s.tenantPermissionHistory, [tenant.id]: s.tenantPermissionHistory[tenant.id] ?? [] },
        tenantLabelHistory: { ...s.tenantLabelHistory, [tenant.id]: s.tenantLabelHistory[tenant.id] ?? [] },
        tenantNotifications: { ...s.tenantNotifications, [tenant.id]: s.tenantNotifications[tenant.id] ?? [] },
        tenantNotificationPrefs: {
          ...s.tenantNotificationPrefs,
          [tenant.id]: s.tenantNotificationPrefs[tenant.id] ?? { ...DEFAULT_NOTIFICATION_PREFS },
        },
        tenantStores: { ...s.tenantStores, [tenant.id]: s.tenantStores[tenant.id] ?? emptyCrm.stores },
        tenantWarehouses: { ...s.tenantWarehouses, [tenant.id]: s.tenantWarehouses[tenant.id] ?? emptyCrm.warehouses },
        tenantLeads: { ...s.tenantLeads, [tenant.id]: s.tenantLeads[tenant.id] ?? emptyCrm.leads },
        tenantCustomers: { ...s.tenantCustomers, [tenant.id]: s.tenantCustomers[tenant.id] ?? emptyCrm.customers },
        tenantCalls: { ...s.tenantCalls, [tenant.id]: s.tenantCalls[tenant.id] ?? emptyCrm.calls },
        activities: { ...s.activities, [tenant.id]: s.activities[tenant.id] ?? emptyCrm.activities },
        tenantAttendance: { ...s.tenantAttendance, [tenant.id]: s.tenantAttendance[tenant.id] ?? emptyCrm.attendance },
        tenantLeaves: { ...s.tenantLeaves, [tenant.id]: s.tenantLeaves[tenant.id] ?? [] },
        tenantLeaveBalances: { ...s.tenantLeaveBalances, [tenant.id]: s.tenantLeaveBalances[tenant.id] ?? {} },
        tenantVisits: { ...s.tenantVisits, [tenant.id]: s.tenantVisits[tenant.id] ?? emptyCrm.visits },
        tenantTasks: { ...s.tenantTasks, [tenant.id]: s.tenantTasks[tenant.id] ?? emptyCrm.tasks },
        tenantMeetings: { ...s.tenantMeetings, [tenant.id]: s.tenantMeetings[tenant.id] ?? emptyCrm.meetings },
        tenantTargetSettings: { ...s.tenantTargetSettings, [tenant.id]: s.tenantTargetSettings[tenant.id] ?? emptyCat.targetSettings },
        tenantTargets: { ...s.tenantTargets, [tenant.id]: s.tenantTargets[tenant.id] ?? emptyCat.targets },
        tenantAttributes: { ...s.tenantAttributes, [tenant.id]: s.tenantAttributes[tenant.id] ?? emptyCat.attributes },
        tenantCategories: { ...s.tenantCategories, [tenant.id]: s.tenantCategories[tenant.id] ?? emptyCat.categories },
        tenantProducts: { ...s.tenantProducts, [tenant.id]: s.tenantProducts[tenant.id] ?? emptyCat.products },
        tenantStockBalances: { ...s.tenantStockBalances, [tenant.id]: s.tenantStockBalances[tenant.id] ?? emptyInv.balances },
        tenantStockMovements: { ...s.tenantStockMovements, [tenant.id]: s.tenantStockMovements[tenant.id] ?? emptyInv.movements },
        tenantStockTransfers: { ...s.tenantStockTransfers, [tenant.id]: s.tenantStockTransfers[tenant.id] ?? emptyInv.transfers },
        tenantQuotations: { ...s.tenantQuotations, [tenant.id]: s.tenantQuotations[tenant.id] ?? emptySB.quotations },
        tenantSalesOrders: { ...s.tenantSalesOrders, [tenant.id]: s.tenantSalesOrders[tenant.id] ?? emptySB.orders },
        tenantDispatches: { ...s.tenantDispatches, [tenant.id]: s.tenantDispatches[tenant.id] ?? emptySB.dispatches },
        tenantInvoices: { ...s.tenantInvoices, [tenant.id]: s.tenantInvoices[tenant.id] ?? emptySB.invoices },
        tenantPayments: { ...s.tenantPayments, [tenant.id]: s.tenantPayments[tenant.id] ?? emptySB.payments },
        tenantLedgerEntries: { ...s.tenantLedgerEntries, [tenant.id]: s.tenantLedgerEntries[tenant.id] ?? emptySB.ledger },
        tenantPosSales: { ...s.tenantPosSales, [tenant.id]: s.tenantPosSales[tenant.id] ?? emptySO.posSales },
        tenantReturns: { ...s.tenantReturns, [tenant.id]: s.tenantReturns[tenant.id] ?? emptySO.returns },
        tenantCreditNotes: { ...s.tenantCreditNotes, [tenant.id]: s.tenantCreditNotes[tenant.id] ?? emptySO.creditNotes },
        tenantStoreCredits: { ...s.tenantStoreCredits, [tenant.id]: s.tenantStoreCredits[tenant.id] ?? emptySO.storeCredits },
        tenantDailyClosings: { ...s.tenantDailyClosings, [tenant.id]: s.tenantDailyClosings[tenant.id] ?? emptySO.dailyClosings },
        tenantAuditLogs: { ...s.tenantAuditLogs, [tenant.id]: s.tenantAuditLogs[tenant.id] ?? emptyAS.auditLogs },
        tenantExtendedSettings: { ...s.tenantExtendedSettings, [tenant.id]: s.tenantExtendedSettings[tenant.id] ?? emptyAS.settings },
        resolvedApprovalIds: { ...s.resolvedApprovalIds, [tenant.id]: s.resolvedApprovalIds[tenant.id] ?? [] },
      }));
      void get().syncMyShiftStatus().catch(() => undefined);
      void (async () => {
        const patch: Partial<TenantConfig> = {};
        if (payload.tenant.branding?.logoFileId) {
          const blobUrl = await fetchAuthorizedAssetBlobUrl('/company-settings/logo').catch(
            () => null
          );
          if (blobUrl) patch.logoUrl = blobUrl;
        }
        if (payload.permissions.includes('org:read')) {
          const branches = await apiRequest<BackendBranchPayload[]>('/branches').catch(() => null);
          if (Array.isArray(branches)) {
            patch.branches = branches.map(backendBranchToTenantBranch);
          }
        }
        if (Object.keys(patch).length > 0) {
          get().syncTenantConfig(tenant.id, patch);
        }
        if (
          payload.permissions.includes('org:read') ||
          payload.permissions.includes('pos:read') ||
          payload.permissions.includes('pos:create') ||
          isSalesExecutiveRole(user.roleCategory)
        ) {
          const stores = await apiRequest<BackendStorePayload[]>('/stores').catch(() => null);
          if (Array.isArray(stores)) {
            const mappedStores = stores.map(backendStoreToOrgStore);
            set((s) => {
              const updatedResolved = resolveInitialSalesSession(
                s.currentUser?.id === user.id ? s.currentUser : user,
                mappedStores,
                s.lastUsedSalesPrefs[prefKey]
              );
              return {
                tenantStores: { ...s.tenantStores, [tenant.id]: mappedStores },
                ...(s.currentUser?.id === user.id && s.activeTenantId === tenant.id
                  ? {
                      activeWorkingMode: updatedResolved.activeWorkingMode,
                      activeStoreId: updatedResolved.activeStoreId,
                    }
                  : {}),
              };
            });
          }
        }
        if (payload.permissions.includes('users:read')) {
          const usersRes = await apiRequest<UsersListResponse>('/users?pageSize=200').catch(
            () => null
          );
          if (usersRes) {
            const mappedEmployees = unwrapUsersList(usersRes).map((u: BackendUserPayload) =>
              backendUserToEmployeeRecord(u)
            );
            set((s) => ({
              tenantEmployees: { ...s.tenantEmployees, [tenant.id]: mappedEmployees },
            }));
          }
        }
      })();
    } catch {
      clearStoredTokens();
      applyTenantCssVariables(null);
      set({ currentUser: null, authBooting: false });
    }
  },

  loginAsDemoRole: (role, tenantId, specificUserId) => {
    if (role === 'platform_super_admin') {
      applyTenantCssVariables(null);
      set({
        currentUser: PLATFORM_SUPER_ADMIN,
        environment: 'platform',
        mobileMenuOpen: false,
      });
      get().addToast({
        title: 'Signed in to Resonira Platform Console',
        description: `${PLATFORM_SUPER_ADMIN.name} (${PLATFORM_SUPER_ADMIN.roleLabel})`,
        tone: 'info',
      });
      return;
    }

    const targetTenantId = tenantId ?? get().activeTenantId;
    const employees = get().tenantEmployees[targetTenantId] ?? [];
    const matchedUser =
      (specificUserId ? employees.find((u) => u.id === specificUserId) : undefined) ??
      employees.find((u) => u.roleCategory === role && u.status === 'active') ??
      employees[0];

    const tenantConfig = get().tenants[targetTenantId];
    if (!matchedUser || !tenantConfig) return;

    const prefKey = `${targetTenantId}:${matchedUser.id}`;
    const resolved = resolveInitialSalesSession(
      matchedUser,
      get().tenantStores[targetTenantId] ?? [],
      get().lastUsedSalesPrefs[prefKey]
    );
    applyTenantCssVariables(tenantConfig);
    set({
      currentUser: matchedUser,
      activeTenantId: targetTenantId,
      environment: 'tenant',
      activeWorkingMode: resolved.activeWorkingMode,
      activeStoreId: resolved.activeStoreId,
      mobileMenuOpen: false,
    });
    get().addToast({
      title: `Welcome to ${tenantConfig.name}`,
      description: `Signed in as ${matchedUser.name} • ${matchedUser.roleLabel}`,
      tone: 'success',
    });
  },

  loginAsEmployee: (employeeId, tenantId) => {
    const tid = tenantId ?? get().activeTenantId;
    const employees = get().tenantEmployees[tid] ?? [];
    const target = employees.find((e) => e.id === employeeId);
    const tenantConfig = get().tenants[tid];
    if (!target || !tenantConfig) return;

    if (target.status !== 'active') {
      get().addToast({
        title: 'Account deactivated',
        description: `${target.name}'s account is currently inactive.`,
        tone: 'error',
      });
      return;
    }

    const prefKey = `${tid}:${target.id}`;
    const resolved = resolveInitialSalesSession(
      target,
      get().tenantStores[tid] ?? [],
      get().lastUsedSalesPrefs[prefKey]
    );
    applyTenantCssVariables(tenantConfig);
    set({
      currentUser: target,
      activeTenantId: tid,
      environment: 'tenant',
      activeWorkingMode: resolved.activeWorkingMode,
      activeStoreId: resolved.activeStoreId,
      mobileMenuOpen: false,
    });
    get().addToast({
      title: `Switched session to ${target.name}`,
      description: `${target.roleLabel} in ${tenantConfig.name}`,
      tone: 'info',
    });
  },

  loginWithCredentials: ({ tenantCodeOrId, identifier, password }) => {
    const cleanId = identifier.trim().toLowerCase();
    const cleanCode = tenantCodeOrId.trim().toLowerCase();

    if (!cleanId || !password) {
      return { ok: false, error: 'Please enter your email/username and password.' };
    }

    const isPlatformMatch =
      cleanId === PLATFORM_SUPER_ADMIN.email.toLowerCase() ||
      cleanId === PLATFORM_SUPER_ADMIN.username.toLowerCase() ||
      cleanId === PLATFORM_SUPER_ADMIN.employeeCode.toLowerCase();

    if (isPlatformMatch) {
      if (password !== 'Admin@123' && password !== 'demo-password') {
        return { ok: false, error: 'Invalid credentials. Please check your email and password.' };
      }
      get().loginAsDemoRole('platform_super_admin');
      return { ok: true };
    }

    let matchedTenant = cleanCode
      ? Object.values(get().tenants).find(
          (t) =>
            t.id.toLowerCase() === cleanCode ||
            t.code.toLowerCase() === cleanCode ||
            t.name.toLowerCase() === cleanCode
        )
      : undefined;

    if (cleanCode && !matchedTenant) {
      return {
        ok: false,
        error: 'Workspace code not found. Leave blank to auto-detect from your email.',
      };
    }

    let foundUser: EmployeeRecord | undefined;
    if (matchedTenant) {
      const tenantUsers = get().tenantEmployees[matchedTenant.id] ?? [];
      foundUser = tenantUsers.find(
        (u) =>
          u.email.toLowerCase() === cleanId ||
          u.username.toLowerCase() === cleanId ||
          u.employeeCode.toLowerCase() === cleanId
      );
    } else {
      for (const t of Object.values(get().tenants)) {
        const match = (get().tenantEmployees[t.id] ?? []).find(
          (u) =>
            u.email.toLowerCase() === cleanId ||
            u.username.toLowerCase() === cleanId ||
            u.employeeCode.toLowerCase() === cleanId
        );
        if (match) {
          matchedTenant = t;
          foundUser = match;
          break;
        }
      }
    }

    if (!matchedTenant || !foundUser) {
      return {
        ok: false,
        error: 'Invalid credentials. No active account found for that email or username.',
      };
    }
    if (foundUser.status !== 'active') {
      return {
        ok: false,
        error: `Account "${foundUser.name}" is deactivated. Contact your administrator.`,
      };
    }
    const isPasswordValid = foundUser.password
      ? password === foundUser.password
      : password === 'Admin@123' || password === 'demo-password';
    if (!isPasswordValid) {
      return {
        ok: false,
        error: 'Invalid credentials. Please check your email and password.',
      };
    }

    const prefKey = `${matchedTenant.id}:${foundUser.id}`;
    const resolved = resolveInitialSalesSession(
      foundUser,
      get().tenantStores[matchedTenant.id] ?? [],
      get().lastUsedSalesPrefs[prefKey]
    );
    applyTenantCssVariables(matchedTenant);
    set({
      currentUser: foundUser,
      activeTenantId: matchedTenant.id,
      environment: 'tenant',
      activeWorkingMode: resolved.activeWorkingMode,
      activeStoreId: resolved.activeStoreId,
      mobileMenuOpen: false,
    });
    get().addToast({
      title: `Signed in to ${matchedTenant.name}`,
      description: `${foundUser.name} (${foundUser.roleLabel})`,
      tone: 'success',
    });
    return { ok: true };
  },

  switchTenantDemo: (tenantId) => {
    const current = get().currentUser;
    const tenantConfig = get().tenants[tenantId];
    if (!tenantConfig) return;

    const employees = get().tenantEmployees[tenantId] ?? [];
    const targetRole: RoleCategory =
      current && current.roleCategory !== 'platform_super_admin'
        ? current.roleCategory
        : 'company_super_admin';

    const nextUser =
      employees.find((u) => u.roleCategory === targetRole && u.status === 'active') ??
      employees[0];

    if (!nextUser) return;

    applyTenantCssVariables(tenantConfig);
    set({
      activeTenantId: tenantId,
      currentUser: nextUser,
      environment: 'tenant',
      notificationsDrawerOpen: false,
      commandSearchOpen: false,
      mobileMenuOpen: false,
    });
    get().addToast({
      title: `Switched workspace to ${tenantConfig.name}`,
      description: `Loaded ${tenantConfig.code} (${tenantConfig.currency}) as ${nextUser.name}`,
      tone: 'info',
    });
  },

  setWorkingMode: (mode, storeId) => {
    const user = get().currentUser;
    const tid = get().activeTenantId;
    if (!user || !isSalesExecutiveRole(user.roleCategory)) {
      return { ok: false, error: 'Working mode is only applicable to Sales Executive accounts.' };
    }
    const modes = getAuthorizedModesForUser(user);
    if (!modes.includes(mode)) {
      return { ok: false, error: 'You are not authorized for this working mode.' };
    }
    const tenantStores = get().tenantStores[tid] ?? [];
    const authStores = getAuthorizedStoreIdsForUser(user, tenantStores);

    let resolvedStoreId: string | null = null;
    if (mode === 'IN_HOUSE') {
      if (authStores.length === 0) {
        return {
          ok: false,
          error: 'No authorized store assigned for In-House Sales. Contact your administrator.',
        };
      }
      if (storeId !== undefined && storeId !== null) {
        if (!authStores.includes(storeId)) {
          return { ok: false, error: 'Selected store is not in your authorized store assignments.' };
        }
        resolvedStoreId = storeId;
      } else if (authStores.length === 1) {
        resolvedStoreId = authStores[0];
      } else if (user.defaultStoreId && authStores.includes(user.defaultStoreId)) {
        resolvedStoreId = user.defaultStoreId;
      } else {
        const prefStore = get().lastUsedSalesPrefs[`${tid}:${user.id}`]?.storeId;
        resolvedStoreId = prefStore && authStores.includes(prefStore) ? prefStore : null;
      }
    }

    const prefKey = `${tid}:${user.id}`;
    set((s) => ({
      activeWorkingMode: mode,
      activeStoreId: resolvedStoreId,
      lastUsedSalesPrefs: {
        ...s.lastUsedSalesPrefs,
        [prefKey]: {
          mode,
          storeId: resolvedStoreId ?? s.lastUsedSalesPrefs[prefKey]?.storeId,
        },
      },
    }));
    return { ok: true };
  },

  setActiveStore: (storeId) => {
    const user = get().currentUser;
    const tid = get().activeTenantId;
    if (!user) return { ok: false, error: 'No active session.' };
    const tenantStores = get().tenantStores[tid] ?? [];
    if (!tenantStores.some((s) => s.id === storeId)) {
      return { ok: false, error: 'Store not found in active tenant.' };
    }
    if (isSalesExecutiveRole(user.roleCategory)) {
      const authStores = getAuthorizedStoreIdsForUser(user, tenantStores);
      if (!authStores.includes(storeId)) {
        return { ok: false, error: 'Unauthorized store selection.' };
      }
    }
    const prefKey = `${tid}:${user.id}`;
    set((s) => ({
      activeStoreId: storeId,
      lastUsedSalesPrefs: {
        ...s.lastUsedSalesPrefs,
        [prefKey]: {
          ...s.lastUsedSalesPrefs[prefKey],
          mode: s.activeWorkingMode ?? s.lastUsedSalesPrefs[prefKey]?.mode,
          storeId,
        },
      },
    }));
    return { ok: true };
  },

  signOut: async (silent = false) => {
    const stored = getStoredTokens();
    if (stored) {
      const endpoint =
        stored.environment === 'platform' ? '/platform/auth/logout' : '/auth/logout';
      await apiRequest(endpoint, { method: 'POST', retryOnAuthError: false }).catch(() => {});
      clearStoredTokens();
    }
    applyTenantCssVariables(null);
    set({
      currentUser: null,
      authBooting: false,
      activeWorkingMode: null,
      activeStoreId: null,
      notificationsDrawerOpen: false,
      commandSearchOpen: false,
      mobileMenuOpen: false,
    });
    if (!silent) {
      get().addToast({
        title: 'Signed out cleanly',
        description: 'Session ended. Enter credentials to continue.',
        tone: 'info',
      });
    }
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileMenuOpen: (open) => set({ mobileMenuOpen: open }),
  setCommandSearchOpen: (open) => set({ commandSearchOpen: open }),
  setNotificationsDrawerOpen: (open) => set({ notificationsDrawerOpen: open }),

  markNotificationRead: (notificationId) => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: (s.tenantNotifications[tid] ?? []).map((n) =>
          n.id === notificationId ? { ...n, read: true } : n
        ),
      },
    }));
  },

  markAllNotificationsRead: () => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: (s.tenantNotifications[tid] ?? []).map((n) => ({ ...n, read: true })),
      },
    }));
    get().addToast({ title: 'Notifications marked as read', tone: 'info' });
  },

  resolveApprovalItem: (approvalId, decision, ref) => {
    const tid = get().activeTenantId;
    set((s) => ({
      resolvedApprovalIds: {
        ...s.resolvedApprovalIds,
        [tid]: [...(s.resolvedApprovalIds[tid] ?? []), approvalId],
      },
    }));
    get().addToast({
      title: `${ref} ${decision === 'approved' ? 'approved' : 'declined'}`,
      description: 'Action recorded in the workspace state.',
      tone: decision === 'approved' ? 'success' : 'warning',
    });
  },

  addToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 3800);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  /* ---------------------------------------------------------------------- */
  /*                            Phase 2 Actions                             */
  /* ---------------------------------------------------------------------- */

  onboardNewTenant: (payload) => {
    const slug = payload.code
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const tenantId = slug || `tenant-${Date.now()}`;
    const branchId = `${tenantId}-b1`;

    const mappedPlan: TenantConfig['plan'] =
      payload.plan === 'Starter' ? 'Growth' : payload.plan;
    const selectedModules: TenantModuleKey[] =
      payload.enabledModules && payload.enabledModules.length > 0
        ? payload.enabledModules
        : ALL_TENANT_MODULES;
    const allowedSet = new Set<TenantModuleKey>(selectedModules);

    const newTenant: TenantConfig = {
      id: tenantId,
      code: payload.code.toUpperCase(),
      name: payload.name,
      legalName: payload.legalName || payload.name,
      sectorDescriptor: payload.sectorDescriptor || 'Commercial Operations',
      logoVariant: payload.logoVariant,
      theme: payload.theme,
      currency: payload.currency,
      currencySymbol: payload.currencySymbol,
      timezone: payload.timezone,
      dateFormat: payload.dateFormat,
      plan: mappedPlan,
      subscriptionPrice: payload.subscriptionPrice,
      billingCycle: payload.billingCycle ?? 'Monthly',
      subscriptionStatus: 'Active',
      renewalDate: '10 Dec 2027',
      seatsUsed: 1,
      seatsLimit: payload.seatsLimit,
      storageUsedGb: 0.2,
      storageLimitGb: payload.storageLimitGb,
      branches: [
        {
          id: branchId,
          name: payload.hqBranchName || 'Headquarters',
          code: 'HQ-01',
          city: payload.hqCity || 'Central',
          managerName: payload.superAdminName,
          employeeCount: 1,
          revenueMonthly: 0,
          targetMonthly: 500000,
          status: 'active',
        },
      ],
      enabledModules: selectedModules,
    };

    const fullSuperProfile = buildCompanySuperAdminProfile();
    const filteredSuperModules = Object.fromEntries(
      Object.entries(fullSuperProfile.modules).filter(([key]) =>
        allowedSet.has(key as TenantModuleKey)
      )
    ) as typeof fullSuperProfile.modules;

    const initials = payload.superAdminName
      .split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const superAdmin: EmployeeRecord = {
      id: `${tenantId}-u-csa`,
      tenantId,
      environment: 'tenant',
      employeeCode: payload.superAdminCode || 'HQ-001',
      name: payload.superAdminName,
      email: payload.superAdminEmail,
      username: payload.superAdminUsername,
      avatarInitials: initials || 'SA',
      designation: 'Company Super Administrator',
      branchId,
      branchName: newTenant.branches[0].name,
      roleCategory: 'company_super_admin',
      roleLabel: 'Company Super Admin',
      assignedRoles: ['Company Super Admin'],
      permissions: {
        ...fullSuperProfile,
        modules: filteredSuperModules,
      },
      status: 'active',
      phone: '+1 (555) 010-0001',
      password: payload.superAdminPassword || undefined,
      address: newTenant.branches[0].city,
      joiningDate: '2026-12-10',
      employmentStatus: 'Permanent',
      invitationStatus: 'Accepted',
      lastActiveAt: 'Provisioned now',
    };

    const emptyDataset: TenantDashboardData = {
      kpis: {
        monthlyRevenue: 0,
        revenueDelta: 'New Workspace',
        activeOrders: 0,
        ordersPendingApproval: 0,
        openQuotations: 0,
        quotationConversionRate: '0%',
        receivablesOutstanding: 0,
        overdueInvoicesCount: 0,
        activeCustomers: 0,
        newCustomersThisMonth: 0,
        activeEmployees: 1,
        checkedInToday: 1,
        lowStockSkus: 0,
        stockUnitsOnHand: 0,
        stockValuation: 0,
        pendingTasksCount: 1,
        overdueTasksCount: 0,
        posTodaySales: 0,
        posTransactionsToday: 0,
        pendingDispatches: 0,
        myTargetAmount: 100000,
        myAchievedAmount: 0,
        directReportsTargetAmount: 500000,
        directReportsAchievedAmount: 0,
      },
      salesTrend: [
        { period: 'Jul', revenue: 0, orders: 0, quotations: 0, collections: 0 },
        { period: 'Aug', revenue: 0, orders: 0, quotations: 0, collections: 0 },
        { period: 'Sep', revenue: 0, orders: 0, quotations: 0, collections: 0 },
        { period: 'Oct', revenue: 0, orders: 0, quotations: 0, collections: 0 },
        { period: 'Nov', revenue: 0, orders: 0, quotations: 0, collections: 0 },
        { period: 'Dec', revenue: 0, orders: 0, quotations: 0, collections: 0 },
      ],
      stockTrend: [
        { period: 'W1', inbound: 0, outbound: 0, adjustments: 0 },
        { period: 'W2', inbound: 0, outbound: 0, adjustments: 0 },
      ],
      recentActivities: [
        {
          id: `${tenantId}-act-1`,
          title: 'Workspace provisioned and activated',
          detail: `Initial Company Super Admin ${payload.superAdminName} created.`,
          actor: 'Resonira Platform',
          module: 'company_settings',
          timestamp: 'Just now',
          status: 'success',
        },
      ],
      approvalQueue: [],
      tasksPreview: [
        {
          id: `${tenantId}-t1`,
          title: 'Configure branches, Company Admins, and initial staff',
          assigneeName: payload.superAdminName,
          assigneeId: superAdmin.id,
          priority: 'High',
          dueLabel: 'Today',
          status: 'Pending',
        },
      ],
      lowStockItems: [],
      notifications: [
        {
          id: `${tenantId}-n1`,
          title: 'Welcome to Resonira ERP',
          message: `${payload.name} is active. Configure employees, roles, and branding.`,
          timestamp: 'Just now',
          read: false,
          category: 'system',
          targetRoute: '/employees',
          requiredModule: 'employees',
        },
      ],
      topPerformers: [],
      storeTransactions: [],
    };

    const platCompany: PlatformCompanyRecord = {
      id: tenantId,
      code: newTenant.code,
      name: newTenant.name,
      plan: payload.plan,
      status: 'Active',
      activeUsers: 1,
      seatLimit: payload.seatsLimit,
      storageGb: 0.2,
      mrr:
        typeof payload.subscriptionPrice === 'number'
          ? payload.billingCycle === 'Annual'
            ? Math.round(payload.subscriptionPrice / 12)
            : payload.subscriptionPrice
          : payload.plan === 'Enterprise'
          ? 1450
          : payload.plan === 'Scale'
          ? 780
          : payload.plan === 'Growth'
          ? 420
          : 190,
      renewalDate: newTenant.renewalDate,
      region: payload.region,
      registeredAt: '10 Dec 2026',
    };

    const platAudit: PlatformAuditItem = {
      id: `pa-${Date.now()}`,
      actor: get().currentUser?.name ?? 'Platform Super Admin',
      action: `Onboarded tenant & created Company Super Admin (${payload.superAdminUsername})`,
      targetTenant: newTenant.name,
      category: 'Onboarding',
      timestamp: nowLabel(),
      outcome: 'Completed',
    };

    const defaultCrmOps = createDefaultCrmOpsForTenant(newTenant);
    const defaultCatTgt = createDefaultCatalogueTargetsForTenant(newTenant);
    const defaultInv = createDefaultInventoryForTenant(newTenant);
    const defaultSB = createDefaultSalesBillingForTenant(newTenant);
    const defaultSO = createDefaultStoreOpsForTenant(newTenant);
    const defaultAS = createDefaultAuditSettingsForTenant(newTenant);

    set((s) => ({
      tenants: { ...s.tenants, [tenantId]: newTenant },
      tenantDatasets: { ...s.tenantDatasets, [tenantId]: emptyDataset },
      tenantEmployees: { ...s.tenantEmployees, [tenantId]: [superAdmin] },
      tenantTeams: { ...s.tenantTeams, [tenantId]: [] },
      tenantRoleTemplates: {
        ...s.tenantRoleTemplates,
        [tenantId]: buildStandardRoleTemplates().map((tpl) => ({
          ...tpl,
          profile: {
            ...tpl.profile,
            modules: Object.fromEntries(
              Object.entries(tpl.profile.modules).filter(([key]) =>
                allowedSet.has(key as TenantModuleKey)
              )
            ) as typeof tpl.profile.modules,
          },
        })),
      },
      tenantPermissionHistory: {
        ...s.tenantPermissionHistory,
        [tenantId]: [
          {
            id: `ph-${Date.now()}`,
            timestamp: nowLabel(),
            actorName: 'Resonira Platform',
            actorRole: 'Platform Super Admin',
            targetName: superAdmin.name,
            category: 'Account Status',
            action: 'Initial Super Admin Provisioned',
            summary: `Created Company Super Admin account (${superAdmin.username}) on ${payload.plan} plan.`,
          },
        ],
      },
      tenantNotifications: { ...s.tenantNotifications, [tenantId]: emptyDataset.notifications },
      tenantNotificationPrefs: {
        ...s.tenantNotificationPrefs,
        [tenantId]: { ...DEFAULT_NOTIFICATION_PREFS },
      },
      tenantStores: { ...s.tenantStores, [tenantId]: defaultCrmOps.stores },
      tenantWarehouses: { ...s.tenantWarehouses, [tenantId]: defaultCrmOps.warehouses },
      tenantLeads: { ...s.tenantLeads, [tenantId]: defaultCrmOps.leads },
      tenantCustomers: { ...s.tenantCustomers, [tenantId]: defaultCrmOps.customers },
      tenantCalls: { ...s.tenantCalls, [tenantId]: defaultCrmOps.calls },
      activities: { ...s.activities, [tenantId]: defaultCrmOps.activities },
      tenantAttendance: { ...s.tenantAttendance, [tenantId]: defaultCrmOps.attendance },
      tenantLeaves: { ...s.tenantLeaves, [tenantId]: [] },
      tenantLeaveBalances: { ...s.tenantLeaveBalances, [tenantId]: {} },
      tenantVisits: { ...s.tenantVisits, [tenantId]: defaultCrmOps.visits },
      tenantTasks: { ...s.tenantTasks, [tenantId]: defaultCrmOps.tasks },
      tenantMeetings: { ...s.tenantMeetings, [tenantId]: defaultCrmOps.meetings },
      tenantTargetSettings: { ...s.tenantTargetSettings, [tenantId]: defaultCatTgt.targetSettings },
      tenantTargets: { ...s.tenantTargets, [tenantId]: defaultCatTgt.targets },
      tenantAttributes: { ...s.tenantAttributes, [tenantId]: defaultCatTgt.attributes },
      tenantCategories: { ...s.tenantCategories, [tenantId]: defaultCatTgt.categories },
      tenantProducts: { ...s.tenantProducts, [tenantId]: defaultCatTgt.products },
      tenantStockBalances: { ...s.tenantStockBalances, [tenantId]: defaultInv.balances },
      tenantStockMovements: { ...s.tenantStockMovements, [tenantId]: defaultInv.movements },
      tenantStockTransfers: { ...s.tenantStockTransfers, [tenantId]: defaultInv.transfers },
      tenantReorderRequests: { ...s.tenantReorderRequests, [tenantId]: [] },
      tenantQuotations: { ...s.tenantQuotations, [tenantId]: defaultSB.quotations },
      tenantSalesOrders: { ...s.tenantSalesOrders, [tenantId]: defaultSB.orders },
      tenantDispatches: { ...s.tenantDispatches, [tenantId]: defaultSB.dispatches },
      tenantInvoices: { ...s.tenantInvoices, [tenantId]: defaultSB.invoices },
      tenantPayments: { ...s.tenantPayments, [tenantId]: defaultSB.payments },
      tenantLedgerEntries: { ...s.tenantLedgerEntries, [tenantId]: defaultSB.ledger },
      tenantPosSales: { ...s.tenantPosSales, [tenantId]: defaultSO.posSales },
      tenantReturns: { ...s.tenantReturns, [tenantId]: defaultSO.returns },
      tenantCreditNotes: { ...s.tenantCreditNotes, [tenantId]: defaultSO.creditNotes },
      tenantStoreCredits: { ...s.tenantStoreCredits, [tenantId]: defaultSO.storeCredits },
      tenantDailyClosings: { ...s.tenantDailyClosings, [tenantId]: defaultSO.dailyClosings },
      tenantAuditLogs: { ...s.tenantAuditLogs, [tenantId]: defaultAS.auditLogs },
      tenantExtendedSettings: { ...s.tenantExtendedSettings, [tenantId]: defaultAS.settings },
      resolvedApprovalIds: { ...s.resolvedApprovalIds, [tenantId]: [] },
      platformCompanies: [platCompany, ...s.platformCompanies],
      platformAuditLog: [platAudit, ...s.platformAuditLog],
    }));

    get().addToast({
      title: `${newTenant.name} activated`,
      description: `Workspace ${newTenant.code} and Super Admin ${superAdmin.username} are live.`,
      tone: 'success',
    });

    return { tenantId, adminUsername: superAdmin.username };
  },

  syncTenantConfig: (tenantId, updates) => {
    const existing = get().tenants[tenantId];
    if (!existing) return;
    const updated: TenantConfig = { ...existing, ...updates };
    if (get().activeTenantId === tenantId && get().environment === 'tenant') {
      applyTenantCssVariables(updated);
    }
    set((s) => ({
      tenants: { ...s.tenants, [tenantId]: updated },
    }));
  },

  updateTenantBranding: (tenantId, updates) => {
    const existing = get().tenants[tenantId];
    if (!existing) return;
    const updated: TenantConfig = { ...existing, ...updates };
    if (get().activeTenantId === tenantId && get().environment === 'tenant') {
      applyTenantCssVariables(updated);
    }
    set((s) => ({
      tenants: { ...s.tenants, [tenantId]: updated },
      platformCompanies: s.platformCompanies.map((c) =>
        c.id === tenantId ? { ...c, name: updated.name } : c
      ),
    }));
    get().addToast({
      title: 'Company branding updated',
      description: `Applied ${updated.name} identity and accent palette across workspace.`,
      tone: 'success',
    });
  },

  upsertEmployee: (employee, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;

    // Enforce delegation ceiling if actor is Company Admin
    const enforcedPermissions =
      actor?.roleCategory === 'company_admin'
        ? clampProfileToCeiling(employee.permissions, actor.delegationCeiling, actor.permissions)
        : employee.permissions;

    const finalEmployee: EmployeeRecord = {
      ...employee,
      tenantId: tid,
      permissions: enforcedPermissions,
      invitationSentDate:
        employee.invitationStatus === 'Not Sent'
          ? undefined
          : employee.invitationSentDate ??
            (employee.invitationStatus === 'Pending Invite' ? CRM_TODAY_DATE : undefined),
    };

    set((s) => {
      const currentList = s.tenantEmployees[tid] ?? [];
      const nextList = isNew
        ? [finalEmployee, ...currentList]
        : currentList.map((e) => (e.id === finalEmployee.id ? finalEmployee : e));

      const historyEntry: PermissionHistoryEntry = {
        id: `ph-${Date.now()}`,
        timestamp: nowLabel(),
        actorName: actor?.name ?? 'Administrator',
        actorRole: actor?.roleLabel ?? 'Admin',
        targetName: finalEmployee.name,
        category: 'Employee Permission',
        action: isNew ? 'Created Employee Account' : 'Updated Employee & Permissions',
        summary: `${finalEmployee.roleLabel} • ${finalEmployee.designation} (${finalEmployee.branchName ?? 'HQ'})`,
      };

      return {
        tenantEmployees: { ...s.tenantEmployees, [tid]: nextList },
        tenantPermissionHistory: {
          ...s.tenantPermissionHistory,
          [tid]: [historyEntry, ...(s.tenantPermissionHistory[tid] ?? [])],
        },
        currentUser:
          s.currentUser?.id === finalEmployee.id ? finalEmployee : s.currentUser,
      };
    });

    get().addToast({
      title: isNew ? `Employee ${finalEmployee.name} created` : `Updated ${finalEmployee.name}`,
      description: isNew
        ? `Login "${finalEmployee.username}" ready (${finalEmployee.invitationStatus}).`
        : 'Profile and effective permissions saved.',
      tone: 'success',
    });
  },

  toggleEmployeeStatus: (employeeId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const list = get().tenantEmployees[tid] ?? [];
    const target = list.find((e) => e.id === employeeId);
    if (!target) return;

    const nextStatus: 'active' | 'inactive' =
      target.status === 'active' ? 'inactive' : 'active';

    set((s) => ({
      tenantEmployees: {
        ...s.tenantEmployees,
        [tid]: (s.tenantEmployees[tid] ?? []).map((e) =>
          e.id === employeeId ? { ...e, status: nextStatus } : e
        ),
      },
      tenantPermissionHistory: {
        ...s.tenantPermissionHistory,
        [tid]: [
          {
            id: `ph-${Date.now()}`,
            timestamp: nowLabel(),
            actorName: actor?.name ?? 'Administrator',
            actorRole: actor?.roleLabel ?? 'Admin',
            targetName: target.name,
            category: 'Account Status',
            action: nextStatus === 'active' ? 'Activated Account' : 'Deactivated Account',
            summary: `${target.employeeCode} status changed to ${nextStatus}.`,
          },
          ...(s.tenantPermissionHistory[tid] ?? []),
        ],
      },
    }));

    get().addToast({
      title: `${target.name} ${nextStatus === 'active' ? 'activated' : 'deactivated'}`,
      description: 'Status change logged in permission audit history.',
      tone: nextStatus === 'active' ? 'success' : 'warning',
    });
  },

  resendEmployeeInvitation: (employeeId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const target = (get().tenantEmployees[tid] ?? []).find((e) => e.id === employeeId);
    if (!target) return;

    const sentStamp = `${CRM_TODAY_DATE} • ${new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    set((s) => ({
      tenantEmployees: {
        ...s.tenantEmployees,
        [tid]: (s.tenantEmployees[tid] ?? []).map((e) =>
          e.id === employeeId
            ? {
                ...e,
                invitationStatus: 'Pending Invite',
                invitationSentDate: sentStamp,
              }
            : e
        ),
      },
      tenantPermissionHistory: {
        ...s.tenantPermissionHistory,
        [tid]: [
          {
            id: `ph-${Date.now()}`,
            timestamp: nowLabel(),
            actorName: actor?.name ?? 'Administrator',
            actorRole: actor?.roleLabel ?? 'Admin',
            targetName: target.name,
            category: 'Account Status',
            action: 'Resent Workspace Invitation',
            summary: `Invitation link re-issued to ${target.email || target.username} (${sentStamp}).`,
          },
          ...(s.tenantPermissionHistory[tid] ?? []),
        ],
      },
    }));

    get().addToast({
      title: 'Invitation resent successfully.',
      description: `Login setup link queued for ${target.name} (${target.email || target.username}).`,
      tone: 'success',
    });
  },

  updateEmployeePermissions: (employeeId, permissions, assignedRoles) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const target = (get().tenantEmployees[tid] ?? []).find((e) => e.id === employeeId);
    if (!target) return;

    const enforced =
      actor?.roleCategory === 'company_admin'
        ? clampProfileToCeiling(permissions, actor.delegationCeiling, actor.permissions)
        : permissions;

    set((s) => {
      const updatedEmp: EmployeeRecord = {
        ...target,
        permissions: enforced,
        assignedRoles: assignedRoles ?? target.assignedRoles,
      };
      return {
        tenantEmployees: {
          ...s.tenantEmployees,
          [tid]: (s.tenantEmployees[tid] ?? []).map((e) =>
            e.id === employeeId ? updatedEmp : e
          ),
        },
        tenantPermissionHistory: {
          ...s.tenantPermissionHistory,
          [tid]: [
            {
              id: `ph-${Date.now()}`,
              timestamp: nowLabel(),
              actorName: actor?.name ?? 'Administrator',
              actorRole: actor?.roleLabel ?? 'Admin',
              targetName: target.name,
              category: 'Employee Permission',
              action: 'Modified Module & Scope Permissions',
              summary: `Updated permissions${actor?.roleCategory === 'company_admin' ? ' (enforced within Admin delegation ceiling)' : ''}.`,
            },
            ...(s.tenantPermissionHistory[tid] ?? []),
          ],
        },
        currentUser: s.currentUser?.id === employeeId ? updatedEmp : s.currentUser,
      };
    });

    get().addToast({
      title: `Permissions updated for ${target.name}`,
      description: 'Changes logged and applied across navigation, search, and reports.',
      tone: 'success',
    });
  },

  upsertCompanyAdmin: (params) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const tenant = get().tenants[tid];
    const list = get().tenantEmployees[tid] ?? [];
    const existing = params.id ? list.find((e) => e.id === params.id) : undefined;
    if (!actor || actor.roleCategory !== 'company_super_admin') {
      get().addToast({
        title: 'Above your limit',
        description: 'Only the Company Super Admin can create or edit Company Admins.',
        tone: 'error',
      });
      return existing ?? list[0];
    }
    const branch = tenant?.branches.find((b) => b.id === params.branchId) ?? tenant?.branches[0];

    const initials = params.name
      .split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const adminRecord: EmployeeRecord = existing
      ? {
          ...existing,
          name: params.name,
          email: params.email,
          username: params.username,
          employeeCode: params.employeeCode,
          designation: params.designation,
          branchId: branch?.id,
          branchName: branch?.name,
          roleLabel: params.roleLabel,
          password: params.password ?? existing.password,
          permissions: params.permissions,
          delegationCeiling: params.delegationCeiling,
          avatarInitials: initials || existing.avatarInitials,
        }
      : {
          id: `${tid}-u-ca-${Date.now().toString(36)}`,
          tenantId: tid,
          environment: 'tenant',
          employeeCode: params.employeeCode,
          name: params.name,
          email: params.email,
          username: params.username,
          avatarInitials: initials || 'CA',
          designation: params.designation,
          branchId: branch?.id,
          branchName: branch?.name,
          reportingManagerId: actor.id,
          reportingManagerName: actor.name,
          roleCategory: 'company_admin',
          roleLabel: params.roleLabel,
          assignedRoles: [params.roleLabel],
          password: params.password,
          permissions: params.permissions,
          delegationCeiling: params.delegationCeiling,
          status: 'active',
          phone: '+1 (555) 019-2000',
          address: branch?.city ?? 'HQ',
          joiningDate: '2026-12-10',
          employmentStatus: 'Permanent',
          invitationStatus: 'Accepted',
          lastActiveAt: 'Ready to sign in',
        };

    set((s) => {
      const nextList = existing
        ? (s.tenantEmployees[tid] ?? []).map((e) => (e.id === adminRecord.id ? adminRecord : e))
        : [adminRecord, ...(s.tenantEmployees[tid] ?? [])];

      return {
        tenantEmployees: { ...s.tenantEmployees, [tid]: nextList },
        tenantPermissionHistory: {
          ...s.tenantPermissionHistory,
          [tid]: [
            {
              id: `ph-${Date.now()}`,
              timestamp: nowLabel(),
              actorName: actor?.name ?? 'Company Super Admin',
              actorRole: actor?.roleLabel ?? 'Company Super Admin',
              targetName: adminRecord.name,
              category: 'Admin Delegation',
              action: existing ? 'Updated Admin Authority & Ceiling' : 'Created Delegated Company Admin',
              summary: `${adminRecord.roleLabel} • Sales Reports: ${
                adminRecord.permissions.specialCapabilities.viewSalesReports ? 'Granted' : 'Denied'
              } • Finance: ${
                adminRecord.permissions.specialCapabilities.viewFinancialInfo ? 'Granted' : 'Denied'
              } • Delegate: ${
                adminRecord.permissions.specialCapabilities.delegatePermissions ? 'Yes' : 'No'
              }`,
            },
            ...(s.tenantPermissionHistory[tid] ?? []),
          ],
        },
        currentUser: s.currentUser?.id === adminRecord.id ? adminRecord : s.currentUser,
      };
    });

    get().addToast({
      title: existing
        ? `Updated authority for ${adminRecord.name}`
        : `Company Admin ${adminRecord.name} created`,
      description: `Credentials issued for username "${adminRecord.username}".`,
      tone: 'success',
    });

    return adminRecord;
  },

  upsertTeam: (team, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const canManageTeams =
      actor?.roleCategory === 'company_super_admin' ||
      actor?.roleCategory === 'company_admin' ||
      actor?.roleCategory === 'sales_manager' ||
      actor?.roleCategory === 'field_sales_manager' ||
      Boolean(
        actor?.permissions.modules.employees?.actions.some((a) =>
          ['create', 'edit', 'manage'].includes(a)
        )
      );
    if (!canManageTeams) {
      get().addToast({
        title: 'Permission required',
        description: 'Only authorized administrators or managers can create or edit teams.',
        tone: 'warning',
      });
      return { ok: false, error: 'Unauthorized to manage teams.' };
    }
    const existingList = get().tenantTeams[tid] ?? [];
    const existing = !isNew ? existingList.find((t) => t.id === team.id) : undefined;
    const dup = existingList.some(
      (t) =>
        t.id !== team.id &&
        t.name.trim().toLowerCase() === team.name.trim().toLowerCase()
    );
    if (dup) {
      get().addToast({
        title: 'Duplicate team name',
        description: `A team named "${team.name.trim()}" already exists.`,
        tone: 'warning',
      });
      return { ok: false, error: 'Duplicate team name.' };
    }
    const prevMembers = new Set(existing?.memberIds ?? []);
    const addedMembers = team.memberIds.filter((id) => !prevMembers.has(id));
    const cleaned: TeamRecord = {
      ...team,
      name: team.name.trim(),
      description: team.description?.trim(),
      createdBy: existing?.createdBy ?? actor?.name ?? 'System',
      createdAt: existing?.createdAt ?? nowLabel(),
    };
    set((s) => {
      const list = s.tenantTeams[tid] ?? [];
      const nextTeams = isNew
        ? [cleaned, ...list]
        : list.map((t) => (t.id === cleaned.id ? cleaned : t));
      const newNotif: NotificationItem | null =
        addedMembers.length > 0
          ? {
              id: `notif-team-${Date.now().toString(36)}`,
              title: `Added to team "${cleaned.name}"`,
              message: `${addedMembers.length} member(s) assigned by ${actor?.name ?? 'Admin'}.`,
              timestamp: 'Just now',
              read: false,
              category: 'system',
              targetRoute: '/employees?tab=teams',
              requiredModule: 'employees',
            }
          : null;
      return {
        tenantTeams: { ...s.tenantTeams, [tid]: nextTeams },
        tenantNotifications: newNotif
          ? {
              ...s.tenantNotifications,
              [tid]: [newNotif, ...(s.tenantNotifications[tid] ?? [])],
            }
          : s.tenantNotifications,
      };
    });
    get().logTenantAudit({
      action: isNew ? `Created Team "${cleaned.name}"` : `Updated Team "${cleaned.name}"`,
      module: 'Organization',
      recordRef: cleaned.id,
      outcome: 'Success',
      changeSummary: `${cleaned.memberIds.length} member(s)${cleaned.leadName ? ` • Lead: ${cleaned.leadName}` : ''}`,
    });
    get().addToast({
      title: isNew ? `Team "${cleaned.name}" created` : `Team "${cleaned.name}" updated`,
      description: `${cleaned.memberIds.length} employee(s) in team.`,
      tone: 'success',
    });
    return { ok: true };
  },

  deleteTeam: (teamId) => {
    const tid = get().activeTenantId;
    const existing = (get().tenantTeams[tid] ?? []).find((t) => t.id === teamId);
    if (!existing) return;
    set((s) => ({
      tenantTeams: {
        ...s.tenantTeams,
        [tid]: (s.tenantTeams[tid] ?? []).filter((t) => t.id !== teamId),
      },
    }));
    get().logTenantAudit({
      action: `Removed Team "${existing.name}"`,
      module: 'Organization',
      recordRef: teamId,
      outcome: 'Success',
      changeSummary: `Removed team with ${existing.memberIds.length} member(s).`,
    });
    get().addToast({
      title: `Team "${existing.name}" removed`,
      tone: 'info',
    });
  },

  saveRoleTemplate: (template, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const enforced =
      actor?.roleCategory === 'company_admin'
        ? clampProfileToCeiling(template.profile, actor.delegationCeiling, actor.permissions)
        : template.profile;

    const finalTemplate: RoleTemplate = { ...template, profile: enforced };

    set((s) => {
      const list = s.tenantRoleTemplates[tid] ?? [];
      const nextList = isNew
        ? [finalTemplate, ...list]
        : list.map((r) => (r.id === finalTemplate.id ? finalTemplate : r));
      return {
        tenantRoleTemplates: { ...s.tenantRoleTemplates, [tid]: nextList },
        tenantPermissionHistory: {
          ...s.tenantPermissionHistory,
          [tid]: [
            {
              id: `ph-${Date.now()}`,
              timestamp: nowLabel(),
              actorName: actor?.name ?? 'Administrator',
              actorRole: actor?.roleLabel ?? 'Admin',
              targetName: finalTemplate.name,
              category: 'Role Template',
              action: isNew ? 'Created Custom Role Template' : 'Updated Role Template',
              summary: finalTemplate.description,
            },
            ...(s.tenantPermissionHistory[tid] ?? []),
          ],
        },
      };
    });

    get().addToast({
      title: isNew ? `Role "${finalTemplate.name}" created` : `Role "${finalTemplate.name}" updated`,
      description: 'Permission matrix saved and logged.',
      tone: 'success',
    });
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 3 Actions                             */
  /* ---------------------------------------------------------------------- */

  upsertBranch: (branch, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const t = s.tenants[tid];
      if (!t) return s;
      const nextBranches = isNew
        ? [branch, ...t.branches]
        : t.branches.map((b) => (b.id === branch.id ? branch : b));
      return {
        tenants: { ...s.tenants, [tid]: { ...t, branches: nextBranches } },
      };
    });
    get().addToast({
      title: isNew ? `Branch "${branch.name}" added` : `Updated branch "${branch.name}"`,
      tone: 'success',
    });
  },

  upsertStore: (store, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const list = s.tenantStores[tid] ?? [];
      return {
        tenantStores: {
          ...s.tenantStores,
          [tid]: isNew ? [store, ...list] : list.map((st) => (st.id === store.id ? store : st)),
        },
      };
    });
    get().addToast({
      title: isNew ? `Store "${store.name}" added` : `Updated store "${store.name}"`,
      tone: 'success',
    });
  },

  upsertWarehouse: (wh, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const list = s.tenantWarehouses[tid] ?? [];
      return {
        tenantWarehouses: {
          ...s.tenantWarehouses,
          [tid]: isNew ? [wh, ...list] : list.map((w) => (w.id === wh.id ? wh : w)),
        },
      };
    });
    get().addToast({
      title: isNew ? `Warehouse "${wh.name}" added` : `Updated warehouse "${wh.name}"`,
      tone: 'success',
    });
  },

  upsertLead: (lead, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before adding or editing leads.',
        tone: 'error',
      });
      return;
    }
    set((s) => {
      const list = s.tenantLeads[tid] ?? [];
      const acts = s.activities[tid] ?? [];
      const nextActs: CrmActivityRecord[] = isNew
        ? [
            {
              id: `${tid}-act-ld-note-${Date.now().toString(36)}`,
              type: 'note',
              targetType: 'lead',
              leadId: lead.id,
              leadName: lead.companyName ? `${lead.leadName} (${lead.companyName})` : lead.leadName,
              customerId: '',
              customerName: lead.companyName || lead.leadName,
              employeeId: actor?.id ?? lead.assignedEmployeeId,
              employeeName: actor?.name ?? lead.assignedEmployeeName,
              branchId: lead.branchId,
              title: 'Lead Created',
              description: `Lead ${lead.code} created from ${lead.leadSource}. Assigned to ${lead.assignedEmployeeName}.`,
              date: CRM_TODAY_DATE,
              time: nowLabel(),
              timestamp: nowLabel(),
              userEntered: true,
            },
            ...acts,
          ]
        : acts;
      return {
        tenantLeads: {
          ...s.tenantLeads,
          [tid]: isNew ? [lead, ...list] : list.map((l) => (l.id === lead.id ? lead : l)),
        },
        activities: {
          ...s.activities,
          [tid]: nextActs,
        },
      };
    });
    get().logTenantAudit({
      action: isNew ? 'Create Lead' : 'Update Lead',
      module: 'Leads',
      recordRef: lead.code,
      outcome: 'Success',
      changeSummary: `${isNew ? 'Created' : 'Updated'} lead "${lead.leadName}" (${lead.status})`,
    });
    get().addToast({
      title: isNew ? 'Lead created' : 'Lead updated',
      description: `${lead.leadName}${lead.companyName ? ` • ${lead.companyName}` : ''}`,
      tone: 'success',
    });
  },

  updateLeadStatus: (leadId, status, lostReason) => {
    const tid = get().activeTenantId;
    const lead = (get().tenantLeads[tid] ?? []).find((l) => l.id === leadId);
    if (!lead) return;
    set((s) => ({
      tenantLeads: {
        ...s.tenantLeads,
        [tid]: (s.tenantLeads[tid] ?? []).map((l) =>
          l.id === leadId
            ? {
                ...l,
                status,
                lostReason: status === 'Lost' ? (lostReason?.trim() || l.lostReason || 'Marked as lost') : l.lostReason,
              }
            : l
        ),
      },
    }));
    get().logTenantAudit({
      action: 'Update Lead Status',
      module: 'Leads',
      recordRef: lead.code,
      outcome: 'Success',
      changeSummary: `Lead "${lead.leadName}" status changed from ${lead.status} to ${status}${lostReason ? ` (${lostReason})` : ''}`,
    });
    get().addToast({
      title: `Lead marked ${status}`,
      description: lead.leadName,
      tone: status === 'Lost' ? 'warning' : 'success',
    });
  },

  addLeadNote: ({ leadId, title, description }) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    const lead = (get().tenantLeads[tid] ?? []).find((l) => l.id === leadId);
    if (!lead || !user) return;
    const noteAct: CrmActivityRecord = {
      id: `${tid}-act-ld-note-${Date.now().toString(36)}`,
      type: 'note',
      targetType: 'lead',
      leadId: lead.id,
      leadName: lead.companyName ? `${lead.leadName} (${lead.companyName})` : lead.leadName,
      customerId: '',
      customerName: lead.companyName || lead.leadName,
      employeeId: user.id,
      employeeName: user.name,
      branchId: lead.branchId,
      title: title.trim() || 'Lead Note',
      description: description.trim(),
      date: CRM_TODAY_DATE,
      timestamp: nowLabel(),
      userEntered: true,
    };
    set((s) => ({
      activities: {
        ...s.activities,
        [tid]: [noteAct, ...(s.activities[tid] ?? [])],
      },
    }));
    get().addToast({
      title: 'Note added to lead',
      tone: 'success',
    });
  },

  convertLeadToCustomer: (leadId, details) => {
    const tid = get().activeTenantId;
    const tenant = get().tenants[tid];
    const lead = (get().tenantLeads[tid] ?? []).find((l) => l.id === leadId);
    if (!lead || lead.status === 'Converted') return null;

    const existingCusts = get().tenantCustomers[tid] ?? [];
    const employees = get().tenantEmployees[tid] ?? [];
    const newCustId = `${tid}-c-${Date.now().toString(36)}`;
    const custCode = `CUST-${(tenant?.code ?? tid).slice(0, 3).toUpperCase()}-${100 + existingCusts.length + 1}`;
    const businessName = details?.businessName?.trim() || lead.companyName?.trim() || lead.leadName;
    const branch = tenant?.branches.find((b) => b.id === lead.branchId);
    const assignedEmpId = details?.assignedEmployeeId || lead.assignedEmployeeId;
    const assignedEmp = employees.find((e) => e.id === assignedEmpId);
    const assignedEmpName = assignedEmp?.name ?? lead.assignedEmployeeName;

    const newCustomer: CustomerRecord = {
      id: newCustId,
      code: custCode,
      businessName,
      contactPerson: lead.leadName,
      category: details?.category?.trim() || 'Retail Partner',
      phone: lead.mobileNumber,
      email: lead.email ?? '',
      address: details?.address?.trim() ?? '',
      city: details?.city?.trim() || branch?.city || '',
      state: details?.state?.trim() || branch?.state || undefined,
      taxId: details?.taxId?.trim().toUpperCase() ?? '',
      assignedEmployeeId: assignedEmpId,
      assignedEmployeeName: assignedEmpName,
      branchId: lead.branchId,
      status: 'Active',
      tags: ['Converted Lead', lead.leadSource],
      notes: details?.notes?.trim() ?? lead.notes,
      createdAt: CRM_TODAY_DATE,
      convertedFromLeadId: lead.id,
      convertedFromLeadCode: lead.code,
      leadSource: lead.leadSource,
      leadConvertedAt: CRM_TODAY_DATE,
    };

    const actor = get().currentUser;
    const conversionNote: CrmActivityRecord = {
      id: `${tid}-act-conv-${Date.now().toString(36)}`,
      type: 'note',
      targetType: 'customer',
      leadId: lead.id,
      leadName: lead.companyName ? `${lead.leadName} (${lead.companyName})` : lead.leadName,
      customerId: newCustId,
      customerName: businessName,
      employeeId: actor?.id ?? lead.assignedEmployeeId,
      employeeName: actor?.name ?? lead.assignedEmployeeName,
      branchId: lead.branchId,
      title: `Converted from Lead ${lead.code}`,
      description: `Lead "${lead.leadName}" (Source: ${lead.leadSource}) converted to Customer ${custCode}. All call and follow-up history preserved.`,
      date: CRM_TODAY_DATE,
      time: nowLabel(),
      timestamp: nowLabel(),
      userEntered: true,
    };

    set((s) => ({
      tenantCustomers: {
        ...s.tenantCustomers,
        [tid]: [newCustomer, ...(s.tenantCustomers[tid] ?? [])],
      },
      tenantLeads: {
        ...s.tenantLeads,
        [tid]: (s.tenantLeads[tid] ?? []).map((l) =>
          l.id === lead.id
            ? {
                ...l,
                status: 'Converted',
                convertedCustomerId: newCustId,
                convertedAt: CRM_TODAY_DATE,
              }
            : l
        ),
      },
      // Preserve call and follow-up history by linking existing lead records to the new customer
      tenantCalls: {
        ...s.tenantCalls,
        [tid]: (s.tenantCalls[tid] ?? []).map((c) =>
          c.leadId === lead.id
            ? { ...c, customerId: newCustId, customerName: businessName }
            : c
        ),
      },
      activities: {
        ...s.activities,
        [tid]: [
          conversionNote,
          ...(s.activities[tid] ?? []).map((a) =>
            a.leadId === lead.id
              ? { ...a, customerId: newCustId, customerName: businessName }
              : a
          ),
        ],
      },
    }));

    get().logTenantAudit({
      action: 'Convert Lead to Customer',
      module: 'Leads',
      recordRef: `${lead.code} -> ${custCode}`,
      outcome: 'Success',
      changeSummary: `Converted lead "${lead.leadName}" to customer "${businessName}" (${custCode}) with full call & follow-up history.`,
    });

    get().addToast({
      title: 'Lead converted to Customer',
      description: `${businessName} (${custCode}) created with full call & follow-up history.`,
      tone: 'success',
    });

    return newCustomer;
  },

  upsertCustomer: (customer, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before adding or editing customers.',
        tone: 'error',
      });
      return;
    }
    set((s) => {
      const list = s.tenantCustomers[tid] ?? [];
      const acts = s.activities[tid] ?? [];
      const nextActs: CrmActivityRecord[] = isNew
        ? [
            {
              id: `${tid}-act-note-${Date.now().toString(36)}`,
              type: 'note',
              customerId: customer.id,
              customerName: customer.businessName,
              employeeId: actor?.id ?? customer.assignedEmployeeId,
              employeeName: actor?.name ?? customer.assignedEmployeeName,
              branchId: customer.branchId,
              title: 'Customer Account Created',
              description: `${customer.category} account opened (${customer.code}). Contact: ${customer.contactPerson}.`,
              date: CRM_TODAY_DATE,
              time: 'Just now',
              timestamp: nowLabel(),
              userEntered: true,
            },
            ...acts,
          ]
        : acts;
      return {
        tenantCustomers: {
          ...s.tenantCustomers,
          [tid]: isNew ? [customer, ...list] : list.map((c) => (c.id === customer.id ? customer : c)),
        },
        activities: {
          ...s.activities,
          [tid]: nextActs,
        },
      };
    });
    get().addToast({
      title: isNew ? `Customer "${customer.businessName}" created` : `Updated "${customer.businessName}"`,
      tone: 'success',
    });
  },

  reassignCustomerOwner: (customerId, employeeId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const emp = (get().tenantEmployees[tid] ?? []).find((e) => e.id === employeeId);
    const cust = (get().tenantCustomers[tid] ?? []).find((c) => c.id === customerId);
    if (!emp || !cust) return;

    const noteAct: CrmActivityRecord = {
      id: `${tid}-act-note-${Date.now().toString(36)}`,
      type: 'note',
      customerId: cust.id,
      customerName: cust.businessName,
      employeeId: actor?.id ?? emp.id,
      employeeName: actor?.name ?? emp.name,
      branchId: cust.branchId,
      title: `Owner Reassigned to ${emp.name}`,
      description: `Account ownership transferred from ${cust.assignedEmployeeName} to ${emp.name}.`,
      date: CRM_TODAY_DATE,
      timestamp: nowLabel(),
      userEntered: true,
    };

    set((s) => ({
      tenantCustomers: {
        ...s.tenantCustomers,
        [tid]: (s.tenantCustomers[tid] ?? []).map((c) =>
          c.id === customerId
            ? { ...c, assignedEmployeeId: emp.id, assignedEmployeeName: emp.name }
            : c
        ),
      },
      activities: {
        ...s.activities,
        [tid]: [noteAct, ...(s.activities[tid] ?? [])],
      },
    }));

    get().addToast({
      title: `Reassigned "${cust.businessName}"`,
      description: `New owner: ${emp.name}`,
      tone: 'success',
    });
  },

  importCustomerContacts: (contacts) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    const existing = get().tenantCustomers[tid] ?? [];
    const tenant = get().tenants[tid];
    const baseNum = existing.length + 110;
    const importedCustomers: CustomerRecord[] = [];
    const importedActs: CrmActivityRecord[] = [];

    contacts.forEach((item, idx) => {
      const custId = `${tid}-c-imp-${Date.now().toString(36)}-${idx}`;
      const code = `CUST-${(tenant?.code ?? 'RES').slice(0, 3)}-${baseNum + idx}`;
      const source = item.sourceLabel ?? 'Mobile App Contact Preview';
      const ownerId = item.assignedEmployeeId || user?.id || `${tid}-u-se`;
      const ownerName = item.assignedEmployeeName || user?.name || 'Sales Executive';
      importedCustomers.push({
        id: custId,
        code,
        businessName: item.businessName,
        contactPerson: item.contactPerson,
        category: item.category,
        phone: item.phone,
        email: item.email,
        address: item.address ?? '',
        city: item.city,
        state: item.state,
        taxId: item.taxId ?? '',
        assignedEmployeeId: ownerId,
        assignedEmployeeName: ownerName,
        branchId: user?.branchId ?? tenant?.branches[0]?.id ?? `${tid}-b1`,
        status: item.status ?? 'Active',
        leadSource: item.sourceLabel ?? 'Direct Enquiry',
        tags: ['Imported Contact'],
        notes: `Imported via ${source}.`,
        createdAt: CRM_TODAY_DATE,
      });
      importedActs.push({
        id: `${tid}-act-note-imp-${Date.now().toString(36)}-${idx}`,
        type: 'note',
        customerId: custId,
        customerName: item.businessName,
        employeeId: ownerId,
        employeeName: ownerName,
        branchId: user?.branchId ?? `${tid}-b1`,
        title: `Imported via ${source}`,
        description: `Primary contact ${item.contactPerson} (${item.phone}) added after review.`,
        date: CRM_TODAY_DATE,
        timestamp: nowLabel(),
        userEntered: true,
      });
    });

    set((s) => ({
      tenantCustomers: {
        ...s.tenantCustomers,
        [tid]: [...importedCustomers, ...(s.tenantCustomers[tid] ?? [])],
      },
      activities: {
        ...s.activities,
        [tid]: [...importedActs, ...(s.activities[tid] ?? [])],
      },
    }));

    get().logTenantAudit({
      action: 'Imported Customer Contacts',
      module: 'Customers',
      recordRef: `CUST-${(tenant?.code ?? 'RES').slice(0, 3)}`,
      outcome: 'Success',
      changeSummary: `Imported ${importedCustomers.length} customer accounts (${contacts[0]?.sourceLabel ?? 'Mobile App Contact Preview'}).`,
    });

    get().addToast({
      title: `${importedCustomers.length} contact${importedCustomers.length === 1 ? '' : 's'} imported`,
      description: 'Added to Customer CRM and activity timeline.',
      tone: 'success',
    });

    return importedCustomers.length;
  },

  addCallLog: (call, createFollowUpTask) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before logging customer calls.',
        tone: 'error',
      });
      return;
    }
    const callDate = call.callDate ?? CRM_TODAY_DATE;
    const followUpTime = call.followUpTime ?? '11:00';
    const branchId = get().currentUser?.branchId ?? `${tid}-b1`;
    const targetType = call.targetType ?? (call.leadId ? 'lead' : 'customer');
    const displayName =
      targetType === 'lead'
        ? call.leadName || call.customerName
        : call.customerName;
    let finalCall: CallLogRecord = {
      ...call,
      targetType,
      callDate,
      followUpTime,
    };
    const newActivities: CrmActivityRecord[] = [];
    let followUpActId: string | undefined = call.linkedFollowUpActivityId;

    // Never create duplicate follow-ups if already linked to an existing follow-up
    if (createFollowUpTask && call.followUpDate && !followUpActId) {
      followUpActId = `${tid}-act-fu-${Date.now().toString(36)}`;
      const fuEmpId = call.followUpAssignedEmployeeId || call.employeeId;
      const fuEmpName = call.followUpAssignedEmployeeName || call.employeeName;

      finalCall = {
        ...finalCall,
        linkedFollowUpActivityId: followUpActId,
        followUpCompleted: false,
      };

      newActivities.push({
        id: followUpActId,
        type: 'follow_up',
        eventCategory: 'Follow-up',
        targetType,
        leadId: call.leadId,
        leadName: call.leadName,
        customerId: call.customerId,
        customerName: displayName,
        employeeId: fuEmpId,
        employeeName: fuEmpName,
        branchId,
        title: `Follow-up: ${displayName}`,
        description:
          call.followUpNotes?.trim() ||
          call.remarks?.trim() ||
          `Scheduled after "${call.outcome}" call on ${callDate}.`,
        date: call.followUpDate,
        time: followUpTime,
        timestamp: `Due ${call.followUpDate} ${followUpTime}`,
        reminderSet: call.reminderSet ?? true,
        status: 'Pending',
        linkedCallId: finalCall.id,
      });
    }

    newActivities.push({
      id: `${tid}-act-call-${Date.now().toString(36)}`,
      type: 'call',
      targetType,
      leadId: call.leadId,
      leadName: call.leadName,
      customerId: call.customerId,
      customerName: displayName,
      employeeId: call.employeeId,
      employeeName: call.employeeName,
      branchId,
      title: `Outbound Call — ${call.outcome} (${call.durationLabel})`,
      description: call.remarks || 'User-entered call outcome logged.',
      date: callDate,
      time: nowLabel(),
      timestamp: call.timestamp || nowLabel(),
      outcome: call.outcome,
      durationLabel: call.durationLabel,
      userEntered: true,
      linkedCallId: finalCall.id,
      linkedFollowUpId: followUpActId,
    });

    set((s) => ({
      tenantCalls: {
        ...s.tenantCalls,
        [tid]: [finalCall, ...(s.tenantCalls[tid] ?? [])],
      },
      activities: {
        ...s.activities,
        [tid]: [...newActivities, ...(s.activities[tid] ?? [])],
      },
    }));

    get().addToast({
      title: `Call logged (${call.outcome})`,
      description: createFollowUpTask
        ? 'Call and follow-up saved together.'
        : 'User-entered call record saved.',
      tone: 'success',
    });
  },

  addCustomerNote: ({ customerId, title, description }) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    const cust = (get().tenantCustomers[tid] ?? []).find((c) => c.id === customerId);
    if (!cust || !user) return;

    const noteAct: CrmActivityRecord = {
      id: `${tid}-act-note-${Date.now().toString(36)}`,
      type: 'note',
      customerId: cust.id,
      customerName: cust.businessName,
      employeeId: user.id,
      employeeName: user.name,
      branchId: cust.branchId,
      title: title.trim() || 'Account Note',
      description: description.trim(),
      date: CRM_TODAY_DATE,
      timestamp: nowLabel(),
      userEntered: true,
    };

    set((s) => ({
      activities: {
        ...s.activities,
        [tid]: [noteAct, ...(s.activities[tid] ?? [])],
      },
    }));

    get().addToast({
      title: 'Note added to customer timeline',
      tone: 'success',
    });
  },

  addFollowUpActivity: ({ targetType, leadId, customerId, employeeId, title, description, date, time, reminderSet }) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    const employees = get().tenantEmployees[tid] ?? [];
    const lead = leadId ? (get().tenantLeads[tid] ?? []).find((l) => l.id === leadId) : undefined;
    const cust = customerId ? (get().tenantCustomers[tid] ?? []).find((c) => c.id === customerId) : undefined;
    if ((!lead && !cust) || !user) return;

    const resolvedTargetType: 'lead' | 'customer' = targetType ?? (lead ? 'lead' : 'customer');
    const assignedEmp = employeeId
      ? employees.find((e) => e.id === employeeId) ?? (user.id === employeeId ? user : undefined)
      : undefined;
    const empId = assignedEmp?.id ?? user.id;
    const empName = assignedEmp?.name ?? user.name;
    const displayName = lead
      ? lead.companyName
        ? `${lead.leadName} (${lead.companyName})`
        : lead.leadName
      : cust!.businessName;

    const fuAct: CrmActivityRecord = {
      id: `${tid}-act-fu-${Date.now().toString(36)}`,
      type: 'follow_up',
      eventCategory: 'Follow-up',
      targetType: resolvedTargetType,
      leadId: lead?.id,
      leadName: lead ? displayName : undefined,
      customerId: cust?.id ?? '',
      customerName: cust?.businessName ?? (lead?.companyName || lead?.leadName || displayName),
      employeeId: empId,
      employeeName: empName,
      branchId: lead?.branchId ?? cust?.branchId ?? user.branchId ?? `${tid}-b1`,
      title: title.trim() || `Follow-up: ${displayName}`,
      description: description.trim() || 'Scheduled follow-up.',
      date,
      time: time || '11:00',
      timestamp: `Due ${date} ${time || '11:00'}`,
      reminderSet,
      status: 'Pending',
    };

    set((s) => ({
      activities: {
        ...s.activities,
        [tid]: [fuAct, ...(s.activities[tid] ?? [])],
      },
    }));

    get().addToast({
      title: 'Follow-up scheduled',
      description: `${displayName} • Due ${date} at ${time || '11:00'}`,
      tone: 'success',
    });
  },

  completeFollowUpActivity: (activityId, completionNotes) => {
    const tid = get().activeTenantId;
    const target = (get().activities[tid] ?? []).find((a) => a.id === activityId);
    if (!target) return;

    const doneLabel = `Completed ${nowLabel()}`;
    set((s) => ({
      activities: {
        ...s.activities,
        [tid]: (s.activities[tid] ?? []).map((a) =>
          a.id === activityId
            ? {
                ...a,
                status: 'Completed',
                completedAt: doneLabel,
                completionNotes: completionNotes?.trim() || a.completionNotes || 'Follow-up completed',
                timestamp: doneLabel,
              }
            : a
        ),
      },
      tenantCalls: {
        ...s.tenantCalls,
        [tid]: (s.tenantCalls[tid] ?? []).map((c) =>
          c.linkedFollowUpActivityId === activityId ||
          (target.linkedCallId && c.id === target.linkedCallId)
            ? { ...c, followUpCompleted: true }
            : c
        ),
      },
      tenantTasks: {
        ...s.tenantTasks,
        [tid]: (s.tenantTasks[tid] ?? []).map((t) =>
          t.id === target.linkedTaskId
            ? {
                ...t,
                status: 'Completed',
                completionRemarks: completionNotes?.trim() || 'Completed from customer follow-ups',
                updatedAt: nowLabel(),
              }
            : t
        ),
      },
    }));

    get().addToast({
      title: 'Follow-up marked complete',
      description: 'Customer timeline, Follow-ups tab, and Calls log updated.',
      tone: 'success',
    });
  },

  openShiftGateModal: (mode, message) => {
    set({
      shiftGateModal: {
        open: true,
        mode,
        message:
          message ??
          (mode === 'SHIFT_CHECKED_OUT'
            ? "You have already checked out for today's shift. Actions are disabled until your next shift check-in."
            : 'Please check in first before adding, updating, or deleting details.'),
      },
    });
  },

  closeShiftGateModal: () => {
    set({ shiftGateModal: null });
  },

  updateCurrentUserProfile: (fields) => {
    set((s) => {
      if (!s.currentUser) return {};
      const nextName = fields.name ?? s.currentUser.name;
      const parts = nextName.trim().split(/\s+/).filter(Boolean);
      const nextInitials =
        parts.length >= 2
          ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
          : (parts[0] ?? s.currentUser.name).slice(0, 2).toUpperCase();
      return {
        currentUser: {
          ...s.currentUser,
          ...fields,
          name: nextName,
          avatarInitials: nextInitials,
        },
      };
    });
  },

  requireActiveShift: () => {
    const state = get();
    const user = state.currentUser;
    if (!user || !isShiftRestrictedExecutiveRole(user.roleCategory)) {
      return true;
    }
    const todayRec = (state.tenantAttendance[state.activeTenantId] ?? []).find(
      (a) => a.employeeId === user.id && a.date === getTodayIsoDate()
    );
    if (!todayRec) {
      state.openShiftGateModal(
        'CHECK_IN_REQUIRED',
        'Please check in first before adding, updating, or deleting details.'
      );
      return false;
    }
    if (todayRec.checkOutTime) {
      state.openShiftGateModal(
        'SHIFT_CHECKED_OUT',
        "You have already checked out for today's shift. Actions are locked until your next shift check-in."
      );
      return false;
    }
    return true;
  },

  syncMyShiftStatus: async () => {
    const state = get();
    if (state.environment !== 'tenant' || !state.currentUser || !state.activeTenantId) return;
    const tid = state.activeTenantId;
    const uid = state.currentUser.id;
    const todayDate = getTodayIsoDate();
    try {
      const res = await apiRequest<{
        date: string;
        shiftState: 'NOT_CHECKED_IN' | 'CHECKED_IN' | 'CHECKED_OUT';
        isShiftGated: boolean;
        record: BackendAttendancePayload | null;
      }>(`/attendance/my-status?date=${encodeURIComponent(todayDate)}`);
      const targetDate = res.date || todayDate;
      const mapped = res.record ? backendAttendanceToFrontend(res.record) : null;
      set((s) => {
        const existing = (s.tenantAttendance[tid] ?? []).filter(
          (a) => !(a.employeeId === uid && a.date === targetDate)
        );
        return {
          tenantAttendance: {
            ...s.tenantAttendance,
            [tid]: mapped ? [mapped, ...existing] : existing,
          },
        };
      });
    } catch {
      // Non-fatal; caller retains current view until next sync.
    }
  },

  checkInAttendance: async (locationDenied, simulatedTime, coordinates, gpsUnavailable, gpsMeta) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    if (!user) return { ok: false, error: 'Not authenticated' };
    const now = new Date();
    const timeStr =
      simulatedTime && /^\d{2}:\d{2}$/.test(simulatedTime)
        ? simulatedTime
        : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const [hh, mm] = timeStr.split(':').map(Number);
    const isLate = hh > 9 || (hh === 9 && mm > 30);
    const backendLocationStatus = locationDenied
      ? 'PERMISSION_DENIED'
      : coordinates
        ? 'VERIFIED'
        : gpsUnavailable
          ? 'GPS_UNAVAILABLE'
          : 'VERIFIED';

    try {
      const res = await apiRequest<BackendAttendancePayload>('/attendance/check-in', {
        method: 'POST',
        body: {
          date: getTodayIsoDate(),
          locationStatus: backendLocationStatus,
          lat: !locationDenied ? (coordinates?.lat ?? null) : null,
          lng: !locationDenied ? (coordinates?.lng ?? null) : null,
          isLateArrival: isLate,
        },
      });
      const mapped = backendAttendanceToFrontend(res);
      if (!locationDenied && gpsMeta?.accuracyMeters !== undefined) {
        mapped.accuracyMeters = gpsMeta.accuracyMeters;
      }
      if (!locationDenied && gpsMeta?.capturedAddress) {
        mapped.capturedAddress = gpsMeta.capturedAddress;
      }
      set((s) => {
        const filtered = (s.tenantAttendance[tid] ?? []).filter(
          (a) => !(a.employeeId === mapped.employeeId && a.date === mapped.date)
        );
        return {
          shiftGateModal: null,
          tenantAttendance: {
            ...s.tenantAttendance,
            [tid]: [mapped, ...filtered],
          },
        };
      });
      get().addToast({
        title: `Checked in at ${mapped.checkInTime} (${mapped.status})`,
        description: locationDenied
          ? 'Recorded without GPS (location permission denied).'
          : gpsUnavailable && !coordinates
            ? `Checked in without live GPS (${mapped.branchName}).`
            : coordinates
              ? `${gpsMeta?.capturedAddress ? `${gpsMeta.capturedAddress} • ` : ''}(${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)}${gpsMeta?.accuracyMeters ? ` ±${gpsMeta.accuracyMeters}m` : ''})`
              : `Shift recorded (${mapped.branchName}).`,
        tone: locationDenied || gpsUnavailable || isLate ? 'warning' : 'success',
      });
      return { ok: true, record: mapped };
    } catch (err) {
      await get().syncMyShiftStatus();
      const message = err instanceof ApiError ? err.message : 'Unable to record check-in.';
      get().addToast({
        title: 'Check-In Failed',
        description: message,
        tone: 'error',
      });
      return { ok: false, error: message };
    }
  },

  checkOutAttendance: async (_attendanceId, simulatedTime, coordinates, gpsMeta) => {
    const tid = get().activeTenantId;
    const now = new Date();
    const timeStr =
      simulatedTime && /^\d{2}:\d{2}$/.test(simulatedTime)
        ? simulatedTime
        : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const [hh] = timeStr.split(':').map(Number);
    const isEarly = hh < 17;

    try {
      const res = await apiRequest<BackendAttendancePayload>('/attendance/check-out', {
        method: 'POST',
        body: {
          date: getTodayIsoDate(),
          lat: coordinates?.lat ?? null,
          lng: coordinates?.lng ?? null,
          earlyCheckOut: isEarly,
        },
      });
      const mapped = backendAttendanceToFrontend(res);
      if (gpsMeta?.accuracyMeters !== undefined) {
        mapped.checkOutAccuracyMeters = gpsMeta.accuracyMeters;
      }
      if (gpsMeta?.capturedAddress) {
        mapped.checkOutCapturedAddress = gpsMeta.capturedAddress;
      }
      set((s) => {
        const filtered = (s.tenantAttendance[tid] ?? []).filter(
          (a) => !(a.employeeId === mapped.employeeId && a.date === mapped.date)
        );
        return {
          shiftGateModal: null,
          tenantAttendance: {
            ...s.tenantAttendance,
            [tid]: [mapped, ...filtered],
          },
        };
      });
      get().addToast({
        title: `Checked out at ${mapped.checkOutTime ?? timeStr} (${mapped.status})`,
        description: coordinates
          ? `${gpsMeta?.capturedAddress ? `${gpsMeta.capturedAddress} • ` : ''}(${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)})`
          : 'Your shift has ended. Actions are now read-only until your next check-in.',
        tone: isEarly ? 'warning' : 'success',
      });
      return { ok: true, record: mapped };
    } catch (err) {
      await get().syncMyShiftStatus();
      const message = err instanceof ApiError ? err.message : 'Unable to record check-out.';
      get().addToast({
        title: 'Check-Out Failed',
        description: message,
        tone: 'error',
      });
      return { ok: false, error: message };
    }
  },

  requestAttendanceCorrection: (attendanceId, requestedCheckOut, reason) => {
    const tid = get().activeTenantId;
    const user = get().currentUser;
    set((s) => ({
      tenantAttendance: {
        ...s.tenantAttendance,
        [tid]: (s.tenantAttendance[tid] ?? []).map((a) =>
          a.id === attendanceId
            ? {
                ...a,
                correctionRequested: {
                  reason,
                  requestedCheckOut,
                  approvalStatus: 'Pending',
                },
              }
            : a
        ),
      },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [
          {
            id: `${tid}-notif-${Date.now()}`,
            title: 'Attendance correction requested',
            message: `${user?.name ?? 'Employee'} requested check-out correction to ${requestedCheckOut}.`,
            timestamp: nowLabel(),
            read: false,
            category: 'approval',
            targetRoute: '/attendance',
            requiredModule: 'attendance',
          },
          ...(s.tenantNotifications[tid] ?? []),
        ],
      },
    }));
    get().addToast({
      title: 'Correction request submitted',
      description: 'Manager notified for approval.',
      tone: 'info',
    });
  },

  reviewAttendanceCorrection: (attendanceId, decision) => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantAttendance: {
        ...s.tenantAttendance,
        [tid]: (s.tenantAttendance[tid] ?? []).map((a) => {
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
      },
    }));
    get().addToast({
      title: `Attendance correction ${decision.toLowerCase()}`,
      tone: decision === 'Approved' ? 'success' : 'warning',
    });
  },

  requestLeave: ({ leaveType, dayMode, fromDate, toDate, reason, handoverNote }) => {
    const user = get().currentUser;
    const tid = get().activeTenantId;
    if (!user) return null;
    if (!fromDate || !toDate || toDate < fromDate) {
      get().addToast({
        title: 'Invalid leave dates',
        description: 'To Date cannot be earlier than From Date.',
        tone: 'error',
      });
      return null;
    }
    if (!reason.trim()) {
      get().addToast({
        title: 'Reason required',
        description: 'Please enter a reason for your leave request.',
        tone: 'error',
      });
      return null;
    }
    const existing = get().tenantLeaves[tid] ?? [];
    const hasOverlap = existing.some(
      (lv) =>
        lv.employeeId === user.id &&
        (lv.status === 'Pending' || lv.status === 'Approved') &&
        lv.fromDate <= toDate &&
        lv.toDate >= fromDate
    );
    if (hasOverlap) {
      get().addToast({
        title: 'Overlapping leave exists',
        description: 'You already have a Pending or Approved leave covering those dates.',
        tone: 'error',
      });
      return null;
    }

    const startMs = new Date(`${fromDate}T00:00:00`).getTime();
    const endMs = new Date(`${toDate}T00:00:00`).getTime();
    const diffDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    const daysCount = dayMode === 'Full Day' ? diffDays : 0.5;

    const empRecord = (get().tenantEmployees[tid] ?? []).find((e) => e.id === user.id);
    const reportingManagerId = empRecord?.reportingManagerId;
    const now = new Date();
    const appliedAt = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;

    const record: LeaveRecord = {
      id: `LV-${tid.toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
      tenantId: tid,
      employeeId: user.id,
      employeeName: user.name,
      reportingManagerId,
      branchId: user.branchId,
      leaveType,
      dayMode,
      fromDate,
      toDate: dayMode === 'Full Day' ? toDate : fromDate,
      daysCount,
      reason: reason.trim(),
      handoverNote: handoverNote?.trim() || undefined,
      status: 'Pending',
      appliedAt,
    };

    const notifTargetId =
      reportingManagerId ||
      (get().tenantEmployees[tid] ?? []).find(
        (e) => e.id !== user.id && (e.roleCategory === 'company_super_admin' || e.roleCategory === 'company_admin')
      )?.id;

    set((s) => {
      const notif: NotificationItem | null = notifTargetId
        ? {
            id: `NOTIF-LV-${Date.now()}`,
            title: `Leave request from ${user.name}`,
            message: `${leaveType} (${daysCount}d) from ${record.fromDate}${record.toDate !== record.fromDate ? ` to ${record.toDate}` : ''}`,
            timestamp: 'Just now',
            read: false,
            targetRoute: '/leaves',
            requiredModule: 'leaves',
            category: 'approval',
          }
        : null;
      return {
        tenantLeaves: {
          ...s.tenantLeaves,
          [tid]: [record, ...(s.tenantLeaves[tid] ?? [])],
        },
        tenantNotifications: notif
          ? {
              ...s.tenantNotifications,
              [tid]: [notif, ...(s.tenantNotifications[tid] ?? [])],
            }
          : s.tenantNotifications,
      };
    });

    get().addToast({
      title: 'Leave request submitted',
      description: `${leaveType} leave (${daysCount} day${daysCount === 1 ? '' : 's'}) sent for manager approval.`,
      tone: 'success',
    });
    return record;
  },

  reviewLeave: ({ leaveId, decision, remarks, taskAdjustments }) => {
    const user = get().currentUser;
    const tid = get().activeTenantId;
    if (!user) return false;
    const existing = (get().tenantLeaves[tid] ?? []).find((l) => l.id === leaveId);
    if (!existing) return false;
    if (existing.employeeId === user.id) {
      get().addToast({
        title: 'Self-approval not allowed',
        description: 'A reporting manager or administrator must review your leave request.',
        tone: 'error',
      });
      return false;
    }
    if (existing.status !== 'Pending') {
      get().addToast({
        title: 'Already reviewed',
        description: `This leave request is already ${existing.status}.`,
        tone: 'warning',
      });
      return false;
    }
    if (decision === 'Rejected' && !remarks?.trim()) {
      get().addToast({
        title: 'Rejection reason required',
        description: 'Please enter remarks explaining why the leave was rejected.',
        tone: 'error',
      });
      return false;
    }

    const rescheduledTaskIds: string[] = [];
    const empList = get().tenantEmployees[tid] ?? [];
    const revNow = new Date();
    const reviewedAt = `${revNow.toISOString().slice(0, 10)} ${revNow.toTimeString().slice(0, 5)}`;

    set((s) => {
      let nextTasks = s.tenantTasks[tid] ?? [];
      if (decision === 'Approved' && taskAdjustments && taskAdjustments.length > 0) {
        nextTasks = nextTasks.map((t) => {
          const adj = taskAdjustments.find((a) => a.taskId === t.id);
          if (!adj || adj.action === 'keep') return t;
          if (adj.action === 'reschedule' && adj.newDueDate) {
            rescheduledTaskIds.push(t.id);
            return {
              ...t,
              dueDate: adj.newDueDate,
              updatedAt: reviewedAt,
            };
          }
          if (adj.action === 'reassign' && adj.newAssigneeId) {
            const targetEmp = empList.find((e) => e.id === adj.newAssigneeId);
            if (targetEmp) {
              rescheduledTaskIds.push(t.id);
              return {
                ...t,
                assigneeId: targetEmp.id,
                assigneeName: targetEmp.name,
                updatedAt: reviewedAt,
              };
            }
          }
          return t;
        });
      }

      const prevBalances = s.tenantLeaveBalances[tid] ?? {};
      const curBal: LeaveBalanceRecord = prevBalances[existing.employeeId] ?? {
        casualTotal: 12,
        casualUsed: 0,
        sickTotal: 8,
        sickUsed: 0,
        earnedTotal: 15,
        earnedUsed: 0,
      };
      let nextBal = curBal;
      if (decision === 'Approved') {
        if (existing.leaveType === 'Casual') {
          nextBal = { ...curBal, casualUsed: curBal.casualUsed + existing.daysCount };
        } else if (existing.leaveType === 'Sick') {
          nextBal = { ...curBal, sickUsed: curBal.sickUsed + existing.daysCount };
        } else if (existing.leaveType === 'Earned') {
          nextBal = { ...curBal, earnedUsed: curBal.earnedUsed + existing.daysCount };
        }
      }

      const empNotif: NotificationItem = {
        id: `NOTIF-LV-REV-${Date.now()}`,
        title: `Leave ${decision}`,
        message:
          decision === 'Approved'
            ? `Your ${existing.leaveType} leave (${existing.fromDate}) was approved by ${user.name}.${rescheduledTaskIds.length > 0 ? ` ${rescheduledTaskIds.length} task(s) updated.` : ''}`
            : `Your ${existing.leaveType} leave (${existing.fromDate}) was rejected: ${remarks?.trim()}`,
        timestamp: 'Just now',
        read: false,
        targetRoute: '/leaves',
        requiredModule: 'leaves',
        category: 'approval',
      };

      return {
        tenantTasks: {
          ...s.tenantTasks,
          [tid]: nextTasks,
        },
        tenantLeaveBalances: {
          ...s.tenantLeaveBalances,
          [tid]: {
            ...prevBalances,
            [existing.employeeId]: nextBal,
          },
        },
        tenantLeaves: {
          ...s.tenantLeaves,
          [tid]: (s.tenantLeaves[tid] ?? []).map((lv) =>
            lv.id === leaveId
              ? {
                  ...lv,
                  status: decision,
                  reviewedById: user.id,
                  reviewedByName: user.name,
                  reviewedAt,
                  reviewRemarks: remarks?.trim() || undefined,
                  rescheduledTaskIds:
                    rescheduledTaskIds.length > 0 ? rescheduledTaskIds : lv.rescheduledTaskIds,
                }
              : lv
          ),
        },
        tenantNotifications: {
          ...s.tenantNotifications,
          [tid]: [empNotif, ...(s.tenantNotifications[tid] ?? [])],
        },
      };
    });

    get().addToast({
      title: `Leave ${decision.toLowerCase()}`,
      description:
        decision === 'Approved' && rescheduledTaskIds.length > 0
          ? `Approved leave and updated ${rescheduledTaskIds.length} conflicting task(s).`
          : `${existing.employeeName}'s leave request marked ${decision}.`,
      tone: decision === 'Approved' ? 'success' : 'warning',
    });
    return true;
  },

  cancelLeave: (leaveId) => {
    const tid = get().activeTenantId;
    const existing = (get().tenantLeaves[tid] ?? []).find((l) => l.id === leaveId);
    if (!existing || existing.status === 'Cancelled' || existing.status === 'Rejected') return;

    set((s) => {
      const prevBalances = s.tenantLeaveBalances[tid] ?? {};
      const curBal = prevBalances[existing.employeeId];
      let nextBal = curBal;
      if (existing.status === 'Approved' && curBal) {
        if (existing.leaveType === 'Casual') {
          nextBal = { ...curBal, casualUsed: Math.max(0, curBal.casualUsed - existing.daysCount) };
        } else if (existing.leaveType === 'Sick') {
          nextBal = { ...curBal, sickUsed: Math.max(0, curBal.sickUsed - existing.daysCount) };
        } else if (existing.leaveType === 'Earned') {
          nextBal = { ...curBal, earnedUsed: Math.max(0, curBal.earnedUsed - existing.daysCount) };
        }
      }
      return {
        tenantLeaveBalances: nextBal
          ? {
              ...s.tenantLeaveBalances,
              [tid]: { ...prevBalances, [existing.employeeId]: nextBal },
            }
          : s.tenantLeaveBalances,
        tenantLeaves: {
          ...s.tenantLeaves,
          [tid]: (s.tenantLeaves[tid] ?? []).map((lv) =>
            lv.id === leaveId ? { ...lv, status: 'Cancelled' } : lv
          ),
        },
      };
    });
    get().addToast({
      title: 'Leave cancelled',
      tone: 'info',
    });
  },

  upsertFieldVisit: (visit, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before scheduling or updating field visits.',
        tone: 'error',
      });
      return;
    }
    set((s) => {
      const list = s.tenantVisits[tid] ?? [];
      const acts = s.activities[tid] ?? [];
      const mapStopStatusToCal = (st: string): CrmActivityRecord['status'] => {
        if (st === 'Meeting Completed' || st === 'Completed') return 'Completed';
        if (st === 'Cancelled' || st === 'Skipped') return 'Cancelled';
        if (st === 'Rescheduled') return 'Rescheduled';
        return 'Scheduled';
      };

      let nextActs: CrmActivityRecord[];
      if (visit.stops && visit.stops.length > 0) {
        const stopActivities: CrmActivityRecord[] = visit.stops.map((st) => {
          const destName = st.destinationName || st.locationName || visit.customerName;
          const stopPurpose = st.purpose || st.taskTitle || visit.purpose;
          const calStatus: CrmActivityRecord['status'] =
            visit.status === 'Cancelled'
              ? 'Cancelled'
              : visit.status === 'Completed'
                ? 'Completed'
                : mapStopStatusToCal(st.status);
          return {
            id: `${tid}-act-vis-${visit.id}-${st.id}`,
            type: 'visit',
            eventCategory: 'Field visit',
            targetType: st.destinationType === 'Lead' ? 'lead' : 'customer',
            leadId: st.destinationType === 'Lead' ? st.leadId : undefined,
            leadName: st.destinationType === 'Lead' ? destName : undefined,
            customerId: st.customerId ?? visit.customerId,
            customerName: destName,
            employeeId: visit.employeeId,
            employeeName: visit.employeeName,
            branchId: visit.branchId,
            title: `Stop ${st.sequence}: ${destName} — ${stopPurpose}`,
            description: st.outcome
              ? `${st.outcome}${st.outcomeRemarks || st.remarks ? ` — ${st.outcomeRemarks || st.remarks}` : ''}`
              : st.instructions || st.remarks || visit.remarks,
            date: st.plannedDate || visit.plannedDate,
            time: st.arrivedAt ?? st.plannedArrivalTime ?? visit.plannedTime,
            location: st.address || st.locationName || visit.customerAddress || visit.mapZone.label,
            timestamp: `${st.plannedDate || visit.plannedDate} ${st.plannedArrivalTime || visit.plannedTime}`,
            outcome: st.outcome,
            outcomeRemarks: st.outcomeRemarks || st.remarks,
            cancelReason: visit.cancelReason || st.exceptionReason,
            status: calStatus,
            linkedVisitId: visit.id,
            linkedStopId: st.id,
          };
        });
        const remainingActs = acts.filter((a) => a.linkedVisitId !== visit.id);
        nextActs = [...stopActivities, ...remainingActs];
      } else {
        const mappedCalStatus: CrmActivityRecord['status'] =
          visit.status === 'Completed'
            ? 'Completed'
            : visit.status === 'Cancelled'
              ? 'Cancelled'
              : 'Scheduled';
        const visitAct: CrmActivityRecord = {
          id: `${tid}-act-vis-${visit.id}`,
          type: 'visit',
          eventCategory: 'Field visit',
          targetType: visit.entityType === 'lead' ? 'lead' : 'customer',
          leadId: visit.entityType === 'lead' ? visit.leadId : undefined,
          leadName: visit.entityType === 'lead' ? visit.customerName : undefined,
          customerId: visit.entityType === 'lead' ? '' : visit.customerId,
          customerName: visit.customerName,
          employeeId: visit.employeeId,
          employeeName: visit.employeeName,
          branchId: visit.branchId,
          title: `Field Visit (${visit.status}): ${visit.purpose}`,
          description: visit.outcome
            ? `${visit.outcome} — ${visit.remarks}`
            : visit.instructions || visit.remarks,
          date: visit.plannedDate,
          time: visit.actualTime ?? visit.startedAt ?? visit.plannedTime,
          location: visit.customerAddress || visit.mapZone.label,
          timestamp: `${visit.plannedDate} ${visit.actualTime ?? visit.plannedTime}`,
          outcome: visit.outcome,
          outcomeRemarks: visit.remarks,
          cancelReason: visit.cancelReason,
          status: mappedCalStatus,
          linkedVisitId: visit.id,
        };
        const hasAct = acts.some((a) => a.linkedVisitId === visit.id && !a.linkedStopId);
        nextActs = hasAct
          ? acts.map((a) =>
              a.linkedVisitId === visit.id && !a.linkedStopId ? { ...a, ...visitAct, id: a.id } : a
            )
          : [visitAct, ...acts.filter((a) => a.linkedVisitId !== visit.id)];
      }

      return {
        tenantVisits: {
          ...s.tenantVisits,
          [tid]: isNew ? [visit, ...list] : list.map((v) => (v.id === visit.id ? visit : v)),
        },
        activities: {
          ...s.activities,
          [tid]: nextActs,
        },
      };
    });
    get().addToast({
      title: isNew ? `Field journey scheduled: ${visit.customerName}` : `Journey updated (${visit.status})`,
      tone: 'success',
    });
  },

  deleteFieldVisit: (visitId) => {
    const tid = get().activeTenantId;
    const existing = (get().tenantVisits[tid] ?? []).find((v) => v.id === visitId);
    if (!existing) return;
    set((s) => ({
      tenantVisits: {
        ...s.tenantVisits,
        [tid]: (s.tenantVisits[tid] ?? []).filter((v) => v.id !== visitId),
      },
      activities: {
        ...s.activities,
        [tid]: (s.activities[tid] ?? []).filter(
          (a) => a.linkedVisitId !== visitId && !a.id.startsWith(`${tid}-act-vis-${visitId}`)
        ),
      },
    }));
    get().logTenantAudit({
      action: `Deleted Field Journey (${existing.plannedDate})`,
      module: 'Attendance & Field Visits',
      recordRef: existing.id,
      outcome: 'Success',
      changeSummary: `Removed journey for ${existing.employeeName} (${existing.customerName})`,
    });
    get().addToast({
      title: 'Field journey deleted',
      description: `Removed ${existing.plannedDate} journey for ${existing.employeeName}.`,
      tone: 'info',
    });
  },

  createTask: (taskInput) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before creating tasks.',
        tone: 'error',
      });
      return null;
    }
    const derivedIsOverdue = Boolean(
      taskInput.status !== 'Completed' && taskInput.dueDate && taskInput.dueDate < CRM_TODAY_DATE
    );
    const derivedIsDueToday = Boolean(
      taskInput.status !== 'Completed' && taskInput.dueDate === CRM_TODAY_DATE
    );
    const newTask: TaskRecord = {
      ...taskInput,
      status: derivedIsOverdue ? 'Overdue' : taskInput.status,
      id: `${tid}-task-${Date.now().toString(36)}`,
      reviewStatus: 'Not Reviewed',
      updatedAt: nowLabel(),
    };

    const notifsToAdd: NotificationItem[] = [
      {
        id: `${tid}-notif-${Date.now().toString(36)}`,
        title: `New task assigned: ${newTask.title}`,
        message: `${newTask.createdByName} assigned "${newTask.title}" (${newTask.priority} priority) to ${newTask.assigneeName}.`,
        timestamp: nowLabel(),
        read: false,
        category: 'task',
        targetRoute: '/tasks',
        requiredModule: 'tasks',
      },
    ];

    if (derivedIsOverdue) {
      notifsToAdd.unshift({
        id: `${tid}-notif-od-${Date.now().toString(36)}`,
        title: `Task overdue alert: ${newTask.title}`,
        message: `Task for ${newTask.assigneeName} has passed its due date (${newTask.dueDate}).`,
        timestamp: nowLabel(),
        read: false,
        category: 'task',
        targetRoute: '/tasks',
        requiredModule: 'tasks',
      });
    } else if (derivedIsDueToday && newTask.reminderSet) {
      notifsToAdd.unshift({
        id: `${tid}-notif-due-${Date.now().toString(36)}`,
        title: `Task due today (${newTask.dueTime}): ${newTask.title}`,
        message: `Due today for ${newTask.assigneeName}.`,
        timestamp: nowLabel(),
        read: false,
        category: 'task',
        targetRoute: '/tasks',
        requiredModule: 'tasks',
      });
    }

    set((s) => ({
      tenantTasks: {
        ...s.tenantTasks,
        [tid]: [newTask, ...(s.tenantTasks[tid] ?? [])],
      },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [...notifsToAdd, ...(s.tenantNotifications[tid] ?? [])],
      },
    }));

    get().addToast({
      title: `Task assigned to ${newTask.assigneeName}`,
      description: 'Notification dispatched to assignee.',
      tone: 'success',
    });

    return newTask;
  },

  updateTaskProgress: ({ taskId, status, progressNote, completionRemarks }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before updating task progress.',
        tone: 'error',
      });
      return;
    }
    const existing = (get().tenantTasks[tid] ?? []).find((t) => t.id === taskId);
    if (!existing) return;
    if (existing.reviewStatus === 'Verified' || existing.status === 'Completed') {
      get().addToast({
        title: 'Task already completed',
        description: 'Completed or verified tasks cannot be edited directly.',
        tone: 'warning',
      });
      return;
    }
    if (actor && actor.id !== existing.assigneeId) {
      get().addToast({
        title: 'Assignee update only',
        description: 'Only the assigned employee can update task execution progress.',
        tone: 'warning',
      });
      return;
    }

    const updated: TaskRecord = {
      ...existing,
      status,
      progressNote: progressNote ?? existing.progressNote,
      completionRemarks: completionRemarks ?? existing.completionRemarks,
      updatedAt: nowLabel(),
    };

    const notif: NotificationItem = {
      id: `${tid}-notif-${Date.now().toString(36)}`,
      title: `Task ${status}: ${existing.title}`,
      message: `${actor?.name ?? existing.assigneeName} updated "${existing.title}" to ${status}${
        completionRemarks ? ` — "${completionRemarks}"` : progressNote ? ` — "${progressNote}"` : '.'
      }`,
      timestamp: nowLabel(),
      read: false,
      category: 'task',
      targetRoute: '/tasks',
      requiredModule: 'tasks',
    };

    set((s) => {
      const doneLabel = `Completed ${nowLabel()}`;
      const matchedFuIds = (s.activities[tid] ?? [])
        .filter((a) => a.type === 'follow_up' && a.linkedTaskId === taskId)
        .map((a) => a.id);

      return {
        tenantTasks: {
          ...s.tenantTasks,
          [tid]: (s.tenantTasks[tid] ?? []).map((t) => (t.id === taskId ? updated : t)),
        },
        activities:
          status === 'Completed' && matchedFuIds.length > 0
            ? {
                ...s.activities,
                [tid]: (s.activities[tid] ?? []).map((a) =>
                  matchedFuIds.includes(a.id)
                    ? {
                        ...a,
                        status: 'Completed',
                        completedAt: doneLabel,
                        completionNotes: completionRemarks ?? a.completionNotes,
                        timestamp: doneLabel,
                      }
                    : a
                ),
              }
            : s.activities,
        tenantCalls:
          status === 'Completed' && matchedFuIds.length > 0
            ? {
                ...s.tenantCalls,
                [tid]: (s.tenantCalls[tid] ?? []).map((c) =>
                  c.linkedTaskId === taskId ||
                  (c.linkedFollowUpActivityId && matchedFuIds.includes(c.linkedFollowUpActivityId))
                    ? { ...c, followUpCompleted: true }
                    : c
                ),
              }
            : s.tenantCalls,
        tenantNotifications: {
          ...s.tenantNotifications,
          [tid]: [notif, ...(s.tenantNotifications[tid] ?? [])],
        },
      };
    });

    get().addToast({
      title: `Task marked ${status}`,
      description: 'Progress update synced and supervisor notified.',
      tone: status === 'Completed' ? 'success' : 'info',
    });
  },

  reviewTaskCompletion: (taskId, decision) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const existing = (get().tenantTasks[tid] ?? []).find((t) => t.id === taskId);
    if (!existing) return;
    if (existing.reviewStatus === 'Verified' || existing.status === 'Completed') {
      get().addToast({
        title: 'Task already completed',
        description: 'Completed or verified tasks cannot be edited directly.',
        tone: 'warning',
      });
      return;
    }
    if (actor && actor.id !== existing.assigneeId) {
      get().addToast({
        title: 'Assignee update only',
        description: 'Only the assigned employee can update task execution progress.',
        tone: 'warning',
      });
      return;
    }
    if (actor?.id === existing.assigneeId) {
      get().addToast({
        title: 'Self-verification not allowed',
        description: 'A manager or creator other than the assignee must verify completion.',
        tone: 'warning',
      });
      return;
    }

    set((s) => ({
      tenantTasks: {
        ...s.tenantTasks,
        [tid]: (s.tenantTasks[tid] ?? []).map((t) =>
          t.id === taskId
            ? {
                ...t,
                reviewStatus: decision,
                status: decision === 'Follow-up Requested' ? 'In Progress' : t.status,
                updatedAt: nowLabel(),
              }
            : t
        ),
      },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [
          {
            id: `${tid}-notif-${Date.now().toString(36)}`,
            title: `Task review: ${decision}`,
            message: `${actor?.name ?? 'Admin'} reviewed "${existing.title}" (${decision}).`,
            timestamp: nowLabel(),
            read: false,
            category: 'task',
            targetRoute: '/tasks',
            requiredModule: 'tasks',
          },
          ...(s.tenantNotifications[tid] ?? []),
        ],
      },
    }));

    get().addToast({
      title: `Task marked "${decision}"`,
      tone: decision === 'Verified' ? 'success' : 'warning',
    });
  },

  upsertMeeting: (meeting, isNew) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before scheduling or updating meetings.',
        tone: 'error',
      });
      return;
    }
    set((s) => {
      const list = s.tenantMeetings[tid] ?? [];
      const acts = s.activities[tid] ?? [];
      let nextActs = acts;
      if (meeting.customerId) {
        const mtgAct: CrmActivityRecord = {
          id: `${tid}-act-mtg-${meeting.id}`,
          type: 'meeting',
          eventCategory: meeting.meetingKind ?? 'Customer meeting',
          customerId: meeting.customerId,
          customerName: meeting.customerName ?? 'Customer Account',
          employeeId: meeting.ownerId,
          employeeName: meeting.ownerName,
          title: meeting.title,
          description: `${meeting.location} • ${meeting.agenda}`,
          date: meeting.date,
          time: meeting.startTime,
          endTime: meeting.endTime,
          location: meeting.location,
          status: meeting.status,
          reminderMinutes: meeting.reminderMinutes,
          reminderSet: meeting.reminderMinutes > 0,
          timestamp: `${meeting.date} ${meeting.startTime}`,
          linkedMeetingId: meeting.id,
        };
        const hasAct = acts.some((a) => a.linkedMeetingId === meeting.id);
        nextActs = hasAct
          ? acts.map((a) => (a.linkedMeetingId === meeting.id ? { ...a, ...mtgAct, id: a.id } : a))
          : [mtgAct, ...acts];
      }
      return {
        tenantMeetings: {
          ...s.tenantMeetings,
          [tid]: isNew ? [meeting, ...list] : list.map((m) => (m.id === meeting.id ? meeting : m)),
        },
        activities: {
          ...s.activities,
          [tid]: nextActs,
        },
        tenantNotifications: isNew
          ? {
              ...s.tenantNotifications,
              [tid]: [
                {
                  id: `${tid}-notif-${Date.now().toString(36)}`,
                  title: `Meeting scheduled: ${meeting.title}`,
                  message: `${meeting.date} at ${meeting.startTime} (${meeting.location})`,
                  timestamp: nowLabel(),
                  read: false,
                  category: 'system',
                  targetRoute: '/calendar',
                  requiredModule: 'calendar',
                },
                ...(s.tenantNotifications[tid] ?? []),
              ],
            }
          : s.tenantNotifications,
      };
    });
    get().addToast({
      title: isNew ? `Meeting "${meeting.title}" scheduled` : `Meeting updated (${meeting.status})`,
      tone: 'success',
    });
  },

  createScheduleEvent: ({
    eventType,
    title,
    customerId,
    leadId,
    employeeId,
    date,
    startTime,
    durationMinutes,
    location,
    notes,
    reminderMinutes,
    priority = 'Medium',
    attendees,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before creating schedule events.',
        tone: 'error',
      });
      return;
    }
    const currentUser = get().currentUser;
    const employees = get().tenantEmployees[tid] ?? [];
    const customers = get().tenantCustomers[tid] ?? [];
    const leads = get().tenantLeads[tid] ?? [];

    const emp = employees.find((e) => e.id === employeeId) ??
      (currentUser?.id === employeeId ? currentUser : undefined);
    const empName = emp?.name ?? currentUser?.name ?? 'Assigned Employee';
    const empBranch = emp?.branchId ?? currentUser?.branchId ?? `${tid}-b1`;
    const cust = customerId ? customers.find((c) => c.id === customerId) : undefined;
    const lead = !cust && leadId ? leads.find((l) => l.id === leadId) : undefined;
    const targetName = cust?.businessName ?? (lead ? (lead.companyName ? `${lead.leadName} (${lead.companyName})` : lead.leadName) : undefined);
    const endTime = addMinutesToTime(startTime, durationMinutes);
    const hasReminder = reminderMinutes > 0;
    const stamp = `${date} ${startTime}`;

    if (eventType === 'Task deadline') {
      const created = get().createTask({
        title: title.trim(),
        description: notes?.trim() || 'Scheduled task deadline from Calendar.',
        priority,
        status: 'Pending',
        dueDate: date,
        dueTime: startTime,
        assigneeType: 'employee',
        assigneeId: employeeId,
        assigneeName: empName,
        createdById: currentUser?.id ?? employeeId,
        createdByName: currentUser?.name ?? empName,
        branchId: empBranch,
        customerId: cust?.id,
        customerName: cust?.businessName,
        attachments: [],
        reminderSet: hasReminder,
      });

      if (hasReminder && created) {
        set((s) => ({
          tenantNotifications: {
            ...s.tenantNotifications,
            [tid]: [
              {
                id: `${tid}-notif-rem-${Date.now().toString(36)}`,
                title: `Calendar Reminder (${reminderMinutes}m): ${created.title}`,
                message: `Due ${date} at ${startTime} • Assigned to ${empName}`,
                timestamp: nowLabel(),
                read: false,
                category: 'task',
                targetRoute: '/calendar',
                requiredModule: 'calendar',
              },
              ...(s.tenantNotifications[tid] ?? []),
            ],
          },
        }));
      }
      return;
    }

    const actId = `${tid}-act-sch-${Date.now().toString(36)}`;
    const isMeetingLike = eventType === 'Customer meeting' || eventType === 'Sales appointment';
    const isFollowUpLike = eventType === 'Follow-up' || eventType === 'Call-back';
    const isVisit = eventType === 'Field visit';

    const linkedMeetingId = isMeetingLike ? `${tid}-mtg-${Date.now().toString(36)}` : undefined;
    const linkedVisitId = isVisit ? `${tid}-vis-${Date.now().toString(36)}` : undefined;

    const activity: CrmActivityRecord = {
      id: actId,
      type: isMeetingLike ? 'meeting' : isFollowUpLike ? 'follow_up' : 'visit',
      eventCategory: eventType,
      targetType: lead ? 'lead' : cust ? 'customer' : undefined,
      leadId: lead?.id,
      leadName: lead ? targetName : undefined,
      customerId: cust?.id ?? '',
      customerName: targetName ?? 'Internal / General',
      employeeId,
      employeeName: empName,
      branchId: cust?.branchId ?? lead?.branchId ?? empBranch,
      title: title.trim(),
      description: notes?.trim() || `${eventType} scheduled for ${targetName ?? 'internal alignment'}.`,
      date,
      time: startTime,
      endTime,
      durationMinutes,
      location: location?.trim() || (isMeetingLike || isVisit ? 'Office / On-site' : undefined),
      priority,
      attendees: attendees && attendees.length > 0 ? attendees : [empName, cust?.contactPerson ?? lead?.leadName ?? ''].filter(Boolean),
      timestamp: stamp,
      reminderMinutes,
      reminderSet: hasReminder,
      status: isFollowUpLike ? 'Pending' : 'Scheduled',
      linkedMeetingId,
      linkedVisitId,
    };

    const newNotif: NotificationItem | null = hasReminder
      ? {
          id: `${tid}-notif-cal-${Date.now().toString(36)}`,
          title: `Reminder (${reminderMinutes}m): ${activity.title}`,
          message: `${eventType} for ${empName} on ${date} (${startTime}–${endTime})${targetName ? ` • ${targetName}` : ''}`,
          timestamp: nowLabel(),
          read: false,
          category: isFollowUpLike ? 'task' : 'system',
          targetRoute: '/calendar',
          requiredModule: 'calendar',
        }
      : null;

    set((s) => {
      const nextMeetings = linkedMeetingId
        ? [
            {
              id: linkedMeetingId,
              title: activity.title,
              meetingKind: eventType as 'Customer meeting' | 'Sales appointment',
              date,
              startTime,
              endTime,
              customerId: cust?.id,
              customerName: cust?.businessName,
              ownerId: employeeId,
              ownerName: empName,
              attendees: activity.attendees ?? [empName],
              location: activity.location ?? 'Online / Office',
              agenda: activity.description,
              reminderMinutes,
              status: 'Scheduled' as const,
            },
            ...(s.tenantMeetings[tid] ?? []),
          ]
        : s.tenantMeetings[tid] ?? [];

      const nextVisits = linkedVisitId
        ? [
            {
              id: linkedVisitId,
              customerId: cust?.id ?? '',
              customerName: cust?.businessName ?? 'Field Account',
              employeeId,
              employeeName: empName,
              branchId: empBranch,
              purpose: activity.title,
              plannedDate: date,
              plannedTime: startTime,
              remarks: activity.description,
              status: 'Planned' as const,
              mapZone: { x: 45, y: 48, label: activity.location || 'Field Territory' },
            },
            ...(s.tenantVisits[tid] ?? []),
          ]
        : s.tenantVisits[tid] ?? [];

      return {
        activities: {
          ...s.activities,
          [tid]: [activity, ...(s.activities[tid] ?? [])],
        },
        tenantMeetings: { ...s.tenantMeetings, [tid]: nextMeetings },
        tenantVisits: { ...s.tenantVisits, [tid]: nextVisits },
        tenantNotifications: newNotif
          ? {
              ...s.tenantNotifications,
              [tid]: [newNotif, ...(s.tenantNotifications[tid] ?? [])],
            }
          : s.tenantNotifications,
      };
    });

    get().addToast({
      title: `${eventType} scheduled`,
      description: `${empName} • ${date} at ${startTime}${hasReminder ? ` • Reminder added to bell` : ''}`,
      tone: 'success',
    });
  },

  updateScheduleEventStatus: ({
    source,
    id,
    action,
    outcome,
    outcomeRemarks,
    date,
    startTime,
    durationMinutes,
    rescheduleReason,
    cancelReason,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before updating schedule events.',
        tone: 'error',
      });
      return;
    }
    if (source === 'task') {
      const task = (get().tenantTasks[tid] ?? []).find((t) => t.id === id);
      if (!task) return;
      if (action === 'complete') {
        get().updateTaskProgress({
          taskId: id,
          status: 'Completed',
          completionRemarks: outcomeRemarks || outcome || 'Completed from Calendar',
        });
      } else if (action === 'reschedule' && date) {
        set((s) => ({
          tenantTasks: {
            ...s.tenantTasks,
            [tid]: (s.tenantTasks[tid] ?? []).map((t) =>
              t.id === id
                ? {
                    ...t,
                    dueDate: date,
                    dueTime: startTime || t.dueTime,
                    status: 'Pending',
                    progressNote: rescheduleReason
                      ? `Rescheduled: ${rescheduleReason}`
                      : t.progressNote,
                    updatedAt: nowLabel(),
                  }
                : t
            ),
          },
        }));
        get().addToast({
          title: `Task deadline rescheduled to ${date}`,
          description: rescheduleReason || undefined,
          tone: 'info',
        });
      } else if (action === 'cancel') {
        set((s) => ({
          tenantTasks: {
            ...s.tenantTasks,
            [tid]: (s.tenantTasks[tid] ?? []).map((t) =>
              t.id === id
                ? {
                    ...t,
                    status: 'Completed',
                    completionRemarks: `Cancelled: ${cancelReason || 'Cancelled from Calendar'}`,
                    updatedAt: nowLabel(),
                  }
                : t
            ),
          },
        }));
        get().addToast({ title: 'Task deadline cancelled', tone: 'warning' });
      }
      return;
    }

    const act = (get().activities[tid] ?? []).find((a) => a.id === id);
    if (!act) return;

    const nextDate = date ?? act.date;
    const nextStart = startTime ?? act.time ?? '09:00';
    const nextDuration = durationMinutes ?? act.durationMinutes ?? 30;
    const nextEnd = addMinutesToTime(nextStart, nextDuration);
    const doneStamp = `Completed ${nowLabel()}`;

    set((s) => {
      const nextActs = (s.activities[tid] ?? []).map((a) => {
        if (a.id !== id) return a;
        if (action === 'complete') {
          return {
            ...a,
            status: 'Completed' as const,
            outcome: outcome || a.outcome || 'Completed',
            outcomeRemarks: outcomeRemarks?.trim() || a.outcomeRemarks,
            completedAt: doneStamp,
            completionNotes:
              outcomeRemarks?.trim() || outcome || a.completionNotes || 'Completed from Calendar',
            timestamp: doneStamp,
          };
        }
        if (action === 'reschedule') {
          return {
            ...a,
            status: 'Rescheduled' as const,
            date: nextDate,
            time: nextStart,
            endTime: nextEnd,
            durationMinutes: nextDuration,
            rescheduleReason: rescheduleReason?.trim() || 'Rescheduled by user',
            timestamp: `Rescheduled → ${nextDate} ${nextStart}`,
          };
        }
        return {
          ...a,
          status: 'Cancelled' as const,
          cancelReason: cancelReason?.trim() || 'Cancelled from Calendar',
          timestamp: `Cancelled (${nowLabel()})`,
        };
      });

      const nextMeetings = (s.tenantMeetings[tid] ?? []).map((m) => {
        if (!act.linkedMeetingId || m.id !== act.linkedMeetingId) return m;
        if (action === 'complete') {
          return {
            ...m,
            status: 'Completed' as const,
            outcome: outcome || m.outcome,
            outcomeRemarks: outcomeRemarks || m.outcomeRemarks,
          };
        }
        if (action === 'reschedule') {
          return {
            ...m,
            status: 'Rescheduled' as const,
            date: nextDate,
            startTime: nextStart,
            endTime: nextEnd,
            rescheduleReason: rescheduleReason || m.rescheduleReason,
          };
        }
        return { ...m, status: 'Cancelled' as const, cancelReason: cancelReason || m.cancelReason };
      });

      const nextVisits = (s.tenantVisits[tid] ?? []).map((v) => {
        if (!act.linkedVisitId || v.id !== act.linkedVisitId) return v;
        if (action === 'complete') {
          return {
            ...v,
            status: 'Completed' as const,
            outcome: outcome || v.outcome,
            remarks: outcomeRemarks || v.remarks,
            actualTime: nextStart,
          };
        }
        if (action === 'reschedule') {
          return {
            ...v,
            status: 'Planned' as const,
            plannedDate: nextDate,
            plannedTime: nextStart,
            remarks: rescheduleReason ? `${v.remarks} (Rescheduled: ${rescheduleReason})` : v.remarks,
          };
        }
        return { ...v, status: 'Cancelled' as const };
      });

      const nextCalls = (s.tenantCalls[tid] ?? []).map((c) => {
        const matches = c.linkedFollowUpActivityId === id || (act.linkedCallId && c.id === act.linkedCallId);
        if (!matches) return c;
        if (action === 'complete') return { ...c, followUpCompleted: true };
        if (action === 'reschedule') return { ...c, followUpDate: nextDate, followUpTime: nextStart };
        return c;
      });

      const nextTasks = (s.tenantTasks[tid] ?? []).map((t) => {
        if (!act.linkedTaskId || t.id !== act.linkedTaskId) return t;
        if (action === 'complete') {
          return {
            ...t,
            status: 'Completed' as const,
            completionRemarks: outcomeRemarks || outcome || 'Completed from Calendar',
            updatedAt: nowLabel(),
          };
        }
        if (action === 'reschedule') {
          return {
            ...t,
            dueDate: nextDate,
            dueTime: nextStart,
            status: 'Pending' as const,
            progressNote: rescheduleReason ? `Rescheduled: ${rescheduleReason}` : t.progressNote,
            updatedAt: nowLabel(),
          };
        }
        return t;
      });

      const notifOnReschedule =
        action === 'reschedule' && act.reminderSet
          ? [
              {
                id: `${tid}-notif-rsch-${Date.now().toString(36)}`,
                title: `Rescheduled reminder: ${act.title}`,
                message: `Moved to ${nextDate} at ${nextStart}${rescheduleReason ? ` — ${rescheduleReason}` : ''}`,
                timestamp: nowLabel(),
                read: false,
                category: 'system' as const,
                targetRoute: '/calendar',
                requiredModule: 'calendar' as const,
              },
              ...(s.tenantNotifications[tid] ?? []),
            ]
          : s.tenantNotifications[tid] ?? [];

      return {
        activities: { ...s.activities, [tid]: nextActs },
        tenantMeetings: { ...s.tenantMeetings, [tid]: nextMeetings },
        tenantVisits: { ...s.tenantVisits, [tid]: nextVisits },
        tenantCalls: { ...s.tenantCalls, [tid]: nextCalls },
        tenantTasks: { ...s.tenantTasks, [tid]: nextTasks },
        tenantNotifications: { ...s.tenantNotifications, [tid]: notifOnReschedule },
      };
    });

    get().addToast({
      title:
        action === 'complete'
          ? `Event completed`
          : action === 'reschedule'
          ? `Rescheduled to ${nextDate} ${nextStart}`
          : `Event cancelled`,
      description: 'Calendar, schedule, and customer timeline updated.',
      tone: action === 'cancel' ? 'warning' : 'success',
    });
  },

  updateNotificationPrefs: (prefs) => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantNotificationPrefs: {
        ...s.tenantNotificationPrefs,
        [tid]: prefs,
      },
    }));
    get().addToast({ title: 'Notification preferences saved', tone: 'success' });
  },

  toggleNotificationRead: (notificationId) => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: (s.tenantNotifications[tid] ?? []).map((n) =>
          n.id === notificationId ? { ...n, read: !n.read } : n
        ),
      },
    }));
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 4 Actions                             */
  /* ---------------------------------------------------------------------- */

  updateTargetSettings: (settings) => {
    const tid = get().activeTenantId;
    set((s) => ({
      tenantTargetSettings: { ...s.tenantTargetSettings, [tid]: settings },
    }));
    const basisName =
      settings.basis === 'confirmed_orders'
        ? 'Confirmed Order Value'
        : settings.basis === 'invoiced_value'
        ? 'Invoiced Value'
        : 'Collected Payment Value';
    get().addToast({
      title: `Target basis set to ${basisName}`,
      description: settings.includeQuotations
        ? 'Accepted quotations included in target progress.'
        : 'Quotations excluded from achieved sales (default rule).',
      tone: 'info',
    });
  },

  upsertSalesTarget: (target, isNew, reason) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const tenant = get().tenants[tid];
    const tenantToday = getTenantTodayDate(tenant?.timezone);
    const existingList = get().tenantTargets[tid] ?? [];
    const existing = !isNew ? existingList.find((t) => t.id === target.id) : undefined;

    if (
      existing &&
      (existing.status === 'Closed' ||
        (existing.effectiveTo && existing.effectiveTo < tenantToday))
    ) {
      get().addToast({
        title: 'Target is in a closed period',
        description: 'Closed-period targets are read-only and cannot be modified.',
        tone: 'warning',
      });
      return { ok: false, error: 'Closed-period targets cannot be modified.' };
    }

    const nextStatus = target.status ?? 'Approved';
    const employees = get().tenantEmployees[tid] ?? [];
    const emp =
      target.entityType === 'employee'
        ? employees.find((e) => e.id === target.entityId)
        : undefined;
    const effectiveFrom =
      target.effectiveFrom ??
      (target.periodType === 'Daily'
        ? target.periodLabel
        : target.periodType === 'Yearly'
        ? `${target.periodLabel}-01-01`
        : `${target.periodLabel}-01`);
    const effectiveTo =
      target.effectiveTo ??
      (target.periodType === 'Daily'
        ? target.periodLabel
        : target.periodType === 'Yearly'
        ? `${target.periodLabel}-12-31`
        : `${target.periodLabel}-31`);
    const timestamp = `${tenantToday} ${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;

    const enriched: SalesTargetRecord = {
      ...target,
      reportingManagerId: target.reportingManagerId ?? emp?.reportingManagerId,
      storeId: target.storeId ?? (target.entityType === 'store' ? target.entityId : emp?.storeId),
      status: nextStatus,
      createdById: target.createdById ?? actor?.id,
      lastModifiedById: actor?.id ?? target.lastModifiedById,
      effectiveFrom,
      effectiveTo,
      auditHistory: [
        {
          at: timestamp,
          by: actor?.name ?? 'System',
          action: isNew
            ? 'Created'
            : existing?.entityId !== target.entityId
              ? 'Reassigned'
              : 'Revised',
          status: nextStatus,
          effectiveFrom,
          effectiveTo,
          previousAmount: existing?.targetAmount,
          newAmount: target.targetAmount,
          previousOwnerId: existing?.entityId,
          newOwnerId: target.entityId,
          reason,
        },
        ...(existing?.auditHistory ?? target.auditHistory ?? []),
      ],
    };

    set((s) => {
      const list = s.tenantTargets[tid] ?? [];
      return {
        tenantTargets: {
          ...s.tenantTargets,
          [tid]: isNew
            ? [enriched, ...list]
            : list.map((t) => (t.id === enriched.id ? enriched : t)),
        },
      };
    });
    get().addToast({
      title: isNew
        ? `Target created for ${enriched.entityName}`
        : `Target updated for ${enriched.entityName}`,
      description:
        nextStatus === 'Pending Approval'
          ? 'Submitted for Company Admin / Super Admin approval.'
          : undefined,
      tone: 'success',
    });
    return { ok: true };
  },

  approveSalesTarget: (targetId, decision, reason) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const tenant = get().tenants[tid];
    const tenantToday = getTenantTodayDate(tenant?.timezone);
    const list = get().tenantTargets[tid] ?? [];
    const target = list.find((t) => t.id === targetId);
    if (!target) return { ok: false, error: 'Target not found.' };

    const canApproveRole =
      actor?.roleCategory === 'company_super_admin' ||
      (actor?.roleCategory === 'company_admin' &&
        Boolean(
          actor.permissions.modules.sales_targets?.actions.includes('approve') ||
            actor.permissions.modules.sales_targets?.actions.includes('manage')
        ));
    if (!canApproveRole) {
      get().addToast({
        title: 'Approval restricted',
        description: 'Only authorized Company Admins or Company Super Admins can approve targets.',
        tone: 'warning',
      });
      return { ok: false, error: 'Unauthorized to approve targets.' };
    }

    if (
      target.status === 'Closed' ||
      (target.effectiveTo && target.effectiveTo < tenantToday)
    ) {
      get().addToast({
        title: 'Target is in a closed period',
        description: 'Closed-period targets cannot be approved or modified.',
        tone: 'warning',
      });
      return { ok: false, error: 'Closed-period target cannot be modified.' };
    }

    if (target.lastModifiedById && actor?.id && target.lastModifiedById === actor.id) {
      get().addToast({
        title: 'Self-approval blocked',
        description: 'Separation of duties requires another authorized admin to approve your revision.',
        tone: 'warning',
      });
      return { ok: false, error: 'Cannot approve your own target revision.' };
    }

    const timestamp = `${tenantToday} ${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    set((s) => ({
      tenantTargets: {
        ...s.tenantTargets,
        [tid]: (s.tenantTargets[tid] ?? []).map((t) =>
          t.id === targetId
            ? {
                ...t,
                status: decision,
                approvedBy: actor?.name ?? 'Admin',
                approvedAt: timestamp,
                auditHistory: [
                  {
                    at: timestamp,
                    by: actor?.name ?? 'Admin',
                    action: decision,
                    status: decision,
                    effectiveFrom: t.effectiveFrom,
                    effectiveTo: t.effectiveTo,
                    reason,
                  },
                  ...(t.auditHistory ?? []),
                ],
              }
            : t
        ),
      },
    }));
    get().addToast({
      title: `Sales target ${decision.toLowerCase()}`,
      tone: decision === 'Approved' ? 'success' : 'warning',
    });
    return { ok: true };
  },

  upsertCategory: (category, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const list = s.tenantCategories[tid] ?? [];
      const products = s.tenantProducts[tid] ?? [];
      return {
        tenantCategories: {
          ...s.tenantCategories,
          [tid]: isNew ? [category, ...list] : list.map((c) => (c.id === category.id ? category : c)),
        },
        tenantProducts: isNew
          ? s.tenantProducts
          : {
              ...s.tenantProducts,
              [tid]: products.map((p) =>
                p.categoryId === category.id ? { ...p, categoryName: category.name } : p
              ),
            },
      };
    });
    get().addToast({
      title: isNew ? `Category "${category.name}" created` : `Updated "${category.name}"`,
      tone: 'success',
    });
  },

  upsertAttributeDef: (attr, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const list = s.tenantAttributes[tid] ?? [];
      return {
        tenantAttributes: {
          ...s.tenantAttributes,
          [tid]: isNew ? [attr, ...list] : list.map((a) => (a.id === attr.id ? attr : a)),
        },
      };
    });
    get().addToast({
      title: isNew ? `Attribute "${attr.name}" added` : `Updated "${attr.name}"`,
      tone: 'success',
    });
  },

  upsertProduct: (product, isNew) => {
    const tid = get().activeTenantId;
    set((s) => {
      const list = s.tenantProducts[tid] ?? [];
      return {
        tenantProducts: {
          ...s.tenantProducts,
          [tid]: isNew ? [product, ...list] : list.map((p) => (p.id === product.id ? product : p)),
        },
      };
    });
    get().addToast({
      title: isNew ? `Product "${product.name}" added` : `Updated "${product.name}"`,
      description: `${product.variants.length} SKU variant(s) saved.`,
      tone: 'success',
    });
  },

  deleteProduct: (productId) => {
    const tid = get().activeTenantId;
    const existing = (get().tenantProducts[tid] ?? []).find((p) => p.id === productId);
    if (!existing) return;
    set((s) => ({
      tenantProducts: {
        ...s.tenantProducts,
        [tid]: (s.tenantProducts[tid] ?? []).filter((p) => p.id !== productId),
      },
    }));
    get().addToast({
      title: `Product "${existing.name}" deleted`,
      description: `${existing.code} removed from catalogue.`,
      tone: 'info',
    });
  },

  addLabelHistory: (entry) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser?.name ?? 'System User';
    const record: LabelHistoryRecord = {
      ...entry,
      id: `${tid}-lbl-${Date.now().toString(36)}`,
      timestamp: nowLabel(),
      userName: actor,
    };
    set((s) => ({
      tenantLabelHistory: {
        ...s.tenantLabelHistory,
        [tid]: [record, ...(s.tenantLabelHistory[tid] ?? [])].slice(0, 50),
      },
    }));
  },

  updateReorderLevel: (balanceId, reorderLevel) => {
    const tid = get().activeTenantId;
    const clamped = Math.max(0, Math.round(reorderLevel));
    const existing = (get().tenantStockBalances[tid] ?? []).find((b) => b.id === balanceId);
    if (!existing) return;
    set((s) => ({
      tenantStockBalances: {
        ...s.tenantStockBalances,
        [tid]: (s.tenantStockBalances[tid] ?? []).map((b) =>
          b.id === balanceId ? { ...b, reorderLevel: clamped } : b
        ),
      },
    }));
    get().addToast({
      title: `Reorder level updated (${existing.sku})`,
      description: `${existing.warehouseName} threshold set to ${clamped}.`,
      tone: 'success',
    });
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 5 Actions                             */
  /* ---------------------------------------------------------------------- */

  recordStockOperation: ({
    variantId,
    warehouseId,
    type,
    quantity,
    reason,
    reference,
    supplier,
    date,
    remarks,
    allowNegative,
    reorderLevel,
    issueToType,
    issueToTarget,
    adjustmentDirection,
    classifyAsDamaged,
    requiresApproval,
    saveAsDraft,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const balances = get().tenantStockBalances[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const stores = get().tenantStores[tid] ?? [];

    const loc =
      warehouses.find((w) => w.id === warehouseId) ??
      stores.find((s) => s.id === warehouseId);
    const matchedProd = products.find((p) => p.variants.some((v) => v.id === variantId));
    const matchedVar = matchedProd?.variants.find((v) => v.id === variantId);

    if (!loc || !matchedProd || !matchedVar) {
      return { ok: false, error: 'Selected SKU or location not found.' };
    }
    if (!reason.trim()) {
      return { ok: false, error: 'A mandatory reason is required for all stock operations.' };
    }

    const canOverrideNegative =
      Boolean(allowNegative) &&
      (actor?.roleCategory === 'company_super_admin' ||
        hasSpecialCapability(actor, 'approveTransactions'));

    const existingBal = balances.find(
      (b) => b.variantId === variantId && b.warehouseId === warehouseId
    );
    const currentOnHand = existingBal?.onHand ?? 0;
    const currentReserved = existingBal?.reserved ?? 0;
    const currentDamaged = existingBal?.damaged ?? 0;
    const currentAvailable = computeAvailableStock({
      onHand: currentOnHand,
      reserved: currentReserved,
      damaged: currentDamaged,
    });

    let nextOnHand = currentOnHand;
    let nextDamaged = currentDamaged;
    let delta = 0;
    let damagedDelta = 0;

    if (type === 'Receipt') {
      if (quantity <= 0) return { ok: false, error: 'Receipt quantity must be greater than zero.' };
      delta = quantity;
      nextOnHand = currentOnHand + quantity;
    } else if (type === 'Issue') {
      if (quantity <= 0) return { ok: false, error: 'Issue quantity must be greater than zero.' };
      if (quantity > currentAvailable) {
        return {
          ok: false,
          error: `Issue quantity (${quantity}) exceeds available stock (${currentAvailable} available; ${currentReserved} reserved).`,
        };
      }
      delta = -quantity;
      nextOnHand = currentOnHand - quantity;
    } else if (type === 'Damage / Write-Off') {
      if (quantity <= 0) return { ok: false, error: 'Damage quantity must be greater than zero.' };
      if (quantity > currentAvailable) {
        return {
          ok: false,
          error: `Cannot mark ${quantity} damaged; only ${currentAvailable} available units are unreserved.`,
        };
      }
      delta = -quantity;
      damagedDelta = quantity;
      nextDamaged = currentDamaged + quantity;
    } else if (type === 'Cycle Count') {
      if (quantity < 0) return { ok: false, error: 'Physical count cannot be negative.' };
      if (quantity < currentReserved + currentDamaged) {
        return {
          ok: false,
          error: `Physical count (${quantity}) cannot be less than locked reserved + damaged (${currentReserved + currentDamaged}).`,
        };
      }
      delta = quantity - currentOnHand;
      nextOnHand = quantity;
    } else if (type === 'Adjustment') {
      if (quantity === 0) return { ok: false, error: 'Adjustment quantity cannot be zero.' };
      if (classifyAsDamaged && quantity < 0) {
        const mag = Math.abs(quantity);
        if (mag > currentAvailable) {
          return {
            ok: false,
            error: `Cannot classify ${mag} unit(s) as damaged; only ${currentAvailable} available.`,
          };
        }
        delta = -mag;
        damagedDelta = mag;
        nextDamaged = currentDamaged + mag;
      } else {
        if (!canOverrideNegative && currentOnHand + quantity < currentReserved + currentDamaged) {
          return {
            ok: false,
            error: `Adjustment violates stock constraints (${currentAvailable} available; ${currentReserved} reserved).`,
          };
        }
        delta = quantity;
        nextOnHand = currentOnHand + quantity;
      }
    }

    const colour = matchedVar.colour ?? matchedVar.attributes.Colour;
    const size = matchedVar.size ?? matchedVar.attributes.Size;
    const attrSummary =
      colour && size
        ? `${colour} • Size ${size}`
        : Object.values(matchedVar.attributes).join(' • ') || matchedProd.unit;

    const isPendingApproval = Boolean(requiresApproval) && !saveAsDraft;
    const isUnposted = Boolean(saveAsDraft) || isPendingApproval;

    const updatedBal: StockBalanceRecord = existingBal
      ? {
          ...existingBal,
          productCode: matchedProd.code,
          productName: matchedProd.name,
          colour,
          size,
          attributesLabel: attrSummary,
          onHand: nextOnHand,
          damaged: nextDamaged,
          reorderLevel:
            reorderLevel !== undefined && Number.isFinite(reorderLevel) && reorderLevel >= 0
              ? reorderLevel
              : existingBal.reorderLevel,
          lastUpdated: date ? `${date} (${nowLabel()})` : nowLabel(),
        }
      : {
          id: `${tid}-sb-${Date.now().toString(36)}`,
          productId: matchedProd.id,
          productCode: matchedProd.code,
          productName: matchedProd.name,
          variantId: matchedVar.id,
          sku: matchedVar.sku,
          colour,
          size,
          attributesLabel: attrSummary,
          unit: matchedProd.unit,
          warehouseId: loc.id,
          warehouseName: loc.name,
          onHand: nextOnHand,
          reserved: 0,
          damaged: nextDamaged,
          reorderLevel:
            reorderLevel !== undefined && Number.isFinite(reorderLevel) && reorderLevel >= 0
              ? reorderLevel
              : 20,
          costPrice: matchedVar.costPrice,
          lastUpdated: date ? `${date} (${nowLabel()})` : nowLabel(),
        };

    const nextBalances = isUnposted
      ? balances
      : existingBal
      ? balances.map((b) => (b.id === existingBal.id ? updatedBal : b))
      : [updatedBal, ...balances];

    const fullReason = [
      reason.trim(),
      issueToType
        ? `Issued to ${issueToType}${issueToTarget?.trim() ? `: ${issueToTarget.trim()}` : ''}`
        : '',
      supplier?.trim() ? `Supplier: ${supplier.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' • ');

    const sysRef = `${type === 'Cycle Count' ? 'CNT' : type.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-5)}`;
    const actorName = actor?.name ?? 'Inventory Staff';
    const movement: StockMovementRecord = {
      id: `${tid}-mv-${Date.now().toString(36)}`,
      reference: sysRef,
      referenceNumber: reference?.trim() || undefined,
      timestamp: date ? `${date} • ${nowLabel()}` : nowLabel(),
      date: date || undefined,
      productId: matchedProd.id,
      productName: matchedProd.name,
      variantId: matchedVar.id,
      sku: matchedVar.sku,
      colour,
      size,
      warehouseId: loc.id,
      warehouseName: loc.name,
      type,
      previousOnHand: currentOnHand,
      quantityDelta: delta,
      balanceAfter: isUnposted ? currentOnHand : nextOnHand,
      damagedDelta: damagedDelta || undefined,
      reservedSnapshot: currentReserved,
      availableSnapshot: isUnposted
        ? currentAvailable
        : computeAvailableStock({
            onHand: nextOnHand,
            reserved: currentReserved,
            damaged: nextDamaged,
          }),
      reason: fullReason,
      remarks: remarks?.trim() || undefined,
      issueToType,
      issueToTarget: issueToTarget?.trim() || undefined,
      adjustmentDirection,
      actorName,
      authorizedBy: isUnposted ? 'Pending' : actorName,
      approvedBy: isUnposted ? undefined : isPendingApproval ? undefined : actorName,
      approvalStatus: saveAsDraft
        ? 'Not Required'
        : isPendingApproval
        ? 'Pending Approval'
        : 'Approved',
      postedStatus: saveAsDraft ? 'Draft' : isPendingApproval ? 'Unposted' : 'Posted',
      auditHistory: [
        {
          timestamp: nowLabel(),
          actor: actorName,
          action: saveAsDraft
            ? 'Saved as Draft'
            : isPendingApproval
            ? 'Submitted for Approval'
            : 'Posted',
          summary: `${type} (${delta >= 0 ? `+${delta}` : delta} ${matchedProd.unit}) — ${fullReason}`,
        },
      ],
    };

    const totalSkuStock = nextBalances
      .filter((b) => b.variantId === variantId)
      .reduce((acc, b) => acc + b.onHand, 0);

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: nextBalances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: [movement, ...(s.tenantStockMovements[tid] ?? [])],
      },
      tenantProducts: isUnposted
        ? s.tenantProducts
        : {
            ...s.tenantProducts,
            [tid]: (s.tenantProducts[tid] ?? []).map((p) =>
              p.id === matchedProd.id
                ? {
                    ...p,
                    variants: p.variants.map((v) =>
                      v.id === variantId ? { ...v, stockOnHand: totalSkuStock } : v
                    ),
                  }
                : p
            ),
          },
    }));

    get().addToast({
      title: isPendingApproval
        ? `${type} submitted for approval (${matchedVar.sku})`
        : saveAsDraft
        ? `${type} saved as draft (${matchedVar.sku})`
        : `${type} posted (${matchedVar.sku})`,
      description: `${delta >= 0 ? `+${delta}` : delta} ${matchedProd.unit} at ${loc.name}`,
      tone: isPendingApproval ? 'warning' : 'success',
    });

    return { ok: true, movement };
  },

  approveAndPostMovement: (movementId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const movements = get().tenantStockMovements[tid] ?? [];
    const balances = get().tenantStockBalances[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];
    const mv = movements.find((m) => m.id === movementId);
    if (!mv) return { ok: false, error: 'Movement record not found.' };
    if (mv.postedStatus === 'Posted') {
      return { ok: false, error: 'Movement is already posted.' };
    }

    const existingBal = balances.find(
      (b) =>
        (mv.variantId ? b.variantId === mv.variantId : b.sku === mv.sku) &&
        b.warehouseId === mv.warehouseId
    );
    const currentOnHand = existingBal?.onHand ?? 0;
    const currentReserved = existingBal?.reserved ?? 0;
    const currentDamaged = existingBal?.damaged ?? 0;

    let nextOnHand = currentOnHand;
    let nextDamaged = currentDamaged;
    if (mv.damagedDelta && mv.damagedDelta > 0) {
      if (mv.damagedDelta > currentOnHand - currentReserved - currentDamaged) {
        return { ok: false, error: 'Insufficient available stock to post damaged classification.' };
      }
      nextDamaged = currentDamaged + mv.damagedDelta;
    } else {
      nextOnHand = currentOnHand + mv.quantityDelta;
      if (nextOnHand < currentReserved + currentDamaged) {
        return {
          ok: false,
          error: `Posting would violate locked reserved + damaged (${currentReserved + currentDamaged}).`,
        };
      }
    }

    const nextAvailable = computeAvailableStock({
      onHand: nextOnHand,
      reserved: currentReserved,
      damaged: nextDamaged,
    });
    const approverName = actor?.name ?? 'Inventory Manager';

    const nextBalances = existingBal
      ? balances.map((b) =>
          b.id === existingBal.id
            ? { ...b, onHand: nextOnHand, damaged: nextDamaged, lastUpdated: nowLabel() }
            : b
        )
      : balances;

    const updatedMv: StockMovementRecord = {
      ...mv,
      previousOnHand: currentOnHand,
      balanceAfter: nextOnHand,
      reservedSnapshot: currentReserved,
      availableSnapshot: nextAvailable,
      approvalStatus: 'Approved',
      postedStatus: 'Posted',
      approvedBy: approverName,
      authorizedBy: approverName,
      auditHistory: [
        ...(mv.auditHistory ?? []),
        {
          timestamp: nowLabel(),
          actor: approverName,
          action: 'Approved & Posted',
          summary: `Posted to stock ledger. New On-Hand: ${nextOnHand}, Available: ${nextAvailable}.`,
        },
      ],
    };

    const totalSkuStock = nextBalances
      .filter((b) => (mv.variantId ? b.variantId === mv.variantId : b.sku === mv.sku))
      .reduce((acc, b) => acc + b.onHand, 0);

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: nextBalances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: movements.map((m) => (m.id === movementId ? updatedMv : m)),
      },
      tenantProducts: {
        ...s.tenantProducts,
        [tid]: products.map((p) =>
          p.id === mv.productId
            ? {
                ...p,
                variants: p.variants.map((v) =>
                  v.sku === mv.sku ? { ...v, stockOnHand: totalSkuStock } : v
                ),
              }
            : p
        ),
      },
    }));

    get().addToast({
      title: `Approved & posted ${mv.reference}`,
      description: `${mv.sku} updated to On-Hand ${nextOnHand} (${nextAvailable} available).`,
      tone: 'success',
    });
    return { ok: true };
  },

  updateMovementRecord: (movementId, patch) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const movements = get().tenantStockMovements[tid] ?? [];
    const mv = movements.find((m) => m.id === movementId);
    if (!mv) return { ok: false, error: 'Movement not found.' };
    if (mv.postedStatus === 'Posted' || mv.postedStatus === 'Reversed') {
      return {
        ok: false,
        error: 'Posted stock movements cannot be overwritten directly. Create a reversal instead.',
      };
    }

    const actorName = actor?.name ?? 'Inventory Staff';
    const nextDelta = patch.quantityDelta !== undefined ? patch.quantityDelta : mv.quantityDelta;
    const nextReason = patch.reason !== undefined ? patch.reason.trim() : mv.reason;
    if (!nextReason) return { ok: false, error: 'Reason cannot be empty.' };

    const updatedMv: StockMovementRecord = {
      ...mv,
      quantityDelta: nextDelta,
      reason: nextReason,
      remarks: patch.remarks !== undefined ? patch.remarks.trim() || undefined : mv.remarks,
      referenceNumber:
        patch.referenceNumber !== undefined
          ? patch.referenceNumber.trim() || undefined
          : mv.referenceNumber,
      approvalStatus: patch.resubmitForApproval ? 'Pending Approval' : mv.approvalStatus,
      postedStatus: patch.resubmitForApproval ? 'Unposted' : mv.postedStatus,
      auditHistory: [
        ...(mv.auditHistory ?? []),
        {
          timestamp: nowLabel(),
          actor: actorName,
          action: patch.resubmitForApproval ? 'Edited & Resubmitted' : 'Edited Draft',
          summary: `Updated qty delta to ${nextDelta >= 0 ? `+${nextDelta}` : nextDelta}; reason: ${nextReason}`,
        },
      ],
    };

    set((s) => ({
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: movements.map((m) => (m.id === movementId ? updatedMv : m)),
      },
    }));

    get().addToast({
      title: `Updated ${mv.reference}`,
      description: patch.resubmitForApproval ? 'Resubmitted for approval.' : 'Draft updated.',
      tone: 'success',
    });
    return { ok: true };
  },

  reverseMovementRecord: (movementId, reason) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const movements = get().tenantStockMovements[tid] ?? [];
    const balances = get().tenantStockBalances[tid] ?? [];
    const mv = movements.find((m) => m.id === movementId);
    if (!mv) return { ok: false, error: 'Movement not found.' };
    if (mv.postedStatus === 'Reversed') {
      return { ok: false, error: 'This movement has already been reversed.' };
    }
    if (!reason.trim()) {
      return { ok: false, error: 'A reason is required to reverse a posted movement.' };
    }

    const existingBal = balances.find(
      (b) =>
        (mv.variantId ? b.variantId === mv.variantId : b.sku === mv.sku) &&
        b.warehouseId === mv.warehouseId
    );
    const currentOnHand = existingBal?.onHand ?? 0;
    const currentReserved = existingBal?.reserved ?? 0;
    const currentDamaged = existingBal?.damaged ?? 0;

    let nextOnHand = currentOnHand;
    let nextDamaged = currentDamaged;
    const revDelta = mv.damagedDelta ? mv.damagedDelta : -mv.quantityDelta;

    if (mv.damagedDelta && mv.damagedDelta > 0) {
      nextDamaged = Math.max(0, currentDamaged - mv.damagedDelta);
    } else {
      nextOnHand = currentOnHand + revDelta;
      if (nextOnHand < currentReserved + currentDamaged) {
        return {
          ok: false,
          error: `Cannot reverse: resulting On-Hand (${nextOnHand}) would fall below locked reserved + damaged (${currentReserved + currentDamaged}).`,
        };
      }
    }

    const actorName = actor?.name ?? 'Inventory Manager';
    const nextAvailable = computeAvailableStock({
      onHand: nextOnHand,
      reserved: currentReserved,
      damaged: nextDamaged,
    });

    const reversalMv: StockMovementRecord = {
      id: `${tid}-mv-rev-${Date.now().toString(36)}`,
      reference: `REV-${mv.reference}`,
      timestamp: nowLabel(),
      productId: mv.productId,
      productName: mv.productName,
      variantId: mv.variantId,
      sku: mv.sku,
      colour: mv.colour,
      size: mv.size,
      warehouseId: mv.warehouseId,
      warehouseName: mv.warehouseName,
      type: 'Adjustment',
      previousOnHand: currentOnHand,
      quantityDelta: mv.damagedDelta ? mv.damagedDelta : revDelta,
      balanceAfter: nextOnHand,
      damagedDelta: mv.damagedDelta ? -mv.damagedDelta : undefined,
      reservedSnapshot: currentReserved,
      availableSnapshot: nextAvailable,
      reason: `Reversal of ${mv.reference}: ${reason.trim()}`,
      referenceNumber: mv.reference,
      actorName,
      authorizedBy: actorName,
      approvedBy: actorName,
      approvalStatus: 'Approved',
      postedStatus: 'Posted',
      auditHistory: [
        {
          timestamp: nowLabel(),
          actor: actorName,
          action: 'Reversal Posted',
          summary: `Reversed ${mv.reference} (${reason.trim()})`,
        },
      ],
    };

    const markedOriginal: StockMovementRecord = {
      ...mv,
      postedStatus: 'Reversed',
      auditHistory: [
        ...(mv.auditHistory ?? []),
        {
          timestamp: nowLabel(),
          actor: actorName,
          action: 'Reversed',
          summary: `Offset by ${reversalMv.reference}: ${reason.trim()}`,
        },
      ],
    };

    const nextBalances = existingBal
      ? balances.map((b) =>
          b.id === existingBal.id
            ? { ...b, onHand: nextOnHand, damaged: nextDamaged, lastUpdated: nowLabel() }
            : b
        )
      : balances;

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: nextBalances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: [
          reversalMv,
          ...movements.map((m) => (m.id === movementId ? markedOriginal : m)),
        ],
      },
    }));

    get().addToast({
      title: `Reversed ${mv.reference}`,
      description: `Created offsetting entry ${reversalMv.reference}.`,
      tone: 'info',
    });
    return { ok: true };
  },

  createReorderRequest: ({ balanceId, requestedQty, remarks }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const balances = get().tenantStockBalances[tid] ?? [];
    const existingList = get().tenantReorderRequests[tid] ?? [];
    const stores = get().tenantStores[tid] ?? [];
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];

    const res = createReorderRequestPure({
      tenantId: tid,
      actor,
      balanceId,
      requestedQty,
      remarks,
      balances,
      stores,
      warehouses,
      products,
      existingReorders: existingList,
      timestamp: nowLabel(),
    });

    if (!res.ok || !res.record || !res.nextReorders) {
      return { ok: false, error: res.error || 'Could not create reorder request.' };
    }

    const record = res.record;
    set((s) => ({
      tenantReorderRequests: {
        ...s.tenantReorderRequests,
        [tid]: res.nextReorders!,
      },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [
          {
            id: `${tid}-ro-notif-${Date.now().toString(36)}`,
            title: `Store Reorder ${record.reorderNumber} — ${record.storeName}`,
            message: `${record.storeName} requested ${record.requestedQty} units of ${record.sku} (${record.productName}).`,
            timestamp: 'Just now',
            read: false,
            category: 'inventory',
            targetRoute: '/inventory',
            requiredModule: 'inventory',
          },
          ...(s.tenantNotifications[tid] ?? []),
        ],
      },
    }));

    get().logTenantAudit({
      action: `Created Reorder ${record.reorderNumber}`,
      module: 'Inventory',
      recordRef: record.reorderNumber,
      outcome: 'Success',
      changeSummary: `${record.storeName} requested ${record.requestedQty} × ${record.sku}`,
    });

    get().addToast({
      title: `Reorder ${record.reorderNumber} submitted`,
      description: `${record.storeName} requested ${record.requestedQty} units of ${record.sku}.`,
      tone: 'success',
    });

    return { ok: true, record };
  },

  fulfilReorderRequest: ({
    reorderId,
    sourceWarehouseId,
    fulfilledQty,
    fulfilmentTransactionId,
    notes,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const reorders = get().tenantReorderRequests[tid] ?? [];
    const balances = get().tenantStockBalances[tid] ?? [];
    const movements = get().tenantStockMovements[tid] ?? [];
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const stores = get().tenantStores[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];

    const res = fulfilReorderRequestPure({
      tenantId: tid,
      actor,
      reorderId,
      sourceWarehouseId,
      fulfilledQty,
      fulfilmentTransactionId,
      notes,
      reorders,
      balances,
      movements,
      warehouses,
      stores,
      products,
      timestamp: nowLabel(),
    });

    if (
      !res.ok ||
      !res.fulfilmentEntry ||
      !res.nextReorders ||
      !res.nextBalances ||
      !res.nextMovements
    ) {
      return { ok: false, error: res.error || 'Could not fulfil reorder request.' };
    }

    const entry = res.fulfilmentEntry;
    const nextBalances = res.nextBalances;
    const req = reorders.find((r) => r.id === reorderId)!;
    const nextProducts = products.map((p) => {
      if (p.id !== req.productId) return p;
      return {
        ...p,
        variants: p.variants.map((v) => {
          if (v.id !== req.variantId) return v;
          const totalOnHand = nextBalances
            .filter((b) => b.variantId === v.id)
            .reduce((sum, b) => sum + b.onHand, 0);
          return { ...v, stockOnHand: totalOnHand };
        }),
      };
    });

    // Single atomic state commit for warehouse deduction, store addition, ledger entries, and reorder progress
    set((s) => ({
      tenantStockBalances: {
        ...s.tenantStockBalances,
        [tid]: nextBalances,
      },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: res.nextMovements!,
      },
      tenantReorderRequests: {
        ...s.tenantReorderRequests,
        [tid]: res.nextReorders!,
      },
      tenantProducts: {
        ...s.tenantProducts,
        [tid]: nextProducts,
      },
    }));

    get().logTenantAudit({
      action: `Fulfilled Reorder ${req.reorderNumber} (+${entry.fulfilledQty})`,
      module: 'Inventory',
      recordRef: req.reorderNumber,
      outcome: 'Success',
      changeSummary: `${entry.sourceWarehouseName} (-${entry.fulfilledQty}) → ${req.storeName} (+${entry.fulfilledQty}) • Tx ${entry.id}`,
    });

    get().addToast({
      title: `Fulfilled ${entry.fulfilledQty} × ${req.sku}`,
      description: `Deducted from ${entry.sourceWarehouseName} and added to ${req.storeName}.`,
      tone: 'success',
    });

    return { ok: true, fulfilmentEntry: entry };
  },

  createStockTransfer: ({
    sourceWarehouseId,
    destWarehouseId,
    items,
    requiresApproval,
    saveAsDraft,
    reason,
    transferDate,
    expectedArrivalDate,
    notes,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const stores = get().tenantStores[tid] ?? [];
    const allLocations = [...warehouses, ...stores];
    const balances = get().tenantStockBalances[tid] ?? [];
    const transfers = get().tenantStockTransfers[tid] ?? [];

    if (sourceWarehouseId === destWarehouseId) {
      return { ok: false, error: 'Source and destination locations must be different.' };
    }
    if (items.length === 0 || items.some((i) => i.quantity <= 0)) {
      return { ok: false, error: 'Select at least one SKU with a positive quantity.' };
    }

    for (const item of items) {
      const bal = balances.find(
        (b) => b.variantId === item.variantId && b.warehouseId === sourceWarehouseId
      );
      const avail = bal ? computeAvailableStock(bal) : 0;
      if (item.quantity > avail) {
        return {
          ok: false,
          error: `Insufficient available stock for ${item.sku} at source (${avail} available).`,
        };
      }
    }

    const srcWh = allLocations.find((w) => w.id === sourceWarehouseId);
    const dstWh = allLocations.find((w) => w.id === destWarehouseId);
    if (!srcWh || !dstWh) return { ok: false, error: 'Invalid location selection.' };

    const initialStatus: TransferStatus = saveAsDraft
      ? 'Draft'
      : requiresApproval
      ? 'Pending Approval'
      : 'Approved';

    const trf: StockTransferRecord = {
      id: `${tid}-trf-${Date.now().toString(36)}`,
      transferNumber: `TRF-${tid.toUpperCase().slice(0, 3)}-${100 + transfers.length + 1}`,
      sourceWarehouseId,
      sourceWarehouseName: srcWh.name,
      destWarehouseId,
      destWarehouseName: dstWh.name,
      items,
      status: initialStatus,
      requiresApproval,
      reason: reason?.trim() || 'Store Replenishment',
      transferDate: transferDate || undefined,
      expectedArrivalDate: expectedArrivalDate || undefined,
      requestedBy: actor?.name ?? 'Inventory Staff',
      approvedBy: initialStatus === 'Approved' ? actor?.name : undefined,
      notes: notes.trim() || 'Inter-location replenishment transfer',
      createdAt: nowLabel(),
      updatedAt: nowLabel(),
    };

    const nextBalances =
      initialStatus === 'Approved'
        ? balances.map((b) => {
            if (b.warehouseId !== sourceWarehouseId) return b;
            const match = items.find((i) => i.variantId === b.variantId);
            return match
              ? { ...b, reserved: b.reserved + match.quantity, lastUpdated: nowLabel() }
              : b;
          })
        : balances;

    set((s) => ({
      tenantStockBalances:
        initialStatus === 'Approved'
          ? { ...s.tenantStockBalances, [tid]: nextBalances }
          : s.tenantStockBalances,
      tenantStockTransfers: {
        ...s.tenantStockTransfers,
        [tid]: [trf, ...(s.tenantStockTransfers[tid] ?? [])],
      },
      tenantNotifications:
        !saveAsDraft && requiresApproval
          ? {
              ...s.tenantNotifications,
              [tid]: [
                {
                  id: `${tid}-notif-${Date.now().toString(36)}`,
                  title: `Transfer approval needed: ${trf.transferNumber}`,
                  message: `${trf.requestedBy} requested transfer from ${srcWh.name} to ${dstWh.name}.`,
                  timestamp: nowLabel(),
                  read: false,
                  category: 'approval',
                  targetRoute: '/inventory?tab=transfers',
                  requiredModule: 'transfers',
                },
                ...(s.tenantNotifications[tid] ?? []),
              ],
            }
          : s.tenantNotifications,
    }));

    get().logTenantAudit({
      action: `Created Transfer ${trf.transferNumber} (${initialStatus})`,
      module: 'Inventory',
      recordRef: trf.transferNumber,
      outcome: 'Success',
      changeSummary: `${srcWh.name} → ${dstWh.name} • ${items.length} SKU(s)`,
    });

    get().addToast({
      title: `${trf.transferNumber} ${saveAsDraft ? 'saved as draft' : 'created'}`,
      description: saveAsDraft
        ? 'Submit transfer when ready for approval or dispatch.'
        : requiresApproval
        ? 'Queued for approval before dispatch.'
        : 'Approved and ready for dispatch.',
      tone: 'success',
    });

    return { ok: true, transfer: trf };
  },

  advanceStockTransfer: ({
    transferId,
    action,
    receivedQuantities,
    carrierRef,
    transport,
    receiptRemarks,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const transfers = get().tenantStockTransfers[tid] ?? [];
    const trf = transfers.find((t) => t.id === transferId);
    if (!trf) return { ok: false, error: 'Transfer not found.' };

    let balances = [...(get().tenantStockBalances[tid] ?? [])];
    const newMovements: StockMovementRecord[] = [];
    const products = get().tenantProducts[tid] ?? [];

    if (action === 'cancel') {
      if (trf.status === 'In Transit' || trf.status === 'Received' || trf.status === 'Completed') {
        return { ok: false, error: 'Cannot cancel a transfer after dispatch.' };
      }
      if (trf.status === 'Approved') {
        balances = balances.map((b) => {
          if (b.warehouseId !== trf.sourceWarehouseId) return b;
          const match = trf.items.find((i) => i.variantId === b.variantId);
          return match
            ? { ...b, reserved: Math.max(0, b.reserved - match.quantity), lastUpdated: nowLabel() }
            : b;
        });
      }
      set((s) => ({
        tenantStockBalances:
          trf.status === 'Approved'
            ? { ...s.tenantStockBalances, [tid]: balances }
            : s.tenantStockBalances,
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId ? { ...t, status: 'Cancelled', updatedAt: nowLabel() } : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `Cancelled Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `${trf.sourceWarehouseName} → ${trf.destWarehouseName}`,
      });
      get().addToast({ title: `${trf.transferNumber} cancelled`, tone: 'warning' });
      return { ok: true };
    }

    if (action === 'submit') {
      const nextStatus: TransferStatus = trf.requiresApproval ? 'Pending Approval' : 'Approved';
      if (nextStatus === 'Approved') {
        balances = balances.map((b) => {
          if (b.warehouseId !== trf.sourceWarehouseId) return b;
          const match = trf.items.find((i) => i.variantId === b.variantId);
          return match
            ? { ...b, reserved: b.reserved + match.quantity, lastUpdated: nowLabel() }
            : b;
        });
      }
      set((s) => ({
        tenantStockBalances:
          nextStatus === 'Approved'
            ? { ...s.tenantStockBalances, [tid]: balances }
            : s.tenantStockBalances,
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: nextStatus,
                  approvedBy: nextStatus === 'Approved' ? actor?.name ?? 'Manager' : t.approvedBy,
                  updatedAt: nowLabel(),
                }
              : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `Submitted Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `Status → ${nextStatus}`,
      });
      get().addToast({
        title: `${trf.transferNumber} submitted`,
        description: nextStatus === 'Approved' ? 'Ready for dispatch.' : 'Queued for approval.',
        tone: 'success',
      });
      return { ok: true };
    }

    if (action === 'approve') {
      if (actor && actor.roleCategory !== 'company_super_admin' && trf.requestedBy === actor.name) {
        const error = 'You cannot approve your own transfer request.';
        get().addToast({ title: 'Approval blocked', description: error, tone: 'error' });
        return { ok: false, error };
      }
      balances = balances.map((b) => {
        if (b.warehouseId !== trf.sourceWarehouseId) return b;
        const match = trf.items.find((i) => i.variantId === b.variantId);
        return match
          ? { ...b, reserved: b.reserved + match.quantity, lastUpdated: nowLabel() }
          : b;
      });
      set((s) => ({
        tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: 'Approved',
                  approvedBy: actor?.name ?? 'Approver',
                  updatedAt: nowLabel(),
                }
              : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `Approved Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `Reserved source stock at ${trf.sourceWarehouseName}`,
      });
      get().addToast({ title: `${trf.transferNumber} approved for dispatch`, tone: 'success' });
      return { ok: true };
    }

    if (action === 'dispatch') {
      const resolvedRef =
        transport?.trackingOrVehicleRef?.trim() || carrierRef?.trim() || '';
      const resolvedCarrier = transport?.carrierName?.trim() || '';
      const refSummary = [resolvedCarrier, resolvedRef].filter(Boolean).join(' • ');
      for (const item of trf.items) {
        const srcBal = balances.find(
          (b) => b.variantId === item.variantId && b.warehouseId === trf.sourceWarehouseId
        );
        const dispatchable = srcBal ? Math.max(0, srcBal.onHand - srcBal.damaged) : 0;
        if (!srcBal || item.quantity > dispatchable) {
          return {
            ok: false,
            error: `Cannot dispatch ${item.sku}: insufficient stock (${dispatchable} usable on-hand).`,
          };
        }
        const nextOnHand = srcBal.onHand - item.quantity;
        const nextReserved = Math.max(0, srcBal.reserved - item.quantity);
        balances = balances.map((b) =>
          b.id === srcBal.id
            ? { ...b, onHand: nextOnHand, reserved: nextReserved, lastUpdated: nowLabel() }
            : b
        );
        newMovements.push({
          id: `${tid}-mv-${Date.now().toString(36)}-${item.sku}`,
          reference: trf.transferNumber,
          referenceNumber: resolvedRef || undefined,
          timestamp: nowLabel(),
          productId: item.productId,
          productName: item.productName,
          variantId: item.variantId,
          sku: item.sku,
          colour: item.colour ?? srcBal.colour,
          size: item.size ?? srcBal.size,
          warehouseId: trf.sourceWarehouseId,
          warehouseName: trf.sourceWarehouseName,
          type: 'Transfer Out',
          previousOnHand: srcBal.onHand,
          quantityDelta: -item.quantity,
          balanceAfter: nextOnHand,
          reason: `Dispatched to ${trf.destWarehouseName}${refSummary ? ` (${refSummary})` : ''}`,
          actorName: actor?.name ?? 'Warehouse Lead',
          authorizedBy: trf.approvedBy ?? actor?.name ?? 'Manager',
          approvalStatus: 'Approved',
          postedStatus: 'Posted',
        });
      }

      set((s) => ({
        tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
        tenantStockMovements: {
          ...s.tenantStockMovements,
          [tid]: [...newMovements, ...(s.tenantStockMovements[tid] ?? [])],
        },
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: 'Dispatched',
                  carrierRef: resolvedRef || t.carrierRef,
                  transport: transport ?? t.transport,
                  dispatchedBy: actor?.name ?? 'Warehouse Lead',
                  updatedAt: nowLabel(),
                }
              : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `Dispatched Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `${trf.sourceWarehouseName} → ${trf.destWarehouseName}${refSummary ? ` • ${refSummary}` : ''}`,
      });
      get().addToast({
        title: `${trf.transferNumber} dispatched`,
        description: `Stock deducted from ${trf.sourceWarehouseName} and dispatch recorded.`,
        tone: 'success',
      });
      return { ok: true };
    }

    if (action === 'receive') {
      const updatedItems = trf.items.map((item) => {
        const prevReceived = item.receivedQuantity ?? 0;
        const remaining = Math.max(0, item.quantity - prevReceived);
        const receivingNow = Math.max(
          0,
          Math.min(remaining, receivedQuantities?.[item.variantId] ?? remaining)
        );
        return {
          item,
          receivingNow,
          nextReceivedTotal: prevReceived + receivingNow,
        };
      });

      for (const { item, receivingNow } of updatedItems) {
        if (receivingNow <= 0) continue;
        const dstBal = balances.find(
          (b) => b.variantId === item.variantId && b.warehouseId === trf.destWarehouseId
        );
        const prod = products.find((p) => p.id === item.productId);
        const variant = prod?.variants.find((v) => v.id === item.variantId);
        const nextOnHand = (dstBal?.onHand ?? 0) + receivingNow;

        const colour = variant?.colour ?? variant?.attributes.Colour;
        const size = variant?.size ?? variant?.attributes.Size;
        if (dstBal) {
          balances = balances.map((b) =>
            b.id === dstBal.id ? { ...b, onHand: nextOnHand, lastUpdated: nowLabel() } : b
          );
        } else {
          balances = [
            {
              id: `${tid}-sb-${Date.now().toString(36)}-${item.sku}`,
              productId: item.productId,
              productCode: prod?.code,
              productName: item.productName,
              variantId: item.variantId,
              sku: item.sku,
              colour,
              size,
              attributesLabel:
                colour && size
                  ? `${colour} • Size ${size}`
                  : variant
                  ? Object.values(variant.attributes).join(' • ')
                  : prod?.unit ?? 'Piece',
              unit: prod?.unit ?? 'Piece',
              warehouseId: trf.destWarehouseId,
              warehouseName: trf.destWarehouseName,
              onHand: nextOnHand,
              reserved: 0,
              damaged: 0,
              reorderLevel: 20,
              costPrice: variant?.costPrice ?? 0,
              lastUpdated: nowLabel(),
            },
            ...balances,
          ];
        }

        newMovements.push({
          id: `${tid}-mv-in-${Date.now().toString(36)}-${item.sku}`,
          reference: trf.transferNumber,
          timestamp: nowLabel(),
          productId: item.productId,
          productName: item.productName,
          variantId: item.variantId,
          sku: item.sku,
          colour,
          size,
          warehouseId: trf.destWarehouseId,
          warehouseName: trf.destWarehouseName,
          type: 'Transfer In',
          previousOnHand: dstBal?.onHand ?? 0,
          quantityDelta: receivingNow,
          balanceAfter: nextOnHand,
          reason: `Received from ${trf.sourceWarehouseName}`,
          remarks: receiptRemarks?.trim() || undefined,
          actorName: actor?.name ?? 'Receiving Staff',
          authorizedBy: actor?.name ?? 'Warehouse Lead',
          approvalStatus: 'Approved',
          postedStatus: 'Posted',
        });
      }

      const finalItems = updatedItems.map(({ item, nextReceivedTotal }) => ({
        ...item,
        receivedQuantity: nextReceivedTotal,
      }));
      const isPartialReceipt = finalItems.some(
        (i) => (i.receivedQuantity ?? 0) < i.quantity
      );

      set((s) => ({
        tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
        tenantStockMovements: {
          ...s.tenantStockMovements,
          [tid]: [...newMovements, ...(s.tenantStockMovements[tid] ?? [])],
        },
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  items: finalItems,
                  status: isPartialReceipt ? 'Partially Received' : 'Received',
                  receiptRemarks: receiptRemarks?.trim() || t.receiptRemarks,
                  receivedBy: actor?.name ?? 'Receiving Staff',
                  updatedAt: nowLabel(),
                }
              : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `${isPartialReceipt ? 'Partially Received' : 'Received'} Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `Received at ${trf.destWarehouseName}`,
      });
      get().addToast({
        title: `${trf.transferNumber} ${isPartialReceipt ? 'partially received' : 'received'} at ${trf.destWarehouseName}`,
        description: 'Destination balances updated. Ready for final confirmation.',
        tone: 'success',
      });
      return { ok: true };
    }

    if (action === 'confirm') {
      // Sync aggregate product variant stock totals
      const nextProducts = products.map((p) => ({
        ...p,
        variants: p.variants.map((v) => ({
          ...v,
          stockOnHand: balances
            .filter((b) => b.variantId === v.id)
            .reduce((acc, b) => acc + b.onHand, 0),
        })),
      }));

      set((s) => ({
        tenantProducts: { ...s.tenantProducts, [tid]: nextProducts },
        tenantStockTransfers: {
          ...s.tenantStockTransfers,
          [tid]: transfers.map((t) =>
            t.id === transferId
              ? {
                  ...t,
                  status: 'Completed',
                  confirmedBy: actor?.name ?? 'Inventory Manager',
                  updatedAt: nowLabel(),
                }
              : t
          ),
        },
      }));
      get().logTenantAudit({
        action: `Confirmed & Completed Transfer ${trf.transferNumber}`,
        module: 'Inventory',
        recordRef: trf.transferNumber,
        outcome: 'Success',
        changeSummary: `Reconciled balances for ${trf.sourceWarehouseName} → ${trf.destWarehouseName}`,
      });
      get().addToast({
        title: `${trf.transferNumber} confirmed & completed`,
        description: 'All warehouse balances and movements reconciled.',
        tone: 'success',
      });
      return { ok: true };
    }

    return { ok: false, error: 'Unsupported action.' };
  },

  deleteStockTransfer: (transferId) => {
    const tid = get().activeTenantId;
    const transfers = get().tenantStockTransfers[tid] ?? [];
    const target = transfers.find((t) => t.id === transferId);
    if (!target) return;

    let balances = get().tenantStockBalances[tid] ?? [];
    if (target.status === 'Approved') {
      balances = balances.map((b) => {
        if (b.warehouseId !== target.sourceWarehouseId) return b;
        const match = target.items.find((i) => i.variantId === b.variantId);
        return match
          ? { ...b, reserved: Math.max(0, b.reserved - match.quantity), lastUpdated: nowLabel() }
          : b;
      });
    }

    set((s) => ({
      tenantStockBalances:
        target.status === 'Approved'
          ? { ...s.tenantStockBalances, [tid]: balances }
          : s.tenantStockBalances,
      tenantStockTransfers: {
        ...s.tenantStockTransfers,
        [tid]: transfers.filter((t) => t.id !== transferId),
      },
    }));

    get().logTenantAudit({
      action: `Deleted Transfer ${target.transferNumber}`,
      module: 'Inventory',
      recordRef: target.transferNumber,
      outcome: 'Success',
      changeSummary: `${target.sourceWarehouseName} → ${target.destWarehouseName}`,
    });
    get().addToast({
      title: `${target.transferNumber} deleted`,
      tone: 'warning',
    });
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 6 Actions                             */
  /* ---------------------------------------------------------------------- */

  upsertQuotation: (quote, isNew) => {
    const tid = get().activeTenantId;
    const mode = get().activeWorkingMode;
    const activeStId = get().activeStoreId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before creating or editing quotations.',
        tone: 'error',
      });
      return;
    }
    const inferredChannel: SalesChannel =
      quote.salesChannel ??
      (isSalesExecutiveRole(actor?.roleCategory) ? (mode ?? 'FIELD') : 'FIELD');
    const enrichedQuote: QuotationRecord = {
      ...quote,
      salesChannel: inferredChannel,
      storeId:
        quote.storeId ??
        (inferredChannel === 'IN_HOUSE' ? activeStId ?? undefined : undefined),
    };
    set((s) => {
      const list = s.tenantQuotations[tid] ?? [];
      return {
        tenantQuotations: {
          ...s.tenantQuotations,
          [tid]: isNew
            ? [enrichedQuote, ...list]
            : list.map((q) => (q.id === enrichedQuote.id ? enrichedQuote : q)),
        },
      };
    });
    get().addToast({
      title: isNew
        ? `Quotation ${enrichedQuote.quoteNumber} saved`
        : `Updated ${enrichedQuote.quoteNumber}`,
      tone: 'success',
    });
  },

  updateQuotationStatus: (quoteId, status, approvalStatus) => {
    const tid = get().activeTenantId;
    const list = get().tenantQuotations[tid] ?? [];
    const target = list.find((q) => q.id === quoteId);
    if (!target) return;

    set((s) => ({
      tenantQuotations: {
        ...s.tenantQuotations,
        [tid]: list.map((q) =>
          q.id === quoteId
            ? {
                ...q,
                status,
                approvalStatus: approvalStatus ?? q.approvalStatus,
              }
            : q
        ),
      },
    }));

    get().addToast({
      title: `${target.quoteNumber} → ${status}`,
      description: approvalStatus === 'Approved' ? 'Discount approval granted.' : undefined,
      tone: status === 'Rejected' || status === 'Expired' ? 'warning' : 'success',
    });
  },

  convertQuotationToOrder: (quoteId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      const error = 'Please Check In to start your shift before converting quotations to orders.';
      get().addToast({ title: 'Check-In Required', description: error, tone: 'error' });
      return { ok: false, error };
    }
    const quotes = get().tenantQuotations[tid] ?? [];
    const orders = get().tenantSalesOrders[tid] ?? [];
    const quote = quotes.find((q) => q.id === quoteId);
    if (!quote) return { ok: false, error: 'Quotation not found.' };
    if (quote.convertedOrderId) {
      return { ok: false, error: 'Quotation has already been converted to a sales order.' };
    }

    const empOwner = (get().tenantEmployees[tid] ?? []).find((e) => e.id === quote.ownerId);
    const cust = (get().tenantCustomers[tid] ?? []).find((c) => c.id === quote.customerId);
    const orderNum = `SO-${tid.toUpperCase().slice(0, 3)}-${4830 + orders.length + 1}`;
    const newOrder: SalesOrderRecord = {
      id: `${tid}-so-${Date.now().toString(36)}`,
      orderNumber: orderNum,
      source: 'Quotation',
      quotationId: quote.id,
      quotationNumber: quote.quoteNumber,
      customerId: quote.customerId,
      customerName: quote.customerName,
      customerAddress: cust?.address,
      ownerId: quote.ownerId,
      ownerName: quote.ownerName,
      reportingManagerId: empOwner?.reportingManagerId,
      storeId: quote.storeId ?? empOwner?.storeId,
      salesChannel: quote.salesChannel ?? 'FIELD',
      branchId: quote.branchId,
      warehouseId: quote.warehouseId,
      warehouseName: quote.warehouseName,
      lines: quote.lines.map((l) => ({ ...l, dispatchedQty: 0 })),
      subtotal: quote.subtotal,
      discountTotal: quote.discountTotal,
      taxTotal: quote.taxTotal,
      grandTotal: quote.grandTotal,
      paymentTerms: quote.terms,
      deliveryDate: quote.validUntil || '2026-12-31',
      status: 'Draft',
      stockReserved: false,
      createdAt: nowLabel(),
    };

    set((s) => ({
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: [newOrder, ...orders],
      },
      tenantQuotations: {
        ...s.tenantQuotations,
        [tid]: quotes.map((q) =>
          q.id === quoteId
            ? {
                ...q,
                status: 'Accepted',
                approvalStatus: q.approvalStatus === 'Pending' ? 'Approved' : q.approvalStatus,
                convertedOrderId: newOrder.id,
              }
            : q
        ),
      },
    }));

    // Attempt immediate stock check & reservation
    const confirmRes = get().confirmSalesOrder(newOrder.id);
    if (!confirmRes.ok) {
      get().addToast({
        title: `${orderNum} created as Draft`,
        description: confirmRes.error,
        tone: 'warning',
      });
      return { ok: true, order: newOrder };
    }

    return { ok: true, order: { ...newOrder, status: 'Confirmed', stockReserved: true } };
  },

  createDirectOrder: ({
    customerId,
    customerAddress,
    warehouseId,
    lines,
    paymentTerms,
    deliveryDate,
    submitForApproval,
    initialStatus,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      get().addToast({
        title: 'Check-In Required',
        description: 'Please Check In to start your shift before creating sales orders.',
        tone: 'error',
      });
      return null;
    }
    const customers = get().tenantCustomers[tid] ?? [];
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const orders = get().tenantSalesOrders[tid] ?? [];

    const cust = customers.find((c) => c.id === customerId);
    const stores = get().tenantStores[tid] ?? [];
    const allLocations = [...warehouses, ...stores];
    const wh = allLocations.find((w) => w.id === warehouseId) ?? warehouses[0] ?? stores[0];
    const totals = computeDocumentTotals(lines);
    const resolvedAddress =
      customerAddress?.trim() ||
      [cust?.address, cust?.city].filter(Boolean).join(', ') ||
      undefined;

    const newOrder: SalesOrderRecord = {
      id: `${tid}-so-${Date.now().toString(36)}`,
      orderNumber: `SO-${tid.toUpperCase().slice(0, 3)}-${4830 + orders.length + 1}`,
      source: 'Direct',
      customerId: cust?.id ?? customerId,
      customerName: cust?.businessName ?? 'Direct Customer',
      customerAddress: resolvedAddress,
      ownerId: actor?.id ?? 'owner',
      ownerName: actor?.name ?? 'Sales Rep',
      reportingManagerId: (get().tenantEmployees[tid] ?? []).find((e) => e.id === actor?.id)?.reportingManagerId,
      storeId:
        get().activeWorkingMode === 'IN_HOUSE'
          ? get().activeStoreId ?? undefined
          : (get().tenantEmployees[tid] ?? []).find((e) => e.id === actor?.id)?.storeId,
      salesChannel: isSalesExecutiveRole(actor?.roleCategory)
        ? (get().activeWorkingMode ?? 'FIELD')
        : 'FIELD',
      branchId: wh?.branchId ?? actor?.branchId ?? `${tid}-b1`,
      warehouseId: wh?.id ?? warehouseId,
      warehouseName: wh?.name ?? 'Main Warehouse',
      lines: lines.map((l) => ({ ...l, dispatchedQty: 0 })),
      ...totals,
      paymentTerms,
      deliveryDate,
      status: submitForApproval ? 'Pending Approval' : 'Draft',
      stockReserved: false,
      createdAt: nowLabel(),
    };

    set((s) => ({
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: [newOrder, ...orders],
      },
    }));

    if (!submitForApproval && initialStatus === 'Confirmed') {
      const confirmRes = get().confirmSalesOrder(newOrder.id);
      if (!confirmRes.ok) {
        get().addToast({
          title: `Order ${newOrder.orderNumber} saved as Draft`,
          description: confirmRes.error,
          tone: 'warning',
        });
        return newOrder;
      }
      return { ...newOrder, status: 'Confirmed', stockReserved: true };
    }

    get().addToast({
      title: `Direct Order ${newOrder.orderNumber} created`,
      description: submitForApproval ? 'Submitted for approval before stock reservation.' : 'Saved as Draft.',
      tone: 'success',
    });

    return newOrder;
  },

  confirmSalesOrder: (orderId) => {
    const tid = get().activeTenantId;
    const orders = get().tenantSalesOrders[tid] ?? [];
    const order = orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.stockReserved) return { ok: true };

    let balances = [...(get().tenantStockBalances[tid] ?? [])];

    // Validate available stock (onHand - reserved - damaged) across every line
    for (const line of order.lines) {
      const bal = balances.find(
        (b) => b.variantId === line.variantId && b.warehouseId === order.warehouseId
      );
      const avail = bal ? Math.max(0, bal.onHand - bal.reserved - bal.damaged) : 0;
      if (!bal || line.quantity > avail) {
        return {
          ok: false,
          error: `Insufficient unreserved stock for ${line.sku} at ${order.warehouseName}: requested ${line.quantity}, only ${avail} available (${bal?.reserved ?? 0} already reserved).`,
        };
      }
    }

    // Reserve stock
    for (const line of order.lines) {
      balances = balances.map((b) =>
        b.variantId === line.variantId && b.warehouseId === order.warehouseId
          ? { ...b, reserved: b.reserved + line.quantity, lastUpdated: nowLabel() }
          : b
      );
    }

    // Update targets (confirmedOrdersValue) using snapshot attribution & milestone date
    const tenant = get().tenants[tid];
    const confirmedDate = getTenantTodayDate(tenant?.timezone);
    const empSnap = (get().tenantEmployees[tid] ?? []).find((e) => e.id === order.ownerId);
    const mgrSnap = order.reportingManagerId ?? empSnap?.reportingManagerId;
    const storeSnap = order.storeId ?? empSnap?.storeId;

    const targets = applyTargetTransactionDelta({
      targets: get().tenantTargets[tid] ?? [],
      eventKey: `confirm:${order.id}`,
      ownerId: order.ownerId,
      reportingManagerId: mgrSnap,
      storeId: storeSnap,
      milestoneDate: confirmedDate,
      confirmedOrdersDelta: order.grandTotal,
      note: `Confirmed ${order.orderNumber}`,
    });

    const ds = get().tenantDatasets[tid];

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'Confirmed',
                stockReserved: true,
                confirmedDate,
                reportingManagerId: mgrSnap,
                storeId: storeSnap,
              }
            : o
        ),
      },
      tenantTargets: { ...s.tenantTargets, [tid]: targets },
      tenantDatasets: ds
        ? {
            ...s.tenantDatasets,
            [tid]: {
              ...ds,
              kpis: { ...ds.kpis, activeOrders: ds.kpis.activeOrders + 1 },
            },
          }
        : s.tenantDatasets,
    }));

    get().addToast({
      title: `${order.orderNumber} confirmed & stock reserved`,
      description: `Reserved quantities locked at ${order.warehouseName}.`,
      tone: 'success',
    });

    return { ok: true };
  },

  cancelSalesOrder: (orderId) => {
    const tid = get().activeTenantId;
    const orders = get().tenantSalesOrders[tid] ?? [];
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.status === 'Cancelled') return;

    let balances = [...(get().tenantStockBalances[tid] ?? [])];
    if (order.stockReserved) {
      for (const line of order.lines) {
        const remainingReserved = Math.max(0, line.quantity - (line.dispatchedQty ?? 0));
        balances = balances.map((b) =>
          b.variantId === line.variantId && b.warehouseId === order.warehouseId
            ? { ...b, reserved: Math.max(0, b.reserved - remainingReserved), lastUpdated: nowLabel() }
            : b
        );
      }
    }

    const wasConfirmed =
      order.status === 'Confirmed' ||
      order.status === 'Dispatched' ||
      order.status === 'Completed' ||
      order.stockReserved ||
      Boolean(order.confirmedDate);

    const tenant = get().tenants[tid];
    const cancelDate = getTenantTodayDate(tenant?.timezone);
    const empSnap = (get().tenantEmployees[tid] ?? []).find((e) => e.id === order.ownerId);
    const nextTargets = wasConfirmed
      ? applyTargetTransactionDelta({
          targets: get().tenantTargets[tid] ?? [],
          eventKey: `cancel:${order.id}`,
          ownerId: order.ownerId,
          reportingManagerId: order.reportingManagerId ?? empSnap?.reportingManagerId,
          storeId: order.storeId ?? empSnap?.storeId,
          milestoneDate: cancelDate,
          confirmedOrdersDelta: -order.grandTotal,
          note: `Cancelled ${order.orderNumber}`,
        })
      : get().tenantTargets[tid] ?? [];

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: orders.map((o) =>
          o.id === orderId ? { ...o, status: 'Cancelled', stockReserved: false } : o
        ),
      },
      tenantTargets: { ...s.tenantTargets, [tid]: nextTargets },
    }));

    get().addToast({
      title: `${order.orderNumber} cancelled`,
      description: order.stockReserved ? 'Reserved stock released back to available pool.' : undefined,
      tone: 'warning',
    });
  },

  deleteSalesOrder: (orderId) => {
    const tid = get().activeTenantId;
    const orders = get().tenantSalesOrders[tid] ?? [];
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;

    let balances = [...(get().tenantStockBalances[tid] ?? [])];
    if (order.stockReserved && order.status !== 'Cancelled') {
      for (const line of order.lines) {
        const remainingReserved = Math.max(0, line.quantity - (line.dispatchedQty ?? 0));
        balances = balances.map((b) =>
          b.variantId === line.variantId && b.warehouseId === order.warehouseId
            ? { ...b, reserved: Math.max(0, b.reserved - remainingReserved), lastUpdated: nowLabel() }
            : b
        );
      }
    }

    set((s) => ({
      tenantStockBalances: order.stockReserved
        ? { ...s.tenantStockBalances, [tid]: balances }
        : s.tenantStockBalances,
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: orders.filter((o) => o.id !== orderId),
      },
    }));

    get().logTenantAudit({
      action: `Deleted Sales Order ${order.orderNumber}`,
      module: 'Sales',
      recordRef: order.orderNumber,
      outcome: 'Success',
      changeSummary: `${order.customerName} • ${order.warehouseName}`,
    });
    get().addToast({
      title: `${order.orderNumber} deleted`,
      tone: 'warning',
    });
  },

  dispatchSalesOrder: ({ orderId, dispatchQtys, carrier, deliveryReference, transport }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const orders = get().tenantSalesOrders[tid] ?? [];
    const dispatches = get().tenantDispatches[tid] ?? [];
    const order = orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const itemsToShip: DispatchRecord['items'] = [];
    for (const line of order.lines) {
      const qtyToShip = Number(dispatchQtys[line.variantId] ?? 0);
      const remaining = line.quantity - (line.dispatchedQty ?? 0);
      if (qtyToShip < 0 || qtyToShip > remaining) {
        return {
          ok: false,
          error: `Invalid dispatch quantity for ${line.sku} (remaining: ${remaining}).`,
        };
      }
      if (qtyToShip > 0) {
        itemsToShip.push({
          variantId: line.variantId,
          sku: line.sku,
          productName: line.productName,
          dispatchedQty: qtyToShip,
        });
      }
    }

    if (itemsToShip.length === 0) {
      return { ok: false, error: 'Enter at least one quantity > 0 to dispatch.' };
    }

    let balances = [...(get().tenantStockBalances[tid] ?? [])];
    const movements: StockMovementRecord[] = [];

    for (const item of itemsToShip) {
      const bal = balances.find(
        (b) => b.variantId === item.variantId && b.warehouseId === order.warehouseId
      );
      if (!bal || bal.onHand < item.dispatchedQty) {
        return { ok: false, error: `Insufficient on-hand stock for ${item.sku}.` };
      }
      const nextOnHand = bal.onHand - item.dispatchedQty;
      const nextReserved = order.stockReserved
        ? Math.max(0, bal.reserved - item.dispatchedQty)
        : bal.reserved;
      balances = balances.map((b) =>
        b.id === bal.id
          ? { ...b, onHand: nextOnHand, reserved: nextReserved, lastUpdated: nowLabel() }
          : b
      );
      movements.push({
        id: `${tid}-mv-dsp-${Date.now().toString(36)}-${item.sku}`,
        reference: order.orderNumber,
        timestamp: nowLabel(),
        productId: bal.productId,
        productName: item.productName,
        sku: item.sku,
        warehouseId: order.warehouseId,
        warehouseName: order.warehouseName,
        type: 'Issue',
        quantityDelta: -item.dispatchedQty,
        balanceAfter: nextOnHand,
        reason: `Dispatched to ${order.customerName} (${deliveryReference || 'Standard Delivery'})`,
        actorName: actor?.name ?? 'Dispatch Staff',
        authorizedBy: actor?.name ?? 'Warehouse Lead',
      });
    }

    const updatedLines = order.lines.map((line) => ({
      ...line,
      dispatchedQty: (line.dispatchedQty ?? 0) + (dispatchQtys[line.variantId] ?? 0),
    }));
    const allDispatched = updatedLines.every((l) => (l.dispatchedQty ?? 0) >= l.quantity);

    const resolvedCarrier = transport?.carrierName?.trim() || carrier || 'Express Logistics';
    const resolvedRef =
      transport?.trackingOrVehicleRef?.trim() ||
      deliveryReference ||
      `TRACK-${Date.now().toString().slice(-6)}`;

    const dispatchRec: DispatchRecord = {
      id: `${tid}-dsp-${Date.now().toString(36)}`,
      dispatchNumber: `DSP-${tid.toUpperCase().slice(0, 3)}-${300 + dispatches.length + 1}`,
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      warehouseId: order.warehouseId,
      warehouseName: order.warehouseName,
      items: itemsToShip,
      deliveryReference: resolvedRef,
      carrier: resolvedCarrier,
      transport,
      isPartial: !allDispatched,
      dispatchedBy: actor?.name ?? 'Dispatch Staff',
      dispatchedAt: nowLabel(),
    };

    const products = (get().tenantProducts[tid] ?? []).map((p) => ({
      ...p,
      variants: p.variants.map((v) => ({
        ...v,
        stockOnHand: balances
          .filter((b) => b.variantId === v.id)
          .reduce((acc, b) => acc + b.onHand, 0),
      })),
    }));

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: [...movements, ...(s.tenantStockMovements[tid] ?? [])],
      },
      tenantProducts: { ...s.tenantProducts, [tid]: products },
      tenantDispatches: {
        ...s.tenantDispatches,
        [tid]: [dispatchRec, ...dispatches],
      },
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                lines: updatedLines,
                status: allDispatched ? 'Dispatched' : 'Processing',
              }
            : o
        ),
      },
    }));

    get().logTenantAudit({
      action: `Dispatched Order ${order.orderNumber} (${dispatchRec.dispatchNumber})`,
      module: 'Sales',
      recordRef: dispatchRec.dispatchNumber,
      outcome: 'Success',
      changeSummary: `${order.customerName} • ${itemsToShip.length} SKU(s) • ${resolvedCarrier} (${resolvedRef})`,
    });

    get().addToast({
      title: `${dispatchRec.dispatchNumber} dispatched (${allDispatched ? 'Full' : 'Partial'})`,
      description: `Stock updated and movement posted for ${order.orderNumber}.`,
      tone: 'success',
    });

    return { ok: true, dispatch: dispatchRec };
  },

  markDispatchDelivered: ({ dispatchId, podRemarks }) => {
    const tid = get().activeTenantId;
    const dispatches = get().tenantDispatches[tid] ?? [];
    const target = dispatches.find((d) => d.id === dispatchId);
    if (!target) return { ok: false, error: 'Dispatch record not found.' };

    const updatedDispatches = dispatches.map((d) =>
      d.id === dispatchId
        ? {
            ...d,
            deliveryStatus: 'Delivered' as const,
            deliveredAt: nowLabel(),
            podRemarks: podRemarks?.trim() || d.podRemarks,
          }
        : d
    );
    const orderDispatches = updatedDispatches.filter((d) => d.orderId === target.orderId);
    const allDelivered =
      orderDispatches.length > 0 &&
      orderDispatches.every((d) => d.deliveryStatus === 'Delivered');

    set((s) => ({
      tenantDispatches: { ...s.tenantDispatches, [tid]: updatedDispatches },
      tenantSalesOrders: {
        ...s.tenantSalesOrders,
        [tid]: (s.tenantSalesOrders[tid] ?? []).map((o) =>
          o.id === target.orderId && o.status === 'Dispatched' && allDelivered
            ? { ...o, status: 'Completed' }
            : o
        ),
      },
    }));

    get().logTenantAudit({
      action: `Marked Dispatch ${target.dispatchNumber} Delivered`,
      module: 'Sales',
      recordRef: target.dispatchNumber,
      outcome: 'Success',
      changeSummary: `${target.orderNumber} • ${target.customerName}${podRemarks?.trim() ? ` • POD: ${podRemarks.trim()}` : ''}`,
    });

    get().addToast({
      title: `${target.dispatchNumber} marked Delivered`,
      description: `${target.orderNumber} delivery confirmed.`,
      tone: 'success',
    });

    return { ok: true };
  },

  createInvoice: ({ orderId, customerId, lines, dueDate, terms }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const customers = get().tenantCustomers[tid] ?? [];
    const orders = get().tenantSalesOrders[tid] ?? [];
    const invoices = get().tenantInvoices[tid] ?? [];

    const order = orderId ? orders.find((o) => o.id === orderId) : undefined;
    const cust = customers.find((c) => c.id === (order?.customerId ?? customerId));
    const totals = computeDocumentTotals(lines);

    const invOwnerId = order?.ownerId ?? actor?.id ?? 'owner';
    const invOwnerEmp = (get().tenantEmployees[tid] ?? []).find((e) => e.id === invOwnerId);
    const invMgrSnap = order?.reportingManagerId ?? invOwnerEmp?.reportingManagerId;
    const invStoreSnap = order?.storeId ?? invOwnerEmp?.storeId;
    const tenant = get().tenants[tid];
    const issueDate = getTenantTodayDate(tenant?.timezone);

    const invNum = `INV-${tid.toUpperCase().slice(0, 3)}-${2110 + invoices.length + 1}`;
    const newInv: InvoiceRecord = {
      id: `${tid}-inv-${Date.now().toString(36)}`,
      invoiceNumber: invNum,
      orderId: order?.id,
      orderNumber: order?.orderNumber,
      customerId: cust?.id ?? customerId,
      customerName: order?.customerName ?? cust?.businessName ?? 'Customer',
      ownerId: invOwnerId,
      ownerName: order?.ownerName ?? actor?.name ?? 'Billing',
      reportingManagerId: invMgrSnap,
      storeId: invStoreSnap,
      salesChannel: order?.salesChannel ?? 'FIELD',
      branchId: order?.branchId ?? actor?.branchId ?? `${tid}-b1`,
      lines,
      ...totals,
      paidAmount: 0,
      outstandingAmount: totals.grandTotal,
      issueDate,
      dueDate,
      terms,
      status: 'Unpaid',
    };

    const ledgerEntry: CustomerLedgerEntry = {
      id: `${tid}-led-${Date.now().toString(36)}`,
      customerId: newInv.customerId,
      customerName: newInv.customerName,
      date: newInv.issueDate,
      type: 'Invoice',
      reference: newInv.invoiceNumber,
      debit: newInv.grandTotal,
      credit: 0,
      notes: order ? `Invoiced against ${order.orderNumber}` : 'Direct customer invoice',
    };

    const targets = applyTargetTransactionDelta({
      targets: get().tenantTargets[tid] ?? [],
      eventKey: `invoice:${newInv.id}`,
      ownerId: newInv.ownerId,
      reportingManagerId: invMgrSnap,
      storeId: invStoreSnap,
      milestoneDate: newInv.issueDate,
      invoicedDelta: newInv.grandTotal,
      note: `Posted ${newInv.invoiceNumber}`,
    });

    const ds = get().tenantDatasets[tid];
    const currencySym = get().tenants[tid]?.currencySymbol ?? '₹';
    const invNotif = buildDueInvoiceNotifications(tid, [newInv], currencySym);

    set((s) => ({
      tenantInvoices: { ...s.tenantInvoices, [tid]: [newInv, ...invoices] },
      tenantLedgerEntries: {
        ...s.tenantLedgerEntries,
        [tid]: [...(s.tenantLedgerEntries[tid] ?? []), ledgerEntry],
      },
      tenantNotifications:
        invNotif.length > 0
          ? {
              ...s.tenantNotifications,
              [tid]: [...invNotif, ...(s.tenantNotifications[tid] ?? [])],
            }
          : s.tenantNotifications,
      tenantSalesOrders: order
        ? {
            ...s.tenantSalesOrders,
            [tid]: orders.map((o) =>
              o.id === order.id
                ? {
                    ...o,
                    invoicedId: newInv.id,
                    status: o.status === 'Dispatched' ? 'Completed' : o.status,
                  }
                : o
            ),
          }
        : s.tenantSalesOrders,
      tenantTargets: { ...s.tenantTargets, [tid]: targets },
      tenantDatasets: ds
        ? {
            ...s.tenantDatasets,
            [tid]: {
              ...ds,
              kpis: {
                ...ds.kpis,
                monthlyRevenue: ds.kpis.monthlyRevenue + newInv.grandTotal,
                receivablesOutstanding: ds.kpis.receivablesOutstanding + newInv.grandTotal,
              },
            },
          }
        : s.tenantDatasets,
    }));

    get().logTenantAudit({
      action: `Posted Invoice ${newInv.invoiceNumber}`,
      module: 'Sales',
      recordRef: newInv.invoiceNumber,
      outcome: 'Success',
      changeSummary: `${newInv.customerName} • ${newInv.grandTotal}${order ? ` • Order ${order.orderNumber}` : ''}`,
    });

    get().addToast({
      title: `Invoice ${newInv.invoiceNumber} posted`,
      description: `Customer ledger & invoiced target metrics updated.`,
      tone: 'success',
    });

    return newInv;
  },

  recordPayment: ({ customerId, amount, method, reference, notes, allocations, isRefund }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const customers = get().tenantCustomers[tid] ?? [];
    const invoices = get().tenantInvoices[tid] ?? [];
    const payments = get().tenantPayments[tid] ?? [];

    if (amount <= 0) return { ok: false, error: 'Payment amount must be greater than zero.' };
    const totalAllocated = allocations.reduce((s, a) => s + a.allocatedAmount, 0);
    if (totalAllocated > amount) {
      return { ok: false, error: 'Total allocated exceeds payment amount.' };
    }

    const cust = customers.find((c) => c.id === customerId);
    const tenant = get().tenants[tid];
    const payDate = getTenantTodayDate(tenant?.timezone);
    const payNum = `PAY-${tid.toUpperCase().slice(0, 3)}-${910 + payments.length + 1}`;

    const allocMap = new Map(allocations.map((a) => [a.invoiceId, a.allocatedAmount]));
    const ownerCredits = new Map<
      string,
      { amount: number; reportingManagerId?: string; storeId?: string }
    >();

    const nextInvoices = invoices.map((inv) => {
      const alloc = allocMap.get(inv.id);
      if (!alloc || alloc <= 0) return inv;
      const prev = ownerCredits.get(inv.ownerId);
      ownerCredits.set(inv.ownerId, {
        amount: (prev?.amount ?? 0) + alloc,
        reportingManagerId: inv.reportingManagerId ?? prev?.reportingManagerId,
        storeId: inv.storeId ?? prev?.storeId,
      });
      const nextPaid = isRefund ? Math.max(0, inv.paidAmount - alloc) : inv.paidAmount + alloc;
      const nextOut = Math.max(0, inv.grandTotal - nextPaid);
      const nextStatus: InvoiceRecord['status'] =
        nextOut === 0 ? 'Paid' : nextPaid > 0 ? 'Partially Paid' : 'Unpaid';
      return {
        ...inv,
        paidAmount: nextPaid,
        outstandingAmount: nextOut,
        status: nextStatus,
      };
    });

    // If unallocated on-account payment/refund, attribute to customer's assigned rep or actor
    if (ownerCredits.size === 0) {
      const fallbackOwnerId = cust?.assignedEmployeeId ?? actor?.id;
      if (fallbackOwnerId) {
        const empSnap = (get().tenantEmployees[tid] ?? []).find((e) => e.id === fallbackOwnerId);
        ownerCredits.set(fallbackOwnerId, {
          amount,
          reportingManagerId: empSnap?.reportingManagerId,
          storeId: empSnap?.storeId,
        });
      }
    }

    const firstOwner = ownerCredits.entries().next().value as
      | [string, { amount: number; reportingManagerId?: string; storeId?: string }]
      | undefined;

    const payment: PaymentRecord = {
      id: `${tid}-pay-${Date.now().toString(36)}`,
      paymentNumber: payNum,
      customerId,
      customerName: cust?.businessName ?? 'Customer',
      amount,
      date: payDate,
      method,
      reference: reference || `REF-${Date.now().toString().slice(-6)}`,
      notes: notes || (isRefund ? 'Customer refund' : 'Invoice settlement'),
      allocations,
      recordedBy: actor?.name ?? 'Accounts',
      ownerId: firstOwner?.[0],
      reportingManagerId: firstOwner?.[1].reportingManagerId,
      storeId: firstOwner?.[1].storeId,
      isRefund,
    };

    const ledgerEntry: CustomerLedgerEntry = {
      id: `${tid}-led-${Date.now().toString(36)}`,
      customerId,
      customerName: payment.customerName,
      date: payment.date,
      type: 'Payment',
      reference: payment.paymentNumber,
      debit: isRefund ? amount : 0,
      credit: isRefund ? 0 : amount,
      notes: `${method} (${payment.reference}) • Allocated to ${allocations.map((a) => a.invoiceNumber).join(', ') || 'On-Account'}`,
    };

    let targets = get().tenantTargets[tid] ?? [];
    const employees = get().tenantEmployees[tid] ?? [];
    for (const [ownerId, info] of ownerCredits.entries()) {
      const empSnap = employees.find((e) => e.id === ownerId);
      const mgrSnap = info.reportingManagerId ?? empSnap?.reportingManagerId;
      const storeSnap = info.storeId ?? empSnap?.storeId;
      const delta = isRefund ? -info.amount : info.amount;
      targets = applyTargetTransactionDelta({
        targets,
        eventKey: `${isRefund ? 'refund' : 'payment'}:${payment.id}:${ownerId}`,
        ownerId,
        reportingManagerId: mgrSnap,
        storeId: storeSnap,
        milestoneDate: payment.date,
        collectedPaymentsDelta: delta,
        note: isRefund ? `Refunded ${payment.paymentNumber}` : `Collected ${payment.paymentNumber}`,
      });
    }

    const ds = get().tenantDatasets[tid];
    const paidInvIds = new Set(
      nextInvoices.filter((inv) => inv.outstandingAmount <= 0).map((inv) => `${tid}-due-inv-${inv.id}`)
    );
    const currencySym = get().tenants[tid]?.currencySymbol ?? '₹';
    const paymentNotif: NotificationItem | null = isRefund
      ? null
      : {
          id: `${tid}-pay-notif-${Date.now()}`,
          title: `Payment received — ${payment.customerName}`,
          message: `${payment.paymentNumber} (${currencySym}${amount.toLocaleString()} via ${method}) recorded.`,
          timestamp: nowLabel(),
          read: false,
          category: 'sales',
          targetRoute: '/invoices?tab=payments',
          requiredModule: 'payments',
        };

    set((s) => ({
      tenantPayments: { ...s.tenantPayments, [tid]: [payment, ...payments] },
      tenantInvoices: { ...s.tenantInvoices, [tid]: nextInvoices },
      tenantLedgerEntries: {
        ...s.tenantLedgerEntries,
        [tid]: [...(s.tenantLedgerEntries[tid] ?? []), ledgerEntry],
      },
      tenantTargets: { ...s.tenantTargets, [tid]: targets },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [
          ...(paymentNotif ? [paymentNotif] : []),
          ...(s.tenantNotifications[tid] ?? []).filter((n) => !paidInvIds.has(n.id)),
        ],
      },
      tenantDatasets: ds
        ? {
            ...s.tenantDatasets,
            [tid]: {
              ...ds,
              kpis: {
                ...ds.kpis,
                receivablesOutstanding: Math.max(
                  0,
                  ds.kpis.receivablesOutstanding - (isRefund ? -amount : totalAllocated)
                ),
              },
            },
          }
        : s.tenantDatasets,
    }));

    get().addToast({
      title: `${payment.paymentNumber} recorded`,
      description: `Invoice balances, customer ledger, and payment targets updated.`,
      tone: 'success',
    });

    return { ok: true, payment };
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 7 Actions                             */
  /* ---------------------------------------------------------------------- */

  completePosSale: ({
    storeId,
    customerId,
    customerPhone,
    lines,
    orderDiscountPct,
    applyStoreCredit,
    paymentMethod,
    paymentBreakdown,
    paidAmount,
  }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      const error = 'Please Check In to start your shift before completing POS billing.';
      get().addToast({ title: 'Check-In Required', description: error, tone: 'error' });
      return { ok: false, error };
    }
    const stores = get().tenantStores[tid] ?? [];
    const customers = get().tenantCustomers[tid] ?? [];
    const sales = get().tenantPosSales[tid] ?? [];
    let balances = [...(get().tenantStockBalances[tid] ?? [])];

    if (lines.length === 0) {
      return { ok: false, error: 'Cart is empty. Add items before completing sale.' };
    }

    const store = stores.find((s) => s.id === storeId);
    if (!store) {
      return { ok: false, error: 'Please select a valid store counter.' };
    }
    if (isSalesExecutiveRole(actor?.roleCategory)) {
      if (!getAuthorizedModesForUser(actor).includes('IN_HOUSE')) {
        return { ok: false, error: 'You are not authorized for In-House POS operations.' };
      }
      const authStores = getAuthorizedStoreIdsForUser(actor, stores);
      if (!authStores.includes(store.id)) {
        return { ok: false, error: `You are not authorized to sell from ${store.name}.` };
      }
    }

    const cust = customerId ? customers.find((c) => c.id === customerId) : undefined;

    // Store-strict stock check & deduction: NEVER fall back to Central Warehouse or another store
    const movements: StockMovementRecord[] = [];
    const billNum = `POS-${tid.toUpperCase().slice(0, 2)}-${9045 + sales.length + 1}`;

    for (const line of lines) {
      const bal = balances.find(
        (b) => b.variantId === line.variantId && b.warehouseId === store.id
      );
      const avail = bal ? Math.max(0, bal.onHand - bal.reserved - bal.damaged) : 0;
      if (!bal || line.quantity > avail) {
        return {
          ok: false,
          error: `Insufficient unreserved stock for ${line.sku} at ${store.name} (${avail} available). Request a transfer before selling.`,
        };
      }
      const nextOnHand = bal.onHand - line.quantity;
      balances = balances.map((b) =>
        b.id === bal.id ? { ...b, onHand: nextOnHand, lastUpdated: nowLabel() } : b
      );
      movements.push({
        id: `${tid}-mv-pos-${Date.now().toString(36)}-${line.sku}`,
        reference: billNum,
        timestamp: nowLabel(),
        productId: line.productId,
        productName: line.productName,
        sku: line.sku,
        warehouseId: store.id,
        warehouseName: store.name,
        type: 'Issue',
        quantityDelta: -line.quantity,
        balanceAfter: nextOnHand,
        reason: `POS counter sale at ${store.name}`,
        actorName: actor?.name ?? 'Billing Staff',
        authorizedBy: actor?.name ?? 'Billing Staff',
      });
    }

    const adjustedLines = lines.map((l) => ({
      ...l,
      discountPct: Math.max(l.discountPct || 0, orderDiscountPct),
    }));
    const totals = computeDocumentTotals(adjustedLines);

    const availCredit = cust ? get().tenantStoreCredits[tid]?.[cust.id] ?? 0 : 0;
    const creditUsed =
      applyStoreCredit && cust ? Math.min(availCredit, totals.grandTotal) : 0;
    const netPayable = Math.max(0, totals.grandTotal - creditUsed);

    const cleanBreakdown = (paymentBreakdown ?? []).filter((p) => p.amount > 0);
    const totalPaid =
      cleanBreakdown.length > 0
        ? cleanBreakdown.reduce((s, p) => s + p.amount, 0)
        : paidAmount !== undefined
          ? Math.max(0, paidAmount)
          : netPayable;

    if (totalPaid > netPayable) {
      return {
        ok: false,
        error: `Paid amount (${totalPaid}) cannot exceed payable total (${netPayable}).`,
      };
    }
    const balanceDue = Math.max(0, netPayable - totalPaid);
    if (balanceDue > 0 && !cust) {
      return {
        ok: false,
        error: 'Partial payment requires selecting a registered customer account.',
      };
    }

    const tenant = get().tenants[tid];
    const posDate = getTenantTodayDate(tenant?.timezone);
    const cashierEmp = (get().tenantEmployees[tid] ?? []).find((e) => e.id === actor?.id);

    const newSale: PosSaleRecord = {
      id: `${tid}-pos-${Date.now().toString(36)}`,
      billNumber: billNum,
      storeId: store.id,
      storeName: store.name,
      salesChannel: 'IN_HOUSE',
      cashierId: actor?.id ?? 'cashier',
      cashierName: actor?.name ?? 'Billing Staff',
      reportingManagerId: cashierEmp?.reportingManagerId,
      customerId: cust?.id,
      customerName: cust?.businessName ?? 'Walk-in Customer',
      customerPhone: customerPhone?.trim() || cust?.phone || undefined,
      lines: adjustedLines,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      taxTotal: totals.taxTotal,
      storeCreditApplied: creditUsed,
      grandTotal: netPayable,
      paidAmount: totalPaid,
      balanceDue,
      paymentStatus: balanceDue > 0 ? 'Partial' : 'Paid',
      paymentMethod: cleanBreakdown[0]?.method ?? paymentMethod,
      paymentBreakdown: cleanBreakdown.length > 0 ? cleanBreakdown : undefined,
      timestamp: nowLabel(),
      date: posDate,
      status: 'Completed',
    };

    const nextCredits = { ...(get().tenantStoreCredits[tid] ?? {}) };
    if (cust && creditUsed > 0) {
      nextCredits[cust.id] = Math.max(0, availCredit - creditUsed);
    }

    const products = (get().tenantProducts[tid] ?? []).map((p) => ({
      ...p,
      variants: p.variants.map((v) => ({
        ...v,
        stockOnHand: balances
          .filter((b) => b.variantId === v.id)
          .reduce((acc, b) => acc + b.onHand, 0),
      })),
    }));

    // netPayable & totalPaid tracked accurately without double-counting storeCreditApplied
    const targets = applyTargetTransactionDelta({
      targets: get().tenantTargets[tid] ?? [],
      eventKey: `pos:${newSale.id}`,
      ownerId: newSale.cashierId,
      reportingManagerId: newSale.reportingManagerId,
      storeId: newSale.storeId,
      milestoneDate: newSale.date,
      confirmedOrdersDelta: netPayable,
      invoicedDelta: netPayable,
      collectedPaymentsDelta: totalPaid,
      note: `POS ${newSale.billNumber} (${newSale.storeName})`,
    });

    const ds = get().tenantDatasets[tid];

    set((s) => ({
      tenantPosSales: { ...s.tenantPosSales, [tid]: [newSale, ...sales] },
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: [...movements, ...(s.tenantStockMovements[tid] ?? [])],
      },
      tenantProducts: { ...s.tenantProducts, [tid]: products },
      tenantStoreCredits: { ...s.tenantStoreCredits, [tid]: nextCredits },
      tenantTargets: { ...s.tenantTargets, [tid]: targets },
      tenantDatasets: ds
        ? {
            ...s.tenantDatasets,
            [tid]: {
              ...ds,
              kpis: {
                ...ds.kpis,
                posTodaySales: ds.kpis.posTodaySales + netPayable,
                posTransactionsToday: ds.kpis.posTransactionsToday + 1,
              },
            },
          }
        : s.tenantDatasets,
    }));

    get().addToast({
      title: `Sale ${billNum} completed`,
      description: `Receipt generated • Stock updated.`,
      tone: 'success',
    });

    return { ok: true, sale: newSale };
  },

  createReturnRequest: (params) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    if (
      !hasSalesExecutiveCheckedInToday(
        actor?.roleCategory,
        actor?.id,
        get().tenantAttendance[tid] ?? []
      )
    ) {
      const error = 'Please Check In to start your shift before processing returns or exchanges.';
      get().addToast({ title: 'Check-In Required', description: error, tone: 'error' });
      return null;
    }
    const returns = get().tenantReturns[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];

    let exSku: string | undefined;
    let exProdName: string | undefined;
    if (params.resolution === 'Exchange' && params.exchangeVariantId) {
      const p = products.find((x) => x.variants.some((v) => v.id === params.exchangeVariantId));
      const v = p?.variants.find((x) => x.id === params.exchangeVariantId);
      exSku = v?.sku;
      exProdName = p?.name;
    }

    const sourceSale = params.sourceSaleId
      ? (get().tenantPosSales[tid] ?? []).find((ps) => ps.id === params.sourceSaleId)
      : undefined;

    const ret: ReturnExchangeRecord = {
      id: `${tid}-ret-${Date.now().toString(36)}`,
      returnNumber: `RET-${tid.toUpperCase().slice(0, 3)}-${205 + returns.length + 1}`,
      sourceBillNumber: params.sourceBillNumber,
      sourceSaleId: params.sourceSaleId,
      storeId: sourceSale?.storeId,
      salesChannel: sourceSale?.salesChannel ?? 'IN_HOUSE',
      customerId: params.customerId,
      customerName: params.customerName,
      variantId: params.variantId,
      sku: params.sku,
      productName: params.productName,
      quantity: params.quantity,
      unitPrice: params.unitPrice,
      refundAmount: params.refundAmount,
      reason: params.reason,
      resolution: params.resolution,
      exchangeVariantId: params.exchangeVariantId,
      exchangeSku: exSku,
      exchangeProductName: exProdName,
      exchangeReason: params.resolution === 'Exchange' ? params.exchangeReason : undefined,
      stockRestored: false, // Returned items stay non-sellable until inspected & accepted
      status: 'Pending Inspection',
      createdAt: nowLabel(),
    };

    set((s) => ({
      tenantReturns: { ...s.tenantReturns, [tid]: [ret, ...returns] },
      tenantPosSales: params.sourceSaleId
        ? {
            ...s.tenantPosSales,
            [tid]: (s.tenantPosSales[tid] ?? []).map((ps) =>
              ps.id === params.sourceSaleId ? { ...ps, status: 'Returned' } : ps
            ),
          }
        : s.tenantPosSales,
    }));

    get().addToast({
      title: `${ret.returnNumber} created (Pending Inspection)`,
      description: 'Returned units held as non-sellable until inspected and accepted.',
      tone: 'info',
    });

    return ret;
  },

  inspectReturn: ({ returnId, outcome, notes }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const returns = get().tenantReturns[tid] ?? [];
    const nextStatus =
      outcome === 'Accepted for Restock'
        ? 'Inspected - Accepted'
        : outcome === 'Damaged / Non-Sellable'
        ? 'Inspected - Damaged'
        : 'Rejected';

    const targetRet = returns.find((r) => r.id === returnId);
    const returnNotif: NotificationItem | null =
      targetRet && outcome !== 'Rejected'
        ? {
            id: `${tid}-ret-notif-${Date.now()}`,
            title: `Return awaiting approval — ${targetRet.returnNumber}`,
            message: `${targetRet.customerName} (${targetRet.sku} × ${targetRet.quantity}) inspected as ${outcome}.`,
            timestamp: nowLabel(),
            read: false,
            category: 'approval',
            targetRoute: '/sales-history?tab=returns',
            requiredModule: 'returns_exchanges',
          }
        : null;

    set((s) => ({
      tenantReturns: {
        ...s.tenantReturns,
        [tid]: returns.map((r) =>
          r.id === returnId
            ? {
                ...r,
                inspectionOutcome: outcome,
                inspectionNotes: notes,
                inspectedBy: actor?.name ?? 'Inspector',
                status: nextStatus,
              }
            : r
        ),
      },
      tenantNotifications: returnNotif
        ? {
            ...s.tenantNotifications,
            [tid]: [returnNotif, ...(s.tenantNotifications[tid] ?? [])],
          }
        : s.tenantNotifications,
    }));

    get().addToast({
      title: `Inspection recorded: ${outcome}`,
      description:
        outcome === 'Accepted for Restock'
          ? 'Ready for final approval to restore sellable stock and issue credit.'
          : 'Stock remains non-sellable.',
      tone: outcome === 'Rejected' ? 'warning' : 'info',
    });
  },

  approveReturnResolution: (returnId) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const returns = get().tenantReturns[tid] ?? [];
    const ret = returns.find((r) => r.id === returnId);
    if (!ret || ret.status === 'Approved & Settled' || ret.status === 'Rejected') return;

    let balances = [...(get().tenantStockBalances[tid] ?? [])];
    const movements: StockMovementRecord[] = [];
    const creditNotes = get().tenantCreditNotes[tid] ?? [];
    const warehouses = get().tenantWarehouses[tid] ?? [];
    const products = get().tenantProducts[tid] ?? [];

    const acceptedToRestock = ret.inspectionOutcome === 'Accepted for Restock';
    let stockRestored = false;

    const targetBal =
      balances.find((b) => b.variantId === ret.variantId) ?? null;

    if (targetBal) {
      if (acceptedToRestock) {
        // Restore to sellable on-hand stock ONLY after inspection acceptance
        const nextOnHand = targetBal.onHand + ret.quantity;
        balances = balances.map((b) =>
          b.id === targetBal.id ? { ...b, onHand: nextOnHand, lastUpdated: nowLabel() } : b
        );
        stockRestored = true;
        movements.push({
          id: `${tid}-mv-ret-${Date.now().toString(36)}`,
          reference: ret.returnNumber,
          timestamp: nowLabel(),
          productId: targetBal.productId,
          productName: ret.productName,
          sku: ret.sku,
          warehouseId: targetBal.warehouseId,
          warehouseName: targetBal.warehouseName,
          type: 'Receipt',
          quantityDelta: ret.quantity,
          balanceAfter: nextOnHand,
          reason: `Return inspected & accepted for restock (${ret.sourceBillNumber})`,
          actorName: ret.inspectedBy ?? actor?.name ?? 'Inspector',
          authorizedBy: actor?.name ?? 'Approver',
        });
      } else {
        // Keep non-sellable in damaged column
        const nextOnHand = targetBal.onHand + ret.quantity;
        const nextDamaged = targetBal.damaged + ret.quantity;
        balances = balances.map((b) =>
          b.id === targetBal.id
            ? { ...b, onHand: nextOnHand, damaged: nextDamaged, lastUpdated: nowLabel() }
            : b
        );
        movements.push({
          id: `${tid}-mv-ret-dmg-${Date.now().toString(36)}`,
          reference: ret.returnNumber,
          timestamp: nowLabel(),
          productId: targetBal.productId,
          productName: ret.productName,
          sku: ret.sku,
          warehouseId: targetBal.warehouseId,
          warehouseName: targetBal.warehouseName,
          type: 'Damage / Write-Off',
          quantityDelta: 0,
          balanceAfter: nextOnHand,
          reason: `Return marked non-sellable damaged (${ret.sourceBillNumber})`,
          actorName: ret.inspectedBy ?? actor?.name ?? 'Inspector',
          authorizedBy: actor?.name ?? 'Approver',
        });
      }
    }

    // If Exchange, issue replacement SKU
    if (ret.resolution === 'Exchange' && ret.exchangeVariantId) {
      const exBal = balances.find((b) => b.variantId === ret.exchangeVariantId);
      if (exBal && exBal.onHand - exBal.reserved - exBal.damaged >= ret.quantity) {
        const nextExOnHand = exBal.onHand - ret.quantity;
        balances = balances.map((b) =>
          b.id === exBal.id ? { ...b, onHand: nextExOnHand, lastUpdated: nowLabel() } : b
        );
        movements.push({
          id: `${tid}-mv-exch-${Date.now().toString(36)}`,
          reference: ret.returnNumber,
          timestamp: nowLabel(),
          productId: exBal.productId,
          productName: exBal.productName,
          sku: exBal.sku,
          warehouseId: exBal.warehouseId ?? warehouses[0]?.id ?? '',
          warehouseName: exBal.warehouseName,
          type: 'Issue',
          quantityDelta: -ret.quantity,
          balanceAfter: nextExOnHand,
          reason: `Exchange replacement issued for ${ret.returnNumber}`,
          actorName: actor?.name ?? 'Store Staff',
          authorizedBy: actor?.name ?? 'Manager',
        });
      }
    }

    const cnNum = `CN-${tid.toUpperCase().slice(0, 3)}-${500 + creditNotes.length + 1}`;
    const creditNote: CreditNoteRecord = {
      id: `${tid}-cn-${Date.now().toString(36)}`,
      creditNoteNumber: cnNum,
      returnNumber: ret.returnNumber,
      customerId: ret.customerId,
      customerName: ret.customerName,
      amount: ret.refundAmount,
      resolution: ret.resolution,
      issuedAt: nowLabel(),
      issuedBy: actor?.name ?? 'Manager',
    };

    const nextCredits = { ...(get().tenantStoreCredits[tid] ?? {}) };
    if (ret.resolution === 'Store Credit' && ret.customerId) {
      nextCredits[ret.customerId] = (nextCredits[ret.customerId] ?? 0) + ret.refundAmount;
    }

    const ledgerAdd: CustomerLedgerEntry[] =
      ret.customerId && ret.resolution !== 'Exchange'
        ? [
            {
              id: `${tid}-led-cn-${Date.now().toString(36)}`,
              customerId: ret.customerId,
              customerName: ret.customerName,
              date: '2026-12-10',
              type: 'Credit Note',
              reference: cnNum,
              debit: 0,
              credit: ret.refundAmount,
              notes: `${ret.resolution} issued for ${ret.returnNumber}`,
            },
          ]
        : [];

    const nextProducts = products.map((p) => ({
      ...p,
      variants: p.variants.map((v) => ({
        ...v,
        stockOnHand: balances
          .filter((b) => b.variantId === v.id)
          .reduce((acc, b) => acc + b.onHand, 0),
      })),
    }));

    const tenant = get().tenants[tid];
    const approvedDate = getTenantTodayDate(tenant?.timezone);
    const sourceSale = (get().tenantPosSales[tid] ?? []).find(
      (p) => p.id === ret.sourceSaleId || p.billNumber === ret.sourceBillNumber
    );
    const sourceInvoice = (get().tenantInvoices[tid] ?? []).find(
      (inv) => inv.invoiceNumber === ret.sourceBillNumber
    );
    const retOwnerId = sourceSale?.cashierId ?? sourceInvoice?.ownerId;
    const retOwnerEmp = retOwnerId
      ? (get().tenantEmployees[tid] ?? []).find((e) => e.id === retOwnerId)
      : undefined;
    const retMgrSnap =
      sourceSale?.reportingManagerId ??
      sourceInvoice?.reportingManagerId ??
      retOwnerEmp?.reportingManagerId;
    const retStoreSnap = sourceSale?.storeId ?? sourceInvoice?.storeId ?? retOwnerEmp?.storeId;

    // Basis-specific deductions/adjustments on return/exchange approval date:
    // - Refund: deducts all 3 bases
    // - Store Credit: deducts Confirmed Orders & Invoiced Value (not Collected Payments)
    // - Exchange: adjusts by net difference (replacementValue - returnedValue)
    let deductOrderInv = 0;
    let deductCollected = 0;
    if (ret.resolution === 'Exchange') {
      const exVariant = ret.exchangeVariantId
        ? products.flatMap((p) => p.variants).find((v) => v.id === ret.exchangeVariantId)
        : undefined;
      const replacementValue = exVariant
        ? exVariant.sellingPrice * ret.quantity
        : ret.refundAmount;
      const netExchangeDelta = replacementValue - ret.refundAmount;
      deductOrderInv = netExchangeDelta;
      deductCollected = netExchangeDelta;
    } else {
      deductOrderInv = -ret.refundAmount;
      deductCollected = ret.resolution === 'Refund' ? -ret.refundAmount : 0;
    }
    const nextTargets =
      deductOrderInv !== 0 || deductCollected !== 0
        ? applyTargetTransactionDelta({
            targets: get().tenantTargets[tid] ?? [],
            eventKey: `return:${ret.id}`,
            ownerId: retOwnerId,
            reportingManagerId: retMgrSnap,
            storeId: retStoreSnap,
            milestoneDate: approvedDate,
            confirmedOrdersDelta: deductOrderInv,
            invoicedDelta: deductOrderInv,
            collectedPaymentsDelta: deductCollected,
            note: `Return ${ret.returnNumber} (${ret.resolution})`,
          })
        : get().tenantTargets[tid] ?? [];

    set((s) => ({
      tenantStockBalances: { ...s.tenantStockBalances, [tid]: balances },
      tenantStockMovements: {
        ...s.tenantStockMovements,
        [tid]: [...movements, ...(s.tenantStockMovements[tid] ?? [])],
      },
      tenantProducts: { ...s.tenantProducts, [tid]: nextProducts },
      tenantCreditNotes: { ...s.tenantCreditNotes, [tid]: [creditNote, ...creditNotes] },
      tenantStoreCredits: { ...s.tenantStoreCredits, [tid]: nextCredits },
      tenantTargets: { ...s.tenantTargets, [tid]: nextTargets },
      tenantLedgerEntries: {
        ...s.tenantLedgerEntries,
        [tid]: [...(s.tenantLedgerEntries[tid] ?? []), ...ledgerAdd],
      },
      tenantReturns: {
        ...s.tenantReturns,
        [tid]: returns.map((r) =>
          r.id === returnId
            ? {
                ...r,
                approvedDate,
                approvedBy: actor?.name ?? 'Manager',
                creditNoteNumber: cnNum,
                stockRestored,
                status: 'Approved & Settled',
              }
            : r
        ),
      },
    }));

    get().addToast({
      title: `${ret.returnNumber} approved • ${cnNum} issued`,
      description: stockRestored
        ? `Sellable stock restored (+${ret.quantity} ${ret.sku}).`
        : 'Settlement completed (stock kept non-sellable).',
      tone: 'success',
    });
  },

  submitDailyClosing: ({ storeId, openingFloat, countedCash, notes }) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const stores = get().tenantStores[tid] ?? [];
    const sales = (get().tenantPosSales[tid] ?? []).filter(
      (s) => s.storeId === storeId && s.date === '2026-12-10'
    );
    const returnsToday = get().tenantReturns[tid] ?? [];
    const closings = get().tenantDailyClosings[tid] ?? [];
    const store = stores.find((s) => s.id === storeId) ?? stores[0];

    const cashTotal = sales
      .filter((s) => s.paymentMethod === 'Cash')
      .reduce((acc, s) => acc + s.grandTotal, 0);
    const cardTotal = sales
      .filter((s) => s.paymentMethod === 'Card')
      .reduce((acc, s) => acc + s.grandTotal, 0);
    const upiTotal = sales
      .filter((s) => s.paymentMethod === 'UPI')
      .reduce((acc, s) => acc + s.grandTotal, 0);
    const otherTotal = sales
      .filter((s) => s.paymentMethod !== 'Cash' && s.paymentMethod !== 'Card' && s.paymentMethod !== 'UPI')
      .reduce((acc, s) => acc + s.grandTotal, 0);
    const grossSales = cashTotal + cardTotal + upiTotal + otherTotal;
    const refundsTotal = returnsToday
      .filter((r) => r.status === 'Approved & Settled' && r.resolution === 'Refund')
      .reduce((acc, r) => acc + r.refundAmount, 0);

    const expectedCash = openingFloat + cashTotal - refundsTotal;
    const variance = countedCash - expectedCash;

    const closing: DailyClosingRecord = {
      id: `${tid}-dc-${Date.now().toString(36)}`,
      closingNumber: `CLS-${tid.toUpperCase().slice(0, 2)}-20261210-${closings.length + 1}`,
      storeId: store?.id ?? storeId,
      storeName: store?.name ?? 'Store Counter',
      date: '2026-12-10',
      cashierName: actor?.name ?? 'Billing Staff',
      transactionsCount: sales.length,
      cashTotal,
      cardTotal,
      upiTotal,
      otherTotal,
      grossSales,
      refundsTotal,
      openingFloat,
      expectedCash,
      countedCash,
      variance,
      notes: notes || 'End-of-day shift reconciliation',
      status: 'Submitted',
      closedAt: nowLabel(),
    };

    const currencySym = get().tenants[tid]?.currencySymbol ?? '₹';
    const closingNotif: NotificationItem = {
      id: `${tid}-dc-notif-${Date.now()}`,
      title: `Daily closing ${closing.closingNumber} awaiting approval`,
      message: `${closing.storeName} submitted ${currencySym}${grossSales.toLocaleString()} gross sales (Variance: ${currencySym}${variance.toLocaleString()}).`,
      timestamp: nowLabel(),
      read: false,
      category: 'approval',
      targetRoute: '/daily-closing',
      requiredModule: 'daily_closing',
    };

    set((s) => ({
      tenantDailyClosings: { ...s.tenantDailyClosings, [tid]: [closing, ...closings] },
      tenantNotifications: {
        ...s.tenantNotifications,
        [tid]: [closingNotif, ...(s.tenantNotifications[tid] ?? [])],
      },
    }));

    get().addToast({
      title: `Daily closing ${closing.closingNumber} submitted`,
      description: variance === 0 ? 'Cash drawer balanced cleanly.' : `Cash variance recorded: ${variance}.`,
      tone: variance === 0 ? 'success' : 'warning',
    });

    return closing;
  },

  approveDailyClosing: (closingId) => {
    const tid = get().activeTenantId;
    const closings = get().tenantDailyClosings[tid] ?? [];
    const target = closings.find((c) => c.id === closingId);
    if (!target || target.status === 'Approved') return;

    set((s) => ({
      tenantDailyClosings: {
        ...s.tenantDailyClosings,
        [tid]: (s.tenantDailyClosings[tid] ?? []).map((c) =>
          c.id === closingId ? { ...c, status: 'Approved' } : c
        ),
      },
    }));

    get().logTenantAudit({
      action: 'Approve Shift Closing',
      module: 'Daily Closing',
      recordRef: target.closingNumber,
      outcome: 'Success',
      changeSummary: `Approved daily closing for ${target.storeName} (gross sales ${target.grossSales}, cash variance ${target.variance}).`,
    });

    get().addToast({
      title: `${target.closingNumber} approved`,
      description: `${target.storeName} shift reconciliation marked Approved.`,
      tone: 'success',
    });
  },

  /* ---------------------------------------------------------------------- */
  /*                            Phase 8 Actions                             */
  /* ---------------------------------------------------------------------- */

  logTenantAudit: (entry) => {
    const tid = get().activeTenantId;
    const actor = get().currentUser;
    const fullEntry: TenantAuditLogEntry = {
      ...entry,
      id: `${tid}-aud-${Date.now().toString(36)}`,
      timestamp: nowLabel(),
      userName: actor?.name ?? 'User',
      userRole: actor?.roleLabel ?? 'Staff',
    };
    set((s) => ({
      tenantAuditLogs: {
        ...s.tenantAuditLogs,
        [tid]: [fullEntry, ...(s.tenantAuditLogs[tid] ?? [])],
      },
    }));
  },

  updateTenantExtendedSettings: (updates, localeUpdates) => {
    const tid = get().activeTenantId;
    const existingExt = get().tenantExtendedSettings[tid];
    const existingTenant = get().tenants[tid];
    set((s) => ({
      tenantExtendedSettings: {
        ...s.tenantExtendedSettings,
        [tid]: { ...existingExt, ...updates },
      },
      tenants:
        localeUpdates && existingTenant
          ? { ...s.tenants, [tid]: { ...existingTenant, ...localeUpdates } }
          : s.tenants,
    }));
    get().logTenantAudit({
      action: 'Updated Company Settings',
      module: 'Company Settings',
      recordRef: existingTenant?.code ?? tid,
      outcome: 'Success',
      changeSummary: 'Saved tax, numbering, approval, or security preferences',
    });
    get().addToast({ title: 'Company settings saved', tone: 'success' });
  },

  requestSubscriptionChange: (requestedPlan, note) => {
    const tid = get().activeTenantId;
    const tenant = get().tenants[tid];
    const actor = get().currentUser;
    if (!tenant) return;

    set((s) => ({
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: `${actor?.name ?? 'Tenant Admin'} (${tenant.name})`,
          action: `Requested plan change to ${requestedPlan}${note ? `: ${note}` : ''}`,
          targetTenant: tenant.name,
          category: 'Subscription',
          timestamp: nowLabel(),
          outcome: 'Approved',
        },
        ...s.platformAuditLog,
      ],
    }));

    get().logTenantAudit({
      action: 'Submitted Subscription Upgrade/Support Request',
      module: 'Subscription',
      recordRef: requestedPlan,
      outcome: 'Success',
      changeSummary: note || `Requested transition to ${requestedPlan} tier`,
    });
    get().addToast({
      title: `Subscription request sent (${requestedPlan})`,
      description: 'Logged for Resonira Platform Operations review.',
      tone: 'success',
    });
  },

  togglePlatformCompanyStatus: (companyId) => {
    const actor = get().currentUser;
    const target = get().platformCompanies.find((c) => c.id === companyId);
    if (!target) return;
    const nextStatus = target.status === 'Suspended' ? 'Active' : 'Suspended';

    set((s) => ({
      platformCompanies: s.platformCompanies.map((c) =>
        c.id === companyId ? { ...c, status: nextStatus } : c
      ),
      tenants: s.tenants[companyId]
        ? {
            ...s.tenants,
            [companyId]: {
              ...s.tenants[companyId],
              subscriptionStatus: nextStatus === 'Suspended' ? 'Expiring Soon' : 'Active',
            },
          }
        : s.tenants,
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: actor?.name ?? 'Platform Super Admin',
          action: `${nextStatus === 'Suspended' ? 'Suspended' : 'Reactivated'} tenant workspace`,
          targetTenant: target.name,
          category: 'Security',
          timestamp: nowLabel(),
          outcome: 'Completed',
        },
        ...s.platformAuditLog,
      ],
    }));

    get().addToast({
      title: `${target.name} ${nextStatus === 'Suspended' ? 'suspended' : 'reactivated'}`,
      tone: nextStatus === 'Suspended' ? 'warning' : 'success',
    });
  },

  updateCompanySubscriptionPlan: (companyId, plan) => {
    const actor = get().currentUser;
    const target = get().platformCompanies.find((c) => c.id === companyId);
    const planDef = get().platformPlans.find((p) => p.id === plan);
    if (!target || !planDef) return;

    const mappedTenantPlan: TenantConfig['plan'] =
      plan === 'Starter' ? 'Growth' : plan;

    set((s) => ({
      platformCompanies: s.platformCompanies.map((c) =>
        c.id === companyId ? { ...c, plan, seatLimit: planDef.seatLimit } : c
      ),
      tenants: s.tenants[companyId]
        ? {
            ...s.tenants,
            [companyId]: {
              ...s.tenants[companyId],
              plan: mappedTenantPlan,
              seatsLimit: planDef.seatLimit,
              storageLimitGb: planDef.storageLimitGb,
            },
          }
        : s.tenants,
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: actor?.name ?? 'Platform Super Admin',
          action: `Changed subscription tier from ${target.plan} to ${plan}`,
          targetTenant: target.name,
          category: 'Subscription',
          timestamp: nowLabel(),
          outcome: 'Completed',
        },
        ...s.platformAuditLog,
      ],
    }));

    get().addToast({
      title: `${target.name} moved to ${plan}`,
      description: `Seat limit updated to ${planDef.seatLimit}.`,
      tone: 'success',
    });
  },

  updatePlatformPlanDef: (plan) => {
    const actor = get().currentUser;
    set((s) => ({
      platformPlans: s.platformPlans.map((p) => (p.id === plan.id ? plan : p)),
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: actor?.name ?? 'Platform Super Admin',
          action: `Updated ${plan.id} plan limits (${plan.seatLimit} seats, ${plan.storageLimitGb} GB)`,
          targetTenant: 'Global Plan Policy',
          category: 'Plan Policy',
          timestamp: nowLabel(),
          outcome: 'Completed',
        },
        ...s.platformAuditLog,
      ],
    }));
    get().addToast({ title: `${plan.id} plan limits updated`, tone: 'success' });
  },

  addPlatformAdmin: (admin) => {
    const actor = get().currentUser;
    const newAdm: PlatformAdminUser = {
      ...admin,
      id: `pa-u-${Date.now().toString(36)}`,
      lastLogin: 'Invited',
    };
    set((s) => ({
      platformAdmins: [newAdm, ...s.platformAdmins],
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: actor?.name ?? 'Platform Super Admin',
          action: `Added platform operator ${newAdm.name} (${newAdm.role})`,
          targetTenant: 'Resonira Platform',
          category: 'Security',
          timestamp: nowLabel(),
          outcome: 'Completed',
        },
        ...s.platformAuditLog,
      ],
    }));
    get().addToast({ title: `Platform admin ${newAdm.name} added`, tone: 'success' });
  },

  togglePlatformAdminStatus: (adminId) => {
    set((s) => ({
      platformAdmins: s.platformAdmins.map((a) =>
        a.id === adminId
          ? { ...a, status: a.status === 'Active' ? 'Inactive' : 'Active' }
          : a
      ),
    }));
    get().addToast({ title: 'Platform admin status updated', tone: 'info' });
  },

  createSupportAccessRequest: (req) => {
    const actor = get().currentUser;
    const newReq: SupportAccessRequest = {
      ...req,
      id: `sar-${Date.now().toString().slice(-4)}`,
      status: 'Pending Approval',
      expiresAt: 'Awaiting tenant grant',
    };
    set((s) => ({
      platformSupportRequests: [newReq, ...s.platformSupportRequests],
      platformAuditLog: [
        {
          id: `pa-${Date.now()}`,
          actor: actor?.name ?? 'Platform Super Admin',
          action: `Requested ${req.durationMinutes}m audited support access (${req.reason})`,
          targetTenant: req.tenantName,
          category: 'Support Access',
          timestamp: nowLabel(),
          outcome: 'Flagged',
        },
        ...s.platformAuditLog,
      ],
    }));
    get().addToast({
      title: `Support access request logged for ${req.tenantName}`,
      description: `Time limit: ${req.durationMinutes}m • Requires tenant approval.`,
      tone: 'info',
    });
  },

  updateSupportAccessStatus: (reqId, status) => {
    const actor = get().currentUser;
    const target = get().platformSupportRequests.find((r) => r.id === reqId);
    set((s) => ({
      platformSupportRequests: s.platformSupportRequests.map((r) =>
        r.id === reqId
          ? {
              ...r,
              status,
              expiresAt:
                status === 'Active'
                  ? `Active (${r.durationMinutes}m window)`
                  : 'Session closed',
            }
          : r
      ),
      platformAuditLog: target
        ? [
            {
              id: `pa-${Date.now()}`,
              actor: actor?.name ?? 'Platform Super Admin',
              action: `Support access session marked ${status}`,
              targetTenant: target.tenantName,
              category: 'Support Access',
              timestamp: nowLabel(),
              outcome: status === 'Active' ? 'Approved' : 'Completed',
            },
            ...s.platformAuditLog,
          ]
        : s.platformAuditLog,
    }));
    get().addToast({ title: `Support access ${status}`, tone: 'success' });
  },

  updatePlatformSettings: (updates) => {
    set({ platformSettings: updates });
    get().addToast({ title: 'Platform settings saved', tone: 'success' });
  },
    }),
    {
      name: 'resonira-erp-prototype-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => {
        const {
          toasts: _toasts,
          authBooting: _boot,
          commandSearchOpen: _cmd,
          notificationsDrawerOpen: _notif,
          mobileMenuOpen: _mob,
          ...persisted
        } = state;
        return persisted;
      },
      merge: (persistedState, currentState) => {
        const merged = {
          ...currentState,
          ...(persistedState as Partial<AppState>),
        };
        if (!merged.tenantReorderRequests) {
          merged.tenantReorderRequests = {};
        } else {
          const migratedReorders: Record<string, ReorderRequestRecord[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantReorderRequests)) {
            migratedReorders[tid] = (list ?? []).map((r) =>
              migrateLegacyReorderRecord(r, tid)
            );
          }
          merged.tenantReorderRequests = migratedReorders;
        }
        const hasLegacyAttrs = Object.values(merged.tenantAttributes ?? {}).some((arr) =>
          arr.some((a) => !a.categoryId)
        );
        if (hasLegacyAttrs) {
          merged.tenantAttributes = INITIAL_ATTRIBUTES;
        }
        if (merged.tenantCustomers) {
          const normalizedCustomers: Record<string, CustomerRecord[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantCustomers)) {
            normalizedCustomers[tid] = (list ?? []).map((c) =>
              (c.status as string) === 'Lead' ? { ...c, status: 'Active' } : c
            );
          }
          merged.tenantCustomers = normalizedCustomers;
        }
        // Sync updated Store Sales Executive template, In-House Sales template & explicit Leads grants for existing localStorage sessions
        if (merged.tenantRoleTemplates) {
          const nextTemplates: Record<string, RoleTemplate[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantRoleTemplates)) {
            const freshList = currentState.tenantRoleTemplates[tid] ?? [];
            const freshStoreExec = freshList.find((t) => t.id === 'tpl-store-sales-exec');
            const freshInHouse = freshList.find((t) => t.id === 'tpl-inhouse-sales');
            const mapped = (list ?? []).map((t) =>
              t.id === 'tpl-store-sales-exec' &&
              freshStoreExec &&
              !t.profile.modules.pos_billing
                ? freshStoreExec
                : t
            );
            if (freshInHouse && !mapped.some((t) => t.id === 'tpl-inhouse-sales')) {
              mapped.push(freshInHouse);
            }
            nextTemplates[tid] = mapped;
          }
          merged.tenantRoleTemplates = nextTemplates;
        }
        if (merged.tenantEmployees) {
          const nextEmployees: Record<string, EmployeeRecord[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantEmployees)) {
            const freshUsers = currentState.tenantEmployees[tid] ?? [];
            const mapped = (list ?? []).map((u) => {
              const fresh = freshUsers.find((f) => f.id === u.id);
              let nextUser = u;
              if (u.id === `${tid}-u-ihs`) {
                const defaultDemoStore = tid === 'alpha' ? 'alpha-s1' : tid === 'beta' ? 'beta-s1' : 'gamma-s1';
                const hasStore = (u.authorizedStoreIds && u.authorizedStoreIds.length > 0) || Boolean(u.storeId);
                nextUser = {
                  ...nextUser,
                  email: fresh?.email ?? nextUser.email,
                  username: fresh?.username ?? nextUser.username,
                  roleCategory: 'field_sales_executive',
                  roleLabel: 'Sales Executive',
                  authorizedWorkingModes: nextUser.authorizedWorkingModes ?? ['IN_HOUSE'],
                  authorizedStoreIds:
                    nextUser.authorizedStoreIds && nextUser.authorizedStoreIds.length > 0
                      ? nextUser.authorizedStoreIds
                      : hasStore && nextUser.storeId
                        ? [nextUser.storeId]
                        : [defaultDemoStore],
                  storeId: nextUser.storeId ?? defaultDemoStore,
                  permissions: fresh?.permissions ?? nextUser.permissions,
                };
              } else if (nextUser.roleCategory === 'field_sales_executive' && !nextUser.authorizedWorkingModes) {
                nextUser = {
                  ...nextUser,
                  roleLabel: 'Sales Executive',
                  authorizedWorkingModes: ['FIELD'],
                  authorizedStoreIds: nextUser.authorizedStoreIds ?? [],
                };
              } else if (u.id.endsWith('-u-ihs')) {
                const resolvedAuthStores =
                  nextUser.authorizedStoreIds && nextUser.authorizedStoreIds.length > 0
                    ? nextUser.authorizedStoreIds
                    : nextUser.storeId
                      ? [nextUser.storeId]
                      : fresh?.authorizedStoreIds ?? [];
                nextUser = {
                  ...nextUser,
                  roleCategory: 'field_sales_executive',
                  roleLabel: 'Sales Executive',
                  authorizedWorkingModes:
                    nextUser.authorizedWorkingModes && nextUser.authorizedWorkingModes.length > 0
                      ? nextUser.authorizedWorkingModes
                      : fresh?.authorizedWorkingModes ?? ['IN_HOUSE'],
                  authorizedStoreIds: resolvedAuthStores,
                  permissions: {
                    ...nextUser.permissions,
                    modules: {
                      ...nextUser.permissions.modules,
                      ...(fresh?.permissions.modules ?? {}),
                    },
                  },
                };
              } else if (nextUser.roleCategory === 'store_sales_executive' && !nextUser.authorizedWorkingModes) {
                // Never auto-grant stores[0] for unknown store_sales_executive without storeId
                nextUser = {
                  ...nextUser,
                  roleCategory: 'field_sales_executive',
                  roleLabel: 'Sales Executive',
                  authorizedWorkingModes: ['IN_HOUSE'],
                  authorizedStoreIds: nextUser.storeId ? [nextUser.storeId] : [],
                };
              }
              if (
                fresh &&
                ((fresh.permissions.modules.leads && !nextUser.permissions.modules.leads) ||
                  (fresh.permissions.modules.branches && !nextUser.permissions.modules.branches))
              ) {
                return {
                  ...nextUser,
                  permissions: {
                    ...nextUser.permissions,
                    modules: {
                      ...nextUser.permissions.modules,
                      ...(fresh.permissions.modules.leads
                        ? { leads: fresh.permissions.modules.leads }
                        : {}),
                      ...(fresh.permissions.modules.branches
                        ? {
                            branches: fresh.permissions.modules.branches,
                            stores: fresh.permissions.modules.stores,
                            warehouses: fresh.permissions.modules.warehouses,
                          }
                        : {}),
                    },
                  },
                };
              }
              return nextUser;
            });
            const freshInHouseUser = freshUsers.find((f) => f.id === `${tid}-u-ihs`);
            if (freshInHouseUser && !mapped.some((u) => u.id === freshInHouseUser.id)) {
              mapped.push(freshInHouseUser);
            }
            nextEmployees[tid] = mapped;
          }
          merged.tenantEmployees = nextEmployees;
          if (merged.currentUser && merged.currentUser.environment === 'tenant') {
            const refreshed = (nextEmployees[merged.activeTenantId] ?? []).find(
              (u) => u.id === merged.currentUser?.id
            );
            if (refreshed) {
              merged.currentUser = refreshed;
              const tStores = merged.tenantStores?.[merged.activeTenantId] ?? [];
              const modes = getAuthorizedModesForUser(refreshed);
              const authStores = getAuthorizedStoreIdsForUser(refreshed, tStores);
              if (isSalesExecutiveRole(refreshed.roleCategory)) {
                if (merged.activeWorkingMode && !modes.includes(merged.activeWorkingMode)) {
                  const res = resolveInitialSalesSession(refreshed, tStores);
                  merged.activeWorkingMode = res.activeWorkingMode;
                  merged.activeStoreId = res.activeStoreId;
                } else if (
                  merged.activeWorkingMode === 'IN_HOUSE' &&
                  merged.activeStoreId &&
                  !authStores.includes(merged.activeStoreId)
                ) {
                  merged.activeStoreId = authStores.length === 1 ? authStores[0] : null;
                } else if (!merged.activeWorkingMode) {
                  const res = resolveInitialSalesSession(refreshed, tStores);
                  merged.activeWorkingMode = res.activeWorkingMode;
                  merged.activeStoreId = res.activeStoreId;
                }
              }
            }
          }
        }
        // Ensure seeded store stock balances exist in persisted workspaces
        if (merged.tenantStockBalances) {
          const nextBalances = { ...merged.tenantStockBalances };
          for (const [tid, list] of Object.entries(currentState.tenantStockBalances)) {
            const existing = nextBalances[tid] ?? [];
            const missing = (list ?? []).filter(
              (seed) =>
                seed.id.includes('-sb-6') ||
                seed.id.includes('-sb-7') ||
                seed.id.includes('-sb-8')
            ).filter((seed) => !existing.some((b) => b.id === seed.id));
            if (missing.length > 0) {
              nextBalances[tid] = [...existing, ...missing];
            }
          }
          merged.tenantStockBalances = nextBalances;
        }
        // Backfill salesChannel on historical records safely
        if (merged.tenantPosSales) {
          for (const tid of Object.keys(merged.tenantPosSales)) {
            merged.tenantPosSales[tid] = (merged.tenantPosSales[tid] ?? []).map((ps) =>
              ps.salesChannel ? ps : { ...ps, salesChannel: 'IN_HOUSE' }
            );
          }
        }
        if (merged.tenantQuotations) {
          for (const tid of Object.keys(merged.tenantQuotations)) {
            merged.tenantQuotations[tid] = (merged.tenantQuotations[tid] ?? []).map((q) =>
              q.salesChannel ? q : { ...q, salesChannel: 'UNATTRIBUTED' }
            );
          }
        }
        if (merged.tenantSalesOrders) {
          for (const tid of Object.keys(merged.tenantSalesOrders)) {
            merged.tenantSalesOrders[tid] = (merged.tenantSalesOrders[tid] ?? []).map((o) =>
              o.salesChannel ? o : { ...o, salesChannel: 'UNATTRIBUTED' }
            );
          }
        }
        if (merged.tenantInvoices) {
          for (const tid of Object.keys(merged.tenantInvoices)) {
            merged.tenantInvoices[tid] = (merged.tenantInvoices[tid] ?? []).map((inv) =>
              inv.salesChannel ? inv : { ...inv, salesChannel: 'UNATTRIBUTED' }
            );
          }
        }
        if (!merged.tenantTeams) {
          merged.tenantTeams = { alpha: [], beta: [], gamma: [] };
        }
        if (merged.tenantVisits) {
          const nextVisits: Record<string, FieldVisitRecord[]> = {};
          for (const [tid, vList] of Object.entries(merged.tenantVisits)) {
            nextVisits[tid] = (vList ?? []).map((v) => ({
              ...v,
              tenantId: v.tenantId ?? tid,
              recordKind: v.recordKind ?? (v.stops && v.stops.length > 0 ? 'journey' : 'single_visit'),
              stops: v.stops?.map((st) => ({
                ...st,
                journeyId: st.journeyId ?? v.id,
                tenantId: st.tenantId ?? tid,
                destinationType: st.destinationType ?? (v.entityType === 'lead' ? 'Lead' : 'Customer'),
                destinationName: st.destinationName ?? st.customerName ?? st.locationName,
                address: st.address ?? st.locationName,
                purpose: st.purpose ?? st.taskTitle ?? v.purpose,
                plannedDate: st.plannedDate ?? v.plannedDate,
                plannedArrivalTime: st.plannedArrivalTime ?? v.plannedTime,
                status:
                  st.status === 'Pending'
                    ? 'Planned'
                    : st.status === 'In Transit'
                      ? 'Travel Started'
                      : st.status === 'Completed'
                        ? 'Meeting Completed'
                        : st.status,
              })),
            }));
          }
          merged.tenantVisits = nextVisits;
        }
        if (merged.tenantInvoices && merged.tenantNotifications) {
          const nextNotifs = { ...merged.tenantNotifications };
          for (const [tid, invList] of Object.entries(merged.tenantInvoices)) {
            const sym = merged.tenants?.[tid]?.currencySymbol ?? '₹';
            const dueAlerts = buildDueInvoiceNotifications(tid, invList ?? [], sym);
            const paymentAlerts: NotificationItem[] = (merged.tenantPayments?.[tid] ?? [])
              .filter((p) => !p.isRefund)
              .slice(0, 5)
              .map((p) => ({
                id: `${tid}-pay-sync-${p.id}`,
                title: `Payment received — ${p.customerName}`,
                message: `${p.paymentNumber} (${sym}${p.amount.toLocaleString()} via ${p.method}) recorded.`,
                timestamp: p.date,
                read: false,
                category: 'sales',
                targetRoute: '/invoices?tab=payments',
                requiredModule: 'payments',
              }));
            const closingAlerts: NotificationItem[] = (merged.tenantDailyClosings?.[tid] ?? [])
              .filter((c) => c.status === 'Submitted')
              .map((c) => ({
                id: `${tid}-dc-sync-${c.id}`,
                title: `Daily closing ${c.closingNumber} awaiting approval`,
                message: `${c.storeName} submitted ${sym}${c.grossSales.toLocaleString()} gross sales (Variance: ${sym}${c.variance.toLocaleString()}).`,
                timestamp: c.closedAt || c.date,
                read: false,
                category: 'approval',
                targetRoute: '/daily-closing',
                requiredModule: 'daily_closing',
              }));
            const returnAlerts: NotificationItem[] = (merged.tenantReturns?.[tid] ?? [])
              .filter((r) => r.status === 'Inspected - Accepted' || r.status === 'Inspected - Damaged')
              .map((r) => ({
                id: `${tid}-ret-sync-${r.id}`,
                title: `Return awaiting approval — ${r.returnNumber}`,
                message: `${r.customerName} (${r.sku} × ${r.quantity}) inspected and ready for settlement.`,
                timestamp: nowLabel(),
                read: false,
                category: 'approval',
                targetRoute: '/sales-history?tab=returns',
                requiredModule: 'returns_exchanges',
              }));

            const existing = nextNotifs[tid] ?? [];
            const candidates = [...dueAlerts, ...closingAlerts, ...returnAlerts, ...paymentAlerts];
            const missing = candidates.filter((d) => !existing.some((e) => e.id === d.id));
            if (missing.length > 0) {
              nextNotifs[tid] = [...missing, ...existing];
            }
          }
          merged.tenantNotifications = nextNotifs;
        }
        if (merged.tenants) {
          const nextTeams = { ...merged.tenantTeams };
          for (const tid of Object.keys(merged.tenants)) {
            if (!nextTeams[tid]) nextTeams[tid] = [];
          }
          merged.tenantTeams = nextTeams;
        }
        if (!merged.tenantLeaves) {
          merged.tenantLeaves = currentState.tenantLeaves;
        }
        if (!merged.tenantLeaveBalances) {
          merged.tenantLeaveBalances = currentState.tenantLeaveBalances;
        }
        // Ensure persisted tenants and roles include 'leaves' permission
        if (merged.tenants) {
          const nextTenants = { ...merged.tenants };
          for (const [tid, cfg] of Object.entries(nextTenants)) {
            if (cfg && !cfg.enabledModules.includes('leaves')) {
              nextTenants[tid] = {
                ...cfg,
                enabledModules: [...cfg.enabledModules, 'leaves'],
              };
            }
          }
          merged.tenants = nextTenants;
        }
        if (merged.tenantRoleTemplates) {
          const nextTpl: Record<string, RoleTemplate[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantRoleTemplates)) {
            const freshTplList = currentState.tenantRoleTemplates[tid] ?? [];
            const freshSalesExecTpl = freshTplList.find((ft) => ft.id === 'tpl-field-sales-exec');
            nextTpl[tid] = (list ?? []).map((t) => {
              let updated = t;
              if (t.id === 'tpl-field-sales-exec' && freshSalesExecTpl) {
                updated = {
                  ...t,
                  name: freshSalesExecTpl.name,
                  description: freshSalesExecTpl.description,
                  profile: {
                    ...t.profile,
                    modules: {
                      ...t.profile.modules,
                      ...(freshSalesExecTpl.profile.modules.pos_billing
                        ? { pos_billing: freshSalesExecTpl.profile.modules.pos_billing }
                        : {}),
                      ...(freshSalesExecTpl.profile.modules.sales_history
                        ? { sales_history: freshSalesExecTpl.profile.modules.sales_history }
                        : {}),
                      ...(freshSalesExecTpl.profile.modules.returns_exchanges
                        ? { returns_exchanges: freshSalesExecTpl.profile.modules.returns_exchanges }
                        : {}),
                    },
                  },
                };
              }
              if (updated.profile.modules.leaves || !updated.profile.modules.attendance) return updated;
              const att = updated.profile.modules.attendance;
              const actions = Array.from(new Set([...att.actions, 'create'])) as typeof att.actions;
              return {
                ...updated,
                profile: {
                  ...updated.profile,
                  modules: {
                    ...updated.profile.modules,
                    leaves: { actions, scope: att.scope },
                  },
                },
              };
            });
          }
          merged.tenantRoleTemplates = nextTpl;
        }
        if (merged.tenantEmployees) {
          const nextEmps: Record<string, EmployeeRecord[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantEmployees)) {
            const freshSeeds = currentState.tenantEmployees[tid] ?? [];
            const freshAccountant = freshSeeds.find((seed) => seed.roleCategory === 'accounts_manager');
            const freshInventoryMgr = freshSeeds.find((seed) => seed.roleCategory === 'inventory_manager');
            const existingList = (list ?? []).map((u) => {
              if (u.roleCategory === 'accounts_manager' && freshAccountant) {
                return {
                  ...u,
                  permissions: freshAccountant.permissions,
                };
              }
              if (u.roleCategory === 'inventory_manager' && freshInventoryMgr) {
                return {
                  ...u,
                  permissions: freshInventoryMgr.permissions,
                };
              }
              if (u.permissions.modules.leaves || !u.permissions.modules.attendance) return u;
              const att = u.permissions.modules.attendance;
              const actions = Array.from(new Set([...att.actions, 'create'])) as typeof att.actions;
              return {
                ...u,
                permissions: {
                  ...u.permissions,
                  modules: {
                    ...u.permissions.modules,
                    leaves: { actions, scope: att.scope },
                  },
                },
              };
            });
            const missingSeeds = freshSeeds.filter(
              (seed) => !existingList.some((u) => u.id === seed.id)
            );
            nextEmps[tid] = [...existingList, ...missingSeeds];
          }
          merged.tenantEmployees = nextEmps;
          if (merged.currentUser && merged.currentUser.environment === 'tenant') {
            const refreshed = (nextEmps[merged.activeTenantId] ?? []).find(
              (u) => u.id === merged.currentUser?.id
            );
            if (refreshed) merged.currentUser = refreshed;
          }
        }
        // Backward-compatible Sales Targets migration (preserve existing records, flag invalid legacy rows)
        if (merged.tenantTargets) {
          const nextTargetsByTenant: Record<string, SalesTargetRecord[]> = {};
          for (const [tid, list] of Object.entries(merged.tenantTargets)) {
            const emps = merged.tenantEmployees?.[tid] ?? [];
            nextTargetsByTenant[tid] = (list ?? []).map((t) => {
              const isValidLegacy = Boolean(
                t.id &&
                  t.entityId &&
                  t.periodType &&
                  t.periodLabel &&
                  typeof t.targetAmount === 'number' &&
                  t.targetAmount > 0
              );
              const emp =
                t.entityType === 'employee'
                  ? emps.find((e) => e.id === t.entityId)
                  : undefined;
              const defaultFrom =
                t.periodType === 'Daily' ? t.periodLabel : `${t.periodLabel}-01`;
              const defaultTo =
                t.periodType === 'Daily' ? t.periodLabel : `${t.periodLabel}-31`;
              return {
                ...t,
                reportingManagerId: t.reportingManagerId ?? emp?.reportingManagerId,
                storeId: t.storeId ?? (t.entityType === 'store' ? t.entityId : emp?.storeId),
                effectiveFrom: t.effectiveFrom ?? defaultFrom,
                effectiveTo: t.effectiveTo ?? defaultTo,
                status:
                  t.status ?? (isValidLegacy ? 'Approved' : 'Draft'),
                validationNote:
                  !t.status && !isValidLegacy
                    ? 'Incomplete legacy target record — review before activating'
                    : t.validationNote,
              };
            });
          }
          merged.tenantTargets = nextTargetsByTenant;
        }
        return merged;
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        if (state.environment === 'tenant') {
          applyTenantCssVariables(state.tenants[state.activeTenantId] ?? null);
        }
      },
    }
  )
);

setOnShiftGateError((code, message) => {
  const state = useAppStore.getState();
  state.openShiftGateModal(code, message);
  void state.syncMyShiftStatus();
});
