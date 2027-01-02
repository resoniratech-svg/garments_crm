import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { isSalesExecutiveRole, useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { CRM_TODAY_DATE } from '@/data/crmOpsData';
import {
  EmployeeRecord,
  OrgStore,
  RoleCategory,
  RoleTemplate,
  SalesWorkingMode,
  TeamRecord,
  TenantBranch,
} from '@/types/erp';
import { buildEmptyProfile, clampProfileToCeiling } from '@/services/permissions';
import {
  type BackendBranchPayload,
  type BackendRolePayload,
  type BackendStorePayload,
  type BackendTeamPayload,
  type BackendUserPayload,
  backendBranchToTenantBranch,
  backendRoleToRoleTemplate,
  backendStoreToOrgStore,
  backendTeamToTeamRecord,
  backendUserToEmployeeRecord,
  to10DigitPhone,
} from '@/services/rbacMapper';
import {
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

const MANAGER_ROLE_CATEGORIES = new Set<RoleCategory>([
  'company_super_admin',
  'company_admin',
  'sales_manager',
  'field_sales_manager',
  'store_manager',
  'inventory_manager',
  'accounts_manager',
]);

export const EmployeesPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, hasCapability, canManageRole } = usePermissions();
  const canViewEmployees = can('employees', 'view');

  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [branches, setBranches] = useState<TenantBranch[]>(tenant?.branches ?? []);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingEmp, setSavingEmp] = useState(false);
  const [savingTeam, setSavingTeam] = useState(false);

  const loadDirectoryData = useCallback(async () => {
    if (!canViewEmployees) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [usersRes, teamsRes, rolesRes, branchesRes, storesRes] = await Promise.all([
        apiRequest<BackendUserPayload[]>('/users'),
        apiRequest<BackendTeamPayload[]>('/teams').catch(() => []),
        apiRequest<BackendRolePayload[]>('/roles').catch(() => []),
        apiRequest<BackendBranchPayload[]>('/branches').catch(() => []),
        apiRequest<BackendStorePayload[]>('/stores').catch(() => []),
      ]);

      const roleMap = new Map<string, BackendRolePayload>();
      for (const r of rolesRes ?? []) {
        roleMap.set(r.id, r);
        roleMap.set(r.code, r);
      }

      setRoleTemplates((rolesRes ?? []).map(backendRoleToRoleTemplate));
      setEmployees((usersRes ?? []).map((u) => backendUserToEmployeeRecord(u, roleMap)));
      setTeams((teamsRes ?? []).map(backendTeamToTeamRecord));
      if (Array.isArray(branchesRes) && branchesRes.length > 0) {
        setBranches(branchesRes.map(backendBranchToTenantBranch));
      }
      setStores((storesRes ?? []).map(backendStoreToOrgStore));
    } catch (err) {
      addToast({
        title: 'Failed to load employee directory',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewEmployees, addToast]);

  useEffect(() => {
    loadDirectoryData();
  }, [loadDirectoryData, activeTenantId]);

  const activeTab: 'employees' | 'teams' =
    searchParams.get('tab') === 'teams' ? 'teams' : 'employees';
  const setActiveTab = (tab: 'employees' | 'teams') => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'teams') next.set('tab', 'teams');
    else next.delete('tab');
    setSearchParams(next, { replace: true });
  };

  const [teamDrawerOpen, setTeamDrawerOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamRecord | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [teamMemberSearch, setTeamMemberSearch] = useState('');
  const [teamForm, setTeamForm] = useState<{
    name: string;
    description: string;
    leadId: string;
    branchId: string;
    memberIds: string[];
  }>({
    name: '',
    description: '',
    leadId: '',
    branchId: '',
    memberIds: [],
  });

  // Filters & Pagination preserved in URL query params
  const search = searchParams.get('q') ?? '';
  const roleFilter = searchParams.get('role') ?? 'all';
  const statusParam = searchParams.get('status');
  const statusFilter: 'all' | 'active' | 'inactive' =
    statusParam === 'active' || statusParam === 'inactive' ? statusParam : 'all';
  const parsedPage = Number(searchParams.get('page') ?? '1');
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const pageSize = 8;

  const updateFilterParams = (updates: {
    q?: string;
    role?: string;
    status?: 'all' | 'active' | 'inactive';
    page?: number;
  }) => {
    const next = new URLSearchParams(searchParams);
    if (updates.q !== undefined) {
      if (updates.q) next.set('q', updates.q);
      else next.delete('q');
    }
    if (updates.role !== undefined) {
      if (updates.role && updates.role !== 'all') next.set('role', updates.role);
      else next.delete('role');
    }
    if (updates.status !== undefined) {
      if (updates.status && updates.status !== 'all') next.set('status', updates.status);
      else next.delete('status');
    }
    if (updates.page !== undefined) {
      if (updates.page > 1) next.set('page', String(updates.page));
      else next.delete('page');
    }
    setSearchParams(next, { replace: true });
  };

  // View & Add / Edit Employee Modal State
  const [viewEmpId, setViewEmpId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [returnToViewAfterSave, setReturnToViewAfterSave] = useState(false);
  const [draft, setDraft] = useState<EmployeeRecord | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [assignedExecutiveIds, setAssignedExecutiveIds] = useState<string[]>([]);
  const [execAssignSearch, setExecAssignSearch] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [empConfirmPassword, setEmpConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<EmployeeRecord | null>(null);
  const [resendTarget, setResendTarget] = useState<EmployeeRecord | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const viewEmp = useMemo(
    () => (viewEmpId ? employees.find((e) => e.id === viewEmpId) ?? null : null),
    [employees, viewEmpId]
  );

  const roleFilterOptions = useMemo(
    () => Array.from(new Set(employees.map((e) => e.roleLabel))),
    [employees]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (roleFilter !== 'all' && e.roleLabel !== roleFilter) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (q) {
        const hay = `${e.name} ${e.employeeCode} ${e.email} ${e.roleLabel} ${e.designation} ${e.reportingManagerName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, roleFilter, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openViewModal = (employeeId: string) => {
    setViewEmpId(employeeId);
  };

  if (!user || !tenant) return null;

  if (!canViewEmployees) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Employees' }]}
          title="Employees"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Employee Directory Restricted"
              description="Your current role does not grant access to view the employee directory."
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

  const canCreateEmp =
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    (can('employees', 'create') && hasCapability('createEmployees'));
  const canEditEmp =
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    (can('employees', 'edit') && hasCapability('createEmployees'));
  const canManageTeams =
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin' ||
    user.roleCategory === 'sales_manager' ||
    user.roleCategory === 'field_sales_manager' ||
    can('employees', 'create') ||
    can('employees', 'edit');
  const canDeactivateEmp = hasCapability('deactivateEmployees');
  const isCompanyAdmin = user.roleCategory === 'company_admin';

  const openCreateTeam = () => {
    setEditingTeam(null);
    setTeamError(null);
    setTeamMemberSearch('');
    setTeamForm({
      name: '',
      description: '',
      leadId: '',
      branchId: branches[0]?.id ?? '',
      memberIds: [],
    });
    setTeamDrawerOpen(true);
  };

  const openEditTeam = (team: TeamRecord) => {
    setEditingTeam(team);
    setTeamError(null);
    setTeamMemberSearch('');
    setTeamForm({
      name: team.name,
      description: team.description ?? '',
      leadId: team.leadId ?? '',
      branchId: team.branchId ?? branches[0]?.id ?? '',
      memberIds: [...team.memberIds],
    });
    setTeamDrawerOpen(true);
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamForm.name.trim()) {
      setTeamError('Team name is required.');
      return;
    }
    if (teamForm.memberIds.length === 0) {
      setTeamError('Select at least one team member.');
      return;
    }
    setSavingTeam(true);
    setTeamError(null);
    try {
      const body = {
        name: teamForm.name.trim(),
        description: teamForm.description.trim() || null,
        leadId: teamForm.leadId || null,
        branchId: teamForm.branchId || null,
        memberIds: teamForm.memberIds,
      };
      if (editingTeam) {
        await apiRequest(`/teams/${editingTeam.id}`, { method: 'PATCH', body });
        addToast({ title: `Team "${body.name}" updated`, tone: 'success' });
      } else {
        await apiRequest('/teams', { method: 'POST', body });
        addToast({ title: `Team "${body.name}" created`, tone: 'success' });
      }
      setTeamDrawerOpen(false);
      await loadDirectoryData();
    } catch (err) {
      setTeamError(err instanceof ApiError ? err.message : 'Could not save team.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleDeleteTeam = async (team: TeamRecord) => {
    try {
      await apiRequest(`/teams/${team.id}`, { method: 'DELETE' });
      addToast({ title: `Removed team "${team.name}"`, tone: 'warning' });
      await loadDirectoryData();
    } catch (err) {
      addToast({
        title: 'Failed to delete team',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const canModifyTargetUser = (target: EmployeeRecord): boolean => {
    if (user.roleCategory === 'company_super_admin' || user.roleCategory === 'company_admin') {
      return true;
    }
    return canManageRole(target.roleCategory);
  };

  const availableBranches = (() => {
    if (user.roleCategory === 'company_super_admin' || user.roleCategory === 'company_admin') {
      return branches;
    }
    const allowedIds = user.delegationCeiling?.allowedBranchIds;
    if (allowedIds && !allowedIds.includes('*')) {
      const restricted = branches.filter((b) => allowedIds.includes(b.id));
      if (restricted.length > 0) return restricted;
    }
    return branches;
  })();

  const eligibleManagers = employees.filter(
    (e) =>
      e.status === 'active' &&
      e.id !== draft?.id &&
      MANAGER_ROLE_CATEGORIES.has(e.roleCategory)
  );
  const managerOptions =
    eligibleManagers.length > 0
      ? eligibleManagers
      : employees.filter((e) => e.status === 'active' && e.id !== draft?.id);

  const openCreateForm = () => {
    const defaultBranch = availableBranches[0] ?? branches[0];
    const defaultMgr = managerOptions[0];

    setFormMode('create');
    setReturnToViewAfterSave(false);
    setSelectedRoleId('');
    setAssignedExecutiveIds([]);
    setExecAssignSearch('');
    setEmpPassword('');
    setEmpConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setFormError(null);
    setDraft({
      id: '',
      tenantId: activeTenantId,
      environment: 'tenant',
      employeeCode: 'Auto-generated',
      name: '',
      email: '',
      username: '',
      avatarInitials: 'NE',
      phone: '+91 ',
      address: '',
      notes: '',
      branchId: defaultBranch?.id,
      branchName: defaultBranch?.name,
      storeId: undefined,
      storeName: undefined,
      designation: '',
      reportingManagerId: defaultMgr?.id ?? '',
      reportingManagerName: defaultMgr?.name ?? '',
      joiningDate: CRM_TODAY_DATE,
      employmentStatus: 'Permanent',
      invitationStatus: 'Accepted',
      roleCategory: 'field_sales_executive',
      roleLabel: '',
      assignedRoles: [],
      permissions: buildEmptyProfile(),
      status: 'active',
      lastActiveAt: 'New account',
    });
    setFormOpen(true);
  };

  const openEditFromView = (emp: EmployeeRecord, returnToView = true) => {
    const matchedTpl =
      roleTemplates.find(
        (t) => t.category === emp.roleCategory && t.name === emp.roleLabel
      ) ?? roleTemplates.find((t) => t.name === emp.roleLabel)
        ?? roleTemplates.find((t) => t.category === emp.roleCategory);

    setViewEmpId(null);
    setFormMode('edit');
    setReturnToViewAfterSave(returnToView);
    setSelectedRoleId(matchedTpl?.id ?? '');
    setAssignedExecutiveIds(
      employees
        .filter((e) => e.reportingManagerId === emp.id && isSalesExecutiveRole(e.roleCategory))
        .map((e) => e.id)
    );
    setExecAssignSearch('');
    setEmpPassword('');
    setEmpConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setFormError(null);
    setDraft({ ...emp });
    setFormOpen(true);
  };

  const handleSelectRoleTemplate = (templateId: string) => {
    if (!draft) return;
    if (!templateId) {
      setSelectedRoleId('');
      setDraft({
        ...draft,
        roleLabel: '',
        assignedRoles: [],
        permissions: buildEmptyProfile(),
      });
      return;
    }
    const tpl = roleTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    if (!canManageRole(tpl.category)) {
      setFormError(`Access Role "${tpl.name}" is above your delegation limit.`);
      return;
    }
    const nextPerms = isCompanyAdmin
      ? clampProfileToCeiling(tpl.profile, user.delegationCeiling, user.permissions)
      : tpl.profile;

    setFormError(null);
    setSelectedRoleId(tpl.id);
    const isSwitchingExecKind =
      tpl.category !== draft.roleCategory &&
      isSalesExecutiveRole(tpl.category);
    const defaultModesForTpl: SalesWorkingMode[] | undefined = isSalesExecutiveRole(tpl.category)
      ? !isSwitchingExecKind && draft.authorizedWorkingModes && draft.authorizedWorkingModes.length > 0
        ? draft.authorizedWorkingModes
        : tpl.category === 'store_sales_executive' || tpl.id === 'tpl-inhouse-sales'
          ? ['IN_HOUSE']
          : ['FIELD']
      : undefined;
    setDraft({
      ...draft,
      roleCategory: tpl.category,
      roleLabel: tpl.name,
      assignedRoles: [tpl.name],
      permissions: nextPerms,
      authorizedWorkingModes: defaultModesForTpl,
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const trimmedName = draft.name.trim();
    const phoneDigits = to10DigitPhone(draft.phone);
    const trimmedEmail = draft.email.trim();
    const trimmedDesignation = draft.designation.trim();

    if (!trimmedName) {
      setFormError('Full Name is required.');
      return;
    }
    if (!/^\d{10}$/.test(phoneDigits)) {
      setFormError('Mobile Number must include a valid 10-digit number.');
      return;
    }
    if (!trimmedEmail || !/\S+@\S+\.\S+/.test(trimmedEmail)) {
      setFormError('Enter a valid Work Email address.');
      return;
    }
    const mustValidatePassword =
      formMode === 'create' || empPassword.length > 0 || empConfirmPassword.length > 0;
    if (mustValidatePassword) {
      if (empPassword.length < 8) {
        setFormError('Password must be at least 8 characters.');
        return;
      }
      if (!/[A-Z]/.test(empPassword)) {
        setFormError('Password must include at least one uppercase letter.');
        return;
      }
      if (!/[a-z]/.test(empPassword)) {
        setFormError('Password must include at least one lowercase letter.');
        return;
      }
      if (!/[0-9]/.test(empPassword)) {
        setFormError('Password must include at least one number.');
        return;
      }
      if (!/[^A-Za-z0-9]/.test(empPassword)) {
        setFormError('Password must include at least one special character.');
        return;
      }
      if (empPassword !== empConfirmPassword) {
        setFormError('Passwords do not match.');
        return;
      }
    }
    if (!draft.roleLabel) {
      setFormError('Access Role is required.');
      return;
    }
    if (formMode === 'create' && !selectedRoleId) {
      setFormError('Access Role is required.');
      return;
    }
    if (!canManageRole(draft.roleCategory)) {
      setFormError(`Assigning "${draft.roleLabel}" exceeds your Admin delegation limit.`);
      return;
    }

    const isSalesExec = isSalesExecutiveRole(draft.roleCategory);
    const validStoreIdsSet = new Set(stores.map((s) => s.id));
    const authModes: SalesWorkingMode[] = isSalesExec
      ? (draft.authorizedWorkingModes ?? [])
      : [];
    const authStoreIds: string[] = isSalesExec
      ? (draft.authorizedStoreIds ?? []).filter((id) => validStoreIdsSet.has(id))
      : [];

    if (isSalesExec) {
      if (authModes.length === 0) {
        setFormError('Select at least one Authorized Working Mode (In-House Sales or Field Sales).');
        return;
      }
      if (authModes.includes('IN_HOUSE') && authStoreIds.length === 0) {
        setFormError('Select at least one Authorized Store when In-House Sales is enabled.');
        return;
      }
    }

    setFormError(null);
    setSavingEmp(true);

    try {
      let savedId = draft.id;
      if (formMode === 'create') {
        const created = await apiRequest<BackendUserPayload>('/users', {
          method: 'POST',
          body: {
            fullName: trimmedName,
            email: trimmedEmail,
            phone: phoneDigits,
            password: empPassword,
            designation: trimmedDesignation || draft.roleLabel,
            branchId: draft.branchId || null,
            storeId: isSalesExec
              ? (authModes.includes('IN_HOUSE') ? draft.defaultStoreId || authStoreIds[0] || null : null)
              : draft.storeId || null,
            ...(isSalesExec
              ? {
                  authorizedWorkingModes: authModes,
                  defaultWorkingMode: draft.defaultWorkingMode ?? (authModes.length === 1 ? authModes[0] : null),
                  authorizedStoreIds: authModes.includes('IN_HOUSE') ? authStoreIds : [],
                }
              : {}),
            reportingManagerId: draft.reportingManagerId || null,
            ...(draft.roleCategory === 'sales_manager'
              ? { directReportIds: assignedExecutiveIds }
              : {}),
            status: draft.status === 'active' ? 'ACTIVE' : 'INACTIVE',
            roleId: selectedRoleId,
          },
        });
        savedId = created.id;
        addToast({
          title: `Employee "${created.fullName}" created`,
          description: `${created.employeeCode} is ready to sign in.`,
          tone: 'success',
        });
      } else {
        await apiRequest(`/users/${draft.id}`, {
          method: 'PATCH',
          body: {
            fullName: trimmedName,
            phone: phoneDigits,
            designation: trimmedDesignation || draft.roleLabel,
            branchId: draft.branchId || null,
            storeId: isSalesExec
              ? (authModes.includes('IN_HOUSE') ? draft.defaultStoreId || authStoreIds[0] || null : null)
              : draft.storeId || null,
            ...(isSalesExec
              ? {
                  authorizedWorkingModes: authModes,
                  defaultWorkingMode: draft.defaultWorkingMode ?? (authModes.length === 1 ? authModes[0] : null),
                  authorizedStoreIds: authModes.includes('IN_HOUSE') ? authStoreIds : [],
                }
              : {}),
            reportingManagerId: draft.reportingManagerId || null,
            ...(draft.roleCategory === 'sales_manager'
              ? { directReportIds: assignedExecutiveIds }
              : {}),
            status: draft.status === 'active' ? 'ACTIVE' : 'INACTIVE',
            ...(selectedRoleId ? { roleId: selectedRoleId } : {}),
            ...(empPassword ? { password: empPassword } : {}),
          },
        });
        addToast({ title: `Updated ${trimmedName}`, tone: 'success' });
      }

      setFormOpen(false);
      await loadDirectoryData();
      if (returnToViewAfterSave && savedId) {
        setReturnToViewAfterSave(false);
        setViewEmpId(savedId);
      }
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save employee.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleToggleEmployeeStatus = async (emp: EmployeeRecord) => {
    try {
      const nextStatus = emp.status === 'active' ? 'INACTIVE' : 'ACTIVE';
      await apiRequest(`/users/${emp.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      addToast({
        title: `${emp.name} ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}`,
        tone: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      });
      setStatusTarget(null);
      await loadDirectoryData();
    } catch (err) {
      addToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const handleResendInvite = async (emp: EmployeeRecord) => {
    setResendingId(emp.id);
    try {
      await apiRequest(`/users/${emp.id}/resend-invite`, { method: 'POST' });
      addToast({
        title: 'Login invitation sent',
        description: `Activation invite sent to ${emp.email}.`,
        tone: 'success',
      });
      setResendTarget(null);
      await loadDirectoryData();
    } catch (err) {
      addToast({
        title: 'Failed to send invitation',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setResendingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Organization' },
          { label: 'Employees' },
        ]}
        title="Employees & Access Roster"
        description={`Manage employee profiles, designations, reporting lines, role assignments, and permissions inside ${tenant.name}.`}
        badge={<StatusPill tone="accent">{employees.length} Total Staff</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <>
            {activeTab === 'employees' && canCreateEmp && (
              <Button size="sm" onClick={openCreateForm}>
                <Plus className="w-3.5 h-3.5" />
                Add Employee
              </Button>
            )}
            {activeTab === 'teams' && canManageTeams && (
              <Button size="sm" onClick={openCreateTeam}>
                <Plus className="w-3.5 h-3.5" />
                Create Team
              </Button>
            )}
          </>
        }
      />

      {/* Employees & Teams Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('employees')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
            activeTab === 'employees'
              ? 'bg-accent text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Employees ({employees.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('teams')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
            activeTab === 'teams'
              ? 'bg-accent text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Teams ({teams.length})
        </button>
      </div>

      {activeTab === 'employees' ? (
        <>

      {isCompanyAdmin && (
        <div className="rounded-xl border border-amber-200/90 bg-amber-50/80 px-4 py-3 flex items-start gap-2.5 text-[13.5px] text-amber-950">
          <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            <strong className="font-semibold">Delegation Limit Active:</strong> You can assign roles and permissions strictly within your Company Admin ceiling (
            {user.delegationCeiling?.manageableRoleCategories.length
              ? `allowed roles: ${user.delegationCeiling.manageableRoleCategories
                  .map((r) => r.replace(/_/g, ' '))
                  .join(', ')}`
              : 'role assignment restricted'}
            ). Options above your limit are visibly disabled.
          </span>
        </div>
      )}

      {/* Search & Role / Status Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                updateFilterParams({ q: e.target.value, page: 1 });
              }}
              placeholder="Search by employee ID, name, designation, or manager..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-accent/25"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                updateFilterParams({ role: e.target.value, page: 1 });
              }}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Roles</option>
              {roleFilterOptions.map((rl) => (
                <option key={rl} value={rl}>
                  {rl}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                updateFilterParams({
                  status: e.target.value as 'all' | 'active' | 'inactive',
                  page: 1,
                });
              }}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Employees Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading employees and access roster...
          </CardContent>
        ) : paged.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No matching employees"
              description="Try clearing your search or role filters."
            />
          </CardContent>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 pl-4 pr-2.5">Emp Code</th>
                    <th className="py-3 px-2.5">Employee Name</th>
                    <th className="py-3 px-2.5">Reporting Manager</th>
                    <th className="py-3 px-2.5">Branch / Store</th>
                    <th className="py-3 px-2.5">Assigned Role</th>
                    <th className="py-3 px-2.5">Status</th>
                    <th className="py-3 pl-2.5 pr-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paged.map((emp) => {
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 pl-4 pr-2.5 whitespace-nowrap">
                          <span className="font-mono text-[13px] font-semibold text-slate-700">
                            {emp.employeeCode}
                          </span>
                        </td>
                        <td className="py-3 px-2.5">
                          <button
                            type="button"
                            onClick={() => openViewModal(emp.id)}
                            className="flex items-center text-left group"
                          >
                            <span className="text-[14px] font-semibold text-slate-900 group-hover:text-accent transition-colors leading-snug">
                              {emp.name}
                            </span>
                          </button>
                        </td>
                        <td className="py-3 px-2.5">
                          <span className="text-[13.5px] text-slate-700">
                            {emp.reportingManagerName ?? 'Company Owner'}
                          </span>
                        </td>
                        <td className="py-3 px-2.5">
                          <p className="text-[13.5px] font-medium text-slate-800 leading-snug">{emp.branchName ?? 'HQ'}</p>
                          {emp.storeName && (
                            <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug">{emp.storeName}</p>
                          )}
                        </td>
                        <td className="py-3 px-2.5">
                          <span className="text-[13.5px] font-medium text-slate-800">
                            {emp.roleLabel}
                          </span>
                        </td>
                        <td className="py-3 px-2.5">
                          <StatusPill tone={emp.status === 'active' ? 'success' : 'danger'}>
                            {emp.status === 'active' ? 'Active' : 'Inactive'}
                          </StatusPill>
                        </td>
                        <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`View ${emp.name}`}
                            title="View Employee"
                            onClick={() => openViewModal(emp.id)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[13px] font-medium text-slate-600">
                <span>
                  Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of{' '}
                  {filtered.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safePage === 1}
                    onClick={() => updateFilterParams({ page: safePage - 1 })}
                  >
                    Prev
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safePage === totalPages}
                    onClick={() => updateFilterParams({ page: safePage + 1 })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
        </>
      ) : (
        <Card className="overflow-hidden">
          {teams.length === 0 ? (
            <CardContent className="p-6">
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="No teams created yet"
                description="Group employees into teams so managers can assign tasks to an entire team at once."
                action={
                  canManageTeams ? (
                    <Button size="sm" onClick={openCreateTeam}>
                      <Plus className="w-3.5 h-3.5" /> Create Team
                    </Button>
                  ) : undefined
                }
              />
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Team Name</th>
                    <th className="py-3 px-4">Team Lead</th>
                    <th className="py-3 px-4">Members</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teams.map((tm) => {
                    const branchName =
                      branches.find((b) => b.id === tm.branchId)?.name ?? 'All Branches';
                    const memberNames = tm.memberIds
                      .map((id) => employees.find((e) => e.id === id)?.name)
                      .filter(Boolean);
                    return (
                      <tr key={tm.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{tm.name}</p>
                          {tm.description && (
                            <p className="text-xs text-slate-500 mt-0.5">{tm.description}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{tm.leadName ?? '—'}</td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 text-xs">
                            {tm.memberIds.length} member(s)
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {memberNames.join(', ')}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{branchName}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {canManageTeams ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openEditTeam(tm)}
                              >
                                <Edit3 className="w-3.5 h-3.5" /> Edit
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDeleteTeam(tm)}
                                title="Remove team"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              </Button>
                            </div>
                          ) : (
                            <StatusPill tone="neutral" hideIcon>View Only</StatusPill>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Create / Edit Team Drawer */}
      <Drawer
        open={teamDrawerOpen}
        onClose={() => setTeamDrawerOpen(false)}
        title={editingTeam ? 'Edit Team' : 'Create Team'}
        subtitle="Group active employees into a named team for task assignments"
      >
        <form onSubmit={handleSaveTeam} className="space-y-4 text-sm">
          {teamError && (
            <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700">
              {teamError}
            </div>
          )}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Team Name *</label>
            <input
              type="text"
              required
              value={teamForm.name}
              onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
              placeholder="e.g. North Field Team"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Team Lead (Optional)</label>
              <select
                value={teamForm.leadId}
                onChange={(e) => setTeamForm({ ...teamForm, leadId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="">No specific lead</option>
                {employees
                  .filter((e) => e.status === 'active')
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.roleLabel})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Branch</label>
              <select
                value={teamForm.branchId}
                onChange={(e) => setTeamForm({ ...teamForm, branchId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Description (Optional)</label>
            <input
              type="text"
              value={teamForm.description}
              onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
              placeholder="Team focus or territory..."
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block font-semibold text-slate-700">
                Team Members * ({teamForm.memberIds.length} selected)
              </label>
              <input
                type="text"
                value={teamMemberSearch}
                onChange={(e) => setTeamMemberSearch(e.target.value)}
                placeholder="Search employees..."
                className="h-7 px-2.5 rounded-md border border-slate-200 text-xs w-40"
              />
            </div>
            <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
              {employees
                .filter(
                  (e) =>
                    e.status === 'active' &&
                    (!teamMemberSearch.trim() ||
                      e.name.toLowerCase().includes(teamMemberSearch.trim().toLowerCase()) ||
                      e.roleLabel.toLowerCase().includes(teamMemberSearch.trim().toLowerCase()))
                )
                .map((emp) => {
                  const checked = teamForm.memberIds.includes(emp.id);
                  return (
                    <label
                      key={emp.id}
                      className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">{emp.name}</p>
                        <p className="text-slate-500">
                          {emp.roleLabel} • {emp.branchName ?? 'HQ'}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? teamForm.memberIds.filter((id) => id !== emp.id)
                            : [...teamForm.memberIds, emp.id];
                          setTeamForm({ ...teamForm, memberIds: next });
                        }}
                        className="rounded border-slate-300 text-accent"
                      />
                    </label>
                  );
                })}
            </div>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={savingTeam}>
              {savingTeam ? 'Saving...' : editingTeam ? 'Save Team' : 'Create Team'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Centred View Employee Modal (matches Add Employee form structure) */}
      <Drawer
        open={Boolean(viewEmp)}
        onClose={() => setViewEmpId(null)}
        title="View Employee"
        subtitle="Saved employee details, role assignment, and account setup."
        size="md"
        warnOnUnsavedChanges={false}
        footer={(requestClose) => (
          <div className="w-full flex items-center justify-between gap-2">
            <div>
              {viewEmp && canDeactivateEmp && canModifyTargetUser(viewEmp) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={viewEmp.id === user.id}
                  title={
                    viewEmp.id === user.id
                      ? 'You cannot deactivate your own active account'
                      : undefined
                  }
                  onClick={() => {
                    const target = viewEmp;
                    setViewEmpId(null);
                    setStatusTarget(target);
                  }}
                  className={
                    viewEmp.status === 'active'
                      ? 'text-rose-700 border-rose-200 hover:bg-rose-50 hover:border-rose-300'
                      : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50 hover:border-emerald-300'
                  }
                >
                  {viewEmp.status === 'active' ? 'Deactivate' : 'Activate'}
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={requestClose}>
                Close
              </Button>
              {viewEmp && canEditEmp && canModifyTargetUser(viewEmp) && (
                <Button type="button" onClick={() => openEditFromView(viewEmp, true)}>
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Employee
                </Button>
              )}
            </div>
          </div>
        )}
      >
        {viewEmp && (
          <div className="space-y-5 text-sm">
            {/* 1. Basic Information */}
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                Basic Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Full Name</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.name}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Employee ID</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-700 font-mono font-medium flex items-center">
                    {viewEmp.employeeCode}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Mobile Number</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.phone || 'Not provided'}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Work Email</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center break-all">
                    {viewEmp.email || 'Not provided'}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Role & Reporting */}
            <div className="space-y-3 pt-1 border-t border-slate-100">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500 pt-2">
                Role & Reporting
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Designation</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.designation || 'Not provided'}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Access Role</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.roleLabel}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Reporting Manager</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.reportingManagerName || 'Company Owner / Unassigned'}
                  </div>
                </div>
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Branch / Location</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                    {viewEmp.branchName || 'HQ'}
                  </div>
                </div>
                {viewEmp.storeName && (
                  <div className="sm:col-span-2">
                    <span className="block font-semibold text-slate-700 mb-1">Store</span>
                    <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium flex items-center">
                      {viewEmp.storeName}
                    </div>
                  </div>
                )}
                {viewEmp.roleCategory === 'sales_manager' && (() => {
                  const directExecs = employees.filter(
                    (e) => e.reportingManagerId === viewEmp.id && isSalesExecutiveRole(e.roleCategory)
                  );
                  return (
                    <div className="sm:col-span-2">
                      <span className="block font-semibold text-slate-700 mb-1">
                        Assigned Executives ({directExecs.length})
                      </span>
                      <div className="min-h-9 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-900 font-medium">
                        {directExecs.length === 0 ? (
                          <span className="text-slate-500 font-normal">None assigned yet</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {directExecs.map((ex) => (
                              <StatusPill key={ex.id} tone="neutral" hideIcon>
                                {ex.name} ({ex.roleLabel})
                              </StatusPill>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* 3. Account Setup */}
            <div className="space-y-3 pt-1 border-t border-slate-100">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500 pt-2">
                Account Setup
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <span className="block font-semibold text-slate-700 mb-1">Account Status</span>
                  <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center">
                    <StatusPill tone={viewEmp.status === 'active' ? 'success' : 'danger'}>
                      {viewEmp.status === 'active' ? 'Active' : 'Inactive'}
                    </StatusPill>
                  </div>
                </div>
                {viewEmp.invitationStatus && viewEmp.invitationStatus !== 'Not Sent' && (
                  <div>
                    <span className="block font-semibold text-slate-700 mb-1">
                      Invitation Status
                    </span>
                    <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center">
                      <StatusPill
                        tone={
                          viewEmp.invitationStatus === 'Accepted'
                            ? 'success'
                            : viewEmp.invitationStatus === 'Pending Invite'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {viewEmp.invitationStatus}
                      </StatusPill>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Simplified Centred Add / Edit Employee Modal */}
      <Drawer
        open={formOpen && Boolean(draft)}
        onClose={() => {
          setFormOpen(false);
          setReturnToViewAfterSave(false);
        }}
        onDiscard={() => setReturnToViewAfterSave(false)}
        title={formMode === 'create' ? 'Add Employee' : 'Edit Employee'}
        subtitle={
          formMode === 'create'
            ? 'Enter core employee details and assign an access role template.'
            : 'Update core employee details, reporting assignment, and account setup.'
        }
        size="md"
        footer={(requestClose) => (
          <>
            <Button type="button" variant="outline" onClick={requestClose}>
              Cancel
            </Button>
            <Button type="submit" form="employee-editor-form" disabled={savingEmp}>
              <Check className="w-3.5 h-3.5" />
              {savingEmp ? 'Saving...' : formMode === 'create' ? 'Create Employee' : 'Save Changes'}
            </Button>
          </>
        )}
      >
        {draft && (
          <form id="employee-editor-form" onSubmit={handleSaveForm} noValidate className="space-y-5 text-sm">
            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium"
              >
                {formError}
              </div>
            )}

            {/* 1. Basic Information */}
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                Basic Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Full Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => {
                      setDraft({ ...draft, name: e.target.value });
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Priya Menon"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Employee ID</label>
                  <input
                    type="text"
                    readOnly
                    value={draft.employeeCode}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-mono cursor-default"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Mobile Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="tel"
                    value={draft.phone}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const digits = raw.startsWith('+91')
                        ? raw.slice(3).replace(/\D/g, '').slice(0, 10)
                        : raw.replace(/\D/g, '').replace(/^91/, '').slice(0, 10);
                      setDraft({ ...draft, phone: `+91 ${digits}` });
                      if (formError) setFormError(null);
                    }}
                    placeholder="+91 9876543210"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Work Email <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => {
                      setDraft({ ...draft, email: e.target.value });
                      if (formError) setFormError(null);
                    }}
                    placeholder="priya.m@company.com"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            {/* 2. Role and Reporting */}
            {(() => {
              const branchStores = stores.filter((st) => st.branchId === draft.branchId);
              return (
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500 pt-2">
                    Role & Reporting
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Designation</label>
                      <input
                        type="text"
                        value={draft.designation}
                        onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
                        placeholder="e.g. Regional Sales Executive"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Access Role <span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={selectedRoleId}
                        onChange={(e) => handleSelectRoleTemplate(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="">Select access role...</option>
                        {roleTemplates.map((tpl) => {
                          const allowed = canManageRole(tpl.category as RoleCategory);
                          return (
                            <option key={tpl.id} value={tpl.id} disabled={!allowed}>
                              {tpl.name}
                              {!allowed ? ' (Above your limit)' : ''}
                            </option>
                          );
                        })}
                      </select>
                      {isCompanyAdmin && (
                        <p className="text-[12.5px] text-slate-500 mt-1">
                          Permissions inherit from the selected role within your delegation limit.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Reporting Manager
                      </label>
                      <select
                        value={draft.reportingManagerId ?? ''}
                        onChange={(e) => setDraft({ ...draft, reportingManagerId: e.target.value })}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="">Company Owner / Unassigned</option>
                        {managerOptions.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.roleLabel})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Branch / Location
                      </label>
                      <select
                        value={draft.branchId ?? ''}
                        onChange={(e) => {
                          const nextBranchId = e.target.value;
                          const keepStore = stores.some(
                            (st) => st.id === draft.storeId && st.branchId === nextBranchId
                          );
                          setDraft({
                            ...draft,
                            branchId: nextBranchId,
                            storeId: keepStore ? draft.storeId : undefined,
                            storeName: keepStore ? draft.storeName : undefined,
                          });
                        }}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {availableBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    {!isSalesExecutiveRole(draft.roleCategory) && branchStores.length > 0 && (
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Store (Optional)
                        </label>
                        <select
                          value={draft.storeId ?? ''}
                          onChange={(e) =>
                            setDraft({ ...draft, storeId: e.target.value || undefined })
                          }
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                        >
                          <option value="">No specific store</option>
                          {branchStores.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name} ({st.code})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {isSalesExecutiveRole(draft.roleCategory) && (() => {
                      const modes = draft.authorizedWorkingModes ?? [];
                      const hasInHouse = modes.includes('IN_HOUSE');
                      const hasField = modes.includes('FIELD');
                      const authStores = draft.authorizedStoreIds ?? [];
                      const toggleMode = (mode: SalesWorkingMode) => {
                        const nextModes = modes.includes(mode)
                          ? modes.filter((m) => m !== mode)
                          : [...modes, mode];
                        setDraft({
                          ...draft,
                          authorizedWorkingModes: nextModes,
                          defaultWorkingMode:
                            nextModes.length > 1 && draft.defaultWorkingMode && nextModes.includes(draft.defaultWorkingMode)
                              ? draft.defaultWorkingMode
                              : undefined,
                          authorizedStoreIds: nextModes.includes('IN_HOUSE') ? authStores : [],
                          defaultStoreId: nextModes.includes('IN_HOUSE') ? draft.defaultStoreId : undefined,
                        });
                      };
                      const toggleStore = (stId: string) => {
                        const nextStores = authStores.includes(stId)
                          ? authStores.filter((id) => id !== stId)
                          : [...authStores, stId];
                        setDraft({
                          ...draft,
                          authorizedStoreIds: nextStores,
                          defaultStoreId:
                            nextStores.length > 1 && draft.defaultStoreId && nextStores.includes(draft.defaultStoreId)
                              ? draft.defaultStoreId
                              : undefined,
                        });
                      };
                      return (
                        <div className="sm:col-span-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                              Sales Configuration
                            </p>
                            <p className="text-[11.5px] text-slate-500">
                              Authorize working modes and store access for this Sales Executive.
                            </p>
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1.5">
                              Authorized Working Modes <span className="text-rose-600">*</span>
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer text-xs font-medium text-slate-800">
                                <input
                                  type="checkbox"
                                  checked={hasInHouse}
                                  onChange={() => toggleMode('IN_HOUSE')}
                                  className="rounded border-slate-300 text-accent"
                                />
                                <span>In-House Sales</span>
                              </label>
                              <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer text-xs font-medium text-slate-800">
                                <input
                                  type="checkbox"
                                  checked={hasField}
                                  onChange={() => toggleMode('FIELD')}
                                  className="rounded border-slate-300 text-accent"
                                />
                                <span>Field Sales</span>
                              </label>
                            </div>
                          </div>
                          {hasInHouse && (
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1.5">
                                Authorized Stores <span className="text-rose-600">*</span>
                              </label>
                              {stores.length === 0 ? (
                                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                                  No stores configured in Locations. Create a store first.
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                                  {stores.map((st) => (
                                    <label
                                      key={st.id}
                                      className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-white cursor-pointer text-xs text-slate-800"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={authStores.includes(st.id)}
                                        onChange={() => toggleStore(st.id)}
                                        className="rounded border-slate-300 text-accent"
                                      />
                                      <span className="truncate">{st.name} ({st.code})</span>
                                    </label>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          {(modes.length > 1 || (hasInHouse && authStores.length > 1)) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              {modes.length > 1 && (
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-1">
                                    Default Working Mode (Optional)
                                  </label>
                                  <select
                                    value={draft.defaultWorkingMode ?? ''}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        defaultWorkingMode: (e.target.value || undefined) as SalesWorkingMode | undefined,
                                      })
                                    }
                                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
                                  >
                                    <option value="">Ask on Login</option>
                                    <option value="IN_HOUSE">In-House Sales</option>
                                    <option value="FIELD">Field Sales</option>
                                  </select>
                                </div>
                              )}
                              {hasInHouse && authStores.length > 1 && (
                                <div>
                                  <label className="block font-semibold text-slate-700 mb-1">
                                    Default Store (Optional)
                                  </label>
                                  <select
                                    value={draft.defaultStoreId ?? ''}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        defaultStoreId: e.target.value || undefined,
                                      })
                                    }
                                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
                                  >
                                    <option value="">Ask on Login</option>
                                    {stores
                                      .filter((st) => authStores.includes(st.id))
                                      .map((st) => (
                                        <option key={st.id} value={st.id}>
                                          {st.name} ({st.code})
                                        </option>
                                      ))}
                                  </select>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {draft.roleCategory === 'sales_manager' && (() => {
                      const q = execAssignSearch.trim().toLowerCase();
                      const selectableExecs = employees.filter(
                        (e) =>
                          e.status === 'active' &&
                          e.id !== draft.id &&
                          isSalesExecutiveRole(e.roleCategory) &&
                          (!q ||
                            e.name.toLowerCase().includes(q) ||
                            e.roleLabel.toLowerCase().includes(q) ||
                            (e.storeName ?? '').toLowerCase().includes(q) ||
                            (e.branchName ?? '').toLowerCase().includes(q))
                      );
                      return (
                        <div className="sm:col-span-2 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-slate-800">
                                Assign Field & Store Executives ({assignedExecutiveIds.length} selected)
                              </p>
                              <p className="text-[11.5px] text-slate-500">
                                Select executives managed directly by this Sales Manager.
                              </p>
                            </div>
                            <input
                              type="text"
                              value={execAssignSearch}
                              onChange={(e) => setExecAssignSearch(e.target.value)}
                              placeholder="Search executive..."
                              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:w-44"
                            />
                          </div>
                          {selectableExecs.length === 0 ? (
                            <p className="text-xs text-slate-500 py-2">
                              No active Field or Store Executives available.
                            </p>
                          ) : (
                            <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
                              {selectableExecs.map((ex) => {
                                const checked = assignedExecutiveIds.includes(ex.id);
                                const otherMgr =
                                  ex.reportingManagerId && ex.reportingManagerId !== draft.id
                                    ? ex.reportingManagerName || 'Another Manager'
                                    : null;
                                return (
                                  <label
                                    key={ex.id}
                                    className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer text-xs"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-semibold text-slate-900 truncate">
                                        {ex.name}{' '}
                                        <span className="font-normal text-slate-500">
                                          • {ex.roleLabel}
                                        </span>
                                      </p>
                                      <p className="text-[11px] text-slate-500 truncate">
                                        {ex.storeName || ex.branchName || 'HQ'}
                                        {otherMgr ? ` • Currently: ${otherMgr}` : ''}
                                      </p>
                                    </div>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setAssignedExecutiveIds((prev) =>
                                          checked
                                            ? prev.filter((id) => id !== ex.id)
                                            : [...prev, ex.id]
                                        )
                                      }
                                      className="rounded border-slate-300 text-accent shrink-0"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })()}

            {/* 3. Account Setup */}
            <div className="space-y-3 pt-1 border-t border-slate-100">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500 pt-2">
                Account Setup
              </h3>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Account Status</label>
                <select
                  value={draft.status}
                  onChange={(e) =>
                    setDraft({ ...draft, status: e.target.value as 'active' | 'inactive' })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Password {formMode === 'create' && <span className="text-rose-600">*</span>}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={empPassword}
                      onChange={(e) => {
                        setEmpPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder={
                        formMode === 'edit'
                          ? 'Leave blank to keep current password'
                          : 'Create login password'
                      }
                      className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Confirm Password {formMode === 'create' && <span className="text-rose-600">*</span>}
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={empConfirmPassword}
                      onChange={(e) => {
                        setEmpConfirmPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="Re-enter password"
                      className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
              {(formMode === 'create' || empPassword.length > 0 || empConfirmPassword.length > 0) && (
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/80 grid grid-cols-2 gap-1.5 text-[11.5px]">
                    {[
                    { ok: empPassword.length >= 8, label: 'At least 8 characters' },
                    { ok: /[A-Z]/.test(empPassword), label: '1 uppercase letter' },
                    { ok: /[a-z]/.test(empPassword), label: '1 lowercase letter' },
                    { ok: /[0-9]/.test(empPassword), label: '1 number' },
                    { ok: /[^A-Za-z0-9]/.test(empPassword), label: '1 special character' },
                    {
                      ok: empPassword.length > 0 && empPassword === empConfirmPassword,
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
              <p className="text-[12.5px] text-slate-500">
                Employee can sign in immediately using their Work Email and this password.
              </p>
            </div>
          </form>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={() => statusTarget && handleToggleEmployeeStatus(statusTarget)}
        title={
          statusTarget?.status === 'active'
            ? `Deactivate ${statusTarget.name}?`
            : `Activate ${statusTarget?.name}?`
        }
        description={
          statusTarget?.status === 'active'
            ? 'Deactivating this employee immediately revokes their workspace login access while preserving historical transactions and audit records.'
            : 'Activating this employee restores their workspace login access with their currently assigned role and permissions.'
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
        tone={statusTarget?.status === 'active' ? 'danger' : 'primary'}
      />

      <ConfirmDialog
        open={Boolean(resendTarget)}
        onClose={() => setResendTarget(null)}
        onConfirm={() => {
          if (!resendTarget || resendingId) return;
          void handleResendInvite(resendTarget);
        }}
        title="Resend login invitation to this employee?"
        description={`This will send a fresh onboarding setup link to ${resendTarget?.name} (${resendTarget?.email || resendTarget?.username}) and update the invitation status to Pending Invite.`}
        confirmLabel="Resend Invite"
        tone="primary"
      />
    </div>
  );
};
