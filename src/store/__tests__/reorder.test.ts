import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAvailableStockLocal,
  computeNetStockPosition,
  createReorderRequestPure,
  filterReordersForUser,
  fulfilReorderRequestPure,
  migrateLegacyReorderRecord,
} from '../reorderHelpers.ts';
import type {
  OrgStore,
  OrgWarehouse,
  ProductRecord,
  ReorderRequestRecord,
  StockBalanceRecord,
  StockTransferRecord,
  UserAccount,
} from '../../types/erp.ts';

function makeFixtures() {
  const stores: OrgStore[] = [
    {
      id: 'alpha-s1',
      code: 'STR-1',
      name: 'Indiranagar Store',
      branchId: 'alpha-b1',
      branchName: 'Bengaluru HQ',
      city: 'Bengaluru',
      address: '100ft Rd',
      managerName: 'Store Mgr A',
      staffCount: 5,
      workingHours: '09:30 - 21:30',
      status: 'active',
    },
    {
      id: 'alpha-s2',
      code: 'STR-2',
      name: 'Hyderabad Store',
      branchId: 'alpha-b2',
      branchName: 'Hyderabad Hub',
      city: 'Hyderabad',
      address: 'Banjara Hills',
      managerName: 'Store Mgr B',
      staffCount: 4,
      workingHours: '09:30 - 21:30',
      status: 'active',
    },
  ];

  const warehouses: OrgWarehouse[] = [
    {
      id: 'alpha-wh1',
      code: 'WH-1',
      name: 'Bengaluru Central Warehouse',
      branchId: 'alpha-b1',
      branchName: 'Bengaluru HQ',
      city: 'Bengaluru',
      address: 'Peenya',
      supervisorName: 'Inv Mgr',
      zonesCount: 4,
      utilizationPct: 65,
      status: 'active',
    },
    {
      id: 'alpha-wh2',
      code: 'WH-2',
      name: 'Hyderabad Regional Warehouse',
      branchId: 'alpha-b2',
      branchName: 'Hyderabad Hub',
      city: 'Hyderabad',
      address: 'Uppal',
      supervisorName: 'Inv Staff HYD',
      zonesCount: 2,
      utilizationPct: 40,
      status: 'active',
    },
  ];

  const products: ProductRecord[] = [
    {
      id: 'alpha-p1',
      code: 'SH-1001',
      name: "Men's Casual Shirt",
      description: 'Cotton shirt',
      categoryId: 'cat-1',
      categoryName: 'Shirts',
      brand: 'Resonira',
      supplier: 'Primary',
      unit: 'Piece',
      taxPercent: 5,
      status: 'Active',
      variants: [
        {
          id: 'alpha-v1',
          sku: 'SH-1001-NAV-M',
          barcodeValue: 'BC-1',
          qrCodeValue: 'QR-1',
          colour: 'Navy',
          size: 'M',
          attributes: { Colour: 'Navy', Size: 'M' },
          sellingPrice: 1299,
          costPrice: 700,
          stockOnHand: 110,
          status: 'Active',
        },
        {
          id: 'alpha-v2',
          sku: 'SH-1001-BLK-L',
          barcodeValue: 'BC-2',
          qrCodeValue: 'QR-2',
          colour: 'Black',
          size: 'L',
          attributes: { Colour: 'Black', Size: 'L' },
          sellingPrice: 1299,
          costPrice: 700,
          stockOnHand: 5,
          status: 'Inactive',
        },
      ],
    },
  ];

  const balances: StockBalanceRecord[] = [
    {
      id: 'bal-wh1-v1',
      productId: 'alpha-p1',
      productCode: 'SH-1001',
      productName: "Men's Casual Shirt",
      variantId: 'alpha-v1',
      sku: 'SH-1001-NAV-M',
      colour: 'Navy',
      size: 'M',
      attributesLabel: 'Navy • Size M',
      unit: 'Piece',
      warehouseId: 'alpha-wh1',
      warehouseName: 'Bengaluru Central Warehouse',
      onHand: 100,
      reserved: 0,
      damaged: 0,
      reorderLevel: 20,
      costPrice: 700,
      lastUpdated: '2026-12-30',
    },
    {
      id: 'bal-s1-v1',
      productId: 'alpha-p1',
      productCode: 'SH-1001',
      productName: "Men's Casual Shirt",
      variantId: 'alpha-v1',
      sku: 'SH-1001-NAV-M',
      colour: 'Navy',
      size: 'M',
      attributesLabel: 'Navy • Size M',
      unit: 'Piece',
      warehouseId: 'alpha-s1',
      warehouseName: 'Indiranagar Store',
      onHand: 10,
      reserved: 0,
      damaged: 0,
      reorderLevel: 15,
      costPrice: 700,
      lastUpdated: '2026-12-30',
    },
    {
      id: 'bal-s1-v2',
      productId: 'alpha-p1',
      productCode: 'SH-1001',
      productName: "Men's Casual Shirt",
      variantId: 'alpha-v2',
      sku: 'SH-1001-BLK-L',
      colour: 'Black',
      size: 'L',
      attributesLabel: 'Black • Size L',
      unit: 'Piece',
      warehouseId: 'alpha-s1',
      warehouseName: 'Indiranagar Store',
      onHand: 2,
      reserved: 0,
      damaged: 0,
      reorderLevel: 10,
      costPrice: 700,
      lastUpdated: '2026-12-30',
    },
  ];

  const basePerm = {
    sensitiveFields: {
      costPrice: false,
      margins: false,
      profit: false,
      revenue: false,
      paymentReports: false,
      financialExports: false,
    },
    specialCapabilities: {
      createEmployees: false,
      deactivateEmployees: false,
      assignRoles: false,
      assignReportingManagers: false,
      delegatePermissions: false,
      createAssignTasks: false,
      monitorActivity: false,
      viewAttendanceVisits: false,
      approveTransactions: false,
      viewSalesReports: false,
      viewFinancialInfo: false,
      manageCompanySettings: false,
      overrideLockedRecords: false,
    },
  };

  const storeManagerA: UserAccount = {
    id: 'u-sm-a',
    tenantId: 'alpha',
    environment: 'tenant',
    employeeCode: 'ALP-SM1',
    name: 'Store Manager A',
    email: 'sma@alpha.com',
    username: 'sma',
    avatarInitials: 'SA',
    designation: 'Store Manager',
    branchId: 'alpha-b1',
    authorizedStoreIds: ['alpha-s1'],
    roleCategory: 'store_manager',
    roleLabel: 'Store Manager',
    assignedRoles: ['Store Manager'],
    permissions: {
      ...basePerm,
      modules: { inventory: { actions: ['view', 'edit'], scope: 'store' } },
    },
    status: 'active',
  };

  const inventoryManager: UserAccount = {
    id: 'u-im',
    tenantId: 'alpha',
    environment: 'tenant',
    employeeCode: 'ALP-IM',
    name: 'Inventory Manager',
    email: 'im@alpha.com',
    username: 'im',
    avatarInitials: 'IM',
    designation: 'Inventory Manager',
    branchId: 'alpha-b1',
    roleCategory: 'inventory_manager',
    roleLabel: 'Inventory Manager',
    assignedRoles: ['Inventory Manager'],
    permissions: {
      ...basePerm,
      modules: { inventory: { actions: ['manage'], scope: 'company' } },
    },
    status: 'active',
  };

  const betaUser: UserAccount = {
    ...inventoryManager,
    id: 'u-beta-im',
    tenantId: 'beta',
  };

  return { stores, warehouses, products, balances, storeManagerA, inventoryManager, betaUser };
}

