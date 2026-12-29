import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `PlatGov!${runSuffix}9`;

describe("Platform Governance & Support — Admins, Support Access, Audit Logs & Settings", () => {
  let superAdminId: string;
  let superAdminToken: string;
  let opsAdminId: string;
  let opsAdminToken: string;
  let tenantId: string;
  let tenantToken: string;

  const createdAdminIds: string[] = [];

  before(async () => {
    const hash = await hashPassword(PASS);
    const superAdmin = await prisma.platformAdmin.create({
      data: {
        fullName: "Super Governance Admin",
        email: `pg-sa-${runLower}@example.invalid`,
        phone: "0977771111",
        passwordHash: hash,
        role: "PLATFORM_SUPER_ADMIN",
        status: "ACTIVE",
      },
    });
    superAdminId = superAdmin.id;
    createdAdminIds.push(superAdminId);

    const loginRes = await request(app).post("/api/v1/platform/auth/login").send({
      email: superAdmin.email,
      password: PASS,
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.platformAdmin.role, "PLATFORM_SUPER_ADMIN");
    superAdminToken = loginRes.body.data.tokens.accessToken;

    // Onboard a tenant to test Support Access targeting & tenant-token isolation
    const onb = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: `Gov Tenant ${runSuffix}`,
        code: `GOV-${runSuffix}`,
        currency: "INR",
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        dateFormat: "DD MMM YYYY",
        planName: "Enterprise",
        billingCycle: "Monthly",
        subscriptionPrice: 12000,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: ["dashboard", "employees", "company_settings"],
        initialStatus: "ACTIVE",
        superAdminName: "Tenant Owner",
        superAdminEmail: `owner-gov-${runLower}@example.invalid`,
        superAdminPhone: "9777772222",
        superAdminPassword: PASS,
      });
    assert.equal(onb.status, 201);
    tenantId = onb.body.data.tenant.id;

    const tenantLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: `owner-gov-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(tenantLogin.status, 200);
    tenantToken = tenantLogin.body.data.tokens.accessToken;
  });

  after(async () => {
    await prisma.supportAccessRequest.deleteMany({
      where: {
        OR: [{ tenantId }, { requestedByPlatformAdminId: { in: createdAdminIds } }],
      },
    });
    if (tenantId) {
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
    }
    await prisma.platformAuditLog.deleteMany({
      where: { platformAdminId: { in: createdAdminIds } },
    });
    await prisma.platformSession.deleteMany({
      where: { platformAdminId: { in: createdAdminIds } },
    });
    await prisma.platformAdmin.deleteMany({
      where: { id: { in: createdAdminIds } },
    });
    await disconnectPrisma();
  });

  it("Manages Platform Admins with role assignment, self-protection, and session revocation", async () => {
    const createOps = await request(app)
      .post("/api/v1/platform/admins")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Ops Operator",
        email: `pg-ops-${runLower}@example.invalid`,
        password: PASS,
        role: "Platform Operations",
      });
    assert.equal(createOps.status, 201);
    assert.equal(createOps.body.data.role, "PLATFORM_OPERATIONS");
    assert.equal(createOps.body.data.roleLabel, "Platform Operations");
    opsAdminId = createOps.body.data.id;
    createdAdminIds.push(opsAdminId);

    const listRes = await request(app)
      .get("/api/v1/platform/admins")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.data.some((a: { id: string }) => a.id === opsAdminId));

    const opsLogin = await request(app).post("/api/v1/platform/auth/login").send({
      email: `pg-ops-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(opsLogin.status, 200);
    opsAdminToken = opsLogin.body.data.tokens.accessToken;

    // Operations operator cannot create another platform admin
    const forbiddenCreate = await request(app)
      .post("/api/v1/platform/admins")
      .set("Authorization", `Bearer ${opsAdminToken}`)
      .send({
        fullName: "Unauthorized Admin",
        email: `pg-unauth-${runLower}@example.invalid`,
        password: PASS,
      });
    assert.equal(forbiddenCreate.status, 403);

    // Super admin cannot deactivate or demote self
    const selfDeact = await request(app)
      .patch(`/api/v1/platform/admins/${superAdminId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "INACTIVE" });
    assert.equal(selfDeact.status, 403);

    // Deactivating Ops revokes their session immediately
    const deactOps = await request(app)
      .patch(`/api/v1/platform/admins/${opsAdminId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "INACTIVE" });
    assert.equal(deactOps.status, 200);
    assert.equal(deactOps.body.data.status, "INACTIVE");

    const opsCheckAfterRevoke = await request(app)
      .get("/api/v1/platform/auth/me")
      .set("Authorization", `Bearer ${opsAdminToken}`);
    assert.equal(opsCheckAfterRevoke.status, 401);

    // Reactivate and re-login Ops for Support Access tests
    const reactOps = await request(app)
      .patch(`/api/v1/platform/admins/${opsAdminId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVE" });
    assert.equal(reactOps.status, 200);

    const opsReLogin = await request(app).post("/api/v1/platform/auth/login").send({
      email: `pg-ops-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(opsReLogin.status, 200);
    opsAdminToken = opsReLogin.body.data.tokens.accessToken;
  });

  it("Reads & updates Platform Settings and enforces maxSupportMinutes on Support Access", async () => {
    const getSet = await request(app)
      .get("/api/v1/platform/settings")
      .set("Authorization", `Bearer ${opsAdminToken}`);
    assert.equal(getSet.status, 200);
    const prevSettings = getSet.body.data;

    // Ops cannot update Platform Settings
    const opsUpdate = await request(app)
      .put("/api/v1/platform/settings")
      .set("Authorization", `Bearer ${opsAdminToken}`)
      .send({ maxSupportMinutes: 90 });
    assert.equal(opsUpdate.status, 403);

    try {
      const upd = await request(app)
        .put("/api/v1/platform/settings")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          defaultTrialDays: 21,
          maxSupportMinutes: 60,
          defaultRegion: "ap-south-1",
          enforceMfa: true,
        });
      assert.equal(upd.status, 200);
      assert.equal(upd.body.data.defaultTrialDays, 21);
      assert.equal(upd.body.data.maxSupportMinutes, 60);
      assert.equal(upd.body.data.enforceMfa, true);

      // Exceeding maxSupportMinutes (90 > 60) rejected
      const tooLong = await request(app)
        .post("/api/v1/platform/support-access")
        .set("Authorization", `Bearer ${opsAdminToken}`)
        .send({
          tenantId,
          reason: "Investigating GST invoice rounding",
          durationMinutes: 90,
        });
      assert.equal(tooLong.status, 400);
    } finally {
      await request(app)
        .put("/api/v1/platform/settings")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          defaultTrialDays: prevSettings.defaultTrialDays,
          maxSupportMinutes: prevSettings.maxSupportMinutes,
          defaultRegion: prevSettings.defaultRegion,
          enforceMfa: prevSettings.enforceMfa,
        });
    }
  });

  it("Manages Support Access lifecycle, Dashboard telemetry, Audit Logs, and Tenant isolation", async () => {
    const createReq = await request(app)
      .post("/api/v1/platform/support-access")
      .set("Authorization", `Bearer ${opsAdminToken}`)
      .send({
        tenantId,
        reason: "Ticket #RES-412 sync diagnostic",
        approverName: "Tenant Owner",
        durationMinutes: 45,
      });
    assert.equal(createReq.status, 201);
    assert.equal(createReq.body.data.status, "PENDING_APPROVAL");
    const requestId = createReq.body.data.id as string;

    // Ops cannot self-grant
    const opsGrant = await request(app)
      .post(`/api/v1/platform/support-access/${requestId}/grant`)
      .set("Authorization", `Bearer ${opsAdminToken}`);
    assert.equal(opsGrant.status, 403);

    // Super Admin grants -> ACTIVE with expiresAt
    const saGrant = await request(app)
      .post(`/api/v1/platform/support-access/${requestId}/grant`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(saGrant.status, 200);
    assert.equal(saGrant.body.data.status, "ACTIVE");
    assert.ok(saGrant.body.data.expiresAt);

    // Dashboard includes live support counts
    const dash = await request(app)
      .get("/api/v1/platform/dashboard")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(dash.status, 200);
    assert.ok(dash.body.data.kpis.activeSupportCount >= 1);

    // Revoke session
    const rev = await request(app)
      .post(`/api/v1/platform/support-access/${requestId}/revoke`)
      .set("Authorization", `Bearer ${opsAdminToken}`);
    assert.equal(rev.status, 200);
    assert.equal(rev.body.data.status, "REVOKED");

    // Audit Logs filtering
    const auditRes = await request(app)
      .get("/api/v1/platform/audit-logs?category=Support&q=RES-412")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.data.items.length >= 1);
    assert.equal(auditRes.body.data.items[0].category, "Support");

    // Tenant token rejected on all Platform Governance routes
    const tenantBlocked = await request(app)
      .get("/api/v1/platform/settings")
      .set("Authorization", `Bearer ${tenantToken}`);
    assert.equal(tenantBlocked.status, 401);
  });

  it("Lists & updates Platform Plans and updates Tenant Subscription Tier", async () => {
    const listPlans = await request(app)
      .get("/api/v1/platform/plans")
      .set("Authorization", `Bearer ${opsAdminToken}`);
    assert.equal(listPlans.status, 200);
    assert.equal(listPlans.body.data.length, 4);

    const scalePlan = listPlans.body.data.find((p: { code: string }) => p.code === "SCALE");
    assert.ok(scalePlan);

    // Ops cannot update Plan limits
    const opsBlocked = await request(app)
      .put(`/api/v1/platform/plans/${scalePlan.id}`)
      .set("Authorization", `Bearer ${opsAdminToken}`)
      .send({ seatLimit: 120 });
    assert.equal(opsBlocked.status, 403);

    try {
      const updPlan = await request(app)
        .put(`/api/v1/platform/plans/${scalePlan.id}`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ seatLimit: 125, storageLimitGb: 90 });
      assert.equal(updPlan.status, 200);
      assert.equal(updPlan.body.data.seatLimit, 125);
      assert.equal(updPlan.body.data.storageLimitGb, 90);

      const subUpd = await request(app)
        .patch(`/api/v1/platform/companies/${tenantId}/subscription`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({ planName: "Scale" });
      assert.equal(subUpd.status, 200);
      assert.equal(subUpd.body.data.planName, "Scale");
      assert.equal(subUpd.body.data.seatsLimit, 125);
    } finally {
      await request(app)
        .put(`/api/v1/platform/plans/${scalePlan.id}`)
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          seatLimit: scalePlan.seatLimit,
          storageLimitGb: scalePlan.storageLimitGb,
        });
    }
  });
});
