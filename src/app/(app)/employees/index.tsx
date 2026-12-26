import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { TeamDirectoryScreen } from '@/screens/sales-manager/team/TeamDirectoryScreen';

export default function EmployeesRoute() {
  return (
    <PermissionGuard module="employees" title="Team Directory">
      <TeamDirectoryScreen showBack />
    </PermissionGuard>
  );
}
