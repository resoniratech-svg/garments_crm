import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASSWORD = `DashPass!${runSuffix}9`;

describe("Unified Login & Role-Scoped Dashboards (All 8 Logins)", () => {
  let platformAdminId: string;
  const platformEmail = `plat-dash-${runSuffix}@example.invalid`;

  let tenantAId: string;
  const tenantASlug = `dash-alpha-${runSuffix}`;
  let tenantBId: string;
  const tenantBSlug = `dash-beta-${runSuffix}`;

  let branchA1Id: string;
  let branchA2Id: string;
  const sharedEmail = `shared-${runSuffix}@multi.invalid`;

  const roleCredentials: Array<{ roleCode: string; email: string }> = [];

  before(async () => {
    const passwordHash = await hashPassword(TEST_PASSWORD);
    const admin = await prisma.platformAdmin.create({
      data: {
        fullName: "Platform Dash Admin",
        email: platformEmail,
        phone: "0991122334",
        passwordHash,
        status: "ACTIVE",
      },
    });
    platformAdminId = admin.id;

    // Register Tenant Alpha (Company Super Admin = #2)
    const superAdminEmail = `csa-${runSuffix}@dash.invalid`;
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: tenantASlug, displayName: "Dash Alpha Garments" },
        superAdmin: {
          firstName: "Asha",
          lastName: "Owner",
          email: superAdminEmail,
          phone: "0991122335",
          password: TEST_PASSWORD,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    const superAdminToken = regA.body.data.tokens.accessToken;
    roleCredentials.push({ roleCode: "COMPANY_SUPER_ADMIN", email: superAdminEmail });

    // Create 2 branches + a store + a warehouse + a lead for dashboard metrics
    const b1 = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "HQ Branch", branchType: "Head Office" });
    assert.equal(b1.status, 201);
    branchA1Id = b1.body.data.id;

    const b2 = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "South Branch", branchType: "Regional Branch" });
    assert.equal(b2.status, 201);
    branchA2Id = b2.body.data.id;

    await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "HQ Store", branchId: branchA1Id });

    await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "HQ Warehouse", branchId: branchA1Id });

    // Create logins #3 through #8 under Tenant Alpha
    const otherRoles = [
      { roleCode: "COMPANY_ADMIN", prefix: "ca", branchId: branchA1Id },
      { roleCode: "SALES_MANAGER", prefix: "sm", branchId: branchA1Id },
      { roleCode: "SALES_EXECUTIVE", prefix: "se", branchId: branchA1Id },
      { roleCode: "ACCOUNTANT", prefix: "acc", branchId: branchA1Id },
      { roleCode: "INVENTORY_MANAGER", prefix: "inv", branchId: branchA1Id },
      { roleCode: "EMPLOYEE", prefix: "emp", branchId: branchA2Id },
    ] as const;

    for (const r of otherRoles) {
      const email = `${r.prefix}-${runSuffix}@dash.invalid`;
      const res = await request(app)
        .post("/api/v1/users")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          fullName: `${r.roleCode} User`,
          email,
          phone: "0991122336",
          password: TEST_PASSWORD,
          roleCodes: [r.roleCode],
          branchId: r.branchId,
        });
      assert.equal(res.status, 201);
      roleCredentials.push({ roleCode: r.roleCode, email });
    }

    await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        leadName: "Metro Tailors",
        mobileNumber: "0984500000",
        branchId: branchA1Id,
      });

    // Multi-tenant disambiguation setup: same email + password in Tenant A and Tenant B
    await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Shared User Alpha",
        email: sharedEmail,
        phone: "0991122337",
        password: TEST_PASSWORD,
        roleCodes: ["EMPLOYEE"],
      });

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: tenantBSlug, displayName: "Dash Beta Textiles" },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: sharedEmail,
          phone: "0991122338",
          password: TEST_PASSWORD,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
  });

  after(async () => {
    if (tenantAId) await prisma.tenant.deleteMany({ where: { id: tenantAId } });
    if (tenantBId) await prisma.tenant.deleteMany({ where: { id: tenantBId } });
    if (platformAdminId) {
      await prisma.platformAuditLog.deleteMany({ where: { platformAdminId } });
      await prisma.platformAdmin.deleteMany({ where: { id: platformAdminId } });
    }
    await disconnectPrisma();
  });

  it("Signs in Platform Super Admin (#1) via unified login and loads Platform Dashboard", async () => {
    const signInRes = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: platformEmail,
      password: TEST_PASSWORD,
    });

    assert.equal(signInRes.status, 200);
    assert.equal(signInRes.body.data.environment, "platform");
    assert.equal(signInRes.body.data.redirectTo, "/platform/dashboard");
    assert.equal(signInRes.body.data.dashboardView, "PLATFORM_SUPER_ADMIN");

    const platformToken = signInRes.body.data.tokens.accessToken;
    const dashRes = await request(app)
      .get("/api/v1/platform/dashboard")
      .set("Authorization", `Bearer ${platformToken}`);

    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.environment, "platform");
    assert.ok(dashRes.body.data.kpis.totalCompanies >= 2);
    assert.ok(dashRes.body.data.recentCompanies.some((c: { id: string }) => c.id === tenantAId));

    // Platform token must not access tenant dashboard
    const tenantDashAttempt = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${platformToken}`);
    assert.equal(tenantDashAttempt.status, 401);
  });

  it("Signs in all 7 tenant logins (#2-#8) via unified login without tenantSlug and returns role-scoped dashboards", async () => {
    const tokensByRole = new Map<string, string>();

    for (const cred of roleCredentials) {
      const res = await request(app).post("/api/v1/auth/sign-in").send({
        identifier: cred.email,
        password: TEST_PASSWORD,
      });
      assert.equal(res.status, 200, `Unified sign-in failed for ${cred.roleCode}`);
      assert.equal(res.body.data.environment, "tenant");
      assert.equal(res.body.data.redirectTo, "/dashboard");
      assert.equal(res.body.data.dashboardView, cred.roleCode);
      assert.equal(res.body.data.tenant.slug, tenantASlug);
      tokensByRole.set(cred.roleCode, res.body.data.tokens.accessToken);
    }

    // Company Super Admin (#2): sees all dashboard sections + company-wide branches + branch filter
    const csaDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tokensByRole.get("COMPANY_SUPER_ADMIN")}`);
    assert.equal(csaDash.status, 200);
    assert.equal(csaDash.body.data.dashboardView, "COMPANY_SUPER_ADMIN");
    assert.equal(csaDash.body.data.accessibleBranches.length, 2);
    assert.equal(csaDash.body.data.sections.organization.branchesCount, 2);
    assert.equal(csaDash.body.data.sections.leads.totalLeads, 1);
    assert.ok(csaDash.body.data.sections.calendarAndTargets !== null);
    assert.ok(csaDash.body.data.sections.catalogAndInventory !== null);
    assert.ok(csaDash.body.data.sections.salesAndBilling !== null);
    assert.ok(Array.isArray(csaDash.body.data.sections.recentAuditLogs));

    // Branch filter on Company Super Admin dashboard
    const csaFiltered = await request(app)
      .get(`/api/v1/dashboard?branchId=${branchA2Id}`)
      .set("Authorization", `Bearer ${tokensByRole.get("COMPANY_SUPER_ADMIN")}`);
    assert.equal(csaFiltered.status, 200);
    assert.equal(csaFiltered.body.data.sections.leads.totalLeads, 0);

    // Employee (#8): restricted from organization, leads, billing, and audit logs
    const empDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(empDash.status, 200);
    assert.equal(empDash.body.data.dashboardView, "EMPLOYEE");
    assert.equal(empDash.body.data.sections.organization, null);
    assert.equal(empDash.body.data.sections.leads, null);
    assert.equal(empDash.body.data.sections.recentAuditLogs, null);
    assert.equal(empDash.body.data.sections.salesAndBilling.unpaidInvoicesCount, null);

    // Employee cannot filter by Branch A1 (not their branch)
    const empForbiddenBranch = await request(app)
      .get(`/api/v1/dashboard?branchId=${branchA1Id}`)
      .set("Authorization", `Bearer ${tokensByRole.get("EMPLOYEE")}`);
    assert.equal(empForbiddenBranch.status, 403);

    // Sales Executive (#4): sees sales & leads, but NOT stockValuation (unitCost hidden) or unpaidInvoicesCount
    const seDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tokensByRole.get("SALES_EXECUTIVE")}`);
    assert.equal(seDash.status, 200);
    assert.ok(seDash.body.data.sections.leads !== null);
    assert.equal(seDash.body.data.sections.catalogAndInventory.stockValuation, null);
    assert.equal(seDash.body.data.sections.salesAndBilling.unpaidInvoicesCount, null);

    // Inventory Manager (#7): sees catalog & inventory with stockValuation, NOT leads or billing
    const invDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tokensByRole.get("INVENTORY_MANAGER")}`);
    assert.equal(invDash.status, 200);
    assert.equal(invDash.body.data.sections.leads, null);
    assert.equal(invDash.body.data.sections.catalogAndInventory.stockValuation, "0.00");

    // Accountant (#6): sees billing & audit, NOT leads
    const accDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tokensByRole.get("ACCOUNTANT")}`);
    assert.equal(accDash.status, 200);
    assert.equal(accDash.body.data.sections.leads, null);
    assert.equal(accDash.body.data.sections.salesAndBilling.unpaidInvoicesCount, 0);
    assert.ok(Array.isArray(accDash.body.data.sections.recentAuditLogs));
  });

  it("Handles multi-tenant same-email disambiguation without leaking tenants on wrong password", async () => {
    // Wrong password must return 401 (never reveal matching companies)
    const wrongPass = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: sharedEmail,
      password: "WrongPassword1",
    });
    assert.equal(wrongPass.status, 401);

    // Correct password matching 2 companies without tenantSlug -> 409 requiresTenantSelection
    const multiMatch = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: sharedEmail,
      password: TEST_PASSWORD,
    });
    assert.equal(multiMatch.status, 409);
    assert.equal(multiMatch.body.error.details.requiresTenantSelection, true);
    assert.equal(multiMatch.body.error.details.tenants.length, 2);

    // Supplying tenantSlug logs directly into the chosen tenant
    const selectedLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: sharedEmail,
      password: TEST_PASSWORD,
      tenantSlug: tenantBSlug,
    });
    assert.equal(selectedLogin.status, 200);
    assert.equal(selectedLogin.body.data.tenant.slug, tenantBSlug);
    assert.equal(selectedLogin.body.data.dashboardView, "COMPANY_SUPER_ADMIN");
  });
});
