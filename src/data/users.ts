import {
  DelegationCeiling,
  PermissionProfile,
  RoleCategory,
  TenantId,
  UserAccount,
} from '@/types/erp';
import {
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
  FULL_CAPABILITIES,
  FULL_SENSITIVE_FIELDS,
} from '@/services/permissions';

export function buildCompanySuperAdminProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['manage'], scope: 'company' },
      employees: { actions: ['manage'], scope: 'company' },
      roles_permissions: { actions: ['manage'], scope: 'company' },
      branches: { actions: ['manage'], scope: 'company' },
      stores: { actions: ['manage'], scope: 'company' },
      warehouses: { actions: ['manage'], scope: 'company' },
      leads: { actions: ['manage'], scope: 'company' },
      customers: { actions: ['manage'], scope: 'company' },
      calls: { actions: ['manage'], scope: 'company' },
      attendance: { actions: ['manage'], scope: 'company' },
      leaves: { actions: ['manage'], scope: 'company' },
      visits: { actions: ['manage'], scope: 'company' },
      tasks: { actions: ['manage'], scope: 'company' },
      calendar: { actions: ['manage'], scope: 'company' },
      sales_targets: { actions: ['manage'], scope: 'company' },
      product_catalogue: { actions: ['manage'], scope: 'company' },
      categories: { actions: ['manage'], scope: 'company' },
      inventory: { actions: ['manage'], scope: 'company' },
      stock_movements: { actions: ['manage'], scope: 'company' },
      transfers: { actions: ['manage'], scope: 'company' },
      qr_barcode: { actions: ['manage'], scope: 'company' },
      quotations: { actions: ['manage'], scope: 'company' },
      sales_orders: { actions: ['manage'], scope: 'company' },
      dispatch: { actions: ['manage'], scope: 'company' },
      invoices: { actions: ['manage'], scope: 'company' },
      payments: { actions: ['manage'], scope: 'company' },
      customer_ledger: { actions: ['manage'], scope: 'company' },
      pos_billing: { actions: ['manage'], scope: 'company' },
      sales_history: { actions: ['manage'], scope: 'company' },
      returns_exchanges: { actions: ['manage'], scope: 'company' },
      daily_closing: { actions: ['manage'], scope: 'company' },
      reports: { actions: ['manage'], scope: 'company' },
      analytics: { actions: ['manage'], scope: 'company' },
      admin_management: { actions: ['manage'], scope: 'company' },
      notifications: { actions: ['manage'], scope: 'company' },
      audit_logs: { actions: ['view', 'export'], scope: 'company' },
      company_settings: { actions: ['manage'], scope: 'company' },
      subscription: { actions: ['manage'], scope: 'company' },
    },
    sensitiveFields: { ...FULL_SENSITIVE_FIELDS },
    specialCapabilities: { ...FULL_CAPABILITIES },
  };
}

