import { Prisma } from "../../generated/prisma/client.js";
import type { CustomerStatus, DocumentType } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { PHONE_REGEX } from "../../lib/validation.js";

export const DEFAULT_CUSTOMER_CATEGORIES = [
  "Enterprise",
  "Wholesale",
  "Retail Partner",
  "Commercial",
  "Direct",
] as const;

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export interface CreateCustomerInput {
  businessName: string;
  contactPerson: string;
  category?: string;
  customerSource?: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  taxId?: string | null;
  assignedEmployeeId?: string;
  branchId?: string | null;
  status?: CustomerStatus;
  tags?: string[];
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  mapZone?: Prisma.InputJsonValue | null;
}

export interface UpdateCustomerInput {
  businessName?: string;
  contactPerson?: string;
  category?: string;
  customerSource?: string;
  phone?: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  taxId?: string | null;
  assignedEmployeeId?: string;
  branchId?: string | null;
  status?: CustomerStatus;
  tags?: string[];
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  mapZone?: Prisma.InputJsonValue | null;
}

export interface ListCustomersFilters {
  q?: string;
  category?: string;
  status?: CustomerStatus;
  followUpStatus?: "all" | "due" | "overdue";
  assignedEmployeeId?: string;
  branchId?: string;
  page?: number;
  pageSize?: number;
}

export interface CustomerContactInput {
  name: string;
  designation?: string;
  phone: string;
  email?: string | null;
  isPrimary?: boolean;
}

export interface UpdateCustomerContactInput {
  name?: string;
  designation?: string;
  phone?: string;
  email?: string | null;
  isPrimary?: boolean;
}

export interface ImportCustomerRowInput {
  businessName?: string;
  contactPerson?: string;
  phone?: string;
  email?: string | null;
  category?: string;
  customerSource?: string;
  city?: string | null;
  state?: string | null;
  address?: string | null;
  taxId?: string | null;
  status?: CustomerStatus;
  assignedEmployeeId?: string;
  branchId?: string | null;
}

const customerSelectFields = {
  id: true,
  tenantId: true,
  customerCode: true,
  businessName: true,
  contactPerson: true,
  category: true,
  customerSource: true,
  phone: true,
  email: true,
  address: true,
  city: true,
  state: true,
  taxId: true,
  assignedEmployeeId: true,
  branchId: true,
  status: true,
  tags: true,
  notes: true,
  latitude: true,
  longitude: true,
  mapZone: true,
  convertedFromLeadId: true,
  convertedAt: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
  assignedEmployee: {
    select: { id: true, firstName: true, lastName: true },
  },
  branch: {
    select: { id: true, branchName: true },
  },
  convertedFromLead: {
    select: {
      id: true,
      leadCode: true,
      leadName: true,
      phone: true,
      leadSource: true,
      notes: true,
    },
  },
} satisfies Prisma.CustomerSelect;

type SelectedCustomer = Prisma.CustomerGetPayload<{ select: typeof customerSelectFields }>;

function formatCustomerResponse(
  customer: SelectedCustomer,
  followUpSummary?: { pending: number; overdue: number; nextDueAt: string | null }
) {
  const assignedEmployeeName =
    `${customer.assignedEmployee.firstName} ${customer.assignedEmployee.lastName}`.trim();
  return {
    id: customer.id,
    tenantId: customer.tenantId,
    customerCode: customer.customerCode,
    code: customer.customerCode,
    businessName: customer.businessName,
    contactPerson: customer.contactPerson,
    category: customer.category,
    customerSource: customer.customerSource,
    leadSource: customer.customerSource,
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
    city: customer.city,
    state: customer.state,
    taxId: customer.taxId,
    assignedEmployeeId: customer.assignedEmployeeId,
    assignedEmployeeName,
    branchId: customer.branchId,
    branchName: customer.branch?.branchName ?? null,
    status: customer.status,
    statusLabel: CUSTOMER_STATUS_LABELS[customer.status],
    tags: customer.tags,
    notes: customer.notes,
    latitude: customer.latitude !== null ? Number(customer.latitude) : null,
    longitude: customer.longitude !== null ? Number(customer.longitude) : null,
    mapZone: customer.mapZone ?? null,
    convertedFromLeadId: customer.convertedFromLeadId,
    convertedFromLeadCode: customer.convertedFromLead?.leadCode ?? null,
    convertedAt: customer.convertedAt,
    createdByUserId: customer.createdByUserId,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
    followUpSummary: followUpSummary ?? { pending: 0, overdue: 0, nextDueAt: null },
  };
}

function isEmployeeOwnOnlyActor(ctx: TenantRequestContext): boolean {
  const hasBroaderRole = ctx.roleCodes.some(
    (code) =>
      code === "COMPANY_SUPER_ADMIN" ||
      code === "COMPANY_ADMIN" ||
      code === "SALES_MANAGER" ||
      code === "SALES_EXECUTIVE" ||
      code === "ACCOUNTANT"
  );
  return !hasBroaderRole && ctx.roleCodes.includes("EMPLOYEE");
}

function buildCustomerScopeFilter(ctx: TenantRequestContext): Prisma.CustomerWhereInput {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return {};
  }

  // Decision #4: EMPLOYEE access to customers is strictly restricted to OWN scope
  if (isEmployeeOwnOnlyActor(ctx)) {
    return {
      OR: [{ assignedEmployeeId: ctx.userId }, { createdByUserId: ctx.userId }],
    };
  }

  const relevantScopes = ctx.dataScopes.filter(
    (s) => s.module === "customers" || s.module === "sales" || s.module === "*"
  );

  if (relevantScopes.some((s) => s.scopeType === "COMPANY")) {
    return {};
  }

  const branchIds = relevantScopes
    .filter((s) => s.scopeType === "BRANCH" && s.scopeReferenceId)
    .map((s) => s.scopeReferenceId!);

  if (branchIds.length > 0) {
    return {
      OR: [
        { branchId: { in: branchIds } },
        { assignedEmployeeId: ctx.userId },
        { createdByUserId: ctx.userId },
      ],
    };
  }

  return {
    OR: [{ assignedEmployeeId: ctx.userId }, { createdByUserId: ctx.userId }],
  };
}

async function nextCustomerSequenceCode(
  tx: Prisma.TransactionClient,
  tenantId: string
): Promise<string> {
  const documentType: DocumentType = "CUSTOMER";
  const existing = await tx.documentSequence.findFirst({
    where: { tenantId, documentType, branchId: null, financialYear: null },
  });

  if (!existing) {
    const existingCount = await tx.customer.count({ where: { tenantId } });
    const firstNumber = existingCount + 1;
    await tx.documentSequence.create({
      data: {
        tenantId,
        documentType,
        prefix: "CUST-",
        nextNumber: firstNumber + 1,
        numberPadding: 5,
        resetPolicy: "NEVER",
      },
    });
    return `CUST-${String(firstNumber).padStart(5, "0")}`;
  }

  const assigned = existing.nextNumber;
  const updated = await tx.documentSequence.updateMany({
    where: { id: existing.id, version: existing.version },
    data: {
      nextNumber: assigned + 1,
      version: { increment: 1 },
    },
  });
  if (updated.count === 0) {
    throw new ConflictError("Concurrent customer sequence conflict; please retry");
  }

  const suffix = existing.suffix ?? "";
  return `${existing.prefix}${String(assigned).padStart(existing.numberPadding, "0")}${suffix}`;
}

