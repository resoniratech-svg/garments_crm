import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const ts = req('./node_modules/typescript/lib/typescript.js');

const MOBILE_ROOT = process.cwd();
const SRC_ROOT = path.join(MOBILE_ROOT, 'src');

const memStorage = new Map();
const mockAsyncStorage = {
  getItem: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: async (k, v) => { memStorage.set(k, v); },
  removeItem: async (k) => { memStorage.delete(k); },
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (
    request === '@react-native-async-storage/async-storage' ||
    request === 'expo-secure-store' ||
    request === 'expo-location' ||
    request === 'expo-router' ||
    request === 'react-native-safe-area-context' ||
    request === 'react-native' ||
    request === 'lucide-react-native'
  ) {
    return request;
  }
  if (request.startsWith('@/')) {
    const base = path.join(SRC_ROOT, request.slice(2));
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
        return base + ext;
      }
    }
  }
  return origResolve.call(this, request, parent, isMain, options);
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return { default: mockAsyncStorage, ...mockAsyncStorage };
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => null,
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
  }
  if (request === 'expo-location') {
    return {
      PermissionStatus: { GRANTED: 'granted' },
      Accuracy: { Balanced: 3, High: 5 },
      requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
      hasServicesEnabledAsync: async () => false,
      getCurrentPositionAsync: async () => { throw new Error('unavailable'); },
      reverseGeocodeAsync: async () => [],
    };
  }
  if (request === 'react-native') {
    const noop = () => null;
    return {
      Platform: { OS: 'android' },
      Linking: { canOpenURL: async () => false, openURL: async () => {} },
      StyleSheet: { create: (s) => s, absoluteFill: {} },
      View: noop,
      Text: noop,
      ScrollView: noop,
      Pressable: noop,
      TextInput: noop,
      Modal: noop,
      Share: { share: async () => ({}) },
    };
  }
  if (request === 'expo-router') {
    return { useRouter: () => ({ push: () => {}, back: () => {}, canGoBack: () => false, replace: () => {} }) };
  }
  if (request === 'react-native-safe-area-context') {
    return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
  }
  if (request === 'lucide-react-native') {
    return new Proxy({}, { get: () => () => null });
  }
  return origLoad.call(this, request, parent, isMain);
};

const compileTs = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  });
  module._compile(outputText, filename);
};
req.extensions['.ts'] = compileTs;
req.extensions['.tsx'] = compileTs;

const cat = req(path.join(SRC_ROOT, 'utils/catalogue.ts'));
const { canAccessModule, canViewSensitiveField } = req(path.join(SRC_ROOT, 'services/permissions.ts'));
const { DEMO_USERS } = req(path.join(SRC_ROOT, 'data/users.ts'));
const { DEFAULT_TENANT: ALPHA_TENANT } = req(path.join(SRC_ROOT, 'data/tenants.ts'));
const { useSalesStore } = req(path.join(SRC_ROOT, 'store/useSalesStore.ts'));
const { extractScanCode } = req(path.join(SRC_ROOT, 'screens/shared/catalogue/QrScannerScreen.tsx'));

let passed = 0;
const ok = (cond, msg) => { assert.equal(cond, true, msg); passed += 1; };

// 1. Live available stock calculation & multi-warehouse aggregation (exact Web parity)
ok(cat.computeAvailableStock({ onHand: 184, reserved: 30, damaged: 4 }) === 150, 'available = onHand - reserved - damaged');
ok(cat.computeAvailableStock({ onHand: 10, reserved: 15, damaged: 2 }) === -7, 'negative available matches Web signed formula (-7)');
ok(cat.computeAvailableStock({ onHand: Number.NaN, reserved: 2, damaged: undefined }) === -2, 'invalid/missing stock fields treated safely as 0');

