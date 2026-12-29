import type { Prisma } from "../../generated/prisma/client.js";
import type {
  ActivityTargetType,
  CallOutcome,
  FollowUpSourceType,
  FollowUpStatus,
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
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
  validateActiveTenantUser,
  validateActivityTarget,
} from "../crm/crmShared.js";

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  CONNECTED: "Connected",
  NOT_CONNECTED: "Not Connected",
  BUSY: "Busy",
  NOT_REACHABLE: "Not Reachable",
  CALL_BACK_REQUIRED: "Call Back Required",
};

export interface CreateCallLogInput {
  targetType: ActivityTargetType;
  leadId?: string | null;
  customerId?: string | null;
  contactPerson?: string;
  phone?: string;
  employeeId?: string;
  outcome: CallOutcome;
  durationSeconds?: number;
  durationLabel?: string;
  remarks?: string | null;
  callDate?: string;
  followUpRequired?: boolean;
  followUpDate?: string;
  followUpTime?: string;
  followUpEmployeeId?: string;
  followUpNotes?: string | null;
  reminderSet?: boolean;
  linkedTaskId?: string | null;
}

export interface ListCallLogsFilters {
  q?: string;
  targetType?: ActivityTargetType;
  outcome?: CallOutcome;
  callDate?: string;
  leadId?: string;
  customerId?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateFollowUpInput {
  targetType: ActivityTargetType;
  leadId?: string | null;
  customerId?: string | null;
  assignedEmployeeId?: string;
  title: string;
  description?: string | null;
  dueDate: string;
  dueTime?: string | null;
  reminderSet?: boolean;
  sourceType?: FollowUpSourceType;
  sourceId?: string | null;
}

export interface ListFollowUpsFilters {
  targetType?: ActivityTargetType;
  leadId?: string;
  customerId?: string;
  status?: "all" | "PENDING" | "OVERDUE" | "COMPLETED" | "CANCELLED";
  assignedEmployeeId?: string;
  page?: number;
  pageSize?: number;
}

const callSelectFields = {
  id: true,
  tenantId: true,
  targetType: true,
  leadId: true,
  customerId: true,
  contactPerson: true,
  phone: true,
  employeeId: true,
  branchId: true,
  outcome: true,
  durationSeconds: true,
  durationLabel: true,
  remarks: true,
  callDate: true,
  calledAt: true,
  linkedFollowUpId: true,
  linkedTaskId: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: { id: true, firstName: true, lastName: true } },
  lead: { select: { id: true, leadCode: true, leadName: true, companyName: true } },
  customer: { select: { id: true, customerCode: true, businessName: true, contactPerson: true } },
  linkedFollowUp: {
    select: { id: true, title: true, dueDate: true, dueTime: true, status: true },
  },
} satisfies Prisma.CallLogSelect;

type SelectedCall = Prisma.CallLogGetPayload<{ select: typeof callSelectFields }>;

function deriveFollowUpStatus(
  status: FollowUpStatus,
  dueDate: Date,
  todayIso = getTodayIsoDateUtc()
): "PENDING" | "OVERDUE" | "COMPLETED" | "CANCELLED" {
  if (status === "COMPLETED") return "COMPLETED";
  if (status === "CANCELLED") return "CANCELLED";
  return toIsoDateString(dueDate) < todayIso ? "OVERDUE" : "PENDING";
}

function formatCallResponse(c: SelectedCall) {
  const employeeName = `${c.employee.firstName} ${c.employee.lastName}`.trim();
  const leadName = c.lead
    ? c.lead.companyName
      ? `${c.lead.leadName} (${c.lead.companyName})`
      : c.lead.leadName
    : null;
  const customerName = c.customer?.businessName ?? null;
  return {
    id: c.id,
    tenantId: c.tenantId,
    targetType: c.targetType,
    leadId: c.leadId,
    leadCode: c.lead?.leadCode ?? null,
    leadName,
    customerId: c.customerId,
    customerCode: c.customer?.customerCode ?? null,
    customerName,
    contactPerson: c.contactPerson,
    phone: c.phone,
    employeeId: c.employeeId,
    employeeName,
    branchId: c.branchId,
    outcome: c.outcome,
    outcomeLabel: CALL_OUTCOME_LABELS[c.outcome],
    durationSeconds: c.durationSeconds,
    durationLabel: c.durationLabel,
    remarks: c.remarks,
    callDate: toIsoDateString(c.callDate),
    calledAt: c.calledAt,
    linkedFollowUpId: c.linkedFollowUpId,
    linkedTaskId: c.linkedTaskId,
    linkedFollowUp: c.linkedFollowUp
      ? {
          ...c.linkedFollowUp,
          dueDate: toIsoDateString(c.linkedFollowUp.dueDate),
          derivedStatus: deriveFollowUpStatus(
            c.linkedFollowUp.status,
            c.linkedFollowUp.dueDate
          ),
        }
      : null,
    createdByUserId: c.createdByUserId,
    createdAt: c.createdAt,
  };
}

