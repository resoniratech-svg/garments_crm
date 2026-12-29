import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `CsaAdmin!${runSuffix}9`;

describe("Company Super Admin — Admin Delegation Ceilings, Company Settings, Subscription, Audit Logs & Support Approval", () => {
  let tenantAId: string;
  let tenantBId: string;
  let superAdminToken: string;
  let companyAdminId: string;
  let companyAdminToken: string;
  let salesExecToken: string;
  let tenantBToken: string;
  let branch1Id: string;
  let branch2Id: string;
  let platformAdminId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `csa-a-${runLower}`,
          displayName: `CSA Alpha ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Aarav",
          lastName: "Owner",
          email: `owner-csa-${runLower}@example.invalid`,
          phone: "0966661111",
          password: PASS,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    superAdminToken = regA.body.data.tokens.accessToken;

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `csa-b-${runLower}`,
          displayName: `CSA Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: `beta-csa-${runLower}@example.invalid`,
          phone: "0966661112",
          password: PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    const b1 = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Bengaluru HQ", branchType: "Head Office" });
    assert.equal(b1.status, 201);
    branch1Id = b1.body.data.id;

    const b2 = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Mumbai Branch", branchType: "Regional" });
    assert.equal(b2.status, 201);
    branch2Id = b2.body.data.id;

    const caEmail = `ca-csa-${runLower}@example.invalid`;
    const caRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Meera Admin",
        email: caEmail,
        phone: "0966661113",
        password: PASS,
        branchId: branch1Id,
        roleCodes: ["COMPANY_ADMIN"],
        dataScopes: [{ module: "*", scopeType: "COMPANY" }],
      });
    assert.equal(caRes.status, 201);
    companyAdminId = caRes.body.data.id;

    const caLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: caEmail,
      password: PASS,
    });
    assert.equal(caLogin.status, 200);
    companyAdminToken = caLogin.body.data.tokens.accessToken;

    const seEmail = `se-csa-${runLower}@example.invalid`;
    const seRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Vikram Exec",
        email: seEmail,
        phone: "0966661114",
        password: PASS,
        branchId: branch1Id,
        roleCodes: ["SALES_EXECUTIVE"],
        dataScopes: [{ module: "*", scopeType: "OWN" }],
      });
    assert.equal(seRes.status, 201);
    const seLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: seEmail,
      password: PASS,
    });
    assert.equal(seLogin.status, 200);
    salesExecToken = seLogin.body.data.tokens.accessToken;

    const pa = await prisma.platformAdmin.create({
      data: {
        fullName: "Platform Support Ops",
        email: `pa-csa-${runLower}@example.invalid`,
        passwordHash: await hashPassword(PASS),
        role: "PLATFORM_SUPER_ADMIN",
        status: "ACTIVE",
      },
    });
    platformAdminId = pa.id;
  });

  after(async () => {
    await prisma.supportAccessRequest.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.subscriptionChangeRequest.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.adminDelegationCeiling.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.tenantSetting.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId] } } });
    await prisma.platformAuditLog.deleteMany({ where: { platformAdminId } });
    await prisma.platformAdmin.deleteMany({ where: { id: platformAdminId } });
    await disconnectPrisma();
  });

  it("Company Settings: reads & updates white-label branding and security/numbering policies (Super Admin only)", async () => {
    const getInit = await request(app)
      .get("/api/v1/company-settings")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(getInit.status, 200);
    assert.equal(getInit.body.data.rules.sessionTimeoutMinutes, 60);

    // Company Admin blocked from editing company branding or policies
    const caBrand = await request(app)
      .put("/api/v1/company-settings/branding")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ name: "Unauthorized Edit" });
    assert.equal(caBrand.status, 403);

    const updBrand = await request(app)
      .put("/api/v1/company-settings/branding")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: `CSA Textile ${runSuffix}`,
        legalName: "CSA Textile Industries Pvt Ltd",
        sectorDescriptor: "B2B Apparel Wholesale",
        theme: { accent: "#0D9488", accentHover: "#0F766E" },
      });
    assert.equal(updBrand.status, 200);
    assert.equal(updBrand.body.data.branding.name, `CSA Textile ${runSuffix}`);
    assert.equal(updBrand.body.data.branding.primaryColor, "#0D9488");

    const updPolicies = await request(app)
      .put("/api/v1/company-settings/policies")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        currency: "INR",
        workingHours: "10:00 - 19:00",
        taxLabel: "GST",
        defaultTaxRate: 12,
        quotePrefix: "QTA-",
        orderPrefix: "SOA-",
        invoicePrefix: "INVA-",
        paymentPrefix: "PAYA-",
        invoiceFooterNote: "Goods once sold will be exchanged within 7 days.",
        quoteApprovalDiscountThreshold: 8,
        transferRequiresApproval: false,
        sessionTimeoutMinutes: 120,
        requireMfaForAdmins: true,
        attendanceConsentNotice: true,
      });
    assert.equal(updPolicies.status, 200);
    assert.equal(updPolicies.body.data.locale.currency, "INR");
    assert.equal(updPolicies.body.data.locale.workingHours, "10:00 - 19:00");
    assert.equal(updPolicies.body.data.locale.defaultTaxRate, 12);
    assert.equal(updPolicies.body.data.numbering.quotePrefix, "QTA-");
    assert.equal(updPolicies.body.data.rules.quoteApprovalDiscountThreshold, 8);
    assert.equal(updPolicies.body.data.rules.transferRequiresApproval, false);
    assert.equal(updPolicies.body.data.rules.sessionTimeoutMinutes, 120);
    assert.equal(updPolicies.body.data.rules.requireMfaForAdmins, true);
  });

  it("Admin Management: configures Delegation Ceiling and enforces role/branch limits on Company Admin", async () => {
    const listRes = await request(app)
      .get("/api/v1/admin-management")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.data.some((a: { id: string }) => a.id === companyAdminId));

    // Set strict ceiling for Company Admin: only SALES_EXECUTIVE in branch1Id with maxScope=BRANCH
    const setCeiling = await request(app)
      .put(`/api/v1/admin-management/${companyAdminId}/ceiling`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        maxScope: "BRANCH",
        manageableRoleCodes: ["SALES_EXECUTIVE"],
        allowedBranchIds: [branch1Id],
        delegatableSensitiveFields: { revenue: true },
        delegatableCapabilities: { createAssignTasks: true },
        note: "Restricted to Bengaluru HQ sales exec onboarding",
      });
    assert.equal(setCeiling.status, 200);
    assert.equal(setCeiling.body.data.maxScope, "BRANCH");

    // Blocked: Company Admin tries creating SALES_MANAGER (not in manageableRoleCodes)
    const blockedRole = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Blocked Manager",
        email: `blk-mgr-${runLower}@example.invalid`,
        phone: "0966661120",
        password: PASS,
        branchId: branch1Id,
        roleCodes: ["SALES_MANAGER"],
        dataScopes: [{ module: "*", scopeType: "BRANCH", scopeReferenceId: branch1Id }],
      });
    assert.equal(blockedRole.status, 403);

    // Blocked: Company Admin tries creating SALES_EXECUTIVE on branch2Id (not in allowedBranchIds)
    const blockedBranch = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Blocked Branch Exec",
        email: `blk-br-${runLower}@example.invalid`,
        phone: "0966661121",
        password: PASS,
        branchId: branch2Id,
        roleCodes: ["SALES_EXECUTIVE"],
        dataScopes: [{ module: "*", scopeType: "BRANCH", scopeReferenceId: branch2Id }],
      });
    assert.equal(blockedBranch.status, 403);

    // Allowed: Company Admin creates SALES_EXECUTIVE on branch1Id
    const allowedCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Permitted Exec",
        email: `ok-se-${runLower}@example.invalid`,
        phone: "0966661122",
        password: PASS,
        branchId: branch1Id,
        roleCodes: ["SALES_EXECUTIVE"],
        dataScopes: [{ module: "*", scopeType: "BRANCH", scopeReferenceId: branch1Id }],
      });
    assert.equal(allowedCreate.status, 201);
  });

  it("Subscription & Plan-Change Requests + Tenant Support Approval + Audit Logs + Tenant Isolation", async () => {
    const subRes = await request(app)
      .get("/api/v1/subscription")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(subRes.status, 200);
    assert.ok(subRes.body.data.subscription.seatsUsed >= 3);
    assert.equal(subRes.body.data.subscription.storageUsedGb, 0);

    // Company Admin blocked from requesting subscription change
    const caSubReq = await request(app)
      .post("/api/v1/subscription/change-requests")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ requestedPlanName: "Enterprise" });
    assert.equal(caSubReq.status, 403);

    const saSubReq = await request(app)
      .post("/api/v1/subscription/change-requests")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ requestedPlanName: "Enterprise", notes: "Need 100 seats" });
    assert.equal(saSubReq.status, 201);
    assert.equal(saSubReq.body.data.status, "PENDING");

    // Seed a Platform Support Access request targeting Tenant A and approve via Company Super Admin
    const supReq = await prisma.supportAccessRequest.create({
      data: {
        tenantId: tenantAId,
        requestedByPlatformAdminId: platformAdminId,
        reason: "Diagnose GST configuration",
        durationMinutes: 30,
        status: "PENDING_APPROVAL",
      },
    });

    const supList = await request(app)
      .get("/api/v1/support-access/requests")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(supList.status, 200);
    assert.ok(supList.body.data.some((r: { id: string }) => r.id === supReq.id));

    const supApprove = await request(app)
      .post(`/api/v1/support-access/requests/${supReq.id}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "APPROVE" });
    assert.equal(supApprove.status, 200);
    assert.equal(supApprove.body.data.status, "ACTIVE");

    // Audit Logs list & search + RBAC + isolation
    const seAudit = await request(app)
      .get("/api/v1/audit-logs")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seAudit.status, 403);

    const auditRes = await request(app)
      .get("/api/v1/audit-logs?module=Company%20Settings")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.data.items.length >= 2);
    assert.equal(auditRes.body.data.items[0].outcome, "Success");

    // Tenant B cannot see Tenant A's audit logs or support requests
    const tenantBAudit = await request(app)
      .get("/api/v1/audit-logs?q=CSA%20Textile")
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(tenantBAudit.status, 200);
    assert.equal(tenantBAudit.body.data.items.length, 0);
  });
});
