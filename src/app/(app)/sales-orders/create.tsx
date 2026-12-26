import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CreateSalesOrderScreen } from '@/screens/sales-executive/sales/CreateSalesOrderScreen';

export default function CreateSalesOrderRoute() {
  return (
    <PermissionGuard module="sales_orders" action="create" title="Create Sales Order">
      <CreateSalesOrderScreen />
    </PermissionGuard>
  );
}
