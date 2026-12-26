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
    request === 'react-native'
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
    return {
      Platform: { OS: 'android' },
      Linking: { canOpenURL: async () => false, openURL: async () => {} },
    };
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

const inv = req(path.join(SRC_ROOT, 'utils/inventory.ts'));
const cat = req(path.join(SRC_ROOT, 'utils/catalogue.ts'));
const { canAccessModule, canViewSensitiveField } = req(path.join(SRC_ROOT, 'services/permissions.ts'));
const { DEMO_USERS } = req(path.join(SRC_ROOT, 'data/users.ts'));
const { DEFAULT_TENANT: ALPHA_TENANT } = req(path.join(SRC_ROOT, 'data/tenants.ts'));
const { useSalesStore, WAREHOUSES } = req(path.join(SRC_ROOT, 'store/useSalesStore.ts'));

let passed = 0;
const ok = (cond, msg) => { assert.equal(cond, true, msg); passed += 1; };

// 1. Stock calculation (reuses catalogue.computeAvailableStock — signed Web parity)
ok(cat.computeAvailableStock({ onHand: 30, reserved: 10, damaged: 2 }) === 18, '30 - 10 - 2 = 18');
ok(cat.computeAvailableStock({ onHand: 5, reserved: 10, damaged: 0 }) === -5, 'signed negative available (-5)');
ok(cat.computeAvailableStock({ onHand: 5, reserved: 5, damaged: 0 }) === 0, 'zero available');
ok(cat.computeAvailableStock({ onHand: 10, reserved: undefined, damaged: Number.NaN }) === 10, 'missing/NaN safely treated as 0');

// 2. Exact 4-tier Web status boundaries & low-stock predicate (<, NOT <=)
ok(inv.getInventoryStockStatus(0, 50).label === 'Out of Stock', 'available === 0 is Out of Stock');
ok(inv.getInventoryStockStatus(0, 50).tone === 'danger', 'Out of Stock tone is danger');
ok(inv.getInventoryStockStatus(-4, 50).label === 'Out of Stock', 'negative available is Out of Stock');
ok(inv.getInventoryStockStatus(20, 50).label === 'Critical', '20 <= floor(50*0.4)=20 is Critical');
ok(inv.getInventoryStockStatus(20, 50).detailLabel === 'Critical Low Stock', 'Critical detail label matches Web');
ok(inv.getInventoryStockStatus(21, 50).label === 'Low Stock', '21 > 20 and < 50 is Low Stock');
ok(inv.getInventoryStockStatus(21, 50).tone === 'warning', 'Low Stock tone is warning');
ok(inv.getInventoryStockStatus(49, 50).label === 'Low Stock', 'reorder - 1 is Low Stock');
ok(inv.getInventoryStockStatus(50, 50).label === 'In Stock', 'available === reorderLevel is In Stock (NOT Low Stock)');
ok(inv.getInventoryStockStatus(50, 50).tone === 'success', 'In Stock tone is success');
ok(!inv.isLowStockBalance({ onHand: 50, reserved: 0, damaged: 0, reorderLevel: 50 }), 'isLowStockBalance false when equal');
ok(inv.isLowStockBalance({ onHand: 49, reserved: 0, damaged: 0, reorderLevel: 50 }), 'isLowStockBalance true when strictly below');

// 3. KPI aggregation, deduplication, signed totals, valuation
const sampleProducts = [
  {
    id: 'p1',
    code: 'SH-1001',
    name: "Men's Casual Shirt",
    imageUrl: 'https://example.com/shirt.png',
    variants: [
      { id: 'v1', sku: 'ALP-SH-NV-M', attributes: { Colour: 'Royal Navy', Size: 'M' } },
      { id: 'v2', sku: 'ALP-SH-WH-L', colour: 'Crisp White', size: 'L', attributes: {} },
    ],
  },
];

