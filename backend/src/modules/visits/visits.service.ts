import type { Prisma } from "../../generated/prisma/client.js";
import type {
  ActivityTargetType,
  AttendanceLocationStatus,
  FieldVisitStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  buildScopedWhere,
  getTodayIsoDateUtc,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
  validateActivityTarget,
  validateOptionalTenantBranch,
  validateOptionalTenantFile,
} from "../crm/crmShared.js";
import { emitTenantNotifications } from "../notifications/notifications.service.js";

export interface CreateFieldVisitStopInput {
  sequenceOrder?: number;
  locationName: string;
  taskTitle: string;
  customerId?: string | null;
}

export interface CreateFieldVisitInput {
  entityType: ActivityTargetType;
  customerId?: string | null;
  leadId?: string | null;
  employeeId?: string;
  branchId?: string | null;
  purpose: string;
  instructions?: string | null;
  plannedDate: string;
  plannedTime?: string;
  startLocationName?: string | null;
  remarks?: string | null;
  mapZone?: Prisma.InputJsonValue | null;
  sequenceOrder?: number | null;
  linkedTaskId?: string | null;
  expectedDistanceKm?: number | null;
  expectedTravelMinutes?: number | null;
  expectedTaskMinutes?: number | null;
  stops?: CreateFieldVisitStopInput[];
}

export interface ListFieldVisitsFilters {
  q?: string;
  branchId?: string;
  date?: string;
  status?: "all" | FieldVisitStatus;
  employeeId?: string;
  page?: number;
  pageSize?: number;
}

