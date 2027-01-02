import crypto from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import type {
  DataScopeType,
  EmploymentType,
  InvitationStatus,
  PermissionEffect,
  SalesWorkingMode,
  UserStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { hashPassword, hashToken } from "../../lib/security.js";
import { assertRoleAssignmentAllowed } from "../rbac/rbac.service.js";

export interface DataScopeInput {
  module: string;
  scopeType: DataScopeType;
  scopeReferenceId?: string | null;
}

export interface CreateTenantUserInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  name?: string;
  email: string;
  phone: string;
  password: string;
  employeeCode?: string | null;
  designation?: string | null;
  branchId?: string | null;
  storeId?: string | null;
  authorizedStoreIds?: string[];
  authorizedWorkingModes?: SalesWorkingMode[];
  defaultWorkingMode?: SalesWorkingMode | null;
  reportingManagerId?: string | null;
  directReportIds?: string[];
  employmentType?: EmploymentType | null;
  status?: "ACTIVE" | "INACTIVE";
  roleId?: string;
  roleCodes?: string[];
  dataScopes?: DataScopeInput[];
}

export interface UpdateTenantUserInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  name?: string;
  phone?: string | null;
  password?: string;
  employeeCode?: string | null;
  designation?: string | null;
  branchId?: string | null;
  storeId?: string | null;
  authorizedStoreIds?: string[];
  authorizedWorkingModes?: SalesWorkingMode[];
  defaultWorkingMode?: SalesWorkingMode | null;
  reportingManagerId?: string | null;
  directReportIds?: string[];
  employmentType?: EmploymentType | null;
  status?: UserStatus;
  roleId?: string;
  roleCodes?: string[];
}

/**
 * Syncs direct reports (Field/Store Executives) under a Sales Manager inside a transaction.
 */
async function syncSalesManagerDirectReports(
  tx: Prisma.TransactionClient,
  tenantId: string,
  managerUserId: string,
  isSalesManager: boolean,
  directReportIds: readonly string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(directReportIds)).filter((id) => id !== managerUserId);
  if (!isSalesManager && uniqueIds.length > 0) {
    throw new BadRequestError(
      "Direct report assignment in employee form is only supported for Sales Managers"
    );
  }
  if (uniqueIds.length > 0) {
    const validUsers = await tx.user.findMany({
      where: { tenantId, id: { in: uniqueIds } },
      select: { id: true },
    });
    if (validUsers.length !== uniqueIds.length) {
      throw new BadRequestError("One or more assigned executives do not belong to this tenant");
    }
  }
  await tx.user.updateMany({
    where: {
      tenantId,
      reportingManagerId: managerUserId,
      ...(uniqueIds.length > 0 ? { id: { notIn: uniqueIds } } : {}),
    },
    data: { reportingManagerId: null },
  });
  if (uniqueIds.length > 0) {
    await tx.user.updateMany({
      where: { tenantId, id: { in: uniqueIds } },
      data: { reportingManagerId: managerUserId },
    });
  }
}

export interface UserPermissionOverrideInput {
  permissionCode: string;
  effect: PermissionEffect;
  reason?: string | null;
  expiresAt?: string | null;
}

function resolveNameParts(input: {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  name?: string;
}): { firstName: string; lastName: string } {
  if (input.firstName !== undefined) {
    return {
      firstName: input.firstName.trim(),
      lastName: (input.lastName ?? "").trim(),
    };
  }
  const combined = (input.fullName ?? input.name ?? "").trim();
  if (!combined) {
    throw new BadRequestError("Full name or firstName/lastName is required");
  }
  const parts = combined.split(/\s+/);
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

function buildAvatarInitials(firstName: string, lastName: string): string {
  const full = `${firstName} ${lastName}`.trim();
  const initials = full
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return initials || "US";
}

function mapInvitationDisplayStatus(
  invStatus: InvitationStatus | null,
  hasPassword: boolean
): "Accepted" | "Pending Invite" | "Expired" | "Not Sent" {
  if (invStatus === "ACCEPTED") return "Accepted";
  if (invStatus === "PENDING") return "Pending Invite";
  if (invStatus === "EXPIRED") return "Expired";
  return hasPassword ? "Accepted" : "Not Sent";
}

const userSelectFields = {
  id: true,
  tenantId: true,
  employeeCode: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  passwordHash: true,
  designation: true,
  branchId: true,
  storeId: true,
  authorizedWorkingModes: true,
  defaultWorkingMode: true,
  reportingManagerId: true,
  employmentType: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, branchName: true } },
  store: { select: { id: true, storeName: true } },
  storeAssignments: {
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { storeId: true, isDefault: true },
  },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
  userRoles: {
    select: {
      assignedAt: true,
      expiresAt: true,
      role: { select: { id: true, code: true, name: true } },
    },
  },
  dataScopes: {
    select: { id: true, module: true, scopeType: true, scopeReferenceId: true },
  },
  permissionOverrides: {
    select: {
      effect: true,
      reason: true,
      expiresAt: true,
      permission: { select: { code: true } },
    },
  },
} satisfies Prisma.UserSelect;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof userSelectFields }>;

