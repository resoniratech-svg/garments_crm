import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { NotificationsScreen } from '@/screens/shared/notifications/NotificationsScreen';

export default function NotificationsRoute() {
  return (
    <PermissionGuard module="notifications" title="Notifications">
      <NotificationsScreen />
    </PermissionGuard>
  );
}