test('1 & 2. Store creates reorder request without changing warehouse or store stock', () => {
  const { stores, products, balances, storeManagerA } = makeFixtures();
  const res = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 20,
    remarks: 'Weekend stock',
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  assert.equal(res.ok, true);
  assert.equal(res.record?.requestedQty, 20);
  assert.equal(res.record?.fulfilledQty, 0);
  assert.equal(res.record?.remainingQty, 20);
  assert.equal(balances[0].onHand, 100);
  assert.equal(balances[1].onHand, 10);
});

test('3 & 4. Warehouse sees pending request and full fulfilment updates both locations atomically', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const reqRes = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 20,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  const visible = filterReordersForUser(reqRes.nextReorders!, stores, inventoryManager);
  assert.equal(visible.length, 1);

  const fulRes = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 20,
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(fulRes.ok, true);
  assert.equal(fulRes.nextBalances!.find((b) => b.id === 'bal-wh1-v1')?.onHand, 80);
  assert.equal(fulRes.nextBalances!.find((b) => b.id === 'bal-s1-v1')?.onHand, 30);
  assert.equal(fulRes.nextReorders![0].fulfilledQty, 20);
  assert.equal(fulRes.nextReorders![0].remainingQty, 0);
});

test('5, 6 & 13. Partial fulfilment (12 then 8) updates balances, remaining qty, and linked ledger entries', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const reqRes = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 20,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });

  const part1 = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 12,
    fulfilmentTransactionId: 'TX-1',
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(part1.ok, true);
  assert.equal(part1.nextBalances!.find((b) => b.id === 'bal-wh1-v1')?.onHand, 88);
  assert.equal(part1.nextBalances!.find((b) => b.id === 'bal-s1-v1')?.onHand, 22);
  assert.equal(part1.nextReorders![0].fulfilledQty, 12);
  assert.equal(part1.nextReorders![0].remainingQty, 8);
  assert.equal(part1.nextMovements!.length, 2);
  const [storeMove1, whMove1] = part1.nextMovements!;
  assert.equal(whMove1.type, 'Transfer Out');
  assert.equal(whMove1.quantityDelta, -12);
  assert.equal(whMove1.balanceAfter, 88);
  assert.equal(storeMove1.type, 'Transfer In');
  assert.equal(storeMove1.quantityDelta, 12);
  assert.equal(storeMove1.balanceAfter, 22);
  assert.equal(whMove1.fulfilmentTransactionId, 'TX-1');
  assert.equal(storeMove1.fulfilmentTransactionId, 'TX-1');

  const part2 = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 8,
    fulfilmentTransactionId: 'TX-2',
    reorders: part1.nextReorders!,
    balances: part1.nextBalances!,
    movements: part1.nextMovements!,
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:15',
  });
  assert.equal(part2.ok, true);
  assert.equal(part2.nextBalances!.find((b) => b.id === 'bal-wh1-v1')?.onHand, 80);
  assert.equal(part2.nextBalances!.find((b) => b.id === 'bal-s1-v1')?.onHand, 30);
  assert.equal(part2.nextReorders![0].fulfilledQty, 20);
  assert.equal(part2.nextReorders![0].remainingQty, 0);
  assert.equal(part2.nextReorders![0].fulfilmentHistory.length, 2);
});

