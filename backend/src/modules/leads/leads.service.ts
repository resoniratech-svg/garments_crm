import type { Prisma } from "../../generated/prisma/client.js";
import type { LeadSource, LeadStatus } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  WALK_IN: "Walk-in",
  WEBSITE: "Website",
  REFERRAL: "Referral",
  TRADE_SHOW: "Trade Show",
  COLD_CALL: "Cold Call",
  SOCIAL_MEDIA: "Social Media",
  PARTNER: "Partner",
  OTHER: "Other",
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  INTERESTED: "Interested",
  QUALIFIED: "Qualified",
  CONVERTED: "Converted",
  LOST: "Lost",
};

export interface CreateLeadInput {
  leadName: string;
  companyName?: string | null;
  phone: string;
  email?: string | null;
  leadSource?: LeadSource;
  customLeadSource?: string | null;
  status?: LeadStatus;
  assignedEmployeeId?: string;
  branchId?: string | null;
  notes?: string | null;
}

export interface UpdateLeadInput {
  leadName?: string;
  companyName?: string | null;
  phone?: string;
  email?: string | null;
  leadSource?: LeadSource;
  customLeadSource?: string | null;
  status?: LeadStatus;
  assignedEmployeeId?: string;
  branchId?: string | null;
  notes?: string | null;
  lostReason?: string | null;
}

export interface ListLeadsFilters {
  q?: string;
  status?: LeadStatus;
  leadSource?: LeadSource;
  assignedEmployeeId?: string;
  branchId?: string;
  page?: number;
  pageSize?: number;
}

const leadSelectFields = {
  id: true,
  tenantId: true,
  leadCode: true,
  leadName: true,
  companyName: true,
  phone: true,
  email: true,
  leadSource: true,
  customLeadSource: true,
  status: true,
  assignedEmployeeId: true,
  branchId: true,
  notes: true,
  convertedCustomerId: true,
  convertedAt: true,
  lostReason: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  assignedEmployee: {
    select: { id: true, firstName: true, lastName: true },
  },
  branch: {
    select: { id: true, branchName: true },
  },
} satisfies Prisma.LeadSelect;

type SelectedLead = Prisma.LeadGetPayload<{ select: typeof leadSelectFields }>;

function formatLeadResponse(lead: SelectedLead) {
  const assignedEmployeeName = `${lead.assignedEmployee.firstName} ${lead.assignedEmployee.lastName}`.trim();
  return {
    id: lead.id,
    tenantId: lead.tenantId,
    leadCode: lead.leadCode,
    code: lead.leadCode,
    leadName: lead.leadName,
    companyName: lead.companyName,
    phone: lead.phone,
    mobileNumber: lead.phone,
    email: lead.email,
    leadSource: lead.leadSource,
    customLeadSource: lead.customLeadSource,
    leadSourceLabel:
      lead.leadSource === "OTHER" && lead.customLeadSource
        ? lead.customLeadSource
        : LEAD_SOURCE_LABELS[lead.leadSource],
    status: lead.status,
    statusLabel: LEAD_STATUS_LABELS[lead.status],
    assignedEmployeeId: lead.assignedEmployeeId,
    assignedEmployeeName,
    branchId: lead.branchId,
    branchName: lead.branch?.branchName ?? null,
    notes: lead.notes,
    convertedCustomerId: lead.convertedCustomerId,
    convertedAt: lead.convertedAt,
    lostReason: lead.lostReason,
    createdByUserId: lead.createdByUserId,
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
  };
}

function buildLeadScopeFilter(ctx: TenantRequestContext): Prisma.LeadWhereInput {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return {};
  }

  const relevantScopes = ctx.dataScopes.filter(
    (s) => s.module === "leads" || s.module === "sales" || s.module === "*"
  );

  if (relevantScopes.some((s) => s.scopeType === "COMPANY")) {
    return {};
  }

  const branchIds = relevantScopes
    .filter((s) => s.scopeType === "BRANCH" && s.scopeReferenceId)
    .map((s) => s.scopeReferenceId!);

  if (branchIds.length > 0) {
    return {
      OR: [{ branchId: { in: branchIds } }, { assignedEmployeeId: ctx.userId }],
    };
  }

  return {
    OR: [{ assignedEmployeeId: ctx.userId }, { createdByUserId: ctx.userId }],
  };
}

async function generateNextLeadCode(
  tx: Prisma.TransactionClient,
  tenantId: string
): Promise<string> {
  const count = await tx.lead.count({ where: { tenantId } });
  let seq = count + 1;
  while (true) {
    const candidate = `LD-${String(seq).padStart(4, "0")}`;
    const exists = await tx.lead.findUnique({
      where: { tenantId_leadCode: { tenantId, leadCode: candidate } },
      select: { id: true },
    });
    if (!exists) return candidate;
    seq += 1;
  }
}

async function validateAssignedEmployee(tenantId: string, employeeId: string) {
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: employeeId } },
    select: { id: true, status: true, branchId: true },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new BadRequestError("Assigned employee must be an active user in this tenant");
  }
  return user;
}

