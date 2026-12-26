import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CustomerLedgerScreen } from '@/screens/sales-manager/sales/CustomerLedgerScreen';

export default function CustomerLedgerRoute() {
  return (
    <PermissionGuard module="customer_ledger" title="Customer Ledger">
      <CustomerLedgerScreen />
    </PermissionGuard>
  );
}
