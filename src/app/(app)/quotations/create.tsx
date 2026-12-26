import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CreateQuotationScreen } from '@/screens/sales-executive/sales/CreateQuotationScreen';

export default function CreateQuotationRoute() {
  const { id, customerId } = useLocalSearchParams<{ id?: string; customerId?: string }>();
  return (
    <PermissionGuard
      module="quotations"
      action={id ? 'edit' : 'create'}
      title={id ? 'Edit Draft Quotation' : 'New Quotation'}
    >
      <CreateQuotationScreen quoteId={id} initialCustomerId={customerId} />
    </PermissionGuard>
  );
}
