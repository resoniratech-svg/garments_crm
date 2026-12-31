import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Calendar as CalendarIcon,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  MapPin,
  PhoneCall,
  Plus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { isSalesExecutiveRole, useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { getWeekDatesFor, shiftIsoDate } from '@/data/crmOpsData';
import { getTodayIsoDate } from '@/utils/gps';
import {
  type BackendCustomerPayload,
  type BackendLeadPayload,
  backendCustomerToFrontend,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import { canScheduleCalendarEvents } from '@/services/rbacMapper';
import { CustomerRecord, LeadRecord, ScheduleEventType, TaskPriority } from '@/types/erp';
import { ScheduleEventDrawer } from '@/components/crm/ScheduleEventDrawer';
import { LeadViewModal } from '@/components/crm/LeadViewModal';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Drawer,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

type CalendarViewMode = 'day' | 'week' | 'month';
type ScheduleScopeFilter = 'my' | 'direct_reports' | 'company';

interface BackendCalendarEventPayload {
  id: string;
  source: 'MEETING' | 'CALENDAR_EVENT' | 'FOLLOW_UP' | 'TASK' | 'FIELD_VISIT' | 'LEAVE';
  eventType: string;
  title: string;
  description: string | null;
  date: string;
  startAt: string;
  endAt: string;
  employeeId: string;
  employeeName: string;
  customerId: string | null;
  customerName: string | null;
  leadId: string | null;
  leadName: string | null;
  location: string | null;
  status: string;
  priority?: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  outcome: string | null;
  reminderMinutes: number | null;
  linkedTaskId: string | null;
  hasConflict: boolean;
  conflictWith: string[];
}

interface UnifiedCalendarEvent {
  id: string;
  backendSource: BackendCalendarEventPayload['source'];
  source: 'activity' | 'task';
  isLeave?: boolean;
  eventType: string;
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
  status: 'Scheduled' | 'Rescheduled' | 'Completed' | 'Cancelled' | 'Overdue';
  priority?: TaskPriority;
  reminderSet: boolean;
  outcome?: string;
  outcomeRemarks?: string;
  rescheduleReason?: string;
  cancelReason?: string;
  linkedVisitId?: string;
  hasConflict?: boolean;
  conflictWith?: string[];
}

const EVENT_TYPE_STYLES: Record<
  ScheduleEventType | 'On Leave',
  {
    chipClass: string;
    cardClass: string;
    pillTone: 'accent' | 'info' | 'warning' | 'success' | 'neutral';
    icon: React.ReactNode;
  }
> = {
  'Customer meeting': {
    chipClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    cardClass: 'bg-indigo-50/70 border-indigo-200 hover:border-indigo-300',
    pillTone: 'accent',
    icon: <Users className="w-3.5 h-3.5 text-indigo-600 shrink-0" />,
  },
  'Sales appointment': {
    chipClass: 'bg-violet-50 text-violet-700 border-violet-200',
    cardClass: 'bg-violet-50/70 border-violet-200 hover:border-violet-300',
    pillTone: 'accent',
    icon: <Briefcase className="w-3.5 h-3.5 text-violet-600 shrink-0" />,
  },
  'Follow-up': {
    chipClass: 'bg-amber-50 text-amber-800 border-amber-200',
    cardClass: 'bg-amber-50/70 border-amber-200 hover:border-amber-300',
    pillTone: 'warning',
    icon: <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
  },
  'Call-back': {
    chipClass: 'bg-sky-50 text-sky-700 border-sky-200',
    cardClass: 'bg-sky-50/70 border-sky-200 hover:border-sky-300',
    pillTone: 'info',
    icon: <PhoneCall className="w-3.5 h-3.5 text-sky-600 shrink-0" />,
  },
  'Task deadline': {
    chipClass: 'bg-slate-100 text-slate-700 border-slate-300',
    cardClass: 'bg-slate-50 border-slate-200 hover:border-slate-300',
    pillTone: 'neutral',
    icon: <CheckSquare className="w-3.5 h-3.5 text-slate-600 shrink-0" />,
  },
  'Field visit': {
    chipClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    cardClass: 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-300',
    pillTone: 'success',
    icon: <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
  },
  'On Leave': {
    chipClass: 'bg-rose-50 text-rose-700 border-rose-200',
    cardClass: 'bg-rose-50/70 border-rose-200 hover:border-rose-300',
    pillTone: 'warning',
    icon: <Clock className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
  },
};

const CUSTOM_EVENT_STYLE = {
  chipClass: 'bg-purple-50 text-purple-700 border-purple-200',
  cardClass: 'bg-purple-50/70 border-purple-200 hover:border-purple-300',
  pillTone: 'accent' as const,
  icon: <CalendarIcon className="w-3.5 h-3.5 text-purple-600 shrink-0" />,
};

function getEventTypeStyle(eventType: string) {
  return EVENT_TYPE_STYLES[eventType as keyof typeof EVENT_TYPE_STYLES] ?? CUSTOM_EVENT_STYLE;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const formatLocalYmd = (dt: Date) =>
  `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
const formatLocalHm = (dt: Date) =>
  `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;

const ALL_EVENT_TYPES: ScheduleEventType[] = [
  'Customer meeting',
  'Sales appointment',
  'Follow-up',
  'Call-back',
  'Task deadline',
  'Field visit',
];

const OUTCOME_OPTIONS = [
  'Completed Successfully',
  'Order Discussed',
  'Proposal Accepted',
  'Follow-up Agreed',
  'Reschedule Requested',
  'No Show',
];

export const CalendarPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [backendEvents, setBackendEvents] = useState<BackendCalendarEventPayload[]>([]);
  const [customEventTypes, setCustomEventTypes] = useState<string[]>([]);
  const [allLeads, setAllLeads] = useState<LeadRecord[]>([]);
  const [allCustomers, setAllCustomers] = useState<CustomerRecord[]>([]);
  const [savingAction, setSavingAction] = useState(false);

  const [viewingLeadId, setViewingLeadId] = useState<string | null>(null);
  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);

  const { user, tenant, can, scopeOf } = usePermissions();
  const canViewCalendar = can('calendar', 'view');

  const [viewMode, setViewMode] = useState<CalendarViewMode>('day');
  const [selectedDate, setSelectedDate] = useState(getTodayIsoDate);

  const isExecOnlyRole = isSalesExecutiveRole(user?.roleCategory);
  const calScope = scopeOf('calendar') ?? 'own';
  const defaultScopeToggle: ScheduleScopeFilter = isExecOnlyRole
    ? 'my'
    : user?.roleCategory === 'company_super_admin' ||
      calScope === 'company' ||
      calScope === 'branch' ||
      calScope === 'store'
    ? 'company'
    : calScope === 'direct_reports'
    ? 'direct_reports'
    : 'my';

  const [scopeFilter, setScopeFilter] = useState<ScheduleScopeFilter>(defaultScopeToggle);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');

  // Unified Schedule Event Drawer (create mode)
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [createPresetEmployeeId, setCreatePresetEmployeeId] = useState<string | undefined>(undefined);
  const [createPresetDate, setCreatePresetDate] = useState<string>(getTodayIsoDate);

  // Event Details Drawer
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailMode, setDetailMode] = useState<'overview' | 'complete' | 'reschedule'>('overview');
  const [outcomeInput, setOutcomeInput] = useState('Completed Successfully');
  const [remarksInput, setRemarksInput] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState(getTodayIsoDate);
  const [rescheduleTime, setRescheduleTime] = useState('15:00');
  const [rescheduleDuration, setRescheduleDuration] = useState(45);
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const effectiveScope: ScheduleScopeFilter = isExecOnlyRole ? 'my' : scopeFilter;

  const weekDates = useMemo(() => getWeekDatesFor(selectedDate), [selectedDate]);

  const monthDays = useMemo(() => {
    const [yStr, mStr] = selectedDate.split('-');
    const year = Number(yStr) || 2026;
    const month = Number(mStr) || 12;
    const daysCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return Array.from(
      { length: daysCount },
      (_, idx) => `${yStr}-${mStr}-${String(idx + 1).padStart(2, '0')}`
    );
  }, [selectedDate]);

  const loadCalendarData = useCallback(async () => {
    if (!canViewCalendar) return;
    const rangeStart = shiftIsoDate(
      monthDays[0] < weekDates[0] ? monthDays[0] : weekDates[0],
      -1
    );
    const mLast = monthDays[monthDays.length - 1];
    const wLast = weekDates[weekDates.length - 1];
    const rangeEnd = shiftIsoDate(mLast > wLast ? mLast : wLast, 1);
    try {
      const [evRes, leadRes, custRes, typesRes] = await Promise.all([
        apiRequest<{ items?: BackendCalendarEventPayload[]; events?: BackendCalendarEventPayload[] }>(
          `/calendar/events?startDate=${rangeStart}&endDate=${rangeEnd}&scope=${effectiveScope}`
        ),
        apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100').catch(() => ({
          items: [],
        })),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
          items: [],
        })),
        apiRequest<Array<{ id: string; name: string }>>('/calendar/event-types').catch(() => []),
      ]);
      setBackendEvents(evRes.items ?? evRes.events ?? []);
      setAllLeads((leadRes.items ?? []).map(backendLeadToFrontend));
      setAllCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
      setCustomEventTypes((typesRes ?? []).map((t) => t.name).filter(Boolean));
    } catch (err) {
      addToast({
        title: 'Failed to load calendar',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canViewCalendar, monthDays, weekDates, effectiveScope, addToast]);

  useEffect(() => {
    loadCalendarData();
  }, [loadCalendarData]);

  const scopeAuthorizedEvents = useMemo<UnifiedCalendarEvent[]>(() => {
    const mapBackendType = (e: BackendCalendarEventPayload): string => {
      if (e.source === 'LEAVE' || e.eventType === 'On Leave') return 'On Leave';
      if (e.source === 'TASK' || e.eventType === 'Task deadline' || e.eventType === 'TASK') {
        return 'Task deadline';
      }
      if (e.source === 'FIELD_VISIT' || e.eventType === 'Field visit' || e.eventType === 'FIELD_VISIT') {
        return 'Field visit';
      }
      if (e.source === 'FOLLOW_UP' || e.eventType === 'Follow-up' || e.eventType === 'FOLLOW_UP') {
        return 'Follow-up';
      }
      if (e.eventType === 'CALL_BACK' || e.eventType === 'Call-back') return 'Call-back';
      if (e.eventType === 'Sales appointment') return 'Sales appointment';
      if (
        e.eventType === 'Customer meeting' ||
        e.eventType === 'MEETING' ||
        e.eventType === 'PERSONAL' ||
        e.eventType === 'COMPANY'
      ) {
        return 'Customer meeting';
      }
      return e.eventType || 'Customer meeting';
    };

    const mapBackendStatus = (st: string): UnifiedCalendarEvent['status'] => {
      const up = st.toUpperCase();
      if (up === 'COMPLETED') return 'Completed';
      if (up === 'CANCELLED') return 'Cancelled';
      if (up === 'RESCHEDULED') return 'Rescheduled';
      if (up === 'OVERDUE' || up === 'MISSED') return 'Overdue';
      return 'Scheduled';
    };

    const mapBackendPriority = (p?: 'HIGH' | 'MEDIUM' | 'LOW' | null): TaskPriority | undefined => {
      if (!p) return undefined;
      const up = p.toUpperCase();
      if (up === 'HIGH') return 'High';
      if (up === 'LOW') return 'Low';
      return 'Medium';
    };

    return backendEvents
      .map((e) => {
        const startDt = new Date(e.startAt);
        const endDt = new Date(e.endAt);
        const useLocalTimed = e.source === 'MEETING' || e.source === 'CALENDAR_EVENT';
        const durMins = Math.max(
          15,
          Math.round((endDt.getTime() - startDt.getTime()) / 60000) || 30
        );
        return {
          id: e.id,
          backendSource: e.source,
          source: (e.source === 'TASK' ? 'task' : 'activity') as 'task' | 'activity',
          isLeave: e.source === 'LEAVE',
          eventType: mapBackendType(e),
          title: e.title,
          description: e.description ?? '',
          date: useLocalTimed && !Number.isNaN(startDt.getTime()) ? formatLocalYmd(startDt) : e.date,
          startTime:
            useLocalTimed && !Number.isNaN(startDt.getTime())
              ? formatLocalHm(startDt)
              : e.startAt.slice(11, 16),
          endTime:
            useLocalTimed && !Number.isNaN(endDt.getTime())
              ? formatLocalHm(endDt)
              : e.endAt.slice(11, 16),
          durationMinutes: durMins,
          customerId: e.customerId ?? undefined,
          leadId: e.leadId ?? undefined,
          customerName: e.leadName || e.customerName || undefined,
          employeeId: e.employeeId,
          employeeName: e.employeeName,
          location: e.location ?? undefined,
          status: mapBackendStatus(e.status),
          priority: mapBackendPriority(e.priority),
          reminderSet: Boolean(e.reminderMinutes && e.reminderMinutes > 0),
          outcome: e.outcome ?? undefined,
          linkedVisitId: e.source === 'FIELD_VISIT' ? e.id : undefined,
          hasConflict: e.hasConflict,
          conflictWith: e.conflictWith,
        };
      })
      .sort((a, b) =>
        a.date !== b.date ? a.date.localeCompare(b.date) : a.startTime.localeCompare(b.startTime)
      );
  }, [backendEvents]);

  const filterEventTypeOptions = useMemo(() => {
    const base: string[] = [...ALL_EVENT_TYPES];
    const seen = new Set(base.map((t) => t.toLowerCase()));
    for (const ct of [...customEventTypes, ...scopeAuthorizedEvents.map((ev) => ev.eventType)]) {
      if (!ct || ct === 'On Leave') continue;
      if (!seen.has(ct.toLowerCase())) {
        seen.add(ct.toLowerCase());
        base.push(ct);
      }
    }
    return base;
  }, [customEventTypes, scopeAuthorizedEvents]);

  const filteredEvents = useMemo(() => {
    return scopeAuthorizedEvents.filter((ev) => {
      if (typeFilter !== 'all' && ev.eventType !== typeFilter) return false;
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && ev.priority !== priorityFilter) return false;
      return true;
    });
  }, [scopeAuthorizedEvents, typeFilter, statusFilter, priorityFilter]);

  const monthLabel = useMemo(() => {
    const [yStr, mStr] = selectedDate.split('-');
    const dt = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 12) - 1, 1));
    return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }, [selectedDate]);

  const selectedEvent = useMemo(
    () => scopeAuthorizedEvents.find((e) => e.id === selectedEventId) ?? null,
    [scopeAuthorizedEvents, selectedEventId]
  );

  const handleTransitionSelected = async (
    action: 'complete' | 'reschedule' | 'cancel',
    opts?: {
      outcome?: string;
      outcomeRemarks?: string;
      date?: string;
      startTime?: string;
      durationMinutes?: number;
      reason?: string;
    }
  ) => {
    if (!selectedEvent) return;
    setSavingAction(true);
    try {
      const src = selectedEvent.backendSource;
      if (src === 'MEETING' || src === 'CALENDAR_EVENT') {
        if (action === 'reschedule') {
          const sDt = new Date(`${opts!.date}T${opts!.startTime}:00`);
          const eDt = new Date(sDt.getTime() + (opts!.durationMinutes ?? 45) * 60000);
          await apiRequest(`/calendar/events/${src}/${selectedEvent.id}/reschedule`, {
            method: 'POST',
            body: {
              startAt: sDt.toISOString(),
              endAt: eDt.toISOString(),
              reason: opts?.reason,
            },
          });
        } else if (action === 'complete') {
          await apiRequest(`/calendar/events/${src}/${selectedEvent.id}/complete`, {
            method: 'POST',
            body: {
              outcome: opts?.outcome,
              outcomeRemarks: opts?.outcomeRemarks,
            },
          });
        } else {
          await apiRequest(`/calendar/events/${src}/${selectedEvent.id}/cancel`, {
            method: 'POST',
            body: { reason: opts?.reason },
          });
        }
      } else if (src === 'FOLLOW_UP') {
        if (action === 'complete') {
          await apiRequest(`/follow-ups/${selectedEvent.id}/complete`, {
            method: 'POST',
            body: { completionNotes: opts?.outcomeRemarks || opts?.outcome || 'Completed' },
          });
        } else if (action === 'cancel') {
          await apiRequest(`/follow-ups/${selectedEvent.id}/cancel`, {
            method: 'POST',
            body: { reason: opts?.reason },
          });
        } else {
          addToast({
            title: 'Reschedule not supported directly for follow-ups',
            description: 'Cancel and schedule a new follow-up date.',
            tone: 'warning',
          });
          setSavingAction(false);
          return;
        }
      } else if (src === 'TASK' && action === 'complete') {
        await apiRequest(`/tasks/${selectedEvent.id}/progress`, {
          method: 'PATCH',
          body: {
            status: 'COMPLETED',
            completionRemarks: opts?.outcomeRemarks || opts?.outcome || 'Completed from Calendar',
          },
        });
      }
      await loadCalendarData();
      setSelectedEventId(null);
      addToast({ title: `Event ${action}d`, tone: 'success' });
    } catch (err) {
      addToast({
        title: `Failed to ${action} event`,
        description: err instanceof ApiError ? err.message : 'Unable to update event.',
        tone: 'error',
      });
    } finally {
      setSavingAction(false);
    }
  };

  if (!tenant || !user) return null;

  if (!can('calendar', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Calendar' }]}
          title="Calendar & Scheduling"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Calendar Restricted"
              description="Your role does not allow viewing meetings and schedules."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const canCreateSchedule = canScheduleCalendarEvents(
    user.roleCategory,
    can('calendar', 'create')
  );

  const canEditSelectedEvent =
    selectedEvent &&
    (user.roleCategory === 'company_super_admin' ||
      can('calendar', 'edit') ||
      can('calls', 'edit') ||
      selectedEvent.employeeId === user.id);

  const openNewEvent = (empId?: string, dateStr?: string) => {
    setCreatePresetEmployeeId(empId);
    setCreatePresetDate(dateStr ?? selectedDate);
    setCreateDrawerOpen(true);
  };

  const openEventDetails = (ev: UnifiedCalendarEvent) => {
    if (ev.isLeave) {
      navigate('/leaves');
      return;
    }
    setSelectedEventId(ev.id);
    setDetailMode('overview');
    setOutcomeInput(ev.outcome || 'Completed Successfully');
    setRemarksInput(ev.outcomeRemarks || '');
    setRescheduleDate(ev.date);
    setRescheduleTime(ev.startTime);
    setRescheduleDuration(ev.durationMinutes);
    setRescheduleReason('');
    setCancelReason('');
  };

  const stepNavigation = (direction: -1 | 1) => {
    if (viewMode === 'day') {
      setSelectedDate((d) => shiftIsoDate(d, direction));
    } else if (viewMode === 'week') {
      setSelectedDate((d) => shiftIsoDate(d, direction * 7));
    } else {
      const [yStr, mStr] = selectedDate.split('-');
      const dt = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 12) - 1 + direction, 1));
      setSelectedDate(dt.toISOString().slice(0, 10));
    }
  };

  const renderEventChip = (ev: UnifiedCalendarEvent, compact = false) => {
    const st = getEventTypeStyle(ev.eventType);
    const isMuted = ev.status === 'Cancelled' || ev.status === 'Completed';
    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => openEventDetails(ev)}
        className={cn(
          'w-full text-left rounded-lg border transition-all overflow-hidden',
          compact ? 'p-2 text-[11px]' : 'p-3 text-xs',
          st.cardClass,
          isMuted && 'opacity-70',
          ev.hasConflict && 'ring-1 ring-rose-400 border-rose-300'
        )}
      >
        <div className={cn('flex items-start justify-between gap-1.5', compact && 'flex-col')}>
          <div className="flex items-center gap-1.5 min-w-0 w-full">
            {st.icon}
            <span
              className={cn(
                'font-semibold text-slate-900 truncate',
                ev.status === 'Cancelled' && 'line-through'
              )}
            >
              {ev.title}
            </span>
          </div>
          {ev.hasConflict && (
            <span
              title={`Overlaps with: ${ev.conflictWith?.join(', ')}`}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold shrink-0 max-w-full"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span className="truncate">Conflict</span>
            </span>
          )}
        </div>
        {ev.customerName && (
          <p className="mt-0.5 text-[11px] font-medium text-slate-700 truncate">
            {ev.customerName}
          </p>
        )}
        <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px] text-slate-600 min-w-0">
          <span className="font-mono whitespace-nowrap">
            {ev.startTime}–{ev.endTime}
          </span>
          <span className="truncate">• {ev.eventType}</span>
          {ev.priority && (
            <StatusPill
              tone={ev.priority === 'High' ? 'danger' : ev.priority === 'Medium' ? 'warning' : 'neutral'}
              hideIcon
            >
              {ev.priority}
            </StatusPill>
          )}
          {!compact && <span className="truncate">• {ev.employeeName}</span>}
        </div>
        {!compact && (
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <StatusPill
              tone={
                ev.status === 'Completed'
                  ? 'success'
                  : ev.status === 'Overdue' || ev.status === 'Cancelled'
                  ? 'danger'
                  : ev.status === 'Rescheduled'
                  ? 'info'
                  : 'warning'
              }
              hideIcon
            >
              {ev.status}
            </StatusPill>
            {ev.reminderSet && ev.status !== 'Completed' && ev.status !== 'Cancelled' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 font-medium">
                <Bell className="w-3 h-3" /> Reminder
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'CRM & Activities' },
          { label: 'Calendar & Scheduling' },
        ]}
        title="Calendar, Meetings & Scheduling"
        description="Manage meetings, follow-ups, field visits, and team schedules."
        badge={<StatusPill tone="accent">{filteredEvents.length} Events</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreateSchedule ? (
            <Button size="sm" onClick={() => openNewEvent(undefined, selectedDate)}>
              <Plus className="w-3.5 h-3.5" />
              Schedule Event
            </Button>
          ) : undefined
        }
      />

      {/* Navigation, View Mode, Scope Switcher, & Filters */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Prev / Today / Next + Date Picker */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => stepNavigation(-1)}
                  aria-label="Previous period"
                  className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 border-r border-slate-200"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(getTodayIsoDate())}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => stepNavigation(1)}
                  aria-label="Next period"
                  className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 border-l border-slate-200"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Selected calendar date"
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 font-mono"
              />
              {viewMode === 'month' && (
                <span className="text-xs font-bold text-slate-800 ml-1">{monthLabel}</span>
              )}
            </div>

            {/* Day / Week / Month switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start lg:self-auto">
              {(['day', 'week', 'month'] as CalendarViewMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={cn(
                    'px-3 py-1 rounded-md text-xs font-medium capitalize',
                    viewMode === m ? 'bg-accent text-white' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Scope Toggle: My schedule only for Sales Executives; all 3 for remaining logins */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Scope:
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setScopeFilter('my')}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium',
                    effectiveScope === 'my'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  My schedule
                </button>
                {!isExecOnlyRole && (
                  <>
                    <button
                      type="button"
                      title="View schedules for you and direct reports"
                      onClick={() => setScopeFilter('direct_reports')}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-xs font-medium',
                        effectiveScope === 'direct_reports'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      My direct reports
                    </button>
                    <button
                      type="button"
                      title="View company-wide schedule across staff"
                      onClick={() => setScopeFilter('company')}
                      className={cn(
                        'px-2.5 py-1 rounded-md text-xs font-medium',
                        effectiveScope === 'company'
                          ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Company
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filters: Event Type, Status, Priority */}
            <div className="flex items-center gap-2 flex-wrap">

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter schedule by event type"
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
              >
                <option value="all">All Event Types</option>
                {filterEventTypeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter schedule by status"
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
              >
                <option value="all">All Statuses</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Rescheduled">Rescheduled</option>
                <option value="Completed">Completed</option>
                <option value="Overdue">Overdue</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
                aria-label="Filter tasks by priority"
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
              >
                <option value="all">All Priorities</option>
                <option value="High">High Priority</option>
                <option value="Medium">Medium Priority</option>
                <option value="Low">Low Priority</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Layout: Calendar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="space-y-4 xl:col-span-12">
          {viewMode === 'day' ? (
            /* ============================================================== */
            /* DAY VIEW                                                       */
            /* ============================================================== */
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Day Schedule — {selectedDate}</CardTitle>
                  <CardDescription>
                    Chronological events for the selected day across authorized modules
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredEvents.filter((ev) => ev.date === selectedDate).length === 0 ? (
                  <EmptyState
                    icon={<CalendarIcon className="w-6 h-6" />}
                    title="No events on this day"
                    description={
                      canCreateSchedule
                        ? 'Use Schedule Event above to add a meeting, follow-up, appointment, or visit.'
                        : 'No scheduled tasks or events assigned for this date.'
                    }
                  />
                ) : (
                  filteredEvents
                    .filter((ev) => ev.date === selectedDate)
                    .map((ev) => renderEventChip(ev))
                )}
              </CardContent>
            </Card>
          ) : viewMode === 'week' ? (
            /* ============================================================== */
            /* WEEK VIEW                                                      */
            /* ============================================================== */
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {weekDates.map((d) => {
                const dayEvents = filteredEvents.filter((ev) => ev.date === d);
                const isToday = d === getTodayIsoDate();
                const isSelected = d === selectedDate;
                return (
                  <Card
                    key={d}
                    className={cn(
                      isToday && 'border-accent ring-1 ring-accent/30',
                      isSelected && !isToday && 'border-slate-400'
                    )}
                  >
                    <CardContent className="p-2.5 space-y-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDate(d)}
                        className="w-full flex items-center justify-between gap-1 flex-wrap border-b border-slate-100 pb-2 text-left"
                      >
                        <span className="text-xs font-bold text-slate-900 font-mono whitespace-nowrap">
                          {d.slice(5)}
                        </span>
                        {isToday && (
                          <StatusPill tone="accent" hideIcon>
                            Today
                          </StatusPill>
                        )}
                      </button>
                      {dayEvents.length === 0 ? (
                        <p className="text-[13px] text-slate-600 py-2">No events</p>
                      ) : (
                        dayEvents.map((ev) => renderEventChip(ev, true))
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            /* ============================================================== */
            /* MONTH VIEW                                                     */
            /* ============================================================== */
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>{monthLabel}</CardTitle>
                  <CardDescription>Click any date cell to inspect its Day schedule</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-xs">
                  {monthDays.map((d) => {
                    const dayEvs = filteredEvents.filter((ev) => ev.date === d);
                    const hasConflict = dayEvs.some((ev) => ev.hasConflict);
                    return (
                      <div
                        key={d}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedDate(d);
                          setViewMode('day');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedDate(d);
                            setViewMode('day');
                          }
                        }}
                        className={cn(
                          'min-h-[104px] p-2 rounded-xl border text-left flex flex-col justify-between hover:border-accent-border transition-colors cursor-pointer',
                          d === getTodayIsoDate()
                            ? 'bg-accent-soft/40 border-accent-border'
                            : 'bg-white border-slate-200'
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-mono font-semibold text-slate-800">{d.slice(-2)}</span>
                          {hasConflict && (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                          )}
                        </div>
                        <div className="space-y-1 w-full">
                          {dayEvs.slice(0, 2).map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              title={`${ev.startTime} ${ev.title}${ev.customerName ? ` — ${ev.customerName}` : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openEventDetails(ev);
                              }}
                              className={cn(
                                'w-full text-left block px-1.5 py-1 rounded border text-[10px] hover:brightness-95 transition-all',
                                getEventTypeStyle(ev.eventType).chipClass
                              )}
                            >
                              <span className="block font-semibold truncate">
                                {ev.startTime} • {ev.title}
                              </span>
                              {ev.customerName && (
                                <span className="block truncate opacity-85">
                                  {ev.customerName}
                                </span>
                              )}
                            </button>
                          ))}
                          {dayEvs.length > 2 && (
                            <span className="block text-[10px] text-slate-500 font-semibold">
                              +{dayEvs.length - 2} more
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Shared Event Creation Form Drawer */}
      <ScheduleEventDrawer
        open={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
        onSaved={loadCalendarData}
        defaultEmployeeId={createPresetEmployeeId}
        defaultDate={createPresetDate}
      />

      {/* Unified Event Details Modal */}
      <Drawer
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEventId(null)}
        title={selectedEvent?.title ?? ''}
        subtitle={
          selectedEvent
            ? `${selectedEvent.eventType} • ${selectedEvent.date} ${selectedEvent.startTime}–${selectedEvent.endTime}`
            : undefined
        }
        size="sm"
        resetDirtyKey={detailMode}
      >
        {selectedEvent && (
          <div className="space-y-4 text-sm">
            {selectedEvent.hasConflict && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Schedule Time Conflict</p>
                  <p className="mt-0.5">
                    Overlaps with: {selectedEvent.conflictWith?.join(', ')}
                  </p>
                </div>
              </div>
            )}

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border',
                      getEventTypeStyle(selectedEvent.eventType).chipClass
                    )}
                  >
                    {getEventTypeStyle(selectedEvent.eventType).icon}
                    {selectedEvent.eventType}
                  </span>
                  {selectedEvent.priority && (
                    <StatusPill
                      tone={
                        selectedEvent.priority === 'High'
                          ? 'danger'
                          : selectedEvent.priority === 'Medium'
                          ? 'warning'
                          : 'neutral'
                      }
                      hideIcon
                    >
                      {selectedEvent.priority} Priority
                    </StatusPill>
                  )}
                </div>
                <StatusPill
                  tone={
                    selectedEvent.status === 'Completed'
                      ? 'success'
                      : selectedEvent.status === 'Overdue' || selectedEvent.status === 'Cancelled'
                      ? 'danger'
                      : selectedEvent.status === 'Rescheduled'
                      ? 'info'
                      : 'warning'
                  }
                >
                  {selectedEvent.status}
                </StatusPill>
              </div>

              <p className="text-slate-700 pt-1">{selectedEvent.description}</p>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
                <div>
                  <span className="text-slate-500">Assigned Employee</span>
                  <p className="font-semibold text-slate-900">{selectedEvent.employeeName}</p>
                </div>
                <div>
                  <span className="text-slate-500">Customer</span>
                  {selectedEvent.customerId ? (
                    <button
                      type="button"
                      onClick={() => {
                        const custId = selectedEvent.customerId!;
                        setSelectedEventId(null);
                        setViewingCustomerId(custId);
                      }}
                      className="block font-semibold text-accent hover:underline text-left"
                    >
                      {selectedEvent.customerName}
                    </button>
                  ) : selectedEvent.leadId ? (
                    <button
                      type="button"
                      onClick={() => {
                        const lId = selectedEvent.leadId!;
                        setSelectedEventId(null);
                        setViewingLeadId(lId);
                      }}
                      className="block font-semibold text-accent hover:underline text-left"
                    >
                      {selectedEvent.customerName}
                    </button>
                  ) : (
                    <p className="font-medium text-slate-700">Internal / General</p>
                  )}
                </div>
                {selectedEvent.location && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Location: </span>
                    <strong className="text-slate-800">{selectedEvent.location}</strong>
                  </div>
                )}
                {selectedEvent.outcome && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Outcome: </span>
                    <strong className="text-emerald-700">{selectedEvent.outcome}</strong>
                  </div>
                )}
                {selectedEvent.outcomeRemarks && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Remarks: </span>
                    <span className="text-slate-800">{selectedEvent.outcomeRemarks}</span>
                  </div>
                )}
                {selectedEvent.rescheduleReason && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Reschedule Reason: </span>
                    <span className="text-sky-800">{selectedEvent.rescheduleReason}</span>
                  </div>
                )}
                {selectedEvent.cancelReason && (
                  <div className="col-span-2">
                    <span className="text-slate-500">Cancel Reason: </span>
                    <span className="text-rose-700">{selectedEvent.cancelReason}</span>
                  </div>
                )}
              </div>
            </div>

            {selectedEvent.linkedVisitId && detailMode === 'overview' && (
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => {
                  const vid = selectedEvent.linkedVisitId;
                  setSelectedEventId(null);
                  navigate(`/attendance-visits?tab=visits&visitId=${vid}`);
                }}
              >
                <MapPin className="w-3.5 h-3.5" />
                Open Original Visit Details
              </Button>
            )}

            {selectedEvent.backendSource === 'TASK' && detailMode === 'overview' && (
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setSelectedEventId(null);
                  navigate('/tasks');
                }}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Open in Tasks
              </Button>
            )}

            {canEditSelectedEvent && detailMode === 'overview' && selectedEvent.status !== 'Cancelled' && (
              <div className="grid grid-cols-3 gap-2">
                {selectedEvent.status !== 'Completed' && (
                  <Button size="sm" onClick={() => setDetailMode('complete')}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Complete
                  </Button>
                )}
                {selectedEvent.backendSource !== 'TASK' && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setDetailMode('reschedule')}>
                      <Clock className="w-3.5 h-3.5" />
                      Reschedule
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setCancelConfirmOpen(true)}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel
                    </Button>
                  </>
                )}
              </div>
            )}

            {detailMode === 'complete' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleTransitionSelected('complete', {
                    outcome: outcomeInput,
                    outcomeRemarks: remarksInput,
                  });
                }}
                className="space-y-3 p-3.5 rounded-xl border border-slate-200 bg-white"
              >
                <h4 className="font-bold text-slate-900">Complete Event & Record Outcome</h4>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Outcome</label>
                  <select
                    value={outcomeInput}
                    onChange={(e) => setOutcomeInput(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {OUTCOME_OPTIONS.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
                  <textarea
                    rows={3}
                    value={remarksInput}
                    onChange={(e) => setRemarksInput(e.target.value)}
                    placeholder="Summary of meeting/follow-up outcome..."
                    className="w-full p-2.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setDetailMode('overview')}>
                    Back
                  </Button>
                  <Button type="submit" size="sm" disabled={savingAction}>
                    {savingAction ? 'Saving...' : 'Save Completion'}
                  </Button>
                </div>
              </form>
            )}

            {detailMode === 'reschedule' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!rescheduleDate || !rescheduleReason.trim()) return;
                  handleTransitionSelected('reschedule', {
                    date: rescheduleDate,
                    startTime: rescheduleTime,
                    durationMinutes: rescheduleDuration,
                    reason: rescheduleReason,
                  });
                }}
                className="space-y-3 p-3.5 rounded-xl border border-slate-200 bg-white"
              >
                <h4 className="font-bold text-slate-900">Reschedule Event</h4>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">New Date</label>
                    <input
                      required
                      type="date"
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Start</label>
                    <input
                      required
                      type="time"
                      value={rescheduleTime}
                      onChange={(e) => setRescheduleTime(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Duration</label>
                    <select
                      value={rescheduleDuration}
                      onChange={(e) => setRescheduleDuration(Number(e.target.value))}
                      className="w-full h-9 px-2 rounded-lg border border-slate-200 bg-white"
                    >
                      <option value={15}>15m</option>
                      <option value={30}>30m</option>
                      <option value={45}>45m</option>
                      <option value={60}>60m</option>
                      <option value={90}>90m</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reason for Rescheduling *</label>
                  <textarea
                    required
                    rows={2}
                    value={rescheduleReason}
                    onChange={(e) => setRescheduleReason(e.target.value)}
                    placeholder="e.g. Client requested afternoon slot after site audit..."
                    className="w-full p-2.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setDetailMode('overview')}>
                    Back
                  </Button>
                  <Button type="submit" size="sm" disabled={savingAction}>
                    {savingAction ? 'Saving...' : 'Confirm Reschedule'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </Drawer>

      {/* Cancel Event Confirmation Dialog */}
      <ConfirmDialog
        open={cancelConfirmOpen}
        onClose={() => setCancelConfirmOpen(false)}
        onConfirm={() => {
          if (!selectedEvent) return;
          handleTransitionSelected('cancel', {
            reason: cancelReason || 'Cancelled by user from Calendar',
          });
        }}
        title="Cancel Scheduled Event?"
        description={`Are you sure you want to cancel "${selectedEvent?.title ?? 'this event'}"? Status will update to Cancelled across Calendar and Customer Timeline.`}
        confirmLabel="Yes, Cancel Event"
        tone="danger"
      />

      <LeadViewModal
        lead={allLeads.find((l) => l.id === viewingLeadId) ?? null}
        onClose={() => setViewingLeadId(null)}
        onEdit={() => {
          setViewingLeadId(null);
          navigate('/leads');
        }}
        onUpdated={loadCalendarData}
      />

      <CustomerViewModal
        customer={allCustomers.find((c) => c.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
        onEdit={() => {
          setViewingCustomerId(null);
          navigate('/customers');
        }}
        onUpdated={loadCalendarData}
      />
    </div>
  );
};
