import type { Prisma } from "../../generated/prisma/client.js";
import type {
  CalendarEventStatus,
  CalendarEventType,
  CalendarVisibility,
  MeetingStatus,
  MeetingType,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  getDirectReportUserIds,
  getTodayIsoDateUtc,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
  validateOptionalTenantBranch,
} from "../crm/crmShared.js";

export interface ListCalendarEventsFilters {
  startDate: string;
  endDate: string;
  scope?: "my" | "direct_reports" | "company";
  eventType?: string;
}

export interface CreateCalendarItemInput {
  kind?: "MEETING" | "EVENT" | "FOLLOW_UP" | "CALL_BACK" | "FIELD_VISIT" | "TASK";
  title: string;
  description?: string | null;
  meetingType?: MeetingType;
  eventType?: CalendarEventType;
  customEventType?: string | null;
  visibility?: CalendarVisibility;
  ownerUserId?: string;
  customerId?: string | null;
  leadId?: string | null;
  branchId?: string | null;
  startAt: string;
  endAt: string;
  timezone?: string;
  location?: string | null;
  agenda?: string | null;
  attendeeUserIds?: string[];
  reminderMinutes?: number | null;
  linkedTaskId?: string | null;
}

function buildMeetingDates(startAtIso: string, endAtIso: string) {
  const startAt = new Date(startAtIso);
  const endAt = new Date(endAtIso);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new BadRequestError("Invalid startAt or endAt timestamp");
  }
  if (endAt <= startAt) {
    throw new BadRequestError("endAt must be later than startAt");
  }
  return { startAt, endAt };
}

const EXECUTIVE_ONLY_ROLE_CODES = new Set([
  "SALES_EXECUTIVE",
  "FIELD_EXECUTIVE",
  "STORE_EXECUTIVE",
  "STORE_SALES_EXECUTIVE",
  "EMPLOYEE",
]);

function isExecutiveOnlyActor(actor: TenantRequestContext): boolean {
  return (
    actor.roleCodes.length > 0 &&
    actor.roleCodes.every((code) => EXECUTIVE_ONLY_ROLE_CODES.has(code))
  );
}

async function resolveScopeOwnerIds(
  actor: TenantRequestContext,
  requestedScope?: "my" | "direct_reports" | "company"
): Promise<{ allTenant: boolean; ownerIds: string[]; branchIds?: string[] }> {
  // Executive roles (Field / Store Executive) are strictly locked to their own schedule ("My schedule").
  if (isExecutiveOnlyActor(actor)) {
    return { allTenant: false, ownerIds: [actor.userId] };
  }

  const access = await resolveModuleScopeAccess(actor, "calendar", ["crm"]);

  if (requestedScope === "my") {
    return { allTenant: false, ownerIds: [actor.userId] };
  }

  if (requestedScope === "direct_reports") {
    const directIds = await getDirectReportUserIds(actor.tenantId, actor.userId);
    return { allTenant: false, ownerIds: [actor.userId, ...directIds] };
  }

  if (requestedScope === "company") {
    return { allTenant: true, ownerIds: [] };
  }

  if (access.level === "COMPANY") {
    return { allTenant: true, ownerIds: [] };
  }
  if (access.level === "BRANCH") {
    return { allTenant: false, ownerIds: [actor.userId], branchIds: access.branchIds };
  }
  if (access.level === "DIRECT_REPORTS") {
    return { allTenant: false, ownerIds: access.userIds };
  }
  return { allTenant: false, ownerIds: [actor.userId] };
}