export function buildCompanyAdminOperationalProfile(): {
  profile: PermissionProfile;
  ceiling: DelegationCeiling;
} {
  const profile: PermissionProfile = {
    modules: {
      dashboard: { actions: ['view'], scope: 'company' },
      employees: { actions: ['view', 'create', 'edit'], scope: 'company' },
      roles_permissions: { actions: ['view', 'edit'], scope: 'company' },
      branches: { actions: ['view', 'edit'], scope: 'company' },
      stores: { actions: ['view', 'edit'], scope: 'company' },
      warehouses: { actions: ['view', 'edit'], scope: 'company' },
      leads: { actions: ['view', 'create', 'edit', 'export'], scope: 'company' },
      customers: { actions: ['view', 'create', 'edit', 'export'], scope: 'company' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'company' },
      attendance: { actions: ['view', 'approve'], scope: 'company' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'company' },
      visits: { actions: ['view', 'create', 'edit'], scope: 'company' },
      tasks: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'company' },
      sales_targets: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      product_catalogue: { actions: ['view', 'create', 'edit'], scope: 'company' },
      categories: { actions: ['view', 'create', 'edit'], scope: 'company' },
      inventory: { actions: ['view', 'edit'], scope: 'company' },
      stock_movements: { actions: ['view'], scope: 'company' },
      transfers: { actions: ['view', 'approve'], scope: 'company' },
      qr_barcode: { actions: ['view', 'create'], scope: 'company' },
      quotations: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      dispatch: { actions: ['view', 'edit'], scope: 'company' },
      invoices: { actions: ['view', 'create'], scope: 'company' },
      payments: { actions: ['view'], scope: 'company' },
      reports: { actions: ['view', 'export'], scope: 'company' },
      analytics: { actions: ['view'], scope: 'company' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
      audit_logs: { actions: ['view'], scope: 'company' },
    },
    sensitiveFields: {
      costPrice: false, // Reserved for Company Super Admin & Accounts Manager
      margins: false,
      profit: false,
      revenue: true,
      paymentReports: true,
      financialExports: false,
    },
    specialCapabilities: {
      ...FULL_CAPABILITIES,
      manageCompanySettings: false,
      viewFinancialInfo: false,
    },
  };

  const ceiling: DelegationCeiling = {
    maxModules: {
      dashboard: { actions: ['view'], scope: 'branch' },
      employees: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      leads: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      attendance: { actions: ['view', 'approve'], scope: 'branch' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'branch' },
      visits: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      tasks: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      sales_targets: { actions: ['view', 'create', 'edit'], scope: 'direct_reports' },
      product_catalogue: { actions: ['view', 'create', 'edit'], scope: 'company' },
      inventory: { actions: ['view', 'edit'], scope: 'branch' },
      quotations: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      sales_orders: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      dispatch: { actions: ['view', 'edit'], scope: 'branch' },
      reports: { actions: ['view'], scope: 'branch' },
    },
    delegatableSensitiveFields: {
      ...EMPTY_SENSITIVE_FIELDS,
      revenue: true,
    },
    delegatableCapabilities: {
      ...EMPTY_CAPABILITIES,
      createAssignTasks: true,
      monitorActivity: true,
      viewAttendanceVisits: true,
      viewSalesReports: true,
    },
    manageableRoleCategories: [
      'sales_manager',
      'field_sales_manager',
      'store_manager',
      'inventory_manager',
      'field_sales_executive',
      'store_sales_executive',
      'inventory_staff',
      'billing_staff',
    ],
    allowedBranchIds: ['*'],
    note: 'Delegated by Company Super Admin: operational administration & sales visibility enabled; cost price, margins, company settings, and Admin creation reserved.',
  };

  return { profile, ceiling };
}

/**
 * Delegation Example #2:
 * Admin without sales/finance reporting: manages employees, tasks, attendance,
 * and customers, but sees NO sales reports, revenue, profit, cost price or financial exports.
 */
