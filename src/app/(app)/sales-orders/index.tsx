import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { SalesOrdersScreen } from '@/screens/sales-executive/sales/SalesOrdersScreen';

export default function SalesOrdersRoute() {
  const { isManager } = usePermissions();
  return (
    <PermissionGuard module="sales_orders" title="Sales Orders">
      <SalesOrdersScreen title={isManager ? 'Team Sales Orders' : 'Sales Orders'} />
    </PermissionGuard>
  );
}