function formatUserResponse(
  user: SelectedUser,
  latestInviteStatus: InvitationStatus | null = null
) {
  const fullName = `${user.firstName} ${user.lastName}`.trim();
  const primaryRole = user.userRoles[0]?.role ?? null;
  const reportingManagerName = user.reportingManager
    ? `${user.reportingManager.firstName} ${user.reportingManager.lastName}`.trim()
    : null;
  const authorizedStoreIds = user.storeAssignments.map((a) => a.storeId);
  if (user.storeId && !authorizedStoreIds.includes(user.storeId)) {
    authorizedStoreIds.unshift(user.storeId);
  }
  const roleCodes = user.userRoles.map((ur) => ur.role.code);
  const authorizedWorkingModes: SalesWorkingMode[] =
    user.authorizedWorkingModes.length > 0
      ? user.authorizedWorkingModes
      : roleCodes.includes("STORE_EXECUTIVE")
        ? ["IN_HOUSE"]
        : roleCodes.includes("SALES_EXECUTIVE")
          ? ["FIELD"]
          : [];

  return {
    id: user.id,
    tenantId: user.tenantId,
    employeeCode: user.employeeCode,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName,
    name: fullName,
    avatarInitials: buildAvatarInitials(user.firstName, user.lastName),
    username: user.email.split("@")[0].toLowerCase(),
    email: user.email,
    phone: user.phone,
    designation: user.designation,
    branchId: user.branchId,
    branchName: user.branch?.branchName ?? null,
    storeId: user.storeId ?? authorizedStoreIds[0] ?? null,
    storeName: user.store?.storeName ?? null,
    authorizedStoreIds,
    authorizedWorkingModes,
    defaultWorkingMode: user.defaultWorkingMode ?? null,
    reportingManagerId: user.reportingManagerId,
    reportingManagerName,
    employmentType: user.employmentType,
    roleId: primaryRole?.id ?? null,
    roleCode: primaryRole?.code ?? null,
    roleLabel: primaryRole?.name ?? null,
    roles: user.userRoles.map((ur) => ur.role),
    assignedRoles: user.userRoles.map((ur) => ur.role.name),
    status: user.status,
    invitationStatus: mapInvitationDisplayStatus(latestInviteStatus, Boolean(user.passwordHash)),
    dataScopes: user.dataScopes,
    permissionOverrides: user.permissionOverrides.map((ov) => ({
      permissionCode: ov.permission.code,
      effect: ov.effect,
      reason: ov.reason,
      expiresAt: ov.expiresAt,
    })),
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function resolveAndValidateTargetRoles(
  tenantId: string,
  input: { roleId?: string; roleCodes?: string[] },
  actor: TenantRequestContext
) {
  const roleCodes = Array.from(new Set(input.roleCodes ?? []));
  if (!input.roleId && roleCodes.length === 0) {
    throw new BadRequestError("Either roleId or roleCodes must be provided");
  }

  const roles = await prisma.role.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      OR: [
        ...(input.roleId ? [{ id: input.roleId }] : []),
        ...(roleCodes.length > 0 ? [{ code: { in: roleCodes } }] : []),
      ],
    },
    include: {
      rolePermissions: {
        where: { granted: true },
        include: { permission: { select: { code: true } } },
      },
    },
  });

  if (input.roleId && !roles.some((r) => r.id === input.roleId)) {
    throw new BadRequestError("Specified roleId does not exist or is inactive in this tenant");
  }
  const foundCodes = new Set(roles.map((r) => r.code));
  const missingCodes = roleCodes.filter((c) => !foundCodes.has(c));
  if (missingCodes.length > 0) {
    throw new BadRequestError("One or more specified roles do not exist or are inactive", {
      missingRoles: missingCodes,
    });
  }

  const targetCodes = roles.map((r) => r.code);
  const targetPermissionCodes = Array.from(
    new Set(roles.flatMap((r) => r.rolePermissions.map((rp) => rp.permission.code)))
  );

  assertRoleAssignmentAllowed(actor.roleCodes, actor.permissions, targetCodes, targetPermissionCodes);
  await assertActorDelegationCeiling(actor, { roleCodes: targetCodes });
  return roles;
}