async function validateAssignedEmployee(tenantId: string, employeeId: string) {
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: employeeId } },
    select: { id: true, status: true, branchId: true, firstName: true, lastName: true },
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

function cleanOptionalEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Checks exact phone/email duplicates across tenant customers and unconverted leads.
 * Also returns optional businessName matches for UI warning display.
 */
export async function findDuplicateCustomerMatches(
  db: Prisma.TransactionClient | typeof prisma,
  tenantId: string,
  params: {
    phone?: string;
    email?: string | null;
    businessName?: string;
    excludeCustomerId?: string;
    excludeLeadId?: string;
  }
) {
  const cleanPhone = params.phone?.trim();
  const cleanEmail = cleanOptionalEmail(params.email);
  const cleanBusinessName = params.businessName?.trim();

  const [customerPhoneMatch, customerEmailMatch, leadPhoneMatch, leadEmailMatch] =
    await Promise.all([
      cleanPhone
        ? db.customer.findFirst({
            where: {
              tenantId,
              phone: cleanPhone,
              ...(params.excludeCustomerId ? { NOT: { id: params.excludeCustomerId } } : {}),
            },
            select: { id: true, customerCode: true, businessName: true, phone: true, email: true },
          })
        : null,
      cleanEmail
        ? db.customer.findFirst({
            where: {
              tenantId,
              email: { equals: cleanEmail, mode: "insensitive" },
              ...(params.excludeCustomerId ? { NOT: { id: params.excludeCustomerId } } : {}),
            },
            select: { id: true, customerCode: true, businessName: true, phone: true, email: true },
          })
        : null,
      cleanPhone
        ? db.lead.findFirst({
            where: {
              tenantId,
              status: { not: "CONVERTED" },
              phone: cleanPhone,
              ...(params.excludeLeadId ? { NOT: { id: params.excludeLeadId } } : {}),
            },
            select: { id: true, leadCode: true, leadName: true, companyName: true, phone: true, email: true, status: true },
          })
        : null,
      cleanEmail
        ? db.lead.findFirst({
            where: {
              tenantId,
              status: { not: "CONVERTED" },
              email: { equals: cleanEmail, mode: "insensitive" },
              ...(params.excludeLeadId ? { NOT: { id: params.excludeLeadId } } : {}),
            },
            select: { id: true, leadCode: true, leadName: true, companyName: true, phone: true, email: true, status: true },
          })
        : null,
    ]);

  const [businessCustomerMatch, businessLeadMatch] = cleanBusinessName
    ? await Promise.all([
        db.customer.findFirst({
          where: {
            tenantId,
            businessName: { equals: cleanBusinessName, mode: "insensitive" },
            ...(params.excludeCustomerId ? { NOT: { id: params.excludeCustomerId } } : {}),
          },
          select: { id: true, customerCode: true, businessName: true },
        }),
        db.lead.findFirst({
          where: {
            tenantId,
            status: { not: "CONVERTED" },
            companyName: { equals: cleanBusinessName, mode: "insensitive" },
            ...(params.excludeLeadId ? { NOT: { id: params.excludeLeadId } } : {}),
          },
          select: { id: true, leadCode: true, leadName: true, companyName: true, status: true },
        }),
      ])
    : [null, null];

  return {
    customerPhoneMatch,
    customerEmailMatch,
    leadPhoneMatch,
    leadEmailMatch,
    businessCustomerMatch,
    businessLeadMatch,
  };
}

/**
 * Decision #2: Rejects exact phone or email match against existing Customer or unconverted Lead
 * within the same tenant with a field-specific 409 ConflictError.
 */
async function assertNoExactPhoneOrEmailDuplicate(
  tx: Prisma.TransactionClient,
  tenantId: string,
  params: {
    phone?: string;
    email?: string | null;
    excludeCustomerId?: string;
    excludeLeadId?: string;
  }
) {
  const matches = await findDuplicateCustomerMatches(tx, tenantId, params);

  const customerFields: string[] = [];
  if (matches.customerPhoneMatch) customerFields.push("phone number");
  if (matches.customerEmailMatch) customerFields.push("email");

  if (customerFields.length > 0) {
    const ref = matches.customerPhoneMatch ?? matches.customerEmailMatch!;
    throw new ConflictError(
      `A customer with the same ${customerFields.join(" and ")} already exists (${ref.businessName} - ${ref.customerCode})`,
      {
        conflictType: "CUSTOMER_DUPLICATE",
        fields: customerFields,
        existingCustomer: ref,
      }
    );
  }

  const leadFields: string[] = [];
  if (matches.leadPhoneMatch) leadFields.push("phone number");
  if (matches.leadEmailMatch) leadFields.push("email");

  if (leadFields.length > 0) {
    const ref = matches.leadPhoneMatch ?? matches.leadEmailMatch!;
    throw new ConflictError(
      `An unconverted lead with the same ${leadFields.join(" and ")} already exists (${ref.leadName} - ${ref.leadCode})`,
      {
        conflictType: "LEAD_DUPLICATE",
        fields: leadFields,
        existingLead: ref,
      }
    );
  }
}

function mapPrismaUniqueConflict(err: unknown): never {
  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  ) {
    const meta = (err as { meta?: { target?: unknown } }).meta;
    const targetText = Array.isArray(meta?.target)
      ? meta.target.join(",")
      : String(meta?.target ?? "");
    if (targetText.includes("phone")) {
      throw new ConflictError("A customer with this phone number already exists in this tenant");
    }
    if (targetText.includes("email")) {
      throw new ConflictError("A customer with this email already exists in this tenant");
    }
    throw new ConflictError("Duplicate customer record detected; please retry");
  }
  throw err;
}

