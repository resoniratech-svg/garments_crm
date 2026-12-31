import type { Prisma } from "../../generated/prisma/client.js";
import type {
  EffectiveDataScope,
  EffectiveFieldPermission,
  TenantRequestContext,
} from "../../context/requestContext.js";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { SYSTEM_PERMISSIONS, TENANT_ROLE_TEMPLATES } from "./permissionCatalog.js";

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface ResolvedUserAuthorization {
  roleCodes: string[];
  permissions: Set<string>;
  fieldPermissions: EffectiveFieldPermission[];
  dataScopes: EffectiveDataScope[];
}

/** Ensures the global system permission catalog exists idempotently. */
export async function ensureSystemPermissions(db: DbClient = prisma): Promise<Map<string, string>> {
  const existing = await db.permission.findMany({
    select: { id: true, code: true, module: true, action: true, description: true },
  });
  const existingByCode = new Map(existing.map((p) => [p.code, p]));

  const missing = SYSTEM_PERMISSIONS.filter((p) => !existingByCode.has(p.code));
  if (missing.length > 0) {
    await db.permission.createMany({
      data: missing.map((perm) => ({
        code: perm.code,
        module: perm.module,
        action: perm.action,
        description: perm.description,
        isSystemPermission: true,
      })),
      skipDuplicates: true,
    });
  }

  const changed = SYSTEM_PERMISSIONS.filter((perm) => {
    const cur = existingByCode.get(perm.code);
    return (
      cur &&
      (cur.module !== perm.module ||
        cur.action !== perm.action ||
        (cur.description ?? null) !== (perm.description ?? null))
    );
  });
  for (const perm of changed) {
    await db.permission.update({
      where: { code: perm.code },
      data: {
        module: perm.module,
        action: perm.action,
        description: perm.description,
      },
    });
  }

  if (missing.length === 0) {
    return new Map(existing.map((p) => [p.code, p.id]));
  }

  const all = await db.permission.findMany({
    select: { id: true, code: true },
  });
  return new Map(all.map((p) => [p.code, p.id]));
}

/** Provisions all 7 system-defined roles, permissions, and field rules for a newly registered tenant. */
export async function provisionTenantSystemRoles(
  tx: Prisma.TransactionClient,
  tenantId: string
): Promise<Map<string, { id: string; code: string }>> {
  const permissionIdByCode = await ensureSystemPermissions(tx);
  const rolesByCode = new Map<string, { id: string; code: string }>();

  for (const template of TENANT_ROLE_TEMPLATES) {
    const role = await tx.role.create({
      data: {
        tenantId,
        code: template.code,
        name: template.name,
        description: template.description,
        isSystemRole: true,
        status: "ACTIVE",
      },
      select: { id: true, code: true },
    });

    rolesByCode.set(role.code, role);

    const rolePermRows = Array.from(new Set(template.permissions))
      .map((code) => permissionIdByCode.get(code))
      .filter((permId): permId is string => Boolean(permId))
      .map((permissionId) => ({
        tenantId,
        roleId: role.id,
        permissionId,
        granted: true,
      }));

    if (rolePermRows.length > 0) {
      await tx.rolePermission.createMany({ data: rolePermRows });
    }

    if (template.fieldPermissions.length > 0) {
      await tx.roleFieldPermission.createMany({
        data: template.fieldPermissions.map((fp) => ({
          tenantId,
          roleId: role.id,
          module: fp.module,
          fieldCode: fp.fieldCode,
          canView: fp.canView,
          canEdit: fp.canEdit,
        })),
      });
    }
  }

  return rolesByCode;
}

