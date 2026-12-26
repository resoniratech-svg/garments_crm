import {
  ModuleKey,
  NotificationItem,
  NotificationPreferences,
  PermissionAction,
  UserAccount,
} from '@/types/erp';
import { isNotificationVisibleToUser } from '@/utils/attendance';

export type NotificationFilterKey =
  | 'all'
  | 'unread'
  | 'task'
  | 'approval'
  | 'inventory'
  | 'system';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  taskAssignments: true,
  overdueAlerts: true,
  meetingReminders: true,
  approvals: true,
  lowStock: true,
};

export const NOTIFICATION_FILTERS: ReadonlyArray<{
  key: NotificationFilterKey;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'task', label: 'Tasks' },
  { key: 'approval', label: 'Approvals' },
  { key: 'inventory', label: 'Low Stock' },
  { key: 'system', label: 'System & Meetings' },
];

export const NOTIFICATION_PREF_OPTIONS: ReadonlyArray<{
  key: keyof NotificationPreferences;
  label: string;
}> = [
  { key: 'taskAssignments', label: 'Task Assignments & Updates' },
  { key: 'overdueAlerts', label: 'Overdue Task & Follow-up Alerts' },
  { key: 'meetingReminders', label: 'Calendar Meeting Reminders' },
  { key: 'approvals', label: 'Approval Requests' },
  { key: 'lowStock', label: 'Low Stock Threshold Alerts' },
];

const SALES_APPROVAL_PATTERN = /\b(sign-off|awaiting|approval|approve|pending confirmation|needs confirmation)\b/i;

/**
 * Safely merges persisted preferences with defaults for legacy snapshots.
 */
export function normalizeNotificationPrefs(
  raw: unknown
): NotificationPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    taskAssignments:
      typeof obj.taskAssignments === 'boolean'
        ? obj.taskAssignments
        : DEFAULT_NOTIFICATION_PREFS.taskAssignments,
    overdueAlerts:
      typeof obj.overdueAlerts === 'boolean'
        ? obj.overdueAlerts
        : DEFAULT_NOTIFICATION_PREFS.overdueAlerts,
    meetingReminders:
      typeof obj.meetingReminders === 'boolean'
        ? obj.meetingReminders
        : DEFAULT_NOTIFICATION_PREFS.meetingReminders,
    approvals:
      typeof obj.approvals === 'boolean'
        ? obj.approvals
        : DEFAULT_NOTIFICATION_PREFS.approvals,
    lowStock:
      typeof obj.lowStock === 'boolean'
        ? obj.lowStock
        : DEFAULT_NOTIFICATION_PREFS.lowStock,
  };
}

/**
 * Explicit Mobile category filter mapping (does not mutate original category badge):
 * - task -> Tasks
 * - approval -> Approvals
 * - inventory -> Low Stock
 * - system -> System & Meetings
 * - sales -> Approvals only when clearly representing a sign-off/approval request;
 *   otherwise remains visible under All & Unread only.
 * - unknown categories -> All & Unread only.
 */
export function matchesNotificationFilter(
  notification: NotificationItem,
  filter: NotificationFilterKey
): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return !notification.read;

  switch (notification.category) {
    case 'task':
      return filter === 'task';
    case 'approval':
      return filter === 'approval';
    case 'inventory':
      return filter === 'inventory';
    case 'system':
      return filter === 'system';
    case 'sales': {
      if (filter !== 'approval') return false;
      const text = `${notification.title ?? ''} ${notification.message ?? ''}`;
      return SALES_APPROVAL_PATTERN.test(text);
    }
    default:
      return false;
  }
}

/**
 * Validates that a notification target route is a safe internal app route.
 * Returns normalized Expo Router path (e.g. '/(app)/tasks') or null when invalid.
 */
export function getSafeNotificationRoute(
  targetRoute: string | undefined | null
): string | null {
  if (typeof targetRoute !== 'string') return null;
  const trimmed = targetRoute.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  if (trimmed.includes('..') || trimmed.includes('://')) {
    return null;
  }
  const allowedPrefixes = [
    '/quotations',
    '/sales-orders',
    '/tasks',
    '/inventory',
    '/leaves',
    '/attendance',
    '/visits',
    '/calendar',
    '/calls',
    '/leads',
    '/customers',
    '/invoices',
    '/dispatch',
    '/approvals',
    '/sales-targets',
    '/reports',
    '/analytics',
  ];
  const matchesKnownPrefix = allowedPrefixes.some(
    (prefix) => trimmed === prefix || trimmed.startsWith(`${prefix}/`)
  );
  if (!matchesKnownPrefix) return null;
  return `/(app)${trimmed}`;
}

export function isCrmTenantHydrated(
  activeTenantId: string | null | undefined,
  crmTenantId: string | null | undefined
): boolean {
  return Boolean(activeTenantId && crmTenantId === activeTenantId);
}

export function getVisibleNotificationsForTenant(params: {
  activeTenantId: string | null | undefined;
  crmTenantId: string | null | undefined;
  notifications: NotificationItem[];
  user: UserAccount | null;
  can: (module: ModuleKey, action?: PermissionAction) => boolean;
}): NotificationItem[] {
  if (!isCrmTenantHydrated(params.activeTenantId, params.crmTenantId)) {
    return [];
  }
  return params.notifications.filter((n) =>
    isNotificationVisibleToUser(n, params.user, params.can)
  );
}

export type NotificationOpenResult =
  | { ok: true; notification: NotificationItem; route: string }
  | {
      ok: false;
      reason: 'unhydrated' | 'missing' | 'forbidden' | 'invalid_route';
      message: string | null;
    };

export function resolveNotificationOpenAction(params: {
  activeTenantId: string | null | undefined;
  crmTenantId: string | null | undefined;
  notificationId: string;
  notifications: NotificationItem[];
  user: UserAccount | null;
  can: (module: ModuleKey, action?: PermissionAction) => boolean;
}): NotificationOpenResult {
  if (!isCrmTenantHydrated(params.activeTenantId, params.crmTenantId)) {
    return { ok: false, reason: 'unhydrated', message: null };
  }
  const target = params.notifications.find((n) => n.id === params.notificationId);
  if (!target) {
    return {
      ok: false,
      reason: 'missing',
      message: 'Target destination is no longer available.',
    };
  }
  if (!isNotificationVisibleToUser(target, params.user, params.can)) {
    return {
      ok: false,
      reason: 'forbidden',
      message: 'You do not have permission to open this notification.',
    };
  }
  const safeRoute = getSafeNotificationRoute(target.targetRoute);
  if (!safeRoute) {
    return {
      ok: false,
      reason: 'invalid_route',
      message: target.targetRoute
        ? 'Target destination is no longer available.'
        : null,
    };
  }
  return { ok: true, notification: target, route: safeRoute };
}