const visitSelectFields = {
  id: true,
  tenantId: true,
  visitCode: true,
  entityType: true,
  customerId: true,
  leadId: true,
  employeeId: true,
  branchId: true,
  purpose: true,
  instructions: true,
  plannedDate: true,
  plannedTime: true,
  startLocationName: true,
  startedAt: true,
  completedAt: true,
  startLat: true,
  startLng: true,
  endLat: true,
  endLng: true,
  locationStatus: true,
  status: true,
  outcome: true,
  cancelReason: true,
  remarks: true,
  followUpRequired: true,
  nextFollowUpDate: true,
  attachmentFileId: true,
  attachmentName: true,
  mapZone: true,
  sequenceOrder: true,
  linkedTaskId: true,
  expectedDistanceKm: true,
  expectedTravelMinutes: true,
  expectedTaskMinutes: true,
  actualDistanceKm: true,
  actualTravelMinutes: true,
  actualTaskMinutes: true,
  delayMinutes: true,
  auditHistory: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { id: true, firstName: true, lastName: true } },
  branch: { select: { id: true, branchName: true } },
  customer: {
    select: {
      id: true,
      customerCode: true,
      businessName: true,
      address: true,
      city: true,
      phone: true,
      latitude: true,
      longitude: true,
    },
  },
  lead: {
    select: {
      id: true,
      leadCode: true,
      leadName: true,
      companyName: true,
      phone: true,
    },
  },
  stops: {
    orderBy: { sequenceOrder: "asc" as const },
    select: {
      id: true,
      sequenceOrder: true,
      locationName: true,
      taskTitle: true,
      customerId: true,
      departedAt: true,
      departureLat: true,
      departureLng: true,
      arrivedAt: true,
      arrivalLat: true,
      arrivalLng: true,
      completedAt: true,
      completionLat: true,
      completionLng: true,
      distanceKm: true,
      travelMinutes: true,
      onSiteMinutes: true,
      outcome: true,
      remarks: true,
      status: true,
      customer: {
        select: {
          id: true,
          customerCode: true,
          businessName: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  },
  breaks: {
    orderBy: { startedAt: "asc" as const },
    select: {
      id: true,
      label: true,
      startedAt: true,
      endedAt: true,
      durationMinutes: true,
      lat: true,
      lng: true,
    },
  },
} satisfies Prisma.FieldVisitSelect;

type SelectedVisit = Prisma.FieldVisitGetPayload<{ select: typeof visitSelectFields }>;

function deriveEffectiveVisitStatus(
  status: FieldVisitStatus,
  plannedDate: Date,
  todayIso = getTodayIsoDateUtc()
): FieldVisitStatus {
  if (status === "PLANNED" && toIsoDateString(plannedDate) < todayIso) {
    return "MISSED";
  }
  return status;
}

function formatVisitResponse(v: SelectedVisit) {
  const targetName =
    v.entityType === "CUSTOMER"
      ? v.customer?.businessName ?? "Customer"
      : v.lead?.companyName
      ? `${v.lead.leadName} (${v.lead.companyName})`
      : v.lead?.leadName ?? "Lead";
  const targetPhone =
    v.entityType === "CUSTOMER" ? v.customer?.phone ?? null : v.lead?.phone ?? null;
  const targetAddress =
    v.entityType === "CUSTOMER"
      ? [v.customer?.address, v.customer?.city].filter(Boolean).join(", ") || null
      : null;

  return {
    id: v.id,
    tenantId: v.tenantId,
    visitCode: v.visitCode,
    entityType: v.entityType,
    customerId: v.customerId,
    leadId: v.leadId,
    targetName,
    customerAddress: targetAddress,
    customerPhone: targetPhone,
    employeeId: v.employeeId,
    employeeName: `${v.employee.firstName} ${v.employee.lastName}`.trim(),
    branchId: v.branchId,
    branchName: v.branch?.branchName ?? null,
    purpose: v.purpose,
    instructions: v.instructions,
    plannedDate: toIsoDateString(v.plannedDate),
    plannedTime: v.plannedTime,
    startLocationName: v.startLocationName,
    startedAt: v.startedAt,
    completedAt: v.completedAt,
    startCoordinates:
      v.startLat !== null && v.startLng !== null
        ? { lat: Number(v.startLat), lng: Number(v.startLng) }
        : null,
    coordinates:
      v.endLat !== null && v.endLng !== null
        ? { lat: Number(v.endLat), lng: Number(v.endLng) }
        : null,
    locationStatus: v.locationStatus,
    status: v.status,
    effectiveStatus: deriveEffectiveVisitStatus(v.status, v.plannedDate),
    outcome: v.outcome,
    cancelReason: v.cancelReason,
    remarks: v.remarks,
    followUpRequired: v.followUpRequired,
    nextFollowUpDate: v.nextFollowUpDate ? toIsoDateString(v.nextFollowUpDate) : null,
    attachmentFileId: v.attachmentFileId,
    attachmentName: v.attachmentName,
    mapZone: v.mapZone ?? null,
    sequenceOrder: v.sequenceOrder,
    linkedTaskId: v.linkedTaskId,
    expectedDistanceKm: v.expectedDistanceKm !== null ? Number(v.expectedDistanceKm) : null,
    expectedTravelMinutes: v.expectedTravelMinutes,
    expectedTaskMinutes: v.expectedTaskMinutes,
    actualDistanceKm: v.actualDistanceKm !== null ? Number(v.actualDistanceKm) : null,
    actualTravelMinutes: v.actualTravelMinutes,
    actualTaskMinutes: v.actualTaskMinutes,
    delayMinutes: v.delayMinutes,
    stops: v.stops.map((s) => ({
      id: s.id,
      sequenceOrder: s.sequenceOrder,
      locationName: s.locationName,
      taskTitle: s.taskTitle,
      customerId: s.customerId,
      customerName: s.customer?.businessName ?? null,
      departedAt: s.departedAt,
      departureCoordinates:
        s.departureLat !== null && s.departureLng !== null
          ? { lat: Number(s.departureLat), lng: Number(s.departureLng) }
          : null,
      arrivedAt: s.arrivedAt,
      arrivalCoordinates:
        s.arrivalLat !== null && s.arrivalLng !== null
          ? { lat: Number(s.arrivalLat), lng: Number(s.arrivalLng) }
          : null,
      completedAt: s.completedAt,
      completionCoordinates:
        s.completionLat !== null && s.completionLng !== null
          ? { lat: Number(s.completionLat), lng: Number(s.completionLng) }
          : null,
      distanceKm: s.distanceKm !== null ? Number(s.distanceKm) : null,
      travelMinutes: s.travelMinutes,
      onSiteMinutes: s.onSiteMinutes,
      outcome: s.outcome,
      remarks: s.remarks,
      status: s.status,
    })),
    breaks: v.breaks.map((b) => ({
      id: b.id,
      label: b.label,
      startedAt: b.startedAt,
      endedAt: b.endedAt,
      durationMinutes: b.durationMinutes,
      coordinates:
        b.lat !== null && b.lng !== null
          ? { lat: Number(b.lat), lng: Number(b.lng) }
          : null,
    })),
    auditHistory: v.auditHistory,
    createdByUserId: v.createdByUserId,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

function appendAuditEntry(
  existing: Prisma.JsonValue,
  by: string,
  action: string,
  details?: string
): Prisma.InputJsonValue {
  const arr = Array.isArray(existing) ? [...existing] : [];
  arr.push({
    at: new Date().toISOString(),
    by,
    action,
    ...(details ? { details } : {}),
  });
  return arr as Prisma.InputJsonValue;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export async function createFieldVisit(
  actor: TenantRequestContext,
  input: CreateFieldVisitInput
) {
  const { tenantId } = actor;
  const { lead, customer } = await validateActivityTarget(
    tenantId,
    input.entityType,
    input.leadId,
    input.customerId
  );

  const employeeId = input.employeeId ?? actor.userId;
  const emp = await validateActiveTenantUser(tenantId, employeeId, "Field employee");
  const branchId =
    input.branchId !== undefined
      ? input.branchId
      : (customer?.branchId ?? lead?.branchId ?? emp.branchId ?? null);
  await validateOptionalTenantBranch(tenantId, branchId);

  const plannedDate = parseIsoDateOnly(input.plannedDate, "plannedDate");
  const plannedTime = input.plannedTime ?? "10:00";

  const stopCustomerIds = Array.from(
    new Set((input.stops ?? []).map((s) => s.customerId).filter((id): id is string => Boolean(id)))
  );
  if (stopCustomerIds.length > 0) {
    const matchedCustomers = await prisma.customer.findMany({
      where: { tenantId, id: { in: stopCustomerIds } },
      select: { id: true },
    });
    if (matchedCustomers.length !== stopCustomerIds.length) {
      throw new BadRequestError("One or more stop customers do not belong to this tenant");
    }
  }

  let taskExpectedMinutes: number | null = null;
  if (input.linkedTaskId) {
    const taskRow = await prisma.task.findUnique({
      where: { tenantId_id: { tenantId, id: input.linkedTaskId } },
      select: { id: true, expectedMinutes: true },
    });
    if (!taskRow) {
      throw new BadRequestError("Referenced linkedTaskId does not belong to this tenant");
    }
    taskExpectedMinutes = taskRow.expectedMinutes;
  }

  const routeSettings = await prisma.salesTargetSetting.findUnique({
    where: { tenantId },
    select: { defaultAvgTravelSpeedKmh: true, defaultVisitTaskMinutes: true },
  });
  const avgSpeedKmh = routeSettings ? Number(routeSettings.defaultAvgTravelSpeedKmh) : 30;
  const defaultTaskMins = routeSettings ? routeSettings.defaultVisitTaskMinutes : 10;

  const expectedTaskMinutes =
    input.expectedTaskMinutes ?? taskExpectedMinutes ?? defaultTaskMins;
  const expectedDistanceKm = input.expectedDistanceKm ?? null;
  const expectedTravelMinutes =
    input.expectedTravelMinutes ??
    (expectedDistanceKm !== null
      ? Math.round((expectedDistanceKm / Math.max(1, avgSpeedKmh)) * 60)
      : null);

  const created = await prisma.$transaction(async (tx) => {
    const visitCode = await nextTenantDocumentSequence(tx, tenantId, "FIELD_VISIT", "VST-");
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    const visit = await tx.fieldVisit.create({
      data: {
        tenantId,
        visitCode,
        entityType: input.entityType,
        customerId: input.entityType === "CUSTOMER" ? customer!.id : null,
        leadId: input.entityType === "LEAD" ? lead!.id : null,
        employeeId,
        branchId,
        purpose: input.purpose.trim(),
        instructions: input.instructions?.trim() || null,
        plannedDate,
        plannedTime,
        startLocationName: input.startLocationName?.trim() || null,
        status: "PLANNED",
        remarks: input.remarks?.trim() || null,
        ...(input.mapZone !== undefined && input.mapZone !== null
          ? { mapZone: input.mapZone }
          : {}),
        sequenceOrder: input.sequenceOrder ?? null,
        linkedTaskId: input.linkedTaskId ?? null,
        expectedDistanceKm,
        expectedTravelMinutes,
        expectedTaskMinutes,
        auditHistory: appendAuditEntry([], actorName, "Visit Scheduled", input.purpose.trim()),
        createdByUserId: actor.userId,
      },
      select: { id: true, purpose: true },
    });

    if (input.stops && input.stops.length > 0) {
      await tx.fieldVisitStop.createMany({
        data: input.stops.map((s, idx) => ({
          tenantId,
          fieldVisitId: visit.id,
          sequenceOrder: s.sequenceOrder ?? idx + 1,
          locationName: s.locationName.trim(),
          taskTitle: s.taskTitle.trim(),
          customerId: s.customerId ?? null,
          status: "PENDING",
        })),
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_SCHEDULED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visit.id,
        newValues: {
          visitCode,
          entityType: input.entityType,
          employeeId,
          plannedDate: input.plannedDate,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    await emitTenantNotifications(tx, {
      tenantId,
      userIds: [employeeId],
      title: `Field Visit Scheduled: ${visit.purpose}`,
      message: `Visit ${visitCode} planned on ${input.plannedDate} at ${plannedTime}.`,
      category: "TASK",
      targetRoute: "/visits",
      requiredModule: "visits",
      relatedEntityType: "FieldVisit",
      relatedEntityId: visit.id,
    });

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visit.id } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(created);
}

export async function listFieldVisits(
  actor: TenantRequestContext,
  filters: ListFieldVisitsFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const today = parseIsoDateOnly(getTodayIsoDateUtc(), "today");

  let statusWhere: Prisma.FieldVisitWhereInput = {};
  if (filters.status && filters.status !== "all") {
    if (filters.status === "MISSED") {
      statusWhere = {
        OR: [
          { status: "MISSED" },
          { status: "PLANNED", plannedDate: { lt: today } },
        ],
      };
    } else if (filters.status === "PLANNED") {
      statusWhere = { status: "PLANNED", plannedDate: { gte: today } };
    } else {
      statusWhere = { status: filters.status };
    }
  }

  const where: Prisma.FieldVisitWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.FieldVisitWhereInput),
    ...statusWhere,
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
    ...(filters.date ? { plannedDate: parseIsoDateOnly(filters.date, "date") } : {}),
    ...(q
      ? {
          OR: [
            { visitCode: { contains: q, mode: "insensitive" } },
            { purpose: { contains: q, mode: "insensitive" } },
            { customer: { businessName: { contains: q, mode: "insensitive" } } },
            { lead: { leadName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.fieldVisit.findMany({
      where,
      orderBy: [{ plannedDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: visitSelectFields,
    }),
    prisma.fieldVisit.count({ where }),
  ]);

  return {
    items: items.map(formatVisitResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function startFieldVisit(
  actor: TenantRequestContext,
  visitId: string,
  input: {
    lat?: number | null;
    lng?: number | null;
    locationStatus?: AttendanceLocationStatus;
    autoCheckInAttendance?: boolean;
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!existing) throw new NotFoundError("Field visit not found");

  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    throw new BadRequestError(`Cannot start a ${existing.status.toLowerCase()} visit`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    if (input.autoCheckInAttendance) {
      const todayDate = parseIsoDateOnly(getTodayIsoDateUtc(), "today");
      const attExists = await tx.attendanceRecord.findUnique({
        where: {
          tenantId_employeeId_attendanceDate: {
            tenantId,
            employeeId: existing.employeeId,
            attendanceDate: todayDate,
          },
        },
        select: { id: true },
      });
      if (!attExists) {
        await tx.attendanceRecord.create({
          data: {
            tenantId,
            employeeId: existing.employeeId,
            branchId: existing.branchId,
            attendanceDate: todayDate,
            checkInAt: now,
            status: "PRESENT",
            locationStatus: input.locationStatus ?? "VERIFIED",
            checkInLat: input.lat ?? null,
            checkInLng: input.lng ?? null,
          },
        });
      }
    }

    const prevCompleted = await tx.fieldVisit.findFirst({
      where: {
        tenantId,
        employeeId: existing.employeeId,
        plannedDate: existing.plannedDate,
        id: { not: visitId },
        status: "COMPLETED",
        completedAt: { not: null },
      },
      orderBy: [{ completedAt: "desc" }],
      select: {
        completedAt: true,
        endLat: true,
        endLng: true,
        startLat: true,
        startLng: true,
        customer: { select: { latitude: true, longitude: true } },
      },
    });

    const attRecord = !prevCompleted
      ? await tx.attendanceRecord.findUnique({
          where: {
            tenantId_employeeId_attendanceDate: {
              tenantId,
              employeeId: existing.employeeId,
              attendanceDate: existing.plannedDate,
            },
          },
          select: { checkInAt: true, checkInLat: true, checkInLng: true },
        })
      : null;

    const refTime = prevCompleted?.completedAt ?? attRecord?.checkInAt ?? null;
    const rawRefLat =
      prevCompleted?.endLat ??
      prevCompleted?.startLat ??
      prevCompleted?.customer?.latitude ??
      attRecord?.checkInLat ??
      null;
    const rawRefLng =
      prevCompleted?.endLng ??
      prevCompleted?.startLng ??
      prevCompleted?.customer?.longitude ??
      attRecord?.checkInLng ??
      null;

    const actualTravelMinutes = refTime
      ? Math.max(0, Math.round((now.getTime() - refTime.getTime()) / 60000))
      : null;

    const actualDistanceKm =
      rawRefLat !== null &&
      rawRefLng !== null &&
      input.lat !== undefined &&
      input.lat !== null &&
      input.lng !== undefined &&
      input.lng !== null
        ? haversineDistanceKm(Number(rawRefLat), Number(rawRefLng), input.lat, input.lng)
        : null;

    const visit = await tx.fieldVisit.update({
      where: { tenantId_id: { tenantId, id: visitId } },
      data: {
        status: "IN_PROGRESS",
        startedAt: now,
        startLat: input.lat ?? null,
        startLng: input.lng ?? null,
        ...(actualTravelMinutes !== null ? { actualTravelMinutes } : {}),
        ...(actualDistanceKm !== null ? { actualDistanceKm } : {}),
        locationStatus: input.locationStatus ?? "VERIFIED",
        auditHistory: appendAuditEntry(
          existing.auditHistory,
          actorName,
          "Visit Started"
        ),
      },
      select: visitSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_STARTED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visitId,
        ipAddress: actor.ipAddress,
      },
    });

    return visit;
  });

  return formatVisitResponse(updated);
}

export async function completeFieldVisit(
  actor: TenantRequestContext,
  visitId: string,
  input: {
    outcome: string;
    remarks?: string | null;
    lat?: number | null;
    lng?: number | null;
    locationStatus?: AttendanceLocationStatus;
    followUpRequired?: boolean;
    nextFollowUpDate?: string | null;
    attachmentFileId?: string | null;
    attachmentName?: string | null;
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!existing) throw new NotFoundError("Field visit not found");

  if (existing.status === "CANCELLED") {
    throw new BadRequestError("Cancelled visit cannot be completed");
  }

  if (input.followUpRequired && !input.nextFollowUpDate) {
    throw new BadRequestError("nextFollowUpDate is required when followUpRequired is true");
  }

  const attachmentFile = await validateOptionalTenantFile(tenantId, input.attachmentFileId);
  const nextFuDate = input.nextFollowUpDate
    ? parseIsoDateOnly(input.nextFollowUpDate, "nextFollowUpDate")
    : null;

  const updated = await prisma.$transaction(async (tx) => {
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    const completedAt = new Date();
    const actualTaskMinutes = existing.startedAt
      ? Math.max(0, Math.round((completedAt.getTime() - existing.startedAt.getTime()) / 60000))
      : null;

    const hasExpected =
      existing.expectedTravelMinutes !== null || existing.expectedTaskMinutes !== null;
    const expectedTotalMinutes =
      (existing.expectedTravelMinutes ?? 0) + (existing.expectedTaskMinutes ?? 0);
    const actualTotalMinutes =
      (existing.actualTravelMinutes ?? 0) + (actualTaskMinutes ?? 0);
    const delayMinutes = hasExpected ? actualTotalMinutes - expectedTotalMinutes : null;

    const visit = await tx.fieldVisit.update({
      where: { tenantId_id: { tenantId, id: visitId } },
      data: {
        status: "COMPLETED",
        completedAt,
        outcome: input.outcome.trim(),
        remarks: input.remarks?.trim() || existing.remarks,
        endLat: input.lat ?? null,
        endLng: input.lng ?? null,
        ...(actualTaskMinutes !== null ? { actualTaskMinutes } : {}),
        ...(delayMinutes !== null ? { delayMinutes } : {}),
        ...(input.locationStatus ? { locationStatus: input.locationStatus } : {}),
        followUpRequired: Boolean(input.followUpRequired),
        nextFollowUpDate: nextFuDate,
        attachmentFileId: attachmentFile?.id ?? existing.attachmentFileId,
        attachmentName:
          input.attachmentName?.trim() ||
          attachmentFile?.originalFileName ||
          existing.attachmentName,
        auditHistory: appendAuditEntry(
          existing.auditHistory,
          actorName,
          "Visit Completed",
          input.outcome.trim()
        ),
      },
      select: visitSelectFields,
    });

    if (input.followUpRequired && nextFuDate && input.nextFollowUpDate) {
      const fuTitle = `Follow-up after visit (${existing.visitCode})`;
      const fu = await tx.crmFollowUp.create({
        data: {
          tenantId,
          targetType: existing.entityType,
          customerId: existing.customerId,
          leadId: existing.leadId,
          assignedEmployeeId: existing.employeeId,
          branchId: existing.branchId,
          title: fuTitle,
          description: input.remarks?.trim() || `Post-visit follow-up (${input.outcome.trim()})`,
          dueDate: nextFuDate,
          dueTime: "11:00",
          status: "PENDING",
          reminderSet: true,
          sourceType: "VISIT",
          sourceId: existing.id,
          createdByUserId: actor.userId,
        },
        select: { id: true },
      });

      const rem = await tx.reminder.create({
        data: {
          tenantId,
          userId: existing.employeeId,
          title: fuTitle,
          relatedEntityType: "FOLLOW_UP",
          relatedEntityId: fu.id,
          scheduledAt: new Date(`${input.nextFollowUpDate}T11:00:00.000Z`),
          status: "PENDING",
        },
        select: { id: true },
      });

      await tx.crmFollowUp.update({
        where: { tenantId_id: { tenantId, id: fu.id } },
        data: { linkedReminderId: rem.id },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_COMPLETED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visitId,
        newValues: {
          outcome: input.outcome.trim(),
          followUpRequired: Boolean(input.followUpRequired),
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return visit;
  });

  return formatVisitResponse(updated);
}

export async function rescheduleFieldVisit(
  actor: TenantRequestContext,
  visitId: string,
  input: { plannedDate: string; plannedTime: string; remarks?: string | null }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!existing) throw new NotFoundError("Field visit not found");

  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    throw new BadRequestError(`Cannot reschedule a ${existing.status.toLowerCase()} visit`);
  }

  const plannedDate = parseIsoDateOnly(input.plannedDate, "plannedDate");

  const updated = await prisma.$transaction(async (tx) => {
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    const visit = await tx.fieldVisit.update({
      where: { tenantId_id: { tenantId, id: visitId } },
      data: {
        status: "PLANNED",
        plannedDate,
        plannedTime: input.plannedTime,
        ...(input.remarks ? { remarks: input.remarks.trim() } : {}),
        auditHistory: appendAuditEntry(
          existing.auditHistory,
          actorName,
          "Visit Rescheduled",
          `${input.plannedDate} ${input.plannedTime}`
        ),
      },
      select: visitSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_RESCHEDULED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visitId,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return visit;
  });

  return formatVisitResponse(updated);
}

export async function reassignFieldVisit(
  actor: TenantRequestContext,
  visitId: string,
  input: { employeeId: string; note?: string | null }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!existing) throw new NotFoundError("Field visit not found");

  const nextEmp = await validateActiveTenantUser(tenantId, input.employeeId, "Field employee");

  const updated = await prisma.$transaction(async (tx) => {
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    const visit = await tx.fieldVisit.update({
      where: { tenantId_id: { tenantId, id: visitId } },
      data: {
        employeeId: nextEmp.id,
        branchId: nextEmp.branchId ?? existing.branchId,
        auditHistory: appendAuditEntry(
          existing.auditHistory,
          actorName,
          "Visit Reassigned",
          `${nextEmp.firstName} ${nextEmp.lastName}`.trim()
        ),
      },
      select: visitSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_REASSIGNED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visitId,
        newValues: { employeeId: nextEmp.id, note: input.note ?? null } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return visit;
  });

  return formatVisitResponse(updated);
}

export async function cancelFieldVisit(
  actor: TenantRequestContext,
  visitId: string,
  reason: string
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!existing) throw new NotFoundError("Field visit not found");

  if (existing.status === "COMPLETED") {
    throw new BadRequestError("Completed visits cannot be cancelled");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const actorUser = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true },
    });
    const actorName = `${actorUser.firstName} ${actorUser.lastName}`.trim();

    const visit = await tx.fieldVisit.update({
      where: { tenantId_id: { tenantId, id: visitId } },
      data: {
        status: "CANCELLED",
        cancelReason: reason.trim(),
        auditHistory: appendAuditEntry(
          existing.auditHistory,
          actorName,
          "Visit Cancelled",
          reason.trim()
        ),
      },
      select: visitSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FIELD_VISIT_CANCELLED",
        module: "visits",
        entityType: "FieldVisit",
        entityId: visitId,
        newValues: { cancelReason: reason.trim() } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return visit;
  });

  return formatVisitResponse(updated);
}

async function findScopedVisit(actor: TenantRequestContext, visitId: string) {
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");
  const visit = await prisma.fieldVisit.findFirst({
    where: { id: visitId, tenantId: actor.tenantId, ...(scopeWhere as Prisma.FieldVisitWhereInput) },
  });
  if (!visit) throw new NotFoundError("Field visit not found");
  return visit;
}

export async function departVisitStop(
  actor: TenantRequestContext,
  visitId: string,
  stopId: string,
  input: { lat?: number | null; lng?: number | null }
) {
  const { tenantId } = actor;
  const visit = await findScopedVisit(actor, visitId);
  if (visit.status === "COMPLETED" || visit.status === "CANCELLED") {
    throw new BadRequestError(`Cannot depart stop on a ${visit.status.toLowerCase()} visit`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const stop = await tx.fieldVisitStop.findFirst({
      where: { id: stopId, tenantId, fieldVisitId: visitId },
    });
    if (!stop) throw new NotFoundError("Visit stop not found");
    if (stop.status !== "PENDING") {
      throw new BadRequestError(`Stop is already ${stop.status.toLowerCase()}`);
    }

    await tx.fieldVisitStop.update({
      where: { tenantId_id: { tenantId, id: stopId } },
      data: {
        status: "IN_TRANSIT",
        departedAt: now,
        departureLat: input.lat ?? null,
        departureLng: input.lng ?? null,
      },
    });

    if (visit.status === "PLANNED") {
      await tx.fieldVisit.update({
        where: { tenantId_id: { tenantId, id: visitId } },
        data: {
          status: "IN_PROGRESS",
          startedAt: visit.startedAt ?? now,
          startLat: visit.startLat ?? input.lat ?? null,
          startLng: visit.startLng ?? input.lng ?? null,
        },
      });
    }

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visitId } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(updated);
}

export async function arriveVisitStop(
  actor: TenantRequestContext,
  visitId: string,
  stopId: string,
  input: { lat?: number | null; lng?: number | null }
) {
  const { tenantId } = actor;
  const visit = await findScopedVisit(actor, visitId);
  if (visit.status === "COMPLETED" || visit.status === "CANCELLED") {
    throw new BadRequestError(`Cannot arrive at stop on a ${visit.status.toLowerCase()} visit`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const stop = await tx.fieldVisitStop.findFirst({
      where: { id: stopId, tenantId, fieldVisitId: visitId },
    });
    if (!stop) throw new NotFoundError("Visit stop not found");
    if (stop.status === "COMPLETED") {
      throw new BadRequestError("Stop is already completed");
    }

    const fromTime = stop.departedAt ?? visit.startedAt;
    const travelMinutes = fromTime
      ? Math.max(0, Math.round((now.getTime() - fromTime.getTime()) / 60000))
      : 0;

    const originLat = stop.departureLat !== null ? Number(stop.departureLat) : visit.startLat !== null ? Number(visit.startLat) : null;
    const originLng = stop.departureLng !== null ? Number(stop.departureLng) : visit.startLng !== null ? Number(visit.startLng) : null;
    const destLat = input.lat ?? null;
    const destLng = input.lng ?? null;

    const distanceKm =
      originLat !== null && originLng !== null && destLat !== null && destLng !== null
        ? haversineDistanceKm(originLat, originLng, destLat, destLng)
        : null;

    await tx.fieldVisitStop.update({
      where: { tenantId_id: { tenantId, id: stopId } },
      data: {
        status: "ARRIVED",
        arrivedAt: now,
        arrivalLat: destLat,
        arrivalLng: destLng,
        travelMinutes,
        ...(distanceKm !== null ? { distanceKm } : {}),
      },
    });

    if (visit.status === "PLANNED") {
      await tx.fieldVisit.update({
        where: { tenantId_id: { tenantId, id: visitId } },
        data: { status: "IN_PROGRESS", startedAt: visit.startedAt ?? now },
      });
    }

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visitId } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(updated);
}

export async function completeVisitStop(
  actor: TenantRequestContext,
  visitId: string,
  stopId: string,
  input: { outcome?: string | null; remarks?: string | null; lat?: number | null; lng?: number | null }
) {
  const { tenantId } = actor;
  const visit = await findScopedVisit(actor, visitId);
  if (visit.status === "COMPLETED" || visit.status === "CANCELLED") {
    throw new BadRequestError(`Cannot complete stop on a ${visit.status.toLowerCase()} visit`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const stop = await tx.fieldVisitStop.findFirst({
      where: { id: stopId, tenantId, fieldVisitId: visitId },
    });
    if (!stop) throw new NotFoundError("Visit stop not found");
    if (stop.status === "COMPLETED") {
      throw new BadRequestError("Stop is already completed");
    }

    const onSiteStart = stop.arrivedAt ?? stop.departedAt ?? visit.startedAt;
    const onSiteMinutes = onSiteStart
      ? Math.max(0, Math.round((now.getTime() - onSiteStart.getTime()) / 60000))
      : 0;

    await tx.fieldVisitStop.update({
      where: { tenantId_id: { tenantId, id: stopId } },
      data: {
        status: "COMPLETED",
        completedAt: now,
        completionLat: input.lat ?? null,
        completionLng: input.lng ?? null,
        onSiteMinutes,
        outcome: input.outcome?.trim() || null,
        remarks: input.remarks?.trim() || null,
      },
    });

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visitId } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(updated);
}

export async function startVisitBreak(
  actor: TenantRequestContext,
  visitId: string,
  input: { label: string; lat?: number | null; lng?: number | null }
) {
  const { tenantId } = actor;
  const visit = await findScopedVisit(actor, visitId);
  if (visit.status === "COMPLETED" || visit.status === "CANCELLED") {
    throw new BadRequestError(`Cannot start break on a ${visit.status.toLowerCase()} visit`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.fieldVisitBreak.create({
      data: {
        tenantId,
        fieldVisitId: visitId,
        label: input.label.trim(),
        lat: input.lat ?? null,
        lng: input.lng ?? null,
      },
    });

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visitId } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(updated);
}

export async function endVisitBreak(
  actor: TenantRequestContext,
  visitId: string,
  breakId: string
) {
  const { tenantId } = actor;
  await findScopedVisit(actor, visitId);

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const brk = await tx.fieldVisitBreak.findFirst({
      where: { id: breakId, tenantId, fieldVisitId: visitId },
    });
    if (!brk) throw new NotFoundError("Visit break not found");
    if (brk.endedAt) {
      throw new BadRequestError("Break has already ended");
    }

    const durationMinutes = Math.max(
      0,
      Math.round((now.getTime() - brk.startedAt.getTime()) / 60000)
    );

    await tx.fieldVisitBreak.update({
      where: { tenantId_id: { tenantId, id: breakId } },
      data: {
        endedAt: now,
        durationMinutes,
      },
    });

    return tx.fieldVisit.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: visitId } },
      select: visitSelectFields,
    });
  });

  return formatVisitResponse(updated);
}

export async function getVisitRouteAnalytics(
  actor: TenantRequestContext,
  filters: { employeeId?: string; date: string; branchId?: string }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "visits", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");
  const targetDate = parseIsoDateOnly(filters.date, "date");

  const [visits, attendanceRecords, routeSettings] = await Promise.all([
    prisma.fieldVisit.findMany({
      where: {
        tenantId,
        ...(scopeWhere as Prisma.FieldVisitWhereInput),
        plannedDate: targetDate,
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: [
        { employeeId: "asc" },
        { sequenceOrder: "asc" },
        { plannedTime: "asc" },
        { startedAt: "asc" },
        { createdAt: "asc" },
      ],
      select: visitSelectFields,
    }),
    prisma.attendanceRecord.findMany({
      where: {
        tenantId,
        attendanceDate: targetDate,
        ...(filters.employeeId ? { employeeId: filters.employeeId } : {}),
      },
      select: {
        employeeId: true,
        checkInAt: true,
        checkInLat: true,
        checkInLng: true,
        checkOutAt: true,
      },
    }),
    prisma.salesTargetSetting.findUnique({
      where: { tenantId },
      select: { defaultAvgTravelSpeedKmh: true, defaultVisitTaskMinutes: true },
    }),
  ]);

  const avgSpeedKmh = routeSettings ? Number(routeSettings.defaultAvgTravelSpeedKmh) : 30;
  const defaultTaskMins = routeSettings ? routeSettings.defaultVisitTaskMinutes : 10;

  const attMap = new Map(attendanceRecords.map((a) => [a.employeeId, a]));
  const grouped = new Map<string, SelectedVisit[]>();
  for (const v of visits) {
    const arr = grouped.get(v.employeeId) ?? [];
    arr.push(v);
    grouped.set(v.employeeId, arr);
  }

  const routes = Array.from(grouped.entries()).map(([empId, empVisits]) => {
    const att = attMap.get(empId);
    const firstVisit = empVisits[0];
    let prevLat: number | null = att?.checkInLat !== null && att?.checkInLat !== undefined ? Number(att.checkInLat) : null;
    let prevLng: number | null = att?.checkInLng !== null && att?.checkInLng !== undefined ? Number(att.checkInLng) : null;

    let totalExpectedDistanceKm = 0;
    let totalActualDistanceKm = 0;
    let totalExpectedMinutes = 0;
    let totalActualMinutes = 0;
    let completedStops = 0;

    const stops = empVisits.map((v, idx) => {
      const targetLat =
        v.endLat !== null
          ? Number(v.endLat)
          : v.startLat !== null
          ? Number(v.startLat)
          : v.customer?.latitude !== null && v.customer?.latitude !== undefined
          ? Number(v.customer.latitude)
          : null;
      const targetLng =
        v.endLng !== null
          ? Number(v.endLng)
          : v.startLng !== null
          ? Number(v.startLng)
          : v.customer?.longitude !== null && v.customer?.longitude !== undefined
          ? Number(v.customer.longitude)
          : null;

      const computedExpectedKm =
        v.expectedDistanceKm !== null
          ? Number(v.expectedDistanceKm)
          : prevLat !== null && prevLng !== null && targetLat !== null && targetLng !== null
          ? haversineDistanceKm(prevLat, prevLng, targetLat, targetLng)
          : 0;

      const computedExpectedTravel =
        v.expectedTravelMinutes !== null
          ? v.expectedTravelMinutes
          : Math.round((computedExpectedKm / Math.max(1, avgSpeedKmh)) * 60);

      const computedExpectedTask = v.expectedTaskMinutes ?? defaultTaskMins;
      const computedActualKm =
        v.actualDistanceKm !== null
          ? Number(v.actualDistanceKm)
          : prevLat !== null &&
            prevLng !== null &&
            (v.startLat !== null || v.endLat !== null) &&
            (v.startLng !== null || v.endLng !== null)
          ? haversineDistanceKm(
              prevLat,
              prevLng,
              Number(v.startLat ?? v.endLat),
              Number(v.startLng ?? v.endLng)
            )
          : 0;

      const computedActualTravel = v.actualTravelMinutes ?? 0;
      const computedActualTask = v.actualTaskMinutes ?? 0;
      const stopExpectedTotal = computedExpectedTravel + computedExpectedTask;
      const stopActualTotal = computedActualTravel + computedActualTask;
      const stopDelay =
        v.delayMinutes !== null
          ? v.delayMinutes
          : v.status === "COMPLETED"
          ? stopActualTotal - stopExpectedTotal
          : 0;

      totalExpectedDistanceKm += computedExpectedKm;
      totalActualDistanceKm += computedActualKm;
      totalExpectedMinutes += stopExpectedTotal;
      totalActualMinutes += stopActualTotal;
      if (v.status === "COMPLETED") completedStops += 1;

      if (targetLat !== null && targetLng !== null) {
        prevLat = targetLat;
        prevLng = targetLng;
      }

      return {
        stopNumber: v.sequenceOrder ?? idx + 1,
        visitId: v.id,
        visitCode: v.visitCode,
        targetName:
          v.entityType === "CUSTOMER"
            ? v.customer?.businessName ?? "Customer"
            : v.lead?.leadName ?? "Lead",
        status: v.status,
        plannedTime: v.plannedTime,
        startedAt: v.startedAt,
        completedAt: v.completedAt,
        expectedDistanceKm: Number(computedExpectedKm.toFixed(2)),
        actualDistanceKm: Number(computedActualKm.toFixed(2)),
        expectedTravelMinutes: computedExpectedTravel,
        actualTravelMinutes: computedActualTravel,
        expectedTaskMinutes: computedExpectedTask,
        actualTaskMinutes: computedActualTask,
        expectedTotalMinutes: stopExpectedTotal,
        actualTotalMinutes: stopActualTotal,
        delayMinutes: stopDelay,
        coordinates:
          targetLat !== null && targetLng !== null
            ? { lat: targetLat, lng: targetLng }
            : null,
      };
    });

    const totalDelayMinutes =
      completedStops > 0 ? totalActualMinutes - totalExpectedMinutes : 0;

    return {
      employeeId: empId,
      employeeName: `${firstVisit.employee.firstName} ${firstVisit.employee.lastName}`.trim(),
      branchId: firstVisit.branchId,
      branchName: firstVisit.branch?.branchName ?? null,
      origin: att
        ? {
            source: "ATTENDANCE_CHECK_IN",
            at: att.checkInAt,
            lat: att.checkInLat !== null ? Number(att.checkInLat) : null,
            lng: att.checkInLng !== null ? Number(att.checkInLng) : null,
          }
        : null,
      summary: {
        totalStops: stops.length,
        completedStops,
        totalExpectedDistanceKm: Number(totalExpectedDistanceKm.toFixed(2)),
        totalActualDistanceKm: Number(totalActualDistanceKm.toFixed(2)),
        totalExpectedMinutes,
        totalActualMinutes,
        totalDelayMinutes,
        isDelayed: totalDelayMinutes > 0,
      },
      stops,
    };
  });

  return {
    date: filters.date,
    defaults: {
      avgTravelSpeedKmh: avgSpeedKmh,
      visitTaskMinutes: defaultTaskMins,
    },
    routes,
  };
}
