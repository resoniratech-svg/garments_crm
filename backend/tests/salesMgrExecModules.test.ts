import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASS = `SmeMod!${runSuffix}9`;

describe("Sales Manager & Sales Executive Modules — Targets, Route Tracker, Quotations, Orders, Dispatch/Invoices, Notifications & Reports", () => {
  let tenantAId: string;
  let tenantBId: string;
  let branchId: string;
  let warehouseId: string;

  let superAdminToken: string;
  let salesManagerToken: string;
  let salesManagerUserId: string;
  let salesExecToken: string;
  let salesExecUserId: string;
  let tenantBToken: string;

  let customerId: string;
  let productId: string;
  let variantId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `sme-alpha-${runSuffix}`,
          displayName: `SME Alpha ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Super",
          lastName: "Admin",
          email: `csa-sme-${runSuffix}@example.invalid`,
          phone: "0988881111",
          password: TEST_PASS,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    superAdminToken = regA.body.data.tokens.accessToken;

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `sme-beta-${runSuffix}`,
          displayName: `SME Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Admin",
          email: `beta-sme-${runSuffix}@example.invalid`,
          phone: "0988881112",
          password: TEST_PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    const brRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "South HQ", branchType: "Head Office" });
    assert.equal(brRes.status, 201);
    branchId = brRes.body.data.id;

    const whRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Main Warehouse", branchId });
    assert.equal(whRes.status, 201);
    warehouseId = whRes.body.data.id;

    const createAndLogin = async (
      fullName: string,
      emailPrefix: string,
      phone: string,
      roleCode: string,
      scopeType: "COMPANY" | "BRANCH" | "OWN",
      reportingManagerId?: string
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
          ...(reportingManagerId ? { reportingManagerId } : {}),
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

    const sm = await createAndLogin(
      "Ramesh Manager",
      "sm-sme",
      "0988881113",
      "SALES_MANAGER",
      "BRANCH"
    );
    salesManagerToken = sm.token;
    salesManagerUserId = sm.userId;

    const se = await createAndLogin(
      "Kiran Exec",
      "se-sme",
      "0988881114",
      "SALES_EXECUTIVE",
      "OWN",
      salesManagerUserId
    );
    salesExecToken = se.token;
    salesExecUserId = se.userId;

    const seCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        locationStatus: "VERIFIED",
        lat: 12.9716,
        lng: 77.5946,
      });
    assert.equal(seCheckIn.status, 201);

    const custRes = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        businessName: "Deccan Silk Emporium",
        contactPerson: "Suresh Rao",
        phone: "9888882221",
        email: `deccan-${runSuffix}@example.invalid`,
        latitude: 12.9716,
        longitude: 77.7946,
        mapZone: { name: "Whitefield", radiusKm: 5 },
      });
    assert.equal(custRes.status, 201);
    assert.equal(custRes.body.data.latitude, 12.9716);
    customerId = custRes.body.data.id;

    // Seed Product + Variant + StockBalance (20 units)
    const cat = await prisma.productCategory.create({
      data: {
        tenantId: tenantAId,
        code: `CAT-${runSuffix}`,
        name: "Ethnic Wear",
      },
    });
    const prod = await prisma.product.create({
      data: {
        tenantId: tenantAId,
        categoryId: cat.id,
        productCode: `PRD-${runSuffix}`,
        productName: "Silk Kurta Set",
      },
    });
    productId = prod.id;
    const variant = await prisma.productVariant.create({
      data: {
        tenantId: tenantAId,
        productId: prod.id,
        sku: `SKU-${runSuffix}-L`,
        variantName: "Silk Kurta Gold / L",
        size: "L",
        colour: "Gold",
        purchasePrice: 800,
        sellingPrice: 1500,
        mrp: 1800,
      },
    });
    variantId = variant.id;
    await prisma.stockBalance.create({
      data: {
        tenantId: tenantAId,
        productVariantId: variant.id,
        warehouseId,
        onHandQuantity: 20,
        reservedQuantity: 0,
        damagedQuantity: 0,
        availableQuantity: 20,
      },
    });
  });

  after(async () => {
    await prisma.notification.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.notificationPreference.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.salesTargetRevision.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.targetAssignment.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.salesTarget.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.salesTargetSetting.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.stockReservation.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.salesOrderLine.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.salesOrder.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.quotationStatusHistory.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.quotationLine.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.quotation.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.stockBalance.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.productVariant.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.product.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.productCategory.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.callLog.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.meetingAttendee.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.meeting.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.calendarEventAttendee.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.calendarEvent.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.fieldVisitBreak.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.fieldVisitStop.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.fieldVisit.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.task.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.attendanceRecord.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.leaveBalance.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.leaveRequest.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.reminder.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customerContact.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customer.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId] } } });
    await disconnectPrisma();
  });

  it("Batch 1: Lead OTHER source, Task expectedMinutes, Call linkedTaskId, Leave FIRST_HALF + Balances", async () => {
    const leadRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leadName: "Exhibition Prospect",
        mobileNumber: "9888882222",
        leadSource: "OTHER",
        customLeadSource: "Bengaluru Textile Expo",
      });
    assert.equal(leadRes.status, 201);
    assert.equal(leadRes.body.data.leadSource, "OTHER");
    assert.equal(leadRes.body.data.customLeadSource, "Bengaluru Textile Expo");
    assert.equal(leadRes.body.data.leadSourceLabel, "Bengaluru Textile Expo");

    const taskRes = await request(app)
      .post("/api/v1/tasks")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        title: "Collect silk catalog confirmation",
        dueDate: "2027-02-15",
        assigneeId: salesExecUserId,
        customerId,
        expectedMinutes: 15,
      });
    assert.equal(taskRes.status, 201);
    const taskId = taskRes.body.data[0].id as string;
    assert.equal(taskRes.body.data[0].expectedMinutes, 15);

    const callRes = await request(app)
      .post("/api/v1/calls")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        targetType: "CUSTOMER",
        customerId,
        outcome: "CONNECTED",
        linkedTaskId: taskId,
      });
    assert.equal(callRes.status, 201);
    assert.equal(callRes.body.data.linkedTaskId, taskId);

    const balUpdate = await request(app)
      .put("/api/v1/leaves/balances")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        employeeId: salesExecUserId,
        year: 2027,
        casualTotal: 14,
        sickTotal: 10,
        earnedTotal: 18,
      });
    assert.equal(balUpdate.status, 200);
    assert.equal(balUpdate.body.data.casualTotal, 14);

    const leaveRes = await request(app)
      .post("/api/v1/leaves")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leaveType: "CASUAL",
        dayMode: "FIRST_HALF",
        fromDate: "2027-02-20",
        toDate: "2027-02-20",
        reason: "Morning family errand",
        handoverNote: "Handed calls to Rajesh",
      });
    assert.equal(leaveRes.status, 201);
    assert.equal(leaveRes.body.data.dayMode, "FIRST_HALF");
    assert.equal(leaveRes.body.data.daysCount, 0.5);
    assert.equal(leaveRes.body.data.handoverNote, "Handed calls to Rajesh");

    const balGet = await request(app)
      .get(`/api/v1/leaves/balances?employeeId=${salesExecUserId}&year=2027`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(balGet.status, 200);
    assert.equal(balGet.body.data.quota.CASUAL, 14);
  });

  it("Batch 1: Stop-by-stop GPS distance & delay tracking + route-analytics", async () => {
    const today = new Date().toISOString().slice(0, 10);

    const statusCheck = await request(app)
      .get(`/api/v1/attendance/my-status?date=${today}`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(statusCheck.status, 200);
    assert.equal(statusCheck.body.data.shiftState, "CHECKED_IN");

    const v1Res = await request(app)
      .post("/api/v1/visits")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        entityType: "CUSTOMER",
        customerId,
        employeeId: salesExecUserId,
        purpose: "Showroom sample delivery",
        plannedDate: today,
        plannedTime: "10:00",
        sequenceOrder: 1,
        expectedDistanceKm: 20,
        expectedTravelMinutes: 40,
        expectedTaskMinutes: 10,
      });
    assert.equal(v1Res.status, 201);
    const visitId = v1Res.body.data.id as string;

    const startRes = await request(app)
      .post(`/api/v1/visits/${visitId}/start`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        lat: 12.9716,
        lng: 77.7946,
        locationStatus: "VERIFIED",
      });
    assert.equal(startRes.status, 200);
    assert.ok(startRes.body.data.actualDistanceKm > 15);
    assert.equal(typeof startRes.body.data.actualTravelMinutes, "number");

    const completeRes = await request(app)
      .post(`/api/v1/visits/${visitId}/complete`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        outcome: "Samples handed over",
        lat: 12.9716,
        lng: 77.7946,
      });
    assert.equal(completeRes.status, 200);
    assert.equal(typeof completeRes.body.data.actualTaskMinutes, "number");
    assert.equal(typeof completeRes.body.data.delayMinutes, "number");

    const analyticsRes = await request(app)
      .get(`/api/v1/visits/route-analytics?date=${today}&employeeId=${salesExecUserId}`)
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.body.data.routes.length, 1);
    assert.equal(analyticsRes.body.data.routes[0].summary.completedStops, 1);
    assert.equal(analyticsRes.body.data.routes[0].stops[0].stopNumber, 1);

    // Tenant B sees 0 routes
    const tenantBAnalytics = await request(app)
      .get(`/api/v1/visits/route-analytics?date=${today}`)
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(tenantBAnalytics.status, 200);
    assert.equal(tenantBAnalytics.body.data.routes.length, 0);
  });

  it("Batch 1 & Batch 2: Sales Targets + High-Discount Quotation Approval + Order Stock Reservation & Cancellation", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    // Configure settings
    const settingsRes = await request(app)
      .put("/api/v1/targets/settings")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        basis: "CONFIRMED_ORDER",
        quoteApprovalDiscountThreshold: 5,
      });
    assert.equal(settingsRes.status, 200);

    // Manager creates target -> PENDING_APPROVAL -> self-approval blocked (403) -> Super Admin approves
    const targetRes = await request(app)
      .post("/api/v1/targets")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        name: "Monthly Ethnic Target",
        periodType: "MONTHLY",
        periodLabel: "2027-02",
        startDate: today,
        endDate: nextMonth,
        targetAmount: 50000,
        assignedUserId: salesExecUserId,
      });
    assert.equal(targetRes.status, 201);
    assert.equal(targetRes.body.data.status, "PENDING_APPROVAL");
    const targetId = targetRes.body.data.id as string;

    const selfApp = await request(app)
      .post(`/api/v1/targets/${targetId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ decision: "ACTIVE" });
    assert.equal(selfApp.status, 403);

    const saApp = await request(app)
      .post(`/api/v1/targets/${targetId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ decision: "ACTIVE", approvalNote: "Approved target" });
    assert.equal(saApp.status, 200);
    assert.equal(saApp.body.data.status, "ACTIVE");

    // Sales Exec creates high-discount quote (15% > 5% threshold) -> PENDING_APPROVAL
    const qRes = await request(app)
      .post("/api/v1/quotations")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        customerId,
        warehouseId,
        validUntil: nextMonth,
        deliveryTimeline: "Within 10 business days",
        lines: [
          {
            productId,
            productVariantId: variantId,
            quantity: 5,
            unitPrice: 1500,
            discountPercentage: 15,
            taxRate: 5,
          },
        ],
      });
    assert.equal(qRes.status, 201);
    assert.equal(qRes.body.data.status, "PENDING_APPROVAL");
    assert.equal(qRes.body.data.deliveryTimeline, "Within 10 business days");
    const quotationId = qRes.body.data.id as string;

    // Stock still 20 after quotation
    const balBefore = await prisma.stockBalance.findFirstOrThrow({
      where: { tenantId: tenantAId, productVariantId: variantId },
    });
    assert.equal(Number(balBefore.availableQuantity), 20);

    // Sales Manager approves quote
    const qApprove = await request(app)
      .post(`/api/v1/quotations/${quotationId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ decision: "ACCEPTED", remarks: "Volume discount ok" });
    assert.equal(qApprove.status, 200);
    assert.equal(qApprove.body.data.status, "ACCEPTED");

    // Convert to order with confirmImmediately: true -> reserves 5 units
    const convRes = await request(app)
      .post(`/api/v1/quotations/${quotationId}/convert-to-order`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ confirmImmediately: true, paymentTerms: "Net 15" });
    assert.equal(convRes.status, 201);
    assert.equal(convRes.body.data.status, "CONFIRMED");
    assert.equal(convRes.body.data.approvedByUserId, salesExecUserId);
    assert.ok(convRes.body.data.approvedAt);
    assert.equal(convRes.body.data.stockReservations.length, 1);
    const orderId = convRes.body.data.id as string;

    const balReserved = await prisma.stockBalance.findFirstOrThrow({
      where: { tenantId: tenantAId, productVariantId: variantId },
    });
    assert.equal(Number(balReserved.availableQuantity), 15);
    assert.equal(Number(balReserved.reservedQuantity), 5);

    // Target comparison picks up confirmed order revenue
    const compRes = await request(app)
      .get("/api/v1/targets/comparison")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(compRes.status, 200);
    assert.ok(compRes.body.data.summary.totalAchievedAmount > 0);

    // Over-reservation blocked (18 > 15 available)
    const overOrder = await request(app)
      .post("/api/v1/sales-orders")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        customerId,
        warehouseId,
        confirmImmediately: true,
        lines: [{ productVariantId: variantId, orderedQuantity: 18 }],
      });
    assert.equal(overOrder.status, 400);

    // Cancel order releases reservation back to 20
    const cancelRes = await request(app)
      .post(`/api/v1/sales-orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ reason: "Customer rescheduled" });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.status, "CANCELLED");

    const balReleased = await prisma.stockBalance.findFirstOrThrow({
      where: { tenantId: tenantAId, productVariantId: variantId },
    });
    assert.equal(Number(balReleased.availableQuantity), 20);
    assert.equal(Number(balReleased.reservedQuantity), 0);

    // RBAC checks for Dispatches & Invoices: blocked for Sales Exec, allowed for Sales Manager
    const seDisp = await request(app)
      .get("/api/v1/dispatches")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seDisp.status, 403);

    const seInv = await request(app)
      .get("/api/v1/invoices")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seInv.status, 403);

    const smDisp = await request(app)
      .get("/api/v1/dispatches")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smDisp.status, 200);

    const smInv = await request(app)
      .get("/api/v1/invoices")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smInv.status, 200);
  });

  it("Batch 3: Notifications, Reports & Analytics, CSV Export, Dashboard & Tenant Isolation", async () => {
    const notifList = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(notifList.status, 200);
    assert.ok(notifList.body.data.items.length >= 2);
    assert.ok(notifList.body.data.unreadCount >= 2);

    const firstId = notifList.body.data.items[0].id as string;
    const markOne = await request(app)
      .patch(`/api/v1/notifications/${firstId}/read`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(markOne.status, 200);
    assert.equal(markOne.body.data.isRead, true);

    const prefRes = await request(app)
      .put("/api/v1/notifications/preferences")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ lowStock: false });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.body.data.lowStock, false);

    // Reports & Analytics gated for Sales Executive, accessible to Sales Manager
    const seRep = await request(app)
      .get("/api/v1/reports/overview")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(seRep.status, 403);

    const smRep = await request(app)
      .get("/api/v1/reports/overview")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smRep.status, 200);
    assert.ok(smRep.body.data.kpis.totalVisits >= 1);

    const smAnalytics = await request(app)
      .get("/api/v1/reports/analytics")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(smAnalytics.status, 200);
    assert.ok(Array.isArray(smAnalytics.body.data.charts.quotationsByStatus));

    const csvExport = await request(app)
      .get("/api/v1/reports/export?dataset=field_visits")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(csvExport.status, 200);
    assert.match(csvExport.headers["content-type"], /text\/csv/);
    assert.match(csvExport.text, /Visit Code,Date,Employee/);

    const dash = await request(app)
      .get("/api/v1/dashboard")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(dash.status, 200);
    assert.equal(typeof dash.body.data.sections.notifications.unreadCount, "number");

    // Cross-tenant isolation check
    const crossList = await request(app)
      .get("/api/v1/quotations")
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(crossList.status, 200);
    assert.equal(crossList.body.data.items.length, 0);
  });

  it("Batch 4: Multi-stop Field Visits + Breaks, Sales Order Approval, Calendar linkedTaskId & SALES Notification", async () => {
    const visitDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);

    // 1. Multi-stop Field Visit with startLocationName + ordered stops + breaks
    const mvRes = await request(app)
      .post("/api/v1/visits")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        entityType: "CUSTOMER",
        customerId,
        employeeId: salesExecUserId,
        branchId,
        purpose: "Multi-stop wholesale showroom route",
        plannedDate: visitDate,
        plannedTime: "09:30",
        startLocationName: "Whitefield Dispatch Hub",
        stops: [
          {
            sequenceOrder: 1,
            locationName: "Indiranagar Showroom",
            taskTitle: "Deliver summer silk samples",
            customerId,
          },
          {
            sequenceOrder: 2,
            locationName: "Koramangala Boutique",
            taskTitle: "Collect reorder sheet",
          },
        ],
      });
    assert.equal(mvRes.status, 201);
    assert.equal(mvRes.body.data.startLocationName, "Whitefield Dispatch Hub");
    assert.equal(mvRes.body.data.stops.length, 2);
    assert.equal(mvRes.body.data.stops[0].status, "PENDING");
    const multiVisitId = mvRes.body.data.id as string;
    const stop1Id = mvRes.body.data.stops[0].id as string;

    const departRes = await request(app)
      .post(`/api/v1/visits/${multiVisitId}/stops/${stop1Id}/depart`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ lat: 12.9716, lng: 77.5946 });
    assert.equal(departRes.status, 200);
    assert.equal(departRes.body.data.status, "IN_PROGRESS");
    assert.equal(departRes.body.data.stops[0].status, "IN_TRANSIT");

    const breakStart = await request(app)
      .post(`/api/v1/visits/${multiVisitId}/breaks`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ label: "Lunch Break", lat: 12.975, lng: 77.61 });
    assert.equal(breakStart.status, 201);
    assert.equal(breakStart.body.data.breaks.length, 1);
    const breakId = breakStart.body.data.breaks[0].id as string;

    const breakEnd = await request(app)
      .post(`/api/v1/visits/${multiVisitId}/breaks/${breakId}/end`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(breakEnd.status, 200);
    assert.ok(breakEnd.body.data.breaks[0].endedAt);
    assert.equal(typeof breakEnd.body.data.breaks[0].durationMinutes, "number");

    const arriveRes = await request(app)
      .post(`/api/v1/visits/${multiVisitId}/stops/${stop1Id}/arrive`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ lat: 12.9784, lng: 77.6408 });
    assert.equal(arriveRes.status, 200);
    assert.equal(arriveRes.body.data.stops[0].status, "ARRIVED");
    assert.ok(arriveRes.body.data.stops[0].distanceKm > 0);

    const stopDoneRes = await request(app)
      .post(`/api/v1/visits/${multiVisitId}/stops/${stop1Id}/complete`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ outcome: "Samples Approved", remarks: "Order expected next week" });
    assert.equal(stopDoneRes.status, 200);
    assert.equal(stopDoneRes.body.data.stops[0].status, "COMPLETED");

    // 2. Sales Order PENDING_APPROVAL review & non-self-approval
    const draftOrderRes = await request(app)
      .post("/api/v1/sales-orders")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        customerId,
        warehouseId,
        confirmImmediately: false,
        lines: [{ productVariantId: variantId, orderedQuantity: 2 }],
      });
    assert.equal(draftOrderRes.status, 201);
    const pendingOrderId = draftOrderRes.body.data.id as string;
    await prisma.salesOrder.update({
      where: { id: pendingOrderId },
      data: { status: "PENDING_APPROVAL" },
    });

    const selfApprove = await request(app)
      .post(`/api/v1/sales-orders/${pendingOrderId}/review`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ decision: "APPROVED" });
    assert.notEqual(selfApprove.status, 200);

    const mgrApprove = await request(app)
      .post(`/api/v1/sales-orders/${pendingOrderId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ decision: "APPROVED", reason: "Credit verified" });
    assert.equal(mgrApprove.status, 200);
    assert.equal(mgrApprove.body.data.status, "CONFIRMED");
    assert.equal(mgrApprove.body.data.approvedByUserId, salesManagerUserId);
    assert.ok(mgrApprove.body.data.approvedAt);

    // 3. Calendar Meeting & Event with reminderMinutes + linkedTaskId
    const linkedTaskRes = await request(app)
      .post("/api/v1/tasks")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        title: "Prepare seasonal pricing deck",
        dueDate: visitDate,
        assigneeId: salesExecUserId,
        customerId,
      });
    assert.equal(linkedTaskRes.status, 201);
    const linkedTaskId = linkedTaskRes.body.data[0].id as string;

    const mtRes = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        kind: "MEETING",
        title: "Pricing Review Meeting",
        ownerUserId: salesExecUserId,
        customerId,
        startAt: `${visitDate}T11:00:00.000Z`,
        endAt: `${visitDate}T11:45:00.000Z`,
        reminderMinutes: 30,
        linkedTaskId,
      });
    assert.equal(mtRes.status, 201);

    const evRes = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        kind: "EVENT",
        title: "Follow-up Reminder Block",
        ownerUserId: salesExecUserId,
        customerId,
        startAt: `${visitDate}T14:00:00.000Z`,
        endAt: `${visitDate}T14:30:00.000Z`,
        reminderMinutes: 45,
        linkedTaskId,
      });
    assert.equal(evRes.status, 201);

    const calList = await request(app)
      .get(`/api/v1/calendar/events?startDate=${visitDate}&endDate=${visitDate}`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(calList.status, 200);
    const foundMeeting = calList.body.data.items.find(
      (e: { id: string }) => e.id === mtRes.body.data.id
    );
    const foundEvent = calList.body.data.items.find(
      (e: { id: string }) => e.id === evRes.body.data.id
    );
    assert.equal(foundMeeting.reminderMinutes, 30);
    assert.equal(foundMeeting.linkedTaskId, linkedTaskId);
    assert.equal(foundEvent.reminderMinutes, 45);
    assert.equal(foundEvent.linkedTaskId, linkedTaskId);

    // 4. Notifications SALES category
    await prisma.notification.create({
      data: {
        tenantId: tenantAId,
        userId: salesExecUserId,
        title: "Sales Order Approved",
        message: "Order approved by Sales Manager.",
        category: "SALES",
      },
    });
    const salesNotifRes = await request(app)
      .get("/api/v1/notifications?category=SALES")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(salesNotifRes.status, 200);
    assert.ok(
      salesNotifRes.body.data.items.some(
        (n: { category: string }) => n.category === "SALES"
      )
    );
  });

  it("Exposes Store Target to assigned Store Executive alongside individual target without leaking other stores", async () => {
    const storeA = await prisma.store.create({
      data: {
        tenantId: tenantAId,
        branchId,
        storeCode: `SA-${runSuffix}`,
        storeName: "Showroom Store A",
        status: "ACTIVE",
      },
    });
    const storeB = await prisma.store.create({
      data: {
        tenantId: tenantAId,
        branchId,
        storeCode: `SB-${runSuffix}`,
        storeName: "Showroom Store B",
        status: "ACTIVE",
      },
    });

    const storeExecEmail = `se-store-${runSuffix}@example.invalid`;
    const createSe = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Meera StoreExec",
        email: storeExecEmail,
        phone: "9888889911",
        password: TEST_PASS,
        branchId,
        storeId: storeA.id,
        authorizedStoreIds: [storeA.id],
        authorizedWorkingModes: ["IN_HOUSE"],
        defaultWorkingMode: "IN_HOUSE",
        roleCodes: ["STORE_EXECUTIVE"],
        dataScopes: [{ module: "*", scopeType: "OWN" }],
      });
    assert.equal(createSe.status, 201);
    const seUserId = createSe.body.data.id as string;

    const seLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: storeExecEmail,
      password: TEST_PASS,
    });
    assert.equal(seLogin.status, 200);
    const storeExecToken = seLogin.body.data.tokens.accessToken as string;

    // Admin allocates Store Target for Store A and Store B
    const tgtA = await request(app)
      .post("/api/v1/targets")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Store A Monthly",
        periodType: "MONTHLY",
        periodLabel: "2027-01",
        startDate: "2027-01-01",
        endDate: "2027-01-31",
        targetAmount: 500000,
        assignmentScopeType: "STORE",
        branchId,
        storeId: storeA.id,
      });
    assert.equal(tgtA.status, 201);

    const tgtB = await request(app)
      .post("/api/v1/targets")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Store B Monthly",
        periodType: "MONTHLY",
        periodLabel: "2027-01",
        startDate: "2027-01-01",
        endDate: "2027-01-31",
        targetAmount: 700000,
        assignmentScopeType: "STORE",
        branchId,
        storeId: storeB.id,
      });
    assert.equal(tgtB.status, 201);

    // Admin allocates individual target to Store Exec
    const empTgt = await request(app)
      .post("/api/v1/targets")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Meera Monthly Quota",
        periodType: "MONTHLY",
        periodLabel: "2027-01",
        startDate: "2027-01-01",
        endDate: "2027-01-31",
        targetAmount: 300000,
        assignmentScopeType: "EMPLOYEE",
        assignedUserId: seUserId,
        branchId,
        storeId: storeA.id,
      });
    assert.equal(empTgt.status, 201);

    const listRes = await request(app)
      .get("/api/v1/targets?pageSize=100")
      .set("Authorization", `Bearer ${storeExecToken}`);
    assert.equal(listRes.status, 200);
    const ids = listRes.body.data.items.map((i: { id: string }) => i.id);
    assert.ok(ids.includes(tgtA.body.data.id), "Store Exec should see assigned Store A target");
    assert.ok(ids.includes(empTgt.body.data.id), "Store Exec should see personal Employee target");
    assert.ok(!ids.includes(tgtB.body.data.id), "Store Exec must NOT see Store B target");
  });
});
