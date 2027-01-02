import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASSWORD = `EmpPass!${runSuffix}9`;

describe("Employee Creation, Locations, Invitations & Status Controls", () => {
  let tenantId: string;
  const tenantSlug = `emp-co-${runSuffix}`;
  let otherTenantId: string;
  const otherTenantSlug = `other-co-${runSuffix}`;

  let superAdminToken: string;
  let superAdminId: string;
  let companyAdminToken: string;
  let branchId: string;
  let storeId: string;
  let otherBranchId: string;
  let rolesByCode = new Map<string, string>();

  before(async () => {
    const reg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: tenantSlug,
          displayName: "Garment Demo Co",
          phone: "0911223344",
        },
        superAdmin: {
          firstName: "Owner",
          lastName: "One",
          email: `owner-${runSuffix}@emp.invalid`,
          phone: "0911223345",
          password: TEST_PASSWORD,
        },
      });
    assert.equal(reg.status, 201);
    tenantId = reg.body.data.tenant.id;
    superAdminToken = reg.body.data.tokens.accessToken;
    superAdminId = reg.body.data.user.id;

    const rolesRes = await request(app)
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(rolesRes.status, 200);
    rolesByCode = new Map(
      rolesRes.body.data.map((r: { id: string; code: string }) => [r.code, r.id])
    );

    const otherReg = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: { slug: otherTenantSlug, displayName: "Other Apparel Co" },
        superAdmin: {
          firstName: "Other",
          lastName: "Owner",
          email: `owner-${runSuffix}@other.invalid`,
          password: TEST_PASSWORD,
        },
      });
    assert.equal(otherReg.status, 201);
    otherTenantId = otherReg.body.data.tenant.id;
    const otherBranch = await prisma.branch.create({
      data: {
        tenantId: otherTenantId,
        branchCode: `OTH-${runSuffix}`,
        branchName: "Other Tenant Branch",
        isHeadOffice: true,
      },
    });
    otherBranchId = otherBranch.id;
  });

  after(async () => {
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId } });
    if (otherTenantId) await prisma.tenant.deleteMany({ where: { id: otherTenantId } });
    await disconnectPrisma();
  });

  it("Creates branches and stores and lists them within the tenant", async () => {
    const branchRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchCode: `HQ-${runSuffix}`,
        branchName: "Main Branch",
        phone: "0224455667",
        isHeadOffice: true,
      });
    assert.equal(branchRes.status, 201);
    branchId = branchRes.body.data.id;

    const storeRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        branchId,
        storeCode: `STR-${runSuffix}`,
        storeName: "Flagship Showroom",
        phone: "0224455668",
      });
    assert.equal(storeRes.status, 201);
    storeId = storeRes.body.data.id;

    const listBranches = await request(app)
      .get("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listBranches.status, 200);
    assert.equal(listBranches.body.data.length, 1);

    const listStores = await request(app)
      .get(`/api/v1/stores?branchId=${branchId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(listStores.status, 200);
    assert.equal(listStores.body.data.length, 1);
  });

  it("Creates Company Admin and Employees with all frontend fields, auto employeeCode, and location validation", async () => {
    const adminCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Neha Admin",
        email: `admin-${runSuffix}@emp.invalid`,
        phone: "0988776655",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("COMPANY_ADMIN"),
        branchId,
        reportingManagerId: superAdminId,
      });
    assert.equal(adminCreate.status, 201);
    assert.equal(adminCreate.body.data.fullName, "Neha Admin");
    assert.equal(adminCreate.body.data.branchId, branchId);
    assert.equal(adminCreate.body.data.branchName, "Main Branch");
    assert.ok(adminCreate.body.data.employeeCode.startsWith("EMP-"));

    const adminLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: `admin-${runSuffix}@emp.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(adminLogin.status, 200);
    companyAdminToken = adminLogin.body.data.tokens.accessToken;

    // Cross-tenant branchId must be rejected
    const crossBranchRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Bad Location",
        email: `badloc-${runSuffix}@emp.invalid`,
        phone: "0977665544",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("EMPLOYEE"),
        branchId: otherBranchId,
      });
    assert.equal(crossBranchRes.status, 400);

    // Direct employee creation with fullName, branchId, storeId, reportingManagerId, designation
    const empCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Priya Menon",
        email: `priya-${runSuffix}@emp.invalid`,
        phone: "0987654321",
        password: TEST_PASSWORD,
        designation: "Store Associate",
        roleId: rolesByCode.get("EMPLOYEE"),
        branchId,
        storeId,
        reportingManagerId: adminCreate.body.data.id,
        status: "active",
      });
    assert.equal(empCreate.status, 201);
    assert.equal(empCreate.body.data.fullName, "Priya Menon");
    assert.equal(empCreate.body.data.avatarInitials, "PM");
    assert.equal(empCreate.body.data.storeId, storeId);
    assert.equal(empCreate.body.data.storeName, "Flagship Showroom");
    assert.equal(empCreate.body.data.reportingManagerName, "Neha Admin");
    assert.equal(empCreate.body.data.roleLabel, "Employee");
    assert.equal(empCreate.body.data.invitationStatus, "Accepted");
  });

  it("Requires manual password on creation, supports admin password reset with session revocation, status toggle, and permission overrides", async () => {
    // 1. Missing password must be rejected with 422
    const missingPassRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "No Password User",
        email: `nopass-${runSuffix}@emp.invalid`,
        phone: "0966554433",
        roleId: rolesByCode.get("SALES_EXECUTIVE"),
        branchId,
      });
    assert.equal(missingPassRes.status, 422);

    // 2. Create employee with manually entered password and log in immediately
    const createRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        fullName: "Karan Manual",
        email: `karan-${runSuffix}@emp.invalid`,
        phone: "0966554433",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("SALES_EXECUTIVE"),
        branchId,
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.status, "ACTIVE");
    const targetUserId = createRes.body.data.id;

    const firstLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: `karan-${runSuffix}@emp.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(firstLogin.status, 200);
    const oldSessionToken = firstLogin.body.data.tokens.accessToken;

    // 3. Admin resets employee password -> revokes old session, allows login with new password
    const updatedPassword = `UpdatedPass!${runSuffix}2`;
    const resetRes = await request(app)
      .patch(`/api/v1/users/${targetUserId}/password`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ password: updatedPassword });
    assert.equal(resetRes.status, 200);

    const oldSessionCheck = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldSessionToken}`);
    assert.equal(oldSessionCheck.status, 401);

    const oldPasswordLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: `karan-${runSuffix}@emp.invalid`,
      password: TEST_PASSWORD,
    });
    assert.equal(oldPasswordLogin.status, 401);

    const newPasswordLogin = await request(app).post("/api/v1/auth/login").send({
      tenantSlug,
      email: `karan-${runSuffix}@emp.invalid`,
      password: updatedPassword,
    });
    assert.equal(newPasswordLogin.status, 200);
    const activeToken = newPasswordLogin.body.data.tokens.accessToken;

    // Company Admin cannot reset Company Super Admin's password
    const superResetAttempt = await request(app)
      .patch(`/api/v1/users/${superAdminId}/password`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ password: updatedPassword });
    assert.equal(superResetAttempt.status, 403);

    // 4. Company Admin cannot grant permissions above their own ceiling
    const escalatePerm = await request(app)
      .put(`/api/v1/users/${targetUserId}/permissions`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        overrides: [{ permissionCode: "branding:update", effect: "GRANT" }],
      });
    assert.equal(escalatePerm.status, 403);

    // Granting a valid permission within ceiling succeeds
    const validOverride = await request(app)
      .put(`/api/v1/users/${targetUserId}/permissions`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        overrides: [{ permissionCode: "sales:approve", effect: "GRANT", reason: "Temporary cover" }],
      });
    assert.equal(validOverride.status, 200);

    // 5. Deactivating user revokes active session immediately
    const deactivateRes = await request(app)
      .patch(`/api/v1/users/${targetUserId}/status`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ status: "inactive" });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.status, "INACTIVE");

    const afterDeactivateMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${activeToken}`);
    assert.equal(afterDeactivateMe.status, 401);
  });

  it("Assigns Field Executives and Store Executives under multiple Sales Managers via directReportIds", async () => {
    const feRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Field Exec One",
        email: `fe1-${runSuffix}@emp.invalid`,
        phone: "0911223381",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("SALES_EXECUTIVE"),
        branchId,
      });
    assert.equal(feRes.status, 201);
    const fieldExecId = feRes.body.data.id as string;

    const seRes = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Store Exec One",
        email: `se1-${runSuffix}@emp.invalid`,
        phone: "0911223382",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("STORE_EXECUTIVE"),
        branchId,
        storeId,
        authorizedStoreIds: [storeId],
        authorizedWorkingModes: ["IN_HOUSE"],
        defaultWorkingMode: "IN_HOUSE",
      });
    assert.equal(seRes.status, 201);
    const storeExecId = seRes.body.data.id as string;

    // Create Sales Manager 1 with both executives assigned
    const mgr1Res = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Sales Manager Alpha",
        email: `sm1-${runSuffix}@emp.invalid`,
        phone: "0911223383",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("SALES_MANAGER"),
        branchId,
        directReportIds: [fieldExecId, storeExecId],
      });
    assert.equal(mgr1Res.status, 201);
    const mgr1Id = mgr1Res.body.data.id as string;

    const list1 = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const feAfter1 = list1.body.data.find((u: { id: string }) => u.id === fieldExecId);
    const seAfter1 = list1.body.data.find((u: { id: string }) => u.id === storeExecId);
    assert.equal(feAfter1.reportingManagerId, mgr1Id);
    assert.equal(seAfter1.reportingManagerId, mgr1Id);

    // Create Sales Manager 2 and assign Store Exec to Manager 2
    const mgr2Res = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Sales Manager Beta",
        email: `sm2-${runSuffix}@emp.invalid`,
        phone: "0911223384",
        password: TEST_PASSWORD,
        roleId: rolesByCode.get("SALES_MANAGER"),
        branchId,
        directReportIds: [storeExecId],
      });
    assert.equal(mgr2Res.status, 201);
    const mgr2Id = mgr2Res.body.data.id as string;

    // Update Manager 1 to unassign Field Exec (empty list)
    const updMgr1 = await request(app)
      .patch(`/api/v1/users/${mgr1Id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ directReportIds: [] });
    assert.equal(updMgr1.status, 200);

    const list2 = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`);
    const feAfter2 = list2.body.data.find((u: { id: string }) => u.id === fieldExecId);
    const seAfter2 = list2.body.data.find((u: { id: string }) => u.id === storeExecId);
    assert.equal(feAfter2.reportingManagerId, null);
    assert.equal(seAfter2.reportingManagerId, mgr2Id);
  });
});
