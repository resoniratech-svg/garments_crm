import {
  EmployeeRecord,
  PermissionHistoryEntry,
  PermissionProfile,
  RoleTemplate,
} from '@/types/erp';
import {
  buildBillingStaffProfile,
  buildInventoryManagerProfile,
  buildSalesExecutiveProfile,
  buildSalesManagerProfile,
  TENANT_USERS,
} from '@/data/users';
import { EMPTY_CAPABILITIES, EMPTY_SENSITIVE_FIELDS } from '@/services/permissions';

function buildAccountsManagerProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'company' },
      customers: { actions: ['view', 'edit'], scope: 'company' },
      quotations: { actions: ['view'], scope: 'company' },
      sales_orders: { actions: ['view'], scope: 'company' },
      invoices: { actions: ['manage'], scope: 'company' },
      payments: { actions: ['manage'], scope: 'company' },
      customer_ledger: { actions: ['view', 'export'], scope: 'company' },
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

function buildStoreManagerProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'store' },
      employees: { actions: ['view'], scope: 'store' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'store' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view', 'edit'], scope: 'store' },
      pos_billing: { actions: ['manage'], scope: 'store' },
      sales_history: { actions: ['view', 'export'], scope: 'store' },
      returns_exchanges: { actions: ['view', 'create', 'approve'], scope: 'store' },
      daily_closing: { actions: ['view', 'create', 'approve'], scope: 'store' },
      sales_targets: { actions: ['view'], scope: 'store' },
      attendance: { actions: ['view', 'approve'], scope: 'store' },
      leaves: { actions: ['view', 'create', 'approve'], scope: 'store' },
      tasks: { actions: ['view', 'create', 'edit'], scope: 'store' },
      reports: { actions: ['view'], scope: 'store' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS, revenue: true },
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

function buildStoreSalesExecutiveProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'own' },
      customers: { actions: ['view', 'create', 'edit'], scope: 'store' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view'], scope: 'store' },
      qr_barcode: { actions: ['view'], scope: 'store' },
      pos_billing: { actions: ['view', 'create'], scope: 'store' },
      sales_history: { actions: ['view'], scope: 'store' },
      returns_exchanges: { actions: ['view', 'create'], scope: 'store' },
      quotations: { actions: ['view', 'create'], scope: 'own' },
      sales_targets: { actions: ['view'], scope: 'own' },
      attendance: { actions: ['view', 'create'], scope: 'own' },
      leaves: { actions: ['view', 'create'], scope: 'own' },
      tasks: { actions: ['view', 'edit'], scope: 'own' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

function buildInventoryStaffProfile(): PermissionProfile {
  return {
    modules: {
      dashboard: { actions: ['view'], scope: 'warehouse' },
      product_catalogue: { actions: ['view'], scope: 'company' },
      inventory: { actions: ['view', 'create', 'edit'], scope: 'warehouse' },
      stock_movements: { actions: ['view', 'create'], scope: 'warehouse' },
      transfers: { actions: ['view', 'create'], scope: 'warehouse' },
      qr_barcode: { actions: ['view', 'create'], scope: 'warehouse' },
      dispatch: { actions: ['view', 'edit'], scope: 'warehouse' },
      attendance: { actions: ['view', 'create'], scope: 'own' },
      leaves: { actions: ['view', 'create'], scope: 'own' },
      tasks: { actions: ['view', 'edit'], scope: 'own' },
      notifications: { actions: ['view', 'edit'], scope: 'own' },
    },
    sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
    specialCapabilities: { ...EMPTY_CAPABILITIES },
  };
}

export function buildStandardRoleTemplates(): RoleTemplate[] {
  return [
    {
      id: 'tpl-sales-manager',
      name: 'Sales Manager',
      category: 'sales_manager',
      description: 'Leads commercial direct reports, approves quotations/orders, and tracks targets.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildSalesManagerProfile(),
    },
    {
      id: 'tpl-field-sales-manager',
      name: 'Field Sales Manager',
      category: 'field_sales_manager',
      description: 'Supervises field executives, client visits, call logs, and regional pipelines.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildSalesManagerProfile(),
    },
    {
      id: 'tpl-store-manager',
      name: 'Store Manager',
      category: 'store_manager',
      description: 'Runs store counter operations, daily closing, returns approval, and store staff.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildStoreManagerProfile(),
    },
    {
      id: 'tpl-inventory-manager',
      name: 'Inventory Manager',
      category: 'inventory_manager',
      description: 'Manages catalogue, stock levels, transfers, cycle counts, and dispatches.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildInventoryManagerProfile(),
    },
    {
      id: 'tpl-accounts-manager',
      name: 'Accounts Manager',
      category: 'accounts_manager',
      description: 'Controls invoicing, payment allocations, customer ledger, and financial exports.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildAccountsManagerProfile(),
    },
    {
      id: 'tpl-field-sales-exec',
      name: 'Field Sales Executive',
      category: 'field_sales_executive',
      description: 'Manages assigned accounts, calls, field visits, quotations, and personal targets.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildSalesExecutiveProfile(),
    },
    {
      id: 'tpl-store-sales-exec',
      name: 'Store Sales Executive',
      category: 'store_sales_executive',
      description: 'Assists in-store customers, operates POS billing, views sales history/returns, and checks store stock.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildStoreSalesExecutiveProfile(),
    },
    {
      id: 'tpl-inventory-staff',
      name: 'Inventory Staff',
      category: 'inventory_staff',
      description: 'Executes stock receipts, picking, transfers, and QR/barcode verification.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildInventoryStaffProfile(),
    },
    {
      id: 'tpl-billing-staff',
      name: 'Billing Staff',
      category: 'billing_staff',
      description: 'Operates POS billing counter, store receipts, payments, and shift closing.',
      isSystemTemplate: true,
      createdBy: 'Resonira Standard Template',
      profile: buildBillingStaffProfile(),
    },
  ];
}

function enrichEmployees(tenantId: 'alpha' | 'beta' | 'gamma'): EmployeeRecord[] {
  const users = TENANT_USERS[tenantId];

  return users.map((u, idx) => {
    const superAdmin = users[0];
    const opsAdmin = users[1];
    const salesMgr = users.find((x) => x.roleCategory === 'sales_manager');

    const reportingMgr =
      u.roleCategory === 'company_super_admin'
        ? undefined
        : u.roleCategory === 'field_sales_executive'
        ? salesMgr
        : u.roleCategory === 'company_admin'
        ? superAdmin
        : opsAdmin ?? superAdmin;

    return {
      ...u,
      phone:
        tenantId === 'alpha'
          ? `+91 98450 1120${idx}`
          : tenantId === 'beta'
          ? `+1 (212) 555-014${idx}`
          : `+49 89 4120 88${idx}`,
      address: `${u.branchName ?? 'HQ'}, Sector ${idx + 2}`,
      notes: `${u.roleLabel} provisioned for ${u.branchName ?? 'HQ'}.`,
      reportingManagerId: reportingMgr?.id,
      reportingManagerName: reportingMgr?.name,
      joiningDate: `2025-0${(idx % 8) + 1}-15`,
      employmentStatus: 'Permanent',
      invitationStatus: 'Accepted',
      lastActiveAt: idx === 0 ? 'Online now' : `${idx * 12 + 4}m ago`,
    };
  });
}

export const INITIAL_EMPLOYEES: Record<string, EmployeeRecord[]> = {
  alpha: enrichEmployees('alpha'),
  beta: enrichEmployees('beta'),
  gamma: enrichEmployees('gamma'),
};

export const INITIAL_PERMISSION_HISTORY: Record<string, PermissionHistoryEntry[]> = {
  alpha: [
    {
      id: 'ph-a1',
      timestamp: 'Today, 09:15',
      actorName: 'Rohan Kulkarni',
      actorRole: 'Company Super Admin',
      targetName: 'Kavita Rao',
      category: 'Admin Delegation',
      action: 'Updated Delegation Ceiling',
      summary: 'Assigned People & Task Operations Admin without sales reports, revenue, or financial exports.',
    },
    {
      id: 'ph-a2',
      timestamp: 'Yesterday, 16:40',
      actorName: 'Ananya Iyer',
      actorRole: 'Company Admin',
      targetName: 'Siddharth Nair',
      category: 'Employee Permission',
      action: 'Assigned Role Template',
      summary: 'Assigned Field Sales Executive (Own/Assigned scope) within Company Admin ceiling.',
    },
  ],
  beta: [
    {
      id: 'ph-b1',
      timestamp: 'Today, 08:50',
      actorName: 'Eleanor Vance',
      actorRole: 'Company Super Admin',
      targetName: 'Rachel Green',
      category: 'Admin Delegation',
      action: 'Configured Restricted Admin',
      summary: 'Granted employee & attendance management; denied sales reporting and margin fields.',
    },
  ],
  gamma: [
    {
      id: 'ph-g1',
      timestamp: 'Yesterday, 14:10',
      actorName: 'Lukas Weber',
      actorRole: 'Company Super Admin',
      targetName: 'Stefan Braun',
      category: 'Admin Delegation',
      action: 'Configured Restricted Admin',
      summary: 'Delegated field tasks and HR attendance; locked financial exports and revenue metrics.',
    },
  ],
};