const sampleBalances = [
  { id: 'sb-1', productId: 'p1', productName: "Men's Casual Shirt", variantId: 'v1', sku: 'ALP-SH-NV-M', attributesLabel: 'Navy • M', unit: 'Piece', warehouseId: 'wh-1', warehouseName: 'Bengaluru Central Warehouse', onHand: 30, reserved: 10, damaged: 2, reorderLevel: 50, costPrice: 500, lastUpdated: 'Today, 09:40' },
  { id: 'sb-2', productId: 'p1', productCode: 'SH-1001', productName: "Men's Casual Shirt", variantId: 'v2', sku: 'ALP-SH-WH-L', colour: 'Crisp White', size: 'L', attributesLabel: 'White • L', unit: 'Piece', warehouseId: 'wh-1', warehouseName: 'Bengaluru Central Warehouse', onHand: 50, reserved: 0, damaged: 0, reorderLevel: 50, costPrice: 500, lastUpdated: 'Today, 09:50' },
  // Duplicate id must NOT double-count KPIs
  { id: 'sb-1', productId: 'p1', productName: "Men's Casual Shirt", variantId: 'v1', sku: 'ALP-SH-NV-M', attributesLabel: 'Navy • M', unit: 'Piece', warehouseId: 'wh-1', warehouseName: 'Bengaluru Central Warehouse', onHand: 30, reserved: 10, damaged: 2, reorderLevel: 50, costPrice: 500, lastUpdated: 'Today, 09:40' },
  // Negative availability in another warehouse (signed sum test)
  { id: 'sb-3', productId: 'p1', productName: "Men's Casual Shirt", variantId: 'v1', sku: 'ALP-SH-NV-M', attributesLabel: 'Navy • M', unit: 'Piece', warehouseId: 'wh-2', warehouseName: 'Hyderabad Hub Depot', onHand: 5, reserved: 10, damaged: 0, reorderLevel: 10, costPrice: 500, lastUpdated: 'Today, 10:00' },
];

const kpis = inv.computeInventoryKpis(sampleBalances);
ok(kpis.totalRecords === 3, 'deduplicates duplicate sb-1 ID (3 unique records)');
ok(kpis.totalOnHand === 85, 'totalOnHand = 30 + 50 + 5 = 85');
ok(kpis.totalReserved === 20, 'totalReserved = 10 + 0 + 10 = 20');
ok(kpis.totalDamaged === 2, 'totalDamaged = 2 + 0 + 0 = 2');
ok(kpis.totalAvailable === 63, 'signed totalAvailable = 18 + 50 + (-5) = 63');
ok(kpis.lowStockCount === 2, 'lowStockCount = 2 (sb-1=18<50, sb-3=-5<10; sb-2=50 NOT < 50)');
ok(kpis.totalValuation === 42500, 'totalValuation = 85 * 500 = 42500');

// 4. Product/variant join & fallback chain (for cards & Stock Details BottomSheet)
const joinedV1 = inv.joinBalanceProductVariant(sampleBalances[0], sampleProducts);
ok(joinedV1.productCode === 'SH-1001', 'productCode falls back to joined product.code');
ok(joinedV1.colour === 'Royal Navy' && joinedV1.size === 'M', 'colour & size fall back to variant.attributes');
ok(joinedV1.imageUrl === 'https://example.com/shirt.png', 'imageUrl joined from product');

const missingProdJoin = inv.joinBalanceProductVariant(sampleBalances[0], []);
ok(missingProdJoin.product === undefined && missingProdJoin.imageUrl === undefined, 'missing product join does not crash');

// 5. Search across all 7 Web fields + locationId filter + single-warehouse visibility
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: '  casual shirt ', tab: 'all', locationId: 'all' }).length === 3, 'search by trimmed product name');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'sh-1001', tab: 'all', locationId: 'all' }).length === 3, 'search by joined productCode');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'alp-sh-wh-l', tab: 'all', locationId: 'all' }).length === 1, 'search by SKU');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'royal navy', tab: 'all', locationId: 'all' }).length === 2, 'search by joined attributes.Colour');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'crisp white', tab: 'all', locationId: 'all' }).length === 1, 'search by balance colour');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'hyderabad', tab: 'all', locationId: 'all' }).length === 1, 'search by warehouseName');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'white • l', tab: 'all', locationId: 'all' }).length === 1, 'search by attributesLabel');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: '', tab: 'all', locationId: 'wh-2' }).length === 1, 'filter by stable warehouseId');
ok(inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: '', tab: 'low_stock', locationId: 'wh-1' }).length === 1, 'combined low_stock tab + warehouseId');
ok(inv.getInventoryLocationOptions([sampleBalances[0]]).length === 1, 'single warehouse still emits location option');
ok(inv.getInventoryLocationOptions(sampleBalances)[0].label === 'Bengaluru Central Warehouse (Warehouse)', 'location label includes kind');

