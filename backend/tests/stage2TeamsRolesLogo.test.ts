import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";
import { hashPassword } from "../src/lib/security.js";

const runSuffix = crypto.randomUUID().slice(0, 8).toUpperCase();
const runLower = runSuffix.toLowerCase();
const PASS = `Stage2Test!${runSuffix}9`;

// Minimal 1x1 transparent PNG
const ONE_PX_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("Stage 2 Backend — Teams, Custom Roles/Template Saving, Private Company Logo & User Invite Resend", () => {
  let platformAdminId: string;
  let tenantId: string;
  let branchId: string;
  let superAdminToken: string;
  let superAdminId: string;
  let salesExecId: string;
  let salesExecToken: string;

  before(async () => {
    const hash = await hashPassword(PASS);
    const pa = await prisma.platformAdmin.create({
      data: {
        fullName: "Stage2 Test Operator",
        email: `s2-pa-${runLower}@example.invalid`,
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
    assert.equal(paLogin.status, 200);
    const paToken = paLogin.body.data.tokens.accessToken;

    const onb = await request(app)
      .post("/api/v1/platform/onboarding")
      .set("Authorization", `Bearer ${paToken}`)
      .send({
        name: `Stage2 Textiles ${runSuffix}`,
        code: `S2-${runSuffix}`,
        region: "IN-South",
        currency: "INR",
        currencySymbol: "₹",
        timezone: "Asia/Kolkata",
        dateFormat: "DD MMM YYYY",
        hqBranchName: "Bengaluru HQ",
        hqCity: "Bengaluru",
        planName: "Scale",
        billingCycle: "Monthly",
        subscriptionPrice: 500,
        seatsLimit: 50,
        storageLimitGb: 50,
        enabledModules: ["dashboard", "employees", "roles_permissions", "company_settings", "branches", "stores", "warehouses"],
        superAdminName: "Rohan Stage2",
        superAdminEmail: `s2-csa-${runLower}@example.invalid`,
        superAdminPassword: PASS,
      });
    assert.equal(onb.status, 201);
    tenantId = onb.body.data.tenant.id;
    branchId = onb.body.data.hqBranch.id;
    superAdminId = onb.body.data.companySuperAdmin.id;

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: `s2-csa-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(loginRes.status, 200);
    superAdminToken = loginRes.body.data.tokens.accessToken;

    const execRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Kiran Field",
        email: `s2-exec-${runLower}@example.invalid`,
        phone: "9876501234",
        password: PASS,
        branchId,
        roleCodes: ["SALES_EXECUTIVE"],
      });
    assert.equal(execRes.status, 201);
    salesExecId = execRes.body.data.id;

    const execLogin = await request(app).post("/api/v1/auth/login").send({
      email: `s2-exec-${runLower}@example.invalid`,
      password: PASS,
    });
    assert.equal(execLogin.status, 200);
    salesExecToken = execLogin.body.data.tokens.accessToken;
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

  it("Creates, lists, updates, and deletes Teams with TeamMembers", async () => {
    const createRes = await request(app)
      .post("/api/v1/teams")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "South Field Team",
        description: "Wholesale accounts South zone",
        leadId: superAdminId,
        branchId,
        memberIds: [superAdminId, salesExecId],
      });
    assert.equal(createRes.status, 201);
    const teamId = createRes.body.data.id;
    assert.equal(createRes.body.data.memberIds.length, 2);

    const dupRes = await request(app)
      .post("/api/v1/teams")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "South Field Team",
        memberIds: [salesExecId],
      });
    assert.equal(dupRes.status, 409);

    const listRes = await request(app)
      .get("/api/v1/teams")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);

    const updateRes = await request(app)
      .patch(`/api/v1/teams/${teamId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "South Wholesale Team",
        memberIds: [salesExecId],
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.name, "South Wholesale Team");
    assert.deepEqual(updateRes.body.data.memberIds, [salesExecId]);

    const delRes = await request(app)
      .delete(`/api/v1/teams/${teamId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(delRes.status, 200);
  });

  it("Creates custom roles, saves role template permissions, and protects COMPANY_SUPER_ADMIN", async () => {
    const createRole = await request(app)
      .post("/api/v1/roles")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Showroom Coordinator",
        description: "Custom store coordination role",
        permissions: ["leads:read", "customers:read", "pos:read"],
      });
    assert.equal(createRole.status, 201);
    const roleId = createRole.body.data.id;
    assert.equal(createRole.body.data.isSystemRole, false);

    const updateRole = await request(app)
      .put(`/api/v1/roles/${roleId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        permissions: ["leads:read", "leads:create", "customers:read", "pos:read"],
      });
    assert.equal(updateRole.status, 200);
    assert.ok(updateRole.body.data.permissions.includes("leads:create"));

    const rolesRes = await request(app)
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const superAdminRole = rolesRes.body.data.find(
      (r: { code: string }) => r.code === "COMPANY_SUPER_ADMIN"
    );
    assert.ok(superAdminRole);

    const protectRes = await request(app)
      .put(`/api/v1/roles/${superAdminRole.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ permissions: ["leads:read"] });
    assert.equal(protectRes.status, 403);

    const nonAdminBlock = await request(app)
      .post("/api/v1/roles")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ name: "Unauthorized Role", permissions: ["leads:read"] });
    assert.equal(nonAdminBlock.status, 403);
  });

  it("Uploads, retrieves privately, and deletes Company Logo + resends employee invite", async () => {
    const uploadRes = await request(app)
      .post("/api/v1/company-settings/logo")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ dataUrl: ONE_PX_PNG_DATA_URL, fileName: "brand.png" });
    assert.equal(uploadRes.status, 200);
    assert.ok(uploadRes.body.data.branding.logoFileId);

    const getLogoRes = await request(app)
      .get("/api/v1/company-settings/logo")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(getLogoRes.status, 200);
    assert.equal(getLogoRes.headers["content-type"], "image/png");

    const delLogoRes = await request(app)
      .delete("/api/v1/company-settings/logo")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(delLogoRes.status, 200);
    assert.equal(delLogoRes.body.data.branding.logoFileId, null);

    const resendRes = await request(app)
      .post(`/api/v1/users/${salesExecId}/resend-invite`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(resendRes.status, 200);
    assert.equal(resendRes.body.data.invitationStatus, "Pending Invite");
  });
});
