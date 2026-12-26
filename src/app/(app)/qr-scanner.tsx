import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { QrScannerScreen } from '@/screens/shared/catalogue/QrScannerScreen';

export default function QrScannerRoute() {
  return (
    <PermissionGuard module="product_catalogue" title="QR / Barcode Lookup">
      <QrScannerScreen />
    </PermissionGuard>
  );
}
