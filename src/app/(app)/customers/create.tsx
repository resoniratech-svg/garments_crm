import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CreateEditCustomerScreen } from '@/screens/sales-executive/customers/CreateEditCustomerScreen';

export default function CreateCustomerRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <PermissionGuard
      module="customers"
      action={id ? 'edit' : 'create'}
      title={id ? 'Edit Customer' : 'Create Customer'}
    >
      <CreateEditCustomerScreen customerId={id} />
    </PermissionGuard>
  );
}
