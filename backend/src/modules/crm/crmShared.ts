import type { Prisma } from "../../generated/prisma/client.js";
import type { ActivityTargetType, DocumentType } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

/**
 * Shared helpers for CRM & Activities modules (Calls, Follow-ups, Calendar, Tasks, Attendance, Visits, Leaves).
 * Keeps tenant scoping, sequence generation, self-approval guards, and reference checks DRY.
 */

export async function getDirectReportUserIds(
  tenantId: string,
  managerUserId: string
): Promise<string[]> {
  const reports = await prisma.user.findMany({
    where: { tenantId, reportingManagerId: managerUserId, status: "ACTIVE" },
    select: { id: true },
  });
  return reports.map((r) => r.id);
}

export type ResolvedScopeAccess =
  | { level: "COMPANY" }
  | { level: "BRANCH"; branchIds: string[] }
  | { level: "DIRECT_REPORTS"; userIds: string[] }
  | { level: "OWN"; userIds: string[] };

export async function resolveModuleScopeAccess(
  ctx: TenantRequestContext,
  moduleKey: string,
  extraFallbackModules: string[] = []
): Promise<ResolvedScopeAccess> {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return { level: "COMPANY" };
  }

  const candidateModules = new Set([moduleKey, ...extraFallbackModules, "*"]);
  const relevantScopes = ctx.dataScopes.filter((s) => candidateModules.has(s.module));

  if (relevantScopes.some((s) => s.scopeType === "COMPANY")) {
    return { level: "COMPANY" };
  }

  const branchIds = relevantScopes
    .filter((s) => s.scopeType === "BRANCH" && s.scopeReferenceId)
    .map((s) => s.scopeReferenceId!);

  if (branchIds.length > 0) {
    return { level: "BRANCH", branchIds };
  }

  // Sales Manager / Inventory Manager default to direct reports + self when no explicit COMPANY/BRANCH scope
  const isManagerRole = ctx.roleCodes.some(
    (c) => c === "SALES_MANAGER" || c === "INVENTORY_MANAGER"
  );
  if (isManagerRole) {
    const directIds = await getDirectReportUserIds(ctx.tenantId, ctx.userId);
    return { level: "DIRECT_REPORTS", userIds: [ctx.userId, ...directIds] };
  }

  return { level: "OWN", userIds: [ctx.userId] };
}

export function buildScopedWhere(
  scope: ResolvedScopeAccess,
  ownerField: string,
  branchField: string | null,
  ctx: TenantRequestContext,
  creatorField?: string
): Record<string, unknown> {
  if (scope.level === "COMPANY") {
    return {};
  }

  if (scope.level === "BRANCH" && branchField) {
    const orClauses: Record<string, unknown>[] = [
      { [branchField]: { in: scope.branchIds } },
      { [ownerField]: ctx.userId },
    ];
    if (creatorField) orClauses.push({ [creatorField]: ctx.userId });
    return { OR: orClauses };
  }

  if (scope.level === "DIRECT_REPORTS") {
    const orClauses: Record<string, unknown>[] = [{ [ownerField]: { in: scope.userIds } }];
    if (creatorField) orClauses.push({ [creatorField]: ctx.userId });
    return { OR: orClauses };
  }

  const orClauses: Record<string, unknown>[] = [{ [ownerField]: ctx.userId }];
  if (creatorField) orClauses.push({ [creatorField]: ctx.userId });
  return { OR: orClauses };
}

export async function nextTenantDocumentSequence(
  tx: Prisma.TransactionClient,
  tenantId: string,
  documentType: DocumentType,
  defaultPrefix: string
): Promise<string> {
  const existing = await tx.documentSequence.findFirst({
    where: { tenantId, documentType, branchId: null, financialYear: null },
  });

  if (!existing) {
    await tx.documentSequence.create({
      data: {
        tenantId,
        documentType,
        prefix: defaultPrefix,
        nextNumber: 2,
        numberPadding: 5,
        resetPolicy: "NEVER",
      },
    });
    return `${defaultPrefix}${String(1).padStart(5, "0")}`;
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
    throw new ConflictError(`Concurrent ${documentType} sequence conflict; please retry`);
  }

  const suffix = existing.suffix ?? "";
  return `${existing.prefix}${String(assigned).padStart(existing.numberPadding, "0")}${suffix}`;
}

export async function validateActiveTenantUser(
  tenantId: string,
  userId: string,
  label = "Employee"
) {
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: userId } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      status: true,
      branchId: true,
    },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new BadRequestError(`${label} must be an active user in this tenant`);
  }
  return user;
}

export async function validateOptionalTenantBranch(
  tenantId: string,
  branchId: string | null | undefined
) {
  if (!branchId) return null;
  const branch = await prisma.branch.findUnique({
    where: { tenantId_id: { tenantId, id: branchId } },
    select: { id: true, branchName: true },
  });
  if (!branch) {
    throw new BadRequestError("Referenced branch does not belong to this tenant");
  }
  return branch;
}

export async function validateOptionalTenantFile(
  tenantId: string,
  fileId: string | null | undefined
) {
  if (!fileId) return null;
  const file = await prisma.tenantFile.findUnique({
    where: { tenantId_id: { tenantId, id: fileId } },
    select: { id: true, originalFileName: true },
  });
  if (!file) {
    throw new BadRequestError("Referenced attachment file does not belong to this tenant");
  }
  return file;
}

export async function validateActivityTarget(
  tenantId: string,
  targetType: ActivityTargetType,
  leadId?: string | null,
  customerId?: string | null
) {
  if (targetType === "LEAD") {
    if (!leadId) {
      throw new BadRequestError("leadId is required when targetType is LEAD");
    }
    const lead = await prisma.lead.findUnique({
      where: { tenantId_id: { tenantId, id: leadId } },
      select: {
        id: true,
        leadCode: true,
        leadName: true,
        companyName: true,
        phone: true,
        branchId: true,
      },
    });
    if (!lead) {
      throw new BadRequestError("Referenced lead does not belong to this tenant");
    }
    return { lead, customer: null };
  }

  if (!customerId) {
    throw new BadRequestError("customerId is required when targetType is CUSTOMER");
  }
  const customer = await prisma.customer.findUnique({
    where: { tenantId_id: { tenantId, id: customerId } },
    select: {
      id: true,
      customerCode: true,
      businessName: true,
      contactPerson: true,
      phone: true,
      address: true,
      city: true,
      branchId: true,
    },
  });
  if (!customer) {
    throw new BadRequestError("Referenced customer does not belong to this tenant");
  }
  return { lead: null, customer };
}

/**
 * Self-approval rule: users cannot approve/verify their own requests
 * (leaves, attendance corrections, task completion reviews) unless COMPANY_SUPER_ADMIN.
 */
export function assertNotSelfApproval(
  actor: TenantRequestContext,
  targetOwnerUserId: string,
  actionDescription: string
): void {
  if (actor.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return;
  }
  if (actor.userId === targetOwnerUserId) {
    throw new ForbiddenError(
      `Users cannot approve or review their own ${actionDescription}; another authorized reviewer or Company Super Admin must approve it`
    );
  }
}

export function parseIsoDateOnly(value: string, fieldName = "date"): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestError(`${fieldName} must be in YYYY-MM-DD format`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError(`Invalid ${fieldName}`);
  }
  return parsed;
}

export function toIsoDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function getTodayIsoDateUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