test('7, 8, 9 & 10. Reject insufficient stock, over-fulfilment, <=0 qty, and duplicate tx ID', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const reqRes = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 20,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });

  // 7. Insufficient stock
  const lowBalances = balances.map((b) =>
    b.id === 'bal-wh1-v1' ? { ...b, onHand: 5 } : b
  );
  const res7 = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 10,
    reorders: reqRes.nextReorders!,
    balances: lowBalances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(res7.ok, false);

  // 8. > remainingQty
  const res8 = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 25,
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(res8.ok, false);

  // 9. Zero or negative
  const res9a = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 0,
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(res9a.ok, false);
  const res9b = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: -3,
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(res9b.ok, false);

  // 10. Duplicate fulfilment tx ID
  const first = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 5,
    fulfilmentTransactionId: 'DUP-TX',
    reorders: reqRes.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(first.ok, true);
  const dup = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: reqRes.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 5,
    fulfilmentTransactionId: 'DUP-TX',
    reorders: first.nextReorders!,
    balances: first.nextBalances!,
    movements: first.nextMovements!,
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:06',
  });
  assert.equal(dup.ok, false);
});

test('11 & 12. Prevent duplicate pending reorder; allow new request after remainingQty reaches 0', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const req1 = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 10,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  assert.equal(req1.ok, true);

  const dupReq = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 5,
    balances,
    stores,
    products,
    existingReorders: req1.nextReorders!,
    timestamp: '2026-12-30 10:01',
  });
  assert.equal(dupReq.ok, false);

  const ful = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: req1.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 10,
    reorders: req1.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(ful.ok, true);

  const req2 = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 15,
    balances: ful.nextBalances!,
    stores,
    products,
    existingReorders: ful.nextReorders!,
    timestamp: '2026-12-30 10:10',
  });
  assert.equal(req2.ok, true);
});

