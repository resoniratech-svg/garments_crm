import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { QuotationsScreen } from '@/screens/sales-executive/sales/QuotationsScreen';

export default function QuotationsRoute() {
  const { isManager } = usePermissions();
  return (
    <PermissionGuard module="quotations" title="Quotations">
      <QuotationsScreen title={isManager ? 'Team Quotations' : 'Quotations'} showBack />
    </PermissionGuard>
  );
}
