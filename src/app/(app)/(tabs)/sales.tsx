import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { QuotationsScreen } from '@/screens/sales-executive/sales/QuotationsScreen';

export default function SalesTab() {
  const { isManager } = usePermissions();
  return (
    <PermissionGuard module="quotations" title="Quotations">
      <QuotationsScreen title={isManager ? 'Team Quotations' : 'My Quotations'} showBack={false} />
    </PermissionGuard>
  );
}
