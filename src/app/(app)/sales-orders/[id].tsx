import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { OrderDetailsScreen } from '@/screens/sales-executive/sales/OrderDetailsScreen';

export default function SalesOrderDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PermissionGuard module="sales_orders" title="Order Details">
      <OrderDetailsScreen orderId={id ?? ''} />
    </PermissionGuard>
  );
}
