import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASS = `CrmAct!${runSuffix}9`;

describe("CRM & Activities — Calls, Follow-ups, Calendar, Tasks, Attendance, Visits & Leaves", () => {
  let tenantAId: string;
  let tenantBId: string;
  let branchId: string;

  let superAdminToken: string;
  let companyAdminToken: string;
  let salesManagerToken: string;
  let salesManagerUserId: string;
  let salesExecToken: string;
  let salesExecUserId: string;
  let employeeToken: string;
  let employeeUserId: string;
  let tenantBToken: string;

  let leadId: string;
  let customerId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `crm-act-a-${runSuffix}`,
          displayName: `CRM Act Alpha ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Super",
          lastName: "Owner",
          email: `csa-act-${runSuffix}@example.invalid`,
          phone: "0944441111",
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
          slug: `crm-act-b-${runSuffix}`,
          displayName: `CRM Act Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: `beta-act-${runSuffix}@example.invalid`,
          phone: "0944441112",
          password: TEST_PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    const brRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "HQ Hub", branchType: "Head Office" });
    assert.equal(brRes.status, 201);
    branchId = brRes.body.data.id;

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

    companyAdminToken = (
      await createAndLogin("Comp Admin", "ca-act", "0944441113", "COMPANY_ADMIN", "COMPANY")
    ).token;

    const sm = await createAndLogin(
      "Sales Mgr",
      "sm-act",
      "0944441114",
      "SALES_MANAGER",
      "BRANCH"
    );
    salesManagerToken = sm.token;
    salesManagerUserId = sm.userId;

    const se = await createAndLogin(
      "Sales Exec",
      "se-act",
      "0944441115",
      "SALES_EXECUTIVE",
      "OWN",
      salesManagerUserId
    );
    salesExecToken = se.token;
    salesExecUserId = se.userId;

    const seCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ locationStatus: "VERIFIED" });
    assert.equal(seCheckIn.status, 201);

    const emp = await createAndLogin(
      "Store Staff",
      "emp-act",
      "0944441116",
      "EMPLOYEE",
      "OWN",
      salesManagerUserId
    );
    employeeToken = emp.token;
    employeeUserId = emp.userId;

    const leadRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leadName: "Arjun Textiles Lead",
        companyName: "Arjun Fabrics",
        mobileNumber: "9555666777",
        leadSource: "Walk-in",
      });
    assert.equal(leadRes.status, 201);
    leadId = leadRes.body.data.id;

    const custRes = await request(app)
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        businessName: "Metro Apparel Mart",
        contactPerson: "Vikram Desai",
        phone: "9555666888",
        email: "vikram@metroapparel.in",
        assignedEmployeeId: salesExecUserId,
      });
    assert.equal(custRes.status, 201);
    customerId = custRes.body.data.id;
  });

  after(async () => {
    await prisma.callLog.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.crmFollowUp.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.leadNote.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.task.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.attendanceRecord.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.fieldVisit.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.leaveRequest.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.calendarEvent.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.meeting.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.reminder.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customerContact.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.customer.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: [tenantAId, tenantBId] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId] } } });
    await disconnectPrisma();
  });

  it("Logs Calls with strict 10-digit phone, creates Follow-ups & Reminders, and exposes Lead Notes & Timeline", async () => {
    const badPhoneCall = await request(app)
      .post("/api/v1/calls")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        targetType: "LEAD",
        leadId,
        phone: "+91 9555666777",
        outcome: "CONNECTED",
      });
    assert.equal(badPhoneCall.status, 422);

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const callRes = await request(app)
      .post("/api/v1/calls")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        targetType: "LEAD",
        leadId,
        phone: "9555666777",
        outcome: "Call Back Required",
        durationSeconds: 165,
        durationLabel: "02m 45s",
        remarks: "Asked to send catalog and call back tomorrow",
        followUpRequired: true,
        followUpDate: tomorrow,
        followUpTime: "11:00",
        reminderSet: true,
      });
    assert.equal(callRes.status, 201);
    const followUpId = callRes.body.data.linkedFollowUpId as string;
    assert.ok(followUpId);

    // Add Lead Note
    const noteRes = await request(app)
      .post(`/api/v1/leads/${leadId}/notes`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        title: "Fabric Preference",
        description: "Interested in 100% combed cotton polo bulk stock.",
      });
    assert.equal(noteRes.status, 201);

    // Check Lead Timeline
    const timelineRes = await request(app)
      .get(`/api/v1/leads/${leadId}/timeline`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(timelineRes.status, 200);
    assert.equal(timelineRes.body.data.notes.length, 1);
    assert.equal(timelineRes.body.data.calls.length, 1);
    assert.equal(timelineRes.body.data.followUps.length, 1);

    // Complete follow-up
    const completeFu = await request(app)
      .post(`/api/v1/follow-ups/${followUpId}/complete`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ completionNotes: "Sent revised wholesale quote." });
    assert.equal(completeFu.status, 200);
    assert.equal(completeFu.body.data.status, "COMPLETED");

    // EMPLOYEE lacks calls:read -> 403
    const empCallDenied = await request(app)
      .get("/api/v1/calls")
      .set("Authorization", `Bearer ${employeeToken}`);
    assert.equal(empCallDenied.status, 403);
  });

  it("Supports Unified Calendar (Meetings, Events, Custom Event Types, Reminders, Conflict Detection & Reschedule/Complete)", async () => {
    const dayStr = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    // Field Executive and default Company Admin cannot schedule calendar events
    const execScheduleDenied = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        kind: "MEETING",
        title: "Unauthorized Exec Schedule",
        startAt: `${dayStr}T09:00:00.000Z`,
        endAt: `${dayStr}T09:30:00.000Z`,
      });
    assert.equal(execScheduleDenied.status, 403);

    const adminDefaultDenied = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        kind: "MEETING",
        title: "Default Admin Schedule Denied",
        startAt: `${dayStr}T09:00:00.000Z`,
        endAt: `${dayStr}T09:30:00.000Z`,
      });
    assert.equal(adminDefaultDenied.status, 403);

    // Sales Manager adds a custom event type and schedules overlapping items for Field Executive
    const customTypeRes = await request(app)
      .post("/api/v1/calendar/event-types")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ name: "Garment Sample Trial" });
    assert.equal(customTypeRes.status, 201);
    assert.equal(customTypeRes.body.data.name, "Garment Sample Trial");

    const typesList = await request(app)
      .get("/api/v1/calendar/event-types")
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(typesList.status, 200);
    assert.ok(
      typesList.body.data.some((t: { name: string }) => t.name === "Garment Sample Trial")
    );

    const m1 = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        kind: "MEETING",
        title: "Metro Mart Line Sheet Review",
        meetingType: "IN_PERSON",
        ownerUserId: salesExecUserId,
        customerId,
        startAt: `${dayStr}T10:00:00.000Z`,
        endAt: `${dayStr}T11:00:00.000Z`,
        location: "Metro Apparel Mart Showroom",
        reminderMinutes: 15,
      });
    assert.equal(m1.status, 201);
    const meetingId = m1.body.data.id as string;

    const e2 = await request(app)
      .post("/api/v1/calendar/events")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        kind: "EVENT",
        eventType: "OTHER",
        customEventType: "Garment Sample Trial",
        ownerUserId: salesExecUserId,
        title: "Internal Pricing Prep",
        startAt: `${dayStr}T10:30:00.000Z`,
        endAt: `${dayStr}T11:30:00.000Z`,
      });
    assert.equal(e2.status, 201);

    const calFeed = await request(app)
      .get(`/api/v1/calendar/events?startDate=${dayStr}&endDate=${dayStr}&scope=my`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(calFeed.status, 200);
    assert.ok(calFeed.body.data.items.length >= 2);
    assert.ok(calFeed.body.data.summary.conflicts >= 2);
    assert.ok(
      calFeed.body.data.items.some(
        (ev: { eventType: string }) => ev.eventType === "Garment Sample Trial"
      )
    );

    // Reschedule meeting to clear conflict
    const resched = await request(app)
      .post(`/api/v1/calendar/events/MEETING/${meetingId}/reschedule`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        startAt: `${dayStr}T15:00:00.000Z`,
        endAt: `${dayStr}T16:00:00.000Z`,
        reason: "Customer asked for afternoon slot",
      });
    assert.equal(resched.status, 200);
    assert.equal(resched.body.data.status, "RESCHEDULED");

    // Cross-tenant isolation on calendar event
    const crossTenant = await request(app)
      .post(`/api/v1/calendar/events/MEETING/${meetingId}/complete`)
      .set("Authorization", `Bearer ${tenantBToken}`)
      .send({ outcome: "Hijack attempt" });
    assert.equal(crossTenant.status, 404);
  });

  it("Manages Multi-Assignee Tasks, Workload, Daily Reports & Self-Review Rule", async () => {
    const dueStr = "2026-12-28";

    // Sales Manager assigns a task to both Sales Exec and Store Employee (without Teams table)
    const createRes = await request(app)
      .post("/api/v1/tasks")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        title: "Verify Winter Collection Display",
        description: "Audit storefront displays and stock tags.",
        priority: "HIGH",
        dueDate: dueStr,
        dueTime: "17:00",
        assigneeIds: [salesExecUserId, employeeUserId],
        customerId,
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.length, 2);
    const execTaskId = createRes.body.data[0].id as string;

    // Self-assign a task as Sales Manager to test self-review block
    const mgrSelfTask = await request(app)
      .post("/api/v1/tasks")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        title: "Manager Weekly Forecast",
        priority: "MEDIUM",
        dueDate: dueStr,
        assigneeIds: [salesManagerUserId],
      });
    assert.equal(mgrSelfTask.status, 201);
    const mgrTaskId = mgrSelfTask.body.data[0].id as string;

    // Calendar shows assigned tasks with priority, and Sales Executive stays locked to My schedule
    const execCalTasks = await request(app)
      .get(`/api/v1/calendar/events?startDate=${dueStr}&endDate=${dueStr}&scope=company`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(execCalTasks.status, 200);
    const execTaskEvents = execCalTasks.body.data.items.filter(
      (ev: { source: string }) => ev.source === "TASK"
    );
    assert.equal(execTaskEvents.length, 1);
    assert.equal(execTaskEvents[0].id, execTaskId);
    assert.equal(execTaskEvents[0].priority, "HIGH");
    assert.equal(execTaskEvents[0].employeeId, salesExecUserId);

    const mgrCalTasks = await request(app)
      .get(`/api/v1/calendar/events?startDate=${dueStr}&endDate=${dueStr}&scope=company`)
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(mgrCalTasks.status, 200);
    const mgrTaskEvents = mgrCalTasks.body.data.items.filter(
      (ev: { source: string }) => ev.source === "TASK"
    );
    assert.equal(mgrTaskEvents.length, 3);

    // Sales Exec completes own task
    const progRes = await request(app)
      .patch(`/api/v1/tasks/${execTaskId}/progress`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        status: "COMPLETED",
        progressNote: "Completed storefront check",
        completionRemarks: "All tags verified",
      });
    assert.equal(progRes.status, 200);
    assert.equal(progRes.body.data.status, "COMPLETED");

    // Sales Manager completes own task, then tries to self-verify -> 403
    await request(app)
      .patch(`/api/v1/tasks/${mgrTaskId}/progress`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ status: "COMPLETED" });

    const selfVerify = await request(app)
      .post(`/api/v1/tasks/${mgrTaskId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ reviewStatus: "VERIFIED" });
    assert.equal(selfVerify.status, 403);

    // Company Super Admin CAN verify any task (including Manager's) -> 200
    const superVerify = await request(app)
      .post(`/api/v1/tasks/${mgrTaskId}/review`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ reviewStatus: "VERIFIED", remarks: "Approved" });
    assert.equal(superVerify.status, 200);
    assert.equal(superVerify.body.data.reviewStatus, "VERIFIED");

    // Sales Manager CAN verify Sales Exec's task -> 200
    const mgrVerifyExec = await request(app)
      .post(`/api/v1/tasks/${execTaskId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ reviewStatus: "VERIFIED" });
    assert.equal(mgrVerifyExec.status, 200);

    // Workload & Daily Report endpoints
    const workload = await request(app)
      .get("/api/v1/tasks/workload")
      .set("Authorization", `Bearer ${salesManagerToken}`);
    assert.equal(workload.status, 200);
    assert.ok(workload.body.data.length >= 2);
  });

  it("Manages Field Visits lifecycle (Schedule -> Start -> Complete + Follow-up) & Attendance Self-Approval Rule", async () => {
    const visitDate = "2026-12-23";
    const visitRes = await request(app)
      .post("/api/v1/visits")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        entityType: "CUSTOMER",
        customerId,
        purpose: "Order Follow-up",
        plannedDate: visitDate,
        plannedTime: "14:00",
        instructions: "Bring winter catalog",
      });
    assert.equal(visitRes.status, 201);
    const visitId = visitRes.body.data.id as string;
    assert.ok(visitRes.body.data.visitCode.startsWith("VST-"));

    const startRes = await request(app)
      .post(`/api/v1/visits/${visitId}/start`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        lat: 12.9716,
        lng: 77.5946,
        locationStatus: "VERIFIED",
        autoCheckInAttendance: true,
      });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.body.data.status, "IN_PROGRESS");

    const nextFuDate = "2026-12-30";
    const compRes = await request(app)
      .post(`/api/v1/visits/${visitId}/complete`)
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        outcome: "Order Discussed",
        remarks: "Buyer confirmed 200 units pending pricing approval",
        lat: 12.972,
        lng: 77.595,
        followUpRequired: true,
        nextFollowUpDate: nextFuDate,
      });
    assert.equal(compRes.status, 200);
    assert.equal(compRes.body.data.status, "COMPLETED");

    // Attendance check-in + correction request + self-approval block
    const attDate = new Date().toISOString().slice(0, 10);
    const smCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ date: attDate, locationStatus: "OFFICE_TERMINAL" });
    assert.equal(smCheckIn.status, 201);
    const smAttId = smCheckIn.body.data.id as string;

    const corrReq = await request(app)
      .post(`/api/v1/attendance/${smAttId}/correction`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        requestedCheckOutAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        reason: "Forgot to check out after client call",
      });
    assert.equal(corrReq.status, 200);
    assert.equal(corrReq.body.data.correctionStatus, "PENDING");

    // Sales Manager cannot approve own correction -> 403
    const selfApproveAtt = await request(app)
      .post(`/api/v1/attendance/${smAttId}/correction/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ decision: "APPROVED" });
    assert.equal(selfApproveAtt.status, 403);

    // Company Admin approves -> 200
    const adminApproveAtt = await request(app)
      .post(`/api/v1/attendance/${smAttId}/correction/review`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ decision: "APPROVED", remarks: "Verified shift" });
    assert.equal(adminApproveAtt.status, 200);
    assert.equal(adminApproveAtt.body.data.correctionStatus, "APPROVED");
    assert.equal(adminApproveAtt.body.data.status, "CHECKED_OUT");
  });

  it("Manages Leave Requests, Task Conflict Resolution on Approval & Check-in Block during Approved Leave", async () => {
    const leaveDate = "2026-12-29";

    // Assign a task to Sales Exec on leaveDate so conflict detection triggers
    const taskRes = await request(app)
      .post("/api/v1/tasks")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        title: "Year-End Sample Dispatch",
        priority: "HIGH",
        dueDate: leaveDate,
        assigneeIds: [salesExecUserId],
      });
    assert.equal(taskRes.status, 201);
    const conflictTaskId = taskRes.body.data[0].id as string;

    // Sales Exec submits leave request on leaveDate
    const leaveReq = await request(app)
      .post("/api/v1/leaves")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leaveType: "CASUAL",
        dayMode: "FULL_DAY",
        fromDate: leaveDate,
        toDate: leaveDate,
        reason: "Family function",
      });
    assert.equal(leaveReq.status, 201);
    const leaveId = leaveReq.body.data.id as string;
    assert.equal(leaveReq.body.data.conflictingTasks.length, 1);
    assert.equal(leaveReq.body.data.conflictingTasks[0].id, conflictTaskId);

    // Overlapping leave request rejected -> 409
    const overlapReq = await request(app)
      .post("/api/v1/leaves")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({
        leaveType: "SICK",
        dayMode: "FULL_DAY",
        fromDate: leaveDate,
        toDate: leaveDate,
        reason: "Duplicate date",
      });
    assert.equal(overlapReq.status, 409);

    // Sales Manager submits own leave and tries self-approval -> 403
    const smLeave = await request(app)
      .post("/api/v1/leaves")
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        leaveType: "EARNED",
        dayMode: "FULL_DAY",
        fromDate: "2026-12-31",
        toDate: "2026-12-31",
        reason: "Personal leave",
      });
    assert.equal(smLeave.status, 201);

    const smSelfApprove = await request(app)
      .post(`/api/v1/leaves/${smLeave.body.data.id}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({ decision: "APPROVED" });
    assert.equal(smSelfApprove.status, 403);

    // Sales Manager approves Sales Exec's leave and atomically reschedules the conflicting task
    const mgrApprove = await request(app)
      .post(`/api/v1/leaves/${leaveId}/review`)
      .set("Authorization", `Bearer ${salesManagerToken}`)
      .send({
        decision: "APPROVED",
        reviewRemarks: "Approved; task moved to Jan 2",
        taskAdjustments: [
          {
            taskId: conflictTaskId,
            action: "reschedule",
            newDueDate: "2027-01-02",
          },
        ],
      });
    assert.equal(mgrApprove.status, 200);
    assert.equal(mgrApprove.body.data.status, "APPROVED");

    const updatedTask = await prisma.task.findUniqueOrThrow({ where: { id: conflictTaskId } });
    assert.equal(updatedTask.dueDate.toISOString().slice(0, 10), "2027-01-02");

    // Sales Exec cannot check in for attendance on approved full-day leave date -> 409
    const blockedCheckIn = await request(app)
      .post("/api/v1/attendance/check-in")
      .set("Authorization", `Bearer ${salesExecToken}`)
      .send({ date: leaveDate, locationStatus: "VERIFIED" });
    assert.equal(blockedCheckIn.status, 409);
  });
});
