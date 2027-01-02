import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `Stage6Test!${runSuffix}9`;

describe("Stage 6 Backend — POS Billing, Store Sales History, Returns/Exchanges & Daily Closing", () => {
  let platformAdminId: string;
  let tenantId: string;
  let superAdminToken: string;
  let storeId: string;
  let customerId: string;
  let productId: string;
  let variantId: string;
  let replacementVariantId: string;
  let saleId: string;
  let returnId: string;
  let closingId: string;

  before(async () => {
    const hash = await hashPassword(PASS);
    const pa = await prisma.platformAdmin.create({
      data: {
        fullName: "Stage6 Test Operator",
        email: `s6-pa-${runLower}@example.invalid`,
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
        name: `Stage6 Retail ${runSuffix}`,
        code: `S6-${runSuffix}`,
        region: "IN-South",
        currency: "INR",
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        dateFormat: "DD MMM YYYY",
        hqBranchName: "BLR Flagship",
        hqCity: "Bengaluru",
        planName: "Scale",
        billingCycle: "Monthly",
        subscriptionPrice: 500,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: [
          "dashboard",
          "customers",
          "product_catalogue",
          "inventory",
          "pos_billing",
          "sales_history",
          "returns_exchanges",
          "daily_closing",
        ],
        superAdminName: "Rohan Stage6",
        superAdminEmail: `s6-csa-${runLower}@example.invalid`,
        superAdminPassword: PASS,
      });
    assert.equal(onb.status, 201);
    tenantId = onb.body.data.tenant.id;
    const branchId = onb.body.data.hqBranch.id;

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: `s6-csa-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(loginRes.status, 200);
    superAdminToken = loginRes.body.data.tokens.accessToken;

    const stRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchId,
        storeName: "Indiranagar Retail Store",
        addressLine: "100ft Road",
        city: "Bengaluru",
        state: "Karnataka",
      });
    assert.equal(stRes.status, 201);
    storeId = stRes.body.data.id;

    const custRes = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        businessName: "Ananya Boutique",
        contactPerson: "Ananya Rao",
        phone: "9845012345",
        email: `ananya-${runLower}@example.invalid`,
        branchId,
        address: "Koramangala",
        city: "Bengaluru",
        state: "Karnataka",
      });
    assert.equal(custRes.status, 201);
    customerId = custRes.body.data.id;

    const catRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Ethnic Kurtis", code: `KRT-${runSuffix}` });
    assert.equal(catRes.status, 201);

    const prodRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Chanderi Silk Kurti",
        code: `CSK-${runSuffix}`,
        categoryId: catRes.body.data.id,
        taxPercent: 5,
        openingLocation: { storeId },
        variants: [
          {
            sku: `CSK-${runSuffix}-RED-M`,
            colour: "Crimson Red",
            size: "M",
            mrp: 2500,
            sellingPrice: 2000,
            purchasePrice: 1200,
            openingStock: 10,
          },
          {
            sku: `CSK-${runSuffix}-RED-L`,
            colour: "Crimson Red",
            size: "L",
            mrp: 2500,
            sellingPrice: 2000,
            purchasePrice: 1200,
            openingStock: 10,
          },
        ],
      });
    assert.equal(prodRes.status, 201);
    productId = prodRes.body.data.id;
    variantId = prodRes.body.data.variants[0].id;
    replacementVariantId = prodRes.body.data.variants[1].id;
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

  it("Completes a POS sale, deducts store stock, and lists it in POS Sales History", async () => {
    const saleRes = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        customerId,
        paymentMethod: "CASH",
        cashTendered: 5000,
        orderDiscountPct: 0,
        lines: [
          {
            productId,
            productVariantId: variantId,
            quantity: 2,
            unitPrice: 2000,
            discountPct: 0,
            taxPct: 5,
          },
        ],
      });
    assert.equal(saleRes.status, 201);
    saleId = saleRes.body.data.id;
    assert.equal(saleRes.body.data.totalAmount, 4200);
    assert.equal(saleRes.body.data.changeAmount, 800);
    assert.equal(saleRes.body.data.paymentMethod, "CASH");

    const balRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(balRes.status, 200);
    const bal = balRes.body.data.items.find(
      (b: { variantId: string; storeId: string | null }) =>
        b.variantId === variantId && b.storeId === storeId
    );
    assert.ok(bal);
    assert.equal(bal.onHand, 8);
    assert.equal(bal.available, 8);

    const histRes = await request(app)
      .get("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.data.items.length, 1);
    assert.equal(histRes.body.data.items[0].id, saleId);
  });

  it("Enforces inspection-gated Returns, issues Store Credit, and redeems it in a subsequent POS sale", async () => {
    const retRes = await request(app)
      .post("/api/v1/returns")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeSaleId: saleId,
        productVariantId: variantId,
        quantity: 1,
        returnReason: "Customer wants store credit for future purchase",
        resolution: "STORE_CREDIT",
      });
    assert.equal(retRes.status, 201);
    returnId = retRes.body.data.id;
    assert.equal(retRes.body.data.status, "REQUESTED");
    assert.equal(retRes.body.data.stockRestored, false);

    // Cannot approve before inspection
    const earlyApprove = await request(app)
      .post(`/api/v1/returns/${returnId}/approve`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(earlyApprove.status, 400);

    // Inspect and accept for restock
    const inspectRes = await request(app)
      .post(`/api/v1/returns/${returnId}/inspect`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ outcome: "ACCEPTED_FOR_RESTOCK", notes: "Tags intact, unused" });
    assert.equal(inspectRes.status, 200);
    assert.equal(inspectRes.body.data.status, "INSPECTED");

    // Approve & issue Credit Note + Store Credit
    const approveRes = await request(app)
      .post(`/api/v1/returns/${returnId}/approve`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.status, "COMPLETED");
    assert.equal(approveRes.body.data.stockRestored, true);
    assert.ok(approveRes.body.data.creditNoteNumber);

    // Verify stock restored (8 -> 9)
    const balRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const bal = balRes.body.data.items.find(
      (b: { variantId: string; storeId: string | null }) =>
        b.variantId === variantId && b.storeId === storeId
    );
    assert.equal(bal.onHand, 9);

    // Verify Credit Note & Store Credit balance (2100)
    const cnRes = await request(app)
      .get("/api/v1/returns/credit-notes")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(cnRes.status, 200);
    assert.equal(cnRes.body.data.items.length, 1);

    const walletRes = await request(app)
      .get("/api/v1/pos/store-credits")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(walletRes.status, 200);
    assert.equal(walletRes.body.data.balances[customerId], 2100);

    // Redeem Store Credit on a new sale
    const secondSale = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        customerId,
        applyStoreCredit: true,
        paymentMethod: "UPI",
        lines: [
          {
            productId,
            productVariantId: replacementVariantId,
            quantity: 1,
            unitPrice: 2000,
            discountPct: 0,
            taxPct: 5,
          },
        ],
      });
    assert.equal(secondSale.status, 201);
    assert.equal(secondSale.body.data.storeCreditApplied, 2100);
    assert.equal(secondSale.body.data.totalAmount, 0);

    const walletAfter = await request(app)
      .get("/api/v1/pos/store-credits")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(walletAfter.body.data.balances[customerId], 0);
  });

  it("Computes live Daily Shift summary and submits + approves Store Daily Closing", async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const sumRes = await request(app)
      .get(`/api/v1/closings/summary?storeId=${storeId}&date=${todayIso}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.body.data.cashTotal, 4200);
    assert.equal(sumRes.body.data.transactionsCount, 2);

    const closeRes = await request(app)
      .post("/api/v1/closings")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        businessDate: todayIso,
        openingCash: 5000,
        actualClosingCash: 9200,
        remarks: "Balanced shift drawer",
      });
    assert.equal(closeRes.status, 201);
    closingId = closeRes.body.data.id;
    assert.equal(closeRes.body.data.expectedCash, 9200);
    assert.equal(closeRes.body.data.variance, 0);
    assert.equal(closeRes.body.data.status, "SUBMITTED");

    const appRes = await request(app)
      .post(`/api/v1/closings/${closingId}/approve`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.data.status, "APPROVED");
  });

  it("Logs and inspects a multi-line Return with multiple products from a single POS bill", async () => {
    const multiSaleRes = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        customerId,
        paymentMethod: "CARD",
        lines: [
          { productId, productVariantId: variantId, quantity: 2, unitPrice: 2000, taxPct: 0 },
          { productId, productVariantId: replacementVariantId, quantity: 2, unitPrice: 1000, taxPct: 0 },
        ],
      });
    assert.equal(multiSaleRes.status, 201);
    const multiSaleId = multiSaleRes.body.data.id as string;

    const multiRetRes = await request(app)
      .post("/api/v1/returns")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeSaleId: multiSaleId,
        returnReason: "Customer returning multiple items",
        resolution: "REFUND",
        items: [
          { productVariantId: variantId, quantity: 1 },
          { productVariantId: replacementVariantId, quantity: 2 },
        ],
      });
    assert.equal(multiRetRes.status, 201);
    assert.equal(multiRetRes.body.data.lines.length, 2);
    assert.equal(multiRetRes.body.data.quantity, 3);
    assert.equal(multiRetRes.body.data.refundAmount, 4000);
  });

  it("Holds a POS bill without deducting stock or daily closing, resumes and settles it, and supports discarding holds", async () => {
    const balBeforeRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(balBeforeRes.status, 200);
    const balBefore = balBeforeRes.body.data.items.find(
      (b: { variantId: string; storeId: string | null }) =>
        b.variantId === variantId && b.storeId === storeId
    );
    const onHandBefore = balBefore.onHand as number;

    const salesBeforeRes = await request(app)
      .get("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(salesBeforeRes.status, 200);
    const salesCountBefore = salesBeforeRes.body.data.items.length as number;

    const summaryBeforeRes = await request(app)
      .get(`/api/v1/closings/summary?storeId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(summaryBeforeRes.status, 200);

    // 1. Hold a bill
    const holdRes = await request(app)
      .post("/api/v1/pos/holds")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        customerId,
        paymentMethod: "CASH",
        orderDiscountPct: 0,
        notes: "Customer stepped away to pick another item",
        lines: [
          {
            productId,
            productVariantId: variantId,
            quantity: 2,
            unitPrice: 1500,
            discountPct: 0,
            taxPct: 0,
          },
        ],
      });
    assert.equal(holdRes.status, 201);
    const holdId = holdRes.body.data.id as string;
    assert.equal(holdRes.body.data.status, "DRAFT");
    assert.ok(String(holdRes.body.data.saleNumber).startsWith("HOLD-"));

    // 2. Verify held bill appears in GET /api/v1/pos/holds
    const holdsListRes = await request(app)
      .get(`/api/v1/pos/holds?storeId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(holdsListRes.status, 200);
    assert.ok(holdsListRes.body.data.items.some((h: { id: string }) => h.id === holdId));

    // 3. Verify hold did NOT deduct stock, add to Sales History, or change Daily Closing summary
    const balDuringRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const balDuring = balDuringRes.body.data.items.find(
      (b: { variantId: string; storeId: string | null }) =>
        b.variantId === variantId && b.storeId === storeId
    );
    assert.equal(balDuring.onHand, onHandBefore);

    const salesDuringRes = await request(app)
      .get("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(salesDuringRes.body.data.items.length, salesCountBefore);

    const summaryDuringRes = await request(app)
      .get(`/api/v1/closings/summary?storeId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.deepEqual(summaryDuringRes.body.data, summaryBeforeRes.body.data);

    // 4. Settle the held bill via POST /api/v1/pos/sales with holdId
    const settleRes = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        customerId,
        holdId,
        paymentMethod: "CASH",
        orderDiscountPct: 0,
        lines: [
          {
            productId,
            productVariantId: variantId,
            quantity: 2,
            unitPrice: 1500,
            discountPct: 0,
            taxPct: 0,
          },
        ],
      });
    assert.equal(settleRes.status, 201);
    assert.equal(settleRes.body.data.status, "COMPLETED");
    assert.ok(String(settleRes.body.data.saleNumber).startsWith("POS-"));

    // Verify stock deducted, bill added to sales, and hold removed from holds
    const balAfterRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const balAfter = balAfterRes.body.data.items.find(
      (b: { variantId: string; storeId: string | null }) =>
        b.variantId === variantId && b.storeId === storeId
    );
    assert.equal(balAfter.onHand, onHandBefore - 2);

    const salesAfterRes = await request(app)
      .get("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(salesAfterRes.body.data.items.length, salesCountBefore + 1);

    const holdsAfterSettleRes = await request(app)
      .get(`/api/v1/pos/holds?storeId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.ok(!holdsAfterSettleRes.body.data.items.some((h: { id: string }) => h.id === holdId));

    // 5. Hold another bill and discard it
    const hold2Res = await request(app)
      .post("/api/v1/pos/holds")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        storeId,
        paymentMethod: "CARD",
        lines: [
          {
            productId,
            productVariantId: variantId,
            quantity: 1,
            unitPrice: 1500,
            discountPct: 0,
            taxPct: 0,
          },
        ],
      });
    assert.equal(hold2Res.status, 201);
    const hold2Id = hold2Res.body.data.id as string;

    const delRes = await request(app)
      .delete(`/api/v1/pos/holds/${hold2Id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(delRes.status, 200);

    const holdsAfterDiscardRes = await request(app)
      .get(`/api/v1/pos/holds?storeId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.ok(!holdsAfterDiscardRes.body.data.items.some((h: { id: string }) => h.id === hold2Id));
  });
});
