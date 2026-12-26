import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CreateEditLeadScreen } from '@/screens/sales-executive/leads/CreateEditLeadScreen';

export default function CreateLeadRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <PermissionGuard module="leads" action={id ? 'edit' : 'create'} title={id ? 'Edit Lead' : 'Create Lead'}>
      <CreateEditLeadScreen leadId={id} />
    </PermissionGuard>
  );
}
