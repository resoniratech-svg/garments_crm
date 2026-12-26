import {
  DataScope,
  DelegationCeiling,
  ModuleKey,
  PermissionAction,
  RoleCategory,
  SensitiveField,
  SpecialCapability,
  TenantConfig,
  TenantModuleKey,
  UserAccount,
} from '@/types/erp';

const SCOPE_RANK: Record<DataScope, number> = {
  own: 1,
  assigned: 2,
  direct_reports: 3,
  store: 4,
  warehouse: 4,
  branch: 5,
  company: 6,
};

export function isScopeWithin(requested: DataScope, maxAllowed: DataScope): boolean {
  return SCOPE_RANK[requested] <= SCOPE_RANK[maxAllowed];
}

export function canAccessModule(
  user: UserAccount | null,
  module: ModuleKey,
  action: PermissionAction = 'view',
  tenant?: TenantConfig | null
): boolean {
  if (!user) return false;
  const isPlatformModule = module.startsWith('platform_');
  if (user.environment === 'platform' && !isPlatformModule) return false;
  if (user.environment === 'tenant' && isPlatformModule) return false;

  if (user.environment === 'tenant' && tenant) {
    if (!tenant.enabledModules.includes(module as TenantModuleKey)) {
      return false;
    }
  }

  if (user.roleCategory === 'company_super_admin' && !isPlatformModule) return true;
  if (user.roleCategory === 'platform_super_admin' && isPlatformModule) return true;

  const grant = user.permissions.modules[module];
  if (!grant) return false;
  if (grant.actions.includes('manage')) return true;
  return grant.actions.includes(action);
}

export function getModuleScope(user: UserAccount | null, module: ModuleKey): DataScope | null {
  if (!user) return null;
  if (user.roleCategory === 'company_super_admin' || user.roleCategory === 'platform_super_admin') {
    return 'company';
  }
  return user.permissions.modules[module]?.scope ?? null;
}

export function canViewSensitiveField(user: UserAccount | null, field: SensitiveField): boolean {
  if (!user) return false;
  if (user.roleCategory === 'company_super_admin') return true;
  if (user.roleCategory === 'platform_super_admin') return false;
  return Boolean(user.permissions.sensitiveFields[field]);
}

export function hasSpecialCapability(
  user: UserAccount | null,
  capability: SpecialCapability
): boolean {
  if (!user) return false;
  if (user.roleCategory === 'company_super_admin') return true;
  return Boolean(user.permissions.specialCapabilities[capability]);
}

export function isWithinDelegationCeiling(
  ceiling: DelegationCeiling | undefined,
  module: ModuleKey,
  action: PermissionAction,
  scope: DataScope
): boolean {
  if (!ceiling) return false;
  const maxGrant = ceiling.maxModules[module];
  if (!maxGrant) return false;
  const actionAllowed = maxGrant.actions.includes('manage') || maxGrant.actions.includes(action);
  return actionAllowed && isScopeWithin(scope, maxGrant.scope);
}

export function canManageRoleCategory(
  actor: UserAccount | null,
  targetCategory: RoleCategory
): boolean {
  if (!actor) return false;
  if (actor.roleCategory === 'company_super_admin') {
    return targetCategory !== 'platform_super_admin';
  }
  if (actor.roleCategory === 'company_admin') {
    if (targetCategory === 'company_super_admin' || targetCategory === 'company_admin') {
      return false;
    }
    return actor.delegationCeiling?.manageableRoleCategories.includes(targetCategory) ?? false;
  }
  return false;
}

export const EMPTY_SENSITIVE_FIELDS: Record<SensitiveField, boolean> = {
  costPrice: false,
  margins: false,
  profit: false,
  revenue: false,
  paymentReports: false,
  financialExports: false,
};

export const EMPTY_CAPABILITIES: Record<SpecialCapability, boolean> = {
  createEmployees: false,
  deactivateEmployees: false,
  assignRoles: false,
  delegatePermissions: false,
  assignReportingManagers: false,
  createAssignTasks: false,
  monitorActivity: false,
  viewAttendanceVisits: false,
  approveTransactions: false,
  viewSalesReports: false,
  viewFinancialInfo: false,
  manageCompanySettings: false,
};

export function filterByDataScope<
  T extends {
    employeeId?: string;
    assigneeId?: string;
    assignedEmployeeId?: string;
    ownerId?: string;
    branchId?: string;
  }
>(
  records: T[],
  user: UserAccount | null,
  scope: DataScope | null,
  directReportIds: string[] = []
): T[] {
  if (!user || !scope) return [];
  if (user.roleCategory === 'company_super_admin' || scope === 'company') {
    return records;
  }
  if (scope === 'branch' || scope === 'store' || scope === 'warehouse') {
    const allowedBranches = user.delegationCeiling?.allowedBranchIds;
    if (allowedBranches && !allowedBranches.includes('*')) {
      return records.filter((r) => !r.branchId || allowedBranches.includes(r.branchId));
    }
    return user.branchId
      ? records.filter((r) => !r.branchId || r.branchId === user.branchId)
      : records;
  }
  if (scope === 'direct_reports') {
    const allowedOwners = new Set([user.id, ...directReportIds]);
    return records.filter((r) => {
      const owner = r.employeeId ?? r.assigneeId ?? r.assignedEmployeeId ?? r.ownerId;
      if (owner && allowedOwners.has(owner)) return true;
      if (!owner && user.branchId && r.branchId === user.branchId) return true;
      return directReportIds.length === 0 && (!r.branchId || r.branchId === user.branchId);
    });
  }
  // 'own' or 'assigned'
  return records.filter((r) => {
    const owner = r.employeeId ?? r.assigneeId ?? r.assignedEmployeeId ?? r.ownerId;
    return !owner || owner === user.id;
  });
}

