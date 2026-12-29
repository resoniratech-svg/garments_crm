import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `Stage5Test!${runSuffix}9`;

describe("Stage 5 Backend — Dispatches, Invoices & Payment Allocations", () => {
  let platformAdminId: string;
  let tenantId: string;
  let superAdminToken: string;
  let warehouseId: string;
  let customerId: string;
  let productId: string;
  let variantId: string;
  let salesOrderId: string;
  let invoiceId: string;
  let dispatchId: string;

  before(async () => {
    const hash = await hashPassword(PASS);
    const pa = await prisma.platformAdmin.create({
      data: {
        fullName: "Stage5 Test Operator",
        email: `s5-pa-${runLower}@example.invalid`,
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
        name: `Stage5 Apparel ${runSuffix}`,
        code: `S5-${runSuffix}`,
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
        enabledModules: [
          "dashboard",
          "customers",
          "product_catalogue",
          "inventory",
          "sales_targets",
          "quotations",
          "sales_orders",
          "dispatch",
          "invoices",
          "payments",
        ],
        superAdminName: "Rohan Stage5",
        superAdminEmail: `s5-csa-${runLower}@example.invalid`,
        superAdminPassword: PASS,
      });
    assert.equal(onb.status, 201);
    tenantId = onb.body.data.tenant.id;
    const branchId = onb.body.data.hqBranch.id;

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: `s5-csa-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(loginRes.status, 200);
    superAdminToken = loginRes.body.data.tokens.accessToken;

    const whRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchId,
        warehouseName: "Stage5 Main Depot",
        addressLine: "Peenya Industrial Area",
        city: "Bengaluru",
        state: "Karnataka",
      });
    assert.equal(whRes.status, 201);
    warehouseId = whRes.body.data.id;

    const custRes = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        businessName: "Metro Garments Pvt Ltd",
        contactPerson: "Suresh Rao",
        phone: "9876509988",
        email: `metro-${runLower}@example.invalid`,
        branchId,
        address: "Commercial Street",
        city: "Bengaluru",
        state: "Karnataka",
      });
    assert.equal(custRes.status, 201);
    customerId = custRes.body.data.id;

    const catRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Denim Jackets", code: `JKT-${runSuffix}` });
    assert.equal(catRes.status, 201);

    const prodRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Selvedge Trucker Jacket",
        code: `TRK-${runSuffix}`,
        categoryId: catRes.body.data.id,
        openingLocation: { warehouseId },
        variants: [
          {
            sku: `TRK-${runSuffix}-IND-L`,
            colour: "Indigo",
            size: "L",
            mrp: 3500,
            sellingPrice: 3000,
            purchasePrice: 1800,
            openingStock: 20,
          },
        ],
      });
    assert.equal(prodRes.status, 201);
    productId = prodRes.body.data.id;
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

  it("Creates & confirms a Sales Order, dispatches stock, and marks delivery", async () => {
    const orderRes = await request(app)
      .post("/api/v1/sales-orders")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        customerId,
        warehouseId,
        paymentTerms: "Net 15 Days",
        confirmImmediately: true,
        lines: [
          {
            productId,
            productVariantId: variantId,
            description: "Selvedge Trucker Jacket — Indigo / L",
            orderedQuantity: 5,
            unitPrice: 3000,
            discountAmount: 0,
            taxAmount: 1800,
          },
        ],
      });
    assert.equal(orderRes.status, 201);
    salesOrderId = orderRes.body.data.id;
    assert.equal(orderRes.body.data.status, "CONFIRMED");

    // Partial dispatch of 3 units first
    const disp1 = await request(app)
      .post("/api/v1/dispatches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        salesOrderId,
        dispatchMode: "Other",
        customDispatchMode: "Tempo Van",
        carrier: "City Fleet",
        trackingReference: "LR-445511",
        driverName: "Ramesh Kumar",
        driverPhone: "9876543210",
        items: [{ productVariantId: variantId, quantity: 3 }],
      });
    assert.equal(disp1.status, 201);
    dispatchId = disp1.body.data.id;
    assert.equal(disp1.body.data.isPartial, true);
    assert.equal(disp1.body.data.dispatchMode, "OTHER");
    assert.equal(disp1.body.data.customDispatchMode, "Tempo Van");
    assert.equal(disp1.body.data.driverName, "Ramesh Kumar");
    assert.equal(disp1.body.data.driverPhone, "9876543210");

    // Complete dispatch with remaining 2 units
    const disp2 = await request(app)
      .post("/api/v1/dispatches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        salesOrderId,
        dispatchMode: "Courier / Parcel",
        carrier: "Delhivery",
        trackingReference: "DLV-998877",
        items: [{ productVariantId: variantId, quantity: 2 }],
      });
    assert.equal(disp2.status, 201);
    assert.equal(disp2.body.data.isPartial, false);

    // Mark first dispatch delivered
    const deliverRes = await request(app)
      .post(`/api/v1/dispatches/${dispatchId}/deliver`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ podRemarks: "Signed by Store Supervisor" });
    assert.equal(deliverRes.status, 200);
    assert.equal(deliverRes.body.data.status, "DELIVERED");
    assert.equal(deliverRes.body.data.remarks, "Signed by Store Supervisor");

    // Verify order status & stock balance deduction (20 - 5 = 15 on hand)
    const orderCheck = await request(app)
      .get(`/api/v1/sales-orders/${salesOrderId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(orderCheck.status, 200);
    assert.equal(orderCheck.body.data.status, "FULFILLED");

    const balRes = await request(app)
      .get("/api/v1/inventory/balances")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(balRes.status, 200);
    const bal = balRes.body.data.items.find(
      (b: { variantId: string; warehouseId: string | null }) =>
        b.variantId === variantId && b.warehouseId === warehouseId
    );
    assert.ok(bal);
    assert.equal(bal.onHand, 15);
    assert.equal(bal.reserved, 0);
    assert.equal(bal.available, 15);
  });

  it("Generates an Invoice from the Sales Order and records partial & full Payment Allocations", async () => {
    const dueDate = new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10);
    const invRes = await request(app)
      .post("/api/v1/invoices")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        salesOrderId,
        dueDate,
        paymentTerms: "Net 15 Days",
        notes: "Stage 5 Billing Check",
      });
    assert.equal(invRes.status, 201);
    invoiceId = invRes.body.data.id;
    assert.equal(invRes.body.data.totalAmount, 16800);
    assert.equal(invRes.body.data.balanceAmount, 16800);
    assert.equal(invRes.body.data.status, "UNPAID");

    // Record partial payment of 6800
    const pay1 = await request(app)
      .post("/api/v1/payments")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        customerId,
        amount: 6800,
        paymentMethod: "UPI",
        transactionReference: "UPI-50001",
        allocations: [{ invoiceId, allocatedAmount: 6800 }],
      });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.body.data.amount, 6800);
    assert.equal(pay1.body.data.allocations.length, 1);

    const invAfter1 = await request(app)
      .get(`/api/v1/invoices/${invoiceId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(invAfter1.status, 200);
    assert.equal(invAfter1.body.data.amountPaid, 6800);
    assert.equal(invAfter1.body.data.balanceAmount, 10000);
    assert.equal(invAfter1.body.data.status, "PARTIALLY_PAID");

    // Record remaining payment of 10000
    const pay2 = await request(app)
      .post("/api/v1/payments")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        customerId,
        amount: 10000,
        paymentMethod: "BANK_TRANSFER",
        transactionReference: "NEFT-90002",
        allocations: [{ invoiceId, allocatedAmount: 10000 }],
      });
    assert.equal(pay2.status, 201);

    const invAfter2 = await request(app)
      .get(`/api/v1/invoices/${invoiceId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(invAfter2.status, 200);
    assert.equal(invAfter2.body.data.amountPaid, 16800);
    assert.equal(invAfter2.body.data.balanceAmount, 0);
    assert.equal(invAfter2.body.data.status, "PAID");

    const listPay = await request(app)
      .get("/api/v1/payments")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listPay.status, 200);
    assert.equal(listPay.body.data.items.length, 2);
  });
});