// Negative warehouse + positive warehouse sums signed availability matching Web verbatim
const mixedWhSum = cat.getVariantStockSummary([
  { id: 'sb-neg', productId: 'p1', variantId: 'v-mix', warehouseId: 'wh1', warehouseName: 'WH Neg', onHand: 5, reserved: 10, damaged: 0, reorderLevel: 5 },
  { id: 'sb-pos', productId: 'p1', variantId: 'v-mix', warehouseId: 'wh2', warehouseName: 'WH Pos', onHand: 20, reserved: 0, damaged: 0, reorderLevel: 5 },
], 'v-mix', 'p1');
ok(mixedWhSum.warehouses[0].available === -5 && mixedWhSum.warehouses[0].statusLabel === 'Out of Stock', 'negative warehouse row reports -5 Out of Stock');
ok(mixedWhSum.totals.available === 15 && mixedWhSum.statusLabel === 'In Stock', 'mixed negative + positive warehouses sum to exact Web total (15)');

// Missing quantities handled cleanly without NaN
const missingQtySum = cat.getVariantStockSummary([
  { id: 'sb-mq', productId: 'p1', variantId: 'v-mq', warehouseId: 'wh1', warehouseName: 'WH MQ', onHand: 12, reserved: undefined, damaged: undefined, reorderLevel: undefined },
], 'v-mq', 'p1');
ok(missingQtySum.totals.onHand === 12 && missingQtySum.totals.reserved === 0 && missingQtySum.totals.damaged === 0 && missingQtySum.totals.available === 12, 'missing quantities safely default to 0');

const mockBalances = [
  { id: 'sb-1', productId: 'p1', variantId: 'v1', warehouseId: 'wh1', warehouseName: 'WH A', onHand: 50, reserved: 10, damaged: 2, reorderLevel: 20 },
  { id: 'sb-2', productId: 'p1', variantId: 'v1', warehouseId: 'wh2', warehouseName: 'WH B', onHand: 30, reserved: 5, damaged: 1, reorderLevel: 10 },
  // Duplicate id should not double-count
  { id: 'sb-1', productId: 'p1', variantId: 'v1', warehouseId: 'wh1', warehouseName: 'WH A', onHand: 50, reserved: 10, damaged: 2, reorderLevel: 20 },
  // Mismatched productId should be excluded
  { id: 'sb-other', productId: 'p-other', variantId: 'v1', warehouseId: 'wh3', warehouseName: 'WH C', onHand: 99, reserved: 0, damaged: 0, reorderLevel: 10 },
];
const sum = cat.getVariantStockSummary(mockBalances, 'v1', 'p1');
ok(sum.hasRecords === true && sum.warehouses.length === 2, 'aggregates 2 unique warehouses without double-counting');
ok(sum.totals.onHand === 80 && sum.totals.reserved === 15 && sum.totals.damaged === 3 && sum.totals.available === 62, 'multi-warehouse totals exact');
ok(sum.statusLabel === 'In Stock' && sum.statusTone === 'success', 'total > reorderLevel is In Stock');

const lowSum = cat.getVariantStockSummary(
  [{ id: 'sb-low', productId: 'p1', variantId: 'v2', warehouseId: 'wh1', warehouseName: 'WH A', onHand: 25, reserved: 5, damaged: 0, reorderLevel: 20 }],
  'v2',
  'p1'
);
ok(lowSum.statusLabel === 'Low Stock' && lowSum.statusTone === 'warning', 'available <= reorderLevel is Low Stock');

const oosSum = cat.getVariantStockSummary(
  [{ id: 'sb-oos', productId: 'p1', variantId: 'v3', warehouseId: 'wh1', warehouseName: 'WH A', onHand: 5, reserved: 5, damaged: 0, reorderLevel: 10 }],
  'v3',
  'p1'
);
ok(oosSum.statusLabel === 'Out of Stock' && oosSum.statusTone === 'danger', 'available <= 0 is Out of Stock');

const missingSum = cat.getVariantStockSummary([], 'v-missing', 'p1');
ok(missingSum.hasRecords === false && missingSum.statusLabel === 'Stock unavailable', 'missing stock returns unavailable (never invents stock)');

// 2. Product brand, colour/size fallbacks, variant count summary, margin %
ok(cat.getProductBrandLabel({ brand: '' }) === 'House Label', 'empty brand falls back to House Label');
ok(cat.getProductBrandLabel({ brand: 'Alpha Classic' }) === 'Alpha Classic', 'non-empty brand preserved');
ok(cat.getVariantColour({ attributes: { Colour: 'Indigo' } }) === 'Indigo', 'colour falls back to attributes.Colour');
ok(cat.getVariantSize({ attributes: { Size: 'XL' } }) === 'XL', 'size falls back to attributes.Size');

