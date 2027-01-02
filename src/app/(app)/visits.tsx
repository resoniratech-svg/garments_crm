import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { usePermissions } from '@/hooks/usePermissions';
import { VisitsScreen } from '@/screens/sales-executive/activities/VisitsScreen';
import { TeamVisitsScreen } from '@/screens/sales-manager/visits/TeamVisitsScreen';
import { isSalesManagerRole } from '@/services/permissions';

export default function VisitsRoute() {
  const { visitId } = useLocalSearchParams<{ visitId?: string }>();
  const { user, isManager } = usePermissions();
  const initialVisitId = typeof visitId === 'string' ? visitId : undefined;
  const useTeamScreen = isManager || isSalesManagerRole(user?.roleCategory);

  return (
    <PermissionGuard module="visits" title={useTeamScreen ? 'Team Visits' : 'Field Visits'}>
      {useTeamScreen ? (
        <TeamVisitsScreen initialVisitId={initialVisitId} />
      ) : (
        <VisitsScreen initialVisitId={initialVisitId} />
      )}
    </PermissionGuard>
  );
}
