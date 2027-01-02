import {
  PermissionProfile,
  PlatformModuleKey,
  ModulePermissionGrant,
  RoleCategory,
  TenantConfig,
  TenantModuleKey,
  TenantTheme,
  UserAccount,
} from '@/types/erp';
import {
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
} from '@/services/permissions';
import {
  ROLE_CODE_TO_CATEGORY,
  buildProfileFromBackendPermissions,
} from '@/services/rbacMapper';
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
    branchName?: string | null;
    branchCity?: string | null;
    storeId?: string | null;
    storeName?: string | null;
    assignedStores?: Array<{ id: string; storeCode: string; storeName: string }>;
    authorizedStoreIds?: string[];
    authorizedWorkingModes?: Array<'FIELD' | 'IN_HOUSE'>;
    defaultWorkingMode?: 'FIELD' | 'IN_HOUSE' | null;
    reportingManagerId?: string | null;
    reportingManagerName?: string | null;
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

  const permissionsProfile: PermissionProfile = buildProfileFromBackendPermissions({
    permissions: payload.permissions,
    fieldPermissions: payload.fieldPermissions,
    dataScopes: payload.dataScopes,
    roleCode: primaryRoleCode,
  });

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

  const formattedRoleLabel =
    primaryRoleCode === 'SALES_EXECUTIVE'
      ? 'Field Executive'
      : primaryRoleCode === 'STORE_EXECUTIVE'
        ? 'Store Sales Executive'
        : primaryRoleCode
            .toLowerCase()
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());

  const authorizedStoreIds =
    payload.user.authorizedStoreIds && payload.user.authorizedStoreIds.length > 0
      ? payload.user.authorizedStoreIds
      : payload.user.storeId
        ? [payload.user.storeId]
        : undefined;

  const authorizedWorkingModes =
    payload.user.authorizedWorkingModes && payload.user.authorizedWorkingModes.length > 0
      ? payload.user.authorizedWorkingModes
      : roleCategory === 'store_sales_executive'
        ? (['IN_HOUSE'] as Array<'FIELD' | 'IN_HOUSE'>)
        : roleCategory === 'field_sales_executive'
          ? (['FIELD'] as Array<'FIELD' | 'IN_HOUSE'>)
          : undefined;

  const user: UserAccount = {
    id: payload.user.id,
    tenantId: payload.tenant.id,
    environment: 'tenant',
    employeeCode: payload.user.employeeCode ?? '',
    name: fullName,
    email: payload.user.email,
    username: payload.user.email.split('@')[0] ?? payload.user.email,
    avatarInitials: buildInitials(fullName),
    designation: payload.user.designation ?? formattedRoleLabel,
    branchId: payload.user.branchId ?? undefined,
    branchName: payload.user.branchName ?? undefined,
    storeName: payload.user.storeName ?? undefined,
    authorizedWorkingModes,
    defaultWorkingMode: payload.user.defaultWorkingMode ?? undefined,
    authorizedStoreIds,
    defaultStoreId: payload.user.storeId ?? authorizedStoreIds?.[0] ?? undefined,
    roleCategory,
    roleLabel: formattedRoleLabel,
    assignedRoles: payload.roles,
    permissions: permissionsProfile,
    status: payload.user.status.toUpperCase() === 'ACTIVE' ? 'active' : 'inactive',
  };

  return { user, tenant };
}
