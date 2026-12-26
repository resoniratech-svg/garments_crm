import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { SalesTargetsScreen } from '@/screens/sales-executive/sales/SalesTargetsScreen';

export default function SalesTargetsRoute() {
  return (
    <PermissionGuard module="sales_targets" title="Sales Targets">
      <SalesTargetsScreen />
    </PermissionGuard>
  );
}
