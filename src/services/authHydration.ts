import {
  DataScope,
  ModulePermissionGrant,
  PermissionAction,
  PermissionProfile,
  PlatformModuleKey,
  RoleCategory,
  SensitiveField,
  SpecialCapability,
  TenantConfig,
  TenantModuleKey,
  TenantTheme,
  UserAccount,
} from '@/types/erp';
import {
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
  FULL_CAPABILITIES,
  FULL_SENSITIVE_FIELDS,
} from '@/services/permissions';
import { ALL_TENANT_MODULES } from '@/data/tenants';

export interface BackendPlatformAdminPayload {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  role: 'PLATFORM_SUPER_ADMIN' | 'PLATFORM_OPERATIONS' | 'BILLING_OPERATOR';
  roleLabel?: string;
  status: string;
  mfaEnabled?: boolean;
}

export interface BackendTenantAuthPayload {
  tenant: {
    id: string;
    slug: string;
    workspaceCode: string;
    region?: string | null;
    status: string;
    profile?: {
      displayName: string;
      legalName?: string | null;
      sectorDescriptor?: string | null;
      currency: string;
      currencySymbol: string;
      timezone: string;
      dateFormat: string;
      locale?: string;
    } | null;
    branding?: {
      logoVariant?: string | null;
      primaryColor?: string | null;
      secondaryColor?: string | null;
      accentColor?: string | null;
      themeConfig?: unknown;
      logoFileId?: string | null;
    } | null;
    subscription?: {
      planName: string;
      billingCycle: string;
      seatsLimit: number;
      storageLimitGb: number;
      enabledModules: unknown;
      renewalDate?: string | Date | null;
      status: string;
    } | null;
  };
  user: {
    id: string;
    tenantId: string;
    employeeCode?: string | null;
    firstName: string;
    lastName: string;
    fullName?: string;
    email: string;
    phone?: string | null;
    designation?: string | null;
    branchId?: string | null;
    storeId?: string | null;
    status: string;
  };
  roles: string[];
  permissions: string[];
  fieldPermissions: Array<{
    module: string;
    fieldCode: string;
    canView: boolean;
    canEdit: boolean;
  }>;
  dataScopes: Array<{
    module: string;
    scopeType: string;
    scopeReferenceId?: string | null;
  }>;
}

const DEFAULT_THEME: TenantTheme = {
  accent: '#4F46E5',
  accentHover: '#4338CA',
  accentSoft: '#EEF2FF',
  accentBorder: '#C7D2FE',
  accentFg: '#3730A3',
};