const countTwo = cat.getVariantCountSummary({
  variants: [
    { colour: 'Navy Blue', size: 'M', attributes: {} },
    { colour: 'White', size: 'L', attributes: {} },
  ],
});
ok(countTwo.label === '2 Variants • 2 Colours • 2 Sizes', 'variant count summary exact');
ok(cat.getVariantCountSummary({ variants: [] }).label === '0 Variants', 'empty variants summary exact');
ok(cat.computeVariantMarginPercent({ sellingPrice: 1000, costPrice: 600 }) === 40, 'margin % matches Web formula');
ok(cat.computeVariantMarginPercent({ sellingPrice: 0, costPrice: 500 }) === 0, 'zero sellingPrice margin is 0');

// 3. Search, category ID filter, status filter & combined filtering
const sampleProducts = [
  {
    id: 'p1',
    code: 'SH-1001',
    name: "Men's Oxford Shirt",
    categoryId: 'cat-shirts',
    categoryName: 'Shirts',
    brand: 'Alpha Classic',
    supplier: 'KnitCraft Mills',
    status: 'Active',
    variants: [
      { id: 'v1', sku: 'ALP-SH-NV-M', barcodeValue: '890111222', qrCodeValue: 'QR-ALPHA-ALP-SH-NV-M', attributes: { Colour: 'Royal Navy', Size: 'M', Fabric: 'Linen Blend' }, sellingPrice: 920, costPrice: 590, mrp: 1499, stockOnHand: 184, status: 'Active' },
    ],
  },
  {
    id: 'p2',
    code: 'DN-2040',
    name: 'Slim Denim Jeans',
    categoryId: 'cat-denim',
    categoryName: 'Denim',
    brand: '',
    supplier: 'Indigo Looms',
    status: 'Inactive',
    variants: [],
  },
];

