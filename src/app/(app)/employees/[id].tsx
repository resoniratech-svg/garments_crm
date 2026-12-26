import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { EmployeeDetailsScreen } from '@/screens/sales-manager/team/EmployeeDetailsScreen';

export default function EmployeeDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PermissionGuard module="employees" title="Employee Details">
      <EmployeeDetailsScreen employeeId={id ?? ''} />
    </PermissionGuard>
  );
}
