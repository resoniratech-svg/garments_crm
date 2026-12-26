import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CallsScreen } from '@/screens/sales-executive/activities/CallsScreen';

export default function CallsRoute() {
  const { leadId, customerId } = useLocalSearchParams<{ leadId?: string; customerId?: string }>();
  return (
    <PermissionGuard module="calls" title="Calls">
      <CallsScreen initialLeadId={leadId} initialCustomerId={customerId} />
    </PermissionGuard>
  );
}
