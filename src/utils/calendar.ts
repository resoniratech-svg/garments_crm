import { isValidIsoDate } from '@/services/targets';
import { CrmActivityRecord, ScheduleEventType, TaskPriority } from '@/types/erp';
import { addMinutesToTime, shiftIsoDate, timeToMinutes } from '@/utils/date';

export type CalendarEventStatus = 'Scheduled' | 'Rescheduled' | 'Completed' | 'Overdue' | 'Cancelled';

export interface UnifiedCalendarEvent {
  id: string;
  sourceId: string;
  source: 'activity' | 'visit' | 'task' | 'leave';
  isLeave?: boolean;
  eventType: ScheduleEventType | 'On Leave';
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  customerId?: string;
  leadId?: string;
  customerName?: string;
  employeeId: string;
  employeeName: string;
  branchId?: string;
  location?: string;
  status: CalendarEventStatus;
  priority?: TaskPriority;
  reminderMinutes?: number;
  reminderSet: boolean;
  attendees?: string[];
  outcome?: string;
  outcomeRemarks?: string;
  rescheduleReason?: string;
  cancelReason?: string;
  hasConflict?: boolean;
  conflictWith?: string[];
}

export const CALENDAR_OUTCOME_OPTIONS = [
  'Completed Successfully',
  'Order Discussed',
  'Proposal Accepted',
  'Follow-up Agreed',
  'Reschedule Requested',
  'No Show',
] as const;

export const CALENDAR_DURATION_OPTIONS = [15, 30, 45, 60, 90, 120] as const;
export const RESCHEDULE_DURATION_OPTIONS = [15, 30, 45, 60, 90] as const;
export const CALENDAR_REMINDER_OPTIONS = [0, 5, 15, 30, 60] as const;

/**
 * Matches Web ERP CalendarPage filtering: excludes plain `note` and `call`
 * records while preserving scheduled `Call-back`, meetings, follow-ups, and visits.
 */
export function filterCalendarActivities(activities: CrmActivityRecord[]): CrmActivityRecord[] {
  return activities.filter((a) => {
    if (a.type === 'note') return false;
    if (a.type === 'call' && a.eventCategory !== 'Call-back') return false;
    return true;
  });
}

/**
 * Derives Calendar status dynamically without mutating persisted records.
 * Completed and Cancelled are never reclassified as Overdue.
 */
export function deriveCalendarStatus(
  rawStatus: string | undefined,
  date: string,
  today: string,
  isDeadlineLike: boolean
): CalendarEventStatus {
  if (rawStatus === 'Completed') return 'Completed';
  if (rawStatus === 'Cancelled') return 'Cancelled';
  if (rawStatus === 'Rescheduled') {
    return isDeadlineLike && date < today ? 'Overdue' : 'Rescheduled';
  }
  if (rawStatus === 'Overdue') return 'Overdue';
  if (isDeadlineLike && date < today) return 'Overdue';
  return 'Scheduled';
}

/**
 * Detects real time-range overlaps (`firstStart < secondEnd && secondStart < firstEnd`)
 * per employee + calendar date across active (non-Cancelled, non-Completed) events.
 * Touching boundaries (e.g. 10:00–10:45 and 10:45–11:15) are NOT conflicts.
 */
export function annotateCalendarConflicts(events: UnifiedCalendarEvent[]): UnifiedCalendarEvent[] {
  const cloned = events.map((ev) => ({
    ...ev,
    hasConflict: false,
    conflictWith: [] as string[],
  }));

  const byEmpDate = new Map<string, UnifiedCalendarEvent[]>();
  cloned.forEach((ev) => {
    if (ev.status === 'Cancelled' || ev.status === 'Completed') return;
    const key = `${ev.employeeId}::${ev.date}`;
    const bucket = byEmpDate.get(key) ?? [];
    bucket.push(ev);
    byEmpDate.set(key, bucket);
  });

  byEmpDate.forEach((bucket) => {
    for (let i = 0; i < bucket.length; i += 1) {
      const a = bucket[i];
      const aStart = timeToMinutes(a.startTime);
      const aEnd = Math.max(aStart + 15, timeToMinutes(a.endTime));
      for (let j = i + 1; j < bucket.length; j += 1) {
        const b = bucket[j];
        const bStart = timeToMinutes(b.startTime);
        const bEnd = Math.max(bStart + 15, timeToMinutes(b.endTime));
        if (aStart < bEnd && bStart < aEnd) {
          a.hasConflict = true;
          b.hasConflict = true;
          a.conflictWith!.push(`${b.startTime}–${b.endTime} ${b.title}`);
          b.conflictWith!.push(`${a.startTime}–${a.endTime} ${a.title}`);
        }
      }
    }
  });

  return cloned;
}