export async function listUnifiedCalendarEvents(
  actor: TenantRequestContext,
  filters: ListCalendarEventsFilters
) {
  const { tenantId } = actor;
  const startDate = parseIsoDateOnly(filters.startDate, "startDate");
  const endDate = parseIsoDateOnly(filters.endDate, "endDate");
  if (endDate < startDate) {
    throw new BadRequestError("endDate must be on or after startDate");
  }
  const rangeStartTs = new Date(`${filters.startDate}T00:00:00.000Z`);
  const rangeEndTs = new Date(`${filters.endDate}T23:59:59.999Z`);

  const scopeInfo = await resolveScopeOwnerIds(actor, filters.scope);

  const ownerFilter = (field: string, branchField: string | null) => {
    if (scopeInfo.allTenant) return {};
    if (scopeInfo.branchIds && branchField) {
      return {
        OR: [
          { [branchField]: { in: scopeInfo.branchIds } },
          { [field]: { in: scopeInfo.ownerIds } },
        ],
      };
    }
    return { [field]: { in: scopeInfo.ownerIds } };
  };

  const [meetings, calendarEvents, followUps, tasks, visits, leaves] = await Promise.all([
    prisma.meeting.findMany({
      where: {
        tenantId,
        startAt: { gte: rangeStartTs, lte: rangeEndTs },
        ...(ownerFilter("ownerUserId", "branchId") as Prisma.MeetingWhereInput),
      },
      include: {
        ownerUser: { select: { id: true, firstName: true, lastName: true } },
        customer: { select: { id: true, businessName: true } },
        lead: { select: { id: true, leadName: true } },
        attendees: {
          include: { user: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    }),
    prisma.calendarEvent.findMany({
      where: {
        tenantId,
        startAt: { gte: rangeStartTs, lte: rangeEndTs },
        ...(scopeInfo.allTenant
          ? {}
          : {
              OR: [
                ...(ownerFilter("ownerUserId", "branchId") ? [ownerFilter("ownerUserId", "branchId") as Prisma.CalendarEventWhereInput] : []),
                { visibility: "COMPANY" },
                { attendees: { some: { userId: actor.userId } } },
              ],
            }),
      },
      include: {
        ownerUser: { select: { id: true, firstName: true, lastName: true } },
        customer: { select: { id: true, businessName: true } },
        lead: { select: { id: true, leadName: true } },
        attendees: {
          include: { user: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    }),
    prisma.crmFollowUp.findMany({
      where: {
        tenantId,
        dueDate: { gte: startDate, lte: endDate },
        ...(ownerFilter("assignedEmployeeId", "branchId") as Prisma.CrmFollowUpWhereInput),
      },
      include: {
        assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
        customer: { select: { id: true, businessName: true } },
        lead: { select: { id: true, leadName: true } },
      },
    }),
    prisma.task.findMany({
      where: {
        tenantId,
        dueDate: { gte: startDate, lte: endDate },
        ...(actor.permissions.has("tasks:read")
          ? (ownerFilter("assigneeId", "branchId") as Prisma.TaskWhereInput)
          : { assigneeId: actor.userId }),
      },
      include: {
        assignee: { select: { id: true, firstName: true, lastName: true } },
        customer: { select: { id: true, businessName: true } },
        lead: { select: { id: true, leadName: true } },
      },
    }),
    actor.permissions.has("visits:read")
      ? prisma.fieldVisit.findMany({
          where: {
            tenantId,
            plannedDate: { gte: startDate, lte: endDate },
            ...(ownerFilter("employeeId", "branchId") as Prisma.FieldVisitWhereInput),
          },
          include: {
            employee: { select: { id: true, firstName: true, lastName: true } },
            customer: { select: { id: true, businessName: true } },
            lead: { select: { id: true, leadName: true } },
          },
        })
      : [],
    prisma.leaveRequest.findMany({
      where: {
        tenantId,
        status: "APPROVED",
        fromDate: { lte: endDate },
        toDate: { gte: startDate },
        ...(ownerFilter("employeeId", "branchId") as Prisma.LeaveRequestWhereInput),
      },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
  ]);

  const todayIso = getTodayIsoDateUtc();

  type UnifiedEvent = {
    id: string;
    source: "MEETING" | "CALENDAR_EVENT" | "FOLLOW_UP" | "TASK" | "FIELD_VISIT" | "LEAVE";
    eventType: string;
    title: string;
    description: string | null;
    date: string;
    startAt: string;
    endAt: string;
    employeeId: string;
    employeeName: string;
    customerId: string | null;
    customerName: string | null;
    leadId: string | null;
    leadName: string | null;
    location: string | null;
    status: string;
    priority: "HIGH" | "MEDIUM" | "LOW" | null;
    outcome: string | null;
    reminderMinutes: number | null;
    linkedTaskId: string | null;
    hasConflict: boolean;
    conflictWith: string[];
  };

  const events: UnifiedEvent[] = [];

  for (const m of meetings) {
    events.push({
      id: m.id,
      source: "MEETING",
      eventType: m.meetingType === "IN_PERSON" ? "Customer meeting" : "Sales appointment",
      title: m.title,
      description: m.agenda || m.description,
      date: toIsoDateString(m.startAt),
      startAt: m.startAt.toISOString(),
      endAt: m.endAt.toISOString(),
      employeeId: m.ownerUserId,
      employeeName: `${m.ownerUser.firstName} ${m.ownerUser.lastName}`.trim(),
      customerId: m.customerId,
      customerName: m.customer?.businessName ?? null,
      leadId: m.leadId,
      leadName: m.lead?.leadName ?? null,
      location: m.location,
      status: m.status,
      priority: null,
      outcome: m.outcome,
      reminderMinutes: m.reminderMinutes,
      linkedTaskId: m.linkedTaskId,
      hasConflict: false,
      conflictWith: [],
    });
  }

  for (const ce of calendarEvents) {
    events.push({
      id: ce.id,
      source: "CALENDAR_EVENT",
      eventType: ce.customEventType?.trim() || ce.eventType,
      title: ce.title,
      description: ce.description,
      date: toIsoDateString(ce.startAt),
      startAt: ce.startAt.toISOString(),
      endAt: ce.endAt.toISOString(),
      employeeId: ce.ownerUserId,
      employeeName: `${ce.ownerUser.firstName} ${ce.ownerUser.lastName}`.trim(),
      customerId: ce.customerId,
      customerName: ce.customer?.businessName ?? null,
      leadId: ce.leadId,
      leadName: ce.lead?.leadName ?? null,
      location: ce.location,
      status: ce.status,
      priority: null,
      outcome: ce.outcome,
      reminderMinutes: ce.reminderMinutes,
      linkedTaskId: ce.linkedTaskId,
      hasConflict: false,
      conflictWith: [],
    });
  }

  for (const fu of followUps) {
    const dueIso = toIsoDateString(fu.dueDate);
    const time = fu.dueTime && /^\d{2}:\d{2}$/.test(fu.dueTime) ? fu.dueTime : "11:00";
    const startTs = new Date(`${dueIso}T${time}:00.000Z`);
    const endTs = new Date(startTs.getTime() + 30 * 60 * 1000);
    events.push({
      id: fu.id,
      source: "FOLLOW_UP",
      eventType: "Follow-up",
      title: fu.title,
      description: fu.description,
      date: dueIso,
      startAt: startTs.toISOString(),
      endAt: endTs.toISOString(),
      employeeId: fu.assignedEmployeeId,
      employeeName: `${fu.assignedEmployee.firstName} ${fu.assignedEmployee.lastName}`.trim(),
      customerId: fu.customerId,
      customerName: fu.customer?.businessName ?? null,
      leadId: fu.leadId,
      leadName: fu.lead?.leadName ?? null,
      location: null,
      status:
        fu.status === "PENDING" && dueIso < todayIso ? "OVERDUE" : fu.status,
      priority: null,
      outcome: fu.completionNotes,
      reminderMinutes: null,
      linkedTaskId: null,
      hasConflict: false,
      conflictWith: [],
    });
  }

  const seenCalendarTaskSignatures = new Set<string>();
  for (const t of tasks) {
    const dueIso = toIsoDateString(t.dueDate);
    const time = t.dueTime && /^\d{2}:\d{2}$/.test(t.dueTime) ? t.dueTime : "17:00";
    const taskSig = [
      t.title.trim().toLowerCase(),
      t.assigneeId,
      dueIso,
      time,
      t.priority,
      t.status,
      t.customerId ?? "",
    ].join("|");
    if (seenCalendarTaskSignatures.has(taskSig)) continue;
    seenCalendarTaskSignatures.add(taskSig);

    const startTs = new Date(`${dueIso}T${time}:00.000Z`);
    const durMins = Math.max(15, t.expectedMinutes ?? 30);
    const endTs = new Date(startTs.getTime() + durMins * 60 * 1000);
    events.push({
      id: t.id,
      source: "TASK",
      eventType: "Task deadline",
      title: t.title,
      description: t.description,
      date: dueIso,
      startAt: startTs.toISOString(),
      endAt: endTs.toISOString(),
      employeeId: t.assigneeId,
      employeeName: `${t.assignee.firstName} ${t.assignee.lastName}`.trim(),
      customerId: t.customerId,
      customerName: t.customer?.businessName ?? null,
      leadId: t.leadId,
      leadName: t.lead?.leadName ?? null,
      location: null,
      status:
        t.status !== "COMPLETED" && dueIso < todayIso ? "OVERDUE" : t.status,
      priority: t.priority,
      outcome: t.completionRemarks,
      reminderMinutes: t.reminderSet ? 15 : null,
      linkedTaskId: t.id,
      hasConflict: false,
      conflictWith: [],
    });
  }

  for (const v of visits) {
    const dIso = toIsoDateString(v.plannedDate);
    const time = /^\d{2}:\d{2}$/.test(v.plannedTime) ? v.plannedTime : "10:00";
    const startTs = new Date(`${dIso}T${time}:00.000Z`);
    const endTs = new Date(startTs.getTime() + 60 * 60 * 1000);
    events.push({
      id: v.id,
      source: "FIELD_VISIT",
      eventType: "Field visit",
      title: `${v.purpose} (${v.visitCode})`,
      description: v.remarks,
      date: dIso,
      startAt: startTs.toISOString(),
      endAt: endTs.toISOString(),
      employeeId: v.employeeId,
      employeeName: `${v.employee.firstName} ${v.employee.lastName}`.trim(),
      customerId: v.customerId,
      customerName: v.customer?.businessName ?? null,
      leadId: v.leadId,
      leadName: v.lead?.leadName ?? null,
      location: null,
      status: v.status === "PLANNED" && dIso < todayIso ? "MISSED" : v.status,
      priority: null,
      outcome: v.outcome,
      reminderMinutes: null,
      linkedTaskId: v.linkedTaskId ?? null,
      hasConflict: false,
      conflictWith: [],
    });
  }

  for (const l of leaves) {
    const fIso = toIsoDateString(l.fromDate);
    const tIso = toIsoDateString(l.toDate);
    events.push({
      id: l.id,
      source: "LEAVE",
      eventType: "On Leave",
      title: `On Leave (${l.leaveType})`,
      description: l.reason,
      date: fIso,
      startAt: new Date(`${fIso}T00:00:00.000Z`).toISOString(),
      endAt: new Date(`${tIso}T23:59:59.000Z`).toISOString(),
      employeeId: l.employeeId,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      customerId: null,
      customerName: null,
      leadId: null,
      leadName: null,
      location: null,
      status: l.status,
      priority: null,
      outcome: null,
      reminderMinutes: null,
      linkedTaskId: null,
      hasConflict: false,
      conflictWith: [],
    });
  }

  // Compute time-overlap conflicts per employee (ignoring cancelled/completed items)
  const activeTimed = events.filter(
    (e) => e.source !== "LEAVE" && e.status !== "CANCELLED" && e.status !== "COMPLETED"
  );
  for (let i = 0; i < activeTimed.length; i += 1) {
    const a = activeTimed[i];
    const aStart = new Date(a.startAt).getTime();
    const aEnd = new Date(a.endAt).getTime();
    for (let j = i + 1; j < activeTimed.length; j += 1) {
      const b = activeTimed[j];
      if (a.employeeId !== b.employeeId) continue;
      const bStart = new Date(b.startAt).getTime();
      const bEnd = new Date(b.endAt).getTime();
      if (aStart < bEnd && bStart < aEnd) {
        a.hasConflict = true;
        b.hasConflict = true;
        a.conflictWith.push(b.title);
        b.conflictWith.push(a.title);
      }
    }
  }

  const filtered = filters.eventType && filters.eventType !== "all"
    ? events.filter((e) => e.eventType.toLowerCase() === filters.eventType!.toLowerCase())
    : events;

  filtered.sort((a, b) => a.startAt.localeCompare(b.startAt));

  return {
    items: filtered,
    summary: {
      total: filtered.length,
      conflicts: filtered.filter((e) => e.hasConflict).length,
    },
  };
}

export async function createCalendarItem(
  actor: TenantRequestContext,
  input: CreateCalendarItemInput
) {
  const { tenantId } = actor;
  const { startAt, endAt } = buildMeetingDates(input.startAt, input.endAt);
  const ownerUserId = input.ownerUserId ?? actor.userId;
  const owner = await validateActiveTenantUser(tenantId, ownerUserId, "Owner");

  if (input.customerId) {
    const c = await prisma.customer.findUnique({
      where: { tenantId_id: { tenantId, id: input.customerId } },
      select: { id: true },
    });
    if (!c) throw new BadRequestError("Referenced customer does not belong to this tenant");
  }
  if (input.leadId) {
    const l = await prisma.lead.findUnique({
      where: { tenantId_id: { tenantId, id: input.leadId } },
      select: { id: true },
    });
    if (!l) throw new BadRequestError("Referenced lead does not belong to this tenant");
  }
  if (input.linkedTaskId) {
    const task = await prisma.task.findUnique({
      where: { tenantId_id: { tenantId, id: input.linkedTaskId } },
      select: { id: true },
    });
    if (!task) throw new BadRequestError("Referenced task does not belong to this tenant");
  }
  const branchId = input.branchId !== undefined ? input.branchId : owner.branchId;
  await validateOptionalTenantBranch(tenantId, branchId);

  const attendeeIds = Array.from(new Set(input.attendeeUserIds ?? []));
  for (const uid of attendeeIds) {
    await validateActiveTenantUser(tenantId, uid, "Attendee");
  }

  const kind = input.kind ?? (input.meetingType ? "MEETING" : "EVENT");

  if (kind === "MEETING") {
    const meeting = await prisma.$transaction(async (tx) => {
      const m = await tx.meeting.create({
        data: {
          tenantId,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          customerId: input.customerId ?? null,
          leadId: input.leadId ?? null,
          branchId: branchId ?? null,
          ownerUserId,
          meetingType: input.meetingType ?? "IN_PERSON",
          startAt,
          endAt,
          timezone: input.timezone ?? "UTC",
          location: input.location?.trim() || null,
          agenda: input.agenda?.trim() || null,
          status: "SCHEDULED",
          reminderMinutes: input.reminderMinutes ?? 15,
          linkedTaskId: input.linkedTaskId ?? null,
          createdByUserId: actor.userId,
          ...(attendeeIds.length > 0
            ? {
                attendees: {
                  create: attendeeIds.map((userId) => ({
                    tenant: { connect: { id: tenantId } },
                    user: { connect: { tenantId_id: { tenantId, id: userId } } },
                    attendanceStatus: "PENDING",
                  })),
                },
              }
            : {}),
        },
        include: {
          ownerUser: { select: { id: true, firstName: true, lastName: true } },
          attendees: true,
        },
      });

      if (input.reminderMinutes && input.reminderMinutes > 0) {
        const remindAt = new Date(startAt.getTime() - input.reminderMinutes * 60 * 1000);
        await tx.reminder.create({
          data: {
            tenantId,
            userId: ownerUserId,
            title: input.title.trim(),
            description: input.agenda?.trim() || input.description?.trim() || null,
            relatedEntityType: "MEETING",
            relatedEntityId: m.id,
            scheduledAt: remindAt,
            status: "PENDING",
          },
        });
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "MEETING_SCHEDULED",
          module: "calendar",
          entityType: "Meeting",
          entityId: m.id,
          newValues: {
            title: m.title,
            startAt: m.startAt,
            endAt: m.endAt,
            ownerUserId,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      return m;
    });

    return { source: "MEETING" as const, ...meeting };
  }

  // Create CalendarEvent (or if kind === FIELD_VISIT / TASK create CalendarEvent + optional reminder)
  const customEventType = input.customEventType?.trim() || null;
  const eventType: CalendarEventType =
    input.eventType ??
    (customEventType
      ? "OTHER"
      : kind === "FOLLOW_UP"
      ? "FOLLOW_UP"
      : kind === "CALL_BACK"
      ? "CALL_BACK"
      : kind === "FIELD_VISIT"
      ? "FIELD_VISIT"
      : kind === "TASK"
      ? "TASK"
      : "PERSONAL");

  const ce = await prisma.$transaction(async (tx) => {
    if (customEventType) {
      const existingType = await tx.calendarEventTypeOption.findFirst({
        where: {
          tenantId,
          name: { equals: customEventType, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (!existingType) {
        await tx.calendarEventTypeOption.create({
          data: {
            tenantId,
            name: customEventType,
            createdByUserId: actor.userId,
          },
        });
      }
    }

    let sourceType: string | null = null;
    let sourceId: string | null = null;

    if (kind === "FIELD_VISIT") {
      if (!input.customerId && !input.leadId) {
        throw new BadRequestError("customerId or leadId is required for a Field visit");
      }
      const visitCode = await nextTenantDocumentSequence(tx, tenantId, "FIELD_VISIT", "VST-");
      const fv = await tx.fieldVisit.create({
        data: {
          tenantId,
          visitCode,
          entityType: input.leadId && !input.customerId ? "LEAD" : "CUSTOMER",
          customerId: input.customerId ?? null,
          leadId: input.leadId ?? null,
          employeeId: ownerUserId,
          branchId: branchId ?? null,
          purpose: input.title.trim(),
          remarks: input.description?.trim() || null,
          plannedDate: parseIsoDateOnly(toIsoDateString(startAt), "plannedDate"),
          plannedTime: startAt.toISOString().slice(11, 16),
          status: "PLANNED",
          createdByUserId: actor.userId,
        },
        select: { id: true },
      });
      sourceType = "FIELD_VISIT";
      sourceId = fv.id;
    }

    const createdEvent = await tx.calendarEvent.create({
      data: {
        tenantId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        eventType,
        customEventType,
        visibility: input.visibility ?? "PRIVATE",
        ownerUserId,
        customerId: input.customerId ?? null,
        leadId: input.leadId ?? null,
        branchId: branchId ?? null,
        startAt,
        endAt,
        timezone: input.timezone ?? "UTC",
        location: input.location?.trim() || null,
        sourceType,
        sourceId,
        reminderMinutes: input.reminderMinutes ?? 15,
        linkedTaskId: input.linkedTaskId ?? null,
        createdByUserId: actor.userId,
        ...(attendeeIds.length > 0
          ? {
              attendees: {
                create: attendeeIds.map((userId) => ({
                  tenant: { connect: { id: tenantId } },
                  user: { connect: { tenantId_id: { tenantId, id: userId } } },
                  responseStatus: "PENDING",
                })),
              },
            }
          : {}),
      },
      include: {
        ownerUser: { select: { id: true, firstName: true, lastName: true } },
        attendees: true,
      },
    });

    if (input.reminderMinutes && input.reminderMinutes > 0) {
      const remindAt = new Date(startAt.getTime() - input.reminderMinutes * 60 * 1000);
      await tx.reminder.create({
        data: {
          tenantId,
          userId: ownerUserId,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          relatedEntityType: "CALENDAR_EVENT",
          relatedEntityId: createdEvent.id,
          scheduledAt: remindAt,
          status: "PENDING",
        },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CALENDAR_EVENT_CREATED",
        module: "calendar",
        entityType: "CalendarEvent",
        entityId: createdEvent.id,
        newValues: {
          title: createdEvent.title,
          eventType,
          customEventType,
          startAt: createdEvent.startAt,
          endAt: createdEvent.endAt,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return createdEvent;
  });

  return { source: "CALENDAR_EVENT" as const, ...ce };
}

export async function listCalendarEventTypes(actor: TenantRequestContext) {
  return prisma.calendarEventTypeOption.findMany({
    where: { tenantId: actor.tenantId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      createdAt: true,
    },
  });
}

export async function createCalendarEventType(
  actor: TenantRequestContext,
  rawName: string
) {
  const name = rawName.trim();
  if (!name) {
    throw new BadRequestError("Event type name is required");
  }
  const existing = await prisma.calendarEventTypeOption.findFirst({
    where: {
      tenantId: actor.tenantId,
      name: { equals: name, mode: "insensitive" },
    },
    select: { id: true, name: true, createdAt: true },
  });
  if (existing) {
    return existing;
  }
  return prisma.calendarEventTypeOption.create({
    data: {
      tenantId: actor.tenantId,
      name,
      createdByUserId: actor.userId,
    },
    select: { id: true, name: true, createdAt: true },
  });
}

export async function transitionCalendarItem(
  actor: TenantRequestContext,
  source: "MEETING" | "CALENDAR_EVENT",
  id: string,
  action: "reschedule" | "complete" | "cancel",
  payload: {
    startAt?: string;
    endAt?: string;
    reason?: string;
    outcome?: string;
    outcomeRemarks?: string;
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "calendar", ["crm"]);

  if (source === "MEETING") {
    const existing = await prisma.meeting.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundError("Meeting not found");
    if (
      scope.level === "OWN" &&
      existing.ownerUserId !== actor.userId &&
      existing.createdByUserId !== actor.userId
    ) {
      throw new ForbiddenError("You do not have access to modify this meeting");
    }

    let nextStatus: MeetingStatus = existing.status;
    let nextStart = existing.startAt;
    let nextEnd = existing.endAt;

    if (action === "reschedule") {
      if (!payload.startAt || !payload.endAt) {
        throw new BadRequestError("startAt and endAt are required to reschedule");
      }
      const dates = buildMeetingDates(payload.startAt, payload.endAt);
      nextStart = dates.startAt;
      nextEnd = dates.endAt;
      nextStatus = "RESCHEDULED";
    } else if (action === "complete") {
      nextStatus = "COMPLETED";
    } else if (action === "cancel") {
      nextStatus = "CANCELLED";
    }

    const updated = await prisma.$transaction(async (tx) => {
      const rec = await tx.meeting.update({
        where: { tenantId_id: { tenantId, id } },
        data: {
          status: nextStatus,
          startAt: nextStart,
          endAt: nextEnd,
          ...(action === "reschedule"
            ? { rescheduleReason: payload.reason?.trim() || null }
            : {}),
          ...(action === "complete"
            ? {
                outcome: payload.outcome?.trim() || "Completed",
                outcomeRemarks: payload.outcomeRemarks?.trim() || null,
              }
            : {}),
          ...(action === "cancel"
            ? { cancelReason: payload.reason?.trim() || null }
            : {}),
        },
      });

      if (action === "complete" || action === "cancel") {
        await tx.reminder.updateMany({
          where: { tenantId, relatedEntityType: "MEETING", relatedEntityId: id, status: "PENDING" },
          data: {
            status: action === "complete" ? "DELIVERED" : "CANCELLED",
            ...(action === "complete" ? { deliveredAt: new Date() } : {}),
          },
        });
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: `MEETING_${action.toUpperCase()}D`,
          module: "calendar",
          entityType: "Meeting",
          entityId: id,
          newValues: { status: nextStatus, ...payload } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      return rec;
    });

    return { source: "MEETING" as const, ...updated };
  }

  const existing = await prisma.calendarEvent.findFirst({
    where: { id, tenantId },
  });
  if (!existing) throw new NotFoundError("Calendar event not found");
  if (
    scope.level === "OWN" &&
    existing.ownerUserId !== actor.userId &&
    existing.createdByUserId !== actor.userId
  ) {
    throw new ForbiddenError("You do not have access to modify this event");
  }

  let nextStatus: CalendarEventStatus = existing.status;
  let nextStart = existing.startAt;
  let nextEnd = existing.endAt;

  if (action === "reschedule") {
    if (!payload.startAt || !payload.endAt) {
      throw new BadRequestError("startAt and endAt are required to reschedule");
    }
    const dates = buildMeetingDates(payload.startAt, payload.endAt);
    nextStart = dates.startAt;
    nextEnd = dates.endAt;
    nextStatus = "RESCHEDULED";
  } else if (action === "complete") {
    nextStatus = "COMPLETED";
  } else if (action === "cancel") {
    nextStatus = "CANCELLED";
  }

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.calendarEvent.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        status: nextStatus,
        startAt: nextStart,
        endAt: nextEnd,
        ...(action === "reschedule"
          ? { rescheduleReason: payload.reason?.trim() || null }
          : {}),
        ...(action === "complete"
          ? {
              outcome: payload.outcome?.trim() || "Completed",
              outcomeRemarks: payload.outcomeRemarks?.trim() || null,
            }
          : {}),
        ...(action === "cancel"
          ? { cancelReason: payload.reason?.trim() || null }
          : {}),
      },
    });

    if (action === "complete" || action === "cancel") {
      await tx.reminder.updateMany({
        where: {
          tenantId,
          relatedEntityType: "CALENDAR_EVENT",
          relatedEntityId: id,
          status: "PENDING",
        },
        data: {
          status: action === "complete" ? "DELIVERED" : "CANCELLED",
          ...(action === "complete" ? { deliveredAt: new Date() } : {}),
        },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: `CALENDAR_EVENT_${action.toUpperCase()}D`,
        module: "calendar",
        entityType: "CalendarEvent",
        entityId: id,
        newValues: { status: nextStatus, ...payload } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return rec;
  });

  return { source: "CALENDAR_EVENT" as const, ...updated };
}

export async function listUserReminders(actor: TenantRequestContext) {
  return prisma.reminder.findMany({
    where: { tenantId: actor.tenantId, userId: actor.userId },
    orderBy: [{ status: "asc" }, { scheduledAt: "asc" }],
    take: 50,
  });
}

export async function updateReminderStatus(
  actor: TenantRequestContext,
  reminderId: string,
  status: "DELIVERED" | "DISMISSED"
) {
  const existing = await prisma.reminder.findFirst({
    where: { id: reminderId, tenantId: actor.tenantId, userId: actor.userId },
  });
  if (!existing) throw new NotFoundError("Reminder not found");

  return prisma.reminder.update({
    where: { id: reminderId },
    data: {
      status,
      ...(status === "DELIVERED" ? { deliveredAt: new Date() } : {}),
    },
  });
}
