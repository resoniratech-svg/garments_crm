import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { InventoryScreen } from '@/screens/shared/inventory/InventoryScreen';

export default function InventoryRoute() {
  return (
    <PermissionGuard module="inventory" title="Inventory Stock">
      <InventoryScreen />
    </PermissionGuard>
  );
}