test('14, 15 & 16. Enforce warehouse fulfilment permissions, store isolation, and cross-tenant isolation', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager, betaUser } =
    makeFixtures();

  const req1 = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v1',
    requestedQty: 10,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  assert.equal(req1.ok, true);

  // 14. Store user cannot fulfil warehouse request
  const storeFul = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    reorderId: req1.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 10,
    reorders: req1.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(storeFul.ok, false);

  // 15. Store A user cannot see Store B reorders
  const storeBReq: ReorderRequestRecord = {
    ...req1.record!,
    id: 'ro-store-b',
    storeId: 'alpha-s2',
    storeName: 'Hyderabad Store',
  };
  const visibleToStoreA = filterReordersForUser(
    [req1.record!, storeBReq],
    stores,
    storeManagerA
  );
  assert.equal(visibleToStoreA.length, 1);
  assert.equal(visibleToStoreA[0].storeId, 'alpha-s1');

  // 16. Cross-tenant access rejected
  const crossCreate = createReorderRequestPure({
    tenantId: 'alpha',
    actor: betaUser,
    balanceId: 'bal-s1-v1',
    requestedQty: 10,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  assert.equal(crossCreate.ok, false);
  const crossFulfil = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: betaUser,
    reorderId: req1.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 5,
    reorders: req1.nextReorders!,
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(crossFulfil.ok, false);
  assert.equal(
    fulfilReorderRequestPure({
      tenantId: 'beta',
      actor: inventoryManager,
      reorderId: req1.record!.id,
      sourceWarehouseId: 'alpha-wh1',
      fulfilledQty: 5,
      reorders: req1.nextReorders!,
      balances,
      movements: [],
      warehouses,
      stores,
      products,
      timestamp: '2026-12-30 10:05',
    }).ok,
    false
  );
});

test('17. Inactive or discontinued variants cannot be reordered or fulfilled', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const inactiveReq = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-s1-v2',
    requestedQty: 5,
    balances,
    stores,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:00',
  });
  assert.equal(inactiveReq.ok, false);

  const syntheticPending: ReorderRequestRecord = {
    id: 'ro-inactive',
    reorderNumber: 'RO-ALPH-1099',
    tenantId: 'alpha',
    storeId: 'alpha-s1',
    storeName: 'Indiranagar Store',
    balanceId: 'bal-s1-v2',
    productId: 'alpha-p1',
    variantId: 'alpha-v2',
    sku: 'SH-1001-BLK-L',
    productName: "Men's Casual Shirt",
    availableAtRequest: 2,
    reorderLevel: 10,
    requestedQty: 5,
    fulfilledQty: 0,
    remainingQty: 5,
    requestedById: 'u-sm-a',
    requestedByName: 'Store Manager A',
    requestedAt: '2026-12-30',
    fulfilmentHistory: [],
  };
  const inactiveFul = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: 'ro-inactive',
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 5,
    reorders: [syntheticPending],
    balances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:05',
  });
  assert.equal(inactiveFul.ok, false);
});

test('18 & 19. Net stock calculation accounts for independent transfers without affecting sales/revenue', () => {
  const { balances } = makeFixtures();
  const storeBal: StockBalanceRecord = {
    ...balances[1],
    onHand: 20,
    reserved: 5,
    damaged: 0,
    reorderLevel: 25,
  };
  assert.equal(computeAvailableStockLocal(storeBal), 15);

  const independentTransfer: StockTransferRecord = {
    id: 'trf-1',
    transferNumber: 'TRF-ALP-101',
    sourceWarehouseId: 'alpha-wh1',
    sourceWarehouseName: 'Bengaluru Central Warehouse',
    destWarehouseId: 'alpha-s1',
    destWarehouseName: 'Indiranagar Store',
    items: [
      {
        variantId: 'alpha-v1',
        sku: 'SH-1001-NAV-M',
        productId: 'alpha-p1',
        productName: "Men's Casual Shirt",
        quantity: 5,
      },
    ],
    status: 'In Transit',
    requiresApproval: false,
    requestedBy: 'Inventory Manager',
    notes: 'Independent transfer',
    createdAt: '2026-12-30',
    updatedAt: '2026-12-30',
  };

  const net = computeNetStockPosition(storeBal, [], [independentTransfer]);
  assert.equal(net.available, 15);
  assert.equal(net.pendingTransferQty, 5);
  assert.equal(net.netPosition, 20);
  assert.equal(net.isLowStock, true);
  assert.equal(net.suggestedQty, 30); // 25*2 - (15 + 5) = 30
});

