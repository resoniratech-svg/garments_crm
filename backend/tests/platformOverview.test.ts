import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PLATFORM_PASS = `PlatPass!${runSuffix}9`;
const TENANT_ADMIN_PASS = `TenantAdmin!${runSuffix}8`;

describe("Platform Overview — Dashboard, Companies & 5-Step Guided Onboarding", () => {
  let platformAdminId: string;
  let platformToken: string;
  const platformEmail = `plat-ov-${runLower}@example.invalid`;

  const createdTenantIds: string[] = [];
  const workspaceCode = `OV-${runSuffix}`;
  const adminEmail = `owner-${runLower}@example.invalid`;
  const adminCode = `OWN-${runSuffix}`;
  let onboardedTenantId: string;
  let tenantAccessToken: string;

  before(async () => {
    const passwordHash = await hashPassword(PLATFORM_PASS);
    const admin = await prisma.platformAdmin.create({
      data: {
        fullName: "Platform Overview Tester",
        email: platformEmail,
        phone: "0988776655",
        passwordHash,
        status: "ACTIVE",
      },
    });
    platformAdminId = admin.id;

    const signIn = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: platformEmail,
      password: PLATFORM_PASS,
    });
    assert.equal(signIn.status, 200);
    assert.equal(signIn.body.data.environment, "platform");
    assert.equal(signIn.body.data.redirectTo, "/platform/dashboard");
    platformToken = signIn.body.data.tokens.accessToken;
  });

  after(async () => {
    if (createdTenantIds.length > 0) {
      await prisma.tenant.deleteMany({
        where: { id: { in: createdTenantIds } },
      });
    }
    await prisma.platformAuditLog.deleteMany({
      where: { platformAdminId },
    });
    await prisma.platformSession.deleteMany({
      where: { platformAdminId },
    });
    await prisma.platformAdmin.deleteMany({
      where: { id: platformAdminId },
    });
    await disconnectPrisma();
  });

  it("Rejects invalid onboarding inputs (weak password, invalid 10-digit phone) with 422", async () => {
    const badPasswordRes = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${platformToken}`)
      .send({
        name: `Test Co ${runSuffix}`,
        code: `BADP-${runSuffix}`,
        currency: "USD",
        currencySymbol: "$",
        timezone: "UTC",
        dateFormat: "MMM DD, YYYY",
        planName: "Scale",
        billingCycle: "Monthly",
        subscriptionPrice: 500,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: ["crm", "catalog"],
        superAdminName: "Test Owner",
        superAdminEmail: `badp-${runLower}@example.invalid`,
        superAdminPassword: "weak",
      });
    assert.equal(badPasswordRes.status, 422);

    const badPhoneRes = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${platformToken}`)
      .send({
        name: `Test Co ${runSuffix}`,
        code: `BADPH-${runSuffix}`,
        currency: "USD",
        currencySymbol: "$",
        timezone: "UTC",
        dateFormat: "MMM DD, YYYY",
        planName: "Scale",
        billingCycle: "Monthly",
        subscriptionPrice: 500,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: ["crm", "catalog"],
        superAdminName: "Test Owner",
        superAdminEmail: `badph-${runLower}@example.invalid`,
        superAdminPhone: "+91 9876543210",
        superAdminPassword: TENANT_ADMIN_PASS,
      });
    assert.equal(badPhoneRes.status, 422);
  });

  it("Provisions an isolated workspace via 5-step onboarding and rejects duplicates", async () => {
    const payload = {
      // Step 1
      name: `Overview Garments ${runSuffix}`,
      code: workspaceCode,
      legalName: `Overview Garments Enterprises ${runSuffix}`,
      sectorDescriptor: "Multi-Site Apparel Wholesale",
      region: "AP-South",
      currency: "INR",
      currencySymbol: "₹",
      timezone: "Asia/Kolkata",
      dateFormat: "DD/MM/YYYY",
      hqBranchName: "Bengaluru Central HQ",
      hqCity: "Bengaluru",
      // Step 2
      logoVariant: "prism",
      theme: {
        accent: "#2563EB",
        accentHover: "#1D4ED8",
        accentSoft: "#EFF6FF",
        accentBorder: "#BFDBFE",
        accentFg: "#1E40AF",
      },
      // Step 3
      planName: "Scale",
      billingCycle: "Monthly",
      subscriptionPrice: 780,
      seatsLimit: 100,
      storageLimitGb: 75,
      enabledModules: ["crm", "customers", "employees", "roles", "locations", "catalog", "inventory"],
      // Step 4
      superAdminName: "Morgan Reid",
      superAdminCode: adminCode,
      superAdminEmail: adminEmail,
      superAdminPhone: "0912345678",
      superAdminPassword: TENANT_ADMIN_PASS,
    };

    const res = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${platformToken}`)
      .send(payload);

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);

    const data = res.body.data;
    onboardedTenantId = data.tenant.id;
    createdTenantIds.push(onboardedTenantId);

    assert.equal(data.tenant.code, workspaceCode);
    assert.equal(data.tenant.slug, workspaceCode.toLowerCase());
    assert.equal(data.tenant.status, "ACTIVE");
    assert.equal(data.profile.currencySymbol, "₹");
    assert.equal(data.branding.logoVariant, "prism");
    assert.equal(data.branding.primaryColor, "#2563EB");
    assert.equal(data.subscription.planName, "Scale");
    assert.equal(data.subscription.subscriptionPrice, 780);
    assert.equal(data.hqBranch.branchCode, "HQ-001");
    assert.equal(data.hqBranch.branchName, "Bengaluru Central HQ");
    assert.equal(data.companySuperAdmin.email, adminEmail);
    assert.equal(data.companySuperAdmin.employeeCode, adminCode);

    // Duplicate workspaceCode -> 409
    const dupRes = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${platformToken}`)
      .send({
        ...payload,
        slug: `other-slug-${runLower}`,
      });
    assert.equal(dupRes.status, 409);

    // Duplicate slug -> 409
    const dupSlugRes = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${platformToken}`)
      .send({
        ...payload,
        code: `OTHER-${runSuffix}`,
        slug: workspaceCode.toLowerCase(),
      });
    assert.equal(dupSlugRes.status, 409);
  });

  it("Allows newly onboarded Company Super Admin to sign in (by email or workspaceCode) with branding, modules, and HQ branch", async () => {
    // Sign in by workspaceCode explicitly
    const signInRes = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: adminEmail,
      password: TENANT_ADMIN_PASS,
      tenantSlug: workspaceCode,
    });
    assert.equal(signInRes.status, 200);
    assert.equal(signInRes.body.data.environment, "tenant");
    assert.equal(signInRes.body.data.dashboardView, "COMPANY_SUPER_ADMIN");
    assert.equal(signInRes.body.data.tenant.workspaceCode, workspaceCode);
    assert.equal(signInRes.body.data.tenant.branding.logoVariant, "prism");
    assert.deepEqual(signInRes.body.data.tenant.subscription.enabledModules, [
      "crm",
      "customers",
      "employees",
      "roles",
      "locations",
      "catalog",
      "inventory",
    ]);

    tenantAccessToken = signInRes.body.data.tokens.accessToken;

    // Dashboard shows HQ branch as accessible
    const dashRes = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tenantAccessToken}`);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.accessibleBranches.length, 1);
    assert.equal(dashRes.body.data.accessibleBranches[0].branchName, "Bengaluru Central HQ");
  });

  it("Lists companies with search/status filters and returns metadata without leaking business data", async () => {
    const searchRes = await request(app)
      .get(`/api/v1/platform/companies?q=${encodeURIComponent(workspaceCode)}&status=Active`)
      .set("Authorization", `Bearer ${platformToken}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.items.length, 1);
    assert.equal(searchRes.body.data.items[0].id, onboardedTenantId);
    assert.equal(searchRes.body.data.items[0].enabledModulesCount, 7);
    assert.equal(searchRes.body.data.items[0].displayStatus, "Active");

    // Suspended filter should NOT return this active company
    const suspendedSearch = await request(app)
      .get(`/api/v1/platform/companies?q=${encodeURIComponent(workspaceCode)}&status=Suspended`)
      .set("Authorization", `Bearer ${platformToken}`);
    assert.equal(suspendedSearch.status, 200);
    assert.equal(suspendedSearch.body.data.items.length, 0);

    // Metadata drawer endpoint
    const metaRes = await request(app)
      .get(`/api/v1/platform/companies/${onboardedTenantId}/metadata`)
      .set("Authorization", `Bearer ${platformToken}`);
    assert.equal(metaRes.status, 200);
    const meta = metaRes.body.data;
    assert.equal(meta.code, workspaceCode);
    assert.equal(meta.legalName, `Overview Garments Enterprises ${runSuffix}`);
    assert.equal(meta.currencySymbol, "₹");
    assert.equal(meta.companySuperAdmin.email, adminEmail);
    assert.equal(meta.enabledModules.length, 7);
    // Ensure zero tenant business fields exist
    assert.equal("leads" in meta, false);
    assert.equal("customers" in meta, false);
    assert.equal("orders" in meta, false);
    assert.equal("invoices" in meta, false);
    assert.equal("employees" in meta, false);
  });

  it("Suspends a company (revoking active tenant sessions immediately) and reactivates access", async () => {
    const suspendRes = await request(app)
      .patch(`/api/v1/platform/companies/${onboardedTenantId}/status`)
      .set("Authorization", `Bearer ${platformToken}`)
      .send({ status: "SUSPENDED", reason: "Compliance pause" });

    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.data.status, "SUSPENDED");
    assert.equal(suspendRes.body.data.displayStatus, "Suspended");
    assert.ok(suspendRes.body.data.revokedSessionsCount >= 1);

    // Existing tenant JWT must now be rejected (401 because all active sessions were revoked on suspend)
    const blockedDash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${tenantAccessToken}`);
    assert.equal(blockedDash.status, 401);

    // New tenant login while suspended must fail (403)
    const blockedSignIn = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: adminEmail,
      password: TENANT_ADMIN_PASS,
      tenantSlug: workspaceCode,
    });
    assert.equal(blockedSignIn.status, 403);

    // Reactivate
    const reactivateRes = await request(app)
      .patch(`/api/v1/platform/companies/${onboardedTenantId}/status`)
      .set("Authorization", `Bearer ${platformToken}`)
      .send({ status: "ACTIVE", reason: "Resolved" });

    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.status, "ACTIVE");
    assert.equal(reactivateRes.body.data.displayStatus, "Active");

    // Sign-in works again after reactivation
    const restoredSignIn = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: adminEmail,
      password: TENANT_ADMIN_PASS,
      tenantSlug: workspaceCode,
    });
    assert.equal(restoredSignIn.status, 200);
  });

  it("Returns Platform Dashboard KPIs with MRR and rejects tenant tokens on platform routes", async () => {
    const dashRes = await request(app)
      .get("/api/v1/platform/dashboard")
      .set("Authorization", `Bearer ${platformToken}`);

    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.environment, "platform");
    assert.ok(dashRes.body.data.kpis.totalCompanies >= 1);
    assert.ok(dashRes.body.data.kpis.activeCompanies >= 1);
    assert.ok(dashRes.body.data.kpis.mrrTotal >= 780);
    const found = dashRes.body.data.recentCompanies.find(
      (c: { id: string }) => c.id === onboardedTenantId
    );
    assert.ok(found);
    assert.equal(found.code, workspaceCode);
    assert.equal(found.region, "AP-South");
    assert.equal(found.enabledModulesCount, 7);

    // Tenant user token cannot call any platform endpoint (401)
    const freshSignIn = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: adminEmail,
      password: TENANT_ADMIN_PASS,
      tenantSlug: workspaceCode,
    });
    const newTenantToken = freshSignIn.body.data.tokens.accessToken;

    const deniedOnboard = await request(app)
      .get("/api/v1/platform/companies")
      .set("Authorization", `Bearer ${newTenantToken}`);
    assert.equal(deniedOnboard.status, 401);

    const deniedDash = await request(app)
      .get("/api/v1/platform/dashboard")
      .set("Authorization", `Bearer ${newTenantToken}`);
    assert.equal(deniedDash.status, 401);
  });
});
