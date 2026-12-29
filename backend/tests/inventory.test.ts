import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASS = `InvPass!${runSuffix}9`;

describe("Inventory Module — Balances, Receipts/Issues/Counts/Adjustments, Movements & Transfers", () => {
  let tenantAId: string;
  let tenantBId: string;
  let superAdminToken: string;
  let companyAdminToken: string;
  let inventoryManagerToken: string;
  let salesManagerToken: string;
  let salesExecToken: string;
  let tenantBToken: string;

  let branchId: string;
  let warehouseId: string;
  let storeId: string;
  let variantId: string;
  let balanceId: string;
  let receiptMovementId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `inv-alpha-${runSuffix}`,
          displayName: `Inv Alpha ${runSuffix}`,
          currency: "INR",
          currencySymbol: "₹",
        },
        superAdmin: {
          firstName: "Super",
          lastName: "Owner",
          email: `csa-inv-${runSuffix}@example.invalid`,
          phone: "0922221111",
          password: TEST_PASS,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    superAdminToken = regA.body.data.tokens.accessToken;

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `inv-beta-${runSuffix}`,
          displayName: `Inv Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: `beta-inv-${runSuffix}@example.invalid`,
          phone: "0922221112",
          password: TEST_PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    const brRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Hub Branch", branchType: "Head Office" });
    assert.equal(brRes.status, 201);
    branchId = brRes.body.data.id;

    const whRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Main Warehouse", branchId });
    assert.equal(whRes.status, 201);
    warehouseId = whRes.body.data.id;

    const stRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Flagship Store", branchId });
    assert.equal(stRes.status, 201);
    storeId = stRes.body.data.id;

    // Create Company Admin, Inventory Manager, Sales Manager, Sales Executive
    const createAndLogin = async (
      fullName: string,
      emailPrefix: string,
      phone: string,
      roleCode: string
    ) => {
      const email = `${emailPrefix}-${runSuffix}@example.invalid`;
      const res = await request(app)
        .post("/api/v1/users")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          fullName,
          email,
          phone,
          password: TEST_PASS,
          branchId,
          roleCodes: [roleCode],
          dataScopes: [{ module: "*", scopeType: "COMPANY" }],
        });
      assert.equal(res.status, 201);
      const login = await request(app).post("/api/v1/auth/sign-in").send({
        identifier: email,
        password: TEST_PASS,
      });
      assert.equal(login.status, 200);
      return login.body.data.tokens.accessToken as string;
    };

    companyAdminToken = await createAndLogin("Comp Admin", "ca-inv", "0922221113", "COMPANY_ADMIN");
    inventoryManagerToken = await createAndLogin("Inv Manager", "im-inv", "0922221114", "INVENTORY_MANAGER");
    salesManagerToken = await createAndLogin("Sales Mgr", "sm-inv", "0922221115", "SALES_MANAGER");
    salesExecToken = await createAndLogin("Sales Exec", "se-inv", "0922221116", "SALES_EXECUTIVE");

    // Create Category + Product Variant (0 opening stock)
    const catRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Denim Jackets" });
    assert.equal(catRes.status, 201);

    const prodRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Selvedge Trucker Jacket",
        code: `STJ-${runSuffix}`,
        categoryId: catRes.body.data.id,
        variants: [
          {
            sku: `STJ-${runSuffix}-IND-L`,
            colour: "Indigo",
            size: "L",
            mrp: 3999,
            sellingPrice: 2999,
            purchasePrice: 1200,
            reorderLevel: 15,
          },
        ],
      });
    assert.equal(prodRes.status, 201);
    variantId = prodRes.body.data.variants[0].id;
  });

  after(async () => {
    await prisma.stockTransferLine.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockTransfer.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockAdjustmentLine.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockAdjustment.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockCountLine.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockCount.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockMovement.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockBalance.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.qRIdentity.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.productVariant.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.product.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantAId, tenantBId] } },
    });
    await disconnectPrisma();
  });

  it("Reuses inventory:* permissions only and enforces unitCost field permissions across roles", async () => {
    // Ensure no transfers:* or stock_movements:* permission codes exist
    const extraPerms = await prisma.permission.count({
      where: { module: { in: ["transfers", "stock_movements"] } },
    });
    assert.equal(extraPerms, 0);

    // Sales Executive has inventory:read (without unitCost) but lacks inventory:create -> 403 on POST /receipts
    const seRead = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seRead.status, 200);
    assert.equal(seRead.body.data.fieldAccess.canViewUnitCost, false);
    assert.equal(seRead.body.data.fieldAccess.canEditUnitCost, false);

    const deniedReceipt = await request(app)
      .post("/api/v1/inventory/receipts")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        quantity: 10,
      });
    assert.equal(deniedReceipt.status, 403);

    // Company Admin CANNOT enter or edit receipt unitCost (canEdit: false) -> 403
    const caCostBlocked = await request(app)
      .post("/api/v1/inventory/receipts")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        quantity: 20,
        unitCost: 1100,
      });
    assert.equal(caCostBlocked.status, 403);

    // Inventory Manager CAN enter receipt unitCost (canEdit: true) -> 201
    const imReceipt = await request(app)
      .post("/api/v1/inventory/receipts")
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        quantity: 50,
        unitCost: 1150,
        supplierName: "Denim Mills",
        referenceNumber: "PO-1001",
      });
    assert.equal(imReceipt.status, 201);
    balanceId = imReceipt.body.data.balanceId;
    receiptMovementId = imReceipt.body.data.movementId;
    assert.equal(imReceipt.body.data.balanceAfter, 50);
    assert.equal(imReceipt.body.data.unitCost, 1150);

    // Company Super Admin CAN enter receipt unitCost -> 201
    const saReceipt = await request(app)
      .post("/api/v1/inventory/receipts")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        quantity: 10,
        unitCost: 1200,
      });
    assert.equal(saReceipt.status, 201);
    assert.equal(saReceipt.body.data.balanceAfter, 60);

    // Company Admin CAN view stock balances and valuation (canView: true, canEdit: false)
    const caBalances = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(caBalances.status, 200);
    assert.equal(caBalances.body.data.fieldAccess.canViewUnitCost, true);
    assert.equal(caBalances.body.data.fieldAccess.canEditUnitCost, false);
    assert.ok("totalValuation" in caBalances.body.data.kpis);
    assert.ok("unitCost" in caBalances.body.data.items[0]);

    // Sales Manager has inventory:read? Check: permissionCatalog gives SALES_MANAGER inventory:read with unitCost canView: false
    const smBalances = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smBalances.status, 200);
    assert.equal(smBalances.body.data.fieldAccess.canViewUnitCost, false);
    assert.equal("totalValuation" in smBalances.body.data.kpis, false);
    assert.equal("unitCost" in smBalances.body.data.items[0], false);
  });

  it("Enforces negative stock adjustment self-approval rule (blocked for non-Super-Admin, allowed for Company Super Admin)", async () => {
    // Inventory Manager submits negative adjustment -> queued as PENDING_APPROVAL (never auto-posted)
    const negAdj = await request(app)
      .post("/api/v1/inventory/adjustments")
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        direction: "Decrease",
        quantity: 5,
        reason: "Lost / Missing Stock",
        remarks: "Shelf shortage",
      });
    assert.equal(negAdj.status, 201);
    assert.equal(negAdj.body.data.status, "PENDING_APPROVAL");
    const adjId = negAdj.body.data.id;

    // Inventory Manager CANNOT approve their own negative adjustment -> 403
    const selfApproveBlocked = await request(app)
      .post(`/api/v1/inventory/adjustments/${adjId}/approve`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({ decision: "APPROVED" });
    assert.equal(selfApproveBlocked.status, 403);

    // Company Admin (another manager with inventory:approve) approves it -> 200 POSTED
    const peerApprove = await request(app)
      .post(`/api/v1/inventory/adjustments/${adjId}/approve`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ decision: "APPROVED", remarks: "Verified shrinkage" });
    assert.equal(peerApprove.status, 200);
    assert.equal(peerApprove.body.data.status, "POSTED");

    // Verify On-Hand is now 55
    const balCheck1 = await request(app)
      .get(`/api/v1/inventory/balances/${balanceId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(balCheck1.body.data.onHand, 55);
    assert.equal(balCheck1.body.data.available, 55);

    // Exception: Company Super Admin submits negative Damaged Stock adjustment -> auto-POSTED cleanly
    const saNegAdj = await request(app)
      .post("/api/v1/inventory/adjustments")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        direction: "Decrease",
        quantity: 5,
        reason: "Damaged Stock",
        remarks: "Water stain",
      });
    assert.equal(saNegAdj.status, 201);
    assert.equal(saNegAdj.body.data.status, "POSTED");

    const balCheck2 = await request(app)
      .get(`/api/v1/inventory/balances/${balanceId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(balCheck2.body.data.onHand, 55);
    assert.equal(balCheck2.body.data.damaged, 5);
    assert.equal(balCheck2.body.data.available, 50);
  });

  it("Enforces inter-warehouse/store transfer self-approval rule, dispatch, partial/full receipt, and cross-tenant isolation", async () => {
    // Inventory Manager creates transfer Warehouse -> Store (15 units)
    const createTrf = await request(app)
      .post("/api/v1/inventory/transfers")
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        sourceWarehouseId: warehouseId,
        destinationStoreId: storeId,
        reason: "Store Replenishment",
        requiresApproval: true,
        items: [{ productVariantId: variantId, quantity: 15 }],
      });
    assert.equal(createTrf.status, 201);
    assert.equal(createTrf.body.data.status, "REQUESTED");
    const transferId = createTrf.body.data.id;

    // Inventory Manager CANNOT approve their own transfer -> 403
    const selfTrfApprove = await request(app)
      .post(`/api/v1/inventory/transfers/${transferId}/approve`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`);
    assert.equal(selfTrfApprove.status, 403);

    // Company Admin approves -> 200 APPROVED
    const adminTrfApprove = await request(app)
      .post(`/api/v1/inventory/transfers/${transferId}/approve`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(adminTrfApprove.status, 200);
    assert.equal(adminTrfApprove.body.data.status, "APPROVED");

    // Dispatch from Warehouse -> IN_TRANSIT (Warehouse available drops 50 -> 35)
    const dispatchRes = await request(app)
      .post(`/api/v1/inventory/transfers/${transferId}/dispatch`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({ carrierRef: "CARRIER-99" });
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.body.data.status, "IN_TRANSIT");

    // Partial receipt at Store (10 of 15) -> PARTIALLY_RECEIVED
    const partialRec = await request(app)
      .post(`/api/v1/inventory/transfers/${transferId}/receive`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        receiptRemarks: "First box received",
        items: [{ productVariantId: variantId, receivedQuantity: 10, rejectedQuantity: 0 }],
      });
    assert.equal(partialRec.status, 200);
    assert.equal(partialRec.body.data.status, "PARTIALLY_RECEIVED");

    // Remaining receipt (5 of 15) -> RECEIVED
    const finalRec = await request(app)
      .post(`/api/v1/inventory/transfers/${transferId}/receive`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        receiptRemarks: "Remaining units received",
        items: [{ productVariantId: variantId, receivedQuantity: 5, rejectedQuantity: 0 }],
      });
    assert.equal(finalRec.status, 200);
    assert.equal(finalRec.body.data.status, "RECEIVED");

    // Company Super Admin CAN create and approve their own transfer (exception)
    const saTrf = await request(app)
      .post("/api/v1/inventory/transfers")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sourceWarehouseId: warehouseId,
        destinationStoreId: storeId,
        requiresApproval: true,
        items: [{ productVariantId: variantId, quantity: 5 }],
      });
    assert.equal(saTrf.status, 201);
    const saSelfApprove = await request(app)
      .post(`/api/v1/inventory/transfers/${saTrf.body.data.id}/approve`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(saSelfApprove.status, 200);
    assert.equal(saSelfApprove.body.data.status, "APPROVED");

    // Cross-tenant isolation: Tenant B gets 404 on Tenant A's balance & transfer
    const crossBal = await request(app)
      .get(`/api/v1/inventory/balances/${balanceId}`)
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(crossBal.status, 404);

    const crossApprove = await request(app)
      .post(`/api/v1/inventory/transfers/${saTrf.body.data.id}/approve`)
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(crossApprove.status, 404);
  });

  it("Supports stock counts, ledger export, movement reversal, and low-stock reorder level filtering", async () => {
    // Update reorder level above current available (35) so it triggers Low-Stock Alert
    const reorderRes = await request(app)
      .patch(`/api/v1/inventory/balances/${balanceId}/reorder-level`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({ reorderLevel: 40 });
    assert.equal(reorderRes.status, 200);

    const lowStockList = await request(app)
      .get("/api/v1/inventory/balances?lowStockOnly=true")
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(lowStockList.status, 200);
    assert.ok(lowStockList.body.data.items.some((i: { id: string }) => i.id === balanceId));

    // Export ledger CSV (quantities only)
    const exportRes = await request(app)
      .get("/api/v1/inventory/movements/export")
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.headers["content-type"].includes("text/csv"));
    assert.ok(exportRes.text.includes("Qty Change"));

    // Reverse receipt movement (cannot double-reverse -> 409)
    const revRes = await request(app)
      .post(`/api/v1/inventory/movements/${receiptMovementId}/reverse`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ reason: "Wrong GRN entry" });
    assert.equal(revRes.status, 400); // Reversing 50 when only 35 available is blocked cleanly!

    // Valid issue + reversal
    const issueRes = await request(app)
      .post("/api/v1/inventory/issues")
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        productVariantId: variantId,
        warehouseId,
        quantity: 3,
        reason: "Samples",
        issueToType: "Department",
        issueToTarget: "Design",
      });
    assert.equal(issueRes.status, 201);

    const revIssue = await request(app)
      .post(`/api/v1/inventory/movements/${issueRes.body.data.movementId}/reverse`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ reason: "Samples returned" });
    assert.equal(revIssue.status, 201);

    const doubleRev = await request(app)
      .post(`/api/v1/inventory/movements/${issueRes.body.data.movementId}/reverse`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ reason: "Duplicate attempt" });
    assert.equal(doubleRev.status, 409);

    // Stock count with negative variance blocked from self-approval
    const cntRes = await request(app)
      .post("/api/v1/inventory/counts")
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({
        warehouseId,
        reason: "Shelf Audit",
        items: [{ productVariantId: variantId, physicalQuantity: 38 }],
      });
    assert.equal(cntRes.status, 201);
    assert.equal(cntRes.body.data.status, "PENDING_APPROVAL");

    const cntSelfApprove = await request(app)
      .post(`/api/v1/inventory/counts/${cntRes.body.data.id}/approve`)
      .set("Authorization", `Bearer ${inventoryManagerToken}`)
      .send({ decision: "APPROVED" });
    assert.equal(cntSelfApprove.status, 403);

    const cntPeerApprove = await request(app)
      .post(`/api/v1/inventory/counts/${cntRes.body.data.id}/approve`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ decision: "APPROVED" });
    assert.equal(cntPeerApprove.status, 200);
    assert.equal(cntPeerApprove.body.data.status, "APPROVED");
  });
});
