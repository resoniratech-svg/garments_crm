import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { TasksScreen } from '@/screens/sales-executive/activities/TasksScreen';

export default function TasksRoute() {
  return (
    <PermissionGuard module="tasks" title="Tasks">
      <TasksScreen />
    </PermissionGuard>
  );
}