/** Backfills newly added template permissions onto existing tenants' system roles idempotently. */
export async function syncSystemRoleTemplates(db: DbClient = prisma): Promise<number> {
  const permissionIdByCode = await ensureSystemPermissions(db);
  const allTenants = await db.tenant.findMany({ select: { id: true } });
  let addedCount = 0;

  for (const template of TENANT_ROLE_TEMPLATES) {
    // Ensure newly introduced system roles (e.g. STORE_EXECUTIVE) are provisioned on existing tenants
    const existingRoles = await db.role.findMany({
      where: { code: template.code, isSystemRole: true },
      select: { id: true, tenantId: true, name: true, description: true },
    });
    const existingTenantIds = new Set(existingRoles.map((r) => r.tenantId));

    for (const tenant of allTenants) {
      if (existingTenantIds.has(tenant.id)) continue;
      const createdRole = await db.role.create({
        data: {
          tenantId: tenant.id,
          code: template.code,
          name: template.name,
          description: template.description,
          isSystemRole: true,
          status: "ACTIVE",
        },
        select: { id: true, tenantId: true, name: true, description: true },
      });
      if (template.fieldPermissions.length > 0) {
        await db.roleFieldPermission.createMany({
          data: template.fieldPermissions.map((fp) => ({
            tenantId: tenant.id,
            roleId: createdRole.id,
            module: fp.module,
            fieldCode: fp.fieldCode,
            canView: fp.canView,
            canEdit: fp.canEdit,
          })),
        });
      }
      existingRoles.push(createdRole);
    }

    if (existingRoles.length === 0) continue;

    // Keep system role display name/description aligned with template
    const staleMetadataIds = existingRoles
      .filter((r) => r.name !== template.name || r.description !== template.description)
      .map((r) => r.id);
    if (staleMetadataIds.length > 0) {
      await db.role.updateMany({
        where: { id: { in: staleMetadataIds } },
        data: { name: template.name, description: template.description },
      });
    }

    const targetPermissionIds = template.permissions
      .map((code) => permissionIdByCode.get(code))
      .filter((id): id is string => Boolean(id));

    if (targetPermissionIds.length === 0) continue;

    // Remove stale permissions no longer in the system role template
    await db.rolePermission.deleteMany({
      where: {
        roleId: { in: existingRoles.map((r) => r.id) },
        permissionId: { notIn: targetPermissionIds },
      },
    });

    const rows = existingRoles.flatMap((role) =>
      targetPermissionIds.map((permissionId) => ({
        tenantId: role.tenantId,
        roleId: role.id,
        permissionId,
        granted: true,
      }))
    );

    const res = await db.rolePermission.createMany({
      data: rows,
      skipDuplicates: true,
    });
    addedCount += res.count;
  }

  return addedCount;
}

/**
 * Resolves effective permissions for a tenant user:
 * 1. Active non-expired role grants
 * 2. Active non-expired permission delegations
 * 3. User permission overrides (explicit DENY always overrides any GRANT)
 * 4. Field-level permissions (combined across active roles)
 * 5. Explicit user data scopes
 */
export async function resolveUserAuthorization(
  tenantId: string,
  userId: string
): Promise<ResolvedUserAuthorization> {
  const now = new Date();

  const [userRoles, overrides, delegations, dataScopes] = await Promise.all([
    prisma.userRole.findMany({
      where: {
        tenantId,
        userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        role: { status: "ACTIVE" },
      },
      include: {
        role: {
          include: {
            rolePermissions: {
              where: { granted: true },
              include: { permission: { select: { code: true } } },
            },
            fieldPermissions: true,
          },
        },
      },
    }),
    prisma.userPermissionOverride.findMany({
      where: {
        tenantId,
        userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      include: { permission: { select: { code: true } } },
    }),
    prisma.permissionDelegation.findMany({
      where: {
        tenantId,
        delegateUserId: userId,
        status: "ACTIVE",
        startsAt: { lte: now },
        expiresAt: { gt: now },
      },
      include: { permission: { select: { code: true } } },
    }),
    prisma.userDataScope.findMany({
      where: { tenantId, userId },
      select: { module: true, scopeType: true, scopeReferenceId: true },
    }),
  ]);

  const roleCodes = userRoles.map((ur) => ur.role.code);
  const granted = new Set<string>();
  const denied = new Set<string>();

  for (const ur of userRoles) {
    for (const rp of ur.role.rolePermissions) {
      granted.add(rp.permission.code);
    }
  }

  for (const delegation of delegations) {
    granted.add(delegation.permission.code);
  }

  for (const ov of overrides) {
    if (ov.effect === "DENY") {
      denied.add(ov.permission.code);
    } else if (ov.effect === "GRANT") {
      granted.add(ov.permission.code);
    }
  }

  for (const code of denied) {
    granted.delete(code);
  }

  // Merge field-level permissions across active roles (most permissive within assigned roles)
  const fieldMap = new Map<string, EffectiveFieldPermission>();
  for (const ur of userRoles) {
    for (const fp of ur.role.fieldPermissions) {
      const key = `${fp.module}:${fp.fieldCode}`;
      const existing = fieldMap.get(key);
      if (!existing) {
        fieldMap.set(key, {
          module: fp.module,
          fieldCode: fp.fieldCode,
          canView: fp.canView,
          canEdit: fp.canEdit,
        });
      } else {
        existing.canView = existing.canView || fp.canView;
        existing.canEdit = existing.canEdit || fp.canEdit;
      }
    }
  }

  return {
    roleCodes,
    permissions: granted,
    fieldPermissions: Array.from(fieldMap.values()),
    dataScopes,
  };
}

/**
 * Enforces role-creation & assignment hierarchy:
 * - Only COMPANY_SUPER_ADMIN can assign/manage COMPANY_SUPER_ADMIN or COMPANY_ADMIN.
 * - Non-COMPANY_SUPER_ADMIN creators cannot assign any role containing permissions they lack.
 */
export function assertRoleAssignmentAllowed(
  actorRoleCodes: string[],
  actorPermissions: Set<string>,
  targetRoleCodes: string[],
  targetRolePermissionCodes: string[]
): void {
  const isCompanySuperAdmin = actorRoleCodes.includes("COMPANY_SUPER_ADMIN");
  if (isCompanySuperAdmin) {
    return;
  }

  if (targetRoleCodes.includes("COMPANY_SUPER_ADMIN")) {
    throw new ForbiddenError("Only a Company Super Admin can assign the COMPANY_SUPER_ADMIN role");
  }

  if (targetRoleCodes.includes("COMPANY_ADMIN")) {
    throw new ForbiddenError("Only a Company Super Admin can create or assign the COMPANY_ADMIN role");
  }

  // A Company Admin may provision the built-in Sales Manager role even when not personally granted calendar scheduling.
  const roleAssignmentExemptions =
    actorRoleCodes.includes("COMPANY_ADMIN") &&
    targetRoleCodes.length > 0 &&
    targetRoleCodes.every((code) => code === "SALES_MANAGER")
      ? new Set(["calendar:create"])
      : null;

  const missingPerms = targetRolePermissionCodes.filter(
    (code) => !actorPermissions.has(code) && !roleAssignmentExemptions?.has(code)
  );
  if (missingPerms.length > 0) {
    throw new ForbiddenError(
      "Cannot assign a role containing permissions you do not hold",
      { missingPermissions: missingPerms }
    );
  }
}

function makeCustomRoleCode(name: string): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `CUSTOM_${slug || "ROLE"}`.slice(0, 50);
}

const roleSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isSystemRole: true,
  status: true,
  rolePermissions: {
    where: { granted: true },
    select: { permission: { select: { code: true } } },
  },
  fieldPermissions: {
    select: { module: true, fieldCode: true, canView: true, canEdit: true },
  },
} satisfies Prisma.RoleSelect;

function formatRoleResponse(role: Prisma.RoleGetPayload<{ select: typeof roleSelect }>) {
  return {
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystemRole: role.isSystemRole,
    status: role.status,
    permissions: role.rolePermissions.map((rp) => rp.permission.code),
    fieldPermissions: role.fieldPermissions,
  };
}

export async function createCustomRole(
  actor: TenantRequestContext,
  input: {
    name: string;
    description?: string | null;
    baseRoleId?: string | null;
    permissions?: string[];
    fieldPermissions?: Array<{
      module: string;
      fieldCode: string;
      canView: boolean;
      canEdit: boolean;
    }>;
  }
) {
  const { tenantId } = actor;
  const cleanName = input.name.trim();

  const dupName = await prisma.role.findFirst({
    where: { tenantId, name: { equals: cleanName, mode: "insensitive" } },
    select: { id: true },
  });
  if (dupName) {
    throw new ConflictError(`A role named "${cleanName}" already exists in this company`);
  }

  let permissionCodes = Array.from(new Set(input.permissions ?? []));
  let fieldPermissions = input.fieldPermissions ?? [];

  if (input.baseRoleId) {
    const baseRole = await prisma.role.findUnique({
      where: { tenantId_id: { tenantId, id: input.baseRoleId } },
      select: roleSelect,
    });
    if (!baseRole) {
      throw new NotFoundError("Base role template not found");
    }
    if (permissionCodes.length === 0) {
      permissionCodes = baseRole.rolePermissions.map((rp) => rp.permission.code);
    }
    if (fieldPermissions.length === 0) {
      fieldPermissions = baseRole.fieldPermissions;
    }
  }

  assertRoleAssignmentAllowed(actor.roleCodes, actor.permissions, ["CUSTOM_ROLE"], permissionCodes);

  const permIdByCode = await ensureSystemPermissions();
  const unknownCodes = permissionCodes.filter((c) => !permIdByCode.has(c));
  if (unknownCodes.length > 0) {
    throw new BadRequestError("Unknown permission codes provided", {
      unknownPermissions: unknownCodes,
    });
  }

  const baseCode = makeCustomRoleCode(cleanName);
  let finalCode = baseCode;
  let suffix = 1;
  while (
    await prisma.role.findUnique({
      where: { tenantId_code: { tenantId, code: finalCode } },
      select: { id: true },
    })
  ) {
    finalCode = `${baseCode.slice(0, 44)}_${suffix++}`;
  }

  const created = await prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        tenantId,
        code: finalCode,
        name: cleanName,
        description: input.description?.trim() || "Custom operational role",
        isSystemRole: false,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (permissionCodes.length > 0) {
      await tx.rolePermission.createMany({
        data: permissionCodes.map((code) => ({
          tenantId,
          roleId: role.id,
          permissionId: permIdByCode.get(code)!,
          granted: true,
        })),
      });
    }

    if (fieldPermissions.length > 0) {
      await tx.roleFieldPermission.createMany({
        data: fieldPermissions.map((fp) => ({
          tenantId,
          roleId: role.id,
          module: fp.module,
          fieldCode: fp.fieldCode,
          canView: fp.canView,
          canEdit: fp.canEdit,
        })),
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "ROLE_CREATED",
        module: "Roles & Permissions",
        entityType: "Role",
        entityId: role.id,
        recordRef: cleanName,
        changeSummary: `Created custom role "${cleanName}" with ${permissionCodes.length} permission(s).`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });

    return tx.role.findUniqueOrThrow({ where: { id: role.id }, select: roleSelect });
  });

  return formatRoleResponse(created);
}