export function buildCompanyAdminNoSalesFinanceProfile(): {
  profile: PermissionProfile;
  ceiling: DelegationCeiling;
} {
  const profile: PermissionProfile = {
    modules: {
      dashboard: { actions: ['view'], scope: 'company' },
      employees: { actions: ['view', 'create', 'edit'], scope: 'company' },
      roles_permissions: { actions: ['view', 'edit'], scope: 'company' },
      branches: { actions: ['view'], scope: 'company' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'company' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'company' },
      attendance: { actions: ['view', 'approve'], scope: 'company' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'company' },
      visits: { actions: ['view'], scope: 'company' },
      tasks: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'company' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: {
      ...EMPTY_CAPABILITIES,
      createEmployees: true,
      deactivateEmployees: true,
      assignRoles: true,
      delegatePermissions: true,
      assignReportingManagers: true,
      createAssignTasks: true,
      monitorActivity: true,
      viewAttendanceVisits: true,
    },
  };

  const ceiling: DelegationCeiling = {
    maxModules: {
      dashboard: { actions: ['view'], scope: 'branch' },
      employees: { actions: ['view', 'create'], scope: 'branch' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      attendance: { actions: ['view', 'approve'], scope: 'branch' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'branch' },
      visits: { actions: ['view'], scope: 'branch' },
      tasks: { actions: ['view', 'create', 'edit'], scope: 'branch' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'branch' },
    },
    delegatableSensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    delegatableCapabilities: {
      ...EMPTY_CAPABILITIES,
      createAssignTasks: true,
      monitorActivity: true,
      viewAttendanceVisits: true,
    },
    manageableRoleCategories: [
      'field_sales_executive',
      'store_sales_executive',
      'inventory_staff',
      'billing_staff',
    ],
    allowedBranchIds: ['*'],
    note: 'Workforce & CRM Operations Admin: sales reports, revenue, margins, cost price, and financial exports are completely locked.',
  };

  return { profile, ceiling };
}

export function buildSalesManagerProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'direct_reports' },
      employees: { actions: ['view'], scope: 'direct_reports' },
      branches: { actions: ['view'], scope: 'company' },
      stores: { actions: ['view'], scope: 'company' },
      warehouses: { actions: ['view'], scope: 'company' },
      leads: { actions: ['view', 'create', 'edit', 'export'], scope: 'direct_reports' },
      customers: { actions: ['view', 'create', 'edit', 'export'], scope: 'direct_reports' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'direct_reports' },
      attendance: { actions: ['view', 'approve'], scope: 'direct_reports' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'direct_reports' },
      visits: { actions: ['view', 'create', 'edit'], scope: 'direct_reports' },
      tasks: { actions: ['view', 'create', 'edit', 'approve'], scope: 'direct_reports' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'direct_reports' },
      sales_targets: { actions: ['view', 'create', 'edit'], scope: 'direct_reports' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view'], scope: 'branch' },
      quotations: { actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'direct_reports' },
      sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'direct_reports' },
      dispatch: { actions: ['view'], scope: 'branch' },
      invoices: { actions: ['view'], scope: 'direct_reports' },
      customer_ledger: { actions: ['view'], scope: 'direct_reports' },
      reports: { actions: ['view', 'export'], scope: 'direct_reports' },
      analytics: { actions: ['view'], scope: 'direct_reports' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: {
      ...EMPTY_SENSITIVE_FIELDS,
      revenue: true,
    },
    specialCapabilities: {
      ...EMPTY_CAPABILITIES,
      createAssignTasks: true,
      monitorActivity: true,
      viewAttendanceVisits: true,
      approveTransactions: true,
      viewSalesReports: true,
    },
  };
}

