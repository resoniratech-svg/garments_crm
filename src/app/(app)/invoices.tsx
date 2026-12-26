import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { InvoicesScreen } from '@/screens/sales-manager/sales/InvoicesScreen';

export default function InvoicesRoute() {
  return (
    <PermissionGuard module="invoices" title="Invoices">
      <InvoicesScreen />
    </PermissionGuard>
  );
}
