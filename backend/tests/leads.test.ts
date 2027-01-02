import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASSWORD = `LeadPass!${runSuffix}9`;

describe("CRM Leads API & Scope Enforcement", () => {
  let tenantId: string;
  const tenantSlug = `leads-co-${runSuffix}`;
  let otherTenantId: string;
  const otherTenantSlug = `leads-other-${runSuffix}`;

  let superAdminToken: string;
  let branchAId: string;
  let branchBId: string;
  let otherBranchId: string;

  let salesManagerId: string;
  let salesManagerToken: string;
  let salesExecAId: string;
  let salesExecAToken: string;
  let salesExecBId: string;
  let employeeToken: string;
  let otherTenantToken: string;

  before(async () => {
    const reg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: tenantSlug, displayName: "Lead Test Apparel" },
        superAdmin: {
          firstName: "Rohan",
          lastName: "Owner",
          email: `owner-${runSuffix}@leads.invalid`,
          phone: "0981112233",
          password: TEST_PASSWORD,
        },
      });
    assert.equal(reg.status, 201);
    tenantId = reg.body.data.tenant.id;
    superAdminToken = reg.body.data.tokens.accessToken;

    const branchA = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchCode: `BLR-${runSuffix}`,
        branchName: "Bengaluru HQ",
        phone: "0801234567",
        isHeadOffice: true,
      });
    assert.equal(branchA.status, 201);
    branchAId = branchA.body.data.id;

    const branchB = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchCode: `MUM-${runSuffix}`,
        branchName: "Mumbai Branch",
        phone: "0221234567",
      });
    assert.equal(branchB.status, 201);
    branchBId = branchB.body.data.id;

    const createUser = async (
      fullName: string,
      emailPrefix: string,
      roleCode: string,
      branchId: string,
      scopeType: "BRANCH" | "OWN"
    ) => {
      const res = await request(app)
        .post("/api/v1/users")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          fullName,
          email: `${emailPrefix}-${runSuffix}@leads.invalid`,
          phone: "0984500000",
          password: TEST_PASSWORD,
          roleCodes: [roleCode],
          branchId,
          dataScopes:
            scopeType === "BRANCH"
              ? [{ module: "leads", scopeType: "BRANCH", scopeReferenceId: branchId }]
              : [{ module: "leads", scopeType: "OWN" }],
        });
      assert.equal(res.status, 201);

      const login = await request(app).post("/api/v1/auth/login").send({
        tenantSlug,
        email: `${emailPrefix}-${runSuffix}@leads.invalid`,
        password: TEST_PASSWORD,
      });
      assert.equal(login.status, 200);
      return { id: res.body.data.id as string, token: login.body.data.tokens.accessToken as string };
    };

    const mgr = await createUser("Meera Manager", "mgr", "SALES_MANAGER", branchAId, "BRANCH");
    salesManagerId = mgr.id;
    salesManagerToken = mgr.token;

    const execA = await createUser("Asha Exec", "exec-a", "SALES_EXECUTIVE", branchAId, "OWN");
    salesExecAId = execA.id;
    salesExecAToken = execA.token;
    const execACheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesExecAToken}`)
      .send({ locationStatus: "VERIFIED" });
    assert.equal(execACheckIn.status, 201);

    const execB = await createUser("Vikram Exec", "exec-b", "SALES_EXECUTIVE", branchBId, "OWN");
    salesExecBId = execB.id;

    const emp = await createUser("Kiran Staff", "emp", "EMPLOYEE", branchAId, "OWN");
    employeeToken = emp.token;

    // Second unrelated tenant for cross-tenant checks
    const otherReg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: otherTenantSlug, displayName: "Other Apparel" },
        superAdmin: {
          firstName: "Other",
          lastName: "Admin",
          email: `other-${runSuffix}@leads.invalid`,
          password: TEST_PASSWORD,
        },
      });
    assert.equal(otherReg.status, 201);
    otherTenantId = otherReg.body.data.tenant.id;
    otherTenantToken = otherReg.body.data.tokens.accessToken;

    const otherBranch = await prisma.branch.create({
      data: {
        tenantId: otherTenantId,
        branchCode: `OTH-${runSuffix}`,
        branchName: "Other Branch",
      },
    });
    otherBranchId = otherBranch.id;
  });

  after(async () => {
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId } });
    if (otherTenantId) await prisma.tenant.deleteMany({ where: { id: otherTenantId } });
    await disconnectPrisma();
  });

  it("Validates 10-digit phone and creates leads with exact modal fields", async () => {
    const badPhone = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecAToken}`)
      .send({
        leadName: "Karthik Sharma",
        mobileNumber: "+91 98450 00000",
      });
    assert.equal(badPhone.status, 422);

    const badConverted = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecAToken}`)
      .send({
        leadName: "Karthik Sharma",
        mobileNumber: "9845000000",
        status: "Converted",
      });
    assert.equal(badConverted.status, 400);

    const crossBranch = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        leadName: "Cross Branch",
        mobileNumber: "9845000000",
        branchId: otherBranchId,
      });
    assert.equal(crossBranch.status, 400);

    const createRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecAToken}`)
      .send({
        leadName: "Karthik Sharma",
        companyName: "Metro Apparel Hub",
        mobileNumber: "9845000000",
        email: "contact@company.in",
        leadSource: "Walk-in",
        status: "New",
        assignedEmployeeId: salesExecAId,
        branchId: branchAId,
        notes: "Bulk cotton shirts and formal trousers inquiry",
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.leadCode, "LD-0001");
    assert.equal(createRes.body.data.leadName, "Karthik Sharma");
    assert.equal(createRes.body.data.companyName, "Metro Apparel Hub");
    assert.equal(createRes.body.data.phone, "9845000000");
    assert.equal(createRes.body.data.leadSource, "WALK_IN");
    assert.equal(createRes.body.data.leadSourceLabel, "Walk-in");
    assert.equal(createRes.body.data.status, "NEW");
    assert.equal(createRes.body.data.statusLabel, "New");
    assert.equal(createRes.body.data.assignedEmployeeName, "Asha Exec");
    assert.equal(createRes.body.data.branchName, "Bengaluru HQ");
  });

  it("Enforces RBAC role blocks, OWN/BRANCH/COMPANY data scopes, updates, and cross-tenant isolation", async () => {
    // Manager creates a lead in Branch A assigned to Manager
    const mgrLead = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        leadName: "Priya Menon",
        companyName: "Coastal Silks",
        mobileNumber: "9845000001",
        leadSource: "Trade Show",
        status: "Interested",
        assignedEmployeeId: salesManagerId,
        branchId: branchAId,
      });
    assert.equal(mgrLead.status, 201);

    // Super Admin creates a lead in Branch B assigned to Exec B
    const branchBLead = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        leadName: "Arjun Textiles",
        mobileNumber: "9845000002",
        leadSource: "Referral",
        status: "Qualified",
        assignedEmployeeId: salesExecBId,
        branchId: branchBId,
      });
    assert.equal(branchBLead.status, 201);

    // Employee has no leads permission -> 403
    const empBlocked = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empBlocked.status, 403);

    // Sales Exec A (OWN scope) sees only their own 1 lead
    const execAList = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecAToken}`);
    assert.equal(execAList.status, 200);
    assert.equal(execAList.body.data.items.length, 1);

    // Sales Manager (BRANCH A scope) sees the 2 Branch A leads, not Branch B
    const mgrList = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(mgrList.status, 200);
    assert.equal(mgrList.body.data.items.length, 2);

    // Super Admin (COMPANY scope) sees all 3 tenant leads
    const adminList = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(adminList.status, 200);
    assert.equal(adminList.body.data.items.length, 3);

    // Update lead status & notes
    const patchRes = await request(app)
      .patch(`/api/v1/leads/${mgrLead.body.data.id}`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ status: "Qualified", notes: "Ready for quotation" });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.status, "QUALIFIED");
    assert.equal(patchRes.body.data.statusLabel, "Qualified");

    // Cross-tenant read must return 404
    const crossRead = await request(app)
      .get(`/api/v1/leads/${mgrLead.body.data.id}`)
      .set("Authorization", `Bearer ${otherTenantToken}`);
    assert.equal(crossRead.status, 404);
  });
});
