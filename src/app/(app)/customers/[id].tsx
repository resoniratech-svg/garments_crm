import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CustomerDetailsScreen } from '@/screens/sales-executive/customers/CustomerDetailsScreen';

export default function CustomerDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PermissionGuard module="customers" title="Customer Profile">
      <CustomerDetailsScreen customerId={id ?? ''} />
    </PermissionGuard>
  );
}