export function isRecordInScope<
  T extends {
    employeeId?: string;
    assigneeId?: string;
    assignedEmployeeId?: string;
    ownerId?: string;
    branchId?: string;
  }
>(
  record: T,
  user: UserAccount | null,
  scope: DataScope | null,
  directReportIds: string[] = []
): boolean {
  return filterByDataScope([record], user, scope, directReportIds).length === 1;
}

export function isSalesManagerRole(role?: RoleCategory | null): boolean {
  return role === 'sales_manager' || role === 'field_sales_manager';
}

export function isSalesExecutiveRole(role?: RoleCategory | null): boolean {
  return role === 'field_sales_executive' || role === 'store_sales_executive';
}

export const DATA_SCOPE_LABELS: Record<DataScope, string> = {
  own: 'Own Records',
  assigned: 'Assigned',
  direct_reports: 'Direct Reports',
  store: 'Selected Store',
  warehouse: 'Selected Warehouse',
  branch: 'Selected Branch',
  company: 'Entire Company',
};

export const SENSITIVE_FIELD_META: Array<{
  key: SensitiveField;
  label: string;
}> = [
  { key: 'costPrice', label: 'Cost Price' },
  { key: 'margins', label: 'Margins' },
  { key: 'profit', label: 'Profit Figures' },
  { key: 'revenue', label: 'Revenue & Sales Totals' },
  { key: 'paymentReports', label: 'Payment Reports' },
  { key: 'financialExports', label: 'Financial Exports' },
];

export const SPECIAL_CAPABILITY_META: Array<{
  key: SpecialCapability;
  label: string;
}> = [
  { key: 'createEmployees', label: 'Create & Edit Employees' },
  { key: 'deactivateEmployees', label: 'Activate / Deactivate Employees' },
  { key: 'assignReportingManagers', label: 'Assign Reporting Managers' },
  { key: 'assignRoles', label: 'Assign Roles to Staff' },
  { key: 'delegatePermissions', label: 'Delegate Permissions' },
  { key: 'createAssignTasks', label: 'Create & Assign Tasks' },
  { key: 'monitorActivity', label: 'Monitor Employee Work & Activity' },
  { key: 'viewAttendanceVisits', label: 'View Attendance & Field Visits' },
  { key: 'approveTransactions', label: 'Approve Quotes, Orders & Adjustments' },
  { key: 'viewSalesReports', label: 'View Sales Reports & Charts' },
  { key: 'viewFinancialInfo', label: 'View Financial Summaries' },
  { key: 'manageCompanySettings', label: 'Manage Company Settings' },
];

export const PERMISSION_MATRIX_MODULES: Array<{
  key: TenantModuleKey;
  label: string;
  isSalesOrFinance?: boolean;
}> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'employees', label: 'Employees' },
  { key: 'roles_permissions', label: 'Roles & Permissions' },
  { key: 'branches', label: 'Branches' },
  { key: 'stores', label: 'Stores' },
  { key: 'warehouses', label: 'Warehouses' },
  { key: 'leads', label: 'Leads' },
  { key: 'customers', label: 'Customers' },
  { key: 'calls', label: 'Calls' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'leaves', label: 'Leave Management' },
  { key: 'visits', label: 'Visits' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'product_catalogue', label: 'Product Catalogue' },
  { key: 'categories', label: 'Categories' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'stock_movements', label: 'Stock Movements' },
  { key: 'transfers', label: 'Transfers' },
  { key: 'qr_barcode', label: 'QR / Barcode' },
  { key: 'sales_targets', label: 'Sales Targets', isSalesOrFinance: true },
  { key: 'quotations', label: 'Quotations', isSalesOrFinance: true },
  { key: 'sales_orders', label: 'Sales Orders', isSalesOrFinance: true },
  { key: 'dispatch', label: 'Dispatch' },
  { key: 'invoices', label: 'Invoices', isSalesOrFinance: true },
  { key: 'payments', label: 'Payments', isSalesOrFinance: true },
  { key: 'customer_ledger', label: 'Customer Ledger', isSalesOrFinance: true },
  { key: 'pos_billing', label: 'POS / Billing', isSalesOrFinance: true },
  { key: 'sales_history', label: 'Sales History', isSalesOrFinance: true },
  { key: 'returns_exchanges', label: 'Returns & Exchanges' },
  { key: 'daily_closing', label: 'Daily Closing', isSalesOrFinance: true },
  { key: 'reports', label: 'Reports', isSalesOrFinance: true },
  { key: 'analytics', label: 'Analytics', isSalesOrFinance: true },
  { key: 'admin_management', label: 'Admin Management' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'audit_logs', label: 'Audit Logs' },
  { key: 'company_settings', label: 'Company Settings' },
  { key: 'subscription', label: 'Subscription' },
];