async function computeCustomerFollowUpSummaryMap(
  tenantId: string,
  customerIds: string[]
): Promise<Map<string, { pending: number; overdue: number; nextDueAt: string | null }>> {
  const result = new Map<string, { pending: number; overdue: number; nextDueAt: string | null }>();
  if (customerIds.length === 0) return result;

  const now = new Date();

  // Reuse existing Meeting, Reminder, and CrmFollowUp tables
  const [meetings, customerReminders, crmFollowUps] = await Promise.all([
    prisma.meeting.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        status: "SCHEDULED",
      },
      select: { id: true, customerId: true, startAt: true },
    }),
    prisma.reminder.findMany({
      where: {
        tenantId,
        status: "PENDING",
        relatedEntityType: "CUSTOMER",
        relatedEntityId: { in: customerIds },
      },
      select: { id: true, relatedEntityId: true, scheduledAt: true },
    }),
    prisma.crmFollowUp.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        status: "PENDING",
      },
      select: { id: true, customerId: true, dueDate: true, dueTime: true },
    }),
  ]);

  const meetingIds = meetings.map((m) => m.id);
  const meetingCustomerById = new Map<string, string>();
  for (const m of meetings) {
    if (m.customerId) meetingCustomerById.set(m.id, m.customerId);
  }

  const meetingReminders =
    meetingIds.length > 0
      ? await prisma.reminder.findMany({
          where: {
            tenantId,
            status: "PENDING",
            relatedEntityType: "MEETING",
            relatedEntityId: { in: meetingIds },
          },
          select: { id: true, relatedEntityId: true, scheduledAt: true },
        })
      : [];

  const registerDate = (customerId: string, at: Date) => {
    const entry = result.get(customerId) ?? { pending: 0, overdue: 0, nextDueAt: null };
    if (at < now) {
      entry.overdue += 1;
    } else {
      entry.pending += 1;
    }
    const iso = at.toISOString();
    if (!entry.nextDueAt || iso < entry.nextDueAt) {
      entry.nextDueAt = iso;
    }
    result.set(customerId, entry);
  };

  for (const m of meetings) {
    if (m.customerId) registerDate(m.customerId, m.startAt);
  }
  for (const r of customerReminders) {
    registerDate(r.relatedEntityId, r.scheduledAt);
  }
  for (const r of meetingReminders) {
    const custId = meetingCustomerById.get(r.relatedEntityId);
    if (custId) registerDate(custId, r.scheduledAt);
  }
  const todayIso = now.toISOString().slice(0, 10);
  for (const fu of crmFollowUps) {
    if (!fu.customerId) continue;
    const dueIso = fu.dueDate.toISOString().slice(0, 10);
    const entry = result.get(fu.customerId) ?? { pending: 0, overdue: 0, nextDueAt: null };
    if (dueIso < todayIso) {
      entry.overdue += 1;
    } else {
      entry.pending += 1;
    }
    const isoTs = `${dueIso}T${fu.dueTime && /^\d{2}:\d{2}$/.test(fu.dueTime) ? fu.dueTime : "11:00"}:00.000Z`;
    if (!entry.nextDueAt || isoTs < entry.nextDueAt) {
      entry.nextDueAt = isoTs;
    }
    result.set(fu.customerId, entry);
  }

  return result;
}

export async function checkCustomerDuplicates(
  actor: TenantRequestContext,
  input: {
    phone?: string;
    email?: string | null;
    businessName?: string;
    excludeCustomerId?: string;
  }
) {
  const matches = await findDuplicateCustomerMatches(prisma, actor.tenantId, input);
  return {
    hasExactConflict: Boolean(
      matches.customerPhoneMatch ||
        matches.customerEmailMatch ||
        matches.leadPhoneMatch ||
        matches.leadEmailMatch
    ),
    ...matches,
  };
}

export async function createCustomer(
  actor: TenantRequestContext,
  input: CreateCustomerInput
) {
  const { tenantId } = actor;
  const cleanEmail = cleanOptionalEmail(input.email);

  // Decision #4: EMPLOYEE is restricted strictly to OWN scope on create
  if (
    isEmployeeOwnOnlyActor(actor) &&
    input.assignedEmployeeId &&
    input.assignedEmployeeId !== actor.userId
  ) {
    throw new ForbiddenError("Employees can only create customers assigned to themselves");
  }

  const assignedEmployeeId = isEmployeeOwnOnlyActor(actor)
    ? actor.userId
    : (input.assignedEmployeeId ?? actor.userId);

  const assignedEmployee = await validateAssignedEmployee(tenantId, assignedEmployeeId);
  const branchId =
    input.branchId !== undefined ? input.branchId : assignedEmployee.branchId;
  await validateBranch(tenantId, branchId);

  try {
    const created = await prisma.$transaction(async (tx) => {
      await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
        phone: input.phone,
        email: cleanEmail,
      });

      const customerCode = await nextCustomerSequenceCode(tx, tenantId);

      const customer = await tx.customer.create({
        data: {
          tenantId,
          customerCode,
          businessName: input.businessName.trim(),
          contactPerson: input.contactPerson.trim(),
          category: input.category?.trim() || "Enterprise",
          customerSource: input.customerSource?.trim() || "Walk-in",
          phone: input.phone,
          email: cleanEmail,
          address: input.address?.trim() || null,
          city: input.city?.trim() || null,
          state: input.state?.trim() || null,
          taxId: input.taxId?.trim().toUpperCase() || null,
          assignedEmployeeId,
          branchId: branchId ?? null,
          status: input.status ?? "ACTIVE",
          tags: input.tags ?? [],
          notes: input.notes?.trim() || null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          ...(input.mapZone !== undefined && input.mapZone !== null
            ? { mapZone: input.mapZone }
            : {}),
          createdByUserId: actor.userId,
          contacts: {
            create: {
              name: input.contactPerson.trim(),
              designation: "Primary Contact",
              phone: input.phone,
              email: cleanEmail,
              isPrimary: true,
            },
          },
        },
        select: { id: true },
      });

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "CUSTOMER_CREATED",
          module: "customers",
          entityType: "Customer",
          entityId: customer.id,
          newValues: {
            customerCode,
            businessName: input.businessName.trim(),
            contactPerson: input.contactPerson.trim(),
            phone: input.phone,
            email: cleanEmail,
            category: input.category?.trim() || "Enterprise",
            assignedEmployeeId,
            branchId: branchId ?? null,
          } as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      return tx.customer.findUniqueOrThrow({
        where: { id: customer.id },
        select: customerSelectFields,
      });
    });

    return formatCustomerResponse(created);
  } catch (err) {
    mapPrismaUniqueConflict(err);
  }
}

