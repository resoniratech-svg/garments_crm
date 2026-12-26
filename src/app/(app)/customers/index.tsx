import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { CustomersListScreen } from '@/screens/sales-executive/customers/CustomersListScreen';

export default function CustomersRoute() {
  const { isManager } = usePermissions();
  return (
    <PermissionGuard module="customers" title="Customers">
      <CustomersListScreen title={isManager ? 'Team Customers' : 'Customers'} />
    </PermissionGuard>
  );
}
