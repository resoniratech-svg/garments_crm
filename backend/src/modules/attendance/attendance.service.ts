import type { Prisma } from "../../generated/prisma/client.js";
import type {
  AttendanceCorrectionStatus,
  AttendanceLocationStatus,
  ShiftAttendanceStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertNotSelfApproval,
  buildScopedWhere,
  getTodayIsoDateUtc,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
} from "../crm/crmShared.js";
import { isShiftGatedExecutive, resolveShiftTargetDate } from "./shiftGate.js";

export interface ListAttendanceFilters {
  q?: string;
  ownership?: "all" | "mine" | "team";
  date?: string;
  status?: ShiftAttendanceStatus;
  correctionStatus?: AttendanceCorrectionStatus;
  page?: number;
  pageSize?: number;
}

const attendanceSelectFields = {
  id: true,
  tenantId: true,
  employeeId: true,
  branchId: true,
  attendanceDate: true,
  checkInAt: true,
  checkOutAt: true,
  status: true,
  locationStatus: true,
  checkInLat: true,
  checkInLng: true,
  checkOutLat: true,
  checkOutLng: true,
  correctionStatus: true,
  correctionReason: true,
  requestedCheckOutAt: true,
  correctionReviewedById: true,
  correctionReviewedAt: true,
  correctionRemarks: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
  branch: { select: { id: true, branchName: true } },
  correctionReviewedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.AttendanceRecordSelect;

type SelectedAttendance = Prisma.AttendanceRecordGetPayload<{
  select: typeof attendanceSelectFields;
}>;

function formatAttendanceResponse(r: SelectedAttendance) {
  return {
    id: r.id,
    tenantId: r.tenantId,
    employeeId: r.employeeId,
    employeeCode: r.employee.employeeCode,
    employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
    branchId: r.branchId,
    branchName: r.branch?.branchName ?? "Main Branch",
    date: toIsoDateString(r.attendanceDate),
    checkInAt: r.checkInAt,
    checkOutAt: r.checkOutAt,
    status: r.status,
    locationStatus: r.locationStatus,
    coordinates:
      r.checkInLat !== null && r.checkInLng !== null
        ? { lat: Number(r.checkInLat), lng: Number(r.checkInLng) }
        : null,
    checkOutCoordinates:
      r.checkOutLat !== null && r.checkOutLng !== null
        ? { lat: Number(r.checkOutLat), lng: Number(r.checkOutLng) }
        : null,
    correctionStatus: r.correctionStatus,
    correctionReason: r.correctionReason,
    requestedCheckOutAt: r.requestedCheckOutAt,
    correctionReviewedByName: r.correctionReviewedBy
      ? `${r.correctionReviewedBy.firstName} ${r.correctionReviewedBy.lastName}`.trim()
      : null,
    correctionReviewedAt: r.correctionReviewedAt,
    correctionRemarks: r.correctionRemarks,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export async function listAttendanceRecords(
  actor: TenantRequestContext,
  filters: ListAttendanceFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "attendance", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  let ownershipWhere: Prisma.AttendanceRecordWhereInput = {};
  if (filters.ownership === "mine") {
    ownershipWhere = { employeeId: actor.userId };
  } else if (filters.ownership === "team") {
    ownershipWhere = { employeeId: { not: actor.userId } };
  }

  const where: Prisma.AttendanceRecordWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.AttendanceRecordWhereInput),
    ...ownershipWhere,
    ...(filters.date ? { attendanceDate: parseIsoDateOnly(filters.date, "date") } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.correctionStatus ? { correctionStatus: filters.correctionStatus } : {}),
    ...(q
      ? {
          OR: [
            { employee: { firstName: { contains: q, mode: "insensitive" } } },
            { employee: { lastName: { contains: q, mode: "insensitive" } } },
            { branch: { branchName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where,
      orderBy: [{ attendanceDate: "desc" }, { checkInAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: attendanceSelectFields,
    }),
    prisma.attendanceRecord.count({ where }),
  ]);

  return {
    items: items.map(formatAttendanceResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function checkInAttendance(
  actor: TenantRequestContext,
  input: {
    date?: string;
    locationStatus?: AttendanceLocationStatus;
    lat?: number | null;
    lng?: number | null;
    isLateArrival?: boolean;
  }
) {
  const { tenantId, userId } = actor;
  const user = await validateActiveTenantUser(tenantId, userId, "Employee");
  const dateIso = input.date ?? getTodayIsoDateUtc();
  const attendanceDate = parseIsoDateOnly(dateIso, "date");

  // Block check-in if employee has an approved FULL_DAY leave covering dateIso
  const approvedFullDayLeave = await prisma.leaveRequest.findFirst({
    where: {
      tenantId,
      employeeId: userId,
      status: "APPROVED",
      dayMode: "FULL_DAY",
      fromDate: { lte: attendanceDate },
      toDate: { gte: attendanceDate },
    },
    select: { id: true, leaveCode: true },
  });
  if (approvedFullDayLeave) {
    throw new ConflictError(
      `Cannot check in while on approved full-day leave (${approvedFullDayLeave.leaveCode})`
    );
  }

  const existing = await prisma.attendanceRecord.findUnique({
    where: {
      tenantId_employeeId_attendanceDate: {
        tenantId,
        employeeId: userId,
        attendanceDate,
      },
    },
  });
  if (existing) {
    throw new ConflictError(`Attendance already checked in for ${dateIso}`);
  }

  const now = new Date();
  const status: ShiftAttendanceStatus = input.isLateArrival ? "LATE_ARRIVAL" : "PRESENT";

  const created = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.create({
      data: {
        tenantId,
        employeeId: userId,
        branchId: user.branchId ?? null,
        attendanceDate,
        checkInAt: now,
        status,
        locationStatus: input.locationStatus ?? "VERIFIED",
        checkInLat: input.lat ?? null,
        checkInLng: input.lng ?? null,
      },
      select: attendanceSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "ATTENDANCE_CHECK_IN",
        module: "attendance",
        entityType: "AttendanceRecord",
        entityId: rec.id,
        newValues: {
          date: dateIso,
          status,
          locationStatus: rec.locationStatus,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return rec;
  });

  return formatAttendanceResponse(created);
}

export async function checkOutAttendance(
  actor: TenantRequestContext,
  input: {
    date?: string;
    lat?: number | null;
    lng?: number | null;
    earlyCheckOut?: boolean;
  }
) {
  const { tenantId, userId } = actor;
  const dateIso = input.date ?? getTodayIsoDateUtc();
  const attendanceDate = parseIsoDateOnly(dateIso, "date");

  const existing = await prisma.attendanceRecord.findUnique({
    where: {
      tenantId_employeeId_attendanceDate: {
        tenantId,
        employeeId: userId,
        attendanceDate,
      },
    },
  });
  if (!existing) {
    throw new NotFoundError(`No active check-in found for ${dateIso}`);
  }
  if (existing.checkOutAt) {
    throw new ConflictError(`Already checked out for ${dateIso}`);
  }

  const now = new Date();
  const nextStatus: ShiftAttendanceStatus = input.earlyCheckOut
    ? "EARLY_CHECK_OUT"
    : "CHECKED_OUT";

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.update({
      where: { tenantId_id: { tenantId, id: existing.id } },
      data: {
        checkOutAt: now,
        status: nextStatus,
        checkOutLat: input.lat ?? null,
        checkOutLng: input.lng ?? null,
      },
      select: attendanceSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "ATTENDANCE_CHECK_OUT",
        module: "attendance",
        entityType: "AttendanceRecord",
        entityId: rec.id,
        newValues: { date: dateIso, status: nextStatus } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return rec;
  });

  return formatAttendanceResponse(updated);
}

export async function requestAttendanceCorrection(
  actor: TenantRequestContext,
  recordId: string,
  input: { requestedCheckOutAt: string; reason: string }
) {
  const { tenantId, userId } = actor;
  const existing = await prisma.attendanceRecord.findFirst({
    where: { id: recordId, tenantId, employeeId: userId },
  });
  if (!existing) {
    throw new NotFoundError("Attendance record not found");
  }
  if (existing.correctionStatus === "PENDING") {
    throw new ConflictError("A correction request is already pending for this record");
  }

  const requestedCheckOutAt = new Date(input.requestedCheckOutAt);
  if (Number.isNaN(requestedCheckOutAt.getTime())) {
    throw new BadRequestError("Invalid requestedCheckOutAt timestamp");
  }
  if (requestedCheckOutAt <= existing.checkInAt) {
    throw new BadRequestError("Requested check-out time must be after check-in time");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.update({
      where: { tenantId_id: { tenantId, id: recordId } },
      data: {
        correctionStatus: "PENDING",
        correctionReason: input.reason.trim(),
        requestedCheckOutAt,
      },
      select: attendanceSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "ATTENDANCE_CORRECTION_REQUESTED",
        module: "attendance",
        entityType: "AttendanceRecord",
        entityId: recordId,
        newValues: {
          requestedCheckOutAt: requestedCheckOutAt.toISOString(),
          reason: input.reason.trim(),
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return rec;
  });

  return formatAttendanceResponse(updated);
}

export async function reviewAttendanceCorrection(
  actor: TenantRequestContext,
  recordId: string,
  input: { decision: "APPROVED" | "REJECTED"; remarks?: string | null }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "attendance", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor);

  const existing = await prisma.attendanceRecord.findFirst({
    where: {
      id: recordId,
      tenantId,
      ...(scopeWhere as Prisma.AttendanceRecordWhereInput),
    },
  });
  if (!existing) {
    throw new NotFoundError("Attendance record not found");
  }
  if (existing.correctionStatus !== "PENDING") {
    throw new BadRequestError("No pending correction request found on this attendance record");
  }

  // Self-approval rule: users cannot approve their own attendance correction unless COMPANY_SUPER_ADMIN
  assertNotSelfApproval(actor, existing.employeeId, "attendance correction");

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.update({
      where: { tenantId_id: { tenantId, id: recordId } },
      data: {
        correctionStatus: input.decision,
        correctionReviewedById: actor.userId,
        correctionReviewedAt: new Date(),
        correctionRemarks: input.remarks?.trim() || null,
        ...(input.decision === "APPROVED" && existing.requestedCheckOutAt
          ? {
              checkOutAt: existing.requestedCheckOutAt,
              status: "CHECKED_OUT",
            }
          : {}),
      },
      select: attendanceSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: `ATTENDANCE_CORRECTION_${input.decision}`,
        module: "attendance",
        entityType: "AttendanceRecord",
        entityId: recordId,
        newValues: {
          decision: input.decision,
          remarks: input.remarks?.trim() || null,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return rec;
  });

  return formatAttendanceResponse(updated);
}

export async function getMyAttendanceStatus(
  actor: TenantRequestContext,
  dateInput?: string
) {
  const { tenantId, userId, roleCodes } = actor;
  const { dateIso, targetDate } = resolveShiftTargetDate(dateInput);

  const [record, approvedLeave] = await Promise.all([
    prisma.attendanceRecord.findUnique({
      where: {
        tenantId_employeeId_attendanceDate: {
          tenantId,
          employeeId: userId,
          attendanceDate: targetDate,
        },
      },
      select: attendanceSelectFields,
    }),
    prisma.leaveRequest.findFirst({
      where: {
        tenantId,
        employeeId: userId,
        status: "APPROVED",
        dayMode: "FULL_DAY",
        fromDate: { lte: targetDate },
        toDate: { gte: targetDate },
      },
      select: { id: true, leaveCode: true, leaveType: true, fromDate: true, toDate: true },
    }),
  ]);

  const shiftState = !record
    ? ("NOT_CHECKED_IN" as const)
    : record.checkOutAt
      ? ("CHECKED_OUT" as const)
      : ("CHECKED_IN" as const);

  return {
    date: dateIso,
    shiftState,
    isShiftGated: isShiftGatedExecutive(roleCodes),
    record: record ? formatAttendanceResponse(record) : null,
    approvedLeave: approvedLeave
      ? {
          id: approvedLeave.id,
          leaveCode: approvedLeave.leaveCode,
          leaveType: approvedLeave.leaveType,
          fromDate: toIsoDateString(approvedLeave.fromDate),
          toDate: toIsoDateString(approvedLeave.toDate),
        }
      : null,
  };
}
