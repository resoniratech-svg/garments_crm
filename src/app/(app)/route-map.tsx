import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { RouteMapScreen } from '@/screens/sales-executive/activities/RouteMapScreen';

export default function RouteMapRoute() {
  return (
    <PermissionGuard module="visits" title="Route Map">
      <RouteMapScreen />
    </PermissionGuard>
  );
}
