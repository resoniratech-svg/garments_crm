import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { LeadsListScreen } from '@/screens/sales-executive/leads/LeadsListScreen';

export default function LeadsTab() {
  const { isManager } = usePermissions();
  return (
    <PermissionGuard module="leads" title="Leads">
      <LeadsListScreen title={isManager ? 'Team Leads' : 'Leads'} showBack={false} />
    </PermissionGuard>
  );
}
