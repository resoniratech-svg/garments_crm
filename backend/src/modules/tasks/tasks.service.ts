import type { Prisma } from "../../generated/prisma/client.js";
import type {
  TaskPriority,
  TaskReviewStatus,
  TaskStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  assertNotSelfApproval,
  buildScopedWhere,
  getTodayIsoDateUtc,
  nextTenantDocumentSequence,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
  validateOptionalTenantBranch,
  validateOptionalTenantFile,
} from "../crm/crmShared.js";
import { emitTenantNotifications } from "../notifications/notifications.service.js";

export interface CreateTasksInput {
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  dueDate: string;
  dueTime?: string | null;
  assigneeIds: string[];
  customerId?: string | null;
  leadId?: string | null;
  attachmentFileId?: string | null;
  attachmentName?: string | null;
  reminderSet?: boolean;
  expectedMinutes?: number | null;
}

export interface ListTasksFilters {
  q?: string;
  ownership?: "all" | "mine" | "team";
  status?: "all" | "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE";
  priority?: TaskPriority;
  assigneeId?: string;
  page?: number;
  pageSize?: number;
}

const taskSelectFields = {
  id: true,
  tenantId: true,
  taskCode: true,
  title: true,
  description: true,
  priority: true,
  status: true,
  dueDate: true,
  dueTime: true,
  assigneeId: true,
  branchId: true,
  customerId: true,
  leadId: true,
  attachmentFileId: true,
  attachmentName: true,
  progressNote: true,
  completionRemarks: true,
  reviewStatus: true,
  reviewedByUserId: true,
  reviewedAt: true,
  reminderSet: true,
  expectedMinutes: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { id: true, firstName: true, lastName: true, designation: true } },
  createdByUser: { select: { id: true, firstName: true, lastName: true } },
  reviewedByUser: { select: { id: true, firstName: true, lastName: true } },
  customer: { select: { id: true, customerCode: true, businessName: true } },
  lead: { select: { id: true, leadCode: true, leadName: true } },
  branch: { select: { id: true, branchName: true } },
} satisfies Prisma.TaskSelect;

type SelectedTask = Prisma.TaskGetPayload<{ select: typeof taskSelectFields }>;

function deriveTaskStatus(
  status: TaskStatus,
  dueDate: Date,
  todayIso = getTodayIsoDateUtc()
): "PENDING" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE" {
  if (status === "COMPLETED") return "COMPLETED";
  return toIsoDateString(dueDate) < todayIso ? "OVERDUE" : status;
}

