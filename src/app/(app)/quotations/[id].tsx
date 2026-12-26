import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { QuotationDetailsScreen } from '@/screens/sales-executive/sales/QuotationDetailsScreen';

export default function QuotationDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PermissionGuard module="quotations" title="Quotation Details">
      <QuotationDetailsScreen quoteId={id ?? ''} />
    </PermissionGuard>
  );
}
