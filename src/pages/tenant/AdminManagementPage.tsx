import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Edit3,
  Lock,
  LogIn,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  DataScope,
  DelegationCeiling,
  EmployeeRecord,
  PermissionProfile,
  RoleCategory,
} from '@/types/erp';
import {
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
} from '@/services/permissions';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

interface AdminDelegationDraft {
  id?: string;
  name: string;
  email: string;
  username: string;
  employeeCode: string;
  designation: string;
  branchId: string;
  roleLabel: string;
  // Grouped Toggles
  manageEmployees: boolean;
  delegatePermissions: boolean;
  manageTasks: boolean;
  monitorWork: boolean;
  manageAttendance: boolean;
  manageCustomers: boolean;
  manageInventory: boolean;
  manageSalesOps: boolean;
  salesReportsAccess: boolean;
  financialAccess: boolean;
  // Scope & Role Limits
  maxScope: DataScope;
  allowedBranchIds: string[];
  manageableRoles: RoleCategory[];
}

const ASSIGNABLE_ROLE_OPTIONS: Array<{ category: RoleCategory; label: string }> = [
  { category: 'sales_manager', label: 'Sales Manager' },
  { category: 'field_sales_manager', label: 'Field Sales Manager' },
  { category: 'store_manager', label: 'Store Manager' },
  { category: 'inventory_manager', label: 'Inventory Manager' },
  { category: 'accounts_manager', label: 'Accounts Manager' },
  { category: 'field_sales_executive', label: 'Field Sales Executive' },
  { category: 'store_sales_executive', label: 'Store Sales Executive' },
  { category: 'inventory_staff', label: 'Inventory Staff' },
  { category: 'billing_staff', label: 'Billing Staff' },
];