export async function updateTenantRole(
  actor: TenantRequestContext,
  roleId: string,
  input: {
    name?: string;
    description?: string | null;
    permissions: string[];
    fieldPermissions?: Array<{
      module: string;
      fieldCode: string;
      canView: boolean;
      canEdit: boolean;
    }>;
  }
) {
  const { tenantId } = actor;
  const existing = await prisma.role.findUnique({
    where: { tenantId_id: { tenantId, id: roleId } },
    select: { id: true, code: true, name: true, isSystemRole: true },
  });
  if (!existing) {
    throw new NotFoundError("Role not found");
  }

  if (existing.code === "COMPANY_SUPER_ADMIN") {
    throw new ForbiddenError("Company Super Admin role cannot be restricted");
  }

  const permissionCodes = Array.from(new Set(input.permissions));
  assertRoleAssignmentAllowed(
    actor.roleCodes,
    actor.permissions,
    [existing.code],
    permissionCodes
  );

  if (
    !actor.roleCodes.includes("COMPANY_SUPER_ADMIN") &&
    existing.isSystemRole
  ) {
    const ceiling = await prisma.adminDelegationCeiling.findUnique({
      where: { tenantId_adminUserId: { tenantId, adminUserId: actor.userId } },
      select: { isActive: true, manageableRoleCodes: true },
    });
    if (
      ceiling?.isActive &&
      ceiling.manageableRoleCodes.length > 0 &&
      !ceiling.manageableRoleCodes.includes(existing.code)
    ) {
      throw new ForbiddenError(`Role "${existing.name}" is outside your delegation ceiling`);
    }
  }

  const permIdByCode = await ensureSystemPermissions();
  const unknownCodes = permissionCodes.filter((c) => !permIdByCode.has(c));
  if (unknownCodes.length > 0) {
    throw new BadRequestError("Unknown permission codes provided", {
      unknownPermissions: unknownCodes,
    });
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (!existing.isSystemRole && (input.name !== undefined || input.description !== undefined)) {
      await tx.role.update({
        where: { id: roleId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined
            ? { description: input.description?.trim() || null }
            : {}),
        },
      });
    } else if (input.description !== undefined) {
      await tx.role.update({
        where: { id: roleId },
        data: { description: input.description?.trim() || null },
      });
    }

    await tx.rolePermission.deleteMany({ where: { tenantId, roleId } });
    if (permissionCodes.length > 0) {
      await tx.rolePermission.createMany({
        data: permissionCodes.map((code) => ({
          tenantId,
          roleId,
          permissionId: permIdByCode.get(code)!,
          granted: true,
        })),
      });
    }

    if (input.fieldPermissions !== undefined) {
      await tx.roleFieldPermission.deleteMany({ where: { tenantId, roleId } });
      if (input.fieldPermissions.length > 0) {
        await tx.roleFieldPermission.createMany({
          data: input.fieldPermissions.map((fp) => ({
            tenantId,
            roleId,
            module: fp.module,
            fieldCode: fp.fieldCode,
            canView: fp.canView,
            canEdit: fp.canEdit,
          })),
        });
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "ROLE_UPDATED",
        module: "Roles & Permissions",
        entityType: "Role",
        entityId: roleId,
        recordRef: existing.name,
        changeSummary: `Updated permissions for role "${existing.name}" (${permissionCodes.length} granted).`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });

    return tx.role.findUniqueOrThrow({ where: { id: roleId }, select: roleSelect });
  });

  return formatRoleResponse(updated);
}
