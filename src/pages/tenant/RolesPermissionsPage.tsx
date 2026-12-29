import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Shield,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { EmployeeRecord, PermissionProfile, RoleCategory, RoleTemplate } from '@/types/erp';
import { buildEmptyProfile, clampProfileToCeiling } from '@/services/permissions';
import {
  type BackendRolePayload,
  type BackendUserPayload,
  backendRoleToRoleTemplate,
  backendUserToEmployeeRecord,
  computeUserPermissionOverrides,
  profileToBackendPermissions,
} from '@/services/rbacMapper';
import { PermissionMatrixEditor } from '@/components/permissions/PermissionMatrixEditor';
import { AuthorityHierarchyDiagram } from '@/components/permissions/AuthorityHierarchyDiagram';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

export const RolesPermissionsPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, hasCapability, canManageRole } = usePermissions();
  const canViewRoles = can('roles_permissions', 'view');

  const [rawRoles, setRawRoles] = useState<BackendRolePayload[]>([]);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplate[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [availablePermCodes, setAvailablePermCodes] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [activeTab, setActiveTab] = useState<'roles' | 'preview'>('roles');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [matrixDraftProfile, setMatrixDraftProfile] = useState<PermissionProfile>(buildEmptyProfile());

  const loadRbacData = useCallback(
    async (keepSelectionId?: string) => {
      if (!canViewRoles) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [rolesRes, permsRes, usersRes] = await Promise.all([
          apiRequest<BackendRolePayload[]>('/roles'),
          apiRequest<Array<{ code: string }>>('/permissions'),
          apiRequest<BackendUserPayload[]>('/users').catch(() => []),
        ]);

        const permSet = new Set((permsRes ?? []).map((p) => p.code));
        setAvailablePermCodes(permSet);
        setRawRoles(rolesRes ?? []);

        const templates = (rolesRes ?? []).map(backendRoleToRoleTemplate);
        setRoleTemplates(templates);

        const roleMap = new Map<string, BackendRolePayload>();
        for (const r of rolesRes ?? []) {
          roleMap.set(r.id, r);
          roleMap.set(r.code, r);
        }
        const mappedEmployees = (usersRes ?? []).map((u) => backendUserToEmployeeRecord(u, roleMap));
        setEmployees(mappedEmployees);

        const targetRole =
          (keepSelectionId ? templates.find((t) => t.id === keepSelectionId) : undefined) ??
          templates[0];
        if (targetRole && !selectedEmpId) {
          setSelectedRoleId(targetRole.id);
          setMatrixDraftProfile(targetRole.profile);
        }
      } catch (err) {
        addToast({
          title: 'Failed to load roles and permissions',
          description: err instanceof ApiError ? err.message : 'Unexpected server error',
          tone: 'error',
        });
      } finally {
        setLoading(false);
      }
    },
    [canViewRoles, addToast, selectedEmpId]
  );

  useEffect(() => {
    loadRbacData();
  }, [activeTenantId, canViewRoles]);

  // Employee options for override selector inside Role Templates & Matrix
  const editableEmployees = useMemo(
    () =>
      employees.filter(
        (e) => e.roleCategory !== 'company_super_admin' && e.roleCategory !== 'company_admin'
      ),
    [employees]
  );

  // Custom role modal (header fields only — no permission matrix)
  const [customDrawerOpen, setCustomDrawerOpen] = useState(false);
  const [customRoleName, setCustomRoleName] = useState('');
  const [customRoleDesc, setCustomRoleDesc] = useState('');
  const [customBaseTemplateId, setCustomBaseTemplateId] = useState<string>('');
  const [customError, setCustomError] = useState<string | null>(null);

  if (!user || !tenant) return null;

  if (!canViewRoles) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Roles & Permissions' }]}
          title="Roles & Permissions"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Roles & Permissions Restricted"
              description="Your current role does not have permission to view or manage role matrices."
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

  const isCompanyAdmin = user.roleCategory === 'company_admin';
  const canDelegate = hasCapability('delegatePermissions');
  const selectedRole = roleTemplates.find((r) => r.id === selectedRoleId) ?? roleTemplates[0];
  const selectedEmp = selectedEmpId
    ? editableEmployees.find((e) => e.id === selectedEmpId) ?? null
    : null;

  const isEmployeeMode = Boolean(selectedEmp);

  const selectRole = (tpl: RoleTemplate) => {
    setSelectedEmpId('');
    setSelectedRoleId(tpl.id);
    setMatrixDraftProfile(
      isCompanyAdmin
        ? clampProfileToCeiling(tpl.profile, user.delegationCeiling, user.permissions)
        : tpl.profile
    );
  };

  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    if (!empId) {
      if (selectedRole) {
        setMatrixDraftProfile(
          isCompanyAdmin
            ? clampProfileToCeiling(selectedRole.profile, user.delegationCeiling, user.permissions)
            : selectedRole.profile
        );
      }
      return;
    }
    const found = editableEmployees.find((e) => e.id === empId);
    if (found) {
      setMatrixDraftProfile(
        isCompanyAdmin
          ? clampProfileToCeiling(found.permissions, user.delegationCeiling, user.permissions)
          : found.permissions
      );
    }
  };

  const handleResetEmployeeToRoleDefault = () => {
    if (!selectedEmp) return;
    const matchedTpl =
      roleTemplates.find(
        (t) => t.category === selectedEmp.roleCategory && t.name === selectedEmp.roleLabel
      ) ?? roleTemplates.find((t) => t.category === selectedEmp.roleCategory);
    if (!matchedTpl) return;
    setMatrixDraftProfile(
      isCompanyAdmin
        ? clampProfileToCeiling(matchedTpl.profile, user.delegationCeiling, user.permissions)
        : matchedTpl.profile
    );
  };

  const handleSaveMatrixChanges = async () => {
    setSaving(true);
    try {
      if (selectedEmp) {
        const baseRole = rawRoles.find(
          (r) => r.name === selectedEmp.roleLabel || r.code === selectedEmp.assignedRoles[0]
        );
        const overrides = computeUserPermissionOverrides({
          baseRolePermissions: baseRole?.permissions ?? [],
          targetProfile: matrixDraftProfile,
          availablePermissionCodes: availablePermCodes,
        });
        await apiRequest(`/users/${selectedEmp.id}/permissions`, {
          method: 'PUT',
          body: { overrides },
        });
        addToast({
          title: `Permissions updated for ${selectedEmp.name}`,
          tone: 'success',
        });
        await loadRbacData(selectedRoleId);
        return;
      }
      if (!selectedRole) return;
      const { permissions, fieldPermissions } = profileToBackendPermissions(
        matrixDraftProfile,
        availablePermCodes
      );
      await apiRequest(`/roles/${selectedRole.id}`, {
        method: 'PUT',
        body: { permissions, fieldPermissions },
      });
      addToast({
        title: `${selectedRole.name} template saved`,
        tone: 'success',
      });
      await loadRbacData(selectedRole.id);
    } catch (err) {
      addToast({
        title: 'Failed to save permissions',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const baselineProfile = selectedEmp
    ? isCompanyAdmin
      ? clampProfileToCeiling(selectedEmp.permissions, user.delegationCeiling, user.permissions)
      : selectedEmp.permissions
    : selectedRole
    ? isCompanyAdmin
      ? clampProfileToCeiling(selectedRole.profile, user.delegationCeiling, user.permissions)
      : selectedRole.profile
    : buildEmptyProfile();

  const hasUnsavedMatrixChanges =
    JSON.stringify(matrixDraftProfile) !== JSON.stringify(baselineProfile);

  const canEditCurrentTarget = selectedEmp
    ? canDelegate && canManageRole(selectedEmp.roleCategory)
    : Boolean(
        canDelegate &&
          selectedRole &&
          (user.roleCategory === 'company_super_admin' ||
            selectedRole.category === 'custom' ||
            canManageRole(selectedRole.category))
      );

  const lockedMessage = !canDelegate
    ? 'Permission delegation is disabled for your Admin account.'
    : selectedEmp && !canManageRole(selectedEmp.roleCategory)
    ? `Your Admin role limit does not cover "${selectedEmp.roleLabel}".`
    : !selectedEmp &&
      isCompanyAdmin &&
      selectedRole?.category !== 'custom' &&
      !canManageRole(selectedRole?.category ?? 'custom')
    ? `Role "${selectedRole?.name}" is outside your manageable role types.`
    : undefined;

  const openCustomRoleModal = () => {
    setCustomRoleName('');
    setCustomRoleDesc('');
    setCustomBaseTemplateId('');
    setCustomError(null);
    setCustomDrawerOpen(true);
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customRoleName.trim();
    if (!trimmedName) {
      setCustomError('Role Name is required.');
      return;
    }
    const duplicate = roleTemplates.some(
      (r) => r.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      setCustomError(`A role named "${trimmedName}" already exists in ${tenant.name}.`);
      return;
    }

    let starterProfile: PermissionProfile = {
      ...buildEmptyProfile(),
      modules: { dashboard: { actions: ['view'], scope: 'own' } },
    };

    if (customBaseTemplateId) {
      const baseTpl = roleTemplates.find((t) => t.id === customBaseTemplateId);
      if (baseTpl) {
        if (
          isCompanyAdmin &&
          baseTpl.category !== 'custom' &&
          !canManageRole(baseTpl.category)
        ) {
          setCustomError(`Base role "${baseTpl.name}" exceeds your Admin delegation limit.`);
          return;
        }
        starterProfile = isCompanyAdmin
          ? clampProfileToCeiling(baseTpl.profile, user.delegationCeiling, user.permissions)
          : baseTpl.profile;
      }
    }

    const { permissions, fieldPermissions } = profileToBackendPermissions(
      starterProfile,
      availablePermCodes
    );

    setSaving(true);
    try {
      const created = await apiRequest<BackendRolePayload>('/roles', {
        method: 'POST',
        body: {
          name: trimmedName,
          description:
            customRoleDesc.trim() || 'Custom operational role within company authority',
          baseRoleId: customBaseTemplateId || null,
          permissions,
          fieldPermissions,
        },
      });
      const newTpl = backendRoleToRoleTemplate(created);
      addToast({ title: `Custom role "${created.name}" created`, tone: 'success' });
      setSelectedEmpId('');
      setSelectedRoleId(newTpl.id);
      setMatrixDraftProfile(newTpl.profile);
      setActiveTab('roles');
      setCustomDrawerOpen(false);
      setCustomRoleName('');
      setCustomRoleDesc('');
      setCustomBaseTemplateId('');
      setCustomError(null);
      await loadRbacData(newTpl.id);
    } catch (err) {
      setCustomError(err instanceof ApiError ? err.message : 'Could not create custom role');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Organization' },
          { label: 'Roles & Permissions' },
        ]}
        title="Roles, Permission Matrix & Access Preview"
        description="Configure role templates, enforce delegation ceilings, and simulate effective permissions across tiers."
        badge={
          <StatusPill tone={isCompanyAdmin ? 'warning' : 'accent'}>
            {isCompanyAdmin ? 'Admin Ceiling Enforced' : 'Company Super Admin Authority'}
          </StatusPill>
        }
        onNavigate={(to) => navigate(to)}
        actions={
          canDelegate && (
            <Button size="sm" onClick={openCustomRoleModal}>
              <Plus className="w-3.5 h-3.5" />
              New Custom Role
            </Button>
          )
        }
      />

      {/* Tabs (Role Templates & Matrix + Access Preview & Hierarchy) */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-px overflow-x-auto">
        {[
          { id: 'roles' as const, label: 'Role Templates & Matrix', icon: Shield },
          { id: 'preview' as const, label: 'Access Preview & Hierarchy', icon: Eye },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-semibold border-b-2 transition-colors whitespace-nowrap',
                activeTab === tab.id
                  ? 'border-accent text-accent-fg'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              )}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Role Templates & Matrix (with integrated Employee Override dropdown) */}
      {activeTab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-4">
            <CardHeader>
              <div>
                <CardTitle>Role Templates</CardTitle>
                <CardDescription>Editable starting points & custom roles</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {loading ? (
                <p className="py-6 text-center text-xs text-slate-500">Loading role templates...</p>
              ) : (
                roleTemplates.map((tpl) => {
                const selected = !isEmployeeMode && tpl.id === selectedRole?.id;
                const manageable =
                  user.roleCategory === 'company_super_admin' ||
                  tpl.category === 'custom' ||
                  canManageRole(tpl.category);
                const staffCount = employees.filter(
                  (e) =>
                    (e.roleCategory === tpl.category && e.roleLabel === tpl.name) ||
                    (tpl.category !== 'custom' && e.roleCategory === tpl.category)
                ).length;

                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => selectRole(tpl)}
                    className={cn(
                      'w-full p-3 rounded-xl border text-left transition-all',
                      selected
                        ? 'bg-accent-soft border-accent-border ring-1 ring-accent'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-slate-900 truncate">
                        {tpl.name}
                      </span>
                      {!manageable ? (
                        <StatusPill tone="locked">Locked</StatusPill>
                      ) : tpl.isSystemTemplate ? (
                        <StatusPill tone="neutral" hideIcon>Standard</StatusPill>
                      ) : (
                        <StatusPill tone="accent" hideIcon>Custom</StatusPill>
                      )}
                    </div>
                    <p className="text-[13px] text-slate-600 mt-1 line-clamp-2">{tpl.description}</p>
                    <p className="text-[12px] text-slate-500 mt-1.5 font-medium">
                      {staffCount} {staffCount === 1 ? 'employee' : 'employees'} assigned
                    </p>
                  </button>
                );
              })
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-8">
            <CardHeader className="flex-wrap">
              <div>
                <CardTitle>
                  {selectedEmp
                    ? `${selectedEmp.name} — Employee Permission Override`
                    : `${selectedRole?.name} — Permission Matrix`}
                </CardTitle>
                <CardDescription>
                  {selectedEmp
                    ? `Fine-tune individual permissions (${selectedEmp.employeeCode} • ${selectedEmp.roleLabel})`
                    : selectedRole?.description}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {hasUnsavedMatrixChanges && canEditCurrentTarget && (
                  <StatusPill tone="warning" hideIcon>
                    Unsaved changes
                  </StatusPill>
                )}
                {canEditCurrentTarget && (
                  <Button size="sm" disabled={saving || loading} onClick={handleSaveMatrixChanges}>
                    {selectedEmp ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {saving ? 'Saving...' : `Save for ${selectedEmp.name}`}
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        {saving ? 'Saving...' : 'Save Template'}
                      </>
                    )}
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Integrated Employee Selector Bar */}
              <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label
                    htmlFor="roles-matrix-employee-select"
                    className="block text-[13.5px] font-semibold text-slate-700 mb-1"
                  >
                    Employee
                  </label>
                  <select
                    id="roles-matrix-employee-select"
                    value={selectedEmp?.id ?? ''}
                    onChange={(e) => handleSelectEmployee(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-900"
                  >
                    <option value="">
                      Role Template Default — {selectedRole?.name ?? 'Template'}
                    </option>
                    {editableEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.employeeCode}) — {emp.roleLabel}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedEmp ? (
                  <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-slate-200/70">
                    <div className="flex items-center gap-4 flex-wrap text-[13px] text-slate-600">
                      <span>
                        Branch: <strong className="text-slate-900">{selectedEmp.branchName ?? 'HQ'}</strong>
                      </span>
                      <span>
                        Designation: <strong className="text-slate-900">{selectedEmp.designation}</strong>
                      </span>
                    </div>
                    {canEditCurrentTarget && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleResetEmployeeToRoleDefault}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset to Role Default
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-slate-500">
                    Editing role template defaults. Pick an employee above to configure individual overrides.
                  </p>
                )}
              </div>

              <PermissionMatrixEditor
                profile={matrixDraftProfile}
                onChange={setMatrixDraftProfile}
                ceiling={isCompanyAdmin ? user.delegationCeiling : undefined}
                actorProfile={isCompanyAdmin ? user.permissions : undefined}
                readOnly={!canEditCurrentTarget}
                lockedMessage={lockedMessage}
                hideDataScope
                hideSecondarySections
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tab 2: Access Preview & Authority Hierarchy */}
      {activeTab === 'preview' && (
        <AuthorityHierarchyDiagram employees={employees} roleTemplates={roleTemplates} />
      )}

      {/* Custom Role Builder Modal (Header Fields Only — Permissions Edited in Main Matrix) */}
      <Drawer
        open={customDrawerOpen}
        onClose={() => setCustomDrawerOpen(false)}
        onDiscard={() => {
          setCustomRoleName('');
          setCustomRoleDesc('');
          setCustomBaseTemplateId('');
          setCustomError(null);
        }}
        title="New Custom Role"
        subtitle={
          isCompanyAdmin
            ? 'Create a custom role template within your Admin delegation ceiling.'
            : 'Create a reusable custom role template, then fine-tune permissions in the matrix.'
        }
        size="md"
        footer={(requestClose) => (
          <>
            <Button type="button" variant="outline" onClick={requestClose}>
              Cancel
            </Button>
            <Button type="submit" form="create-custom-role-form" disabled={saving}>
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Creating...' : 'Create Custom Role'}
            </Button>
          </>
        )}
      >
        <form
          id="create-custom-role-form"
          onSubmit={handleCreateCustomRole}
          noValidate
          className="space-y-4 text-sm"
        >
          {customError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium"
            >
              {customError}
            </div>
          )}

          <div>
            <label
              htmlFor="custom-role-name"
              className="block font-semibold text-slate-700 mb-1"
            >
              Role Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="custom-role-name"
              type="text"
              value={customRoleName}
              onChange={(e) => {
                setCustomRoleName(e.target.value);
                if (customError) setCustomError(null);
              }}
              placeholder="e.g. Regional Territory Coordinator"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>

          <div>
            <label
              htmlFor="custom-role-base-template"
              className="block font-semibold text-slate-700 mb-1"
            >
              Start From Template
            </label>
            <select
              id="custom-role-base-template"
              value={customBaseTemplateId}
              onChange={(e) => {
                setCustomBaseTemplateId(e.target.value);
                if (customError) setCustomError(null);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Blank (Minimal Dashboard View)</option>
              {roleTemplates.map((tpl) => {
                const allowed =
                  !isCompanyAdmin ||
                  tpl.category === 'custom' ||
                  canManageRole(tpl.category as RoleCategory);
                return (
                  <option key={tpl.id} value={tpl.id} disabled={!allowed}>
                    {tpl.name}
                    {!allowed ? ' (Above your limit)' : ''}
                  </option>
                );
              })}
            </select>
            <p className="text-[12.5px] text-slate-500 mt-1">
              Initializes permissions from a template within your authority; fine-tune them in the Role Templates & Matrix panel after creation.
            </p>
          </div>

          <div>
            <label
              htmlFor="custom-role-description"
              className="block font-semibold text-slate-700 mb-1"
            >
              Description
            </label>
            <textarea
              id="custom-role-description"
              rows={3}
              value={customRoleDesc}
              onChange={(e) => setCustomRoleDesc(e.target.value)}
              placeholder="Short summary of role responsibilities..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
        </form>
      </Drawer>
    </div>
  );
};
