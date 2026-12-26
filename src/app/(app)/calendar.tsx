import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { CalendarScreen } from '@/screens/sales-executive/activities/CalendarScreen';

export default function CalendarRoute() {
  return (
    <PermissionGuard module="calendar" title="Calendar">
      <CalendarScreen />
    </PermissionGuard>
  );
}