async function assertActorDelegationCeiling(
  actor: TenantRequestContext,
  check: {
    roleCodes?: string[];
    branchId?: string | null;
    dataScopes?: DataScopeInput[];
  }
) {
  if (actor.roleCodes.includes("COMPANY_SUPER_ADMIN")) return;

  const ceiling = await prisma.adminDelegationCeiling.findUnique({
    where: { tenantId_adminUserId: { tenantId: actor.tenantId, adminUserId: actor.userId } },
  });
  if (!ceiling || !ceiling.isActive) return;

  if (check.roleCodes && ceiling.manageableRoleCodes.length > 0) {
    const disallowed = check.roleCodes.filter(
      (code) => !ceiling.manageableRoleCodes.includes(code)
    );
    if (disallowed.length > 0) {
      throw new ForbiddenError(
        `Role assignment exceeds your Company Admin delegation ceiling (${disallowed.join(", ")})`
      );
    }
  }

  if (ceiling.allowedBranchIds.length > 0) {
    if (
      check.branchId &&
      !ceiling.allowedBranchIds.includes(check.branchId)
    ) {
      throw new ForbiddenError(
        "Selected branch is outside your Company Admin delegation ceiling"
      );
    }
    if (check.dataScopes) {
      for (const s of check.dataScopes) {
        if (
          s.scopeType === "BRANCH" &&
          s.scopeReferenceId &&
          !ceiling.allowedBranchIds.includes(s.scopeReferenceId)
        ) {
          throw new ForbiddenError(
            "Assigned branch scope is outside your Company Admin delegation ceiling"
          );
        }
      }
    }
  }

  if (ceiling.maxScope !== "COMPANY" && check.dataScopes) {
    const hasCompanyScope = check.dataScopes.some((s) => s.scopeType === "COMPANY");
    if (hasCompanyScope) {
      throw new ForbiddenError(
        `Cannot assign COMPANY-wide scope; your delegation ceiling maximum is ${ceiling.maxScope}`
      );
    }
  }
}

async function validateBranchAndStore(
  tenantId: string,
  branchId: string | null | undefined,
  storeId: string | null | undefined
): Promise<{ resolvedBranchId: string | null; resolvedStoreId: string | null }> {
  let resolvedBranchId = branchId ?? null;
  const resolvedStoreId = storeId ?? null;

  if (resolvedBranchId) {
    const branch = await prisma.branch.findUnique({
      where: { tenantId_id: { tenantId, id: resolvedBranchId } },
      select: { id: true },
    });
    if (!branch) {
      throw new BadRequestError("Referenced branch does not belong to this tenant");
    }
  }

  if (resolvedStoreId) {
    const store = await prisma.store.findUnique({
      where: { tenantId_id: { tenantId, id: resolvedStoreId } },
      select: { id: true, branchId: true },
    });
    if (!store) {
      throw new BadRequestError("Referenced store does not belong to this tenant");
    }
    if (resolvedBranchId && store.branchId !== resolvedBranchId) {
      throw new BadRequestError("Referenced store does not belong to the selected branch");
    }
    if (!resolvedBranchId) {
      resolvedBranchId = store.branchId;
    }
  }

  return { resolvedBranchId, resolvedStoreId };
}

async function validateDataScopes(tenantId: string, scopes: DataScopeInput[]): Promise<void> {
  for (const scope of scopes) {
    if (scope.scopeType === "OWN" || scope.scopeType === "COMPANY") {
      if (scope.scopeReferenceId) {
        throw new BadRequestError(`${scope.scopeType} scope must not specify a scopeReferenceId`);
      }
      continue;
    }

    if (!scope.scopeReferenceId) {
      throw new BadRequestError(`${scope.scopeType} scope requires a valid scopeReferenceId`);
    }

    if (scope.scopeType === "BRANCH") {
      const branch = await prisma.branch.findUnique({
        where: { tenantId_id: { tenantId, id: scope.scopeReferenceId } },
        select: { id: true },
      });
      if (!branch) throw new BadRequestError("Referenced branch does not belong to this tenant");
    } else if (scope.scopeType === "STORE") {
      const store = await prisma.store.findUnique({
        where: { tenantId_id: { tenantId, id: scope.scopeReferenceId } },
        select: { id: true },
      });
      if (!store) throw new BadRequestError("Referenced store does not belong to this tenant");
    } else if (scope.scopeType === "WAREHOUSE") {
      const warehouse = await prisma.warehouse.findUnique({
        where: { tenantId_id: { tenantId, id: scope.scopeReferenceId } },
        select: { id: true },
      });
      if (!warehouse) throw new BadRequestError("Referenced warehouse does not belong to this tenant");
    }
  }
}