function formatTaskResponse(t: SelectedTask) {
  const dueDateIso = toIsoDateString(t.dueDate);
  return {
    id: t.id,
    tenantId: t.tenantId,
    taskCode: t.taskCode,
    title: t.title,
    description: t.description,
    priority: t.priority,
    status: t.status,
    derivedStatus: deriveTaskStatus(t.status, t.dueDate),
    dueDate: dueDateIso,
    dueTime: t.dueTime,
    assigneeId: t.assigneeId,
    assigneeName: `${t.assignee.firstName} ${t.assignee.lastName}`.trim(),
    branchId: t.branchId,
    branchName: t.branch?.branchName ?? null,
    customerId: t.customerId,
    customerName: t.customer?.businessName ?? null,
    leadId: t.leadId,
    leadName: t.lead?.leadName ?? null,
    attachmentFileId: t.attachmentFileId,
    attachmentName: t.attachmentName,
    progressNote: t.progressNote,
    completionRemarks: t.completionRemarks,
    reviewStatus: t.reviewStatus,
    reviewedByUserId: t.reviewedByUserId,
    reviewedByName: t.reviewedByUser
      ? `${t.reviewedByUser.firstName} ${t.reviewedByUser.lastName}`.trim()
      : null,
    reviewedAt: t.reviewedAt,
    reminderSet: t.reminderSet,
    expectedMinutes: t.expectedMinutes,
    createdByUserId: t.createdByUserId,
    createdByName: `${t.createdByUser.firstName} ${t.createdByUser.lastName}`.trim(),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Multi-assignee creation without Teams/Departments tables:
 * Creates one Task row per unique active assignee in a single DB transaction.
 */
export async function createTasks(
  actor: TenantRequestContext,
  input: CreateTasksInput
) {
  const { tenantId } = actor;
  const uniqueAssigneeIds = Array.from(new Set(input.assigneeIds));
  if (uniqueAssigneeIds.length === 0) {
    throw new BadRequestError("At least one assignee is required");
  }

  const assignees = await Promise.all(
    uniqueAssigneeIds.map((uid) => validateActiveTenantUser(tenantId, uid, "Assignee"))
  );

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

  const attachmentFile = await validateOptionalTenantFile(tenantId, input.attachmentFileId);
  const dueDate = parseIsoDateOnly(input.dueDate, "dueDate");
  const reminderSet = input.reminderSet !== false;
  const dueTime = input.dueTime ?? "17:00";

  const createdTasks = await prisma.$transaction(async (tx) => {
    const results: SelectedTask[] = [];

    for (const assignee of assignees) {
      await validateOptionalTenantBranch(tenantId, assignee.branchId);
      const recentDuplicate = await tx.task.findFirst({
        where: {
          tenantId,
          createdByUserId: actor.userId,
          assigneeId: assignee.id,
          title: input.title.trim(),
          dueDate,
          dueTime,
          customerId: input.customerId ?? null,
          status: "PENDING",
          createdAt: { gte: new Date(Date.now() - 10_000) },
        },
        orderBy: { createdAt: "desc" },
        select: taskSelectFields,
      });
      if (recentDuplicate) {
        results.push(recentDuplicate);
        continue;
      }

      const taskCode = await nextTenantDocumentSequence(tx, tenantId, "TASK", "TSK-");

      const task = await tx.task.create({
        data: {
          tenantId,
          taskCode,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          priority: input.priority ?? "MEDIUM",
          status: "PENDING",
          dueDate,
          dueTime,
          assigneeId: assignee.id,
          branchId: assignee.branchId ?? null,
          customerId: input.customerId ?? null,
          leadId: input.leadId ?? null,
          attachmentFileId: attachmentFile?.id ?? null,
          attachmentName:
            input.attachmentName?.trim() || attachmentFile?.originalFileName || null,
          reminderSet,
          expectedMinutes: input.expectedMinutes ?? null,
          createdByUserId: actor.userId,
        },
        select: taskSelectFields,
      });

      if (reminderSet) {
        const cleanTime = /^\d{2}:\d{2}$/.test(dueTime) ? dueTime : "17:00";
        await tx.reminder.create({
          data: {
            tenantId,
            userId: assignee.id,
            title: `Task Due: ${task.title}`,
            description: task.description,
            relatedEntityType: "TASK",
            relatedEntityId: task.id,
            scheduledAt: new Date(`${input.dueDate}T${cleanTime}:00.000Z`),
            status: "PENDING",
          },
        });
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "TASK_CREATED",
          module: "tasks",
          entityType: "Task",
          entityId: task.id,
          newValues: {
            taskCode,
            title: task.title,
            assigneeId: assignee.id,
            dueDate: input.dueDate,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      await emitTenantNotifications(tx, {
        tenantId,
        userIds: [assignee.id],
        title: `New Task Assigned: ${task.title}`,
        message: `Task ${taskCode} is due on ${input.dueDate}.`,
        category: "TASK",
        targetRoute: "/tasks",
        requiredModule: "tasks",
        relatedEntityType: "Task",
        relatedEntityId: task.id,
      });

      results.push(task);
    }

    return results;
  });

  return createdTasks.map(formatTaskResponse);
}

export async function listTasks(
  actor: TenantRequestContext,
  filters: ListTasksFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "tasks", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "assigneeId", "branchId", actor, "createdByUserId");
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const today = parseIsoDateOnly(getTodayIsoDateUtc(), "today");

  let ownershipWhere: Prisma.TaskWhereInput = {};
  if (filters.ownership === "mine") {
    ownershipWhere = { assigneeId: actor.userId };
  } else if (filters.ownership === "team") {
    ownershipWhere = { assigneeId: { not: actor.userId } };
  }

  let statusWhere: Prisma.TaskWhereInput = {};
  if (filters.status === "OVERDUE") {
    statusWhere = { status: { not: "COMPLETED" }, dueDate: { lt: today } };
  } else if (filters.status === "PENDING" || filters.status === "IN_PROGRESS") {
    statusWhere = { status: filters.status, dueDate: { gte: today } };
  } else if (filters.status === "COMPLETED") {
    statusWhere = { status: "COMPLETED" };
  }

  const where: Prisma.TaskWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.TaskWhereInput),
    ...ownershipWhere,
    ...statusWhere,
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { taskCode: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { customer: { businessName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: taskSelectFields,
    }),
    prisma.task.count({ where }),
  ]);

  return {
    items: items.map(formatTaskResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function updateTaskProgress(
  actor: TenantRequestContext,
  taskId: string,
  input: {
    status: TaskStatus;
    progressNote?: string | null;
    completionRemarks?: string | null;
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "tasks", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "assigneeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.task.findFirst({
    where: { id: taskId, tenantId, ...(scopeWhere as Prisma.TaskWhereInput) },
    select: { id: true, status: true, assigneeId: true },
  });
  if (!existing) throw new NotFoundError("Task not found");

  const updated = await prisma.$transaction(async (tx) => {
    const task = await tx.task.update({
      where: { tenantId_id: { tenantId, id: taskId } },
      data: {
        status: input.status,
        ...(input.progressNote !== undefined
          ? { progressNote: input.progressNote?.trim() || null }
          : {}),
        ...(input.completionRemarks !== undefined
          ? { completionRemarks: input.completionRemarks?.trim() || null }
          : {}),
      },
      select: taskSelectFields,
    });

    if (input.status === "COMPLETED") {
      await tx.reminder.updateMany({
        where: { tenantId, relatedEntityType: "TASK", relatedEntityId: taskId, status: "PENDING" },
        data: { status: "DELIVERED", deliveredAt: new Date() },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "TASK_PROGRESS_UPDATED",
        module: "tasks",
        entityType: "Task",
        entityId: taskId,
        oldValues: { status: existing.status } as Prisma.InputJsonValue,
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return task;
  });

  return formatTaskResponse(updated);
}

export async function reviewTaskCompletion(
  actor: TenantRequestContext,
  taskId: string,
  input: {
    reviewStatus: Extract<TaskReviewStatus, "VERIFIED" | "FOLLOW_UP_REQUESTED">;
    remarks?: string | null;
  }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "tasks", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "assigneeId", "branchId", actor, "createdByUserId");

  const existing = await prisma.task.findFirst({
    where: { id: taskId, tenantId, ...(scopeWhere as Prisma.TaskWhereInput) },
    select: { id: true, status: true, assigneeId: true },
  });
  if (!existing) throw new NotFoundError("Task not found");

  if (existing.status !== "COMPLETED") {
    throw new BadRequestError("Only completed tasks can be reviewed");
  }

  // Self-approval rule: users cannot verify their own tasks except COMPANY_SUPER_ADMIN
  assertNotSelfApproval(actor, existing.assigneeId, "completed task");

  const nextStatus: TaskStatus =
    input.reviewStatus === "FOLLOW_UP_REQUESTED" ? "IN_PROGRESS" : "COMPLETED";

  const updated = await prisma.$transaction(async (tx) => {
    const task = await tx.task.update({
      where: { tenantId_id: { tenantId, id: taskId } },
      data: {
        status: nextStatus,
        reviewStatus: input.reviewStatus,
        reviewedByUserId: actor.userId,
        reviewedAt: new Date(),
        ...(input.remarks ? { completionRemarks: input.remarks.trim() } : {}),
      },
      select: taskSelectFields,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "TASK_REVIEWED",
        module: "tasks",
        entityType: "Task",
        entityId: taskId,
        newValues: {
          reviewStatus: input.reviewStatus,
          status: nextStatus,
          remarks: input.remarks ?? null,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return task;
  });

  return formatTaskResponse(updated);
}

export async function getTaskWorkloadSummary(actor: TenantRequestContext) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "tasks", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "assigneeId", "branchId", actor, "createdByUserId");
  const todayIso = getTodayIsoDateUtc();

  const tasks = await prisma.task.findMany({
    where: { tenantId, ...(scopeWhere as Prisma.TaskWhereInput) },
    select: {
      assigneeId: true,
      status: true,
      dueDate: true,
      reviewStatus: true,
      assignee: { select: { id: true, firstName: true, lastName: true, designation: true } },
    },
  });

  const byUser = new Map<
    string,
    {
      employeeId: string;
      employeeName: string;
      designation: string | null;
      active: number;
      dueToday: number;
      overdue: number;
      awaitingReview: number;
      completed: number;
    }
  >();

  for (const t of tasks) {
    const entry = byUser.get(t.assigneeId) ?? {
      employeeId: t.assigneeId,
      employeeName: `${t.assignee.firstName} ${t.assignee.lastName}`.trim(),
      designation: t.assignee.designation,
      active: 0,
      dueToday: 0,
      overdue: 0,
      awaitingReview: 0,
      completed: 0,
    };

    const dueIso = toIsoDateString(t.dueDate);
    if (t.status === "COMPLETED") {
      entry.completed += 1;
      if (t.reviewStatus === "NOT_REVIEWED") entry.awaitingReview += 1;
    } else {
      entry.active += 1;
      if (dueIso === todayIso) entry.dueToday += 1;
      if (dueIso < todayIso) entry.overdue += 1;
    }
    byUser.set(t.assigneeId, entry);
  }

  return Array.from(byUser.values());
}

export async function getTaskDailyReport(
  actor: TenantRequestContext,
  reportDateIso: string,
  employeeId?: string
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "tasks", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "assigneeId", "branchId", actor, "createdByUserId");
  const reportDate = parseIsoDateOnly(reportDateIso, "date");

  const tasks = await prisma.task.findMany({
    where: {
      tenantId,
      ...(scopeWhere as Prisma.TaskWhereInput),
      ...(employeeId ? { assigneeId: employeeId } : {}),
      OR: [
        { dueDate: reportDate },
        { status: { not: "COMPLETED" }, dueDate: { lt: reportDate } },
      ],
    },
    orderBy: [{ priority: "asc" }, { dueDate: "asc" }],
    select: taskSelectFields,
  });

  return {
    date: reportDateIso,
    items: tasks.map(formatTaskResponse),
  };
}