function buildScheduledTimestamp(dateIso: string, timeStr?: string | null): Date {
  const cleanTime = timeStr && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "11:00";
  return new Date(`${dateIso}T${cleanTime}:00.000Z`);
}

export async function createCallLog(
  actor: TenantRequestContext,
  input: CreateCallLogInput
) {
  const { tenantId } = actor;
  const { lead, customer } = await validateActivityTarget(
    tenantId,
    input.targetType,
    input.leadId,
    input.customerId
  );

  const employeeId = input.employeeId ?? actor.userId;
  const employee = await validateActiveTenantUser(tenantId, employeeId, "Call employee");
  const branchId = lead?.branchId ?? customer?.branchId ?? employee.branchId ?? null;

  if (input.linkedTaskId) {
    const taskExists = await prisma.task.findUnique({
      where: { tenantId_id: { tenantId, id: input.linkedTaskId } },
      select: { id: true },
    });
    if (!taskExists) {
      throw new BadRequestError("Referenced linkedTaskId does not belong to this tenant");
    }
  }

  const resolvedPhone = input.phone ?? lead?.phone ?? customer?.phone;
  if (!resolvedPhone || !/^[0-9]{10}$/.test(resolvedPhone)) {
    throw new BadRequestError(
      "Phone number must be exactly 10 digits (0-9 only, no country code or symbols)"
    );
  }

  const resolvedContactPerson =
    input.contactPerson?.trim() ||
    lead?.leadName ||
    customer?.contactPerson ||
    "Primary Contact";

  const callDateStr = input.callDate ?? getTodayIsoDateUtc();
  const callDate = parseIsoDateOnly(callDateStr, "callDate");

  const created = await prisma.$transaction(async (tx) => {
    let linkedFollowUpId: string | null = null;

    if (input.followUpRequired) {
      if (!input.followUpDate) {
        throw new BadRequestError("followUpDate is required when followUpRequired is true");
      }
      const fuDueDate = parseIsoDateOnly(input.followUpDate, "followUpDate");
      const fuAssigneeId = input.followUpEmployeeId ?? employeeId;
      if (fuAssigneeId !== employeeId) {
        await validateActiveTenantUser(tenantId, fuAssigneeId, "Follow-up assignee");
      }

      const entityTitle =
        input.targetType === "LEAD"
          ? lead!.leadName
          : customer!.businessName;
      const fuTitle = `Call back: ${entityTitle}`;
      const fuDesc =
        input.followUpNotes?.trim() ||
        input.remarks?.trim() ||
        `Follow-up from call (${CALL_OUTCOME_LABELS[input.outcome]}).`;

      let linkedReminderId: string | null = null;
      const reminderEnabled = input.reminderSet !== false;

      const followUp = await tx.crmFollowUp.create({
        data: {
          tenantId,
          targetType: input.targetType,
          leadId: input.targetType === "LEAD" ? lead!.id : null,
          customerId: input.targetType === "CUSTOMER" ? customer!.id : null,
          assignedEmployeeId: fuAssigneeId,
          branchId,
          title: fuTitle,
          description: fuDesc,
          dueDate: fuDueDate,
          dueTime: input.followUpTime ?? "11:00",
          status: "PENDING",
          reminderSet: reminderEnabled,
          sourceType: "CALL",
          createdByUserId: actor.userId,
        },
        select: { id: true },
      });

      if (reminderEnabled) {
        const reminder = await tx.reminder.create({
          data: {
            tenantId,
            userId: fuAssigneeId,
            title: fuTitle,
            description: fuDesc,
            relatedEntityType: "FOLLOW_UP",
            relatedEntityId: followUp.id,
            scheduledAt: buildScheduledTimestamp(input.followUpDate, input.followUpTime),
            status: "PENDING",
          },
          select: { id: true },
        });
        linkedReminderId = reminder.id;
        await tx.crmFollowUp.update({
          where: { tenantId_id: { tenantId, id: followUp.id } },
          data: { linkedReminderId },
        });
      }

      linkedFollowUpId = followUp.id;
    }

    const call = await tx.callLog.create({
      data: {
        tenantId,
        targetType: input.targetType,
        leadId: input.targetType === "LEAD" ? lead!.id : null,
        customerId: input.targetType === "CUSTOMER" ? customer!.id : null,
        contactPerson: resolvedContactPerson,
        phone: resolvedPhone,
        employeeId,
        branchId,
        outcome: input.outcome,
        durationSeconds: input.durationSeconds ?? 0,
        durationLabel: input.durationLabel?.trim() || "02m 00s",
        remarks: input.remarks?.trim() || null,
        callDate,
        linkedFollowUpId,
        linkedTaskId: input.linkedTaskId ?? null,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    if (linkedFollowUpId) {
      await tx.crmFollowUp.update({
        where: { tenantId_id: { tenantId, id: linkedFollowUpId } },
        data: { sourceId: call.id },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CALL_LOGGED",
        module: "calls",
        entityType: "CallLog",
        entityId: call.id,
        newValues: {
          targetType: input.targetType,
          leadId: lead?.id ?? null,
          customerId: customer?.id ?? null,
          outcome: input.outcome,
          linkedFollowUpId,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.callLog.findUniqueOrThrow({
      where: { id: call.id },
      select: callSelectFields,
    });
  });

  return formatCallResponse(created);
}

export async function listCallLogs(
  actor: TenantRequestContext,
  filters: ListCallLogsFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "calls", ["crm"]);
  const scopeWhere = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.CallLogWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.CallLogWhereInput),
    ...(filters.targetType ? { targetType: filters.targetType } : {}),
    ...(filters.outcome ? { outcome: filters.outcome } : {}),
    ...(filters.leadId ? { leadId: filters.leadId } : {}),
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(filters.callDate ? { callDate: parseIsoDateOnly(filters.callDate, "callDate") } : {}),
    ...(q
      ? {
          OR: [
            { contactPerson: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { remarks: { contains: q, mode: "insensitive" } },
            { customer: { businessName: { contains: q, mode: "insensitive" } } },
            { lead: { leadName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [items, total, allMatchingOutcomes] = await Promise.all([
    prisma.callLog.findMany({
      where,
      orderBy: { calledAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: callSelectFields,
    }),
    prisma.callLog.count({ where }),
    prisma.callLog.findMany({
      where,
      select: { outcome: true },
    }),
  ]);

  const connected = allMatchingOutcomes.filter((c) => c.outcome === "CONNECTED").length;
  const missed = allMatchingOutcomes.filter(
    (c) =>
      c.outcome === "NOT_CONNECTED" ||
      c.outcome === "NOT_REACHABLE" ||
      c.outcome === "BUSY"
  ).length;
  const callback = allMatchingOutcomes.filter((c) => c.outcome === "CALL_BACK_REQUIRED").length;
  const connectRate = total > 0 ? Math.round((connected / total) * 100) : 0;

  return {
    items: items.map(formatCallResponse),
    metrics: { total, connected, missed, callback, connectRate },
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

const followUpSelectFields = {
  id: true,
  tenantId: true,
  targetType: true,
  leadId: true,
  customerId: true,
  assignedEmployeeId: true,
  branchId: true,
  title: true,
  description: true,
  dueDate: true,
  dueTime: true,
  status: true,
  reminderSet: true,
  linkedReminderId: true,
  sourceType: true,
  sourceId: true,
  completedAt: true,
  completionNotes: true,
  completedByUserId: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
  lead: { select: { id: true, leadCode: true, leadName: true, companyName: true } },
  customer: { select: { id: true, customerCode: true, businessName: true } },
} satisfies Prisma.CrmFollowUpSelect;

type SelectedFollowUp = Prisma.CrmFollowUpGetPayload<{ select: typeof followUpSelectFields }>;

function formatFollowUpResponse(f: SelectedFollowUp) {
  const derivedStatus = deriveFollowUpStatus(f.status, f.dueDate);
  return {
    id: f.id,
    tenantId: f.tenantId,
    targetType: f.targetType,
    leadId: f.leadId,
    leadCode: f.lead?.leadCode ?? null,
    leadName: f.lead?.leadName ?? null,
    customerId: f.customerId,
    customerCode: f.customer?.customerCode ?? null,
    customerName: f.customer?.businessName ?? null,
    assignedEmployeeId: f.assignedEmployeeId,
    assignedEmployeeName: `${f.assignedEmployee.firstName} ${f.assignedEmployee.lastName}`.trim(),
    branchId: f.branchId,
    title: f.title,
    description: f.description,
    dueDate: toIsoDateString(f.dueDate),
    dueTime: f.dueTime,
    status: f.status,
    derivedStatus,
    reminderSet: f.reminderSet,
    linkedReminderId: f.linkedReminderId,
    sourceType: f.sourceType,
    sourceId: f.sourceId,
    completedAt: f.completedAt,
    completionNotes: f.completionNotes,
    createdByUserId: f.createdByUserId,
    createdAt: f.createdAt,
  };
}

export async function createFollowUp(
  actor: TenantRequestContext,
  input: CreateFollowUpInput
) {
  const { tenantId } = actor;
  const { lead, customer } = await validateActivityTarget(
    tenantId,
    input.targetType,
    input.leadId,
    input.customerId
  );

  const assignedEmployeeId = input.assignedEmployeeId ?? actor.userId;
  const emp = await validateActiveTenantUser(tenantId, assignedEmployeeId, "Assigned employee");
  const branchId = lead?.branchId ?? customer?.branchId ?? emp.branchId ?? null;
  const dueDate = parseIsoDateOnly(input.dueDate, "dueDate");
  const reminderSet = input.reminderSet !== false;

  const created = await prisma.$transaction(async (tx) => {
    const fu = await tx.crmFollowUp.create({
      data: {
        tenantId,
        targetType: input.targetType,
        leadId: input.targetType === "LEAD" ? lead!.id : null,
        customerId: input.targetType === "CUSTOMER" ? customer!.id : null,
        assignedEmployeeId,
        branchId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        dueDate,
        dueTime: input.dueTime ?? "11:00",
        status: "PENDING",
        reminderSet,
        sourceType: input.sourceType ?? "MANUAL",
        sourceId: input.sourceId ?? null,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    if (reminderSet) {
      const rem = await tx.reminder.create({
        data: {
          tenantId,
          userId: assignedEmployeeId,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          relatedEntityType: "FOLLOW_UP",
          relatedEntityId: fu.id,
          scheduledAt: buildScheduledTimestamp(input.dueDate, input.dueTime),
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
        action: "FOLLOW_UP_SCHEDULED",
        module: "calls",
        entityType: "CrmFollowUp",
        entityId: fu.id,
        newValues: {
          targetType: input.targetType,
          leadId: lead?.id ?? null,
          customerId: customer?.id ?? null,
          dueDate: input.dueDate,
          assignedEmployeeId,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.crmFollowUp.findUniqueOrThrow({
      where: { id: fu.id },
      select: followUpSelectFields,
    });
  });

  return formatFollowUpResponse(created);
}

export async function listFollowUps(
  actor: TenantRequestContext,
  filters: ListFollowUpsFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "calls", ["leads", "customers"]);
  const scopeWhere = buildScopedWhere(
    scope,
    "assignedEmployeeId",
    "branchId",
    actor,
    "createdByUserId"
  );
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const today = parseIsoDateOnly(getTodayIsoDateUtc(), "today");

  let statusWhere: Prisma.CrmFollowUpWhereInput = {};
  if (filters.status === "OVERDUE") {
    statusWhere = { status: "PENDING", dueDate: { lt: today } };
  } else if (filters.status === "PENDING") {
    statusWhere = { status: "PENDING", dueDate: { gte: today } };
  } else if (filters.status === "COMPLETED" || filters.status === "CANCELLED") {
    statusWhere = { status: filters.status };
  }

  const where: Prisma.CrmFollowUpWhereInput = {
    tenantId,
    ...(scopeWhere as Prisma.CrmFollowUpWhereInput),
    ...statusWhere,
    ...(filters.targetType ? { targetType: filters.targetType } : {}),
    ...(filters.leadId ? { leadId: filters.leadId } : {}),
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(filters.assignedEmployeeId ? { assignedEmployeeId: filters.assignedEmployeeId } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.crmFollowUp.findMany({
      where,
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: followUpSelectFields,
    }),
    prisma.crmFollowUp.count({ where }),
  ]);

  return {
    items: items.map(formatFollowUpResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function completeFollowUp(
  actor: TenantRequestContext,
  followUpId: string,
  completionNotes?: string | null
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "calls", ["leads", "customers"]);
  const scopeWhere = buildScopedWhere(
    scope,
    "assignedEmployeeId",
    "branchId",
    actor,
    "createdByUserId"
  );

  const existing = await prisma.crmFollowUp.findFirst({
    where: {
      id: followUpId,
      tenantId,
      ...(scopeWhere as Prisma.CrmFollowUpWhereInput),
    },
  });
  if (!existing) {
    throw new NotFoundError("Follow-up not found");
  }
  if (existing.status === "COMPLETED") {
    throw new BadRequestError("Follow-up is already completed");
  }
  if (existing.status === "CANCELLED") {
    throw new BadRequestError("Cancelled follow-ups cannot be completed");
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.crmFollowUp.update({
      where: { tenantId_id: { tenantId, id: followUpId } },
      data: {
        status: "COMPLETED",
        completedAt: now,
        completionNotes: completionNotes?.trim() || null,
        completedByUserId: actor.userId,
      },
    });

    if (existing.linkedReminderId) {
      await tx.reminder.updateMany({
        where: { tenantId, id: existing.linkedReminderId, status: "PENDING" },
        data: { status: "DELIVERED", deliveredAt: now },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FOLLOW_UP_COMPLETED",
        module: "calls",
        entityType: "CrmFollowUp",
        entityId: followUpId,
        newValues: {
          completionNotes: completionNotes?.trim() || null,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.crmFollowUp.findUniqueOrThrow({
      where: { id: followUpId },
      select: followUpSelectFields,
    });
  });

  return formatFollowUpResponse(updated);
}

export async function cancelFollowUp(
  actor: TenantRequestContext,
  followUpId: string,
  reason?: string | null
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "calls", ["leads", "customers"]);
  const scopeWhere = buildScopedWhere(
    scope,
    "assignedEmployeeId",
    "branchId",
    actor,
    "createdByUserId"
  );

  const existing = await prisma.crmFollowUp.findFirst({
    where: {
      id: followUpId,
      tenantId,
      ...(scopeWhere as Prisma.CrmFollowUpWhereInput),
    },
  });
  if (!existing) {
    throw new NotFoundError("Follow-up not found");
  }
  if (existing.status === "COMPLETED") {
    throw new BadRequestError("Completed follow-ups cannot be cancelled");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.crmFollowUp.update({
      where: { tenantId_id: { tenantId, id: followUpId } },
      data: {
        status: "CANCELLED",
        completionNotes: reason?.trim() || existing.completionNotes,
      },
    });

    if (existing.linkedReminderId) {
      await tx.reminder.updateMany({
        where: { tenantId, id: existing.linkedReminderId, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "FOLLOW_UP_CANCELLED",
        module: "calls",
        entityType: "CrmFollowUp",
        entityId: followUpId,
        newValues: { reason: reason?.trim() || null } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.crmFollowUp.findUniqueOrThrow({
      where: { id: followUpId },
      select: followUpSelectFields,
    });
  });

  return formatFollowUpResponse(updated);
}

export async function listLeadNotes(
  actor: TenantRequestContext,
  leadId: string
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leads", ["sales"]);
  const scopeWhere = buildScopedWhere(scope, "assignedEmployeeId", "branchId", actor, "createdByUserId");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, ...(scopeWhere as Prisma.LeadWhereInput) },
    select: { id: true },
  });
  if (!lead) {
    throw new NotFoundError("Lead not found");
  }

  const notes = await prisma.leadNote.findMany({
    where: { tenantId, leadId },
    orderBy: { createdAt: "desc" },
    include: {
      createdByUser: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  return notes.map((n) => ({
    id: n.id,
    leadId: n.leadId,
    title: n.title,
    description: n.description,
    createdByUserId: n.createdByUserId,
    createdByName: `${n.createdByUser.firstName} ${n.createdByUser.lastName}`.trim(),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  }));
}

export async function addLeadNote(
  actor: TenantRequestContext,
  leadId: string,
  input: { title?: string; description: string }
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leads", ["sales"]);
  const scopeWhere = buildScopedWhere(scope, "assignedEmployeeId", "branchId", actor, "createdByUserId");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, ...(scopeWhere as Prisma.LeadWhereInput) },
    select: { id: true },
  });
  if (!lead) {
    throw new NotFoundError("Lead not found");
  }

  const title = input.title?.trim() || "Lead Note";
  const description = input.description.trim();

  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.leadNote.create({
      data: {
        tenantId,
        leadId,
        title,
        description,
        createdByUserId: actor.userId,
      },
      include: {
        createdByUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "LEAD_NOTE_ADDED",
        module: "leads",
        entityType: "LeadNote",
        entityId: created.id,
        newValues: { leadId, title } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return created;
  });

  return {
    id: note.id,
    leadId: note.leadId,
    title: note.title,
    description: note.description,
    createdByUserId: note.createdByUserId,
    createdByName: `${note.createdByUser.firstName} ${note.createdByUser.lastName}`.trim(),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

export async function getLeadTimeline(
  actor: TenantRequestContext,
  leadId: string
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "leads", ["sales"]);
  const scopeWhere = buildScopedWhere(scope, "assignedEmployeeId", "branchId", actor, "createdByUserId");

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, ...(scopeWhere as Prisma.LeadWhereInput) },
    select: { id: true },
  });
  if (!lead) {
    throw new NotFoundError("Lead not found");
  }

  const [notes, calls, followUps, meetings, visits] = await Promise.all([
    prisma.leadNote.findMany({
      where: { tenantId, leadId },
      orderBy: { createdAt: "desc" },
      include: { createdByUser: { select: { id: true, firstName: true, lastName: true } } },
    }),
    actor.permissions.has("calls:read")
      ? prisma.callLog.findMany({
          where: { tenantId, leadId },
          orderBy: { calledAt: "desc" },
          select: callSelectFields,
        })
      : [],
    prisma.crmFollowUp.findMany({
      where: { tenantId, leadId },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      select: followUpSelectFields,
    }),
    actor.permissions.has("calendar:read")
      ? prisma.meeting.findMany({
          where: { tenantId, leadId },
          orderBy: { startAt: "desc" },
          include: { ownerUser: { select: { id: true, firstName: true, lastName: true } } },
        })
      : [],
    actor.permissions.has("visits:read")
      ? prisma.fieldVisit.findMany({
          where: { tenantId, leadId },
          orderBy: [{ plannedDate: "desc" }, { createdAt: "desc" }],
          include: { employee: { select: { id: true, firstName: true, lastName: true } } },
        })
      : [],
  ]);

  return {
    notes: notes.map((n) => ({
      id: n.id,
      title: n.title,
      description: n.description,
      createdByName: `${n.createdByUser.firstName} ${n.createdByUser.lastName}`.trim(),
      createdAt: n.createdAt,
    })),
    calls: calls.map(formatCallResponse),
    followUps: followUps.map(formatFollowUpResponse),
    meetings: meetings.map((m) => ({
      id: m.id,
      title: m.title,
      meetingType: m.meetingType,
      startAt: m.startAt,
      endAt: m.endAt,
      status: m.status,
      outcome: m.outcome,
      ownerName: `${m.ownerUser.firstName} ${m.ownerUser.lastName}`.trim(),
    })),
    visits: visits.map((v) => ({
      id: v.id,
      visitCode: v.visitCode,
      purpose: v.purpose,
      plannedDate: toIsoDateString(v.plannedDate),
      plannedTime: v.plannedTime,
      status: v.status,
      outcome: v.outcome,
      employeeName: `${v.employee.firstName} ${v.employee.lastName}`.trim(),
    })),
  };
}
