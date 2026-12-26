import React from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { ModuleKey, PermissionAction } from '@/types/erp';

interface PermissionGuardProps {
  module: ModuleKey;
  action?: PermissionAction;
  title?: string;
  children: React.ReactNode;
}

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  module,
  action = 'view',
  title,
  children,
}) => {
  const { can } = usePermissions();
  if (!can(module, action)) {
    return <AccessDeniedScreen moduleName={title ?? module} />;
  }
  return <>{children}</>;
};