async function validateBranch(tenantId: string, branchId: string | null | undefined) {
  if (!branchId) return;
  const branch = await prisma.branch.findUnique({
    where: { tenantId_id: { tenantId, id: branchId } },
    select: { id: true },
  });
  if (!branch) {
    throw new BadRequestError("Referenced branch does not belong to this tenant");
  }
}

/** Creates a new CRM lead with the exact modal fields and tenant-safe composite references. */
export async function createLead(actor: TenantRequestContext, input: CreateLeadInput) {
  const { tenantId } = actor;

  if (input.status === "CONVERTED") {
    throw new BadRequestError("Cannot create a lead directly in CONVERTED status");
  }

  const assignedEmployeeId = input.assignedEmployeeId ?? actor.userId;
  const assignedEmployee = await validateAssignedEmployee(tenantId, assignedEmployeeId);

  const branchId =
    input.branchId !== undefined ? input.branchId : assignedEmployee.branchId;
  await validateBranch(tenantId, branchId);

  const created = await prisma.$transaction(async (tx) => {
    const leadCode = await generateNextLeadCode(tx, tenantId);

    const lead = await tx.lead.create({
      data: {
        tenantId,
        leadCode,
        leadName: input.leadName,
        companyName: input.companyName ?? null,
        phone: input.phone,
        email: input.email ?? null,
        leadSource: input.leadSource ?? "WALK_IN",
        customLeadSource:
          (input.leadSource ?? "WALK_IN") === "OTHER"
            ? input.customLeadSource?.trim() || null
            : null,
        status: input.status ?? "NEW",
        assignedEmployeeId,
        branchId: branchId ?? null,
        notes: input.notes ?? null,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "LEAD_CREATED",
        module: "leads",
        entityType: "Lead",
        entityId: lead.id,
        newValues: {
          leadCode,
          leadName: input.leadName,
          companyName: input.companyName ?? null,
          leadSource: input.leadSource ?? "WALK_IN",
          status: input.status ?? "NEW",
          assignedEmployeeId,
          branchId: branchId ?? null,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.lead.findUniqueOrThrow({
      where: { id: lead.id },
      select: leadSelectFields,
    });
  });

  return formatLeadResponse(created);
}

export async function listLeads(actor: TenantRequestContext, filters: ListLeadsFilters) {
  const { tenantId } = actor;
  const scopeWhere = buildLeadScopeFilter(actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  const where: Prisma.LeadWhereInput = {
    tenantId,
    ...scopeWhere,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.leadSource ? { leadSource: filters.leadSource } : {}),
    ...(filters.assignedEmployeeId ? { assignedEmployeeId: filters.assignedEmployeeId } : {}),
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(q
      ? {
          OR: [
            { leadName: { contains: q, mode: "insensitive" } },
            { companyName: { contains: q, mode: "insensitive" } },
            { leadCode: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { email: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: leadSelectFields,
    }),
    prisma.lead.count({ where }),
  ]);

  return {
    items: items.map(formatLeadResponse),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getLeadById(actor: TenantRequestContext, leadId: string) {
  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      tenantId: actor.tenantId,
      ...buildLeadScopeFilter(actor),
    },
    select: leadSelectFields,
  });

  if (!lead) {
    throw new NotFoundError("Lead not found");
  }
  return formatLeadResponse(lead);
}

export async function updateLead(
  actor: TenantRequestContext,
  leadId: string,
  input: UpdateLeadInput
) {
  const { tenantId } = actor;
  const existing = await prisma.lead.findFirst({
    where: {
      id: leadId,
      tenantId,
      ...buildLeadScopeFilter(actor),
    },
    select: {
      id: true,
      status: true,
      leadName: true,
      assignedEmployeeId: true,
      branchId: true,
    },
  });

  if (!existing) {
    throw new NotFoundError("Lead not found");
  }

  if (existing.status === "CONVERTED") {
    throw new ForbiddenError("Converted leads cannot be modified directly");
  }

  if (input.status === "CONVERTED") {
    throw new BadRequestError("Use the lead conversion flow instead of setting CONVERTED directly");
  }

  if (input.assignedEmployeeId) {
    await validateAssignedEmployee(tenantId, input.assignedEmployeeId);
  }
  if (input.branchId !== undefined) {
    await validateBranch(tenantId, input.branchId);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { tenantId_id: { tenantId, id: leadId } },
      data: {
        ...(input.leadName !== undefined ? { leadName: input.leadName } : {}),
        ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.leadSource !== undefined ? { leadSource: input.leadSource } : {}),
        ...(input.customLeadSource !== undefined || input.leadSource !== undefined
          ? {
              customLeadSource:
                input.leadSource && input.leadSource !== "OTHER"
                  ? null
                  : input.customLeadSource?.trim() || null,
            }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.assignedEmployeeId !== undefined
          ? { assignedEmployeeId: input.assignedEmployeeId }
          : {}),
        ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.lostReason !== undefined ? { lostReason: input.lostReason } : {}),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "LEAD_UPDATED",
        module: "leads",
        entityType: "Lead",
        entityId: leadId,
        oldValues: {
          status: existing.status,
          assignedEmployeeId: existing.assignedEmployeeId,
          branchId: existing.branchId,
        },
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.lead.findUniqueOrThrow({
      where: { id: leadId },
      select: leadSelectFields,
    });
  });

  return formatLeadResponse(updated);
}