function mixHex(hex: string, target: string, weight: number): string {
  const clean = hex.replace('#', '');
  const tgt = target.replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return DEFAULT_THEME.accent;
  const parse = (h: string) => [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
  const [r1, g1, b1] = parse(clean);
  const [r2, g2, b2] = parse(tgt);
  const ch = (a: number, b: number) =>
    Math.round(a * (1 - weight) + b * weight)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`.toUpperCase();
}

export function buildThemeFromBranding(
  branding?: BackendTenantAuthPayload['tenant']['branding']
): TenantTheme {
  const cfg = branding?.themeConfig as Partial<TenantTheme> | null | undefined;
  const primary = cfg?.accent || branding?.primaryColor || DEFAULT_THEME.accent;
  return {
    accent: primary,
    accentHover: cfg?.accentHover || branding?.secondaryColor || mixHex(primary, '#000000', 0.16),
    accentSoft: cfg?.accentSoft || mixHex(primary, '#FFFFFF', 0.9),
    accentBorder: cfg?.accentBorder || mixHex(primary, '#FFFFFF', 0.72),
    accentFg: cfg?.accentFg || branding?.accentColor || mixHex(primary, '#000000', 0.32),
  };
}

function buildInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'US'
  );
}

const ROLE_CODE_TO_CATEGORY: Record<string, RoleCategory> = {
  COMPANY_SUPER_ADMIN: 'company_super_admin',
  COMPANY_ADMIN: 'company_admin',
  SALES_MANAGER: 'sales_manager',
  SALES_EXECUTIVE: 'field_sales_executive',
  INVENTORY_MANAGER: 'inventory_manager',
  BILLING_STAFF: 'billing_staff',
  ACCOUNTANT: 'accounts_manager',
  EMPLOYEE: 'field_sales_executive',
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
  billing: ['invoices', 'payments', 'returns_exchanges'],
  pos: ['pos_billing', 'sales_history', 'daily_closing'],
  reports: ['reports'],
  analytics: ['analytics'],
  audit: ['audit_logs'],
  notifications: ['notifications'],
};

function mapScope(scopeType?: string): DataScope {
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

export function mapBackendPlatformAdminToUser(admin: BackendPlatformAdminPayload): UserAccount {
  const platformModules: Record<PlatformModuleKey, ModulePermissionGrant> = {
    platform_dashboard: { actions: ['manage'], scope: 'company' },
    platform_companies: { actions: ['manage'], scope: 'company' },
    platform_onboarding: { actions: ['manage'], scope: 'company' },
    platform_plans: { actions: ['manage'], scope: 'company' },
    platform_subscriptions: { actions: ['manage'], scope: 'company' },
    platform_usage: { actions: ['manage'], scope: 'company' },
    platform_admins: { actions: ['manage'], scope: 'company' },
    platform_support_access: { actions: ['manage'], scope: 'company' },
    platform_audit_log: { actions: ['view', 'export'], scope: 'company' },
    platform_settings: { actions: ['manage'], scope: 'company' },
  };

  const roleLabel =
    admin.roleLabel ??
    (admin.role === 'PLATFORM_SUPER_ADMIN'
      ? 'Platform Super Admin'
      : admin.role === 'PLATFORM_OPERATIONS'
      ? 'Platform Operations'
      : 'Billing Operator');

  return {
    id: admin.id,
    tenantId: null,
    environment: 'platform',
    employeeCode: 'PLATFORM',
    name: admin.fullName,
    email: admin.email,
    username: admin.email.split('@')[0] ?? admin.email,
    avatarInitials: buildInitials(admin.fullName),
    designation: roleLabel,
    roleCategory: 'platform_super_admin',
    roleLabel,
    assignedRoles: [roleLabel],
    permissions: {
      modules: platformModules,
      sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
      specialCapabilities: { ...EMPTY_CAPABILITIES },
    },
    status: admin.status.toUpperCase() === 'ACTIVE' ? 'active' : 'inactive',
  };
}

export function mapBackendTenantPayload(payload: BackendTenantAuthPayload): {
  user: UserAccount;
  tenant: TenantConfig;
} {
  const primaryRoleCode = payload.roles[0] ?? 'EMPLOYEE';
  const roleCategory: RoleCategory = ROLE_CODE_TO_CATEGORY[primaryRoleCode] ?? 'custom';
  const fullName =
    payload.user.fullName ||
    `${payload.user.firstName} ${payload.user.lastName}`.trim();

  const scopeByBackendMod = new Map<string, DataScope>();
  let wildcardScope: DataScope | null = null;
  for (const s of payload.dataScopes) {
    const mapped = mapScope(s.scopeType);
    if (s.module === '*') wildcardScope = mapped;
    else scopeByBackendMod.set(s.module, mapped);
  }

  const modules: PermissionProfile['modules'] = {
    dashboard: {
      actions: ['view'],
      scope: wildcardScope ?? 'own',
    },
  };

  for (const permCode of payload.permissions) {
    const [backendMod, backendAction] = permCode.split(':');
    // tenant:read and branding:read grant header/workspace metadata access only, not admin screens.
    if ((backendMod === 'tenant' || backendMod === 'branding') && backendAction === 'read') {
      continue;
    }
    const feAction = BACKEND_ACTION_TO_FRONTEND[backendAction];
    const feMods = BACKEND_MODULE_TO_FRONTEND[backendMod];
    if (!feAction || !feMods) continue;

    const modScope = scopeByBackendMod.get(backendMod) ?? wildcardScope ?? 'own';
    for (const feMod of feMods) {
      const existing = modules[feMod];
      if (!existing) {
        modules[feMod] = { actions: [feAction], scope: modScope };
      } else if (!existing.actions.includes(feAction)) {
        existing.actions = [...existing.actions, feAction];
      }
    }
  }

  const isSuperAdmin = roleCategory === 'company_super_admin';
  const sensitiveFields: Record<SensitiveField, boolean> = isSuperAdmin
    ? { ...FULL_SENSITIVE_FIELDS }
    : { ...EMPTY_SENSITIVE_FIELDS };

  if (!isSuperAdmin) {
    for (const fp of payload.fieldPermissions) {
      if (!fp.canView) continue;
      if (fp.fieldCode === 'costPrice' || fp.fieldCode === 'purchasePrice') {
        sensitiveFields.costPrice = true;
      } else if (fp.fieldCode === 'margins' || fp.fieldCode === 'margin') {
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
    if (modules.reports || modules.sales_targets) {
      sensitiveFields.revenue = true;
    }
    if (modules.invoices || modules.payments) {
      sensitiveFields.paymentReports = true;
    }
  }

  const permSet = new Set(payload.permissions);
  const specialCapabilities: Record<SpecialCapability, boolean> = isSuperAdmin
    ? { ...FULL_CAPABILITIES }
    : {
        createEmployees: permSet.has('users:create'),
        deactivateEmployees: permSet.has('users:update'),
        assignRoles: permSet.has('users:assign_role'),
        delegatePermissions: permSet.has('roles:update') || permSet.has('users:assign_role'),
        assignReportingManagers: permSet.has('users:update'),
        createAssignTasks: permSet.has('tasks:create'),
        monitorActivity: permSet.has('tasks:approve') || permSet.has('attendance:approve') || permSet.has('visits:approve'),
        viewAttendanceVisits: permSet.has('attendance:read') || permSet.has('visits:read'),
        approveTransactions:
          permSet.has('sales:approve') ||
          permSet.has('inventory:approve') ||
          permSet.has('billing:approve'),
        viewSalesReports: permSet.has('reports:read'),
        viewFinancialInfo: permSet.has('customer_ledger:read') || permSet.has('billing:read'),
        manageCompanySettings: permSet.has('tenant:update') || permSet.has('branding:update'),
      };

  const rawPlan = payload.tenant.subscription?.planName ?? 'Growth';
  const normalizedPlan: TenantConfig['plan'] =
    rawPlan.toLowerCase() === 'enterprise'
      ? 'Enterprise'
      : rawPlan.toLowerCase() === 'scale'
      ? 'Scale'
      : 'Growth';

  const enabledModulesRaw = Array.isArray(payload.tenant.subscription?.enabledModules)
    ? (payload.tenant.subscription?.enabledModules as string[])
    : [];
  const enabledModules = (
    enabledModulesRaw.length > 0 ? enabledModulesRaw : [...ALL_TENANT_MODULES]
  ) as TenantModuleKey[];

  const rawRenewal = payload.tenant.subscription?.renewalDate;
  const renewalDate = rawRenewal
    ? new Date(rawRenewal).toISOString().slice(0, 10)
    : '2027-12-31';

  const tenant: TenantConfig = {
    id: payload.tenant.id,
    code: payload.tenant.workspaceCode,
    name: payload.tenant.profile?.displayName ?? payload.tenant.slug,
    legalName: payload.tenant.profile?.legalName ?? payload.tenant.profile?.displayName ?? payload.tenant.slug,
    sectorDescriptor: payload.tenant.profile?.sectorDescriptor ?? 'Garment & Enterprise Operations',
    logoVariant:
      (payload.tenant.branding?.logoVariant as TenantConfig['logoVariant']) || 'hex',
    theme: buildThemeFromBranding(payload.tenant.branding),
    currency: payload.tenant.profile?.currency ?? 'INR',
    currencySymbol: payload.tenant.profile?.currencySymbol ?? '₹',
    timezone: payload.tenant.profile?.timezone ?? 'UTC',
    dateFormat: payload.tenant.profile?.dateFormat ?? 'DD MMM YYYY',
    plan: normalizedPlan,
    billingCycle:
      payload.tenant.subscription?.billingCycle?.toUpperCase() === 'ANNUAL'
        ? 'Annual'
        : 'Monthly',
    subscriptionStatus:
      payload.tenant.subscription?.status === 'EXPIRING_SOON'
        ? 'Expiring Soon'
        : payload.tenant.subscription?.status === 'TRIAL'
        ? 'Trial'
        : 'Active',
    renewalDate,
    seatsUsed: 1,
    seatsLimit: payload.tenant.subscription?.seatsLimit ?? 25,
    storageUsedGb: 0,
    storageLimitGb: payload.tenant.subscription?.storageLimitGb ?? 25,
    branches: [],
    enabledModules,
  };

  const user: UserAccount = {
    id: payload.user.id,
    tenantId: payload.tenant.id,
    environment: 'tenant',
    employeeCode: payload.user.employeeCode ?? '',
    name: fullName,
    email: payload.user.email,
    username: payload.user.email.split('@')[0] ?? payload.user.email,
    avatarInitials: buildInitials(fullName),
    designation: payload.user.designation ?? primaryRoleCode.replace(/_/g, ' '),
    branchId: payload.user.branchId ?? undefined,
    roleCategory,
    roleLabel: primaryRoleCode
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase()),
    assignedRoles: payload.roles,
    permissions: {
      modules,
      sensitiveFields,
      specialCapabilities,
    },
    status: payload.user.status.toUpperCase() === 'ACTIVE' ? 'active' : 'inactive',
  };

  return { user, tenant };
}
