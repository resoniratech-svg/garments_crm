import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `Stage3Test!${runSuffix}9`;

describe("Stage 3 Backend — Label Print History, Attribute Update & Transfer Transport Details", () => {
  let platformAdminId: string;
  let tenantId: string;
  let superAdminToken: string;
  let warehouseId: string;
  let storeId: string;
  let variantId: string;
  let attributeId: string;

  before(async () => {
    const hash = await hashPassword(PASS);
    const pa = await prisma.platformAdmin.create({
      data: {
        fullName: "Stage3 Test Operator",
        email: `s3-pa-${runLower}@example.invalid`,
        passwordHash: hash,
        role: "PLATFORM_SUPER_ADMIN",
        status: "ACTIVE",
      },
    });
    platformAdminId = pa.id;

    const paLogin = await request(app).post("/api/v1/platform/auth/login").send({
      email: pa.email,
      password: PASS,
    });
    const paToken = paLogin.body.data.tokens.accessToken;

    const onb = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${paToken}`)
      .send({
        name: `Stage3 Apparel ${runSuffix}`,
        code: `S3-${runSuffix}`,
        region: "IN-South",
        currency: "INR",
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        dateFormat: "DD MMM YYYY",
        hqBranchName: "BLR HQ",
        hqCity: "Bengaluru",
        planName: "Scale",
        billingCycle: "Monthly",
        subscriptionPrice: 500,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: ["dashboard", "categories", "product_catalogue", "qr_barcode", "inventory", "stock_movements", "transfers"],
        superAdminName: "Rohan Stage3",
        superAdminEmail: `s3-csa-${runLower}@example.invalid`,
        superAdminPassword: PASS,
      });
    assert.equal(onb.status, 201);
    tenantId = onb.body.data.tenant.id;
    const branchId = onb.body.data.hqBranch.id;

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: `s3-csa-${runLower}@example.invalid`,
      password: PASS,
    });
    superAdminToken = loginRes.body.data.tokens.accessToken;

    const whRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ branchId, warehouseName: "Central Depot", addressLine: "Indiranagar", city: "Bengaluru", state: "Karnataka" });
    assert.equal(whRes.status, 201);
    warehouseId = whRes.body.data.id;

    const stRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ branchId, storeName: "Flagship Store", addressLine: "MG Road", city: "Bengaluru", state: "Karnataka" });
    assert.equal(stRes.status, 201);
    storeId = stRes.body.data.id;

    const catRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Mens Shirts", code: `SHRT-${runSuffix}` });
    assert.equal(catRes.status, 201);

    const attrRes = await request(app)
      .post("/api/v1/catalog/attributes")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Fabric",
        categoryId: catRes.body.data.id,
        attributeType: "SELECT",
        values: ["Cotton", "Linen"],
      });
    assert.equal(attrRes.status, 201);
    attributeId = attrRes.body.data.id;

    const prodRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Oxford Formal Shirt",
        code: `OXF-${runSuffix}`,
        categoryId: catRes.body.data.id,
        openingLocation: { warehouseId },
        variants: [
          {
            sku: `OXF-${runSuffix}-NVY-M`,
            colour: "Navy Blue",
            size: "M",
            mrp: 1999,
            sellingPrice: 1699,
            purchasePrice: 950,
            openingStock: 40,
          },
        ],
      });
    assert.equal(prodRes.status, 201);
    variantId = prodRes.body.data.variants[0].id;
  });

  after(async () => {
    if (tenantId) {
      await prisma.tenant.delete({ where: { id: tenantId } }).catch(() => undefined);
    }
    if (platformAdminId) {
      await prisma.platformAdmin.delete({ where: { id: platformAdminId } }).catch(() => undefined);
    }
    await disconnectPrisma();
  });

  it("Updates category attributes and records/queries label print history", async () => {
    const patchAttr = await request(app)
      .patch(`/api/v1/catalog/attributes/${attributeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Fabric Blend",
        isRequired: true,
        values: ["Cotton", "Linen", "Silk Blend"],
      });
    assert.equal(patchAttr.status, 200);
    assert.equal(patchAttr.body.data.name, "Fabric Blend");
    assert.equal(patchAttr.body.data.values.length, 3);

    const logRes = await request(app)
      .post("/api/v1/catalog/labels/history")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        items: [
          { productVariantId: variantId, action: "Print", template: "standard", copies: 4 },
          { productVariantId: variantId, action: "PNG", template: "price", copies: 1 },
        ],
      });
    assert.equal(logRes.status, 201);
    assert.equal(logRes.body.data.length, 2);

    const histRes = await request(app)
      .get("/api/v1/catalog/labels/history")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.data.items.length, 2);
  });

  it("Stores and returns dispatchMode, carrierName, driverName, and driverPhone on Stock Transfers", async () => {
    const createTrf = await request(app)
      .post("/api/v1/inventory/transfers")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sourceWarehouseId: warehouseId,
        destinationStoreId: storeId,
        requiresApproval: false,
        reason: "Store Replenishment",
        dispatchMode: "Transport / Lorry",
        carrierName: "BlueDart Freight",
        items: [{ productVariantId: variantId, quantity: 10 }],
      });
    assert.equal(createTrf.status, 201);

    const dispatchRes = await request(app)
      .post(`/api/v1/inventory/transfers/${createTrf.body.data.id}/dispatch`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        dispatchMode: "Other",
        customDispatchMode: "Air Cargo Express",
        carrierName: "BlueDart Air",
        carrierRef: "AWB-778899",
        driverName: "Suresh Driver",
        driverPhone: "9876501122",
      });
    assert.equal(dispatchRes.status, 200);

    const listRes = await request(app)
      .get("/api/v1/inventory/transfers")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listRes.status, 200);
    const trf = listRes.body.data.items.find((t: { id: string }) => t.id === createTrf.body.data.id);
    assert.ok(trf);
    assert.equal(trf.dispatchMode, "OTHER");
    assert.equal(trf.customDispatchMode, "Air Cargo Express");
    assert.equal(trf.carrierName, "BlueDart Air");
    assert.equal(trf.carrierRef, "AWB-778899");
    assert.equal(trf.driverName, "Suresh Driver");
    assert.equal(trf.driverPhone, "9876501122");
  });

  it("Completes a Stock Transfer directly as RECEIVED when completeImmediately is true", async () => {
    const beforeWh = await request(app)
      .get(`/api/v1/inventory/balances?locationId=${warehouseId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(beforeWh.status, 200);
    const whBeforeQty = beforeWh.body.data.items.find(
      (b: { variantId: string }) => b.variantId === variantId
    ).available;

    const directTrf = await request(app)
      .post("/api/v1/inventory/transfers")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sourceWarehouseId: warehouseId,
        destinationStoreId: storeId,
        reason: "Direct Store Stock Move",
        completeImmediately: true,
        items: [{ productVariantId: variantId, quantity: 5 }],
      });
    assert.equal(directTrf.status, 201);
    assert.equal(directTrf.body.data.status, "RECEIVED");

    const afterWh = await request(app)
      .get(`/api/v1/inventory/balances?locationId=${warehouseId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    const afterStore = await request(app)
      .get(`/api/v1/inventory/balances?locationId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(afterWh.status, 200);
    assert.equal(afterStore.status, 200);

    const whAfterQty = afterWh.body.data.items.find(
      (b: { variantId: string }) => b.variantId === variantId
    ).available;
    const storeAfterQty = afterStore.body.data.items.find(
      (b: { variantId: string }) => b.variantId === variantId
    ).available;
    assert.equal(whAfterQty, whBeforeQty - 5);
    assert.equal(storeAfterQty, 5);
  });
});
