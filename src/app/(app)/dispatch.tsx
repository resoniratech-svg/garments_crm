import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { DispatchScreen } from '@/screens/sales-manager/sales/DispatchScreen';

export default function DispatchRoute() {
  return (
    <PermissionGuard module="dispatch" title="Dispatch">
      <DispatchScreen />
    </PermissionGuard>
  );
}
