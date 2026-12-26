import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { LeaveRequestsScreen } from '@/screens/sales-executive/attendance/LeaveRequestsScreen';

export default function LeavesRoute() {
  const { reviewLeaveId } = useLocalSearchParams<{ reviewLeaveId?: string }>();
  return (
    <PermissionGuard module="leaves" title="Leave Management">
      <LeaveRequestsScreen initialReviewLeaveId={reviewLeaveId} />
    </PermissionGuard>
  );
}
