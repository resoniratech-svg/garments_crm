import { useMemo } from 'react';
import {
  DataScope,
  ModuleKey,
  PermissionAction,
  RoleCategory,
  SensitiveField,
  SpecialCapability,
} from '@/types/erp';
import { useAppStore } from '@/store/useAppStore';
import {
  canAccessModule,
  canManageRoleCategory,
  canViewSensitiveField,
  getModuleScope,
  hasSpecialCapability,
  isWithinDelegationCeiling,
} from '@/services/permissions';

export function usePermissions() {
  const currentUser = useAppStore((s) => s.currentUser);
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const environment = useAppStore((s) => s.environment);
  const tenants = useAppStore((s) => s.tenants);
  const tenantEmployees = useAppStore((s) => s.tenantEmployees);

  const activeTenant = environment === 'tenant' ? tenants[activeTenantId] ?? null : null;
  const directReportIds = useMemo(() => {
    if (!currentUser || environment !== 'tenant') return [];
    const list = tenantEmployees[activeTenantId] ?? [];
    return list
      .filter((e) => e.reportingManagerId === currentUser.id)
      .map((e) => e.id);
  }, [currentUser, environment, tenantEmployees, activeTenantId]);

  return useMemo(
    () => ({
      user: currentUser,
      tenant: activeTenant,
      directReportIds,
      can: (module: ModuleKey, action: PermissionAction = 'view') =>
        canAccessModule(currentUser, module, action, activeTenant),
      scopeOf: (module: ModuleKey): DataScope | null =>
        getModuleScope(currentUser, module),
      canSeeSensitive: (field: SensitiveField) =>
        canViewSensitiveField(currentUser, field),
      hasCapability: (capability: SpecialCapability) =>
        hasSpecialCapability(currentUser, capability),
      canManageRole: (targetCategory: RoleCategory) =>
        canManageRoleCategory(currentUser, targetCategory),
      withinCeiling: (module: ModuleKey, action: PermissionAction, scope: DataScope) =>
        currentUser?.roleCategory === 'company_super_admin'
          ? true
          : isWithinDelegationCeiling(currentUser?.delegationCeiling, module, action, scope),
    }),
    [currentUser, activeTenant, directReportIds]
  );
}