test('20. Legacy reorder records migrate safely without duplicate stock movement', () => {
  const cancelledLegacy = migrateLegacyReorderRecord(
    {
      id: 'leg-1',
      reorderNumber: 'RO-ALPH-1001',
      tenantId: 'alpha',
      targetWarehouseId: 'alpha-s1',
      targetWarehouseName: 'Indiranagar Store',
      balanceId: 'bal-s1-v1',
      productId: 'alpha-p1',
      variantId: 'alpha-v1',
      sku: 'SH-1001-NAV-M',
      productName: "Men's Casual Shirt",
      requestedQty: 20,
      receivedQty: 0,
      status: 'Cancelled',
      linkedTransferId: 'trf-old-1',
      requestedBy: 'Legacy',
      requestedAt: '2026-12-20',
    },
    'alpha'
  );
  assert.equal(cancelledLegacy.remainingQty, 0);
  assert.equal(cancelledLegacy.legacyLinkedTransferId, 'trf-old-1');
  assert.equal(cancelledLegacy.migratedFromLegacy, true);

  const openLegacy = migrateLegacyReorderRecord(
    {
      id: 'leg-2',
      reorderNumber: 'RO-ALPH-1002',
      tenantId: 'alpha',
      targetWarehouseId: 'alpha-s1',
      targetWarehouseName: 'Indiranagar Store',
      balanceId: 'bal-s1-v1',
      productId: 'alpha-p1',
      variantId: 'alpha-v1',
      sku: 'SH-1001-NAV-M',
      productName: "Men's Casual Shirt",
      requestedQty: 20,
      receivedQty: 5,
      status: 'Requested',
    },
    'alpha'
  );
  assert.equal(openLegacy.fulfilledQty, 5);
  assert.equal(openLegacy.remainingQty, 15);
});

test('21. Warehouse reorder is fulfilled by another warehouse with stock; self-fulfilment and store-user warehouse reorder rejected', () => {
  const { stores, warehouses, products, balances, storeManagerA, inventoryManager } = makeFixtures();
  const wh2LowBal: StockBalanceRecord = {
    ...balances[0],
    id: 'bal-wh2-v1',
    warehouseId: 'alpha-wh2',
    warehouseName: 'Hyderabad Regional Warehouse',
    onHand: 5,
    reorderLevel: 20,
  };
  const allBalances = [...balances, wh2LowBal];

  // Store user cannot create reorder for a warehouse
  const storeUserWhReq = createReorderRequestPure({
    tenantId: 'alpha',
    actor: storeManagerA,
    balanceId: 'bal-wh2-v1',
    requestedQty: 15,
    balances: allBalances,
    stores,
    warehouses,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:20',
  });
  assert.equal(storeUserWhReq.ok, false);

  // Inventory Manager creates reorder for low-stock Warehouse 2
  const whReq = createReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    balanceId: 'bal-wh2-v1',
    requestedQty: 25,
    balances: allBalances,
    stores,
    warehouses,
    products,
    existingReorders: [],
    timestamp: '2026-12-30 10:21',
  });
  assert.equal(whReq.ok, true);
  assert.equal(whReq.record?.locationType, 'Warehouse');

  // Cannot fulfil Warehouse 2 from Warehouse 2 itself
  const selfFul = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: whReq.record!.id,
    sourceWarehouseId: 'alpha-wh2',
    fulfilledQty: 5,
    reorders: whReq.nextReorders!,
    balances: allBalances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:22',
  });
  assert.equal(selfFul.ok, false);

  // Warehouse 1 (with 100 onHand) fulfils 25 units for Warehouse 2
  const wh1Ful = fulfilReorderRequestPure({
    tenantId: 'alpha',
    actor: inventoryManager,
    reorderId: whReq.record!.id,
    sourceWarehouseId: 'alpha-wh1',
    fulfilledQty: 25,
    reorders: whReq.nextReorders!,
    balances: allBalances,
    movements: [],
    warehouses,
    stores,
    products,
    timestamp: '2026-12-30 10:23',
  });
  assert.equal(wh1Ful.ok, true);
  assert.equal(wh1Ful.nextBalances!.find((b) => b.id === 'bal-wh1-v1')?.onHand, 75);
  assert.equal(wh1Ful.nextBalances!.find((b) => b.id === 'bal-wh2-v1')?.onHand, 30);
  assert.equal(wh1Ful.nextReorders![0].remainingQty, 0);
});