ok(cat.getCategoryFilterOptions(sampleProducts).length === 2, 'category options keyed by categoryId');
ok(cat.filterCatalogueProducts(sampleProducts, { query: '  oxford  ', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by trimmed name');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'dn-2040', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by model code');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'denim', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by category name');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'royal navy', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by variant attributes.Colour');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'linen blend', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by variant attribute value');
ok(cat.filterCatalogueProducts(sampleProducts, { query: '890111222', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by barcode');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'indigo looms', categoryId: 'all', statusFilter: 'All' }).length === 1, 'search by supplier');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'alp-sh-nv-m', categoryId: 'cat-shirts', statusFilter: 'Active' }).length === 1, 'combined search + categoryId + status');
ok(cat.filterCatalogueProducts(sampleProducts, { query: 'alp-sh-nv-m', categoryId: 'cat-denim', statusFilter: 'Active' }).length === 0, 'categoryId mismatch filters out');
ok(cat.filterCatalogueProducts(sampleProducts, { query: '', categoryId: 'all', statusFilter: 'All' }).length === 2, 'reset filters shows all products');

// 4. QR payload compatibility & deterministic barcode bars
const qrUrl = cat.buildQrPayloadUrl('ALPHA-ALP-SH-NV-M');
ok(qrUrl === 'https://erp.resonira.com/product-catalogue?tab=qr&code=ALPHA-ALP-SH-NV-M', 'QR payload matches exact Web format');
ok(extractScanCode(qrUrl) === 'ALPHA-ALP-SH-NV-M', 'QrScanner extractScanCode round-trips generated QR payload');
ok(cat.buildBarcodeBars('890123400101').length === 24, 'deterministic barcode bars generated from stored barcodeValue');
ok(cat.buildBarcodeBars('').length === 0, 'empty barcode produces no bars');

// 5. Read-only RBAC & sensitive field visibility for SE & SM
const vikram = DEMO_USERS.find((u) => u.email === 'vikram.d@companyalpha.com');
const siddharth = DEMO_USERS.find((u) => u.email === 'siddharth.n@companyalpha.com');
ok(canAccessModule(siddharth, 'product_catalogue', 'view', ALPHA_TENANT) === true, 'SE can view product_catalogue');
ok(canAccessModule(siddharth, 'product_catalogue', 'create', ALPHA_TENANT) === false, 'SE cannot create products');
ok(canAccessModule(siddharth, 'product_catalogue', 'edit', ALPHA_TENANT) === false, 'SE cannot edit products');
ok(canAccessModule(vikram, 'product_catalogue', 'view', ALPHA_TENANT) === true, 'SM can view product_catalogue');
ok(canAccessModule(vikram, 'product_catalogue', 'create', ALPHA_TENANT) === false, 'SM cannot create products');
ok(canAccessModule(vikram, 'product_catalogue', 'delete', ALPHA_TENANT) === false, 'SM cannot delete products');
ok(canViewSensitiveField(siddharth, 'costPrice') === false && canViewSensitiveField(siddharth, 'margins') === false, 'SE cannot see costPrice or margins');
ok(canViewSensitiveField(vikram, 'costPrice') === false && canViewSensitiveField(vikram, 'margins') === false, 'SM cannot see costPrice or margins');

// 6. Live tenant store & AsyncStorage backward compatibility
await useSalesStore.getState().hydrateForTenant('alpha');
const alphaProducts = useSalesStore.getState().products;
const alphaStock = useSalesStore.getState().stockBalances;
ok(alphaProducts.length > 0 && alphaStock.length > 0, 'alpha tenant products & stockBalances loaded');
const v101Sum = cat.getVariantStockSummary(alphaStock, 'v-101', 'p-1');
ok(v101Sum.hasRecords && v101Sum.totals.available === 120, 'ALP-SH-NV-M live available is 120 (184 onHand - 60 reserved for so-1 - 4 damaged)');

await useSalesStore.getState().hydrateForTenant('beta');
ok(useSalesStore.getState().products.length === 0 || !useSalesStore.getState().products.some((p) => p.id === 'p-1'), 'alpha products isolated from beta tenant');

// 7. Tenant-switch reset & Status/Category filter separation checks (static wiring + category scoping)
const catScreenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/shared/catalogue/ProductCatalogueScreen.tsx'), 'utf8');
ok(
  catScreenSrc.includes("const activeTenantId = tenant?.id ?? '';") &&
    catScreenSrc.includes('prevTenantIdRef') &&
    catScreenSrc.includes('if (prevTenantIdRef.current === activeTenantId) return;') &&
    catScreenSrc.includes('prevTenantIdRef.current = activeTenantId;'),
  'ProductCatalogueScreen guards tenant-switch reset with prevTenantIdRef (no reset on initial mount or same-tenant rerender)'
);
ok(
  catScreenSrc.includes("setQuery('')") &&
    catScreenSrc.includes("setCategoryId('all')") &&
    catScreenSrc.includes("setStatusFilter('All')") &&
    catScreenSrc.includes('setStockSheetCtx(null)') &&
    catScreenSrc.includes('setLabelSheetCtx(null)'),
  'tenant-switch effect resets query, categoryId, statusFilter, stockSheetCtx, and labelSheetCtx'
);
ok(
  catScreenSrc.includes('>Status<') &&
    catScreenSrc.includes('>Category<') &&
    catScreenSrc.includes('styles.filterGroup') &&
    catScreenSrc.includes('Reset Filters'),
  'Status and Category filters are visually separated into labeled groups with Reset Filters preserved'
);

// Category options remain strictly scoped to the active tenant's products
await useSalesStore.getState().hydrateForTenant('alpha');
const alphaCatOpts = cat.getCategoryFilterOptions(useSalesStore.getState().products);
await useSalesStore.getState().hydrateForTenant('beta');
const betaCatOpts = cat.getCategoryFilterOptions(useSalesStore.getState().products);
ok(alphaCatOpts.length > 0 && betaCatOpts.every((b) => !alphaCatOpts.some((a) => a.id === b.id)), 'product-derived category options do not leak across alpha and beta tenants');

console.log(`CATALOGUE_TESTS_PASSED=${passed}`);
console.log('ALL_CATALOGUE_VERIFICATION_OK=1');