export async function listCustomers(
  actor: TenantRequestContext,
  filters: ListCustomersFilters
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));

  const baseWhere: Prisma.CustomerWhereInput = {
    tenantId,
    ...scopeWhere,
    ...(filters.category && filters.category !== "all"
      ? { category: filters.category }
      : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.assignedEmployeeId
      ? { assignedEmployeeId: filters.assignedEmployeeId }
      : {}),
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(q
      ? {
          OR: [
            { businessName: { contains: q, mode: "insensitive" } },
            { contactPerson: { contains: q, mode: "insensitive" } },
            { customerCode: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { email: { contains: q, mode: "insensitive" } },
            { city: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  // When filtering by follow-up status (due | overdue), evaluate against reused Meeting/Reminder data
  if (filters.followUpStatus && filters.followUpStatus !== "all") {
    const allMatching = await prisma.customer.findMany({
      where: baseWhere,
      orderBy: { createdAt: "desc" },
      select: customerSelectFields,
    });
    const followUpMap = await computeCustomerFollowUpSummaryMap(
      tenantId,
      allMatching.map((c) => c.id)
    );
    const filtered = allMatching.filter((c) => {
      const s = followUpMap.get(c.id);
      if (!s) return false;
      if (filters.followUpStatus === "overdue") return s.overdue > 0;
      return s.pending + s.overdue > 0;
    });
    const total = filtered.length;
    const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

    const categories = Array.from(
      new Set([
        ...DEFAULT_CUSTOMER_CATEGORIES,
        ...allMatching.map((c) => c.category).filter(Boolean),
      ])
    );

    return {
      items: paged.map((c) => formatCustomerResponse(c, followUpMap.get(c.id))),
      categories,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  const [items, total, distinctCategories] = await Promise.all([
    prisma.customer.findMany({
      where: baseWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: customerSelectFields,
    }),
    prisma.customer.count({ where: baseWhere }),
    prisma.customer.findMany({
      where: { tenantId, ...scopeWhere },
      distinct: ["category"],
      select: { category: true },
    }),
  ]);

  const followUpMap = await computeCustomerFollowUpSummaryMap(
    tenantId,
    items.map((c) => c.id)
  );

  const categories = Array.from(
    new Set([
      ...DEFAULT_CUSTOMER_CATEGORIES,
      ...distinctCategories.map((c) => c.category).filter(Boolean),
    ])
  );

  return {
    items: items.map((c) => formatCustomerResponse(c, followUpMap.get(c.id))),
    categories,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function exportCustomersCsv(
  actor: TenantRequestContext,
  filters: ListCustomersFilters
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);
  const q = filters.q?.trim();

  const customers = await prisma.customer.findMany({
    where: {
      tenantId,
      ...scopeWhere,
      ...(filters.category && filters.category !== "all"
        ? { category: filters.category }
        : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { businessName: { contains: q, mode: "insensitive" } },
              { contactPerson: { contains: q, mode: "insensitive" } },
              { customerCode: { contains: q, mode: "insensitive" } },
              { phone: { contains: q } },
              { email: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    select: customerSelectFields,
  });

  const esc = (val: string | null | undefined) =>
    `"${String(val ?? "").replace(/"/g, '""')}"`;

  const header = [
    "Code",
    "Business Name",
    "Contact Person",
    "Phone",
    "Email",
    "Category",
    "City",
    "State",
    "Assigned Owner",
    "Status",
  ];

  const rows = customers.map((c) => {
    const ownerName = `${c.assignedEmployee.firstName} ${c.assignedEmployee.lastName}`.trim();
    return [
      c.customerCode,
      c.businessName,
      c.contactPerson,
      c.phone,
      c.email ?? "",
      c.category,
      c.city ?? "",
      c.state ?? "",
      ownerName,
      CUSTOMER_STATUS_LABELS[c.status],
    ]
      .map(esc)
      .join(",");
  });

  await prisma.tenantAuditLog.create({
    data: {
      tenantId,
      userId: actor.userId,
      action: "CUSTOMER_EXPORTED",
      module: "customers",
      entityType: "Customer",
      newValues: { exportedCount: customers.length } as Prisma.InputJsonValue,
      ipAddress: actor.ipAddress,
    },
  });

  return {
    csv: [header.map(esc).join(","), ...rows].join("\n"),
    exportedCount: customers.length,
  };
}

export async function getCustomerById(
  actor: TenantRequestContext,
  customerId: string
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const customer = await prisma.customer.findFirst({
    where: {
      id: customerId,
      tenantId,
      ...scopeWhere,
    },
    select: customerSelectFields,
  });

  if (!customer) {
    throw new NotFoundError("Customer not found");
  }

  const canReadSales = actor.permissions.has("sales:read");
  const canReadBilling = actor.permissions.has("billing:read");
  const canReadCalls = actor.permissions.has("calls:read");
  const canReadVisits = actor.permissions.has("visits:read");

  const [
    contacts,
    noteEntries,
    meetings,
    customerReminders,
    callLogs,
    followUps,
    fieldVisits,
    quotations,
    salesOrders,
    invoices,
    payments,
  ] = await Promise.all([
    prisma.customerContact.findMany({
      where: { tenantId, customerId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
    }),
    prisma.customerNote.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: "desc" },
      include: {
        createdByUser: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    prisma.meeting.findMany({
      where: { tenantId, customerId },
      orderBy: { startAt: "desc" },
      include: {
        ownerUser: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    prisma.reminder.findMany({
      where: {
        tenantId,
        relatedEntityType: "CUSTOMER",
        relatedEntityId: customerId,
      },
      orderBy: { scheduledAt: "asc" },
    }),
    canReadCalls
      ? prisma.callLog.findMany({
          where: { tenantId, customerId },
          orderBy: { calledAt: "desc" },
          include: {
            employee: { select: { id: true, firstName: true, lastName: true } },
          },
        })
      : [],
    prisma.crmFollowUp.findMany({
      where: { tenantId, customerId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
      },
    }),
    canReadVisits
      ? prisma.fieldVisit.findMany({
          where: { tenantId, customerId },
          orderBy: [{ plannedDate: "desc" }, { createdAt: "desc" }],
          include: {
            employee: { select: { id: true, firstName: true, lastName: true } },
          },
        })
      : [],
      canReadSales
        ? prisma.quotation.findMany({
            where: { tenantId, customerId },
            orderBy: [{ quotationDate: "desc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              id: true,
              quotationNumber: true,
              quotationDate: true,
              validUntil: true,
              totalAmount: true,
              currency: true,
              status: true,
            },
          })
        : [],
      canReadSales
        ? prisma.salesOrder.findMany({
            where: { tenantId, customerId },
            orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              id: true,
              orderNumber: true,
              orderDate: true,
              totalAmount: true,
              currency: true,
              status: true,
            },
          })
        : [],
      canReadBilling
        ? prisma.invoice.findMany({
            where: { tenantId, customerId },
            orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              id: true,
              invoiceNumber: true,
              issueDate: true,
              dueDate: true,
              totalAmount: true,
              amountPaid: true,
              balanceAmount: true,
              currency: true,
              status: true,
            },
          })
        : [],
      canReadBilling
        ? prisma.payment.findMany({
            where: { tenantId, customerId },
            orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              id: true,
              paymentNumber: true,
              paymentDate: true,
              amount: true,
              currency: true,
              paymentMethod: true,
              paymentStatus: true,
            },
          })
        : [],
    ]);

  const followUpSummaryMap = await computeCustomerFollowUpSummaryMap(tenantId, [customerId]);

  return {
    ...formatCustomerResponse(customer, followUpSummaryMap.get(customerId)),
    contacts,
    noteEntries: noteEntries.map((n) => ({
      id: n.id,
      title: n.title,
      description: n.description,
      createdByUserId: n.createdByUserId,
      createdByName: `${n.createdByUser.firstName} ${n.createdByUser.lastName}`.trim(),
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    })),
    sourceLead: customer.convertedFromLead,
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
    reminders: customerReminders,
    callLogs: callLogs.map((c) => ({
      id: c.id,
      contactPerson: c.contactPerson,
      phone: c.phone,
      outcome: c.outcome,
      durationLabel: c.durationLabel,
      remarks: c.remarks,
      callDate: c.callDate.toISOString().slice(0, 10),
      calledAt: c.calledAt,
      employeeName: `${c.employee.firstName} ${c.employee.lastName}`.trim(),
    })),
    followUps: followUps.map((f) => ({
      id: f.id,
      title: f.title,
      description: f.description,
      dueDate: f.dueDate.toISOString().slice(0, 10),
      dueTime: f.dueTime,
      status: f.status,
      reminderSet: f.reminderSet,
      completionNotes: f.completionNotes,
      assignedEmployeeName: `${f.assignedEmployee.firstName} ${f.assignedEmployee.lastName}`.trim(),
    })),
    fieldVisits: fieldVisits.map((v) => ({
      id: v.id,
      visitCode: v.visitCode,
      purpose: v.purpose,
      plannedDate: v.plannedDate.toISOString().slice(0, 10),
      plannedTime: v.plannedTime,
      status: v.status,
      outcome: v.outcome,
      employeeName: `${v.employee.firstName} ${v.employee.lastName}`.trim(),
    })),
    salesHistory: {
      canViewSales: canReadSales,
      canViewBilling: canReadBilling,
      quotations,
      salesOrders,
      invoices,
      payments,
    },
  };
}

export async function updateCustomer(
  actor: TenantRequestContext,
  customerId: string,
  input: UpdateCustomerInput
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const existing = await prisma.customer.findFirst({
    where: {
      id: customerId,
      tenantId,
      ...scopeWhere,
    },
    select: {
      id: true,
      businessName: true,
      contactPerson: true,
      phone: true,
      email: true,
      status: true,
      assignedEmployeeId: true,
      branchId: true,
    },
  });

  if (!existing) {
    throw new NotFoundError("Customer not found");
  }

  if (input.assignedEmployeeId) {
    await validateAssignedEmployee(tenantId, input.assignedEmployeeId);
  }
  if (input.branchId !== undefined) {
    await validateBranch(tenantId, input.branchId);
  }

  const nextPhone = input.phone !== undefined ? input.phone : existing.phone;
  const nextEmail =
    input.email !== undefined ? cleanOptionalEmail(input.email) : existing.email;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (input.phone !== undefined || input.email !== undefined) {
        await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
          phone: input.phone !== undefined ? nextPhone : undefined,
          email: input.email !== undefined ? nextEmail : undefined,
          excludeCustomerId: customerId,
        });
      }

      await tx.customer.update({
        where: { tenantId_id: { tenantId, id: customerId } },
        data: {
          ...(input.businessName !== undefined
            ? { businessName: input.businessName.trim() }
            : {}),
          ...(input.contactPerson !== undefined
            ? { contactPerson: input.contactPerson.trim() }
            : {}),
          ...(input.category !== undefined ? { category: input.category.trim() } : {}),
          ...(input.customerSource !== undefined
            ? { customerSource: input.customerSource.trim() }
            : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.email !== undefined ? { email: nextEmail } : {}),
          ...(input.address !== undefined
            ? { address: input.address?.trim() || null }
            : {}),
          ...(input.city !== undefined ? { city: input.city?.trim() || null } : {}),
          ...(input.state !== undefined ? { state: input.state?.trim() || null } : {}),
          ...(input.taxId !== undefined
            ? { taxId: input.taxId?.trim().toUpperCase() || null }
            : {}),
          ...(input.assignedEmployeeId !== undefined
            ? { assignedEmployeeId: input.assignedEmployeeId }
            : {}),
          ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
          ...(input.mapZone !== undefined
            ? { mapZone: input.mapZone === null ? Prisma.JsonNull : input.mapZone }
            : {}),
        },
      });

      // Keep primary contact row synchronized if primary fields changed
      if (
        input.contactPerson !== undefined ||
        input.phone !== undefined ||
        input.email !== undefined
      ) {
        const primary = await tx.customerContact.findFirst({
          where: { tenantId, customerId, isPrimary: true },
          select: { id: true },
        });
        if (primary) {
          await tx.customerContact.update({
            where: { tenantId_id: { tenantId, id: primary.id } },
            data: {
              ...(input.contactPerson !== undefined
                ? { name: input.contactPerson.trim() }
                : {}),
              ...(input.phone !== undefined ? { phone: input.phone } : {}),
              ...(input.email !== undefined ? { email: nextEmail } : {}),
            },
          });
        }
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "CUSTOMER_UPDATED",
          module: "customers",
          entityType: "Customer",
          entityId: customerId,
          oldValues: {
            businessName: existing.businessName,
            phone: existing.phone,
            email: existing.email,
            status: existing.status,
            assignedEmployeeId: existing.assignedEmployeeId,
            branchId: existing.branchId,
          } as Prisma.InputJsonValue,
          newValues: input as unknown as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      return tx.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: customerSelectFields,
      });
    });

    return formatCustomerResponse(updated);
  } catch (err) {
    mapPrismaUniqueConflict(err);
  }
}

export async function reassignCustomerOwner(
  actor: TenantRequestContext,
  customerId: string,
  assignedEmployeeId: string,
  branchId?: string | null
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const existing = await prisma.customer.findFirst({
    where: { id: customerId, tenantId, ...scopeWhere },
    select: { id: true, assignedEmployeeId: true, branchId: true },
  });
  if (!existing) {
    throw new NotFoundError("Customer not found");
  }

  const nextEmp = await validateAssignedEmployee(tenantId, assignedEmployeeId);
  const nextBranchId = branchId !== undefined ? branchId : (existing.branchId ?? nextEmp.branchId);
  await validateBranch(tenantId, nextBranchId);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { tenantId_id: { tenantId, id: customerId } },
      data: {
        assignedEmployeeId,
        branchId: nextBranchId ?? null,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CUSTOMER_REASSIGNED",
        module: "customers",
        entityType: "Customer",
        entityId: customerId,
        oldValues: {
          assignedEmployeeId: existing.assignedEmployeeId,
          branchId: existing.branchId,
        } as Prisma.InputJsonValue,
        newValues: {
          assignedEmployeeId,
          branchId: nextBranchId ?? null,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.customer.findUniqueOrThrow({
      where: { id: customerId },
      select: customerSelectFields,
    });
  });

  return formatCustomerResponse(updated);
}

/**
 * Decision #1 & #2 & #4: Bulk import contacts with strict row-level 10-digit phone validation
 * (no country-code or punctuation normalization), exact duplicate detection, and OWN scope enforcement for EMPLOYEE.
 */
export async function importCustomerContacts(
  actor: TenantRequestContext,
  rows: ImportCustomerRowInput[],
  defaults?: {
    status?: CustomerStatus;
    assignedEmployeeId?: string;
    customerSource?: string;
  }
) {
  const { tenantId } = actor;
  const ownOnly = isEmployeeOwnOnlyActor(actor);

  if (
    ownOnly &&
    defaults?.assignedEmployeeId &&
    defaults.assignedEmployeeId !== actor.userId
  ) {
    throw new ForbiddenError("Employees can only import customers assigned to themselves");
  }

  const defaultAssignedId = ownOnly
    ? actor.userId
    : (defaults?.assignedEmployeeId ?? actor.userId);
  const defaultEmp = await validateAssignedEmployee(tenantId, defaultAssignedId);

  const createdCustomers: ReturnType<typeof formatCustomerResponse>[] = [];
  const rejectedRows: Array<{ rowIndex: number; businessName?: string; errors: string[] }> = [];

  const seenPhonesInBatch = new Set<string>();
  const seenEmailsInBatch = new Set<string>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const rowErrors: string[] = [];

    const businessName = row.businessName?.trim() ?? "";
    const contactPerson = row.contactPerson?.trim() ?? "";
    const rawPhone = typeof row.phone === "string" ? row.phone : "";
    const cleanEmail = cleanOptionalEmail(row.email);

    if (!businessName) rowErrors.push("Business Name is required");
    if (!contactPerson) rowErrors.push("Contact Person is required");

    // Decision #1: Strict exact 10-digit check, NO normalization/stripping
    if (!PHONE_REGEX.test(rawPhone)) {
      rowErrors.push(
        "Phone number must be exactly 10 digits (0-9 only, no country code, spaces, or symbols)"
      );
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      rowErrors.push("Invalid email address");
    }

    if (ownOnly && row.assignedEmployeeId && row.assignedEmployeeId !== actor.userId) {
      rowErrors.push("Employees can only assign imported customers to themselves");
    }

    if (rawPhone && seenPhonesInBatch.has(rawPhone)) {
      rowErrors.push(`Duplicate phone number within import batch (${rawPhone})`);
    }
    if (cleanEmail && seenEmailsInBatch.has(cleanEmail)) {
      rowErrors.push(`Duplicate email within import batch (${cleanEmail})`);
    }

    if (rowErrors.length > 0) {
      rejectedRows.push({
        rowIndex: i,
        businessName: businessName || undefined,
        errors: rowErrors,
      });
      continue;
    }

    const rowAssignedId = ownOnly
      ? actor.userId
      : (row.assignedEmployeeId ?? defaultAssignedId);

    try {
      const rowEmp =
        rowAssignedId === defaultAssignedId
          ? defaultEmp
          : await validateAssignedEmployee(tenantId, rowAssignedId);
      const rowBranchId = row.branchId !== undefined ? row.branchId : rowEmp.branchId;
      await validateBranch(tenantId, rowBranchId);

      const created = await prisma.$transaction(async (tx) => {
        await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
          phone: rawPhone,
          email: cleanEmail,
        });

        const customerCode = await nextCustomerSequenceCode(tx, tenantId);
        const rec = await tx.customer.create({
          data: {
            tenantId,
            customerCode,
            businessName,
            contactPerson,
            category: row.category?.trim() || "Retail Partner",
            customerSource:
              row.customerSource?.trim() || defaults?.customerSource?.trim() || "CSV Upload",
            phone: rawPhone,
            email: cleanEmail,
            city: row.city?.trim() || null,
            state: row.state?.trim() || null,
            address: row.address?.trim() || null,
            taxId: row.taxId?.trim().toUpperCase() || null,
            assignedEmployeeId: rowAssignedId,
            branchId: rowBranchId ?? null,
            status: row.status ?? defaults?.status ?? "ACTIVE",
            createdByUserId: actor.userId,
            contacts: {
              create: {
                name: contactPerson,
                designation: "Primary Contact",
                phone: rawPhone,
                email: cleanEmail,
                isPrimary: true,
              },
            },
          },
          select: customerSelectFields,
        });

        return rec;
      });

      seenPhonesInBatch.add(rawPhone);
      if (cleanEmail) seenEmailsInBatch.add(cleanEmail);
      createdCustomers.push(formatCustomerResponse(created));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to import customer row";
      rejectedRows.push({
        rowIndex: i,
        businessName: businessName || undefined,
        errors: [message],
      });
    }
  }

  if (createdCustomers.length > 0) {
    await prisma.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CUSTOMERS_IMPORTED",
        module: "customers",
        entityType: "Customer",
        newValues: {
          importedCount: createdCustomers.length,
          rejectedCount: rejectedRows.length,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });
  }

  return {
    importedCount: createdCustomers.length,
    rejectedCount: rejectedRows.length,
    createdCustomers,
    rejectedRows,
  };
}

export async function convertLeadToCustomer(
  actor: TenantRequestContext,
  leadId: string,
  overrides?: {
    businessName?: string;
    category?: string;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    taxId?: string | null;
    assignedEmployeeId?: string;
  }
) {
  const { tenantId } = actor;
  const ownOnly = isEmployeeOwnOnlyActor(actor);

  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      tenantId,
      ...(ownOnly
        ? { OR: [{ assignedEmployeeId: actor.userId }, { createdByUserId: actor.userId }] }
        : {}),
    },
  });

  if (!lead) {
    throw new NotFoundError("Lead not found");
  }

  if (lead.status === "CONVERTED" || lead.convertedCustomerId) {
    throw new ConflictError("Lead has already been converted to a customer");
  }

  if (
    ownOnly &&
    overrides?.assignedEmployeeId &&
    overrides.assignedEmployeeId !== actor.userId
  ) {
    throw new ForbiddenError("Employees can only assign converted customers to themselves");
  }

  const assignedEmployeeId = ownOnly
    ? actor.userId
    : (overrides?.assignedEmployeeId ?? lead.assignedEmployeeId);
  const emp = await validateAssignedEmployee(tenantId, assignedEmployeeId);
  const branchId = lead.branchId ?? emp.branchId ?? null;
  await validateBranch(tenantId, branchId);

  const now = new Date();
  const cleanEmail = cleanOptionalEmail(lead.email);

  try {
    const converted = await prisma.$transaction(async (tx) => {
      await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
        phone: lead.phone,
        email: cleanEmail,
        excludeLeadId: lead.id,
      });

      const customerCode = await nextCustomerSequenceCode(tx, tenantId);
      const businessName =
        overrides?.businessName?.trim() || lead.companyName?.trim() || lead.leadName;

      const customer = await tx.customer.create({
        data: {
          tenantId,
          customerCode,
          businessName,
          contactPerson: lead.leadName,
          category: overrides?.category?.trim() || "Enterprise",
          customerSource: `Lead Conversion (${lead.leadSource})`,
          phone: lead.phone,
          email: cleanEmail,
          address: overrides?.address?.trim() || null,
          city: overrides?.city?.trim() || null,
          state: overrides?.state?.trim() || null,
          taxId: overrides?.taxId?.trim().toUpperCase() || null,
          assignedEmployeeId,
          branchId,
          status: "ACTIVE",
          notes: lead.notes,
          convertedFromLeadId: lead.id,
          convertedAt: now,
          createdByUserId: actor.userId,
          contacts: {
            create: {
              name: lead.leadName,
              designation: "Primary Contact",
              phone: lead.phone,
              email: cleanEmail,
              isPrimary: true,
            },
          },
        },
        select: { id: true },
      });

      await tx.lead.update({
        where: { tenantId_id: { tenantId, id: lead.id } },
        data: {
          status: "CONVERTED",
          convertedCustomerId: customer.id,
          convertedAt: now,
        },
      });

      await tx.tenantAuditLog.createMany({
        data: [
          {
            tenantId,
            userId: actor.userId,
            action: "LEAD_CONVERTED",
            module: "leads",
            entityType: "Lead",
            entityId: lead.id,
            oldValues: { status: lead.status } as Prisma.InputJsonValue,
            newValues: {
              status: "CONVERTED",
              convertedCustomerId: customer.id,
            } as Prisma.InputJsonValue,
            ipAddress: actor.ipAddress,
          },
          {
            tenantId,
            userId: actor.userId,
            action: "CUSTOMER_CREATED",
            module: "customers",
            entityType: "Customer",
            entityId: customer.id,
            newValues: {
              customerCode,
              businessName,
              convertedFromLeadId: lead.id,
            } as Prisma.InputJsonValue,
            ipAddress: actor.ipAddress,
          },
        ],
      });

      return tx.customer.findUniqueOrThrow({
        where: { id: customer.id },
        select: customerSelectFields,
      });
    });

    return formatCustomerResponse(converted);
  } catch (err) {
    mapPrismaUniqueConflict(err);
  }
}

