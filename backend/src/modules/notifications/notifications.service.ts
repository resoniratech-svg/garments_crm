import type { Prisma } from "../../generated/prisma/client.js";
import type { NotificationCategory } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

export interface NotificationPreferenceInput {
  taskAssignments?: boolean;
  overdueAlerts?: boolean;
  meetingReminders?: boolean;
  approvals?: boolean;
  lowStock?: boolean;
}

export interface CreateNotificationPayload {
  tenantId: string;
  userIds: string[];
  title: string;
  message: string;
  category: NotificationCategory;
  targetRoute?: string | null;
  requiredModule?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}

const DEFAULT_PREFERENCES = {
  taskAssignments: true,
  overdueAlerts: true,
  meetingReminders: true,
  approvals: true,
  lowStock: true,
};

function isCategoryEnabled(
  pref: typeof DEFAULT_PREFERENCES | null | undefined,
  category: NotificationCategory
): boolean {
  const effective = pref ?? DEFAULT_PREFERENCES;
  if (category === "TASK") return effective.taskAssignments;
  if (category === "APPROVAL") return effective.approvals;
  if (category === "INVENTORY") return effective.lowStock;
  if (category === "SALES") return true;
  return true;
}

/**
 * Emits in-app notifications respecting each recipient's NotificationPreference flags.
 * Never throws upstream business flows if notification emission fails softly, though uses
 * passed Prisma/Transaction client cleanly.
 */
export async function emitTenantNotifications(
  db: Prisma.TransactionClient | typeof prisma,
  payload: CreateNotificationPayload
) {
  const uniqueUserIds = Array.from(new Set(payload.userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) return [];

  const prefs = await db.notificationPreference.findMany({
    where: {
      tenantId: payload.tenantId,
      userId: { in: uniqueUserIds },
    },
  });
  const prefMap = new Map(prefs.map((p) => [p.userId, p]));

  const eligibleUsers = uniqueUserIds.filter((uid) =>
    isCategoryEnabled(prefMap.get(uid), payload.category)
  );
  if (eligibleUsers.length === 0) return [];

  await db.notification.createMany({
    data: eligibleUsers.map((userId) => ({
      tenantId: payload.tenantId,
      userId,
      title: payload.title.slice(0, 200),
      message: payload.message,
      category: payload.category,
      targetRoute: payload.targetRoute ?? null,
      requiredModule: payload.requiredModule ?? null,
      relatedEntityType: payload.relatedEntityType ?? null,
      relatedEntityId: payload.relatedEntityId ?? null,
    })),
  });

  return eligibleUsers;
}

export async function getNotificationPreferences(actor: TenantRequestContext) {
  const pref = await prisma.notificationPreference.findUnique({
    where: {
      tenantId_userId: { tenantId: actor.tenantId, userId: actor.userId },
    },
  });
  if (!pref) {
    return { ...DEFAULT_PREFERENCES, updatedAt: null };
  }
  return {
    taskAssignments: pref.taskAssignments,
    overdueAlerts: pref.overdueAlerts,
    meetingReminders: pref.meetingReminders,
    approvals: pref.approvals,
    lowStock: pref.lowStock,
    updatedAt: pref.updatedAt,
  };
}

export async function updateNotificationPreferences(
  actor: TenantRequestContext,
  input: NotificationPreferenceInput
) {
  const saved = await prisma.notificationPreference.upsert({
    where: {
      tenantId_userId: { tenantId: actor.tenantId, userId: actor.userId },
    },
    create: {
      tenantId: actor.tenantId,
      userId: actor.userId,
      taskAssignments: input.taskAssignments ?? true,
      overdueAlerts: input.overdueAlerts ?? true,
      meetingReminders: input.meetingReminders ?? true,
      approvals: input.approvals ?? true,
      lowStock: input.lowStock ?? true,
    },
    update: {
      ...(input.taskAssignments !== undefined
        ? { taskAssignments: input.taskAssignments }
        : {}),
      ...(input.overdueAlerts !== undefined
        ? { overdueAlerts: input.overdueAlerts }
        : {}),
      ...(input.meetingReminders !== undefined
        ? { meetingReminders: input.meetingReminders }
        : {}),
      ...(input.approvals !== undefined ? { approvals: input.approvals } : {}),
      ...(input.lowStock !== undefined ? { lowStock: input.lowStock } : {}),
    },
  });

  return {
    taskAssignments: saved.taskAssignments,
    overdueAlerts: saved.overdueAlerts,
    meetingReminders: saved.meetingReminders,
    approvals: saved.approvals,
    lowStock: saved.lowStock,
    updatedAt: saved.updatedAt,
  };
}

export async function listMyNotifications(
  actor: TenantRequestContext,
  filters: {
    category?: NotificationCategory | "all";
    unreadOnly?: boolean;
    page?: number;
    pageSize?: number;
  }
) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.NotificationWhereInput = {
    tenantId: actor.tenantId,
    userId: actor.userId,
    ...(filters.category && filters.category !== "all"
      ? { category: filters.category }
      : {}),
    ...(filters.unreadOnly ? { isRead: false } : {}),
  };

  const [items, total, unreadCount, preferences] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({
      where: { tenantId: actor.tenantId, userId: actor.userId, isRead: false },
    }),
    getNotificationPreferences(actor),
  ]);

  return {
    items,
    unreadCount,
    preferences,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function markNotificationAsRead(
  actor: TenantRequestContext,
  notificationId: string
) {
  const existing = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      tenantId: actor.tenantId,
      userId: actor.userId,
    },
  });
  if (!existing) throw new NotFoundError("Notification not found");

  if (existing.isRead) return existing;

  return prisma.notification.update({
    where: { tenantId_id: { tenantId: actor.tenantId, id: notificationId } },
    data: { isRead: true, readAt: new Date() },
  });
}

export async function markAllNotificationsAsRead(actor: TenantRequestContext) {
  const res = await prisma.notification.updateMany({
    where: { tenantId: actor.tenantId, userId: actor.userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return { markedCount: res.count };
}
