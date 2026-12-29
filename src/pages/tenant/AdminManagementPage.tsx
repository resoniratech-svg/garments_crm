import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  applyDelegationCeilingToAdminEmployee,
  type BackendBranchPayload,
  type BackendRolePayload,
  type BackendUserPayload,
  backendBranchToTenantBranch,
  backendUserToEmployeeRecord,
  CATEGORY_TO_ROLE_CODE,
  computeUserPermissionOverrides,
  formatPhoneWithPrefix,
  mapFrontendScopeToBackend,
  to10DigitPhone,
} from '@/services/rbacMapper';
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
  phone: string;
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

interface BackendAdminManagementItem {
  id: string;
  employeeCode: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  designation: string | null;
  status: string;
  branch: { id: string; branchName: string } | null;
  delegationCeiling: {
    id: string;
    maxScope: string;
    maxModules: Record<string, { actions?: string[]; scope?: string }>;
    manageableRoleCodes: string[];
    allowedBranchIds: string[];
    delegatableSensitiveFields: Record<string, boolean>;
    delegatableCapabilities: Record<string, boolean>;
    note: string | null;
    isActive: boolean;
  } | null;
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
    phone: formatPhoneWithPrefix(emp.phone),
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
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can } = usePermissions();
  const canManageAdmins = can('admin_management', 'manage');

  const [admins, setAdmins] = useState<EmployeeRecord[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [companyAdminBasePerms, setCompanyAdminBasePerms] = useState<string[]>([]);
  const [availablePermCodes, setAvailablePermCodes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewAdmin, setViewAdmin] = useState<EmployeeRecord | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [showAdminConfirmPassword, setShowAdminConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaultBranchId = branches[0]?.id ?? tenant?.branches[0]?.id ?? '';

  const [draft, setDraft] = useState<AdminDelegationDraft>({
    name: '',
    email: '',
    phone: '+91 ',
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

  const loadAdmins = useCallback(async () => {
    if (!canManageAdmins) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [adminMgmt, adminUsers, rolesRes, permsRes, branchesRes] = await Promise.all([
        apiRequest<BackendAdminManagementItem[]>('/admin-management'),
        apiRequest<BackendUserPayload[]>('/users?roleCode=COMPANY_ADMIN'),
        apiRequest<BackendRolePayload[]>('/roles'),
        apiRequest<Array<{ code: string }>>('/permissions'),
        apiRequest<BackendBranchPayload[]>('/branches').catch(() => []),
      ]);

      const roleMap = new Map<string, BackendRolePayload>();
      for (const r of rolesRes ?? []) {
        roleMap.set(r.id, r);
        roleMap.set(r.code, r);
      }
      const companyAdminRole = roleMap.get('COMPANY_ADMIN');
      setCompanyAdminBasePerms(companyAdminRole?.permissions ?? []);
      setAvailablePermCodes(new Set((permsRes ?? []).map((p) => p.code)));

      const branchList = (branchesRes ?? []).map(backendBranchToTenantBranch);
      setBranches(branchList.map((b) => ({ id: b.id, name: b.name, code: b.code })));

      const ceilingByUserId = new Map(adminMgmt.map((a) => [a.id, a.delegationCeiling]));
      const mappedAdmins = (adminUsers ?? []).map((u) => {
        const emp = backendUserToEmployeeRecord(u, roleMap);
        return applyDelegationCeilingToAdminEmployee(emp, ceilingByUserId.get(u.id) ?? null);
      });
      setAdmins(mappedAdmins);
    } catch (err) {
      addToast({
        title: 'Failed to load Company Admins',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canManageAdmins, addToast]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  if (!tenant || !user) return null;

  if (!canManageAdmins) {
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
    setDraft({
      name: '',
      email: '',
      phone: '+91 ',
      username: '',
      employeeCode: '',
      designation: 'Delegated Operations Admin',
      branchId: defaultBranchId,
      roleLabel: 'Company Admin',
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
    setAdminPassword('');
    setAdminConfirmPassword('');
    setShowAdminPassword(false);
    setShowAdminConfirmPassword(false);
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditAdmin = (emp: EmployeeRecord) => {
    setDraft(draftFromExisting(emp, defaultBranchId));
    setAdminPassword('');
    setAdminConfirmPassword('');
    setShowAdminPassword(false);
    setShowAdminConfirmPassword(false);
    setFormError(null);
    setDrawerOpen(true);
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.name.trim();
    const trimmedEmail = draft.email.trim();
    const phoneDigits = to10DigitPhone(draft.phone);
    if (!trimmedName) {
      setFormError('Full Name is required.');
      return;
    }
    if (!trimmedEmail || !/\S+@\S+\.\S+/.test(trimmedEmail)) {
      setFormError('A valid Work Email is required.');
      return;
    }
    if (!/^\d{10}$/.test(phoneDigits)) {
      setFormError('A valid 10-digit Mobile Number is required.');
      return;
    }
    const mustValidatePassword =
      !draft.id || adminPassword.length > 0 || adminConfirmPassword.length > 0;
    if (mustValidatePassword) {
      if (adminPassword.length < 8) {
        setFormError('Password must be at least 8 characters.');
        return;
      }
      if (!/[A-Z]/.test(adminPassword)) {
        setFormError('Password must include at least one uppercase letter.');
        return;
      }
      if (!/[a-z]/.test(adminPassword)) {
        setFormError('Password must include at least one lowercase letter.');
        return;
      }
      if (!/[0-9]/.test(adminPassword)) {
        setFormError('Password must include at least one number.');
        return;
      }
      if (!/[^A-Za-z0-9]/.test(adminPassword)) {
        setFormError('Password must include at least one special character.');
        return;
      }
      if (adminPassword !== adminConfirmPassword) {
        setFormError('Passwords do not match.');
        return;
      }
    }
    setFormError(null);
    setSaving(true);

    const { permissions, delegationCeiling } = buildProfileFromDraft(draft);
    const backendMaxScope = mapFrontendScopeToBackend(draft.maxScope);
    const allowedBranchIds = draft.allowedBranchIds.includes('*')
      ? []
      : draft.allowedBranchIds.filter(Boolean);
    const manageableRoleCodes = Array.from(
      new Set(draft.manageableRoles.map((r) => CATEGORY_TO_ROLE_CODE[r]).filter(Boolean))
    );
    const dataScopes =
      backendMaxScope === 'COMPANY'
        ? [{ module: '*', scopeType: 'COMPANY' as const, scopeReferenceId: null }]
        : draft.branchId
        ? [{ module: '*', scopeType: 'BRANCH' as const, scopeReferenceId: draft.branchId }]
        : [];

    try {
      let targetUserId = draft.id;
      if (!targetUserId) {
        const created = await apiRequest<BackendUserPayload>('/users', {
          method: 'POST',
          body: {
            fullName: trimmedName,
            email: trimmedEmail,
            phone: phoneDigits,
            password: adminPassword,
            employeeCode: draft.employeeCode.trim() || null,
            designation: draft.designation.trim() || 'Company Admin',
            branchId: draft.branchId || null,
            roleCodes: ['COMPANY_ADMIN'],
            dataScopes,
          },
        });
        targetUserId = created.id;
      } else {
        await apiRequest(`/users/${targetUserId}`, {
          method: 'PATCH',
          body: {
            fullName: trimmedName,
            phone: phoneDigits,
            designation: draft.designation.trim() || 'Company Admin',
            branchId: draft.branchId || null,
            ...(adminPassword ? { password: adminPassword } : {}),
          },
        });
        await apiRequest(`/users/${targetUserId}/data-scopes`, {
          method: 'PUT',
          body: { dataScopes },
        });
      }

      await apiRequest(`/admin-management/${targetUserId}/ceiling`, {
        method: 'PUT',
        body: {
          maxScope: backendMaxScope,
          maxModules: delegationCeiling.maxModules,
          manageableRoleCodes,
          allowedBranchIds,
          delegatableSensitiveFields: delegationCeiling.delegatableSensitiveFields,
          delegatableCapabilities: delegationCeiling.delegatableCapabilities,
          note: delegationCeiling.note,
          isActive: true,
        },
      });

      if (availablePermCodes.size > 0) {
        const overrides = computeUserPermissionOverrides({
          baseRolePermissions: companyAdminBasePerms,
          targetProfile: permissions,
          availablePermissionCodes: availablePermCodes,
        });
        await apiRequest(`/users/${targetUserId}/permissions`, {
          method: 'PUT',
          body: { overrides },
        });
      }

      addToast({
        title: draft.id ? 'Company Admin updated' : 'Company Admin created',
        description: `${trimmedName} saved with delegation ceiling.`,
        tone: 'success',
      });
      setDrawerOpen(false);
      await loadAdmins();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unexpected server error';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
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
          <Button size="sm" onClick={openCreateAdmin}>
            <Plus className="w-3.5 h-3.5" />
            Create Company Admin
          </Button>
        }
      />

      {/* Owner Authority Notice */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 flex items-start gap-2.5 text-xs text-indigo-950">
        <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <span>
          <strong>Delegation Rule:</strong> A Company Admin can never grant permissions above their own ceiling, cannot create peer Company Admins, and cannot view sales reports, revenue, margins, or financial exports unless explicitly granted here.
        </span>
      </div>

      {/* Company Admins Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading Company Admins...
          </CardContent>
        ) : admins.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<UserCog className="w-6 h-6" />}
              title="No Company Admins yet"
              description="Create a Company Admin to delegate operational authority."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Employee Code</th>
                  <th className="py-3 px-3">Admin</th>
                  <th className="py-3 px-3">Work Email</th>
                  <th className="py-3 px-3">Branch</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {admins.map((adm) => {
                  return (
                    <tr key={adm.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-[13px] font-semibold text-slate-800 whitespace-nowrap">
                        {adm.employeeCode}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setViewAdmin(adm)}
                          className="font-semibold text-slate-900 hover:text-accent text-left"
                        >
                          {adm.name}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-600 whitespace-nowrap">
                        {adm.email}
                      </td>
                      <td className="py-3 px-3 text-[13px] text-slate-700 whitespace-nowrap">
                        {adm.branchName || 'All Branches'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusPill tone={adm.status === 'active' ? 'success' : 'danger'}>
                          {adm.status === 'active' ? 'Active' : 'Inactive'}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewAdmin(adm)}
                            title="View delegation details"
                            aria-label={`View ${adm.name}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditAdmin(adm)}
                            title="Edit delegation"
                            aria-label={`Edit delegation for ${adm.name}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* View Admin Delegation Details Modal */}
      <Drawer
        open={Boolean(viewAdmin)}
        onClose={() => setViewAdmin(null)}
        title="View Admin"
        subtitle="Saved administrator identity, scope, and delegated permissions."
        size="lg"
        footer={
          <div className="flex justify-end w-full">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setViewAdmin(null)}
            >
              Close
            </Button>
          </div>
        }
      >
        {viewAdmin && (() => {
          const parsed = draftFromExisting(viewAdmin, defaultBranchId);
          const allowedBranchLabels =
            parsed.allowedBranchIds.includes('*')
              ? 'All Branches'
              : parsed.allowedBranchIds
                  .map(
                    (id) =>
                      branches.find((b) => b.id === id)?.name ??
                      tenant.branches.find((b) => b.id === id)?.name ??
                      id
                  )
                  .join(', ');
          const scopeLabel =
            parsed.maxScope === 'company'
              ? 'Entire Company'
              : parsed.maxScope === 'branch'
              ? 'Selected Branch'
              : 'Direct Reports';
          const capabilities: Array<[string, boolean]> = [
            ['Employee Management', parsed.manageEmployees],
            ['Role & Permission Delegation', parsed.delegatePermissions],
            ['Task Management', parsed.manageTasks],
            ['Work & Activity Monitoring', parsed.monitorWork],
            ['Attendance & Field Visits', parsed.manageAttendance],
            ['Customer CRM', parsed.manageCustomers],
            ['Inventory Operations', parsed.manageInventory],
            ['Sales Operations', parsed.manageSalesOps],
            ['Sales Reports & Revenue', parsed.salesReportsAccess],
            ['Financial Access & Cost/Profit', parsed.financialAccess],
          ];
          const managedRoles = parsed.manageableRoles;

          return (
            <div className="space-y-5 text-sm">
              {/* Basic Information */}
              <div className="space-y-2.5">
                <h3 className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                  Identity & Assignment
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div>
                    <p className="text-xs text-slate-500">Full Name</p>
                    <p className="font-semibold text-slate-900 mt-0.5">{viewAdmin.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Employee Code</p>
                    <p className="font-mono font-semibold text-slate-900 mt-0.5">
                      {viewAdmin.employeeCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Work Email</p>
                    <p className="font-medium text-slate-800 mt-0.5">{viewAdmin.email}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Account Status</p>
                    <div className="mt-0.5">
                      <StatusPill tone={viewAdmin.status === 'active' ? 'success' : 'danger'}>
                        {viewAdmin.status === 'active' ? 'Active' : 'Inactive'}
                      </StatusPill>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Primary Branch</p>
                    <p className="font-medium text-slate-800 mt-0.5">
                      {viewAdmin.branchName || 'All Branches'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Data & Branch Scope</p>
                    <p className="font-medium text-slate-800 mt-0.5">
                      {scopeLabel} • {allowedBranchLabels}
                    </p>
                  </div>
                </div>
              </div>

              {/* Delegated Responsibilities */}
              <div className="space-y-2.5">
                <h3 className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                  Delegated Responsibilities & Sensitive Access
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {capabilities.map(([label, enabled]) => (
                    <div
                      key={label}
                      className="px-3 py-2 rounded-lg border border-slate-200/80 bg-white flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium text-slate-800">{label}</span>
                      <StatusPill tone={enabled ? 'success' : 'locked'} hideIcon>
                        {enabled ? 'Granted' : 'Blocked'}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              </div>

              {/* Manageable Roles */}
              <div className="space-y-2">
                <h3 className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">
                  Manageable Role Types
                </h3>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap gap-1.5">
                  {managedRoles.length > 0 ? (
                    managedRoles.map((r) => (
                      <span
                        key={r}
                        className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700 capitalize"
                      >
                        {r.replace(/_/g, ' ')}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">None (delegation disabled)</span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Create / Edit Admin Delegation Modal */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={draft.id ? `Edit Delegation: ${draft.name}` : 'Create Delegated Company Admin'}
        subtitle="Configure operational authority, scope restrictions, and downstream delegation ceiling"
        size="lg"
      >
        <form onSubmit={handleSaveAdmin} className="space-y-6">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {formError}
            </div>
          )}

          {/* Identity & Credentials */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                required
                type="text"
                value={draft.name}
                onChange={(e) => {
                  setDraft({ ...draft, name: e.target.value });
                  if (formError) setFormError(null);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Employee Code (Optional — Auto-generated if empty)
              </label>
              <input
                type="text"
                readOnly={Boolean(draft.id)}
                value={draft.employeeCode}
                onChange={(e) => setDraft({ ...draft, employeeCode: e.target.value })}
                placeholder="Auto-generated (e.g. EMP-0002)"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email *</label>
              <input
                required
                readOnly={Boolean(draft.id)}
                type="email"
                value={draft.email}
                onChange={(e) => {
                  setDraft({ ...draft, email: e.target.value });
                  if (formError) setFormError(null);
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number (10 digits) *</label>
              <input
                required
                type="tel"
                value={draft.phone}
                onChange={(e) => {
                  setDraft({ ...draft, phone: e.target.value });
                  if (formError) setFormError(null);
                }}
                placeholder="+91 9876543210"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {draft.id ? 'New Password (Optional)' : 'Password *'}
              </label>
              <div className="relative">
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  value={adminPassword}
                  onChange={(e) => {
                    setAdminPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={draft.id ? 'Leave blank to keep current password' : 'Create login password'}
                  className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((v) => !v)}
                  aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {draft.id ? 'Confirm New Password' : 'Confirm Password *'}
              </label>
              <div className="relative">
                <input
                  type={showAdminConfirmPassword ? 'text' : 'password'}
                  value={adminConfirmPassword}
                  onChange={(e) => {
                    setAdminConfirmPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Re-enter password"
                  className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminConfirmPassword((v) => !v)}
                  aria-label={showAdminConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showAdminConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {(!draft.id || adminPassword.length > 0 || adminConfirmPassword.length > 0) && (
            <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/80 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11.5px]">
              {[
                { ok: adminPassword.length >= 8, label: 'At least 8 characters' },
                { ok: /[A-Z]/.test(adminPassword), label: '1 uppercase letter' },
                { ok: /[a-z]/.test(adminPassword), label: '1 lowercase letter' },
                { ok: /[0-9]/.test(adminPassword), label: '1 number' },
                { ok: /[^A-Za-z0-9]/.test(adminPassword), label: '1 special character' },
                {
                  ok: adminPassword.length > 0 && adminPassword === adminConfirmPassword,
                  label: 'Passwords match',
                },
              ].map((rule) => (
                <span
                  key={rule.label}
                  className={`inline-flex items-center gap-1.5 ${
                    rule.ok ? 'text-emerald-700 font-medium' : 'text-slate-500'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 ${
                      rule.ok ? 'text-emerald-600' : 'text-slate-300'
                    }`}
                  />
                  {rule.label}
                </span>
              ))}
            </div>
          )}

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

          {/* Scope & Branch Assignment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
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
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Branch Scope (Allowed Branches)
              </label>
              <select
                aria-label="Branch Scope (Allowed Branches)"
                value={draft.allowedBranchIds.includes('*') ? '*' : draft.allowedBranchIds[0] ?? '*'}
                onChange={(e) => setDraft({ ...draft, allowedBranchIds: [e.target.value] })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="*">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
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
            <Button type="submit" disabled={saving}>
              {saving
                ? 'Saving...'
                : draft.id
                ? 'Save Delegation Changes'
                : 'Create Admin & Issue Credentials'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
