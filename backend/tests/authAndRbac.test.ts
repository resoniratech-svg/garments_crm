import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASSWORD = `TestPass!${runSuffix}9`;

describe("8-Login Multi-Tenant Authentication & RBAC", () => {
  let platformAdminId: string;
  let platformAccessToken: string;
  let platformRefreshToken: string;

  let tenantAlphaId: string;
  const tenantAlphaSlug = `tenant-alpha-${runSuffix}`;
  let tenantBetaId: string;
  const tenantBetaSlug = `tenant-beta-${runSuffix}`;

  let branchAlphaId: string;
  let companySuperAdminToken: string;
  let companySuperAdminId: string;
  let companyAdminToken: string;

  before(async () => {
    const passwordHash = await hashPassword(TEST_PASSWORD);
    const admin = await prisma.platformAdmin.create({
      data: {
        fullName: "Platform Operator",
        email: `platform-${runSuffix}@example.invalid`,
        phone: "0987654321",
        passwordHash,
        status: "ACTIVE",
      },
    });
    platformAdminId = admin.id;
  });

  after(async () => {
    if (tenantAlphaId) {
      await prisma.tenant.deleteMany({ where: { id: tenantAlphaId } });
    }
    if (tenantBetaId) {
      await prisma.tenant.deleteMany({ where: { id: tenantBetaId } });
    }
    if (platformAdminId) {
      await prisma.platformAuditLog.deleteMany({ where: { platformAdminId } });
      await prisma.platformAdmin.deleteMany({ where: { id: platformAdminId } });
    }
    await disconnectPrisma();
  });

  it("1. Authenticates Platform Super Admin separately from tenant auth", async () => {
    const loginRes = await request(app).post("/api/v1/platform/auth/login").send({
      email: `platform-${runSuffix}@example.invalid`,
      password: TEST_PASSWORD,
    });

    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.success, true);
    assert.equal(loginRes.body.data.platformAdmin.actorType, "PLATFORM_ADMIN");
    platformAccessToken = loginRes.body.data.tokens.accessToken;
    platformRefreshToken = loginRes.body.data.tokens.refreshToken;

    const meRes = await request(app)
      .get("/api/v1/platform/auth/me")
      .set("Authorization", `Bearer ${platformAccessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.id, platformAdminId);

    // Platform token must be rejected on tenant routes
    const tenantMeRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${platformAccessToken}`);
    assert.equal(tenantMeRes.status, 401);

    // Refresh rotation
    const refreshRes = await request(app)
      .post("/api/v1/platform/auth/refresh")
      .send({ refreshToken: platformRefreshToken });
    assert.equal(refreshRes.status, 200);
    platformAccessToken = refreshRes.body.data.tokens.accessToken;
  });

  it("2. Registers Tenant Alpha & creates Company Super Admin login with all 8 system roles", async () => {
    // Enforce 10-digit phone validation rule
    const badPhoneRes = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: tenantAlphaSlug,
          displayName: "Tenant Alpha Apparel",
          phone: "+919876543210",
        },
        superAdmin: {
          firstName: "Alice",
          lastName: "Owner",
          email: `owner-${runSuffix}@alpha.invalid`,
          password: TEST_PASSWORD,
        },
      });
    assert.equal(badPhoneRes.status, 422);

    const res = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: tenantAlphaSlug,
          displayName: "Tenant Alpha Apparel",
          legalName: "Tenant Alpha Apparel Pvt Ltd",
          email: `contact-${runSuffix}@alpha.invalid`,
          phone: "0123456789",
        },
        superAdmin: {
          firstName: "Alice",
          lastName: "Owner",
          email: `owner-${runSuffix}@alpha.invalid`,
          phone: "0912345678",
          password: TEST_PASSWORD,
        },
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    tenantAlphaId = res.body.data.tenant.id;
    companySuperAdminId = res.body.data.user.id;
    assert.deepEqual(res.body.data.roles, ["COMPANY_SUPER_ADMIN"]);

    // Verify login endpoint for Company Super Admin
    const loginRes = await request(app).post("/api/v1/auth/login").send({
      tenantSlug: tenantAlphaSlug,
      email: `owner-${runSuffix}@alpha.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(loginRes.status, 200);
    assert.deepEqual(loginRes.body.data.roles, ["COMPANY_SUPER_ADMIN"]);
    companySuperAdminToken = loginRes.body.data.tokens.accessToken;

    // Tenant token must be rejected on Platform endpoints
    const platformTenantsRes = await request(app)
      .get("/api/v1/platform/tenants")
      .set("Authorization", `Bearer ${companySuperAdminToken}`);
    assert.equal(platformTenantsRes.status, 401);

    // Check all 8 roles provisioned
    const rolesRes = await request(app)
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${companySuperAdminToken}`);
    assert.equal(rolesRes.status, 200);
    assert.equal(rolesRes.body.data.length, 8);
    assert.ok(rolesRes.body.data.some((r: { code: string }) => r.code === "STORE_EXECUTIVE"));
    assert.ok(
      rolesRes.body.data.some(
        (r: { code: string; name: string }) => r.code === "SALES_EXECUTIVE" && r.name === "Field Executive"
      )
    );

    // Platform Super Admin can see the registered tenant
    const listTenantsRes = await request(app)
      .get("/api/v1/platform/tenants")
      .set("Authorization", `Bearer ${platformAccessToken}`);
    assert.equal(listTenantsRes.status, 200);
    assert.ok(listTenantsRes.body.data.some((t: { id: string }) => t.id === tenantAlphaId));
  });

  it("3. Company Super Admin creates Company Admin and assigns branch work scope", async () => {
    const branch = await prisma.branch.create({
      data: {
        tenantId: tenantAlphaId,
        branchCode: `HQ-${runSuffix}`,
        branchName: "Head Office Branch",
        phone: "0223344556",
        isHeadOffice: true,
      },
    });
    branchAlphaId = branch.id;

    const createAdminRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companySuperAdminToken}`)
      .send({
        firstName: "Bob",
        lastName: "Admin",
        email: `admin-${runSuffix}@alpha.invalid`,
        phone: "0998877665",
        password: TEST_PASSWORD,
        employeeCode: `EMP-ADM-${runSuffix}`,
        designation: "Company Admin",
        roleCodes: ["COMPANY_ADMIN"],
        dataScopes: [
          { module: "users", scopeType: "BRANCH", scopeReferenceId: branchAlphaId },
          { module: "sales", scopeType: "BRANCH", scopeReferenceId: branchAlphaId },
        ],
      });

    assert.equal(createAdminRes.status, 201);
    assert.equal(createAdminRes.body.data.roles[0].code, "COMPANY_ADMIN");

    const adminLoginRes = await request(app).post("/api/v1/auth/login").send({
      tenantSlug: tenantAlphaSlug,
      email: `admin-${runSuffix}@alpha.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(adminLoginRes.status, 200);
    assert.deepEqual(adminLoginRes.body.data.roles, ["COMPANY_ADMIN"]);
    assert.equal(adminLoginRes.body.data.dataScopes.length, 2);
    companyAdminToken = adminLoginRes.body.data.tokens.accessToken;
  });

  it("4-8. Company Admin creates Sales Manager, Sales Executive, Accountant, Inventory Manager, and Employee logins (and cannot escalate privileges)", async () => {
    // Company Admin must be blocked from creating COMPANY_SUPER_ADMIN or COMPANY_ADMIN
    const escalateRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        firstName: "Mallory",
        lastName: "Escalator",
        email: `escalate-${runSuffix}@alpha.invalid`,
        phone: "0887766550",
        password: TEST_PASSWORD,
        roleCodes: ["COMPANY_SUPER_ADMIN"],
      });
    assert.equal(escalateRes.status, 403);

    const createSecondAdminRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        firstName: "Mallory",
        lastName: "Admin",
        email: `admin2-${runSuffix}@alpha.invalid`,
        phone: "0887766551",
        password: TEST_PASSWORD,
        roleCodes: ["COMPANY_ADMIN"],
      });
    assert.equal(createSecondAdminRes.status, 403);

    // Company Admin creates logins #4 through #8
    const operationalUsers = [
      { roleCode: "SALES_MANAGER", firstName: "Sam", emailPrefix: "sales-mgr" },
      { roleCode: "SALES_EXECUTIVE", firstName: "Sara", emailPrefix: "sales-exec" },
      { roleCode: "ACCOUNTANT", firstName: "Alex", emailPrefix: "accountant" },
      { roleCode: "INVENTORY_MANAGER", firstName: "Ian", emailPrefix: "inv-mgr" },
      { roleCode: "EMPLOYEE", firstName: "Eli", emailPrefix: "employee" },
    ] as const;

    const tokensByRole = new Map<string, string>();

    for (const u of operationalUsers) {
      const email = `${u.emailPrefix}-${runSuffix}@alpha.invalid`;
      const createRes = await request(app)
        .post("/api/v1/users")
        .set("Authorization", `Bearer ${companyAdminToken}`)
        .send({
          firstName: u.firstName,
          lastName: "Staff",
          email,
          phone: "0887766554",
          password: TEST_PASSWORD,
          roleCodes: [u.roleCode],
          dataScopes:
            u.roleCode === "SALES_MANAGER"
              ? [{ module: "sales", scopeType: "BRANCH", scopeReferenceId: branchAlphaId }]
              : [{ module: "sales", scopeType: "OWN" }],
        });

      assert.equal(createRes.status, 201, `Failed creating ${u.roleCode}`);

      const loginRes = await request(app).post("/api/v1/auth/login").send({
        tenantSlug: tenantAlphaSlug,
        email,
        password: TEST_PASSWORD,
      });

      assert.equal(loginRes.status, 200, `Failed login for ${u.roleCode}`);
      assert.deepEqual(loginRes.body.data.roles, [u.roleCode]);
      tokensByRole.set(u.roleCode, loginRes.body.data.tokens.accessToken);

      // Verify /auth/me works for each separate login
      const meRes = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${loginRes.body.data.tokens.accessToken}`);
      assert.equal(meRes.status, 200);
      assert.deepEqual(meRes.body.data.roles, [u.roleCode]);
    }

    // Employee must not be able to list company users
    const empUsersRes = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(empUsersRes.status, 403);

    // Refresh + logout test on Employee login
    const empMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(empMe.status, 200);

    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(afterLogoutMe.status, 401);
  });

  it("Creates Store Executive login with IN_HOUSE store assignment, credential auth, and exact 12-module RBAC isolation", async () => {
    const store = await prisma.store.create({
      data: {
        tenantId: tenantAlphaId,
        branchId: branchAlphaId,
        storeCode: `STR-${runSuffix}`,
        storeName: "Karimnagar Store",
        status: "ACTIVE",
      },
    });

    const storeExecEmail = `store-exec-${runSuffix}@alpha.invalid`;
    const createStoreExecRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        firstName: "Riya",
        lastName: "Store",
        email: storeExecEmail,
        phone: "0887766599",
        password: TEST_PASSWORD,
        roleCodes: ["STORE_EXECUTIVE"],
        storeId: store.id,
        authorizedStoreIds: [store.id],
        authorizedWorkingModes: ["IN_HOUSE"],
        defaultWorkingMode: "IN_HOUSE",
      });
    assert.equal(createStoreExecRes.status, 201);
    assert.deepEqual(createStoreExecRes.body.data.authorizedWorkingModes, ["IN_HOUSE"]);
    assert.equal(createStoreExecRes.body.data.defaultWorkingMode, "IN_HOUSE");
    assert.deepEqual(createStoreExecRes.body.data.authorizedStoreIds, [store.id]);

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      tenantSlug: tenantAlphaSlug,
      email: storeExecEmail,
      password: TEST_PASSWORD,
    });
    assert.equal(loginRes.status, 200);
    assert.deepEqual(loginRes.body.data.roles, ["STORE_EXECUTIVE"]);
    assert.deepEqual(loginRes.body.data.user.authorizedWorkingModes, ["IN_HOUSE"]);
    assert.equal(loginRes.body.data.user.defaultWorkingMode, "IN_HOUSE");
    assert.deepEqual(loginRes.body.data.user.authorizedStoreIds, [store.id]);

    const storeExecToken = loginRes.body.data.tokens.accessToken;

    // Allowed modules for Store Executive
    assert.equal(
      (await request(app).get("/api/v1/customers").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/calendar/events").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/quotations").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/sales-orders").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/invoices").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/payments").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/pos/sales").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/returns").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (await request(app).get("/api/v1/stores").set("Authorization", `Bearer ${storeExecToken}`)).status,
      200
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/attendance/check-in")
          .set("Authorization", `Bearer ${storeExecToken}`)
          .send({ locationStatus: "OFFICE_TERMINAL" })
      ).status,
      201
    );

    // Disallowed modules & actions for Store Executive (Leads, Calendar Create, Dispatch, Daily Closing, Employees)
    assert.equal(
      (await request(app).get("/api/v1/leads").set("Authorization", `Bearer ${storeExecToken}`)).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/calendar/events")
          .set("Authorization", `Bearer ${storeExecToken}`)
          .send({
            kind: "MEETING",
            title: "Blocked Store Exec Schedule",
            startAt: "2026-12-31T10:00:00.000Z",
            endAt: "2026-12-31T10:30:00.000Z",
          })
      ).status,
      403
    );
    assert.equal(
      (await request(app).get("/api/v1/dispatches").set("Authorization", `Bearer ${storeExecToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get("/api/v1/closings").set("Authorization", `Bearer ${storeExecToken}`)).status,
      403
    );
    assert.equal(
      (await request(app).get("/api/v1/users").set("Authorization", `Bearer ${storeExecToken}`)).status,
      403
    );
  });

  it("Enforces strict cross-tenant isolation between Tenant Alpha and Tenant Beta", async () => {
    const betaRes = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: tenantBetaSlug,
          displayName: "Tenant Beta Textiles",
        },
        superAdmin: {
          firstName: "Bob",
          lastName: "Beta",
          email: `owner-${runSuffix}@beta.invalid`,
          password: TEST_PASSWORD,
        },
      });
    assert.equal(betaRes.status, 201);
    tenantBetaId = betaRes.body.data.tenant.id;
    const betaToken = betaRes.body.data.tokens.accessToken;

    // Tenant Beta Super Admin cannot fetch Tenant Alpha's user
    const crossReadRes = await request(app)
      .get(`/api/v1/users/${companySuperAdminId}`)
      .set("Authorization", `Bearer ${betaToken}`);
    assert.equal(crossReadRes.status, 404);

    // Tenant Beta user list only contains Tenant Beta's 1 user
    const betaUsersRes = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${betaToken}`);
    assert.equal(betaUsersRes.status, 200);
    assert.equal(betaUsersRes.body.data.length, 1);
    assert.equal(betaUsersRes.body.data[0].tenantId, tenantBetaId);
  });

  it("Returns entered profile details on GET /auth/me and updates profile via PATCH /auth/me", async () => {
    const meRes = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${companySuperAdminToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.id, companySuperAdminId);
    assert.ok(meRes.body.data.user.fullName);
    assert.ok(meRes.body.data.user.email);

    // Invalid phone rejected with 422
    const badPhoneRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${companySuperAdminToken}`)
      .send({ phone: "+91 9876543210" });
    assert.equal(badPhoneRes.status, 422);

    // Updating fullName persists on /auth/me
    const updRes = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${companySuperAdminToken}`)
      .send({ fullName: "Aarav Patel" });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.body.data.user.firstName, "Aarav");
    assert.equal(updRes.body.data.user.lastName, "Patel");
    assert.equal(updRes.body.data.user.fullName, "Aarav Patel");
  });
});