async function validateReportingManager(tenantId: string, managerId: string | null | undefined) {
  if (!managerId) return;
  const manager = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: managerId } },
    select: { id: true },
  });
  if (!manager) {
    throw new BadRequestError("Reporting manager does not belong to this tenant");
  }
}

async function generateNextEmployeeCode(
  tx: Prisma.TransactionClient,
  tenantId: string
): Promise<string> {
  const count = await tx.user.count({ where: { tenantId } });
  let seq = count + 1;
  while (true) {
    const candidate = `EMP-${String(seq).padStart(4, "0")}`;
    const exists = await tx.user.findUnique({
      where: { tenantId_employeeCode: { tenantId, employeeCode: candidate } },
      select: { id: true },
    });
    if (!exists) return candidate;
    seq += 1;
  }
}

async function assertTargetUserMutableByActor(
  tenantId: string,
  targetUserId: string,
  actor: TenantRequestContext
) {
  const target = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: targetUserId } },
    include: {
      userRoles: {
        include: { role: { select: { code: true } } },
      },
    },
  });

  if (!target) {
    throw new NotFoundError("User not found");
  }

  const targetRoleCodes = target.userRoles.map((ur) => ur.role.code);
  const isActorSuperAdmin = actor.roleCodes.includes("COMPANY_SUPER_ADMIN");

  if (!isActorSuperAdmin) {
    if (
      targetRoleCodes.includes("COMPANY_SUPER_ADMIN") ||
      targetRoleCodes.includes("COMPANY_ADMIN")
    ) {
      throw new ForbiddenError("Only a Company Super Admin can modify admin-level users");
    }
  }

  return { target, targetRoleCodes };
}

async function assertNotLastActiveSuperAdmin(tenantId: string, targetUserId: string) {
  const activeSuperAdminCount = await prisma.userRole.count({
    where: {
      tenantId,
      userId: { not: targetUserId },
      role: { code: "COMPANY_SUPER_ADMIN", status: "ACTIVE" },
      user: { status: "ACTIVE" },
    },
  });

  if (activeSuperAdminCount === 0) {
    throw new BadRequestError("Tenant must retain at least one active Company Super Admin");
  }
}

async function getLatestInvitationStatusMap(tenantId: string, emails: string[]) {
  if (emails.length === 0) return new Map<string, InvitationStatus>();
  const invites = await prisma.userInvitation.findMany({
    where: { tenantId, email: { in: emails } },
    orderBy: { createdAt: "desc" },
    select: { email: true, status: true },
  });
  const map = new Map<string, InvitationStatus>();
  for (const inv of invites) {
    if (!map.has(inv.email)) {
      map.set(inv.email, inv.status);
    }
  }
  return map;
}

