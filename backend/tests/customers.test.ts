import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASS = `CustPass!${runSuffix}9`;

describe("Customer Module — Accounts, Contacts, Notes, Lead Conversion, Ledger & RBAC", () => {
  let tenantAId: string;
  let tenantBId: string;
  let branchId: string;
  let superAdminUserId: string;
  let superAdminToken: string;
  let companyAdminToken: string;
  let salesManagerToken: string;
  let salesExecToken: string;
  let salesExecUserId: string;
  let accountantToken: string;
  let inventoryManagerToken: string;
  let employeeToken: string;
  let employeeUserId: string;
  let tenantBToken: string;

  let createdCustomerId: string;
  let employeeOwnedCustomerId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `cust-alpha-${runSuffix}`,
          displayName: `Cust Alpha ${runSuffix}`,
          currency: "INR",
          currencySymbol: "₹",
        },
        superAdmin: {
          firstName: "Super",
          lastName: "Owner",
          email: `csa-cust-${runSuffix}@example.invalid`,
          phone: "0933331111",
          password: TEST_PASS,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    superAdminUserId = regA.body.data.user.id;
    superAdminToken = regA.body.data.tokens.accessToken;

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `cust-beta-${runSuffix}`,
          displayName: `Cust Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: `beta-cust-${runSuffix}@example.invalid`,
          phone: "0933331112",
          password: TEST_PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    const brRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Central Branch", branchType: "Head Office" });
    assert.equal(brRes.status, 201);
    branchId = brRes.body.data.id;

    const createAndLogin = async (
      fullName: string,
      emailPrefix: string,
      phone: string,
      roleCode: string,
      scopeType: "COMPANY" | "BRANCH" | "OWN"
    ) => {
      const email = `${emailPrefix}-${runSuffix}@example.invalid`;
      const res = await request(app)
        .post("/api/v1/users")
        .set("Authorization", `Bearer ${superAdminToken}`)
        .send({
          fullName,
          email,
          phone,
          password: TEST_PASS,
          branchId,
          roleCodes: [roleCode],
          dataScopes: [
            scopeType === "BRANCH"
              ? { module: "*", scopeType: "BRANCH", scopeReferenceId: branchId }
              : { module: "*", scopeType },
          ],
        });
      assert.equal(res.status, 201);
      const login = await request(app).post("/api/v1/auth/sign-in").send({
        identifier: email,
        password: TEST_PASS,
      });
      assert.equal(login.status, 200);
      return {
        userId: res.body.data.id as string,
        token: login.body.data.tokens.accessToken as string,
      };
    };

    companyAdminToken = (
      await createAndLogin("Comp Admin", "ca-cust", "0933331113", "COMPANY_ADMIN", "COMPANY")
    ).token;
    salesManagerToken = (
      await createAndLogin("Sales Mgr", "sm-cust", "0933331114", "SALES_MANAGER", "BRANCH")
    ).token;
    const se = await createAndLogin(
      "Sales Exec",
      "se-cust",
      "0933331115",
      "SALES_EXECUTIVE",
      "OWN"
    );
    salesExecToken = se.token;
    salesExecUserId = se.userId;
    const seCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ locationStatus: "VERIFIED" });
    assert.equal(seCheckIn.status, 201);
    accountantToken = (
      await createAndLogin("Accountant", "acc-cust", "0933331116", "ACCOUNTANT", "COMPANY")
    ).token;
    inventoryManagerToken = (
      await createAndLogin("Inv Mgr", "im-cust", "0933331117", "INVENTORY_MANAGER", "OWN")
    ).token;
    const emp = await createAndLogin("Store Employee", "emp-cust", "0933331118", "EMPLOYEE", "OWN");
    employeeToken = emp.token;
    employeeUserId = emp.userId;
  });

  after(async () => {
    await prisma.payment.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.creditNote.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.invoice.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.reminder.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.meeting.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customerNote.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customerContact.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customer.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId] } } });
    await disconnectPrisma();
  });

  it("Enforces strict 10-digit phone validation on create and per-row bulk import without normalization", async () => {
    const badPlusCode = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Bad Phone Textiles",
        contactPerson: "Kiran Rao",
        phone: "+91 9845022334",
      });
    assert.equal(badPlusCode.status, 422);

    const badHyphen = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Bad Hyphen Textiles",
        contactPerson: "Kiran Rao",
        phone: "98450-22334",
      });
    assert.equal(badHyphen.status, 422);

    // Valid leading-zero 10-digit phone must be preserved verbatim
    const validRes = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Horizon Apparel Hub",
        contactPerson: "Rajesh Verma",
        category: "Wholesale",
        customerSource: "Referral",
        phone: "0987654321",
        email: "RAJESH@HORIZON.IN",
        city: "Bengaluru",
        state: "Karnataka",
        taxId: "29AABCH1234F1Z5",
        assignedEmployeeId: salesExecUserId,
        branchId,
      });
    assert.equal(validRes.status, 201);
    createdCustomerId = validRes.body.data.id;
    assert.equal(validRes.body.data.phone, "0987654321");
    assert.equal(validRes.body.data.email, "rajesh@horizon.in");
    assert.ok(validRes.body.data.customerCode.startsWith("CUST-"));

    // Bulk import: strict row-level phone rejection (never strips +91 or hyphens)
    const importRes = await request(app)
      .post("/api/v1/customers/import")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        rows: [
          {
            businessName: "Valid Loom Store",
            contactPerson: "Suresh Iyer",
            phone: "0123456789",
            email: "suresh@loomstore.in",
            category: "Retail Partner",
            city: "Chennai",
          },
          {
            businessName: "Country Code Row",
            contactPerson: "Bad Contact",
            phone: "+91 98450 22334",
            email: "bad1@example.invalid",
          },
          {
            businessName: "Hyphen Row",
            contactPerson: "Bad Contact 2",
            phone: "98450-11223",
            email: "bad2@example.invalid",
          },
        ],
      });
    assert.equal(importRes.status, 201);
    assert.equal(importRes.body.data.importedCount, 1);
    assert.equal(importRes.body.data.rejectedCount, 2);
    assert.equal(importRes.body.data.createdCustomers[0].phone, "0123456789");
    assert.equal(importRes.body.data.rejectedRows[0].rowIndex, 1);
    assert.equal(importRes.body.data.rejectedRows[1].rowIndex, 2);
  });

  it("Blocks duplicate phone/email against existing Customers and unconverted Leads (409) and allows Lead conversion", async () => {
    // Exact customer phone duplicate -> 409
    const dupCustPhone = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Another Business",
        contactPerson: "Someone Else",
        phone: "0987654321",
        email: "unique@horizon.in",
      });
    assert.equal(dupCustPhone.status, 409);
    assert.match(dupCustPhone.body.error.message, /phone number/i);

    // Exact customer email duplicate (case-insensitive) -> 409
    const dupCustEmail = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Another Business 2",
        contactPerson: "Someone Else",
        phone: "9876500001",
        email: "Rajesh@Horizon.in",
      });
    assert.equal(dupCustEmail.status, 409);
    assert.match(dupCustEmail.body.error.message, /email/i);

    // Create an unconverted Lead
    const leadRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leadName: "Meena Boutique",
        companyName: "Meena Silks",
        mobileNumber: "9111222333",
        email: "meena@silks.in",
        leadSource: "Walk-in",
      });
    assert.equal(leadRes.status, 201);
    const leadId = leadRes.body.data.id as string;

    // Exact unconverted Lead phone duplicate -> 409
    const dupLeadPhone = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        businessName: "Meena Silks Direct",
        contactPerson: "Meena",
        phone: "9111222333",
      });
    assert.equal(dupLeadPhone.status, 409);
    assert.match(dupLeadPhone.body.error.message, /unconverted lead/i);

    // Cross-tenant isolation: Tenant B can use exact same phone & email
    const tenantBCreate = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${tenantBToken}`)
      .send({
        businessName: "Tenant B Horizon",
        contactPerson: "Tenant B Owner",
        phone: "0987654321",
        email: "rajesh@horizon.in",
      });
    assert.equal(tenantBCreate.status, 201);

    // Convert Lead -> Customer atomically
    const convertRes = await request(app)
      .post(`/api/v1/customers/convert-lead/${leadId}`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ category: "Retail Partner" });
    assert.equal(convertRes.status, 201);
    assert.equal(convertRes.body.data.convertedFromLeadId, leadId);
    assert.equal(convertRes.body.data.businessName, "Meena Silks");
  });

  it("Manages CustomerContact directory, CustomerNote, and reused Meeting/Reminder follow-up filters", async () => {
    // Add secondary contact
    const addContactRes = await request(app)
      .post(`/api/v1/customers/${createdCustomerId}/contacts`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        name: "Neha Deshpande",
        designation: "Purchase Manager",
        phone: "9845122099",
        email: "neha@horizon.in",
        isPrimary: false,
      });
    assert.equal(addContactRes.status, 201);
    const secondaryContactId = addContactRes.body.data.id as string;

    // Add CustomerNote (Decision #3)
    const noteRes = await request(app)
      .post(`/api/v1/customers/${createdCustomerId}/notes`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        title: "Credit Terms Note",
        description: "Prefers 30-day credit terms on bulk cotton orders.",
      });
    assert.equal(noteRes.status, 201);
    assert.equal(noteRes.body.data.title, "Credit Terms Note");

    // Reuse existing Meeting & Reminder tables (yesterday -> overdue)
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const yesterdayEnd = new Date(yesterday.getTime() + 60 * 60 * 1000);
    await prisma.meeting.create({
      data: {
        tenantId: tenantAId,
        title: "Sample Review Meeting",
        customerId: createdCustomerId,
        ownerUserId: salesExecUserId,
        startAt: yesterday,
        endAt: yesterdayEnd,
        status: "SCHEDULED",
        createdByUserId: superAdminUserId,
      },
    });
    await prisma.reminder.create({
      data: {
        tenantId: tenantAId,
        userId: salesExecUserId,
        title: "Follow up on quote",
        relatedEntityType: "CUSTOMER",
        relatedEntityId: createdCustomerId,
        scheduledAt: yesterday,
        status: "PENDING",
      },
    });

    // List with followUpStatus=overdue
    const overdueList = await request(app)
      .get("/api/v1/customers?followUpStatus=overdue")
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(overdueList.status, 200);
    assert.ok(overdueList.body.data.items.some((c: { id: string }) => c.id === createdCustomerId));

    // Customer profile includes contacts, notes, meetings, reminders, and permission-gated salesHistory
    const profileRes = await request(app)
      .get(`/api/v1/customers/${createdCustomerId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.body.data.contacts.length, 2);
    assert.equal(profileRes.body.data.noteEntries.length, 1);
    assert.equal(profileRes.body.data.meetings.length, 1);
    assert.equal(profileRes.body.data.reminders.length, 1);

    // Delete secondary contact succeeds; deleting last remaining contact fails
    const delSec = await request(app)
      .delete(`/api/v1/customers/${createdCustomerId}/contacts/${secondaryContactId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(delSec.status, 200);

    const remainingPrimaryId = profileRes.body.data.contacts.find(
      (c: { isPrimary: boolean }) => c.isPrimary
    ).id;
    const delLast = await request(app)
      .delete(`/api/v1/customers/${createdCustomerId}/contacts/${remainingPrimaryId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(delLast.status, 400);
  });

  it("Enforces Decision #4 (EMPLOYEE strict OWN scope + read/create only) and Ledger/Export RBAC", async () => {
    // Inventory Manager has zero customer access -> 403
    const invDenied = await request(app)
      .get("/api/v1/customers")
      .set("Authorization", `Bearer ${inventoryManagerToken}`);
    assert.equal(invDenied.status, 403);

    // EMPLOYEE cannot create a customer assigned to someone else -> 403
    const empAssignOther = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        businessName: "Unauthorized Assign",
        contactPerson: "Other Person",
        phone: "9444555666",
        assignedEmployeeId: salesExecUserId,
      });
    assert.equal(empAssignOther.status, 403);

    // EMPLOYEE can create a customer assigned to themselves -> 201
    const empCreateOwn = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({
        businessName: "Employee Own Store",
        contactPerson: "Walkin Buyer",
        phone: "9444555667",
      });
    assert.equal(empCreateOwn.status, 201);
    employeeOwnedCustomerId = empCreateOwn.body.data.id;
    assert.equal(empCreateOwn.body.data.assignedEmployeeId, employeeUserId);

    // EMPLOYEE list only shows own customers, NOT Horizon Apparel Hub
    const empList = await request(app)
      .get("/api/v1/customers")
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empList.status, 200);
    assert.equal(empList.body.data.items.length, 1);
    assert.equal(empList.body.data.items[0].id, employeeOwnedCustomerId);

    // EMPLOYEE cannot view another user's customer -> 404
    const empOtherGet = await request(app)
      .get(`/api/v1/customers/${createdCustomerId}`)
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empOtherGet.status, 404);

    // EMPLOYEE cannot update, export, or access ledger -> 403
    const empUpdate = await request(app)
      .patch(`/api/v1/customers/${employeeOwnedCustomerId}`)
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({ city: "Pune" });
    assert.equal(empUpdate.status, 403);

    const empNote = await request(app)
      .post(`/api/v1/customers/${employeeOwnedCustomerId}/notes`)
      .set("Authorization", `Bearer ${employeeToken}`)
      .send({ description: "Blocked update" });
    assert.equal(empNote.status, 403);

    const empExport = await request(app)
      .get("/api/v1/customers/export")
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empExport.status, 403);

    const empLedger = await request(app)
      .get("/api/v1/customers/ledger")
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empLedger.status, 403);

    // Ledger running balance calculation verified by Accountant
    await prisma.invoice.create({
      data: {
        tenantId: tenantAId,
        invoiceNumber: `INV-${runSuffix}-001`,
        customerId: createdCustomerId,
        branchId,
        issueDate: new Date("2026-12-10"),
        dueDate: new Date("2026-12-25"),
        subtotal: 10000,
        totalAmount: 10000,
        balanceAmount: 10000,
        status: "UNPAID",
        sellerSnapshot: {},
        customerSnapshot: {},
        createdByUserId: superAdminUserId,
      },
    });
    await prisma.payment.create({
      data: {
        tenantId: tenantAId,
        paymentNumber: `PAY-${runSuffix}-001`,
        customerId: createdCustomerId,
        branchId,
        amount: 4000,
        paymentDate: new Date("2026-12-15"),
        paymentMethod: "UPI",
        paymentStatus: "COMPLETED",
        receivedByUserId: superAdminUserId,
      },
    });

    const accLedger = await request(app)
      .get(`/api/v1/customers/${createdCustomerId}/ledger`)
      .set("Authorization", `Bearer ${accountantToken}`);
    assert.equal(accLedger.status, 200);
    assert.equal(accLedger.body.data.summary.totalDebit, 10000);
    assert.equal(accLedger.body.data.summary.totalCredit, 4000);
    assert.equal(accLedger.body.data.summary.netBalance, 6000);

    // Sales Executive lacks customer_ledger:read -> 403
    const seLedger = await request(app)
      .get(`/api/v1/customers/${createdCustomerId}/ledger`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seLedger.status, 403);

    // Sales Manager has customers:export -> 200
    const smExport = await request(app)
      .get("/api/v1/customers/export")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smExport.status, 200);
    assert.match(smExport.body.data.csv, /Horizon Apparel Hub/);
  });
});
