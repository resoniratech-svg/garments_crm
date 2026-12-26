import React from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { SalesManagerDashboard } from '@/screens/sales-manager/dashboard/SalesManagerDashboard';
import { SalesExecutiveDashboard } from '@/screens/sales-executive/dashboard/SalesExecutiveDashboard';

export default function DashboardTab() {
  const { isManager } = usePermissions();
  return isManager ? <SalesManagerDashboard /> : <SalesExecutiveDashboard />;
}