function buildProfileFromDraft(d: AdminDelegationDraft): {
  permissions: PermissionProfile;
  delegationCeiling: DelegationCeiling;
} {
  const scope = d.maxScope;
  const modules: PermissionProfile['modules'] = {
    dashboard: { actions: ['view'], scope },
    notifications: { actions: ['view', 'edit'], scope: 'own' },
  };
  const maxModules: DelegationCeiling['maxModules'] = {
    dashboard: { actions: ['view'], scope },
  };

  if (d.manageEmployees) {
    modules.employees = { actions: ['view', 'create', 'edit'], scope };
    maxModules.employees = { actions: ['view', 'create', 'edit'], scope };
  }
  if (d.delegatePermissions) {
    modules.roles_permissions = { actions: ['view', 'edit'], scope };
  }
  if (d.manageTasks) {
    modules.tasks = { actions: ['view', 'create', 'edit', 'approve'], scope };
    modules.calendar = { actions: ['view', 'create', 'edit'], scope };
    maxModules.tasks = { actions: ['view', 'create', 'edit'], scope };
    maxModules.calendar = { actions: ['view', 'create', 'edit'], scope };
  }
  if (d.manageAttendance) {
    modules.attendance = { actions: ['view', 'approve'], scope };
    modules.visits = { actions: ['view', 'create', 'edit'], scope };
    maxModules.attendance = { actions: ['view', 'approve'], scope };
    maxModules.visits = { actions: ['view', 'create', 'edit'], scope };
  }
  if (d.manageCustomers) {
    modules.customers = {
      actions: d.salesReportsAccess ? ['view', 'create', 'edit', 'export'] : ['view', 'create', 'edit'],
      scope,
    };
    modules.calls = { actions: ['view', 'create', 'edit'], scope };
    maxModules.customers = { actions: ['view', 'create', 'edit'], scope };
    maxModules.calls = { actions: ['view', 'create', 'edit'], scope };
  }
  if (d.manageInventory) {
    modules.product_catalogue = { actions: ['view', 'create', 'edit'], scope: 'company' };
    modules.categories = { actions: ['view', 'create', 'edit'], scope: 'company' };
    modules.inventory = { actions: ['view', 'edit'], scope };
    modules.stock_movements = { actions: ['view'], scope };
    modules.transfers = { actions: ['view', 'approve'], scope };
    modules.qr_barcode = { actions: ['view', 'create'], scope };
    maxModules.product_catalogue = { actions: ['view', 'create'], scope: 'company' };
    maxModules.inventory = { actions: ['view', 'edit'], scope };
  }
  if (d.manageSalesOps) {
    modules.quotations = { actions: ['view', 'create', 'edit', 'approve'], scope };
    modules.sales_orders = { actions: ['view', 'create', 'edit', 'approve'], scope };
    modules.dispatch = { actions: ['view', 'edit'], scope };
    maxModules.quotations = { actions: ['view', 'create', 'edit'], scope };
    maxModules.sales_orders = { actions: ['view', 'create', 'edit'], scope };
    maxModules.dispatch = { actions: ['view', 'edit'], scope };
  }
  if (d.salesReportsAccess) {
    modules.sales_targets = { actions: ['view', 'create', 'edit'], scope };
    modules.reports = { actions: ['view', 'export'], scope };
    modules.analytics = { actions: ['view'], scope };
    maxModules.sales_targets = { actions: ['view', 'create'], scope: 'direct_reports' };
    maxModules.reports = { actions: ['view'], scope };
  }
  if (d.financialAccess) {
    modules.invoices = { actions: ['view', 'create', 'export'], scope };
    modules.payments = { actions: ['view', 'create'], scope };
    modules.customer_ledger = { actions: ['view', 'export'], scope };
    maxModules.invoices = { actions: ['view'], scope };
  }

  const sensitiveFields = {
    ...EMPTY_SENSITIVE_FIELDS,
    revenue: d.salesReportsAccess,
    paymentReports: d.financialAccess,
    costPrice: d.financialAccess,
    margins: d.financialAccess,
    profit: d.financialAccess,
    financialExports: d.financialAccess,
  };

  const specialCapabilities = {
    ...EMPTY_CAPABILITIES,
    createEmployees: d.manageEmployees,
    deactivateEmployees: d.manageEmployees,
    assignReportingManagers: d.manageEmployees,
    assignRoles: d.delegatePermissions,
    delegatePermissions: d.delegatePermissions,
    createAssignTasks: d.manageTasks,
    monitorActivity: d.monitorWork,
    viewAttendanceVisits: d.manageAttendance,
    approveTransactions: d.manageSalesOps || d.manageInventory,
    viewSalesReports: d.salesReportsAccess,
    viewFinancialInfo: d.financialAccess,
    manageCompanySettings: false,
  };

  const delegationCeiling: DelegationCeiling = {
    maxModules,
    delegatableSensitiveFields: {
      ...EMPTY_SENSITIVE_FIELDS,
      revenue: d.salesReportsAccess && d.delegatePermissions,
      paymentReports: d.financialAccess && d.delegatePermissions,
    },
    delegatableCapabilities: {
      ...EMPTY_CAPABILITIES,
      createAssignTasks: d.manageTasks && d.delegatePermissions,
      monitorActivity: d.monitorWork && d.delegatePermissions,
      viewAttendanceVisits: d.manageAttendance && d.delegatePermissions,
      viewSalesReports: d.salesReportsAccess && d.delegatePermissions,
    },
    manageableRoleCategories: d.manageableRoles,
    allowedBranchIds: d.allowedBranchIds,
    note: `${
      d.salesReportsAccess ? 'Sales reporting enabled' : 'No sales/revenue reporting'
    } • ${d.financialAccess ? 'Financial access granted' : 'Financial figures hidden'} • ${
      d.delegatePermissions ? 'May delegate within ceiling' : 'Permission delegation disabled'
    }`,
  };

  return {
    permissions: { modules, sensitiveFields, specialCapabilities },
    delegationCeiling,
  };
}

