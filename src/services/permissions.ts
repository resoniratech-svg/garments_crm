import {
  DataScope,
  DelegationCeiling,
  ModuleKey,
  ModulePermissionGrant,
  PermissionAction,
  PermissionProfile,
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

  // Platform vs Tenant boundary
  const isPlatformModule = module.startsWith('platform_');
  if (user.environment === 'platform' && !isPlatformModule) return false;
  if (user.environment === 'tenant' && isPlatformModule) return false;

  // Tenant subscription feature check
  if (user.environment === 'tenant' && tenant) {
    if (!tenant.enabledModules.includes(module as TenantModuleKey)) {
      return false;
    }
  }

  // Company Super Admin has full access to enabled tenant modules
  if (user.roleCategory === 'company_super_admin' && !isPlatformModule) {
    return true;
  }

  // Platform Super Admin has full access to platform modules
  if (user.roleCategory === 'platform_super_admin' && isPlatformModule) {
    return true;
  }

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
  if (user.roleCategory === 'platform_super_admin') return false; // Platform admin does not see tenant sensitive business figures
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

/**
 * Checks whether an admin's delegation ceiling permits granting a given module/action/scope.
 */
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
      return false; // Cannot create/modify peers or Super Admin unless explicitly delegated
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

export const FULL_SENSITIVE_FIELDS: Record<SensitiveField, boolean> = {
  costPrice: true,
  margins: true,
  profit: true,
  revenue: true,
  paymentReports: true,
  financialExports: true,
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

export const FULL_CAPABILITIES: Record<SpecialCapability, boolean> = {
  createEmployees: true,
  deactivateEmployees: true,
  assignRoles: true,
  delegatePermissions: true,
  assignReportingManagers: true,
  createAssignTasks: true,
  monitorActivity: true,
  viewAttendanceVisits: true,
  approveTransactions: true,
  viewSalesReports: true,
  viewFinancialInfo: true,
  manageCompanySettings: true,
};

export function buildEmptyProfile(): PermissionProfile {
  return {
    modules: {},
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

export const DATA_SCOPE_ORDER: DataScope[] = [
  'own',
  'assigned',
  'direct_reports',
  'store',
  'warehouse',
  'branch',
  'company',
];

export const DATA_SCOPE_LABELS: Record<DataScope, string> = {
  own: 'Own Records',
  assigned: 'Assigned',
  direct_reports: 'Direct Reports',
  store: 'Selected Store',
  warehouse: 'Selected Warehouse',
  branch: 'Selected Branch',
  company: 'Entire Company',
};

export const PERMISSION_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'manage',
];

export const SENSITIVE_FIELD_META: Array<{
  key: SensitiveField;
  label: string;
  description: string;
}> = [
  { key: 'costPrice', label: 'Cost Price', description: 'Unit purchase & landed cost figures' },
  { key: 'margins', label: 'Margins', description: 'Gross & product margin percentages' },
  { key: 'profit', label: 'Profit Figures', description: 'Net & operating profit metrics' },
  { key: 'revenue', label: 'Revenue & Sales Totals', description: 'Sales KPIs, trend charts & totals' },
  { key: 'paymentReports', label: 'Payment Reports', description: 'Receivables, collections & ledger summaries' },
  { key: 'financialExports', label: 'Financial Exports', description: 'CSV/PDF export of financial statements' },
];

export const SPECIAL_CAPABILITY_META: Array<{
  key: SpecialCapability;
  label: string;
  group: 'Workforce' | 'Delegation' | 'Operations' | 'Reporting & Settings';
}> = [
  { key: 'createEmployees', label: 'Create & Edit Employees', group: 'Workforce' },
  { key: 'deactivateEmployees', label: 'Activate / Deactivate Employees', group: 'Workforce' },
  { key: 'assignReportingManagers', label: 'Assign Reporting Managers', group: 'Workforce' },
  { key: 'assignRoles', label: 'Assign Roles to Staff', group: 'Delegation' },
  { key: 'delegatePermissions', label: 'Delegate Permissions (within Ceiling)', group: 'Delegation' },
  { key: 'createAssignTasks', label: 'Create & Assign Tasks', group: 'Operations' },
  { key: 'monitorActivity', label: 'Monitor Employee Work & Activity', group: 'Operations' },
  { key: 'viewAttendanceVisits', label: 'View Attendance & Field Visits', group: 'Operations' },
  { key: 'approveTransactions', label: 'Approve Quotes, Orders & Adjustments', group: 'Operations' },
  { key: 'viewSalesReports', label: 'View Sales Reports & Charts', group: 'Reporting & Settings' },
  { key: 'viewFinancialInfo', label: 'View Financial Summaries', group: 'Reporting & Settings' },
  { key: 'manageCompanySettings', label: 'Manage Company Settings (Reserved)', group: 'Reporting & Settings' },
];

export const PERMISSION_MATRIX_MODULES: Array<{
  key: TenantModuleKey;
  label: string;
  group: string;
  isSalesOrFinance?: boolean;
  superAdminReserved?: boolean;
}> = [
  { key: 'dashboard', label: 'Dashboard', group: 'Overview' },
  { key: 'employees', label: 'Employees', group: 'Organization' },
  { key: 'roles_permissions', label: 'Roles & Permissions', group: 'Organization' },
  { key: 'branches', label: 'Branches', group: 'Organization' },
  { key: 'stores', label: 'Stores', group: 'Organization' },
  { key: 'warehouses', label: 'Warehouses', group: 'Organization' },
  { key: 'leads', label: 'Leads', group: 'CRM & Activities' },
  { key: 'customers', label: 'Customers', group: 'CRM & Activities' },
  { key: 'calls', label: 'Calls', group: 'CRM & Activities' },
  { key: 'attendance', label: 'Attendance', group: 'CRM & Activities' },
  { key: 'leaves', label: 'Leave Management', group: 'CRM & Activities' },
  { key: 'visits', label: 'Visits', group: 'CRM & Activities' },
  { key: 'tasks', label: 'Tasks', group: 'CRM & Activities' },
  { key: 'calendar', label: 'Calendar', group: 'CRM & Activities' },
  { key: 'product_catalogue', label: 'Product Catalogue', group: 'Products & Inventory' },
  { key: 'categories', label: 'Categories', group: 'Products & Inventory' },
  { key: 'inventory', label: 'Inventory', group: 'Products & Inventory' },
  { key: 'stock_movements', label: 'Stock Movements', group: 'Products & Inventory' },
  { key: 'transfers', label: 'Transfers', group: 'Products & Inventory' },
  { key: 'qr_barcode', label: 'QR / Barcode', group: 'Products & Inventory' },
  { key: 'sales_targets', label: 'Sales Targets', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'quotations', label: 'Quotations', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'sales_orders', label: 'Sales Orders', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'dispatch', label: 'Dispatch', group: 'Sales Management' },
  { key: 'invoices', label: 'Invoices', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'payments', label: 'Payments', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'customer_ledger', label: 'Customer Ledger', group: 'Sales Management', isSalesOrFinance: true },
  { key: 'pos_billing', label: 'POS / Billing', group: 'Store Operations', isSalesOrFinance: true },
  { key: 'sales_history', label: 'Sales History', group: 'Store Operations', isSalesOrFinance: true },
  { key: 'returns_exchanges', label: 'Returns & Exchanges', group: 'Store Operations' },
  { key: 'daily_closing', label: 'Daily Closing', group: 'Store Operations', isSalesOrFinance: true },
  { key: 'reports', label: 'Reports', group: 'Insights', isSalesOrFinance: true },
  { key: 'analytics', label: 'Analytics', group: 'Insights', isSalesOrFinance: true },
  { key: 'admin_management', label: 'Admin Management', group: 'Administration', superAdminReserved: true },
  { key: 'notifications', label: 'Notifications', group: 'Administration' },
  { key: 'audit_logs', label: 'Audit Logs', group: 'Administration' },
  { key: 'company_settings', label: 'Company Settings', group: 'Administration', superAdminReserved: true },
  { key: 'subscription', label: 'Subscription', group: 'Administration', superAdminReserved: true },
];

export function maxScopeForCeiling(
  ceiling: DelegationCeiling | undefined,
  module: ModuleKey
): DataScope | null {
  if (!ceiling) return 'company';
  return ceiling.maxModules[module]?.scope ?? null;
}

export function isSensitiveFieldWithinCeiling(
  ceiling: DelegationCeiling | undefined,
  field: SensitiveField
): boolean {
  if (!ceiling) return true;
  return Boolean(ceiling.delegatableSensitiveFields[field]);
}

export function isCapabilityWithinCeiling(
  ceiling: DelegationCeiling | undefined,
  capability: SpecialCapability
): boolean {
  if (!ceiling) return true;
  return Boolean(ceiling.delegatableCapabilities[capability]);
}

/**
 * Deterministically clamps any PermissionProfile so it never exceeds
 * the actor's DelegationCeiling (and actor's own granted permissions).
 */
export function clampProfileToCeiling(
  profile: PermissionProfile,
  ceiling: DelegationCeiling | undefined,
  actorProfile?: PermissionProfile
): PermissionProfile {
  if (!ceiling) return profile;

  const clampedModules: Partial<Record<ModuleKey, ModulePermissionGrant>> = {};
  (Object.keys(profile.modules) as ModuleKey[]).forEach((mod) => {
    const requested = profile.modules[mod];
    const ceilGrant = ceiling.maxModules[mod];
    const actorGrant = actorProfile ? actorProfile.modules[mod] : ceilGrant;
    if (!requested || !ceilGrant || !actorGrant) return;

    const effectiveMaxScope =
      SCOPE_RANK[ceilGrant.scope] <= SCOPE_RANK[actorGrant.scope]
        ? ceilGrant.scope
        : actorGrant.scope;

    const allowedActions = requested.actions.filter((act) => {
      const inCeil = ceilGrant.actions.includes('manage') || ceilGrant.actions.includes(act);
      const inActor = actorGrant.actions.includes('manage') || actorGrant.actions.includes(act);
      return inCeil && inActor;
    });

    if (allowedActions.length > 0) {
      const clampedScope =
        SCOPE_RANK[requested.scope] <= SCOPE_RANK[effectiveMaxScope]
          ? requested.scope
          : effectiveMaxScope;
      clampedModules[mod] = {
        actions: allowedActions,
        scope: clampedScope,
      };
    }
  });

  const clampedSensitive = { ...EMPTY_SENSITIVE_FIELDS };
  (Object.keys(clampedSensitive) as SensitiveField[]).forEach((f) => {
    clampedSensitive[f] =
      Boolean(profile.sensitiveFields[f]) &&
      Boolean(ceiling.delegatableSensitiveFields[f]) &&
      (actorProfile ? Boolean(actorProfile.sensitiveFields[f]) : true);
  });

  const clampedCaps = { ...EMPTY_CAPABILITIES };
  (Object.keys(clampedCaps) as SpecialCapability[]).forEach((c) => {
    clampedCaps[c] =
      Boolean(profile.specialCapabilities[c]) &&
      Boolean(ceiling.delegatableCapabilities[c]) &&
      (actorProfile ? Boolean(actorProfile.specialCapabilities[c]) : true);
  });

  return {
    modules: clampedModules,
    sensitiveFields: clampedSensitive,
    specialCapabilities: clampedCaps,
  };
}

/**
 * Consistent scope filter used across CRM, Tasks, Attendance, Visits, and Calls.
 * Supports direct reports (people who report to the current user).
 */
export function filterByDataScope<
  T extends { employeeId?: string; assigneeId?: string; assignedEmployeeId?: string; branchId?: string }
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
      const owner = r.employeeId ?? r.assigneeId ?? r.assignedEmployeeId;
      if (owner && allowedOwners.has(owner)) return true;
      if (!owner && user.branchId && r.branchId === user.branchId) return true;
      return directReportIds.length === 0 && (!r.branchId || r.branchId === user.branchId);
    });
  }
  // 'own' or 'assigned'
  return records.filter((r) => {
    const owner = r.employeeId ?? r.assigneeId ?? r.assignedEmployeeId;
    return !owner || owner === user.id;
  });
}

