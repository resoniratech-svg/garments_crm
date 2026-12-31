import type { Prisma } from "../../generated/prisma/client.js";
import type { TeamStatus } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

const teamSelectFields = {
  id: true,
  tenantId: true,
  name: true,
  description: true,
  leadId: true,
  branchId: true,
  createdByUserId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  lead: {
    select: { id: true, firstName: true, lastName: true, email: true, designation: true },
  },
  branch: {
    select: { id: true, branchName: true, branchCode: true },
  },
  members: {
    orderBy: { createdAt: "asc" as const },
    select: {
      user: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          employeeCode: true,
          email: true,
          designation: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.TeamSelect;

type SelectedTeam = Prisma.TeamGetPayload<{ select: typeof teamSelectFields }>;

function formatTeam(t: SelectedTeam) {
  const leadName = t.lead ? `${t.lead.firstName} ${t.lead.lastName}`.trim() : null;
  return {
    id: t.id,
    tenantId: t.tenantId,
    name: t.name,
    description: t.description,
    leadId: t.leadId,
    leadName,
    branchId: t.branchId,
    branchName: t.branch?.branchName ?? null,
    status: t.status,
    createdByUserId: t.createdByUserId,
    memberIds: t.members.map((m) => m.user.id),
    members: t.members.map((m) => ({
      id: m.user.id,
      name: `${m.user.firstName} ${m.user.lastName}`.trim(),
      employeeCode: m.user.employeeCode,
      email: m.user.email,
      designation: m.user.designation,
      status: m.user.status,
    })),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

async function validateTeamRefs(
  tenantId: string,
  input: { branchId?: string | null; leadId?: string | null; memberIds?: string[] }
) {
  if (input.branchId) {
    const branch = await prisma.branch.findUnique({
      where: { tenantId_id: { tenantId, id: input.branchId } },
      select: { id: true },
    });
    if (!branch) throw new BadRequestError("Referenced branch does not belong to this tenant");
  }

  const userIds = Array.from(
    new Set([...(input.leadId ? [input.leadId] : []), ...(input.memberIds ?? [])])
  );
  if (userIds.length > 0) {
    const users = await prisma.user.findMany({
      where: { tenantId, id: { in: userIds } },
      select: { id: true },
    });
    if (users.length !== userIds.length) {
      throw new BadRequestError("One or more team users do not belong to this tenant");
    }
  }
}

export async function listTenantTeams(
  tenantId: string,
  filters: { branchId?: string; status?: TeamStatus; q?: string } = {}
) {
  const q = filters.q?.trim();
  const teams = await prisma.team.findMany({
    where: {
      tenantId,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    select: teamSelectFields,
  });

  return teams.map(formatTeam);
}

export async function getTenantTeamById(tenantId: string, teamId: string) {
  const team = await prisma.team.findUnique({
    where: { tenantId_id: { tenantId, id: teamId } },
    select: teamSelectFields,
  });
  if (!team) {
    throw new NotFoundError("Team not found");
  }
  return formatTeam(team);
}

export async function createTenantTeam(
  actor: TenantRequestContext,
  input: {
    name: string;
    description?: string | null;
    leadId?: string | null;
    branchId?: string | null;
    memberIds: string[];
  }
) {
  const { tenantId } = actor;
  const cleanName = input.name.trim();
  const uniqueMemberIds = Array.from(new Set(input.memberIds));
  if (uniqueMemberIds.length === 0) {
    throw new BadRequestError("Select at least one team member");
  }

  const duplicate = await prisma.team.findUnique({
    where: { tenantId_name: { tenantId, name: cleanName } },
    select: { id: true },
  });
  if (duplicate) {
    throw new ConflictError(`A team named "${cleanName}" already exists`);
  }

  await validateTeamRefs(tenantId, {
    branchId: input.branchId,
    leadId: input.leadId,
    memberIds: uniqueMemberIds,
  });

  const created = await prisma.$transaction(async (tx) => {
    const team = await tx.team.create({
      data: {
        tenantId,
        name: cleanName,
        description: input.description?.trim() || null,
        leadId: input.leadId || null,
        branchId: input.branchId || null,
        createdByUserId: actor.userId,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    await tx.teamMember.createMany({
      data: uniqueMemberIds.map((userId) => ({
        tenantId,
        teamId: team.id,
        userId,
      })),
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "TEAM_CREATED",
        module: "Teams",
        entityType: "Team",
        entityId: team.id,
        recordRef: cleanName,
        changeSummary: `Created team "${cleanName}" with ${uniqueMemberIds.length} member(s).`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });

    return tx.team.findUniqueOrThrow({
      where: { id: team.id },
      select: teamSelectFields,
    });
  });

  return formatTeam(created);
}

export async function updateTenantTeam(
  actor: TenantRequestContext,
  teamId: string,
  input: {
    name?: string;
    description?: string | null;
    leadId?: string | null;
    branchId?: string | null;
    status?: TeamStatus;
    memberIds?: string[];
  }
) {
  const { tenantId } = actor;
  const existing = await prisma.team.findUnique({
    where: { tenantId_id: { tenantId, id: teamId } },
    select: { id: true, name: true },
  });
  if (!existing) {
    throw new NotFoundError("Team not found");
  }

  const nextName = input.name?.trim();
  if (nextName && nextName !== existing.name) {
    const duplicate = await prisma.team.findUnique({
      where: { tenantId_name: { tenantId, name: nextName } },
      select: { id: true },
    });
    if (duplicate && duplicate.id !== teamId) {
      throw new ConflictError(`A team named "${nextName}" already exists`);
    }
  }

  const uniqueMemberIds = input.memberIds ? Array.from(new Set(input.memberIds)) : undefined;
  if (uniqueMemberIds && uniqueMemberIds.length === 0) {
    throw new BadRequestError("Team must include at least one member");
  }

  await validateTeamRefs(tenantId, {
    branchId: input.branchId,
    leadId: input.leadId,
    memberIds: uniqueMemberIds,
  });

  const updated = await prisma.$transaction(async (tx) => {
    await tx.team.update({
      where: { id: teamId },
      data: {
        ...(nextName ? { name: nextName } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.leadId !== undefined ? { leadId: input.leadId || null } : {}),
        ...(input.branchId !== undefined ? { branchId: input.branchId || null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    if (uniqueMemberIds) {
      await tx.teamMember.deleteMany({
        where: { tenantId, teamId },
      });
      await tx.teamMember.createMany({
        data: uniqueMemberIds.map((userId) => ({
          tenantId,
          teamId,
          userId,
        })),
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "TEAM_UPDATED",
        module: "Teams",
        entityType: "Team",
        entityId: teamId,
        recordRef: nextName ?? existing.name,
        changeSummary: `Updated team "${nextName ?? existing.name}".`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });

    return tx.team.findUniqueOrThrow({
      where: { id: teamId },
      select: teamSelectFields,
    });
  });

  return formatTeam(updated);
}

export async function deleteTenantTeam(actor: TenantRequestContext, teamId: string) {
  const { tenantId } = actor;
  const existing = await prisma.team.findUnique({
    where: { tenantId_id: { tenantId, id: teamId } },
    select: { id: true, name: true },
  });
  if (!existing) {
    throw new NotFoundError("Team not found");
  }

  await prisma.$transaction(async (tx) => {
    await tx.task.updateMany({
      where: { tenantId, teamId },
      data: { teamId: null },
    });
    await tx.teamMember.deleteMany({
      where: { tenantId, teamId },
    });
    await tx.team.delete({
      where: { id: teamId },
    });
    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "TEAM_DELETED",
        module: "Teams",
        entityType: "Team",
        entityId: teamId,
        recordRef: existing.name,
        changeSummary: `Deleted team "${existing.name}".`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });
  });

  return { id: teamId, deleted: true };
}
