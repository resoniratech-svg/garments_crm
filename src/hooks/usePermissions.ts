import { useMemo } from 'react';
import {
  canAccessModule,
  canViewSensitiveField,
  getModuleScope,
  hasSpecialCapability,
  isSalesExecutiveRole,
  isSalesManagerRole,
} from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { DataScope, ModuleKey, PermissionAction, SensitiveField, SpecialCapability } from '@/types/erp';

export function usePermissions() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const activeTenant = useAuthStore((s) => s.activeTenant);
  const employees = useAuthStore((s) => s.employees);

  const directReportIds = useMemo(() => {
    if (!currentUser) return [];
    return employees.filter((e) => e.reportingManagerId === currentUser.id).map((e) => e.id);
  }, [currentUser, employees]);

  return useMemo(
    () => ({
      user: currentUser,
      tenant: activeTenant,
      directReportIds,
      isManager: isSalesManagerRole(currentUser?.roleCategory),
      isExecutive: isSalesExecutiveRole(currentUser?.roleCategory),
      accent: activeTenant?.theme.accent ?? '#4F46E5',
      accentSoft: activeTenant?.theme.accentSoft ?? '#EEF2FF',
      accentBorder: activeTenant?.theme.accentBorder ?? '#C7D2FE',
      accentFg: activeTenant?.theme.accentFg ?? '#3730A3',
      can: (module: ModuleKey, action: PermissionAction = 'view') =>
        canAccessModule(currentUser, module, action, activeTenant),
      scopeOf: (module: ModuleKey): DataScope | null => getModuleScope(currentUser, module),
      canSeeSensitive: (field: SensitiveField) => canViewSensitiveField(currentUser, field),
      hasCapability: (cap: SpecialCapability) => hasSpecialCapability(currentUser, cap),
    }),
    [currentUser, activeTenant, directReportIds]
  );
}