export function buildSalesExecutiveProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'own' },
      branches: { actions: ['view'], scope: 'company' },
      stores: { actions: ['view'], scope: 'company' },
      warehouses: { actions: ['view'], scope: 'company' },
      leads: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'own' },
      attendance: { actions: ['view', 'create'], scope: 'own' },
      leaves: { actions: ['view', 'create'], scope: 'own' },
      visits: { actions: ['view', 'create', 'edit'], scope: 'own' },
      tasks: { actions: ['view', 'edit'], scope: 'own' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'own' },
      sales_targets: { actions: ['view'], scope: 'own' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view'], scope: 'store' },
      pos_billing: { actions: ['view', 'create'], scope: 'store' },
      sales_history: { actions: ['view'], scope: 'store' },
      returns_exchanges: { actions: ['view', 'create'], scope: 'store' },
      quotations: { actions: ['view', 'create', 'edit'], scope: 'own' },
      sales_orders: { actions: ['view', 'create'], scope: 'own' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

export function buildInHouseSalesProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'own' },
      branches: { actions: ['view'], scope: 'company' },
      stores: { actions: ['view'], scope: 'company' },
      warehouses: { actions: ['view'], scope: 'company' },
      leads: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
      calls: { actions: ['view', 'create', 'edit'], scope: 'own' },
      attendance: { actions: ['view', 'create'], scope: 'own' },
      leaves: { actions: ['view', 'create'], scope: 'own' },
      tasks: { actions: ['view', 'edit'], scope: 'own' },
      calendar: { actions: ['view', 'create', 'edit'], scope: 'own' },
      sales_targets: { actions: ['view'], scope: 'own' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view'], scope: 'store' },
      pos_billing: { actions: ['view', 'create'], scope: 'store' },
      sales_history: { actions: ['view'], scope: 'store' },
      returns_exchanges: { actions: ['view', 'create'], scope: 'store' },
      quotations: { actions: ['view', 'create', 'edit'], scope: 'own' },
      sales_orders: { actions: ['view', 'create'], scope: 'own' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

export function buildInventoryManagerProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'warehouse' },
      branches: { actions: ['view'], scope: 'company' },
      stores: { actions: ['view'], scope: 'company' },
      warehouses: { actions: ['view', 'edit'], scope: 'warehouse' },
      product_catalogue: { actions: ['view', 'create', 'edit'], scope: 'company' },
      categories: { actions: ['view', 'create', 'edit'], scope: 'company' },
      inventory: { actions: ['manage'], scope: 'company' },
      stock_movements: { actions: ['view', 'create', 'export'], scope: 'company' },
      transfers: { actions: ['view', 'create', 'edit', 'approve'], scope: 'company' },
      qr_barcode: { actions: ['view', 'create'], scope: 'company' },
      dispatch: { actions: ['view', 'create', 'edit'], scope: 'warehouse' },
      sales_orders: { actions: ['view'], scope: 'warehouse' },
      returns_exchanges: { actions: ['view', 'approve'], scope: 'warehouse' },
      reports: { actions: ['view', 'export'], scope: 'warehouse' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: {
      ...EMPTY_SENSITIVE_FIELDS,
      costPrice: true, // Inventory valuation permitted, no sales revenue/profit leakage
    },
    specialCapabilities: {
      ...EMPTY_CAPABILITIES,
      createAssignTasks: true,
      approveTransactions: true,
    },
  };
}

export function buildBillingStaffProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'store' },
      customers: { actions: ['view', 'create'], scope: 'store' },
      product_catalogue: { actions: ['view'], scope: 'store' },
      inventory: { actions: ['view'], scope: 'store' },
      qr_barcode: { actions: ['view'], scope: 'store' },
      pos_billing: { actions: ['view', 'create'], scope: 'store' },
      sales_history: { actions: ['view'], scope: 'store' },
      returns_exchanges: { actions: ['view', 'create'], scope: 'store' },
      daily_closing: { actions: ['view', 'create'], scope: 'store' },
      invoices: { actions: ['view', 'create'], scope: 'store' },
      payments: { actions: ['view', 'create'], scope: 'store' },
      attendance: { actions: ['view', 'create'], scope: 'own' },
      leaves: { actions: ['view', 'create'], scope: 'own' },
      tasks: { actions: ['view', 'edit'], scope: 'own' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

export function buildAccountsManagerProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'company' },
      customers: { actions: ['view', 'edit'], scope: 'company' },
      sales_orders: { actions: ['view'], scope: 'company' },
      invoices: { actions: ['manage'], scope: 'company' },
      payments: { actions: ['manage'], scope: 'company' },
      customer_ledger: { actions: ['view', 'export'], scope: 'company' },
      sales_history: { actions: ['view', 'export'], scope: 'company' },
      daily_closing: { actions: ['view', 'approve'], scope: 'company' },
      returns_exchanges: { actions: ['view', 'approve'], scope: 'company' },
      reports: { actions: ['view', 'export'], scope: 'company' },
      analytics: { actions: ['view'], scope: 'company' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: {
      costPrice: true,
      margins: true,
      profit: true,
      revenue: true,
      paymentReports: true,
      financialExports: true,
    },
    specialCapabilities: {
      ...EMPTY_CAPABILITIES,
      approveTransactions: true,
      viewSalesReports: true,
      viewFinancialInfo: true,
    },
  };
}