function draftFromExisting(emp: EmployeeRecord, defaultBranchId: string): AdminDelegationDraft {
  const m = emp.permissions.modules;
  const c = emp.permissions.specialCapabilities;
  const ceil = emp.delegationCeiling;
  return {
    id: emp.id,
    name: emp.name,
    email: emp.email,
    username: emp.username,
    employeeCode: emp.employeeCode,
    designation: emp.designation,
    branchId: emp.branchId ?? defaultBranchId,
    roleLabel: emp.roleLabel,
    manageEmployees: c.createEmployees,
    delegatePermissions: c.delegatePermissions,
    manageTasks: c.createAssignTasks,
    monitorWork: c.monitorActivity,
    manageAttendance: c.viewAttendanceVisits,
    manageCustomers: Boolean(m.customers),
    manageInventory: Boolean(m.inventory),
    manageSalesOps: Boolean(m.sales_orders),
    salesReportsAccess: c.viewSalesReports,
    financialAccess: c.viewFinancialInfo,
    maxScope: m.employees?.scope ?? 'company',
    allowedBranchIds: ceil?.allowedBranchIds ?? ['*'],
    manageableRoles: ceil?.manageableRoleCategories ?? ['field_sales_executive'],
  };
}

export const AdminManagementPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const tenantEmployees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertCompanyAdmin = useAppStore((s) => s.upsertCompanyAdmin);
  const loginAsEmployee = useAppStore((s) => s.loginAsEmployee);

  const { user, tenant, can } = usePermissions();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const defaultBranchId = tenant?.branches[0]?.id ?? `${activeTenantId}-b1`;

  const [draft, setDraft] = useState<AdminDelegationDraft>({
    name: '',
    email: '',
    username: '',
    employeeCode: '',
    designation: 'Operations Administrator',
    branchId: defaultBranchId,
    roleLabel: 'Company Admin',
    manageEmployees: true,
    delegatePermissions: true,
    manageTasks: true,
    monitorWork: true,
    manageAttendance: true,
    manageCustomers: true,
    manageInventory: true,
    manageSalesOps: true,
    salesReportsAccess: true,
    financialAccess: false,
    maxScope: 'company',
    allowedBranchIds: ['*'],
    manageableRoles: ASSIGNABLE_ROLE_OPTIONS.map((r) => r.category),
  });

  const admins = useMemo(
    () => tenantEmployees.filter((e) => e.roleCategory === 'company_admin'),
    [tenantEmployees]
  );

  if (!tenant || !user) return null;

  if (!can('admin_management', 'manage')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Admin Management' }]}
          title="Admin Management"
          badge={<StatusPill tone="locked">Company Super Admin Only</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Authority Restricted to Company Super Admin"
              description="Company Admins cannot create other Company Admins, alter their own privileges, or access Admin Delegation controls."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Return to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const openCreateAdmin = () => {
    const seq = admins.length + 21;
    setDraft({
      name: 'Nikhil Verma',
      email: `nikhil.v@${tenant.id}.com`,
      username: `nikhil.v`,
      employeeCode: `${tenant.id.toUpperCase().slice(0, 3)}-0${seq}`,
      designation: 'Delegated Operations Admin',
      branchId: defaultBranchId,
      roleLabel: 'Company Admin (Custom)',
      manageEmployees: true,
      delegatePermissions: true,
      manageTasks: true,
      monitorWork: true,
      manageAttendance: true,
      manageCustomers: true,
      manageInventory: false,
      manageSalesOps: false,
      salesReportsAccess: false,
      financialAccess: false,
      maxScope: 'branch',
      allowedBranchIds: ['*'],
      manageableRoles: ['field_sales_executive', 'store_sales_executive'],
    });
    setDrawerOpen(true);
  };

  const openEditAdmin = (emp: EmployeeRecord) => {
    setDraft(draftFromExisting(emp, defaultBranchId));
    setDrawerOpen(true);
  };

  const applyPreset = (
    preset: 'full_ops' | 'no_sales_finance' | 'no_delegation' | 'sales_exec_only'
  ) => {
    if (preset === 'full_ops') {
      setDraft((d) => ({
        ...d,
        roleLabel: 'Company Admin (Full Ops)',
        manageEmployees: true,
        delegatePermissions: true,
        manageTasks: true,
        monitorWork: true,
        manageAttendance: true,
        manageCustomers: true,
        manageInventory: true,
        manageSalesOps: true,
        salesReportsAccess: true,
        financialAccess: true,
        maxScope: 'company',
        manageableRoles: ASSIGNABLE_ROLE_OPTIONS.map((r) => r.category),
      }));
    } else if (preset === 'no_sales_finance') {
      setDraft((d) => ({
        ...d,
        roleLabel: 'Company Admin (No Sales/Finance)',
        manageEmployees: true,
        delegatePermissions: true,
        manageTasks: true,
        monitorWork: true,
        manageAttendance: true,
        manageCustomers: true,
        manageInventory: false,
        manageSalesOps: false,
        salesReportsAccess: false,
        financialAccess: false,
        maxScope: 'company',
        manageableRoles: ['field_sales_executive', 'store_sales_executive', 'inventory_staff', 'billing_staff'],
      }));
    } else if (preset === 'no_delegation') {
      setDraft((d) => ({
        ...d,
        roleLabel: 'Company Admin (No Delegation)',
        manageEmployees: true,
        delegatePermissions: false,
        manageTasks: true,
        monitorWork: true,
        manageAttendance: true,
        manageCustomers: true,
        manageInventory: true,
        manageSalesOps: true,
        salesReportsAccess: true,
        financialAccess: false,
        maxScope: 'branch',
        manageableRoles: [],
      }));
    } else {
      setDraft((d) => ({
        ...d,
        roleLabel: 'Company Admin (Sales Execs Only)',
        manageEmployees: true,
        delegatePermissions: true,
        manageTasks: true,
        monitorWork: true,
        manageAttendance: true,
        manageCustomers: true,
        manageInventory: false,
        manageSalesOps: true,
        salesReportsAccess: true,
        financialAccess: false,
        maxScope: 'direct_reports',
        manageableRoles: ['field_sales_executive', 'store_sales_executive'],
      }));
    }
  };

  const handleSaveAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim() || !draft.username.trim()) return;
    const { permissions, delegationCeiling } = buildProfileFromDraft(draft);
    upsertCompanyAdmin({
      id: draft.id,
      name: draft.name,
      email: draft.email,
      username: draft.username,
      employeeCode: draft.employeeCode,
      designation: draft.designation,
      branchId: draft.branchId,
      roleLabel: draft.roleLabel,
      permissions,
      delegationCeiling,
    });
    setDrawerOpen(false);
  };

  const previewBuilt = buildProfileFromDraft(draft);
  const grantedModuleCount = Object.keys(previewBuilt.permissions.modules).length as number;
  const delegatableCount = Object.keys(previewBuilt.delegationCeiling.maxModules).length as number;

  const toggleRoleLimit = (cat: RoleCategory) => {
    setDraft((d) => ({
      ...d,
      manageableRoles: d.manageableRoles.includes(cat)
        ? d.manageableRoles.filter((x) => x !== cat)
        : [...d.manageableRoles, cat],
    }));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Administration' },
          { label: 'Admin Management' },
        ]}
        title="Admin Management & Authority Delegation"
        description={`As Company Super Admin of ${tenant.name}, create Company Admins and set exact operational boundaries and delegation ceilings.`}
        badge={<StatusPill tone="accent">Owner Control</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate('/roles-permissions')}>
              <Shield className="w-3.5 h-3.5" />
              Access Simulator
            </Button>
            <Button size="sm" onClick={openCreateAdmin}>
              <Plus className="w-3.5 h-3.5" />
              Create Company Admin
            </Button>
          </>
        }
      />

      {/* Owner Authority Notice */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-indigo-950">
        <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <span>
          <strong>Delegation Rule:</strong> A Company Admin can never grant permissions above their own ceiling, cannot create peer Company Admins, and cannot view sales reports, revenue, margins, or financial exports unless explicitly granted here.
        </span>
      </div>

      {/* Company Admins Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {admins.map((adm) => {
          const cap = adm.permissions.specialCapabilities;
          const canSales = cap.viewSalesReports;
          const canFinance = cap.viewFinancialInfo;
          const canDelegate = cap.delegatePermissions;
          const managedRoles = adm.delegationCeiling?.manageableRoleCategories ?? [];

          return (
            <Card key={adm.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-accent text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {adm.avatarInitials}
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="truncate">{adm.name}</CardTitle>
                    <CardDescription className="truncate">
                      {adm.designation} • {adm.employeeCode} • @{adm.username}
                    </CardDescription>
                  </div>
                </div>
                <StatusPill tone={adm.status === 'active' ? 'success' : 'danger'}>
                  {adm.status === 'active' ? 'Active' : 'Inactive'}
                </StatusPill>
              </CardHeader>

              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <StatusPill tone="accent" hideIcon>{adm.roleLabel}</StatusPill>
                  <StatusPill tone={canSales ? 'success' : 'locked'}>
                    Sales Reports: {canSales ? 'Granted' : 'Blocked'}
                  </StatusPill>
                  <StatusPill tone={canFinance ? 'success' : 'locked'}>
                    Financials: {canFinance ? 'Granted' : 'Blocked'}
                  </StatusPill>
                  <StatusPill tone={canDelegate ? 'info' : 'locked'}>
                    Delegate: {canDelegate ? 'Allowed' : 'Disabled'}
                  </StatusPill>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <p className="font-semibold text-slate-800">Delegation Ceiling Summary</p>
                  <p className="text-slate-600">{adm.delegationCeiling?.note}</p>
                  <p className="text-[13px] text-slate-600">
                    Manageable roles:{' '}
                    <strong className="text-slate-700">
                      {managedRoles.length > 0
                        ? managedRoles.map((r) => r.replace(/_/g, ' ')).join(', ')
                        : 'None (delegation disabled)'}
                    </strong>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
                  <Button variant="outline" size="sm" onClick={() => openEditAdmin(adm)}>
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Delegation
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      loginAsEmployee(adm.id, tenant.id);
                      navigate('/dashboard');
                    }}
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Test Workspace as Admin (Demo)
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Create / Edit Admin Delegation Modal */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={draft.id ? `Edit Delegation: ${draft.name}` : 'Create Delegated Company Admin'}
        subtitle="Configure operational authority, scope restrictions, and downstream delegation ceiling"
        size="lg"
      >
        <form onSubmit={handleSaveAdmin} className="space-y-6">
          {/* Quick Presets */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Apply Authority Preset (Section 5 Delegation Examples)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => applyPreset('full_ops')}>
                1. Full Operational Admin
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => applyPreset('no_sales_finance')}>
                2. Admin Without Sales/Finance
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => applyPreset('no_delegation')}>
                3. Admin Without Delegation
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => applyPreset('sales_exec_only')}>
                4. Sales-Executive-Only Admin
              </Button>
            </div>
          </div>

          {/* Identity Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                required
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Username *</label>
              <input
                required
                type="text"
                value={draft.username}
                onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email</label>
              <input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Label</label>
              <input
                type="text"
                value={draft.roleLabel}
                onChange={(e) => setDraft({ ...draft, roleLabel: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
          </div>

          {/* Grouped Delegation Toggles */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
              Delegated Responsibilities & Sensitive Access
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  ['manageEmployees', 'Employee Management', 'Create, edit & deactivate staff accounts'],
                  ['delegatePermissions', 'Role & Permission Delegation', 'Assign roles & edit permissions up to limit'],
                  ['manageTasks', 'Task Management', 'Create, assign & review employee tasks'],
                  ['monitorWork', 'Work & Activity Monitoring', 'View direct reports activity, calls & follow-ups'],
                  ['manageAttendance', 'Attendance & Field Visits', 'View check-ins, visits & approve corrections'],
                  ['manageCustomers', 'Customer CRM', 'Manage customer accounts & histories'],
                  ['manageInventory', 'Inventory Operations', 'View & adjust stock, transfers & catalogue'],
                  ['manageSalesOps', 'Sales Operations', 'Manage quotations, orders & dispatch'],
                  ['salesReportsAccess', 'Sales Reports & Revenue', 'Sales dashboards, revenue charts & exports'],
                  ['financialAccess', 'Financial Access & Cost/Profit', 'Invoices, payments, cost price, margins & profit'],
                ] as Array<[keyof AdminDelegationDraft, string, string]>
              ).map(([key, label, desc]) => {
                const checked = Boolean(draft[key]);
                return (
                  <label
                    key={key}
                    className={cn(
                      'p-3 rounded-xl border cursor-pointer flex items-start justify-between gap-2 transition-colors',
                      checked
                        ? 'bg-accent-soft/45 border-accent-border'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{label}</p>
                      <p className="text-[13px] text-slate-600 mt-0.5">{desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setDraft({ ...draft, [key]: e.target.checked })
                      }
                      className="mt-0.5 rounded border-slate-300 text-accent"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Scope & Role Type Limits */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Maximum Data Scope
              </label>
              <select
                value={draft.maxScope}
                onChange={(e) => setDraft({ ...draft, maxScope: e.target.value as DataScope })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="company">Entire Company</option>
                <option value="branch">Selected Branch</option>
                <option value="direct_reports">Direct Reports</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Primary Branch Assignment
              </label>
              <select
                value={draft.branchId}
                onChange={(e) => setDraft({ ...draft, branchId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                {tenant.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Branch Scope Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Branch Scope (Allowed Branches)
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                aria-pressed={draft.allowedBranchIds.includes('*')}
                onClick={() => setDraft({ ...draft, allowedBranchIds: ['*'] })}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs border',
                  draft.allowedBranchIds.includes('*')
                    ? 'bg-accent text-white border-accent'
                    : 'bg-white border-slate-200 text-slate-600'
                )}
              >
                All Branches
              </button>
              {tenant.branches.map((b) => {
                const selected = draft.allowedBranchIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      const base = draft.allowedBranchIds.filter((x) => x !== '*');
                      const next = selected
                        ? base.filter((x) => x !== b.id)
                        : [...base, b.id];
                      setDraft({
                        ...draft,
                        allowedBranchIds: next.length === 0 ? ['*'] : next,
                      });
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs border',
                      selected
                        ? 'bg-accent-soft border-accent-border text-accent-fg font-semibold'
                        : 'bg-white border-slate-200 text-slate-600'
                    )}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Manageable Role Types */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-slate-700">
                Manageable Role Types (Role Ceiling)
              </label>
              <span className="text-[13px] text-slate-600 flex items-center gap-1">
                <Lock className="w-3 h-3" /> Company Admin & Super Admin reserved
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ASSIGNABLE_ROLE_OPTIONS.map((opt) => {
                const active = draft.manageableRoles.includes(opt.category);
                return (
                  <button
                    key={opt.category}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleRoleLimit(opt.category)}
                    className={cn(
                      'px-2.5 py-2 rounded-lg border text-left text-xs transition-colors flex items-center justify-between',
                      active
                        ? 'bg-accent-soft/50 border-accent-border text-accent-fg font-medium'
                        : 'bg-white border-slate-200 text-slate-600'
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {active && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Delegation Ceiling Summary */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <UserCog className="w-4 h-4 text-accent" />
                Delegation Ceiling Summary
              </span>
              <StatusPill tone="info" hideIcon>
                {grantedModuleCount} Modules • {delegatableCount} Delegatable
              </StatusPill>
            </div>
            <p className="text-slate-600">{previewBuilt.delegationCeiling.note}</p>
            <div className="flex items-center gap-2 flex-wrap pt-1 text-[13px] text-slate-600">
              <span className="inline-flex items-center gap-1 text-rose-700">
                <ShieldAlert className="w-3.5 h-3.5" />
                Reserved: Admin Management, Company Settings, Subscription, Creating Peer Admins
              </span>
            </div>
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">
              {draft.id ? 'Save Delegation Changes' : 'Create Admin & Issue Credentials'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