export async function addCustomerContact(
  actor: TenantRequestContext,
  customerId: string,
  input: CustomerContactInput
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId, ...scopeWhere },
    select: { id: true },
  });
  if (!customer) {
    throw new NotFoundError("Customer not found");
  }

  const cleanEmail = cleanOptionalEmail(input.email);

  const contact = await prisma.$transaction(async (tx) => {
    if (input.isPrimary) {
      await tx.customerContact.updateMany({
        where: { tenantId, customerId, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    const created = await tx.customerContact.create({
      data: {
        tenantId,
        customerId,
        name: input.name.trim(),
        designation: input.designation?.trim() || "Contact",
        phone: input.phone,
        email: cleanEmail,
        isPrimary: Boolean(input.isPrimary),
      },
    });

    if (created.isPrimary) {
      await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
        phone: created.phone,
        email: created.email,
        excludeCustomerId: customerId,
      });
      await tx.customer.update({
        where: { tenantId_id: { tenantId, id: customerId } },
        data: {
          contactPerson: created.name,
          phone: created.phone,
          email: created.email,
        },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CUSTOMER_CONTACT_ADDED",
        module: "customers",
        entityType: "CustomerContact",
        entityId: created.id,
        newValues: {
          customerId,
          name: created.name,
          phone: created.phone,
          isPrimary: created.isPrimary,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return created;
  });

  return contact;
}

export async function updateCustomerContact(
  actor: TenantRequestContext,
  customerId: string,
  contactId: string,
  input: UpdateCustomerContactInput
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const existing = await prisma.customerContact.findFirst({
    where: {
      id: contactId,
      tenantId,
      customerId,
      customer: scopeWhere,
    },
  });
  if (!existing) {
    throw new NotFoundError("Customer contact not found");
  }

  const nextEmail =
    input.email !== undefined ? cleanOptionalEmail(input.email) : existing.email;

  try {
    return await prisma.$transaction(async (tx) => {
      if (input.isPrimary === true) {
        await tx.customerContact.updateMany({
          where: { tenantId, customerId, isPrimary: true, NOT: { id: contactId } },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.customerContact.update({
        where: { tenantId_id: { tenantId, id: contactId } },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.designation !== undefined
            ? { designation: input.designation.trim() || "Contact" }
            : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.email !== undefined ? { email: nextEmail } : {}),
          ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        },
      });

      if (updated.isPrimary) {
        await assertNoExactPhoneOrEmailDuplicate(tx, tenantId, {
          phone: updated.phone,
          email: updated.email,
          excludeCustomerId: customerId,
        });
        await tx.customer.update({
          where: { tenantId_id: { tenantId, id: customerId } },
          data: {
            contactPerson: updated.name,
            phone: updated.phone,
            email: updated.email,
          },
        });
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "CUSTOMER_CONTACT_UPDATED",
          module: "customers",
          entityType: "CustomerContact",
          entityId: contactId,
          newValues: input as unknown as Prisma.InputJsonValue,
          ipAddress: actor.ipAddress,
        },
      });

      return updated;
    });
  } catch (err) {
    mapPrismaUniqueConflict(err);
  }
}

export async function removeCustomerContact(
  actor: TenantRequestContext,
  customerId: string,
  contactId: string
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const contacts = await prisma.customerContact.findMany({
    where: { tenantId, customerId, customer: scopeWhere },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
  });

  if (contacts.length === 0) {
    throw new NotFoundError("Customer not found");
  }

  const target = contacts.find((c) => c.id === contactId);
  if (!target) {
    throw new NotFoundError("Customer contact not found");
  }

  if (contacts.length <= 1) {
    throw new BadRequestError("Cannot remove the last remaining contact for a customer");
  }

  await prisma.$transaction(async (tx) => {
    await tx.customerContact.delete({
      where: { tenantId_id: { tenantId, id: contactId } },
    });

    if (target.isPrimary) {
      const replacement = contacts.find((c) => c.id !== contactId)!;
      await tx.customerContact.update({
        where: { tenantId_id: { tenantId, id: replacement.id } },
        data: { isPrimary: true },
      });
      await tx.customer.update({
        where: { tenantId_id: { tenantId, id: customerId } },
        data: {
          contactPerson: replacement.name,
          phone: replacement.phone,
          email: replacement.email,
        },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "CUSTOMER_CONTACT_REMOVED",
        module: "customers",
        entityType: "CustomerContact",
        entityId: contactId,
        oldValues: {
          customerId,
          name: target.name,
          phone: target.phone,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });
  });

  return { deletedId: contactId };
}

export async function listCustomerNotes(
  actor: TenantRequestContext,
  customerId: string
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId, ...scopeWhere },
    select: { id: true },
  });
  if (!customer) {
    throw new NotFoundError("Customer not found");
  }

  const notes = await prisma.customerNote.findMany({
    where: { tenantId, customerId },
    orderBy: { createdAt: "desc" },
    include: {
      createdByUser: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  return notes.map((n) => ({
    id: n.id,
    customerId: n.customerId,
    title: n.title,
    description: n.description,
    createdByUserId: n.createdByUserId,
    createdByName: `${n.createdByUser.firstName} ${n.createdByUser.lastName}`.trim(),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  }));
}

export async function addCustomerNote(
  actor: TenantRequestContext,
  customerId: string,
  input: { title?: string; description: string }
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, tenantId, ...scopeWhere },
    select: { id: true },
  });
  if (!customer) {
    throw new NotFoundError("Customer not found");
  }

  const title = input.title?.trim() || "Account Note";
  const description = input.description.trim();

  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.customerNote.create({
      data: {
        tenantId,
        customerId,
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
        action: "CUSTOMER_NOTE_ADDED",
        module: "customers",
        entityType: "CustomerNote",
        entityId: created.id,
        newValues: {
          customerId,
          title,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return created;
  });

  return {
    id: note.id,
    customerId: note.customerId,
    title: note.title,
    description: note.description,
    createdByUserId: note.createdByUserId,
    createdByName: `${note.createdByUser.firstName} ${note.createdByUser.lastName}`.trim(),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

export async function getCustomerLedger(
  actor: TenantRequestContext,
  customerId?: string
) {
  const { tenantId } = actor;
  const scopeWhere = buildCustomerScopeFilter(actor);

  const allowedCustomers = await prisma.customer.findMany({
    where: {
      tenantId,
      ...scopeWhere,
      ...(customerId ? { id: customerId } : {}),
    },
    select: { id: true, businessName: true, customerCode: true },
  });

  if (customerId && allowedCustomers.length === 0) {
    throw new NotFoundError("Customer not found");
  }

  const customerIds = allowedCustomers.map((c) => c.id);
  const customerNameById = new Map(
    allowedCustomers.map((c) => [c.id, { name: c.businessName, code: c.customerCode }])
  );

  if (customerIds.length === 0) {
    return {
      summary: { totalDebit: 0, totalCredit: 0, netBalance: 0 },
      entries: [],
    };
  }

  const [invoices, payments, creditNotes] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        status: { notIn: ["DRAFT", "CANCELLED", "VOID"] },
      },
      select: {
        id: true,
        customerId: true,
        invoiceNumber: true,
        issueDate: true,
        totalAmount: true,
        notes: true,
        createdAt: true,
      },
    }),
    prisma.payment.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        paymentStatus: "COMPLETED",
      },
      select: {
        id: true,
        customerId: true,
        paymentNumber: true,
        paymentDate: true,
        paymentMethod: true,
        amount: true,
        remarks: true,
        createdAt: true,
      },
    }),
    prisma.creditNote.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        status: { in: ["ISSUED", "APPLIED"] },
      },
      select: {
        id: true,
        customerId: true,
        creditNoteNumber: true,
        issueDate: true,
        totalAmount: true,
        reason: true,
        createdAt: true,
      },
    }),
  ]);

  type RawLedgerEntry = {
    id: string;
    customerId: string;
    customerName: string;
    customerCode: string;
    date: string;
    sortTime: number;
    createdMs: number;
    type: "Invoice" | "Payment" | "Credit Note";
    reference: string;
    notes: string;
    debit: number;
    credit: number;
  };

  const raw: RawLedgerEntry[] = [];

  for (const inv of invoices) {
    const cust = customerNameById.get(inv.customerId);
    raw.push({
      id: `inv-${inv.id}`,
      customerId: inv.customerId,
      customerName: cust?.name ?? "",
      customerCode: cust?.code ?? "",
      date: inv.issueDate.toISOString().slice(0, 10),
      sortTime: inv.issueDate.getTime() || inv.createdAt.getTime(),
      createdMs: inv.createdAt.getTime(),
      type: "Invoice",
      reference: inv.invoiceNumber,
      notes: inv.notes || "Posted sales invoice",
      debit: Number(inv.totalAmount),
      credit: 0,
    });
  }

  for (const pay of payments) {
    const cust = customerNameById.get(pay.customerId);
    raw.push({
      id: `pay-${pay.id}`,
      customerId: pay.customerId,
      customerName: cust?.name ?? "",
      customerCode: cust?.code ?? "",
      date: pay.paymentDate.toISOString().slice(0, 10),
      sortTime: pay.paymentDate.getTime() || pay.createdAt.getTime(),
      createdMs: pay.createdAt.getTime(),
      type: "Payment",
      reference: pay.paymentNumber,
      notes: pay.remarks || `Payment received (${pay.paymentMethod})`,
      debit: 0,
      credit: Number(pay.amount),
    });
  }

  for (const cn of creditNotes) {
    if (!cn.customerId) continue;
    const cust = customerNameById.get(cn.customerId);
    raw.push({
      id: `cn-${cn.id}`,
      customerId: cn.customerId,
      customerName: cust?.name ?? "",
      customerCode: cust?.code ?? "",
      date: cn.issueDate.toISOString().slice(0, 10),
      sortTime: cn.issueDate.getTime() || cn.createdAt.getTime(),
      createdMs: cn.createdAt.getTime(),
      type: "Credit Note",
      reference: cn.creditNoteNumber,
      notes: cn.reason,
      debit: 0,
      credit: Number(cn.totalAmount),
    });
  }

  raw.sort((a, b) => a.sortTime - b.sortTime || a.createdMs - b.createdMs);

  let runningBalance = 0;
  let totalDebit = 0;
  let totalCredit = 0;

  const entries = raw.map(({ sortTime: _sortTime, createdMs: _createdMs, ...entry }) => {
    runningBalance = Number((runningBalance + entry.debit - entry.credit).toFixed(2));
    totalDebit = Number((totalDebit + entry.debit).toFixed(2));
    totalCredit = Number((totalCredit + entry.credit).toFixed(2));
    return {
      ...entry,
      runningBalance,
    };
  });

  return {
    summary: {
      totalDebit,
      totalCredit,
      netBalance: Number((totalDebit - totalCredit).toFixed(2)),
    },
    entries,
  };
}