/**
 * Finds the first overlapping active event for a candidate slot (used in
 * Schedule Event and Reschedule live warnings).
 */
export function findTimeSlotConflict(
  events: UnifiedCalendarEvent[],
  employeeId: string,
  date: string,
  startTime: string,
  durationMinutes: number,
  excludeId?: string
): UnifiedCalendarEvent | null {
  if (!employeeId || !date || !startTime) return null;
  const candStart = timeToMinutes(startTime);
  const candEnd = Math.max(candStart + 15, timeToMinutes(addMinutesToTime(startTime, durationMinutes)));
  return (
    events.find((ev) => {
      if (excludeId && (ev.id === excludeId || ev.sourceId === excludeId)) return false;
      if (ev.employeeId !== employeeId || ev.date !== date) return false;
      if (ev.status === 'Cancelled' || ev.status === 'Completed') return false;
      const evStart = timeToMinutes(ev.startTime);
      const evEnd = Math.max(evStart + 15, timeToMinutes(ev.endTime));
      return candStart < evEnd && evStart < candEnd;
    }) ?? null
  );
}

/**
 * Strict zero-padded 24-hour HH:MM validation (00:00..23:59).
 * Rejects invalid times such as 25:99, 24:00, 12:60, and 9:30.
 */
export function isValidCalendarTimeHHMM(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

/**
 * Strict calendar ISO date validation (reuses project-wide isValidIsoDate).
 */
export { isValidIsoDate };

/**
 * Default duration in minutes by event type (matches Web ScheduleEventDrawer).
 */
export function getDefaultDurationForEventType(eventType: ScheduleEventType): number {
  return eventType === 'Follow-up' || eventType === 'Call-back' ? 30 : 45;
}

/**
 * Returns active employees belonging to the given tenant.
 * Safely returns an empty array if `tenantId` is missing.
 */
export function filterSameTenantActiveEmployees<
  T extends { status: string; tenantId?: string | null }
>(employees: ReadonlyArray<T>, tenantId: string | undefined | null): T[] {
  if (!tenantId) return [];
  return employees.filter(
    (e) => e.status === 'active' && (!e.tenantId || e.tenantId === tenantId)
  );
}

/**
 * Stable entity filter key matcher (`All`, `cust:<id>`, `lead:<id>`, `internal`).
 * Never relies on customerName / businessName string equality.
 */
export function matchesCalendarEntityFilter(
  ev: Pick<UnifiedCalendarEvent, 'customerId' | 'leadId'>,
  filterKey: string
): boolean {
  if (!filterKey || filterKey === 'All') return true;
  if (filterKey === 'internal') return !ev.customerId && !ev.leadId;
  if (filterKey.startsWith('cust:')) {
    const id = filterKey.slice(5);
    return Boolean(id) && ev.customerId === id;
  }
  if (filterKey.startsWith('lead:')) {
    const id = filterKey.slice(5);
    return Boolean(id) && ev.leadId === id;
  }
  return false;
}

/**
 * Overdue follow-ups, call-backs, and task deadlines inside the active scope.
 */
export function getOverdueFollowUps(
  scopeEvents: ReadonlyArray<UnifiedCalendarEvent>
): UnifiedCalendarEvent[] {
  return scopeEvents.filter(
    (ev) =>
      ev.status === 'Overdue' &&
      (ev.eventType === 'Follow-up' ||
        ev.eventType === 'Call-back' ||
        ev.eventType === 'Task deadline')
  );
}

/**
 * Full (un-sliced) list of open non-leave events scheduled from `today` through
 * `today + 7 days` inclusive.
 */
export function getUpcomingNext7DaysEvents(
  scopeEvents: ReadonlyArray<UnifiedCalendarEvent>,
  today: string
): UnifiedCalendarEvent[] {
  const end = shiftIsoDate(today, 7);
  return scopeEvents.filter(
    (ev) =>
      !ev.isLeave &&
      ev.date >= today &&
      ev.date <= end &&
      ev.status !== 'Completed' &&
      ev.status !== 'Cancelled'
  );
}

/**
 * Groups events by ISO date in ascending date order without creating empty groups.
 */
export function groupCalendarEventsByDate(
  events: ReadonlyArray<UnifiedCalendarEvent>
): Array<{ date: string; events: UnifiedCalendarEvent[] }> {
  const map = new Map<string, UnifiedCalendarEvent[]>();
  events.forEach((ev) => {
    const bucket = map.get(ev.date) ?? [];
    bucket.push(ev);
    map.set(ev.date, bucket);
  });
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      events: [...list].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)),
    }));
}
