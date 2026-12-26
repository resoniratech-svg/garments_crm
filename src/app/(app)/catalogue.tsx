import React from 'react';
import { PermissionGuard } from '@/components/layout/PermissionGuard';
import { ProductCatalogueScreen } from '@/screens/shared/catalogue/ProductCatalogueScreen';

export default function CatalogueRoute() {
  return (
    <PermissionGuard module="product_catalogue" title="Product Catalogue">
      <ProductCatalogueScreen />
    </PermissionGuard>
  );
}