/** Creates an employee/user supporting all frontend fields plus direct-password or invitation onboarding. */
export async function createTenantUser(actor: TenantRequestContext, input: CreateTenantUserInput) {
  const { tenantId } = actor;
  const { firstName, lastName } = resolveNameParts(input);

  const existingEmail = await prisma.user.findUnique({
    where: { tenantId_email: { tenantId, email: input.email } },
    select: { id: true },
  });
  if (existingEmail) {
    throw new ConflictError("A user with this email already exists in the company");
  }

  if (input.employeeCode) {
    const existingCode = await prisma.user.findUnique({
      where: { tenantId_employeeCode: { tenantId, employeeCode: input.employeeCode } },
      select: { id: true },
    });
    if (existingCode) {
      throw new ConflictError("A user with this employee code already exists in the company");
    }
  }

  const roles = await resolveAndValidateTargetRoles(
    tenantId,
    { roleId: input.roleId, roleCodes: input.roleCodes },
    actor
  );
  await validateReportingManager(tenantId, input.reportingManagerId);

  const uniqueAuthorizedStoreIds = Array.from(
    new Set([...(input.authorizedStoreIds ?? []), ...(input.storeId ? [input.storeId] : [])])
  );
  if (uniqueAuthorizedStoreIds.length > 0) {
    const validStores = await prisma.store.findMany({
      where: { tenantId, id: { in: uniqueAuthorizedStoreIds } },
      select: { id: true },
    });
    if (validStores.length !== uniqueAuthorizedStoreIds.length) {
      throw new BadRequestError("One or more selected stores do not belong to this tenant");
    }
  }

  const primaryStoreId = input.storeId ?? uniqueAuthorizedStoreIds[0] ?? null;
  const { resolvedBranchId, resolvedStoreId } = await validateBranchAndStore(
    tenantId,
    input.branchId,
    primaryStoreId
  );

  const targetRoleCodes = roles.map((r) => r.code);
  const resolvedWorkingModes: SalesWorkingMode[] =
    input.authorizedWorkingModes && input.authorizedWorkingModes.length > 0
      ? Array.from(new Set(input.authorizedWorkingModes))
      : targetRoleCodes.includes("STORE_EXECUTIVE")
        ? ["IN_HOUSE"]
        : targetRoleCodes.includes("SALES_EXECUTIVE")
          ? ["FIELD"]
          : [];
  const resolvedDefaultMode: SalesWorkingMode | null =
    input.defaultWorkingMode && resolvedWorkingModes.includes(input.defaultWorkingMode)
      ? input.defaultWorkingMode
      : resolvedWorkingModes.length === 1
        ? resolvedWorkingModes[0]
        : null;

  const scopes: DataScopeInput[] =
    input.dataScopes && input.dataScopes.length > 0
      ? input.dataScopes
      : resolvedStoreId
        ? [{ module: "*", scopeType: "STORE", scopeReferenceId: resolvedStoreId }]
        : resolvedBranchId
          ? [{ module: "*", scopeType: "BRANCH", scopeReferenceId: resolvedBranchId }]
          : [];

  if (scopes.length > 0) {
    await validateDataScopes(tenantId, scopes);
  }
  await assertActorDelegationCeiling(actor, {
    branchId: resolvedBranchId,
    dataScopes: scopes,
  });

  const passwordHash = await hashPassword(input.password);
  const userStatus: UserStatus = input.status ?? "ACTIVE";
  const designation = input.designation?.trim() || roles[0].name;

  const createdUser = await prisma.$transaction(async (tx) => {
    const employeeCode =
      input.employeeCode?.trim() || (await generateNextEmployeeCode(tx, tenantId));

    const user = await tx.user.create({
      data: {
        tenantId,
        employeeCode,
        firstName,
        lastName,
        email: input.email,
        phone: input.phone,
        passwordHash,
        designation,
        branchId: resolvedBranchId,
        storeId: resolvedStoreId,
        authorizedWorkingModes: resolvedWorkingModes,
        defaultWorkingMode: resolvedDefaultMode,
        reportingManagerId: input.reportingManagerId ?? null,
        employmentType: input.employmentType ?? null,
        status: userStatus,
      },
      select: { id: true },
    });

    if (uniqueAuthorizedStoreIds.length > 0) {
      await tx.userStoreAssignment.createMany({
        data: uniqueAuthorizedStoreIds.map((stId) => ({
          tenantId,
          userId: user.id,
          storeId: stId,
          isDefault: stId === resolvedStoreId,
        })),
      });
    }

    await tx.userRole.createMany({
      data: roles.map((role) => ({
        tenantId,
        userId: user.id,
        roleId: role.id,
        assignedByUserId: actor.userId,
      })),
    });

    if (scopes.length > 0) {
      await tx.userDataScope.createMany({
        data: scopes.map((scope) => ({
          tenantId,
          userId: user.id,
          module: scope.module,
          scopeType: scope.scopeType,
          scopeReferenceId: scope.scopeReferenceId ?? null,
        })),
      });
    }

    if (input.directReportIds !== undefined) {
      await syncSalesManagerDirectReports(
        tx,
        tenantId,
        user.id,
        roles.some((r) => r.code === "SALES_MANAGER"),
        input.directReportIds
      );
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_CREATED",
        module: "users",
        entityType: "User",
        entityId: user.id,
        newValues: {
          email: input.email,
          employeeCode,
          branchId: resolvedBranchId,
          storeId: resolvedStoreId,
          roleCodes: roles.map((r) => r.code),
          status: userStatus,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: user.id },
      select: userSelectFields,
    });
  });

  return formatUserResponse(createdUser, null);
}