export const PLATFORM_SUPER_ADMIN: UserAccount = {
  id: 'plat-admin-01',
  tenantId: null,
  environment: 'platform',
  employeeCode: 'RES-SA-001',
  name: 'Aarav Menon',
  email: 'aarav.menon@resonira.io',
  username: 'platform.admin',
  avatarInitials: 'AM',
  designation: 'Platform Super Administrator',
  roleCategory: 'platform_super_admin',
  roleLabel: 'Platform Super Admin',
  assignedRoles: ['Platform Super Admin'],
  permissions: {
    modules: {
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
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  },
  status: 'active',
};

const adminSetup = buildCompanyAdminOperationalProfile();
const opsOnlyAdminSetup = buildCompanyAdminNoSalesFinanceProfile();

function makeTenantUsers(
  tenantId: TenantId,
  names: {
    superAdmin: [string, string, string];
    companyAdmin: [string, string, string];
    opsAdmin: [string, string, string];
    salesManager: [string, string, string];
    salesExec: [string, string, string];
    inHouseSales: [string, string, string];
    inventoryMgr: [string, string, string];
    billingStaff: [string, string, string];
    accountant: [string, string, string];
  },
  branchName: string,
  storeName: string,
  domain: string
): UserAccount[] {
  const prefix = tenantId.toUpperCase();
  const buildInitials = (n: string) =>
    n
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

  return [
    {
      id: `${tenantId}-u-csa`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-001`,
      name: names.superAdmin[0],
      email: `${names.superAdmin[1]}@${domain}`,
      username: names.superAdmin[1],
      avatarInitials: buildInitials(names.superAdmin[0]),
      designation: names.superAdmin[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'company_super_admin',
      roleLabel: 'Company Super Admin',
      assignedRoles: ['Company Super Admin'],
      permissions: buildCompanySuperAdminProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-ca`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-012`,
      name: names.companyAdmin[0],
      email: `${names.companyAdmin[1]}@${domain}`,
      username: names.companyAdmin[1],
      avatarInitials: buildInitials(names.companyAdmin[0]),
      designation: names.companyAdmin[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'company_admin',
      roleLabel: 'Company Admin',
      assignedRoles: ['Company Admin'],
      permissions: adminSetup.profile,
      delegationCeiling: adminSetup.ceiling,
      status: 'active',
    },
    {
      id: `${tenantId}-u-ca-ops`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-015`,
      name: names.opsAdmin[0],
      email: `${names.opsAdmin[1]}@${domain}`,
      username: names.opsAdmin[1],
      avatarInitials: buildInitials(names.opsAdmin[0]),
      designation: names.opsAdmin[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'company_admin',
      roleLabel: 'Company Admin (No Sales/Finance)',
      assignedRoles: ['Company Admin (Ops-Only)'],
      permissions: opsOnlyAdminSetup.profile,
      delegationCeiling: opsOnlyAdminSetup.ceiling,
      status: 'active',
    },
    {
      id: `${tenantId}-u-sm`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-024`,
      name: names.salesManager[0],
      email: `${names.salesManager[1]}@${domain}`,
      username: names.salesManager[1],
      avatarInitials: buildInitials(names.salesManager[0]),
      designation: names.salesManager[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'sales_manager',
      roleLabel: 'Sales Manager',
      assignedRoles: ['Sales Manager'],
      permissions: buildSalesManagerProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-se`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-058`,
      name: names.salesExec[0],
      email: `${names.salesExec[1]}@${domain}`,
      username: names.salesExec[1],
      avatarInitials: buildInitials(names.salesExec[0]),
      designation: names.salesExec[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'field_sales_executive',
      roleLabel: 'Sales Executive',
      assignedRoles: ['Field Sales Executive'],
      authorizedWorkingModes: ['FIELD'],
      authorizedStoreIds: [],
      permissions: buildSalesExecutiveProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-im`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-031`,
      name: names.inventoryMgr[0],
      email: `${names.inventoryMgr[1]}@${domain}`,
      username: names.inventoryMgr[1],
      avatarInitials: buildInitials(names.inventoryMgr[0]),
      designation: names.inventoryMgr[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'inventory_manager',
      roleLabel: 'Inventory Manager',
      assignedRoles: ['Inventory Manager'],
      permissions: buildInventoryManagerProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-bs`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-079`,
      name: names.billingStaff[0],
      email: `${names.billingStaff[1]}@${domain}`,
      username: names.billingStaff[1],
      avatarInitials: buildInitials(names.billingStaff[0]),
      designation: names.billingStaff[2],
      branchId: `${tenantId}-b1`,
      branchName,
      storeName,
      roleCategory: 'billing_staff',
      roleLabel: 'Billing Staff',
      assignedRoles: ['Billing Staff'],
      permissions: buildBillingStaffProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-acc`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-084`,
      name: names.accountant[0],
      email: `${names.accountant[1]}@${domain}`,
      username: names.accountant[1],
      avatarInitials: buildInitials(names.accountant[0]),
      designation: names.accountant[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'accounts_manager',
      roleLabel: 'Accountant',
      assignedRoles: ['Accountant'],
      permissions: buildAccountsManagerProfile(),
      status: 'active',
    },
    {
      id: `${tenantId}-u-ihs`,
      tenantId,
      environment: 'tenant',
      employeeCode: `${prefix}-052`,
      name: names.inHouseSales[0],
      email: names.inHouseSales[1].includes('@')
        ? names.inHouseSales[1]
        : `${names.inHouseSales[1]}@${domain}`,
      username: names.inHouseSales[1].split('@')[0],
      avatarInitials: buildInitials(names.inHouseSales[0]),
      designation: names.inHouseSales[2],
      branchId: `${tenantId}-b1`,
      branchName,
      roleCategory: 'field_sales_executive',
      roleLabel: 'Sales Executive',
      assignedRoles: ['Sales Executive'],
      authorizedWorkingModes: ['IN_HOUSE'],
      authorizedStoreIds: [`${tenantId}-s1`],
      permissions: buildInHouseSalesProfile(),
      status: 'active',
    },
  ];
}

export const TENANT_USERS: Record<TenantId, UserAccount[]> = {
  alpha: makeTenantUsers(
    'alpha',
    {
      superAdmin: ['Rohan Kulkarni', 'rohan.k', 'Managing Director'],
      companyAdmin: ['Ananya Iyer', 'ananya.i', 'Head of Business Operations'],
      opsAdmin: ['Kavita Rao', 'kavita.r', 'People & Task Operations Admin'],
      salesManager: ['Vikram Deshmukh', 'vikram.d', 'Regional Sales Manager'],
      salesExec: ['Siddharth Nair', 'siddharth.n', 'Field Sales Executive'],
      inHouseSales: ['Arjun Malhotra', 'inhouse@alpha.com', 'In-House Sales Executive'],
      inventoryMgr: ['Prakash Joshi', 'prakash.j', 'Central Inventory Manager'],
      billingStaff: ['Divya Sharma', 'divya.s', 'Counter Billing Specialist'],
      accountant: ['Meera Krishnan', 'meera.k', 'Chief Accountant'],
    },
    'Bengaluru HQ',
    'Indiranagar Flagship Counter',
    'companyalpha.com'
  ),
  beta: makeTenantUsers(
    'beta',
    {
      superAdmin: ['Eleanor Vance', 'eleanor.v', 'Chief Operating Officer'],
      companyAdmin: ['David Chen', 'david.c', 'VP Operations & Admin'],
      opsAdmin: ['Rachel Green', 'rachel.g', 'Workforce & Store Ops Admin'],
      salesManager: ['Claire Sterling', 'claire.s', 'Commercial Sales Director'],
      salesExec: ['Jordan Brooks', 'jordan.b', 'Account Sales Executive'],
      inHouseSales: ['Lucas Wright', 'lucas.w', 'In-House Sales Executive'],
      inventoryMgr: ['Samuel Ortiz', 'samuel.o', 'Fulfillment & Stock Lead'],
      billingStaff: ['Maya Lin', 'maya.l', 'POS Billing Associate'],
      accountant: ['Nina Patel', 'nina.p', 'Senior Accountant'],
    },
    'New York Flagship',
    'SoHo Retail Counter',
    'companybeta.com'
  ),
  gamma: makeTenantUsers(
    'gamma',
    {
      superAdmin: ['Lukas Weber', 'lukas.w', 'Managing Partner'],
      companyAdmin: ['Katrin Hoffman', 'katrin.h', 'Operations Administrator'],
      opsAdmin: ['Stefan Braun', 'stefan.b', 'HR & Field Ops Administrator'],
      salesManager: ['Felix Bauer', 'felix.b', 'DACH Sales Manager'],
      salesExec: ['Tobias Becker', 'tobias.b', 'Field Account Representative'],
      inHouseSales: ['Lukas Meyer', 'lukas.m', 'In-House Sales Executive'],
      inventoryMgr: ['Hannah Richter', 'hannah.r', 'Warehouse & Parts Manager'],
      billingStaff: ['Sophie Klein', 'sophie.k', 'Service Desk & Billing'],
      accountant: ['Sabine Fischer', 'sabine.f', 'Lead Accountant'],
    },
    'Munich Central',
    'Munich Service Counter',
    'companygamma.de'
  ),
};

export function findDemoUserForRole(
  tenantId: TenantId,
  roleCategory: RoleCategory
): UserAccount | undefined {
  return TENANT_USERS[tenantId].find((u) => u.roleCategory === roleCategory);
}
