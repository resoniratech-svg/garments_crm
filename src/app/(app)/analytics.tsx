import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { SalesAnalyticsScreen } from '@/screens/sales-manager/reports/SalesAnalyticsScreen';

export default function AnalyticsRoute() {
  return (
    <PermissionGuard module="analytics" title="Sales Analytics">
      <SalesAnalyticsScreen />
    </PermissionGuard>
  );
}
