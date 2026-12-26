import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { LeadDetailsScreen } from '@/screens/sales-executive/leads/LeadDetailsScreen';

export default function LeadDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PermissionGuard module="leads" title="Lead Details">
      <LeadDetailsScreen leadId={id ?? ''} />
    </PermissionGuard>
  );
}
