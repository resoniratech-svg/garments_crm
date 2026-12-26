import React from 'react';
import { usePermissions } from '@/hooks/usePermissions';
import { TeamDirectoryScreen } from '@/screens/sales-manager/team/TeamDirectoryScreen';
import { VisitsScreen } from '@/screens/sales-executive/activities/VisitsScreen';

export default function TeamOrVisitsTab() {
  const { isManager } = usePermissions();
  return isManager ? <TeamDirectoryScreen showBack={false} /> : <VisitsScreen showBack={false} />;
}
