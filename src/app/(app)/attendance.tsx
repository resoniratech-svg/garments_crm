import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { AttendanceScreen } from '@/screens/sales-executive/attendance/AttendanceScreen';

export default function AttendanceRoute() {
  return (
    <PermissionGuard module="attendance" title="Attendance">
      <AttendanceScreen />
    </PermissionGuard>
  );
}