export async function exportCustomerLedgerCsv(
  actor: TenantRequestContext,
  customerId?: string
) {
  const ledger = await getCustomerLedger(actor, customerId);
  const esc = (val: string | number) => `"${String(val ?? "").replace(/"/g, '""')}"`;

  const header = [
    "Date",
    "Customer Code",
    "Customer Name",
    "Type",
    "Reference",
    "Particulars",
    "Debit",
    "Credit",
    "Running Balance",
  ];

  const rows = ledger.entries.map((e) =>
    [
      e.date,
      e.customerCode,
      e.customerName,
      e.type,
      e.reference,
      e.notes,
      e.debit.toFixed(2),
      e.credit.toFixed(2),
      e.runningBalance.toFixed(2),
    ]
      .map(esc)
      .join(",")
  );

  await prisma.tenantAuditLog.create({
    data: {
      tenantId: actor.tenantId,
      userId: actor.userId,
      action: "CUSTOMER_LEDGER_EXPORTED",
      module: "customer_ledger",
      entityType: "Customer",
      entityId: customerId ?? null,
      newValues: { exportedRows: ledger.entries.length } as Prisma.InputJsonValue,
      ipAddress: actor.ipAddress,
    },
  });

  return {
    csv: [header.map(esc).join(","), ...rows].join("\n"),
    exportedCount: ledger.entries.length,
    summary: ledger.summary,
  };
}