export async function listTenantUsers(
  tenantId: string,
  filters: { roleCode?: string; status?: UserStatus; search?: string }
) {
  const q = filters.search?.trim();
  const users = await prisma.user.findMany({
    where: {
      tenantId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.roleCode
        ? { userRoles: { some: { role: { code: filters.roleCode } } } }
        : {}),
      ...(q
        ? {
            OR: [
              { firstName: { contains: q, mode: "insensitive" } },
              { lastName: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { employeeCode: { contains: q, mode: "insensitive" } },
              { designation: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    select: userSelectFields,
  });

  const inviteMap = await getLatestInvitationStatusMap(
    tenantId,
    users.map((u) => u.email)
  );
  return users.map((u) => formatUserResponse(u, inviteMap.get(u.email) ?? null));
}

export async function getTenantUserById(tenantId: string, userId: string) {
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: userId } },
    select: userSelectFields,
  });

  if (!user) {
    throw new NotFoundError("User not found");
  }
  const inviteMap = await getLatestInvitationStatusMap(tenantId, [user.email]);
  return formatUserResponse(user, inviteMap.get(user.email) ?? null);
}

export async function updateTenantUser(
  actor: TenantRequestContext,
  targetUserId: string,
  input: UpdateTenantUserInput
) {
  const { tenantId } = actor;
  const { target, targetRoleCodes } = await assertTargetUserMutableByActor(
    tenantId,
    targetUserId,
    actor
  );

  if (
    input.status &&
    input.status !== "ACTIVE" &&
    targetRoleCodes.includes("COMPANY_SUPER_ADMIN")
  ) {
    await assertNotLastActiveSuperAdmin(tenantId, targetUserId);
  }

  if (input.reportingManagerId === targetUserId) {
    throw new BadRequestError("A user cannot be their own reporting manager");
  }
  await validateReportingManager(tenantId, input.reportingManagerId);

  const hasStoreAssignmentsUpdate = input.authorizedStoreIds !== undefined;
  const uniqueAuthorizedStoreIds = hasStoreAssignmentsUpdate
    ? Array.from(
        new Set([...(input.authorizedStoreIds ?? []), ...(input.storeId ? [input.storeId] : [])])
      )
    : [];
  if (hasStoreAssignmentsUpdate && uniqueAuthorizedStoreIds.length > 0) {
    const validStores = await prisma.store.findMany({
      where: { tenantId, id: { in: uniqueAuthorizedStoreIds } },
      select: { id: true },
    });
    if (validStores.length !== uniqueAuthorizedStoreIds.length) {
      throw new BadRequestError("One or more selected stores do not belong to this tenant");
    }
  }

  const shouldValidateLocation =
    input.branchId !== undefined || input.storeId !== undefined || hasStoreAssignmentsUpdate;
  let resolvedBranchId = target.branchId;
  let resolvedStoreId = target.storeId;
  if (shouldValidateLocation) {
    const candidateStoreId =
      input.storeId !== undefined
        ? input.storeId
        : hasStoreAssignmentsUpdate
          ? uniqueAuthorizedStoreIds[0] ?? null
          : target.storeId;
    const loc = await validateBranchAndStore(
      tenantId,
      input.branchId !== undefined ? input.branchId : target.branchId,
      candidateStoreId
    );
    resolvedBranchId = loc.resolvedBranchId;
    resolvedStoreId = loc.resolvedStoreId;
  }
  if (input.branchId !== undefined) {
    await assertActorDelegationCeiling(actor, { branchId: resolvedBranchId });
  }

  const nextRoles =
    input.roleId || (input.roleCodes && input.roleCodes.length > 0)
      ? await resolveAndValidateTargetRoles(
          tenantId,
          { roleId: input.roleId, roleCodes: input.roleCodes },
          actor
        )
      : null;

  if (
    nextRoles &&
    targetRoleCodes.includes("COMPANY_SUPER_ADMIN") &&
    !nextRoles.some((r) => r.code === "COMPANY_SUPER_ADMIN")
  ) {
    await assertNotLastActiveSuperAdmin(tenantId, targetUserId);
  }

  const hasNameUpdate =
    input.firstName !== undefined || input.fullName !== undefined || input.name !== undefined;
  const nameParts = hasNameUpdate ? resolveNameParts(input) : null;
  const newPasswordHash = input.password ? await hashPassword(input.password) : undefined;

  const { password: _omittedPassword, ...safeAuditInput } = input;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { tenantId_id: { tenantId, id: targetUserId } },
      data: {
        ...(nameParts ? { firstName: nameParts.firstName, lastName: nameParts.lastName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(newPasswordHash !== undefined ? { passwordHash: newPasswordHash } : {}),
        ...(input.employeeCode !== undefined ? { employeeCode: input.employeeCode } : {}),
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
        ...(shouldValidateLocation ? { branchId: resolvedBranchId, storeId: resolvedStoreId } : {}),
        ...(input.authorizedWorkingModes !== undefined
          ? { authorizedWorkingModes: Array.from(new Set(input.authorizedWorkingModes)) }
          : {}),
        ...(input.defaultWorkingMode !== undefined
          ? { defaultWorkingMode: input.defaultWorkingMode }
          : {}),
        ...(input.reportingManagerId !== undefined
          ? { reportingManagerId: input.reportingManagerId }
          : {}),
        ...(input.employmentType !== undefined ? { employmentType: input.employmentType } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    if (nextRoles) {
      await tx.userRole.deleteMany({ where: { tenantId, userId: targetUserId } });
      await tx.userRole.createMany({
        data: nextRoles.map((role) => ({
          tenantId,
          userId: targetUserId,
          roleId: role.id,
          assignedByUserId: actor.userId,
        })),
      });
    }

    if (hasStoreAssignmentsUpdate) {
      await tx.userStoreAssignment.deleteMany({ where: { tenantId, userId: targetUserId } });
      if (uniqueAuthorizedStoreIds.length > 0) {
        await tx.userStoreAssignment.createMany({
          data: uniqueAuthorizedStoreIds.map((stId) => ({
            tenantId,
            userId: targetUserId,
            storeId: stId,
            isDefault: stId === resolvedStoreId,
          })),
        });
      }
    }

    if (input.directReportIds !== undefined) {
      const effectiveCodes = nextRoles ? nextRoles.map((r) => r.code) : targetRoleCodes;
      await syncSalesManagerDirectReports(
        tx,
        tenantId,
        targetUserId,
        effectiveCodes.includes("SALES_MANAGER"),
        input.directReportIds
      );
    }

    if ((input.status && input.status !== "ACTIVE") || newPasswordHash !== undefined) {
      await tx.userSession.updateMany({
        where: { tenantId, userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_UPDATED",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        oldValues: {
          status: target.status,
          designation: target.designation,
          branchId: target.branchId,
          storeId: target.storeId,
          reportingManagerId: target.reportingManagerId,
        },
        newValues: {
          ...safeAuditInput,
          ...(newPasswordHash !== undefined ? { passwordUpdated: true } : {}),
        } as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: userSelectFields,
    });
  });

  const inviteMap = await getLatestInvitationStatusMap(tenantId, [updated.email]);
  return formatUserResponse(updated, inviteMap.get(updated.email) ?? null);
}

/** Allows an authorized Company Super Admin or Company Admin to manually reset an employee's password. */
export async function resetUserPasswordByAdmin(
  actor: TenantRequestContext,
  targetUserId: string,
  newPassword: string
) {
  const { tenantId } = actor;
  const { target } = await assertTargetUserMutableByActor(tenantId, targetUserId, actor);
  const passwordHash = await hashPassword(newPassword);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { tenantId_id: { tenantId, id: targetUserId } },
      data: {
        passwordHash,
        ...(target.status === "INVITED" ? { status: "ACTIVE" } : {}),
      },
    });

    await tx.userSession.updateMany({
      where: { tenantId, userId: targetUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_PASSWORD_RESET_BY_ADMIN",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        newValues: { passwordUpdated: true },
        ipAddress: actor.ipAddress,
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: userSelectFields,
    });
  });

  const inviteMap = await getLatestInvitationStatusMap(tenantId, [updated.email]);
  return formatUserResponse(updated, inviteMap.get(updated.email) ?? null);
}

export async function toggleUserStatus(
  actor: TenantRequestContext,
  targetUserId: string,
  nextStatus: "ACTIVE" | "INACTIVE"
) {
  const { tenantId } = actor;
  if (actor.userId === targetUserId && nextStatus !== "ACTIVE") {
    throw new BadRequestError("You cannot deactivate your own active account");
  }

  const { target, targetRoleCodes } = await assertTargetUserMutableByActor(
    tenantId,
    targetUserId,
    actor
  );

  if (nextStatus !== "ACTIVE" && targetRoleCodes.includes("COMPANY_SUPER_ADMIN")) {
    await assertNotLastActiveSuperAdmin(tenantId, targetUserId);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { tenantId_id: { tenantId, id: targetUserId } },
      data: { status: nextStatus },
    });

    if (nextStatus !== "ACTIVE") {
      await tx.userSession.updateMany({
        where: { tenantId, userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: nextStatus === "ACTIVE" ? "USER_ACTIVATED" : "USER_DEACTIVATED",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { status: target.status },
        newValues: { status: nextStatus },
        ipAddress: actor.ipAddress,
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: userSelectFields,
    });
  });

  const inviteMap = await getLatestInvitationStatusMap(tenantId, [updated.email]);
  return formatUserResponse(updated, inviteMap.get(updated.email) ?? null);
}

