import type { Prisma } from "../../generated/prisma/client.js";
import type {
  LeaveDayMode,
  LeaveRequestStatus,
  LeaveType,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertNotSelfApproval,
  buildScopedWhere,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
} from "../crm/crmShared.js";
import { emitTenantNotifications } from "../notifications/notifications.service.js";

export interface CreateLeaveRequestInput {
  leaveType: LeaveType;
  customLeaveType?: string | null;
  dayMode?: LeaveDayMode;
  fromDate: string;
  toDate: string;
  reason: string;
  handoverNote?: string | null;
}

export interface ListLeavesFilters {
  q?: string;
  tab?: "mine" | "approvals" | "all";
  status?: "all" | LeaveRequestStatus;
  leaveType?: "all" | LeaveType;
  page?: number;
  pageSize?: number;
}

export interface TaskAdjustmentChoice {
  taskId: string;
  action: "reschedule" | "reassign" | "keep";
  newDueDate?: string;
  newAssigneeId?: string;
}

const leaveSelectFields = {
  id: true,
  tenantId: true,
  leaveCode: true,
  employeeId: true,
  branchId: true,
  leaveType: true,
  customLeaveType: true,
  dayMode: true,
  fromDate: true,
  toDate: true,
  daysCount: true,
  reason: true,
  handoverNote: true,
  status: true,
  reviewedByUserId: true,
  reviewedAt: true,
  reviewRemarks: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { id: true, firstName: true, lastName: true, designation: true } },
  reviewedByUser: { select: { id: true, firstName: true, lastName: true } },
  branch: { select: { id: true, branchName: true } },
} satisfies Prisma.LeaveRequestSelect;

type SelectedLeave = Prisma.LeaveRequestGetPayload<{ select: typeof leaveSelectFields }>;

