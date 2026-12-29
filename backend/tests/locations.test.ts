import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASSWORD = `LocPass!${runSuffix}9`;

describe("Locations Module (Branches, Stores, Warehouses)", () => {
  let tenantId: string;
  const tenantSlug = `loc-co-${runSuffix}`;
  let otherTenantId: string;
  const otherTenantSlug = `loc-other-${runSuffix}`;

  let superAdminToken: string;
  let superAdminId: string;
  let employeeToken: string;
  let otherTenantToken: string;

  let branchId: string;
  let storeId: string;
  let warehouseId: string;

  before(async () => {
    const reg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: tenantSlug, displayName: "Locations Apparel Co" },
        superAdmin: {
          firstName: "Asha",
          lastName: "Director",
          email: `owner-${runSuffix}@loc.invalid`,
          phone: "0981113344",
          password: TEST_PASSWORD,
        },
      });
    assert.equal(reg.status, 201);
    tenantId = reg.body.data.tenant.id;
    superAdminToken = reg.body.data.tokens.accessToken;
    superAdminId = reg.body.data.user.id;

    const empCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Kiran Staff",
        email: `emp-${runSuffix}@loc.invalid`,
        phone: "0981113345",
        password: TEST_PASSWORD,
        roleCodes: ["EMPLOYEE"],
      });
    assert.equal(empCreate.status, 201);

    const empLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: `emp-${runSuffix}@loc.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(empLogin.status, 200);
    employeeToken = empLogin.body.data.tokens.accessToken;

    const otherReg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: otherTenantSlug, displayName: "Other Textiles" },
        superAdmin: {
          firstName: "Other",
          lastName: "Owner",
          email: `other-${runSuffix}@loc.invalid`,
          password: TEST_PASSWORD,
        },
      });
    assert.equal(otherReg.status, 201);
    otherTenantId = otherReg.body.data.tenant.id;
    otherTenantToken = otherReg.body.data.tokens.accessToken;
  });

  after(async () => {
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId } });
    if (otherTenantId) await prisma.tenant.deleteMany({ where: { id: otherTenantId } });
    await disconnectPrisma();
  });

  it("Creates, updates, and toggles Branches with auto-generated id & branchCode and full frontend fields", async () => {
    // Employee cannot create branches -> 403
    const blocked = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({ name: "Unauthorized Branch" });
    assert.equal(blocked.status, 403);

    // Invalid 10-digit phone -> 422
    const badPhone = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Bad Phone Branch",
        phone: "+91 80 4120 8800",
      });
    assert.equal(badPhone.status, 422);

    // Create Head Office with omitted code -> auto-generates UUID id & BR-0001
    const createRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Bengaluru HQ",
        branchType: "Head Office",
        managerId: superAdminId,
        status: "active",
        gstin: "29AABCA1234F1Z5",
        address: "100 Feet Road, Indiranagar",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560038",
        phone: "0804120880",
        email: "hq@loc.invalid",
      });
    assert.equal(createRes.status, 201);
    branchId = createRes.body.data.id;
    assert.ok(branchId);
    assert.equal(createRes.body.data.branchCode, "BR-0001");
    assert.equal(createRes.body.data.branchType, "Head Office");
    assert.equal(createRes.body.data.isHeadOffice, true);
    assert.equal(createRes.body.data.managerName, "Asha Director");
    assert.equal(createRes.body.data.gstin, "29AABCA1234F1Z5");
    assert.equal(createRes.body.data.city, "Bengaluru");

    // Second Head Office rejected -> 409
    const secondHq = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Second HQ",
        branchType: "Head Office",
      });
    assert.equal(secondHq.status, 409);

    // Update branch & toggle status
    const updateRes = await request(app)
      .patch(`/api/v1/branches/${branchId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ city: "Bengaluru Urban", branchType: "Head Office" });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.city, "Bengaluru Urban");

    const toggleRes = await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "inactive" });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.body.data.status, "INACTIVE");

    // Re-activate branch for child stores/warehouses
    await request(app)
      .patch(`/api/v1/branches/${branchId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "active" });
  });

  it("Creates, updates, and toggles Stores with auto-generated id & storeCode and custom storeType", async () => {
    const createRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Indiranagar Flagship Counter",
        storeType: "Pop-up Store",
        branchId,
        managerId: superAdminId,
        status: "active",
        workingHours: "09:30 – 21:00",
        address: "12th Main, Indiranagar",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560038",
        phone: "0804120881",
        email: "store@loc.invalid",
      });
    assert.equal(createRes.status, 201);
    storeId = createRes.body.data.id;
    assert.ok(storeId);
    assert.equal(createRes.body.data.storeCode, "STR-0001");
    assert.equal(createRes.body.data.storeType, "Pop-up Store");
    assert.equal(createRes.body.data.workingHours, "09:30 – 21:00");
    assert.equal(createRes.body.data.branchName, "Bengaluru HQ");
    assert.equal(createRes.body.data.managerName, "Asha Director");

    const patchRes = await request(app)
      .patch(`/api/v1/stores/${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ workingHours: "10:00 – 22:00" });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.workingHours, "10:00 – 22:00");

    const statusRes = await request(app)
      .patch(`/api/v1/stores/${storeId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "inactive" });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.status, "INACTIVE");
  });

  it("Creates, updates, and toggles Warehouses with auto-generated id & warehouseCode, zones, utilization, and phone CHECK", async () => {
    const badZones = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Invalid Zones WH",
        branchId,
        zonesCount: 0,
      });
    assert.equal(badZones.status, 422);

    const badPhone = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Invalid Phone WH",
        branchId,
        phone: "12345",
      });
    assert.equal(badPhone.status, 422);

    const createRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Bengaluru Central Warehouse",
        warehouseType: "Transit Hub",
        branchId,
        supervisorId: superAdminId,
        status: "active",
        zonesCount: 12,
        utilizationPct: 45,
        address: "Peenya Industrial Area",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560058",
        phone: "0802839550",
        email: "wh@loc.invalid",
      });
    assert.equal(createRes.status, 201);
    warehouseId = createRes.body.data.id;
    assert.ok(warehouseId);
    assert.equal(createRes.body.data.warehouseCode, "WH-0001");
    assert.equal(createRes.body.data.warehouseType, "Transit Hub");
    assert.equal(createRes.body.data.zonesCount, 12);
    assert.equal(createRes.body.data.utilizationPct, 45);
    assert.equal(createRes.body.data.supervisorName, "Asha Director");

    const patchRes = await request(app)
      .patch(`/api/v1/warehouses/${warehouseId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ utilizationPct: 60, zonesCount: 14 });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.utilizationPct, 60);
    assert.equal(patchRes.body.data.zonesCount, 14);

    // Cross-tenant isolation check across all three location endpoints
    const [crossBranch, crossStore, crossWh] = await Promise.all([
      request(app).get(`/api/v1/branches/${branchId}`).set("Authorization", `Bearer ${otherTenantToken}`),
      request(app).get(`/api/v1/stores/${storeId}`).set("Authorization", `Bearer ${otherTenantToken}`),
      request(app).get(`/api/v1/warehouses/${warehouseId}`).set("Authorization", `Bearer ${otherTenantToken}`),
    ]);
    assert.equal(crossBranch.status, 404);
    assert.equal(crossStore.status, 404);
    assert.equal(crossWh.status, 404);
  });
});