// KPIs remain unaffected by filtered list
const filteredOne = inv.filterInventoryBalances(sampleBalances, sampleProducts, { query: 'crisp', tab: 'all', locationId: 'wh-1' });
ok(filteredOne.length === 1 && kpis.totalRecords === 3, 'KPIs remain scoped across all records, independent of active filters');

// 6. Branch isolation & read-only RBAC for SE and SM
const vikram = DEMO_USERS.find((u) => u.email === 'vikram.d@companyalpha.com');
const siddharth = DEMO_USERS.find((u) => u.email === 'siddharth.n@companyalpha.com');
const betaUser = { ...siddharth, id: 'beta-se', tenantId: 'beta', branchId: 'beta-b1' };
const branchScoped = inv.scopeInventoryByBranch(sampleBalances, siddharth, 'branch', WAREHOUSES);
ok(branchScoped.length === 2 && branchScoped.every((b) => b.warehouseId === 'wh-1'), 'branch scope restricts alpha-b1 to wh-1 only');
ok(inv.scopeInventoryByBranch(sampleBalances, betaUser, 'branch', WAREHOUSES).length === 0, 'non-matching branchId never leaks company-wide stock');
ok(inv.scopeInventoryByBranch(sampleBalances, siddharth, null, WAREHOUSES).length === 0, 'missing scope returns empty');

ok(canAccessModule(siddharth, 'inventory', 'view', ALPHA_TENANT) === true, 'SE can view inventory');
ok(canAccessModule(siddharth, 'inventory', 'edit', ALPHA_TENANT) === false && canAccessModule(siddharth, 'inventory', 'create', ALPHA_TENANT) === false, 'SE is read-only for inventory');
ok(canAccessModule(vikram, 'inventory', 'view', ALPHA_TENANT) === true, 'SM can view inventory');
ok(canAccessModule(vikram, 'inventory', 'edit', ALPHA_TENANT) === false && canAccessModule(vikram, 'inventory', 'create', ALPHA_TENANT) === false, 'SM is read-only for inventory');
ok(canViewSensitiveField(siddharth, 'costPrice') === false && canViewSensitiveField(vikram, 'costPrice') === false, 'SE and SM cannot see Stock Cost Valuation');

// 7. Tenant isolation with live store
await useSalesStore.getState().hydrateForTenant('alpha');
const alphaStock = useSalesStore.getState().stockBalances;
ok(alphaStock.length > 0, 'alpha tenant stockBalances loaded');
await useSalesStore.getState().hydrateForTenant('beta');
ok(!useSalesStore.getState().stockBalances.some((b) => b.id === 'sb-1'), 'alpha stock does not leak into beta tenant');

// 8. Static source-wiring checks for tenant-switch reset, Location label, and empty-state Reset Filters
const invScreenSrc = fs.readFileSync(path.join(SRC_ROOT, 'screens/shared/inventory/InventoryScreen.tsx'), 'utf8');
ok(
  invScreenSrc.includes("const activeTenantId = tenant?.id ?? '';") &&
    invScreenSrc.includes('prevTenantIdRef') &&
    invScreenSrc.includes('if (prevTenantIdRef.current === activeTenantId) return;') &&
    invScreenSrc.includes('prevTenantIdRef.current = activeTenantId;'),
  'InventoryScreen guards tenant-switch reset with prevTenantIdRef (no unnecessary reset on initial mount or same-tenant rerender)'
);
ok(
  invScreenSrc.includes("setQuery('')") &&
    invScreenSrc.includes("setTab('all')") &&
    invScreenSrc.includes("setLocationId('all')") &&
    invScreenSrc.includes('setDetailBalance(null)'),
  'tenant-switch effect resets query, tab, locationId, and detailBalance'
);
ok(
  invScreenSrc.includes('>Location<') &&
    invScreenSrc.includes('styles.filterGroup') &&
    invScreenSrc.includes('styles.filterLabel') &&
    invScreenSrc.includes('showsHorizontalScrollIndicator={false}'),
  'Location label renders above horizontally scrollable location chips'
);
ok(
  invScreenSrc.includes('action={') &&
    invScreenSrc.includes('hasActiveFilters ? (') &&
    invScreenSrc.includes('label="Reset Filters"') &&
    invScreenSrc.includes('onPress={resetFilters}'),
  'EmptyState shows Reset Filters button only when active filters cause empty results'
);

console.log(`INVENTORY_TESTS_PASSED=${passed}`);
console.log('ALL_INVENTORY_VERIFICATION_OK=1');