export async function replaceUserRoles(
  actor: TenantRequestContext,
  targetUserId: string,
  input: { roleId?: string; roleCodes?: string[] }
) {
  const { tenantId } = actor;
  const { targetRoleCodes } = await assertTargetUserMutableByActor(tenantId, targetUserId, actor);
  const roles = await resolveAndValidateTargetRoles(tenantId, input, actor);

  if (
    targetRoleCodes.includes("COMPANY_SUPER_ADMIN") &&
    !roles.some((r) => r.code === "COMPANY_SUPER_ADMIN")
  ) {
    await assertNotLastActiveSuperAdmin(tenantId, targetUserId);
  }

  return prisma.$transaction(async (tx) => {
    await tx.userRole.deleteMany({
      where: { tenantId, userId: targetUserId },
    });

    await tx.userRole.createMany({
      data: roles.map((role) => ({
        tenantId,
        userId: targetUserId,
        roleId: role.id,
        assignedByUserId: actor.userId,
      })),
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_ROLES_UPDATED",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        oldValues: { roleCodes: targetRoleCodes },
        newValues: { roleCodes: roles.map((r) => r.code) },
        ipAddress: actor.ipAddress,
      },
    });

    return roles.map((r) => ({ id: r.id, code: r.code, name: r.name }));
  });
}

