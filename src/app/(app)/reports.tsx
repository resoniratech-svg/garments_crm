import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { SalesReportsScreen } from '@/screens/sales-manager/reports/SalesReportsScreen';

export default function ReportsRoute() {
  return (
    <PermissionGuard module="reports" title="Sales Reports">
      <SalesReportsScreen />
    </PermissionGuard>
  );
}
