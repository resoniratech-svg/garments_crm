import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { VisitsScreen } from '@/screens/sales-executive/activities/VisitsScreen';

export default function VisitsRoute() {
  const { visitId } = useLocalSearchParams<{ visitId?: string }>();
  return (
    <PermissionGuard module="visits" title="Field Visits">
      <VisitsScreen initialVisitId={typeof visitId === 'string' ? visitId : undefined} />
    </PermissionGuard>
  );
}