export async function replaceUserDataScopes(
  actor: TenantRequestContext,
  targetUserId: string,
  scopes: DataScopeInput[]
) {
  const { tenantId } = actor;
  await assertTargetUserMutableByActor(tenantId, targetUserId, actor);
  await validateDataScopes(tenantId, scopes);
  await assertActorDelegationCeiling(actor, { dataScopes: scopes });

  return prisma.$transaction(async (tx) => {
    await tx.userDataScope.deleteMany({
      where: { tenantId, userId: targetUserId },
    });

    if (scopes.length > 0) {
      await tx.userDataScope.createMany({
        data: scopes.map((scope) => ({
          tenantId,
          userId: targetUserId,
          module: scope.module,
          scopeType: scope.scopeType,
          scopeReferenceId: scope.scopeReferenceId ?? null,
        })),
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_DATA_SCOPES_UPDATED",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        newValues: {
          dataScopes: scopes.map((s) => ({
            module: s.module,
            scopeType: s.scopeType,
            scopeReferenceId: s.scopeReferenceId ?? null,
          })),
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return scopes;
  });
}

export async function replaceUserPermissionOverrides(
  actor: TenantRequestContext,
  targetUserId: string,
  overrides: UserPermissionOverrideInput[]
) {
  const { tenantId } = actor;
  await assertTargetUserMutableByActor(tenantId, targetUserId, actor);

  const uniqueCodes = Array.from(new Set(overrides.map((o) => o.permissionCode)));
  const perms = await prisma.permission.findMany({
    where: { code: { in: uniqueCodes } },
    select: { id: true, code: true },
  });
  const permIdByCode = new Map(perms.map((p) => [p.code, p.id]));

  const missing = uniqueCodes.filter((c) => !permIdByCode.has(c));
  if (missing.length > 0) {
    throw new BadRequestError("One or more permission codes do not exist", {
      missingPermissions: missing,
    });
  }

  const isCompanySuperAdmin = actor.roleCodes.includes("COMPANY_SUPER_ADMIN");
  if (!isCompanySuperAdmin) {
    const disallowedGrants = overrides
      .filter((o) => o.effect === "GRANT" && !actor.permissions.has(o.permissionCode))
      .map((o) => o.permissionCode);
    if (disallowedGrants.length > 0) {
      throw new ForbiddenError(
        "Cannot grant permissions you do not hold",
        { missingPermissions: disallowedGrants }
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    await tx.userPermissionOverride.deleteMany({
      where: { tenantId, userId: targetUserId },
    });

    if (overrides.length > 0) {
      await tx.userPermissionOverride.createMany({
        data: overrides.map((ov) => ({
          tenantId,
          userId: targetUserId,
          permissionId: permIdByCode.get(ov.permissionCode)!,
          effect: ov.effect,
          reason: ov.reason ?? null,
          grantedByUserId: actor.userId,
          expiresAt: ov.expiresAt ? new Date(ov.expiresAt) : null,
        })),
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_PERMISSION_OVERRIDES_UPDATED",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        newValues: {
          overrides: overrides.map((o) => ({
            permissionCode: o.permissionCode,
            effect: o.effect,
          })),
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return overrides;
  });
}

export async function resendUserInvitation(
  actor: TenantRequestContext,
  targetUserId: string
) {
  const { tenantId } = actor;
  const { target } = await assertTargetUserMutableByActor(tenantId, targetUserId, actor);

  const primaryRole = await prisma.userRole.findFirst({
    where: { tenantId, userId: targetUserId },
    select: { roleId: true },
  });
  if (!primaryRole) {
    throw new BadRequestError("User does not have an assigned role for invitation");
  }

  const rawToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.userInvitation.updateMany({
      where: { tenantId, email: target.email, status: "PENDING" },
      data: { status: "REVOKED" },
    });

    await tx.userInvitation.create({
      data: {
        tenantId,
        email: target.email,
        roleId: primaryRole.roleId,
        invitationTokenHash: hashToken(rawToken),
        invitedByUserId: actor.userId,
        status: "PENDING",
        expiresAt,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "USER_INVITATION_SENT",
        module: "users",
        entityType: "User",
        entityId: targetUserId,
        recordRef: target.employeeCode ?? target.email,
        changeSummary: `Sent workspace activation invitation to ${target.email}.`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });
  });

  return getTenantUserById(tenantId, targetUserId);
}
