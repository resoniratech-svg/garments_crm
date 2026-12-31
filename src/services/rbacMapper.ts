import {
  DataScope,
  DelegationCeiling,
  EmployeeRecord,
  ModulePermissionGrant,
  OrgStore,
  OrgWarehouse,
  PermissionAction,
  PermissionProfile,
  RoleCategory,
  RoleTemplate,
  SensitiveField,
  SpecialCapability,
  TeamRecord,
  TenantBranch,
  TenantModuleKey,
} from '@/types/erp';
import {
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
  FULL_CAPABILITIES,
  FULL_SENSITIVE_FIELDS,
} from '@/services/permissions';

export interface BackendRolePayload {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystemRole: boolean;
  status: string;
  permissions: string[];
  fieldPermissions: Array<{
    module: string;
    fieldCode: string;
    canView: boolean;
    canEdit: boolean;
  }>;
}

export interface BackendUserPayload {
  id: string;
  tenantId: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  name: string;
  avatarInitials: string;
  username: string;
  email: string;
  phone: string | null;
  designation: string | null;
  branchId: string | null;
  branchName: string | null;
  storeId: string | null;
  storeName: string | null;
  authorizedStoreIds?: string[];
  authorizedWorkingModes?: Array<'FIELD' | 'IN_HOUSE'>;
  defaultWorkingMode?: 'FIELD' | 'IN_HOUSE' | null;
  reportingManagerId: string | null;
  reportingManagerName: string | null;
  employmentType: string | null;
  roleId: string | null;
  roleCode: string | null;
  roleLabel: string | null;
  roles: Array<{ id: string; code: string; name: string }>;
  assignedRoles: string[];
  status: string;
  invitationStatus: 'Accepted' | 'Pending Invite' | 'Expired' | 'Not Sent';
  dataScopes: Array<{
    module: string;
    scopeType: string;
    scopeReferenceId?: string | null;
  }>;
  permissionOverrides?: Array<{
    permissionCode: string;
    effect: 'GRANT' | 'DENY';
    reason?: string | null;
    expiresAt?: string | null;
  }>;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BackendTeamPayload {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  leadId: string | null;
  leadName: string | null;
  branchId: string | null;
  branchName: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  createdByUserId: string;
  memberIds: string[];
  createdAt: string;
}

export interface BackendBranchPayload {
  id: string;
  branchCode: string;
  code: string;
  branchName: string;
  name: string;
  branchType: string;
  managerId: string | null;
  managerName: string | null;
  email: string | null;
  phone: string | null;
  taxRegistrationNumber: string | null;
  gstin: string | null;
  addressLine: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  isHeadOffice: boolean;
  employeeCount: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface BackendStorePayload {
  id: string;
  branchId: string;
  branchName: string;
  storeCode: string;
  code: string;
  storeName: string;
  name: string;
  storeType: string;
  managerId: string | null;
  managerName: string | null;
  workingHours: string | null;
  email: string | null;
  phone: string | null;
  addressLine: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  staffCount: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface BackendWarehousePayload {
  id: string;
  branchId: string | null;
  branchName: string | null;
  warehouseCode: string;
  code: string;
  warehouseName: string;
  name: string;
  warehouseType: string;
  supervisorId: string | null;
  supervisorName: string | null;
  zonesCount: number;
  utilizationPct: number;
  email: string | null;
  phone: string | null;
  addressLine: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export const ROLE_CODE_TO_CATEGORY: Record<string, RoleCategory> = {
  COMPANY_SUPER_ADMIN: 'company_super_admin',
  COMPANY_ADMIN: 'company_admin',
  SALES_MANAGER: 'sales_manager',
  FIELD_SALES_MANAGER: 'field_sales_manager',
  STORE_MANAGER: 'store_manager',
  SALES_EXECUTIVE: 'field_sales_executive',
  FIELD_EXECUTIVE: 'field_sales_executive',
  FIELD_SALES_EXECUTIVE: 'field_sales_executive',
  STORE_EXECUTIVE: 'store_sales_executive',
  STORE_SALES_EXECUTIVE: 'store_sales_executive',
  INVENTORY_MANAGER: 'inventory_manager',
  INVENTORY_STAFF: 'inventory_staff',
  BILLING_STAFF: 'billing_staff',
  ACCOUNTANT: 'accounts_manager',
  ACCOUNTS_MANAGER: 'accounts_manager',
  EMPLOYEE: 'field_sales_executive',
};

export const CATEGORY_TO_ROLE_CODE: Record<RoleCategory, string> = {
  platform_super_admin: 'COMPANY_SUPER_ADMIN',
  company_super_admin: 'COMPANY_SUPER_ADMIN',
  company_admin: 'COMPANY_ADMIN',
  sales_manager: 'SALES_MANAGER',
  field_sales_manager: 'SALES_MANAGER',
  store_manager: 'SALES_MANAGER',
  field_sales_executive: 'SALES_EXECUTIVE',
  store_sales_executive: 'STORE_EXECUTIVE',
  inventory_manager: 'INVENTORY_MANAGER',
  inventory_staff: 'INVENTORY_MANAGER',
  billing_staff: 'ACCOUNTANT',
  accounts_manager: 'ACCOUNTANT',
  custom: 'EMPLOYEE',
};

const BACKEND_ACTION_TO_FRONTEND: Record<string, PermissionAction> = {
  read: 'view',
  create: 'create',
  update: 'edit',
  delete: 'delete',
  approve: 'approve',
  export: 'export',
  assign_role: 'manage',
  assign_scope: 'manage',
  assign: 'edit',
  daily_closing: 'create',
};

const BACKEND_MODULE_TO_FRONTEND: Record<string, TenantModuleKey[]> = {
  tenant: ['company_settings', 'subscription'],
  branding: ['company_settings'],
  users: ['employees'],
  roles: ['roles_permissions'],
  org: ['branches', 'stores', 'warehouses'],
  leads: ['leads'],
  customers: ['customers'],
  customer_ledger: ['customer_ledger'],
  calls: ['calls'],
  calendar: ['calendar'],
  tasks: ['tasks'],
  attendance: ['attendance'],
  visits: ['visits'],
  leaves: ['leaves'],
  catalog: ['product_catalogue', 'categories', 'qr_barcode'],
  inventory: ['inventory', 'stock_movements', 'transfers'],
  targets: ['sales_targets'],
  sales: ['quotations', 'sales_orders', 'dispatch'],
  quotations: ['quotations'],
  sales_orders: ['sales_orders'],
  dispatches: ['dispatch'],
  invoices: ['invoices'],
  payments: ['payments'],
  billing: ['invoices', 'payments', 'returns_exchanges'],
  returns: ['returns_exchanges'],
  reports: ['reports'],
  analytics: ['analytics'],
  audit: ['audit_logs'],
  notifications: ['notifications'],
};

const GRANULAR_PERM_GRANTS: Record<
  string,
  Array<{ module: TenantModuleKey; actions: PermissionAction[] }>
> = {
  'quotations:read': [{ module: 'quotations', actions: ['view'] }],
  'quotations:create': [{ module: 'quotations', actions: ['create'] }],
  'quotations:update': [{ module: 'quotations', actions: ['edit'] }],
  'sales_orders:read': [{ module: 'sales_orders', actions: ['view'] }],
  'sales_orders:create': [{ module: 'sales_orders', actions: ['create'] }],
  'sales_orders:update': [{ module: 'sales_orders', actions: ['edit'] }],
  'dispatches:read': [{ module: 'dispatch', actions: ['view'] }],
  'invoices:read': [{ module: 'invoices', actions: ['view'] }],
  'invoices:create': [{ module: 'invoices', actions: ['create'] }],
  'payments:read': [{ module: 'payments', actions: ['view'] }],
  'payments:create': [{ module: 'payments', actions: ['create'] }],
  'returns:read': [{ module: 'returns_exchanges', actions: ['view'] }],
  'returns:create': [{ module: 'returns_exchanges', actions: ['view', 'create'] }],
  'returns:update': [{ module: 'returns_exchanges', actions: ['edit'] }],
  'returns:approve': [{ module: 'returns_exchanges', actions: ['approve'] }],
  'pos:create': [{ module: 'pos_billing', actions: ['view', 'create'] }],
  'pos:read': [{ module: 'sales_history', actions: ['view'] }],
  'pos:daily_closing': [{ module: 'daily_closing', actions: ['view', 'create'] }],
};

const FRONTEND_TO_BACKEND_MODULE: Record<TenantModuleKey, string[]> = {
  dashboard: [],
  company_settings: ['tenant', 'branding'],
  admin_management: ['tenant'],
  employees: ['users'],
  roles_permissions: ['roles'],
  branches: ['org'],
  stores: ['org'],
  warehouses: ['org'],
  leads: ['leads'],
  customers: ['customers'],
  calls: ['calls'],
  attendance: ['attendance'],
  leaves: ['leaves'],
  visits: ['visits'],
  tasks: ['tasks'],
  calendar: ['calendar'],
  notifications: ['notifications'],
  sales_targets: ['targets'],
  categories: ['catalog'],
  product_catalogue: ['catalog'],
  qr_barcode: ['catalog'],
  inventory: ['inventory'],
  stock_movements: ['inventory'],
  transfers: ['inventory'],
  quotations: ['sales'],
  sales_orders: ['sales'],
  dispatch: ['sales'],
  invoices: ['billing'],
  payments: ['billing'],
  customer_ledger: ['customer_ledger'],
  pos_billing: ['pos'],
  sales_history: ['pos'],
  returns_exchanges: ['billing'],
  daily_closing: ['pos'],
  reports: ['reports'],
  analytics: ['analytics'],
  audit_logs: ['audit'],
  subscription: ['tenant'],
};

const FRONTEND_TO_BACKEND_ACTION: Record<PermissionAction, string[]> = {
  view: ['read'],
  create: ['create', 'daily_closing'],
  edit: ['update', 'assign'],
  delete: ['delete'],
  approve: ['approve'],
  export: ['export'],
  manage: ['assign_role', 'assign_scope'],
};

export function mapBackendScopeToFrontend(scopeType?: string): DataScope {
  switch ((scopeType ?? 'OWN').toUpperCase()) {
    case 'COMPANY':
      return 'company';
    case 'BRANCH':
      return 'branch';
    case 'WAREHOUSE':
      return 'warehouse';
    case 'STORE':
      return 'store';
    case 'DIRECT_REPORTS':
      return 'direct_reports';
    case 'ASSIGNED':
      return 'assigned';
    default:
      return 'own';
  }
}

export function mapFrontendScopeToBackend(
  scope: DataScope
): 'OWN' | 'ASSIGNED' | 'BRANCH' | 'STORE' | 'WAREHOUSE' | 'COMPANY' {
  switch (scope) {
    case 'company':
      return 'COMPANY';
    case 'branch':
      return 'BRANCH';
    case 'warehouse':
      return 'WAREHOUSE';
    case 'store':
      return 'STORE';
    case 'assigned':
      return 'ASSIGNED';
    default:
      return 'OWN';
  }
}

export function buildProfileFromBackendPermissions(params: {
  permissions: string[];
  fieldPermissions?: Array<{ module: string; fieldCode: string; canView: boolean; canEdit: boolean }>;
  dataScopes?: Array<{ module: string; scopeType: string; scopeReferenceId?: string | null }>;
  roleCode?: string | null;
}): PermissionProfile {
  const roleCategory: RoleCategory = params.roleCode
    ? ROLE_CODE_TO_CATEGORY[params.roleCode] ?? 'custom'
    : 'custom';
  const isSuperAdmin = roleCategory === 'company_super_admin';

  const scopeByBackendMod = new Map<string, DataScope>();
  let wildcardScope: DataScope | null = null;
  for (const s of params.dataScopes ?? []) {
    const mapped = mapBackendScopeToFrontend(s.scopeType);
    if (s.module === '*') wildcardScope = mapped;
    else scopeByBackendMod.set(s.module, mapped);
  }

  const defaultScope: DataScope = isSuperAdmin
    ? 'company'
    : wildcardScope ??
      (params.roleCode === 'SALES_MANAGER' || params.roleCode === 'INVENTORY_MANAGER'
        ? 'branch'
        : 'own');

  const modules: Partial<Record<TenantModuleKey, ModulePermissionGrant>> = {
    dashboard: { actions: ['view'], scope: defaultScope },
  };

  for (const permCode of params.permissions) {
    const [backendMod, backendAction] = permCode.split(':');
    // tenant:read and branding:read grant baseline workspace metadata only, not admin screens.
    if ((backendMod === 'tenant' || backendMod === 'branding') && backendAction === 'read') {
      continue;
    }

    const modScope = scopeByBackendMod.get(backendMod) ?? defaultScope;
    const granularGrants = GRANULAR_PERM_GRANTS[permCode];
    if (granularGrants) {
      for (const g of granularGrants) {
        const existing = modules[g.module];
        if (!existing) {
          modules[g.module] = { actions: [...g.actions], scope: modScope };
        } else {
          const merged = new Set([...existing.actions, ...g.actions]);
          existing.actions = Array.from(merged);
        }
      }
      continue;
    }

    const feAction = BACKEND_ACTION_TO_FRONTEND[backendAction];
    const feMods = BACKEND_MODULE_TO_FRONTEND[backendMod];
    if (!feAction || !feMods) continue;

    for (const feMod of feMods) {
      const existing = modules[feMod];
      if (!existing) {
        modules[feMod] = { actions: [feAction], scope: modScope };
      } else if (!existing.actions.includes(feAction)) {
        existing.actions = [...existing.actions, feAction];
      }
    }
  }

  const sensitiveFields: Record<SensitiveField, boolean> = isSuperAdmin
    ? { ...FULL_SENSITIVE_FIELDS }
    : { ...EMPTY_SENSITIVE_FIELDS };

  if (!isSuperAdmin) {
    for (const fp of params.fieldPermissions ?? []) {
      if (!fp.canView) continue;
      if (fp.fieldCode === 'costPrice' || fp.fieldCode === 'purchasePrice' || fp.fieldCode === 'unitCost') {
        sensitiveFields.costPrice = true;
      } else if (fp.fieldCode === 'margins' || fp.fieldCode === 'margin' || fp.fieldCode === 'profitMargin') {
        sensitiveFields.margins = true;
      } else if (fp.fieldCode === 'profit') {
        sensitiveFields.profit = true;
      } else if (fp.fieldCode === 'revenue') {
        sensitiveFields.revenue = true;
      } else if (fp.fieldCode === 'paymentReports') {
        sensitiveFields.paymentReports = true;
      } else if (fp.fieldCode === 'financialExports') {
        sensitiveFields.financialExports = true;
      }
    }
    if (modules.reports || modules.sales_targets) sensitiveFields.revenue = true;
    if (modules.invoices || modules.payments) sensitiveFields.paymentReports = true;
  }

  const permSet = new Set(params.permissions);
  const specialCapabilities: Record<SpecialCapability, boolean> = isSuperAdmin
    ? { ...FULL_CAPABILITIES }
    : {
        createEmployees: permSet.has('users:create'),
        deactivateEmployees: permSet.has('users:update'),
        assignRoles: permSet.has('users:assign_role'),
        delegatePermissions: permSet.has('roles:update') || permSet.has('users:assign_role'),
        assignReportingManagers: permSet.has('users:update'),
        createAssignTasks: permSet.has('tasks:create'),
        monitorActivity:
          permSet.has('tasks:approve') ||
          permSet.has('attendance:approve') ||
          permSet.has('visits:approve'),
        viewAttendanceVisits: permSet.has('attendance:read') || permSet.has('visits:read'),
        approveTransactions:
          permSet.has('sales:approve') ||
          permSet.has('inventory:approve') ||
          permSet.has('billing:approve') ||
          permSet.has('returns:approve'),
        viewSalesReports: permSet.has('reports:read'),
        viewFinancialInfo: permSet.has('customer_ledger:read') || permSet.has('billing:read'),
        manageCompanySettings: permSet.has('tenant:update') || permSet.has('branding:update'),
      };

  return { modules, sensitiveFields, specialCapabilities };
}

export function profileToBackendPermissions(
  profile: PermissionProfile,
  availablePermissionCodes?: Set<string>
): {
  permissions: string[];
  fieldPermissions: Array<{ module: string; fieldCode: string; canView: boolean; canEdit: boolean }>;
} {
  const codes = new Set<string>();

  for (const [feModKey, grant] of Object.entries(profile.modules) as Array<
    [TenantModuleKey, ModulePermissionGrant | undefined]
  >) {
    if (!grant || grant.actions.length === 0) continue;

    if (feModKey === 'pos_billing') {
      if (grant.actions.includes('view') || grant.actions.includes('create') || grant.actions.includes('manage')) {
        if (!availablePermissionCodes || availablePermissionCodes.has('pos:create')) codes.add('pos:create');
      }
      continue;
    }
    if (feModKey === 'sales_history') {
      if (!availablePermissionCodes || availablePermissionCodes.has('pos:read')) codes.add('pos:read');
      continue;
    }
    if (feModKey === 'daily_closing') {
      if (!availablePermissionCodes || availablePermissionCodes.has('pos:daily_closing')) codes.add('pos:daily_closing');
      continue;
    }
    if (feModKey === 'quotations' && !profile.modules.dispatch && !grant.actions.includes('approve')) {
      if (!availablePermissionCodes || availablePermissionCodes.has('quotations:read')) {
        if (grant.actions.includes('view')) codes.add('quotations:read');
        if (grant.actions.includes('create')) codes.add('quotations:create');
        if (grant.actions.includes('edit')) codes.add('quotations:update');
        continue;
      }
    }
    if (feModKey === 'sales_orders' && !profile.modules.dispatch && !grant.actions.includes('approve')) {
      if (!availablePermissionCodes || availablePermissionCodes.has('sales_orders:read')) {
        if (grant.actions.includes('view')) codes.add('sales_orders:read');
        if (grant.actions.includes('create') && (!availablePermissionCodes || availablePermissionCodes.has('sales_orders:create'))) {
          codes.add('sales_orders:create');
        }
        if (grant.actions.includes('edit') && (!availablePermissionCodes || availablePermissionCodes.has('sales_orders:update'))) {
          codes.add('sales_orders:update');
        }
        continue;
      }
    }
    if (feModKey === 'invoices' && !grant.actions.includes('approve')) {
      if (!availablePermissionCodes || availablePermissionCodes.has('invoices:read')) {
        if (grant.actions.includes('view')) codes.add('invoices:read');
        if (grant.actions.includes('create') && (!availablePermissionCodes || availablePermissionCodes.has('invoices:create'))) {
          codes.add('invoices:create');
        }
        continue;
      }
    }
    if (feModKey === 'payments' && !grant.actions.includes('approve') && !grant.actions.includes('edit')) {
      if (!availablePermissionCodes || availablePermissionCodes.has('payments:read')) {
        if (grant.actions.includes('view')) codes.add('payments:read');
        if (grant.actions.includes('create') && (!availablePermissionCodes || availablePermissionCodes.has('payments:create'))) {
          codes.add('payments:create');
        }
        continue;
      }
    }
    if (feModKey === 'returns_exchanges') {
      const hasFullBilling = Boolean(profile.modules.invoices && profile.modules.payments);
      if (!hasFullBilling && (!availablePermissionCodes || availablePermissionCodes.has('returns:read'))) {
        if (grant.actions.includes('view')) codes.add('returns:read');
        if (grant.actions.includes('create') && (!availablePermissionCodes || availablePermissionCodes.has('returns:create'))) {
          codes.add('returns:create');
        }
        if (grant.actions.includes('edit')) codes.add('returns:update');
        if (grant.actions.includes('approve')) codes.add('returns:approve');
        continue;
      }
    }

    const backendMods = FRONTEND_TO_BACKEND_MODULE[feModKey] ?? [];
    for (const backendMod of backendMods) {
      for (const action of grant.actions) {
        const mappedActions = FRONTEND_TO_BACKEND_ACTION[action] ?? [];
        for (const ba of mappedActions) {
          const candidate = `${backendMod}:${ba}`;
          if (!availablePermissionCodes || availablePermissionCodes.has(candidate)) {
            codes.add(candidate);
          }
        }
      }
    }
  }

  if (profile.specialCapabilities.createEmployees) codes.add('users:create');
  if (profile.specialCapabilities.deactivateEmployees || profile.specialCapabilities.assignReportingManagers) {
    codes.add('users:read');
    codes.add('users:update');
  }
  if (profile.specialCapabilities.assignRoles) codes.add('users:assign_role');
  if (profile.specialCapabilities.delegatePermissions) {
    codes.add('roles:read');
    codes.add('roles:update');
    codes.add('users:assign_role');
  }
  if (profile.specialCapabilities.createAssignTasks) codes.add('tasks:create');
  if (profile.specialCapabilities.viewAttendanceVisits) {
    codes.add('attendance:read');
    codes.add('visits:read');
  }
  if (profile.specialCapabilities.viewSalesReports) codes.add('reports:read');

  const validCodes = availablePermissionCodes
    ? Array.from(codes).filter((c) => availablePermissionCodes.has(c))
    : Array.from(codes);

  const fieldPermissions = [
    {
      module: 'catalog',
      fieldCode: 'purchasePrice',
      canView: Boolean(profile.sensitiveFields.costPrice),
      canEdit: Boolean(profile.sensitiveFields.costPrice),
    },
    {
      module: 'inventory',
      fieldCode: 'unitCost',
      canView: Boolean(profile.sensitiveFields.costPrice),
      canEdit: Boolean(profile.sensitiveFields.costPrice),
    },
    {
      module: 'sales',
      fieldCode: 'profitMargin',
      canView: Boolean(profile.sensitiveFields.margins || profile.sensitiveFields.profit),
      canEdit: Boolean(profile.sensitiveFields.profit),
    },
  ];

  return { permissions: validCodes, fieldPermissions };
}

export function computeUserPermissionOverrides(params: {
  baseRolePermissions: string[];
  targetProfile: PermissionProfile;
  availablePermissionCodes: Set<string>;
}): Array<{ permissionCode: string; effect: 'GRANT' | 'DENY' }> {
  const { permissions: desiredCodes } = profileToBackendPermissions(
    params.targetProfile,
    params.availablePermissionCodes
  );
  const desiredSet = new Set(desiredCodes);
  const baseSet = new Set(params.baseRolePermissions);
  const overrides: Array<{ permissionCode: string; effect: 'GRANT' | 'DENY' }> = [];

  for (const code of desiredSet) {
    if (!baseSet.has(code)) {
      overrides.push({ permissionCode: code, effect: 'GRANT' });
    }
  }
  for (const code of baseSet) {
    if (!desiredSet.has(code) && params.availablePermissionCodes.has(code)) {
      overrides.push({ permissionCode: code, effect: 'DENY' });
    }
  }
  return overrides;
}

export function backendRoleToRoleTemplate(role: BackendRolePayload): RoleTemplate {
  const category: RoleCategory = role.isSystemRole
    ? ROLE_CODE_TO_CATEGORY[role.code] ?? 'custom'
    : 'custom';
  return {
    id: role.id,
    name: role.name,
    category,
    description: role.description ?? '',
    isSystemTemplate: role.isSystemRole,
    createdBy: role.isSystemRole ? 'Resonira System' : 'Company Admin',
    profile: buildProfileFromBackendPermissions({
      permissions: role.permissions,
      fieldPermissions: role.fieldPermissions,
      roleCode: role.code,
    }),
  };
}

export function to10DigitPhone(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  const withoutPrefix = trimmed.startsWith('+91') ? trimmed.slice(3) : trimmed;
  return withoutPrefix.replace(/\D/g, '');
}

export function formatPhoneWithPrefix(raw?: string | null): string {
  const digits = to10DigitPhone(raw);
  return digits ? `+91 ${digits}` : '+91 ';
}

export function backendUserToEmployeeRecord(
  u: BackendUserPayload,
  rolesByIdOrCode?: Map<string, BackendRolePayload>
): EmployeeRecord {
  const primaryRoleCode = u.roleCode ?? u.roles[0]?.code ?? 'EMPLOYEE';
  const roleCategory: RoleCategory = ROLE_CODE_TO_CATEGORY[primaryRoleCode] ?? 'custom';
  const matchedRole =
    (u.roleId ? rolesByIdOrCode?.get(u.roleId) : undefined) ??
    rolesByIdOrCode?.get(primaryRoleCode);

  const effectivePermSet = new Set<string>(matchedRole?.permissions ?? []);
  for (const ov of u.permissionOverrides ?? []) {
    if (ov.effect === 'GRANT') effectivePermSet.add(ov.permissionCode);
    else if (ov.effect === 'DENY') effectivePermSet.delete(ov.permissionCode);
  }

  const profile = buildProfileFromBackendPermissions({
    permissions: Array.from(effectivePermSet),
    fieldPermissions: matchedRole?.fieldPermissions ?? [],
    dataScopes: u.dataScopes,
    roleCode: primaryRoleCode,
  });

  const empStatusLabel: EmployeeRecord['employmentStatus'] =
    u.employmentType === 'CONTRACT'
      ? 'Contract'
      : u.employmentType === 'INTERN' || u.employmentType === 'PART_TIME'
      ? 'Probation'
      : 'Permanent';

  return {
    id: u.id,
    tenantId: u.tenantId,
    environment: 'tenant',
    employeeCode: u.employeeCode ?? '',
    name: u.fullName || u.name,
    email: u.email,
    username: u.username,
    avatarInitials: u.avatarInitials || 'US',
    phone: formatPhoneWithPrefix(u.phone),
    address: '',
    branchId: u.branchId ?? undefined,
    branchName: u.branchName ?? undefined,
    storeId: u.storeId ?? u.authorizedStoreIds?.[0] ?? undefined,
    storeName: u.storeName ?? undefined,
    authorizedWorkingModes:
      u.authorizedWorkingModes && u.authorizedWorkingModes.length > 0
        ? u.authorizedWorkingModes
        : roleCategory === 'store_sales_executive'
          ? ['IN_HOUSE']
          : roleCategory === 'field_sales_executive'
            ? ['FIELD']
            : undefined,
    defaultWorkingMode: u.defaultWorkingMode ?? undefined,
    authorizedStoreIds: u.authorizedStoreIds ?? (u.storeId ? [u.storeId] : undefined),
    defaultStoreId: u.storeId ?? u.authorizedStoreIds?.[0] ?? undefined,
    designation: u.designation ?? u.roleLabel ?? 'Employee',
    reportingManagerId: u.reportingManagerId ?? undefined,
    reportingManagerName: u.reportingManagerName ?? undefined,
    joiningDate: u.createdAt ? u.createdAt.slice(0, 10) : '',
    employmentStatus: empStatusLabel,
    invitationStatus: u.invitationStatus,
    roleCategory,
    roleLabel: u.roleLabel ?? matchedRole?.name ?? primaryRoleCode,
    assignedRoles: u.assignedRoles,
    permissions: profile,
    status: u.status === 'ACTIVE' ? 'active' : 'inactive',
    lastActiveAt: u.lastLoginAt
      ? new Date(u.lastLoginAt).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Never',
  };
}

export function backendTeamToTeamRecord(t: BackendTeamPayload): TeamRecord {
  return {
    id: t.id,
    name: t.name,
    description: t.description ?? undefined,
    leadId: t.leadId ?? undefined,
    leadName: t.leadName ?? undefined,
    memberIds: t.memberIds ?? [],
    branchId: t.branchId ?? undefined,
    createdBy: 'Workspace Admin',
    createdAt: t.createdAt ? t.createdAt.slice(0, 10) : '',
    status: t.status === 'ACTIVE' ? 'Active' : 'Inactive',
  };
}

export function backendBranchToTenantBranch(b: BackendBranchPayload): TenantBranch {
  return {
    id: b.id,
    name: b.branchName ?? b.name,
    code: b.branchCode ?? b.code,
    branchType: b.branchType,
    address: b.addressLine ?? b.address ?? '',
    city: b.city ?? '',
    state: b.state ?? '',
    postalCode: b.postalCode ?? '',
    phone: b.phone ?? '',
    email: b.email ?? '',
    gstin: b.taxRegistrationNumber ?? b.gstin ?? '',
    managerId: b.managerId ?? undefined,
    managerName: b.managerName ?? 'Unassigned',
    employeeCount: b.employeeCount ?? 0,
    revenueMonthly: 0,
    targetMonthly: 0,
    status: b.status === 'ACTIVE' ? 'active' : 'inactive',
  };
}

export function backendStoreToOrgStore(s: BackendStorePayload): OrgStore {
  return {
    id: s.id,
    name: s.storeName ?? s.name,
    code: s.storeCode ?? s.code,
    storeType: s.storeType,
    branchId: s.branchId,
    branchName: s.branchName,
    managerId: s.managerId ?? undefined,
    managerName: s.managerName ?? 'Unassigned',
    status: s.status === 'ACTIVE' ? 'active' : 'inactive',
    workingHours: s.workingHours ?? '09:30 – 21:00',
    address: s.addressLine ?? s.address ?? '',
    city: s.city ?? '',
    state: s.state ?? '',
    postalCode: s.postalCode ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    staffCount: s.staffCount ?? 0,
  };
}

export function backendWarehouseToOrgWarehouse(w: BackendWarehousePayload): OrgWarehouse {
  return {
    id: w.id,
    name: w.warehouseName ?? w.name,
    code: w.warehouseCode ?? w.code,
    warehouseType: w.warehouseType,
    branchId: w.branchId ?? '',
    branchName: w.branchName ?? 'Unassigned',
    supervisorId: w.supervisorId ?? undefined,
    supervisorName: w.supervisorName ?? 'Unassigned',
    status: w.status === 'ACTIVE' ? 'active' : 'inactive',
    zonesCount: w.zonesCount ?? 6,
    utilizationPct: w.utilizationPct ?? 0,
    address: w.addressLine ?? w.address ?? '',
    city: w.city ?? '',
    state: w.state ?? '',
    postalCode: w.postalCode ?? '',
    phone: w.phone ?? '',
    email: w.email ?? '',
  };
}

export function applyDelegationCeilingToAdminEmployee(
  emp: EmployeeRecord,
  ceiling: {
    maxScope: string;
    maxModules?: Record<string, { actions?: string[]; scope?: string }>;
    manageableRoleCodes?: string[];
    allowedBranchIds?: string[];
    delegatableSensitiveFields?: Record<string, boolean>;
    delegatableCapabilities?: Record<string, boolean>;
    note?: string | null;
    isActive?: boolean;
  } | null
): EmployeeRecord {
  if (!ceiling || !ceiling.isActive) return emp;

  const manageableRoleCategories = (ceiling.manageableRoleCodes ?? [])
    .map((c) => ROLE_CODE_TO_CATEGORY[c])
    .filter((c): c is RoleCategory => Boolean(c));

  const delegationCeiling: DelegationCeiling = {
    maxModules: (ceiling.maxModules ?? {}) as DelegationCeiling['maxModules'],
    delegatableSensitiveFields: {
      ...EMPTY_SENSITIVE_FIELDS,
      ...(ceiling.delegatableSensitiveFields ?? {}),
    } as Record<SensitiveField, boolean>,
    delegatableCapabilities: {
      ...EMPTY_CAPABILITIES,
      ...(ceiling.delegatableCapabilities ?? {}),
    } as Record<SpecialCapability, boolean>,
    manageableRoleCategories: Array.from(new Set(manageableRoleCategories)),
    allowedBranchIds:
      ceiling.allowedBranchIds && ceiling.allowedBranchIds.length > 0
        ? ceiling.allowedBranchIds
        : ['*'],
    note: ceiling.note ?? '',
  };

  return { ...emp, delegationCeiling };
}

export const SALES_ASSIGNABLE_ROLE_CODES = new Set([
  'SALES_MANAGER',
  'SALES_EXECUTIVE',
  'FIELD_EXECUTIVE',
  'STORE_EXECUTIVE',
  'STORE_SALES_EXECUTIVE',
]);

export const SALES_EXECUTIVE_ROLE_CODES = new Set([
  'SALES_EXECUTIVE',
  'FIELD_EXECUTIVE',
  'STORE_EXECUTIVE',
  'STORE_SALES_EXECUTIVE',
]);

export const SALES_ASSIGNABLE_ROLE_CATEGORIES = new Set<RoleCategory>([
  'sales_manager',
  'field_sales_executive',
  'store_sales_executive',
]);

export function isSalesAssignableRoleCategory(category?: RoleCategory | null): boolean {
  return Boolean(category && SALES_ASSIGNABLE_ROLE_CATEGORIES.has(category));
}

export function canScheduleCalendarEvents(
  category?: RoleCategory | null,
  hasCalendarCreatePermission?: boolean
): boolean {
  if (!hasCalendarCreatePermission) return false;
  return category !== 'field_sales_executive' && category !== 'store_sales_executive';
}

function mapUsersByRoleCodes(
  users: BackendUserPayload[],
  allowedRoleCodes: Set<string>
): Array<{ id: string; name: string; roleLabel: string }> {
  return users
    .filter((u) => {
      if (u.status !== 'ACTIVE') return false;
      const codes = [
        ...(u.roles?.map((r) => r.code.toUpperCase()) ?? []),
        ...(u.assignedRoles?.map((c) => c.toUpperCase()) ?? []),
        ...(u.roleCode ? [u.roleCode.toUpperCase()] : []),
      ];
      return codes.some((code) => allowedRoleCodes.has(code));
    })
    .map((u) => ({
      id: u.id,
      name: `${u.firstName} ${u.lastName}`.trim() || u.name,
      roleLabel: u.roleLabel || u.roles?.[0]?.name || 'Sales Staff',
    }));
}

export function filterSalesAssignableEmployees(
  users: BackendUserPayload[]
): Array<{ id: string; name: string; roleLabel: string }> {
  return mapUsersByRoleCodes(users, SALES_ASSIGNABLE_ROLE_CODES);
}

export function filterSalesExecutiveEmployees(
  users: BackendUserPayload[]
): Array<{ id: string; name: string; roleLabel: string }> {
  return mapUsersByRoleCodes(users, SALES_EXECUTIVE_ROLE_CODES);
}

export type UsersListResponse =
  | BackendUserPayload[]
  | { items?: BackendUserPayload[] }
  | null
  | undefined;

export function unwrapUsersList(res: UsersListResponse): BackendUserPayload[] {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}
