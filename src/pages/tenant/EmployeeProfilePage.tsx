import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  Mail,
  Paperclip,
  Shield,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { CRM_TODAY_DATE, deriveTaskStatus } from '@/data/crmOpsData';
import {
  DATA_SCOPE_LABELS,
  PERMISSION_MATRIX_MODULES,
  SENSITIVE_FIELD_META,
  SPECIAL_CAPABILITY_META,
  buildEmptyProfile,
  clampProfileToCeiling,
} from '@/services/permissions';
import {
  EmployeeRecord,
  OrgStore,
  PermissionProfile,
  RoleCategory,
  RoleTemplate,
  TenantBranch,
} from '@/types/erp';
import {
  type BackendBranchPayload,
  type BackendRolePayload,
  type BackendStorePayload,
  type BackendUserPayload,
  backendBranchToTenantBranch,
  backendRoleToRoleTemplate,
  backendStoreToOrgStore,
  backendUserToEmployeeRecord,
  computeUserPermissionOverrides,
  to10DigitPhone,
} from '@/services/rbacMapper';
import { PermissionMatrixEditor } from '@/components/permissions/PermissionMatrixEditor';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Drawer,
  EmptyState,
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

export const EmployeeProfilePage: React.FC = () => {
  const { employeeId } = useParams<{ employeeId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const fromSearch = (location.state as { fromSearch?: string } | null)?.fromSearch ?? '';
  const backPath = `/employees${fromSearch}`;

  const attendanceRecords = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const tenantTasks = useAppStore((s) => s.tenantTasks[s.activeTenantId] ?? []);
  const tenantCalls = useAppStore((s) => s.tenantCalls[s.activeTenantId] ?? []);
  const tenantVisits = useAppStore((s) => s.tenantVisits[s.activeTenantId] ?? []);
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const permissionHistory = useAppStore((s) => s.tenantPermissionHistory[s.activeTenantId] ?? []);
  const auditLogs = useAppStore((s) => s.tenantAuditLogs[s.activeTenantId] ?? []);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, canSeeSensitive, hasCapability, canManageRole } = usePermissions();
  const canViewEmployees = can('employees', 'view');

  const [emp, setEmp] = useState<EmployeeRecord | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [branches, setBranches] = useState<TenantBranch[]>(tenant?.branches ?? []);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [rawRoles, setRawRoles] = useState<BackendRolePayload[]>([]);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplate[]>([]);
  const [availablePermCodes, setAvailablePermCodes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [editDraft, setEditDraft] = useState<EmployeeRecord | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editingPerms, setEditingPerms] = useState<PermissionProfile | null>(null);

  const [activityFrom, setActivityFrom] = useState('2026-12-01');
  const [activityTo, setActivityTo] = useState('2026-12-15');

  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [resendConfirmOpen, setResendConfirmOpen] = useState(false);

  const loadEmployeeProfile = useCallback(async () => {
    if (!canViewEmployees || !employeeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [userRes, usersRes, rolesRes, permsRes, branchesRes, storesRes] = await Promise.all([
        apiRequest<BackendUserPayload>(`/users/${employeeId}`),
        apiRequest<BackendUserPayload[]>('/users').catch(() => []),
        apiRequest<BackendRolePayload[]>('/roles').catch(() => []),
        apiRequest<Array<{ code: string }>>('/permissions').catch(() => []),
        apiRequest<BackendBranchPayload[]>('/branches').catch(() => []),
        apiRequest<BackendStorePayload[]>('/stores').catch(() => []),
      ]);

      const roleMap = new Map<string, BackendRolePayload>();
      for (const r of rolesRes ?? []) {
        roleMap.set(r.id, r);
        roleMap.set(r.code, r);
      }

      setRawRoles(rolesRes ?? []);
      setRoleTemplates((rolesRes ?? []).map(backendRoleToRoleTemplate));
      setAvailablePermCodes(new Set((permsRes ?? []).map((p) => p.code)));
      setEmployees((usersRes ?? []).map((u) => backendUserToEmployeeRecord(u, roleMap)));
      if (Array.isArray(branchesRes) && branchesRes.length > 0) {
        setBranches(branchesRes.map(backendBranchToTenantBranch));
      }
      setStores((storesRes ?? []).map(backendStoreToOrgStore));

      const mappedEmp = backendUserToEmployeeRecord(userRes, roleMap);
      setEmp(mappedEmp);
      setEditingPerms(mappedEmp.permissions);
    } catch (err) {
      setEmp(null);
      if (!(err instanceof ApiError && err.status === 404)) {
        addToast({
          title: 'Failed to load employee profile',
          description: err instanceof ApiError ? err.message : 'Unexpected server error',
          tone: 'error',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [canViewEmployees, employeeId, addToast]);

  useEffect(() => {
    loadEmployeeProfile();
  }, [loadEmployeeProfile]);

  if (!user || !tenant) return null;

  if (!canViewEmployees) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Organization' },
            { label: 'Employees', to: backPath },
            { label: 'Employee Profile' },
          ]}
          title="Employee Profile"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Employee Profile Restricted"
              description="Your current role does not grant access to view employee records."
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

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Organization' },
            { label: 'Employees', to: backPath },
            { label: 'Employee Profile' },
          ]}
          title="Employee Profile"
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading employee profile...
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!emp) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: 'Organization' },
            { label: 'Employees', to: backPath },
            { label: 'Employee Profile' },
          ]}
          title="Employee Profile"
          onNavigate={(to) => navigate(to)}
          actions={
            <Button variant="outline" size="sm" onClick={() => navigate(backPath)}>
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Employees
            </Button>
          }
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="Employee Not Found"
              description="This employee record does not exist inside the active company workspace."
              action={
                <Button size="sm" onClick={() => navigate(backPath)}>
                  Back to Employees
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const canEditEmp = can('employees', 'edit') && hasCapability('createEmployees');
  const canDeactivateEmp = hasCapability('deactivateEmployees');
  const canDelegate = hasCapability('delegatePermissions');
  const isCompanyAdmin = user.roleCategory === 'company_admin';
  const canMonitorActivity =
    user.roleCategory === 'company_super_admin' || hasCapability('monitorActivity');
  const canViewAudit = can('audit_logs', 'view') || canMonitorActivity;

  const modifiable = (() => {
    if (user.roleCategory === 'company_super_admin') return true;
    if (emp.roleCategory === 'company_super_admin' || emp.roleCategory === 'company_admin') {
      return false;
    }
    return canManageRole(emp.roleCategory);
  })();

  const availableBranches = (() => {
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
      e.id !== emp.id &&
      MANAGER_ROLE_CATEGORIES.has(e.roleCategory)
  );
  const managerOptions =
    eligibleManagers.length > 0
      ? eligibleManagers
      : employees.filter((e) => e.status === 'active' && e.id !== emp.id);

  const startEditMode = () => {
    const matchedTpl =
      roleTemplates.find(
        (r) => r.category === emp.roleCategory && r.name === emp.roleLabel
      ) ?? roleTemplates.find((r) => r.category === emp.roleCategory);
    setSelectedRoleId(matchedTpl?.id ?? '');
    setEditError(null);
    setEditDraft({ ...emp });
    setEditMode(true);
  };

  const cancelEditMode = () => {
    setEditMode(false);
    setEditDraft(null);
    setEditError(null);
  };

  const handleEditRoleSelect = (templateId: string) => {
    if (!editDraft) return;
    if (!templateId) {
      setSelectedRoleId('');
      setEditDraft({
        ...editDraft,
        roleLabel: '',
        assignedRoles: [],
        permissions: buildEmptyProfile(),
      });
      return;
    }
    const tpl = roleTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    if (!canManageRole(tpl.category)) {
      setEditError(`Access Role "${tpl.name}" is above your delegation limit.`);
      return;
    }
    const nextPerms = isCompanyAdmin
      ? clampProfileToCeiling(tpl.profile, user.delegationCeiling, user.permissions)
      : tpl.profile;

    setEditError(null);
    setSelectedRoleId(tpl.id);
    setEditDraft({
      ...editDraft,
      roleCategory: tpl.category,
      roleLabel: tpl.name,
      assignedRoles: [tpl.name],
      permissions: nextPerms,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;

    const trimmedName = editDraft.name.trim();
    const phoneDigits = to10DigitPhone(editDraft.phone);
    const trimmedEmail = editDraft.email.trim();
    const trimmedDesignation = editDraft.designation.trim();

    if (!trimmedName) {
      setEditError('Full Name is required.');
      return;
    }
    if (!/^\d{10}$/.test(phoneDigits)) {
      setEditError('Mobile Number must contain 10 digits.');
      return;
    }
    if (trimmedEmail && !/\S+@\S+\.\S+/.test(trimmedEmail)) {
      setEditError('Enter a valid Work Email address.');
      return;
    }
    if (!editDraft.roleLabel) {
      setEditError('Access Role is required.');
      return;
    }
    if (!canManageRole(editDraft.roleCategory)) {
      setEditError(`Assigning "${editDraft.roleLabel}" exceeds your delegation limit.`);
      return;
    }

    setEditError(null);
    setSaving(true);
    try {
      await apiRequest(`/users/${emp.id}`, {
        method: 'PATCH',
        body: {
          fullName: trimmedName,
          phone: phoneDigits,
          designation: trimmedDesignation || editDraft.roleLabel,
          branchId: editDraft.branchId || null,
          storeId: editDraft.storeId || null,
          reportingManagerId: editDraft.reportingManagerId || null,
          status: editDraft.status === 'active' ? 'ACTIVE' : 'INACTIVE',
          ...(selectedRoleId ? { roleId: selectedRoleId } : {}),
        },
      });
      addToast({ title: `Updated ${trimmedName}`, tone: 'success' });
      setEditMode(false);
      setEditDraft(null);
      await loadEmployeeProfile();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePermissionOverrides = async () => {
    if (!editingPerms) return;
    setSaving(true);
    try {
      const baseRole = rawRoles.find(
        (r) => r.name === emp.roleLabel || r.code === emp.assignedRoles[0]
      );
      const overrides = computeUserPermissionOverrides({
        baseRolePermissions: baseRole?.permissions ?? [],
        targetProfile: editingPerms,
        availablePermissionCodes: availablePermCodes,
      });
      await apiRequest(`/users/${emp.id}/permissions`, {
        method: 'PUT',
        body: { overrides },
      });
      addToast({ title: `Permission overrides saved for ${emp.name}`, tone: 'success' });
      await loadEmployeeProfile();
    } catch (err) {
      addToast({
        title: 'Failed to save permission overrides',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    setSaving(true);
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
      setStatusConfirmOpen(false);
      await loadEmployeeProfile();
    } catch (err) {
      addToast({
        title: 'Failed to update status',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResendInvite = async () => {
    setSaving(true);
    try {
      await apiRequest(`/users/${emp.id}/resend-invite`, { method: 'POST' });
      addToast({
        title: 'Invitation sent',
        description: `Fresh onboarding invitation issued to ${emp.email}.`,
        tone: 'success',
      });
      setResendConfirmOpen(false);
      await loadEmployeeProfile();
    } catch (err) {
      addToast({
        title: 'Failed to send invitation',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  // Activity data filtered by date range (when permitted)
  const inRange = (dateStr?: string) => {
    const d = dateStr || CRM_TODAY_DATE;
    return (!activityFrom || d >= activityFrom) && (!activityTo || d <= activityTo);
  };

  const empAttendance = canMonitorActivity
    ? attendanceRecords.filter((a) => a.employeeId === emp.id && inRange(a.date))
    : [];
  const empTasks = canMonitorActivity
    ? tenantTasks
        .filter((t) => t.assigneeId === emp.id && inRange(t.dueDate))
        .map((t) => ({ ...t, derivedStatus: deriveTaskStatus(t, CRM_TODAY_DATE) }))
    : [];
  const empCalls = canMonitorActivity
    ? tenantCalls.filter(
        (c) => c.employeeId === emp.id && inRange(c.callDate ?? CRM_TODAY_DATE)
      )
    : [];
  const empVisits = canMonitorActivity
    ? tenantVisits.filter((v) => v.employeeId === emp.id && inRange(v.plannedDate))
    : [];
  const empMeetings = canMonitorActivity
    ? activities.filter(
        (a) => a.type === 'meeting' && a.employeeId === emp.id && inRange(a.date)
      )
    : [];

  const relevantAuditEntries = canViewAudit
    ? [
        ...permissionHistory
          .filter(
            (h) =>
              h.targetName === emp.name ||
              h.actorName === emp.name ||
              h.summary.includes(emp.employeeCode)
          )
          .map((h) => ({
            id: h.id,
            title: h.action,
            detail: h.summary,
            actor: `${h.actorName} (${h.actorRole})`,
            timestamp: h.timestamp,
            category: h.category,
          })),
        ...auditLogs
          .filter(
            (l) =>
              l.userName === emp.name ||
              l.recordRef.includes(emp.name) ||
              l.recordRef.includes(emp.employeeCode) ||
              l.changeSummary.includes(emp.name)
          )
          .map((l) => ({
            id: l.id,
            title: `${l.action} • ${l.module}`,
            detail: l.changeSummary,
            actor: `${l.userName} (${l.userRole})`,
            timestamp: l.timestamp,
            category: l.recordRef,
          })),
      ].slice(0, 8)
    : [];

  // Role & Access summary filtered strictly by signed-in user's permission authority
  const canViewFinancePerms =
    user.roleCategory === 'company_super_admin' || hasCapability('viewFinancialInfo');
  const canViewSalesReportPerms =
    user.roleCategory === 'company_super_admin' || hasCapability('viewSalesReports');

  const SALES_AND_FINANCE_MODULES = new Set([
    'sales_targets',
    'quotations',
    'sales_orders',
    'invoices',
    'payments',
    'customer_ledger',
    'pos_billing',
    'sales_returns',
    'daily_closing',
  ]);

  const grantedModuleEntries = PERMISSION_MATRIX_MODULES.map((m) => ({
    meta: m,
    grant: emp.permissions.modules[m.key],
  }))
    .filter((entry) => Boolean(entry.grant && entry.grant.actions.length > 0))
    .filter(({ meta }) => {
      if (user.roleCategory === 'company_super_admin') return true;
      if (!can(meta.key, 'view')) return false;
      if (meta.key === 'reports' && !canViewSalesReportPerms && !canViewFinancePerms) {
        return false;
      }
      if (
        SALES_AND_FINANCE_MODULES.has(meta.key) &&
        !canViewFinancePerms &&
        !canViewSalesReportPerms
      ) {
        return false;
      }
      return true;
    });

  const uniqueScopes = Array.from(
    new Set(
      grantedModuleEntries
        .map((g) => g.grant?.scope)
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    )
  );

  const grantedSensitiveFields = canViewFinancePerms
    ? SENSITIVE_FIELD_META.filter(
        (f) => Boolean(emp.permissions.sensitiveFields[f.key]) && canSeeSensitive(f.key)
      )
    : [];
  const grantedCapabilities = SPECIAL_CAPABILITY_META.filter((c) => {
    if (!emp.permissions.specialCapabilities[c.key]) return false;
    if (user.roleCategory === 'company_super_admin') return true;
    if (c.key === 'viewFinancialInfo' && !canViewFinancePerms) return false;
    if (c.key === 'viewSalesReports' && !canViewSalesReportPerms) return false;
    return true;
  });

  const canResendInvite =
    canEditEmp &&
    modifiable &&
    (emp.invitationStatus === 'Pending Invite' || emp.invitationStatus === 'Expired');
  const canToggleStatus = canDeactivateEmp && modifiable && emp.id !== user.id;
  const canEditSection = canEditEmp && modifiable;

  const invitationTone =
    emp.invitationStatus === 'Accepted'
      ? 'success'
      : emp.invitationStatus === 'Pending Invite'
      ? 'warning'
      : emp.invitationStatus === 'Expired'
      ? 'danger'
      : 'neutral';

  const invitationSentLabel =
    emp.invitationStatus === 'Not Sent'
      ? null
      : emp.invitationSentDate ??
        (emp.invitationStatus === 'Accepted' ? emp.joiningDate || null : CRM_TODAY_DATE);

  const hasAdditionalDetails = Boolean(
    emp.joiningDate || emp.employmentStatus || emp.address?.trim() || emp.notes?.trim()
  );

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Organization' },
          { label: 'Employees', to: backPath },
          { label: 'Employee Profile' },
        ]}
        title={emp.name}
        description={`${emp.employeeCode} • ${emp.designation} • ${emp.roleLabel}`}
        badge={
          <StatusPill tone={emp.status === 'active' ? 'success' : 'danger'}>
            {emp.status === 'active' ? 'Active' : 'Deactivated'}
          </StatusPill>
        }
        onNavigate={(to) => navigate(to)}
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate(backPath)}>
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Employees
          </Button>
        }
      />

      {/* A. Basic Employee Information */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Basic Employee Information</CardTitle>
            <CardDescription>
              Identity and contact details recorded for {emp.name}
            </CardDescription>
          </div>
          <div className="w-9 h-9 rounded-lg bg-accent text-white font-bold text-xs flex items-center justify-center">
            {emp.avatarInitials}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Full Name</p>
              <p className="font-semibold text-slate-900 mt-0.5">{emp.name}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Employee ID</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">{emp.employeeCode}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Mobile Number</p>
              <p className="font-semibold text-slate-900 mt-0.5">{emp.phone || 'Not provided'}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Work Email</p>
              <p className="font-semibold text-slate-900 mt-0.5 break-all">
                {emp.email || 'Not provided'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* B. Role & Reporting */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Role & Reporting</CardTitle>
            <CardDescription>
              Job designation, assigned access role, reporting line, and location assignment
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Designation</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {emp.designation || 'Not provided'}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Assigned Access Role</p>
              <p className="font-semibold text-slate-900 mt-0.5">{emp.roleLabel}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Reporting Manager</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {emp.reportingManagerName || 'Company Owner / Unassigned'}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Branch / Location</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {emp.branchName || 'Not assigned'}
              </p>
            </div>
            {emp.storeName && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                <p className="text-[13px] font-medium text-slate-600">Store</p>
                <p className="font-semibold text-slate-900 mt-0.5">{emp.storeName}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* C. Account Setup */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Account Setup</CardTitle>
            <CardDescription>
              Login identity, current account status, and workspace invitation tracking
            </CardDescription>
          </div>
          <KeyRound className="w-4 h-4 text-slate-400" />
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Account Status</p>
              <div className="mt-1">
                <StatusPill tone={emp.status === 'active' ? 'success' : 'danger'}>
                  {emp.status === 'active' ? 'Active' : 'Deactivated'}
                </StatusPill>
              </div>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Login Email</p>
              <p className="font-semibold text-slate-900 mt-0.5 break-all">
                {emp.email || 'Not configured'}
              </p>
              <p className="text-[12.5px] font-mono text-slate-600 mt-0.5">@{emp.username}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Invitation Status</p>
              <div className="mt-1">
                <StatusPill tone={invitationTone}>{emp.invitationStatus}</StatusPill>
              </div>
            </div>
            {invitationSentLabel && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                <p className="text-[13px] font-medium text-slate-600">Invitation Sent Date</p>
                <p className="font-semibold text-slate-900 mt-0.5">{invitationSentLabel}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* D. Additional Employee Information */}
      {hasAdditionalDetails && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Additional Employee Information</CardTitle>
              <CardDescription>
                Employment engagement details and administrative notes
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {emp.joiningDate && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <p className="text-[13px] font-medium text-slate-600">Joining Date</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{emp.joiningDate}</p>
                </div>
              )}
              {emp.employmentStatus && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <p className="text-[13px] font-medium text-slate-600">Employment Type</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{emp.employmentStatus}</p>
                </div>
              )}
              {emp.address?.trim() && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 sm:col-span-2 lg:col-span-1">
                  <p className="text-[13px] font-medium text-slate-600">Address</p>
                  <p className="font-medium text-slate-800 mt-0.5">{emp.address}</p>
                </div>
              )}
            </div>
            {emp.notes?.trim() && (
              <div className="p-3.5 rounded-xl border border-slate-200">
                <p className="text-[13px] font-medium text-slate-600">Notes</p>
                <p className="text-slate-800 mt-0.5">{emp.notes}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* B. Role & Access */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Role & Access</CardTitle>
            <CardDescription>
              Assigned role template, accessible modules, data scope, and authorized permission overrides
            </CardDescription>
          </div>
          <StatusPill tone="accent" hideIcon>
            <Shield className="w-3.5 h-3.5" />
            {emp.roleLabel}
          </StatusPill>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Assigned Role</p>
              <p className="font-semibold text-slate-900 mt-0.5">{emp.roleLabel}</p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Accessible Modules</p>
              <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                {grantedModuleEntries.length} Authorized Module
                {grantedModuleEntries.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
              <p className="text-[13px] font-medium text-slate-600">Data Scope</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {uniqueScopes.length > 0
                  ? uniqueScopes.map((s) => DATA_SCOPE_LABELS[s]).join(', ')
                  : 'Own Records'}
              </p>
            </div>
          </div>

          {/* Accessible Modules & Assigned Permissions Breakdown */}
          <div className="space-y-2.5">
            <h4 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
              Accessible Modules & Assigned Permissions
            </h4>
            {grantedModuleEntries.length === 0 ? (
              <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                No module permissions granted.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {grantedModuleEntries.map(({ meta, grant }) => (
                  <div
                    key={meta.key}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{meta.label}</p>
                      <p className="text-[12.5px] text-slate-600 mt-0.5 capitalize">
                        Actions: {grant?.actions.join(', ')}
                      </p>
                    </div>
                    <StatusPill tone="neutral" hideIcon>
                      {DATA_SCOPE_LABELS[grant?.scope ?? 'own']}
                    </StatusPill>
                  </div>
                ))}
              </div>
            )}
          </div>

          {((canViewFinancePerms && grantedSensitiveFields.length > 0) ||
            grantedCapabilities.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {canViewFinancePerms && (
                <div className="space-y-2">
                  <h4 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                    Sensitive Field Visibility
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {grantedSensitiveFields.length === 0 ? (
                      <span className="text-[13px] text-slate-500">No sensitive financial access</span>
                    ) : (
                      grantedSensitiveFields.map((f) => (
                        <StatusPill key={f.key} tone="warning" hideIcon>
                          {f.label}
                        </StatusPill>
                      ))
                    )}
                  </div>
                </div>
              )}
              {grantedCapabilities.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">
                    Special Capabilities
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {grantedCapabilities.map((c) => (
                      <StatusPill key={c.key} tone="info" hideIcon>
                        {c.label}
                      </StatusPill>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Individual Permission Overrides (shown cleanly when authorized) */}
          {canDelegate && modifiable && editingPerms && (
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Individual Permission Overrides
                  </h4>
                  <p className="text-[13px] text-slate-600">
                    Customize employee-level modules, actions, and scopes within your delegated authority
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={handleSavePermissionOverrides}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Permission Overrides'}
                </Button>
              </div>
              <PermissionMatrixEditor
                profile={editingPerms}
                onChange={setEditingPerms}
                ceiling={isCompanyAdmin ? user.delegationCeiling : undefined}
                actorProfile={isCompanyAdmin ? user.permissions : undefined}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Activity History */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Activity History</CardTitle>
            <CardDescription>
              Employee tasks, attendance records, field interactions, and relevant audit events
            </CardDescription>
          </div>
          <Calendar className="w-4 h-4 text-slate-400" />
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          {!canMonitorActivity && !canViewAudit ? (
            <div className="p-4 rounded-xl border border-dashed border-slate-200 text-slate-600 flex items-center gap-2.5">
              <Lock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                Your current role does not hold activity monitoring or audit log permissions.
              </span>
            </div>
          ) : (
            <>
              {canMonitorActivity && (
                <>
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-700">Date Range:</span>
                      <input
                        type="date"
                        value={activityFrom}
                        onChange={(e) => setActivityFrom(e.target.value)}
                        aria-label="Activity from date"
                        className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-mono"
                      />
                      <span className="text-slate-400">to</span>
                      <input
                        type="date"
                        value={activityTo}
                        onChange={(e) => setActivityTo(e.target.value)}
                        aria-label="Activity to date"
                        className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white font-mono"
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setActivityFrom('2026-12-01');
                        setActivityTo('2026-12-15');
                      }}
                    >
                      Reset Range
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {can('attendance', 'view') && (
                      <div className="p-3 rounded-xl border border-slate-200 bg-white">
                        <p className="text-[13px] text-slate-500">Attendance</p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                          {empAttendance.length}
                        </p>
                      </div>
                    )}
                    {can('tasks', 'view') && (
                      <div className="p-3 rounded-xl border border-slate-200 bg-white">
                        <p className="text-[13px] text-slate-500">Tasks</p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                          {empTasks.length}
                        </p>
                      </div>
                    )}
                    {can('visits', 'view') && (
                      <div className="p-3 rounded-xl border border-slate-200 bg-white">
                        <p className="text-[13px] text-slate-500">Field Visits</p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                          {empVisits.length}
                        </p>
                      </div>
                    )}
                    {can('calls', 'view') && (
                      <div className="p-3 rounded-xl border border-slate-200 bg-white">
                        <p className="text-[13px] text-slate-500">Calls</p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                          {empCalls.length}
                        </p>
                      </div>
                    )}
                    {can('calendar', 'view') && (
                      <div className="p-3 rounded-xl border border-slate-200 bg-white">
                        <p className="text-[13px] text-slate-500">Meetings</p>
                        <p className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
                          {empMeetings.length}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {can('attendance', 'view') && (
                      <div className="space-y-2">
                        <p className="font-semibold text-slate-800">
                          Attendance Records ({empAttendance.length})
                        </p>
                        {empAttendance.length === 0 ? (
                          <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                            No attendance records in selected date range.
                          </p>
                        ) : (
                          empAttendance.map((a) => (
                            <div
                              key={a.id}
                              className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <div>
                                <p className="font-semibold text-slate-900">
                                  {a.date} • {a.checkInTime} → {a.checkOutTime ?? 'Active'}
                                </p>
                                <p className="text-[13px] text-slate-600">
                                  {a.branchName} • {a.locationStatus}
                                </p>
                              </div>
                              <StatusPill
                                tone={
                                  a.status === 'Present' || a.status === 'Checked Out'
                                    ? 'success'
                                    : a.status === 'Missed Check-Out'
                                    ? 'danger'
                                    : 'warning'
                                }
                                hideIcon
                              >
                                {a.status}
                              </StatusPill>
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {can('tasks', 'view') && (
                      <div className="space-y-2">
                        <p className="font-semibold text-slate-800">
                          Assigned Task Activity ({empTasks.length})
                        </p>
                        {empTasks.length === 0 ? (
                          <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                            No assigned tasks in selected date range.
                          </p>
                        ) : (
                          empTasks.map((t) => (
                            <div
                              key={t.id}
                              className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">{t.title}</p>
                                <p className="text-[13px] text-slate-600 flex items-center gap-1.5">
                                  <span>
                                    Due {t.dueDate} {t.dueTime}
                                  </span>
                                  {t.attachments.length > 0 && <Paperclip className="w-3 h-3" />}
                                </p>
                              </div>
                              <StatusPill
                                tone={
                                  t.derivedStatus === 'Overdue'
                                    ? 'danger'
                                    : t.derivedStatus === 'Completed'
                                    ? 'success'
                                    : 'info'
                                }
                                hideIcon
                              >
                                {t.derivedStatus}
                              </StatusPill>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {(can('visits', 'view') || can('calls', 'view') || can('calendar', 'view')) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {can('visits', 'view') && (
                        <div className="space-y-2">
                          <p className="font-semibold text-slate-800">
                            Field Visits ({empVisits.length})
                          </p>
                          {empVisits.length === 0 ? (
                            <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                              No field visits in range.
                            </p>
                          ) : (
                            empVisits.map((v) => (
                              <div
                                key={v.id}
                                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">
                                    {v.customerName} — {v.purpose}
                                  </p>
                                  <p className="text-[13px] text-slate-600">
                                    {v.plannedDate} {v.plannedTime}
                                    {v.outcome ? ` • ${v.outcome}` : ''}
                                  </p>
                                </div>
                                <StatusPill
                                  tone={v.status === 'Completed' ? 'success' : 'info'}
                                  hideIcon
                                >
                                  {v.status}
                                </StatusPill>
                              </div>
                            ))
                          )}
                        </div>
                      )}

                      {can('calls', 'view') && (
                        <div className="space-y-2">
                          <p className="font-semibold text-slate-800">
                            Logged Calls ({empCalls.length})
                          </p>
                          {empCalls.length === 0 ? (
                            <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                              No call logs in range.
                            </p>
                          ) : (
                            empCalls.map((c) => (
                              <div
                                key={c.id}
                                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">
                                    {c.customerName} ({c.durationLabel})
                                  </p>
                                  <p className="text-[13px] text-slate-600 truncate">
                                    {c.callDate ?? CRM_TODAY_DATE} • {c.remarks}
                                  </p>
                                </div>
                                <StatusPill
                                  tone={c.outcome === 'Connected' ? 'success' : 'warning'}
                                  hideIcon
                                >
                                  {c.outcome}
                                </StatusPill>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {canViewAudit && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="font-semibold text-slate-800">
                    Relevant Audit History ({relevantAuditEntries.length})
                  </p>
                  {relevantAuditEntries.length === 0 ? (
                    <p className="text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                      No audit events recorded for this employee.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {relevantAuditEntries.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/40 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">{ev.title}</p>
                            <p className="text-[13px] text-slate-600 mt-0.5">{ev.detail}</p>
                            <p className="text-[12.5px] text-slate-500 mt-0.5">
                              Actor: {ev.actor}
                            </p>
                          </div>
                          <span className="text-[12.5px] text-slate-500 whitespace-nowrap shrink-0">
                            {ev.timestamp}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Bottom Action Section (Permission & Delegation Gated) */}
      <Card>
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-[16px] font-semibold text-slate-900">Employee Actions</h3>
            <p className="text-[13px] text-slate-600 mt-0.5">
              {canEditSection || canToggleStatus || canResendInvite
                ? 'Administrative actions available within your delegated authority'
                : 'Navigation and read-only profile controls'}
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <Button type="button" variant="outline" onClick={() => navigate(backPath)}>
              <ArrowLeft className="w-4 h-4" />
              Back to Employees
            </Button>
            {canEditSection && (
              <Button type="button" variant="outline" onClick={startEditMode}>
                <Edit3 className="w-4 h-4" />
                Edit Employee
              </Button>
            )}
            {canResendInvite && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setResendConfirmOpen(true)}
              >
                <Mail className="w-4 h-4" />
                Resend Invitation
              </Button>
            )}
            {canToggleStatus && (
              <Button
                type="button"
                variant={emp.status === 'active' ? 'danger' : 'primary'}
                onClick={() => setStatusConfirmOpen(true)}
              >
                {emp.status === 'active' ? (
                  <>
                    <UserMinus className="w-4 h-4" />
                    Deactivate
                  </>
                ) : (
                  <>
                    <UserCheck className="w-4 h-4" />
                    Activate
                  </>
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Prefilled Centred Edit Employee Modal */}
      <Drawer
        open={editMode && Boolean(editDraft)}
        onClose={cancelEditMode}
        title={`Edit Employee: ${editDraft?.name ?? ''}`}
        subtitle="Update employee details, reporting assignment, and account setup."
        size="md"
        footer={(requestClose) => (
          <>
            <Button type="button" variant="outline" onClick={requestClose}>
              Cancel
            </Button>
            <Button type="submit" form="employee-profile-edit-form">
              <Check className="w-3.5 h-3.5" />
              Save Changes
            </Button>
          </>
        )}
      >
        {editDraft && (
          <form
            id="employee-profile-edit-form"
            onSubmit={handleSaveEdit}
            noValidate
            className="space-y-5 text-sm"
          >
            {editError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium"
              >
                {editError}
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
                    value={editDraft.name}
                    onChange={(e) => {
                      setEditDraft({ ...editDraft, name: e.target.value });
                      if (editError) setEditError(null);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Employee ID</label>
                  <input
                    type="text"
                    readOnly
                    value={editDraft.employeeCode}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-mono cursor-default"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Mobile Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="tel"
                    value={editDraft.phone}
                    onChange={(e) => {
                      setEditDraft({ ...editDraft, phone: e.target.value });
                      if (editError) setEditError(null);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Work Email</label>
                  <input
                    type="email"
                    value={editDraft.email}
                    onChange={(e) => {
                      setEditDraft({ ...editDraft, email: e.target.value });
                      if (editError) setEditError(null);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            {/* 2. Role & Reporting */}
            {(() => {
              const branchStores = stores.filter((st) => st.branchId === editDraft.branchId);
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
                        value={editDraft.designation}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, designation: e.target.value })
                        }
                        className="w-full h-9 px-3 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Access Role <span className="text-rose-600">*</span>
                      </label>
                      <select
                        value={selectedRoleId}
                        onChange={(e) => handleEditRoleSelect(e.target.value)}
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
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Reporting Manager
                      </label>
                      <select
                        value={editDraft.reportingManagerId ?? ''}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            reportingManagerId: e.target.value,
                          })
                        }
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
                        value={editDraft.branchId ?? ''}
                        onChange={(e) => {
                          const nextBranchId = e.target.value;
                          const keepStore = stores.some(
                            (st) => st.id === editDraft.storeId && st.branchId === nextBranchId
                          );
                          setEditDraft({
                            ...editDraft,
                            branchId: nextBranchId,
                            storeId: keepStore ? editDraft.storeId : undefined,
                            storeName: keepStore ? editDraft.storeName : undefined,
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
                    {branchStores.length > 0 && (
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          Store (Optional)
                        </label>
                        <select
                          value={editDraft.storeId ?? ''}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              storeId: e.target.value || undefined,
                            })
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
                  </div>
                </div>
              );
            })()}

            {/* 3. Account & Additional Details */}
            <div className="space-y-3 pt-1 border-t border-slate-100">
              <h3 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500 pt-2">
                Account & Employment Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Account Status</label>
                  <select
                    value={editDraft.status}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        status: e.target.value as 'active' | 'inactive',
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={editDraft.joiningDate}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, joiningDate: e.target.value })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Employment Type
                  </label>
                  <select
                    value={editDraft.employmentStatus}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        employmentStatus: e.target.value as EmployeeRecord['employmentStatus'],
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="Permanent">Permanent</option>
                    <option value="Probation">Probation</option>
                    <option value="Contract">Contract</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={editDraft.address}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, address: e.target.value })
                    }
                    placeholder="Street, city, postal code..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={editDraft.notes ?? ''}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, notes: e.target.value })
                    }
                    placeholder="Additional remarks or onboarding notes..."
                    className="w-full p-2.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>
          </form>
        )}
      </Drawer>

      {/* Activate / Deactivate Confirmation */}
      <ConfirmDialog
        open={statusConfirmOpen}
        onClose={() => !saving && setStatusConfirmOpen(false)}
        onConfirm={handleToggleStatus}
        title={emp.status === 'active' ? `Deactivate ${emp.name}?` : `Activate ${emp.name}?`}
        description={
          emp.status === 'active'
            ? 'Deactivating this employee immediately revokes their workspace login access while preserving historical transactions and audit records.'
            : 'Activating this employee restores their workspace login access with their currently assigned role and permissions.'
        }
        confirmLabel={emp.status === 'active' ? 'Deactivate' : 'Activate'}
        tone={emp.status === 'active' ? 'danger' : 'primary'}
      />

      {/* Resend Invitation Confirmation */}
      <ConfirmDialog
        open={resendConfirmOpen}
        onClose={() => !saving && setResendConfirmOpen(false)}
        onConfirm={handleResendInvite}
        title={`Resend invitation to ${emp.name}?`}
        description={`This will issue a new onboarding setup link to ${emp.email || emp.username} and refresh the invitation status to Pending Invite.`}
        confirmLabel="Resend Invitation"
        tone="primary"
      />
    </div>
  );
};
