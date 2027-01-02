import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const PASS = "StrongPass@123";
const runSuffix = Date.now().toString(36).toUpperCase();
const runLower = runSuffix.toLowerCase();

describe("Shift Check-In / Check-Out Gate & Multi-Device Sync (Field Executive & Store Executive)", () => {
  let tenantId = "";
  let tenantSlug = "";
  let superAdminToken = "";
  let storeId = "";
  let productId = "";
  let variantId = "";

  const fieldExecEmail = `field-gate-${runLower}@example.invalid`;
  const storeExecEmail = `store-gate-${runLower}@example.invalid`;

  let fieldExecToken = "";
  let fieldExecId = "";
  let storeExecToken = "";
  let storeExecId = "";

  before(async () => {
    tenantSlug = `shift-gate-${runLower}`;
    const regRes = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: tenantSlug, displayName: `Shift Gate Textiles ${runSuffix}` },
        superAdmin: {
          firstName: "Arjun",
          lastName: "Admin",
          email: `admin-gate-${runLower}@example.invalid`,
          password: PASS,
        },
      });
    assert.equal(regRes.status, 201);
    tenantId = regRes.body.data.tenant.id;
    superAdminToken = regRes.body.data.tokens.accessToken;

    const branch = await prisma.branch.create({
      data: {
        tenantId,
        branchCode: `BR-${runSuffix}`,
        branchName: "Shift Gate HQ",
        isHeadOffice: true,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    const store = await prisma.store.create({
      data: {
        tenantId,
        branchId: branch.id,
        storeCode: `SG-${runSuffix}`,
        storeName: "Shift Gate Flagship Store",
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    // Create Product + Variant with Stock in store
    const cat = await prisma.productCategory.create({
      data: { tenantId, code: `CAT-${runSuffix}`, name: "Apparel" },
    });
    const prod = await prisma.product.create({
      data: {
        tenantId,
        categoryId: cat.id,
        productCode: `PRD-${runSuffix}`,
        productName: "Cotton Kurta",
      },
    });
    productId = prod.id;
    const variant = await prisma.productVariant.create({
      data: {
        tenantId,
        productId,
        sku: `SG-${runSuffix}-M`,
        variantName: "Cotton Kurta Navy / M",
        size: "M",
        colour: "Navy",
        mrp: 1500,
        sellingPrice: 1200,
        purchasePrice: 700,
      },
    });
    variantId = variant.id;
    await prisma.stockBalance.create({
      data: {
        tenantId,
        productVariantId: variantId,
        storeId,
        onHandQuantity: 20,
        reservedQuantity: 0,
        damagedQuantity: 0,
        availableQuantity: 20,
      },
    });

    // Create Field Executive (SALES_EXECUTIVE)
    const feRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        firstName: "Neha",
        lastName: "Field",
        email: fieldExecEmail,
        phone: "9811112201",
        password: PASS,
        roleCodes: ["SALES_EXECUTIVE"],
        branchId: branch.id,
      });
    assert.equal(feRes.status, 201);
    fieldExecId = feRes.body.data.id;

    const feLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: fieldExecEmail,
      password: PASS,
    });
    assert.equal(feLogin.status, 200);
    fieldExecToken = feLogin.body.data.tokens.accessToken;

    // Create Store Executive (STORE_EXECUTIVE)
    const seRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        firstName: "Riya",
        lastName: "Store",
        email: storeExecEmail,
        phone: "9811112202",
        password: PASS,
        roleCodes: ["STORE_EXECUTIVE"],
        branchId: branch.id,
        storeId,
        authorizedStoreIds: [storeId],
        authorizedWorkingModes: ["IN_HOUSE"],
        defaultWorkingMode: "IN_HOUSE",
      });
    assert.equal(seRes.status, 201);
    storeExecId = seRes.body.data.id;

    const seLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: storeExecEmail,
      password: PASS,
    });
    assert.equal(seLogin.status, 200);
    storeExecToken = seLogin.body.data.tokens.accessToken;
  });

  after(async () => {
    if (tenantId) {
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
    }
    await disconnectPrisma();
  });

  it("Enforces Read-Only before Check-In, syncs across sessions, records timings, and locks after Check-Out for Field Executive", async () => {
    const clientDate = new Date().toISOString().slice(0, 10);

    // 1. Before Check-In: GET works (read-only), POST blocked with CHECK_IN_REQUIRED
    const statusBefore = await request(app)
      .get(`/api/v1/attendance/my-status?date=${clientDate}`)
      .set("Authorization", `Bearer ${fieldExecToken}`);
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.data.shiftState, "NOT_CHECKED_IN");
    assert.equal(statusBefore.body.data.isShiftGated, true);

    const leadsReadBefore = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${fieldExecToken}`);
    assert.equal(leadsReadBefore.status, 200);

    const blockedCreate = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${fieldExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({
        leadName: "Blocked Prospect",
        mobileNumber: "9811112299",
        leadSource: "Walk-in",
      });
    assert.equal(blockedCreate.status, 403);
    assert.equal(blockedCreate.body.error.code, "CHECK_IN_REQUIRED");

    // Non-gated Company Super Admin is NOT blocked without check-in
    const adminLeadRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        leadName: "Admin Lead",
        mobileNumber: "9811112298",
        leadSource: "Walk-in",
      });
    assert.equal(adminLeadRes.status, 201);

    // 2. Check In as Field Executive
    const checkInRes = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${fieldExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({
        date: clientDate,
        locationStatus: "VERIFIED",
        lat: 12.9716,
        lng: 77.5946,
      });
    assert.equal(checkInRes.status, 201);
    assert.ok(checkInRes.body.data.checkInAt);
    assert.equal(checkInRes.body.data.checkOutAt, null);

    // 3. Simulate logging in on a second device with same credentials -> still CHECKED_IN
    const secondDeviceLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: fieldExecEmail,
      password: PASS,
    });
    assert.equal(secondDeviceLogin.status, 200);
    const device2Token = secondDeviceLogin.body.data.tokens.accessToken as string;

    const statusDevice2 = await request(app)
      .get(`/api/v1/attendance/my-status?date=${clientDate}`)
      .set("Authorization", `Bearer ${device2Token}`);
    assert.equal(statusDevice2.status, 200);
    assert.equal(statusDevice2.body.data.shiftState, "CHECKED_IN");
    assert.ok(statusDevice2.body.data.record?.checkInAt);

    // 4. Functional actions work on Device 2 while checked in
    const createdLead = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${device2Token}`)
      .set("X-Client-Date", clientDate)
      .send({
        leadName: "Allowed Lead",
        mobileNumber: "9811112297",
        leadSource: "Walk-in",
      });
    assert.equal(createdLead.status, 201);

    // 5. Check Out -> records checkOutAt and locks mutations again
    const checkOutRes = await request(app)
      .post("/api/v1/attendance/check-out")
      .set("Authorization", `Bearer ${device2Token}`)
      .set("X-Client-Date", clientDate)
      .send({ date: clientDate, lat: 12.972, lng: 77.595 });
    assert.equal(checkOutRes.status, 200);
    assert.ok(checkOutRes.body.data.checkInAt);
    assert.ok(checkOutRes.body.data.checkOutAt);

    // Attendance tab list shows check-in and check-out timings
    const attListRes = await request(app)
      .get(`/api/v1/attendance?date=${clientDate}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(attListRes.status, 200);
    const rec = attListRes.body.data.items.find(
      (i: { employeeId: string }) => i.employeeId === fieldExecId
    );
    assert.ok(rec);
    assert.ok(rec.checkInAt);
    assert.ok(rec.checkOutAt);

    // Subsequent mutations blocked with SHIFT_CHECKED_OUT, GET still allowed
    const blockedAfterOut = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${fieldExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({
        leadName: "Post Checkout Lead",
        mobileNumber: "9811112296",
        leadSource: "Walk-in",
      });
    assert.equal(blockedAfterOut.status, 403);
    assert.equal(blockedAfterOut.body.error.code, "SHIFT_CHECKED_OUT");

    const readAfterOut = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${fieldExecToken}`);
    assert.equal(readAfterOut.status, 200);
  });

  it("Enforces Check-In / Check-Out Gate & multi-device sync for Store Executive POS Billing", async () => {
    const clientDate = new Date().toISOString().slice(0, 10);

    // 1. Before Check-In: GET POS sales allowed, POST POS hold blocked
    const posListBefore = await request(app)
      .get("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${storeExecToken}`);
    assert.equal(posListBefore.status, 200);

    const holdBlocked = await request(app)
      .post("/api/v1/pos/holds")
      .set("Authorization", `Bearer ${storeExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({
        storeId,
        paymentMethod: "CASH",
        lines: [{ productId, productVariantId: variantId, quantity: 1, unitPrice: 1200, taxPct: 0 }],
      });
    assert.equal(holdBlocked.status, 403);
    assert.equal(holdBlocked.body.error.code, "CHECK_IN_REQUIRED");

    // 2. Check In as Store Executive
    const seCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${storeExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({ date: clientDate, locationStatus: "VERIFIED" });
    assert.equal(seCheckIn.status, 201);

    // 3. Log in from another device -> sees CHECKED_IN and can complete POS sale
    const device2Login = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: storeExecEmail,
      password: PASS,
    });
    assert.equal(device2Login.status, 200);
    const device2Token = device2Login.body.data.tokens.accessToken as string;

    const myStatus2 = await request(app)
      .get(`/api/v1/attendance/my-status?date=${clientDate}`)
      .set("Authorization", `Bearer ${device2Token}`);
    assert.equal(myStatus2.status, 200);
    assert.equal(myStatus2.body.data.shiftState, "CHECKED_IN");

    const posSaleOk = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${device2Token}`)
      .set("X-Client-Date", clientDate)
      .send({
        storeId,
        paymentMethod: "CASH",
        lines: [{ productId, productVariantId: variantId, quantity: 1, unitPrice: 1200, taxPct: 0 }],
      });
    assert.equal(posSaleOk.status, 201);

    // 4. Check Out -> subsequent POS hold / sale blocked with SHIFT_CHECKED_OUT
    const seCheckOut = await request(app)
      .post("/api/v1/attendance/check-out")
      .set("Authorization", `Bearer ${device2Token}`)
      .set("X-Client-Date", clientDate)
      .send({ date: clientDate });
    assert.equal(seCheckOut.status, 200);
    assert.ok(seCheckOut.body.data.checkInAt);
    assert.ok(seCheckOut.body.data.checkOutAt);

    const posSaleBlockedAfterOut = await request(app)
      .post("/api/v1/pos/sales")
      .set("Authorization", `Bearer ${storeExecToken}`)
      .set("X-Client-Date", clientDate)
      .send({
        storeId,
        paymentMethod: "CASH",
        lines: [{ productId, productVariantId: variantId, quantity: 1, unitPrice: 1200, taxPct: 0 }],
      });
    assert.equal(posSaleBlockedAfterOut.status, 403);
    assert.equal(posSaleBlockedAfterOut.body.error.code, "SHIFT_CHECKED_OUT");

    const seAttList = await request(app)
      .get(`/api/v1/attendance?ownership=mine&date=${clientDate}`)
      .set("Authorization", `Bearer ${storeExecToken}`);
    assert.equal(seAttList.status, 200);
    const seRec = seAttList.body.data.items.find(
      (i: { employeeId: string }) => i.employeeId === storeExecId
    );
    assert.ok(seRec?.checkInAt);
    assert.ok(seRec?.checkOutAt);
  });
});
