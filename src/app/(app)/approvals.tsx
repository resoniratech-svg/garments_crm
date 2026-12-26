import React from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { ApprovalsQueueScreen } from '@/screens/sales-manager/approvals/ApprovalsQueueScreen';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';

export default function ApprovalsRoute() {
  const { hasCapability, can } = usePermissions();
  const canAccessApprovals =
    hasCapability('approveTransactions') ||
    can('quotations', 'approve') ||
    can('sales_orders', 'approve') ||
    can('leaves', 'approve') ||
    can('attendance', 'approve');
  return canAccessApprovals ? (
    <ApprovalsQueueScreen />
  ) : (
    <AccessDeniedScreen moduleName="Approvals Queue" />
  );
}