function formatLeaveResponse(l: SelectedLeave) {
  return {
    id: l.id,
    tenantId: l.tenantId,
    leaveCode: l.leaveCode,
    employeeId: l.employeeId,
    employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
    designation: l.employee.designation,
    branchId: l.branchId,
    branchName: l.branch?.branchName ?? null,
    leaveType: l.leaveType,
    customLeaveType: l.customLeaveType,
    dayMode: l.dayMode,
    fromDate: toIsoDateString(l.fromDate),
    toDate: toIsoDateString(l.toDate),
    daysCount: Number(l.daysCount),
    reason: l.reason,
    handoverNote: l.handoverNote,
    status: l.status,
    reviewedByUserId: l.reviewedByUserId,
    reviewedByName: l.reviewedByUser
      ? `${l.reviewedByUser.firstName} ${l.reviewedByUser.lastName}`.trim()
      : null,
    reviewedAt: l.reviewedAt,
    reviewRemarks: l.reviewRemarks,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}

export async function getConflictingTasksForEmployee(
  tenantId: string,
  employeeId: string,
  fromDateIso: string,
  toDateIso: string
) {
  const fromDate = parseIsoDateOnly(fromDateIso, "fromDate");
  const toDate = parseIsoDateOnly(toDateIso, "toDate");
  if (toDate < fromDate) {
    throw new BadRequestError("toDate must be on or after fromDate");
  }

  const tasks = await prisma.task.findMany({
    where: {
      tenantId,
      assigneeId: employeeId,
      status: { not: "COMPLETED" },
      dueDate: { gte: fromDate, lte: toDate },
    },
    orderBy: { dueDate: "asc" },
    select: {
      id: true,
      taskCode: true,
      title: true,
      priority: true,
      status: true,
      dueDate: true,
      dueTime: true,
    },
  });

  return tasks.map((t) => ({
    ...t,
    dueDate: toIsoDateString(t.dueDate),
  }));
}

export async function requestLeave(
  actor: TenantRequestContext,
  input: CreateLeaveRequestInput
) {
  const { tenantId, userId } = actor;
  const user = await validateActiveTenantUser(tenantId, userId, "Employee");

  const fromDate = parseIsoDateOnly(input.fromDate, "fromDate");
  const toDate = parseIsoDateOnly(input.toDate, "toDate");
  if (toDate < fromDate) {
    throw new BadRequestError("toDate cannot be earlier than fromDate");
  }

  const dayMode: LeaveDayMode = input.dayMode ?? "FULL_DAY";
  const isHalfDay =
    dayMode === "HALF_DAY" || dayMode === "FIRST_HALF" || dayMode === "SECOND_HALF";
  if (isHalfDay && input.fromDate !== input.toDate) {
    throw new BadRequestError("Half-day leave must start and end on the same date");
  }

  if (input.leaveType === "OTHER" && !input.customLeaveType?.trim()) {
    throw new BadRequestError("customLeaveType is required when leaveType is OTHER");
  }

  const calendarDays =
    Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;
  const daysCount = isHalfDay ? 0.5 : calendarDays;

  // Overlap guard against PENDING or APPROVED leaves for the same employee
  const overlapping = await prisma.leaveRequest.findFirst({
    where: {
      tenantId,
      employeeId: userId,
      status: { in: ["PENDING", "APPROVED"] },
      fromDate: { lte: toDate },
      toDate: { gte: fromDate },
    },
    select: { id: true, leaveCode: true, fromDate: true, toDate: true },
  });
  if (overlapping) {
    throw new ConflictError(
      `Leave dates overlap with an existing request (${overlapping.leaveCode}: ${toIsoDateString(
        overlapping.fromDate
      )} to ${toIsoDateString(overlapping.toDate)})`
    );
  }

  const conflictingTasks = await getConflictingTasksForEmployee(
    tenantId,
    userId,
    input.fromDate,
    input.toDate
  );

  const created = await prisma.$transaction(async (tx) => {
    const leaveCode = await nextTenantDocumentSequence(tx, tenantId, "LEAVE_REQUEST", "LVE-");

    const leave = await tx.leaveRequest.create({
      data: {
        tenantId,
        leaveCode,
        employeeId: userId,
        branchId: user.branchId ?? null,
        leaveType: input.leaveType,
        customLeaveType: input.customLeaveType?.trim() || null,
        dayMode,
        fromDate,
        toDate,
        daysCount,
        reason: input.reason.trim(),
        handoverNote: input.handoverNote?.trim() || null,
        status: "PENDING",
      },
      select: leaveSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "LEAVE_REQUESTED",
        module: "leaves",
        entityType: "LeaveRequest",
        entityId: leave.id,
        newValues: {
          leaveCode,
          leaveType: input.leaveType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          daysCount,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return leave;
  });

  return {
    ...formatLeaveResponse(created),
    conflictingTasks,
  };
}

export async function listLeaveRequests(
  actor: TenantRequestContext,
  filters: ListLeavesFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leaves", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  let tabWhere: Prisma.LeaveRequestWhereInput = {};
  if (filters.tab === "mine") {
    tabWhere = { employeeId: actor.userId };
  } else if (filters.tab === "approvals") {
    tabWhere = { status: "PENDING", employeeId: { not: actor.userId } };
  }

  const where: Prisma.LeaveRequestWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.LeaveRequestWhereInput),
    ...tabWhere,
    ...(filters.status && filters.status !== "all" ? { status: filters.status } : {}),
    ...(filters.leaveType && filters.leaveType !== "all"
      ? { leaveType: filters.leaveType }
      : {}),
    ...(q
      ? {
          OR: [
            { leaveCode: { contains: q, mode: "insensitive" } },
            { reason: { contains: q, mode: "insensitive" } },
            { employee: { firstName: { contains: q, mode: "insensitive" } } },
            { employee: { lastName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total, myApproved] = await Promise.all([
    prisma.leaveRequest.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: leaveSelectFields,
    }),
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.findMany({
      where: { tenantId, employeeId: actor.userId, status: "APPROVED" },
      select: { leaveType: true, daysCount: true },
    }),
  ]);

  // Standard annual quota calculation helper
  const year = new Date().getUTCFullYear();
  const balanceRow = await prisma.leaveBalance.findUnique({
    where: {
      tenantId_employeeId_year: { tenantId, employeeId: actor.userId, year },
    },
  });
  const quota = {
    CASUAL: balanceRow ? Number(balanceRow.casualTotal) : 12,
    SICK: balanceRow ? Number(balanceRow.sickTotal) : 8,
    EARNED: balanceRow ? Number(balanceRow.earnedTotal) : 15,
  };

  const usedByType = { CASUAL: 0, SICK: 0, EARNED: 0, OTHER: 0 };
  for (const l of myApproved) {
    const days = Number(l.daysCount);
    if (l.leaveType === "CASUAL") usedByType.CASUAL += days;
    else if (l.leaveType === "SICK") usedByType.SICK += days;
    else if (l.leaveType === "EARNED") usedByType.EARNED += days;
    else usedByType.OTHER += days;
  }

  return {
    items: items.map(formatLeaveResponse),
    myUsedDays: usedByType,
    myBalances: {
      year,
      quota,
      used: usedByType,
      remaining: {
        CASUAL: Math.max(0, Number((quota.CASUAL - usedByType.CASUAL).toFixed(1))),
        SICK: Math.max(0, Number((quota.SICK - usedByType.SICK).toFixed(1))),
        EARNED: Math.max(0, Number((quota.EARNED - usedByType.EARNED).toFixed(1))),
      },
    },
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function reviewLeaveRequest(
  actor: TenantRequestContext,
  leaveId: string,
  input: {
    decision: "APPROVED" | "REJECTED";
    reviewRemarks?: string | null;
    taskAdjustments?: TaskAdjustmentChoice[];
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leaves", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor);

  const existing = await prisma.leaveRequest.findFirst({
    where: {
      id: leaveId,
      tenantId,
      ...(scopeWhere as Prisma.LeaveRequestWhereInput),
    },
  });
  if (!existing) {
    throw new NotFoundError("Leave request not found");
  }
  if (existing.status !== "PENDING") {
    throw new BadRequestError(`Leave request is already ${existing.status.toLowerCase()}`);
  }

  // Self-approval rule: users cannot approve/reject their own leave unless COMPANY_SUPER_ADMIN
  assertNotSelfApproval(actor, existing.employeeId, "leave request");

  // Validate task adjustment targets upfront
  const adjustments = input.taskAdjustments ?? [];
  for (const adj of adjustments) {
    if (adj.action === "reschedule" && !adj.newDueDate) {
      throw new BadRequestError(`newDueDate is required when rescheduling task ${adj.taskId}`);
    }
    if (adj.action === "reassign") {
      if (!adj.newAssigneeId) {
        throw new BadRequestError(`newAssigneeId is required when reassigning task ${adj.taskId}`);
      }
      await validateActiveTenantUser(tenantId, adj.newAssigneeId, "Reassigned employee");
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const leave = await tx.leaveRequest.update({
      where: { tenantId_id: { tenantId, id: leaveId } },
      data: {
        status: input.decision,
        reviewedByUserId: actor.userId,
        reviewedAt: new Date(),
        reviewRemarks: input.reviewRemarks?.trim() || null,
      },
      select: leaveSelectFields,
    });

    if (input.decision === "APPROVED" && adjustments.length > 0) {
      for (const adj of adjustments) {
        if (adj.action === "keep") continue;

        const task = await tx.task.findFirst({
          where: {
            id: adj.taskId,
            tenantId,
            assigneeId: existing.employeeId,
            status: { not: "COMPLETED" },
          },
          select: { id: true, dueDate: true, assigneeId: true },
        });
        if (!task) {
          throw new BadRequestError(`Conflicting task ${adj.taskId} not found for employee`);
        }

        if (adj.action === "reschedule" && adj.newDueDate) {
          const nextDue = parseIsoDateOnly(adj.newDueDate, "newDueDate");
          await tx.task.update({
            where: { tenantId_id: { tenantId, id: task.id } },
            data: { dueDate: nextDue },
          });
        } else if (adj.action === "reassign" && adj.newAssigneeId) {
          const newEmp = await tx.user.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: adj.newAssigneeId } },
            select: { branchId: true },
          });
          await tx.task.update({
            where: { tenantId_id: { tenantId, id: task.id } },
            data: {
              assigneeId: adj.newAssigneeId,
              branchId: newEmp.branchId,
            },
          });
        }
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: `LEAVE_${input.decision}`,
        module: "leaves",
        entityType: "LeaveRequest",
        entityId: leaveId,
        newValues: {
          decision: input.decision,
          reviewRemarks: input.reviewRemarks?.trim() || null,
          adjustedTaskCount: adjustments.filter((a) => a.action !== "keep").length,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    await emitTenantNotifications(tx, {
      tenantId,
      userIds: [existing.employeeId],
      title: `Leave Request ${input.decision === "APPROVED" ? "Approved" : "Rejected"}`,
      message: `Your leave request ${existing.leaveCode} was ${input.decision.toLowerCase()}.`,
      category: "APPROVAL",
      targetRoute: "/leaves",
      requiredModule: "leaves",
      relatedEntityType: "LeaveRequest",
      relatedEntityId: leaveId,
    });

    return leave;
  });

  return formatLeaveResponse(updated);
}

export async function cancelLeaveRequest(
  actor: TenantRequestContext,
  leaveId: string
) {
  const { tenantId, userId } = actor;
  const existing = await prisma.leaveRequest.findFirst({
    where: { id: leaveId, tenantId },
  });
  if (!existing) {
    throw new NotFoundError("Leave request not found");
  }
  if (
    existing.employeeId !== userId &&
    !actor.roleCodes.includes("COMPANY_SUPER_ADMIN")
  ) {
    throw new ForbiddenError("You can only cancel your own leave requests");
  }
  if (existing.status !== "PENDING") {
    throw new BadRequestError("Only pending leave requests can be cancelled");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const leave = await tx.leaveRequest.update({
      where: { tenantId_id: { tenantId, id: leaveId } },
      data: { status: "CANCELLED" },
      select: leaveSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId,
        action: "LEAVE_CANCELLED",
        module: "leaves",
        entityType: "LeaveRequest",
        entityId: leaveId,
        ipAddress: actor.ipAddress,
      },
    });

    return leave;
  });

  return formatLeaveResponse(updated);
}

export async function getLeaveBalanceForEmployee(
  actor: TenantRequestContext,
  employeeId?: string,
  year = new Date().getUTCFullYear()
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leaves", ["crm"]);
  const targetUserId = employeeId ?? actor.userId;
  if (targetUserId !== actor.userId && scope.level === "OWN") {
    throw new ForbiddenError("You can only view your own leave balance");
  }
  await validateActiveTenantUser(tenantId, targetUserId, "Employee");

  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const endOfYear = new Date(Date.UTC(year, 11, 31));

  const [balanceRow, approved] = await Promise.all([
    prisma.leaveBalance.findUnique({
      where: {
        tenantId_employeeId_year: { tenantId, employeeId: targetUserId, year },
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        tenantId,
        employeeId: targetUserId,
        status: "APPROVED",
        fromDate: { gte: startOfYear, lte: endOfYear },
      },
      select: { leaveType: true, daysCount: true },
    }),
  ]);

  const quota = {
    CASUAL: balanceRow ? Number(balanceRow.casualTotal) : 12,
    SICK: balanceRow ? Number(balanceRow.sickTotal) : 8,
    EARNED: balanceRow ? Number(balanceRow.earnedTotal) : 15,
  };
  const used = { CASUAL: 0, SICK: 0, EARNED: 0, OTHER: 0 };
  for (const row of approved) {
    const d = Number(row.daysCount);
    if (row.leaveType === "CASUAL") used.CASUAL += d;
    else if (row.leaveType === "SICK") used.SICK += d;
    else if (row.leaveType === "EARNED") used.EARNED += d;
    else used.OTHER += d;
  }

  return {
    employeeId: targetUserId,
    year,
    quota,
    used,
    remaining: {
      CASUAL: Math.max(0, Number((quota.CASUAL - used.CASUAL).toFixed(1))),
      SICK: Math.max(0, Number((quota.SICK - used.SICK).toFixed(1))),
      EARNED: Math.max(0, Number((quota.EARNED - used.EARNED).toFixed(1))),
    },
  };
}

export async function upsertLeaveBalance(
  actor: TenantRequestContext,
  input: {
    employeeId: string;
    year: number;
    casualTotal: number;
    sickTotal: number;
    earnedTotal: number;
  }
) {
  const { tenantId } = actor;
  await validateActiveTenantUser(tenantId, input.employeeId, "Employee");

  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.leaveBalance.upsert({
      where: {
        tenantId_employeeId_year: {
          tenantId,
          employeeId: input.employeeId,
          year: input.year,
        },
      },
      create: {
        tenantId,
        employeeId: input.employeeId,
        year: input.year,
        casualTotal: input.casualTotal,
        sickTotal: input.sickTotal,
        earnedTotal: input.earnedTotal,
      },
      update: {
        casualTotal: input.casualTotal,
        sickTotal: input.sickTotal,
        earnedTotal: input.earnedTotal,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "LEAVE_BALANCE_UPDATED",
        module: "leaves",
        entityType: "LeaveBalance",
        entityId: row.id,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return row;
  });

  return {
    id: saved.id,
    employeeId: saved.employeeId,
    year: saved.year,
    casualTotal: Number(saved.casualTotal),
    sickTotal: Number(saved.sickTotal),
    earnedTotal: Number(saved.earnedTotal),
  };
}
