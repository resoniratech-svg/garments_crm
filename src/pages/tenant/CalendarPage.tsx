import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Calendar as CalendarIcon,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Lock,
  MapPin,
  PhoneCall,
  Plus,
  Users,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import {
  CRM_TODAY_DATE,
  addMinutesToTime,
  getWeekDatesFor,
  shiftIsoDate,
  timeToMinutes,
} from '@/data/crmOpsData';
import { ScheduleEventType, TaskPriority } from '@/types/erp';
import { ScheduleEventDrawer } from '@/components/crm/ScheduleEventDrawer';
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
  SearchableSelect,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

type CalendarViewMode = 'day' | 'week' | 'month' | 'agenda';
type ScheduleScopeFilter = 'my' | 'direct_reports' | 'company';

interface UnifiedCalendarEvent {
  id: string;
  source: 'activity' | 'task';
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
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const allTasks = useAppStore((s) => s.tenantTasks[s.activeTenantId] ?? []);
  const allLeaves = useAppStore((s) => s.tenantLeaves[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const updateScheduleEventStatus = useAppStore((s) => s.updateScheduleEventStatus);

  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [selectedDate, setSelectedDate] = useState(CRM_TODAY_DATE);
  const [employeeScheduleMode, setEmployeeScheduleMode] = useState(false);

  const calScope = scopeOf('calendar') ?? 'own';
  const defaultScopeToggle: ScheduleScopeFilter =
    user?.roleCategory === 'company_super_admin' ||
    calScope === 'company' ||
    calScope === 'branch' ||
    calScope === 'store'
      ? 'company'
      : calScope === 'direct_reports'
      ? 'direct_reports'
      : 'my';

  const [scopeFilter, setScopeFilter] = useState<ScheduleScopeFilter>(defaultScopeToggle);
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [showUnscheduledEmployees, setShowUnscheduledEmployees] = useState(false);

  // Unified Schedule Event Drawer (create mode)
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [createPresetEmployeeId, setCreatePresetEmployeeId] = useState<string | undefined>(undefined);
  const [createPresetDate, setCreatePresetDate] = useState<string>(CRM_TODAY_DATE);

  // Event Details Drawer
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailMode, setDetailMode] = useState<'overview' | 'complete' | 'reschedule'>('overview');
  const [outcomeInput, setOutcomeInput] = useState('Completed Successfully');
  const [remarksInput, setRemarksInput] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState(CRM_TODAY_DATE);
  const [rescheduleTime, setRescheduleTime] = useState('15:00');
  const [rescheduleDuration, setRescheduleDuration] = useState(45);
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const canUseDirectReports =
    user?.roleCategory === 'company_super_admin' ||
    calScope === 'company' ||
    calScope === 'branch' ||
    calScope === 'store' ||
    calScope === 'warehouse' ||
    calScope === 'direct_reports';

  const canUseCompany =
    user?.roleCategory === 'company_super_admin' ||
    calScope === 'company' ||
    calScope === 'branch' ||
    calScope === 'store';

  const effectiveScope: ScheduleScopeFilter =
    scopeFilter === 'company' && !canUseCompany
      ? canUseDirectReports
        ? 'direct_reports'
        : 'my'
      : scopeFilter === 'direct_reports' && !canUseDirectReports
      ? 'my'
      : scopeFilter;

  const canManageOthersPlan =
    user?.roleCategory === 'company_super_admin' ||
    hasCapability('createAssignTasks') ||
    hasCapability('monitorActivity') ||
    canUseDirectReports;

  // Build unified schedule list from `activities` + non-duplicate `tenantTasks`
  const rawUnifiedEvents = useMemo<UnifiedCalendarEvent[]>(() => {
    const events: UnifiedCalendarEvent[] = [];
    const linkedTaskIds = new Set<string>();

    activities.forEach((a) => {
      if (a.type === 'note' || a.type === 'call') return;
      if (a.type === 'meeting' && !can('calendar', 'view')) return;
      if (a.type === 'visit' && !can('visits', 'view')) return;
      if (a.type === 'follow_up' && a.linkedTaskId) {
        linkedTaskIds.add(a.linkedTaskId);
      }

      let eventType: ScheduleEventType = 'Customer meeting';
      if (a.eventCategory) {
        eventType = a.eventCategory;
      } else if (a.type === 'visit') {
        eventType = 'Field visit';
      } else if (a.type === 'follow_up') {
        eventType = a.linkedCallId ? 'Call-back' : 'Follow-up';
      } else if (a.type === 'meeting') {
        eventType = 'Customer meeting';
      }

      const startTime = a.time && /^\d{2}:\d{2}$/.test(a.time) ? a.time : '10:00';
      const durationMinutes = a.durationMinutes ?? 30;
      const endTime = a.endTime ?? addMinutesToTime(startTime, durationMinutes);

      let status: UnifiedCalendarEvent['status'] = 'Scheduled';
      if (a.status === 'Completed') status = 'Completed';
      else if (a.status === 'Cancelled') status = 'Cancelled';
      else if (a.status === 'Rescheduled') status = 'Rescheduled';
      else if (a.type === 'follow_up' && a.date < CRM_TODAY_DATE) status = 'Overdue';

      events.push({
        id: a.id,
        source: 'activity',
        eventType,
        title: a.title,
        description: a.description,
        date: a.date,
        startTime,
        endTime,
        durationMinutes,
        customerId: a.customerId || undefined,
        leadId: a.leadId || undefined,
        customerName:
          a.leadName ||
          (a.customerName && a.customerName !== 'Internal / General' ? a.customerName : undefined),
        employeeId: a.employeeId,
        employeeName: a.employeeName,
        branchId: a.branchId,
        location: a.location,
        status,
        reminderSet: Boolean(a.reminderSet),
        outcome: a.outcome,
        outcomeRemarks: a.outcomeRemarks ?? a.completionNotes,
        rescheduleReason: a.rescheduleReason,
        cancelReason: a.cancelReason,
        linkedVisitId: a.linkedVisitId,
      });
    });

    if (can('tasks', 'view')) {
      const taskScope = scopeOf('tasks');
      const visibleTasks = filterByDataScope(allTasks, user, taskScope, directReportIds);
      visibleTasks.forEach((t) => {
        if (linkedTaskIds.has(t.id)) return;
        const startTime = t.dueTime && /^\d{2}:\d{2}$/.test(t.dueTime) ? t.dueTime : '17:00';
        const endTime = addMinutesToTime(startTime, 30);
        const status: UnifiedCalendarEvent['status'] =
          t.status === 'Completed'
            ? 'Completed'
            : t.dueDate < CRM_TODAY_DATE || t.status === 'Overdue'
            ? 'Overdue'
            : 'Scheduled';
        events.push({
          id: t.id,
          source: 'task',
          eventType: 'Task deadline',
          title: t.title,
          description: t.completionRemarks || t.progressNote || t.description,
          date: t.dueDate,
          startTime,
          endTime,
          durationMinutes: 30,
          customerId: t.customerId,
          customerName: t.customerName,
          employeeId: t.assigneeId,
          employeeName: t.assigneeName,
          branchId: t.branchId,
          status,
          priority: t.priority,
          reminderSet: t.reminderSet,
          outcomeRemarks: t.completionRemarks,
        });
      });
    }

    // Approved Leave blocks
    if (can('leaves', 'view')) {
      const leaveScope = scopeOf('leaves') ?? scopeOf('attendance');
      const visibleLeaves = filterByDataScope(allLeaves, user, leaveScope, directReportIds).filter(
        (lv) => lv.status === 'Approved'
      );
      visibleLeaves.forEach((lv) => {
        let cur = lv.fromDate;
        for (let step = 0; step < 31 && cur <= lv.toDate; step += 1) {
          events.push({
            id: `${lv.id}-${cur}`,
            source: 'activity',
            isLeave: true,
            eventType: 'On Leave' as ScheduleEventType,
            title: `${lv.employeeName} — ${lv.leaveType} Leave (${lv.dayMode})`,
            description: lv.reason,
            date: cur,
            startTime: lv.dayMode === 'Second Half' ? '14:00' : '09:00',
            endTime: lv.dayMode === 'First Half' ? '13:00' : '18:00',
            durationMinutes: lv.dayMode === 'Full Day' ? 540 : 240,
            employeeId: lv.employeeId,
            employeeName: lv.employeeName,
            branchId: lv.branchId,
            status: 'Scheduled',
            reminderSet: false,
          });
          cur = shiftIsoDate(cur, 1);
        }
      });
    }

    // Conflict detection across non-cancelled events per employee + date
    const activeByEmpDate = new Map<string, UnifiedCalendarEvent[]>();
    events.forEach((ev) => {
      if (ev.status === 'Cancelled' || ev.status === 'Completed') return;
      const key = `${ev.employeeId}::${ev.date}`;
      const list = activeByEmpDate.get(key) ?? [];
      list.push(ev);
      activeByEmpDate.set(key, list);
    });

    activeByEmpDate.forEach((list) => {
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i];
        const aStart = timeToMinutes(a.startTime);
        const aEnd = Math.max(aStart + 15, timeToMinutes(a.endTime));
        for (let j = i + 1; j < list.length; j += 1) {
          const b = list[j];
          const bStart = timeToMinutes(b.startTime);
          const bEnd = Math.max(bStart + 15, timeToMinutes(b.endTime));
          if (aStart < bEnd && bStart < aEnd) {
            a.hasConflict = true;
            b.hasConflict = true;
            a.conflictWith = [...(a.conflictWith ?? []), `${b.startTime} ${b.title}`];
            b.conflictWith = [...(b.conflictWith ?? []), `${a.startTime} ${a.title}`];
          }
        }
      }
    });

    return events.sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date) : a.startTime.localeCompare(b.startTime)
    );
  }, [activities, allTasks, allLeaves, can, directReportIds, scopeOf, user]);

  // Apply authorized Scope filter (My schedule / My direct reports / Company)
  const scopeAuthorizedEvents = useMemo(() => {
    if (!user) return [];
    const byCeiling = filterByDataScope(
      rawUnifiedEvents,
      user,
      calScope,
      directReportIds
    );
    if (effectiveScope === 'my') {
      return byCeiling.filter((e) => e.employeeId === user.id);
    }
    if (effectiveScope === 'direct_reports') {
      return byCeiling.filter(
        (e) => e.employeeId === user.id || directReportIds.includes(e.employeeId)
      );
    }
    return byCeiling;
  }, [rawUnifiedEvents, user, calScope, directReportIds, effectiveScope]);

  const scopedEmployees = useMemo(() => {
    if (!user) return [];
    const active = employees.filter((e) => e.status === 'active');
    if (effectiveScope === 'my') {
      return active.filter((e) => e.id === user.id);
    }
    if (effectiveScope === 'direct_reports') {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    if (user.roleCategory === 'company_super_admin' || calScope === 'company') {
      return active;
    }
    if (calScope === 'branch' && user.branchId) {
      return active.filter((e) => e.branchId === user.branchId);
    }
    return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
  }, [employees, user, effectiveScope, directReportIds, calScope]);

  const customerFilterOptions = useMemo(() => {
    const set = new Set<string>();
    scopeAuthorizedEvents.forEach((ev) => {
      if (ev.customerName) set.add(ev.customerName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopeAuthorizedEvents]);

  const filteredEvents = useMemo(() => {
    return scopeAuthorizedEvents.filter((ev) => {
      if (employeeFilter !== 'all' && ev.employeeId !== employeeFilter) return false;
      if (customerFilter !== 'all' && ev.customerName !== customerFilter) return false;
      if (typeFilter !== 'all' && ev.eventType !== typeFilter) return false;
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && ev.priority !== priorityFilter) return false;
      return true;
    });
  }, [scopeAuthorizedEvents, employeeFilter, customerFilter, typeFilter, statusFilter, priorityFilter]);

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

  const monthLabel = useMemo(() => {
    const [yStr, mStr] = selectedDate.split('-');
    const dt = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 12) - 1, 1));
    return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }, [selectedDate]);

  const upcomingWindowEnd = shiftIsoDate(CRM_TODAY_DATE, 7);

  const overdueFollowUps = useMemo(
    () =>
      scopeAuthorizedEvents.filter(
        (ev) =>
          ev.status === 'Overdue' &&
          (ev.eventType === 'Follow-up' || ev.eventType === 'Call-back' || ev.eventType === 'Task deadline')
      ),
    [scopeAuthorizedEvents]
  );

  const next7DaysEvents = useMemo(
    () =>
      scopeAuthorizedEvents.filter(
        (ev) =>
          ev.date >= CRM_TODAY_DATE &&
          ev.date <= upcomingWindowEnd &&
          ev.status !== 'Completed' &&
          ev.status !== 'Cancelled'
      ),
    [scopeAuthorizedEvents, upcomingWindowEnd]
  );

  const selectedEvent = useMemo(
    () => rawUnifiedEvents.find((e) => e.id === selectedEventId) ?? null,
    [rawUnifiedEvents, selectedEventId]
  );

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

  const canCreateSchedule =
    can('calendar', 'create') || can('calls', 'create') || can('tasks', 'create');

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
    if (employeeScheduleMode || viewMode === 'day') {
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
    const st = EVENT_TYPE_STYLES[ev.eventType] ?? EVENT_TYPE_STYLES['Task deadline'];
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
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setEmployeeScheduleMode(false)}
                className={cn(
                  'px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors',
                  !employeeScheduleMode ? 'bg-accent text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Calendar Views
              </button>
              <button
                type="button"
                onClick={() => setEmployeeScheduleMode(true)}
                className={cn(
                  'px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors',
                  employeeScheduleMode ? 'bg-accent text-white' : 'text-slate-600 hover:text-slate-900'
                )}
              >
                Employee Schedule
              </button>
            </div>
            {canCreateSchedule && (
              <Button size="sm" onClick={() => openNewEvent(user.id, selectedDate)}>
                <Plus className="w-3.5 h-3.5" />
                Schedule Event
              </Button>
            )}
          </div>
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
                  onClick={() => setSelectedDate(CRM_TODAY_DATE)}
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
              {!employeeScheduleMode && viewMode === 'month' && (
                <span className="text-xs font-bold text-slate-800 ml-1">{monthLabel}</span>
              )}
            </div>

            {/* Day / Week / Month / Agenda switcher */}
            {!employeeScheduleMode && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 self-start lg:self-auto">
                {(['day', 'week', 'month', 'agenda'] as CalendarViewMode[]).map((m) => (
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
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Scope Toggle: My schedule / My direct reports / Company */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Scope:
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setScopeFilter('my');
                    setEmployeeFilter('all');
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium',
                    effectiveScope === 'my'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  My schedule
                </button>
                <button
                  type="button"
                  disabled={!canUseDirectReports}
                  title={
                    canUseDirectReports
                      ? 'View schedules for you and direct reports'
                      : 'Direct reports scope not granted to your role'
                  }
                  onClick={() => {
                    setScopeFilter('direct_reports');
                    setEmployeeFilter('all');
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed',
                    effectiveScope === 'direct_reports'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  My direct reports
                </button>
                <button
                  type="button"
                  disabled={!canUseCompany}
                  title={
                    canUseCompany
                      ? 'View tenant-wide schedule within your branch/company permissions'
                      : 'Company scope above your permission level'
                  }
                  onClick={() => {
                    setScopeFilter('company');
                    setEmployeeFilter('all');
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed',
                    effectiveScope === 'company'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Company
                </button>
              </div>
            </div>

            {/* Filters: Employee, Customer, Event Type, Status */}
            <div className="flex items-center gap-2 flex-wrap">
              <SearchableSelect
                value={employeeFilter}
                onChange={setEmployeeFilter}
                allLabel="All Employees"
                searchPlaceholder="Search employee..."
                ariaLabel="Filter schedule by employee"
                options={scopedEmployees.map((emp) => ({
                  value: emp.id,
                  label: emp.name,
                  sublabel: emp.roleLabel,
                }))}
              />

              <SearchableSelect
                value={customerFilter}
                onChange={setCustomerFilter}
                allLabel="All Customers"
                searchPlaceholder="Search customer or lead..."
                ariaLabel="Filter schedule by customer"
                options={customerFilterOptions.map((name) => ({
                  value: name,
                  label: name,
                }))}
              />

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter schedule by event type"
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
              >
                <option value="all">All Event Types</option>
                {ALL_EVENT_TYPES.map((t) => (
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

      {/* Main Layout: Calendar / Employee Schedule (Left) + Upcoming Side Panel (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={cn('space-y-4', employeeScheduleMode ? 'xl:col-span-12' : 'xl:col-span-9')}>
          {employeeScheduleMode ? (
            /* ============================================================== */
            /* EMPLOYEE SCHEDULE & DAILY WORK PLAN                            */
            /* ============================================================== */
            (() => {
              const visibleEmps = scopedEmployees.filter(
                (emp) => employeeFilter === 'all' || emp.id === employeeFilter
              );
              const empBuckets = visibleEmps.map((emp) => {
                const empDayEvents = filteredEvents
                  .filter((ev) => ev.employeeId === emp.id && ev.date === selectedDate)
                  .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
                const plannedCount = empDayEvents.filter((ev) => ev.status !== 'Cancelled').length;
                const completedCount = empDayEvents.filter((ev) => ev.status === 'Completed').length;
                const conflictCount = empDayEvents.filter((ev) => ev.hasConflict).length;
                return { emp, empDayEvents, plannedCount, completedCount, conflictCount };
              });

              const scheduledEmps = empBuckets.filter((b) => b.empDayEvents.length > 0);
              const availableEmps = empBuckets.filter((b) => b.empDayEvents.length === 0);
              const showAvailableList = employeeFilter !== 'all' || showUnscheduledEmployees;

              return (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Employee Schedule & Daily Work Plan — {selectedDate}</CardTitle>
                      <CardDescription>
                        Scheduled team members first with time-ordered items, conflicts, and available reps below
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusPill tone="accent" hideIcon>
                        {scheduledEmps.length} Scheduled
                      </StatusPill>
                      {availableEmps.length > 0 && employeeFilter === 'all' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setShowUnscheduledEmployees((v) => !v)}
                        >
                          {showUnscheduledEmployees ? 'Hide Available' : `Show Available (${availableEmps.length})`}
                          {showUnscheduledEmployees ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 text-sm">
                    {visibleEmps.length === 0 ? (
                      <EmptyState
                        icon={<Users className="w-6 h-6" />}
                        title="No employees in selected scope"
                        description="Adjust the schedule scope or employee filter above."
                      />
                    ) : (
                      <>
                        {scheduledEmps.length === 0 && !showAvailableList ? (
                          <EmptyState
                            icon={<CalendarIcon className="w-6 h-6" />}
                            title={`No events scheduled on ${selectedDate}`}
                            description="All employees in your current scope are available on this date."
                            action={
                              availableEmps.length > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setShowUnscheduledEmployees(true)}
                                >
                                  Show Available Employees ({availableEmps.length})
                                </Button>
                              )
                            }
                          />
                        ) : (
                          <div className="space-y-3">
                            {scheduledEmps.map(
                              ({ emp, empDayEvents, plannedCount, completedCount, conflictCount }) => (
                                <div
                                  key={emp.id}
                                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                                >
                                  <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-sm font-bold text-slate-900">
                                        {emp.name}
                                      </span>
                                      <StatusPill tone="neutral" hideIcon>
                                        {emp.roleLabel}
                                      </StatusPill>
                                      <span className="text-xs text-slate-600">
                                        • <strong>{plannedCount} Planned</strong> •{' '}
                                        <strong className="text-emerald-700">
                                          {completedCount} Completed
                                        </strong>
                                      </span>
                                      {conflictCount > 0 && (
                                        <StatusPill tone="danger">
                                          {conflictCount} Conflict
                                        </StatusPill>
                                      )}
                                    </div>
                                    {canCreateSchedule &&
                                      (canManageOthersPlan || emp.id === user.id) && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => openNewEvent(emp.id, selectedDate)}
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                          Add Day Event
                                        </Button>
                                      )}
                                  </div>

                                  <div className="divide-y divide-slate-100">
                                    {empDayEvents.map((ev) => {
                                      const st = EVENT_TYPE_STYLES[ev.eventType];
                                      const isMuted =
                                        ev.status === 'Cancelled' || ev.status === 'Completed';
                                      return (
                                        <button
                                          key={ev.id}
                                          type="button"
                                          onClick={() => openEventDetails(ev)}
                                          className={cn(
                                            'w-full text-left px-4 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2 hover:bg-slate-50/80 transition-colors text-xs',
                                            isMuted && 'opacity-70',
                                            ev.hasConflict && 'bg-rose-50/40'
                                          )}
                                        >
                                          <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <span className="font-mono font-semibold text-slate-700 whitespace-nowrap w-24 shrink-0">
                                              {ev.startTime}–{ev.endTime}
                                            </span>
                                            <span className="inline-flex items-center gap-1.5 text-slate-600 whitespace-nowrap shrink-0">
                                              {st.icon}
                                              <span>{ev.eventType}</span>
                                            </span>
                                            <span
                                              className={cn(
                                                'font-semibold text-slate-900 truncate',
                                                ev.status === 'Cancelled' && 'line-through'
                                              )}
                                            >
                                              {ev.title}
                                            </span>
                                            {ev.customerName && (
                                              <span className="text-slate-600 truncate hidden sm:inline">
                                                • {ev.customerName}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            {ev.customerName && (
                                              <span className="text-slate-600 truncate sm:hidden">
                                                {ev.customerName}
                                              </span>
                                            )}
                                            {ev.hasConflict && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[11px] font-semibold">
                                                <AlertTriangle className="w-3 h-3" />
                                                Conflict
                                              </span>
                                            )}
                                            <StatusPill
                                              tone={
                                                ev.status === 'Completed'
                                                  ? 'success'
                                                  : ev.status === 'Overdue' ||
                                                    ev.status === 'Cancelled'
                                                  ? 'danger'
                                                  : ev.status === 'Rescheduled'
                                                  ? 'info'
                                                  : 'warning'
                                              }
                                              hideIcon
                                            >
                                              {ev.status}
                                            </StatusPill>
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )
                            )}
                          </div>
                        )}

                        {showAvailableList && availableEmps.length > 0 && (
                          <div className="pt-2 space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                              Available / No Events Scheduled ({availableEmps.length})
                            </p>
                            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                              {availableEmps.map(({ emp }) => (
                                <div
                                  key={emp.id}
                                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                                >
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900">{emp.name}</span>
                                    <StatusPill tone="neutral" hideIcon>
                                      {emp.roleLabel}
                                    </StatusPill>
                                    <span className="text-slate-500">• Available</span>
                                  </div>
                                  {canCreateSchedule &&
                                    (canManageOthersPlan || emp.id === user.id) && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => openNewEvent(emp.id, selectedDate)}
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        Add Day Event
                                      </Button>
                                    )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              );
            })()
          ) : viewMode === 'day' ? (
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
                    description="Use Schedule Event above to add a meeting, follow-up, appointment, or visit."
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7 gap-3">
              {weekDates.map((d) => {
                const dayEvents = filteredEvents.filter((ev) => ev.date === d);
                const isToday = d === CRM_TODAY_DATE;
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
          ) : viewMode === 'month' ? (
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
                          d === CRM_TODAY_DATE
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
                                EVENT_TYPE_STYLES[ev.eventType].chipClass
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
          ) : (
            /* ============================================================== */
            /* AGENDA VIEW                                                    */
            /* ============================================================== */
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Chronological Schedule Agenda</CardTitle>
                  <CardDescription>
                    Unified stream of meetings, appointments, follow-ups, call-backs, visits, and task deadlines
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredEvents.length === 0 ? (
                  <EmptyState
                    icon={<CalendarIcon className="w-6 h-6" />}
                    title="No matching schedule entries"
                    description="Try clearing a filter or scheduling a new event."
                  />
                ) : (
                  filteredEvents.map((ev) => renderEventChip(ev))
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* ================================================================== */}
        {/* UPCOMING SIDE PANEL (Overdue Follow-ups + Next 7 Days)             */}
        {/* ================================================================== */}
        {!employeeScheduleMode && (
        <div className="xl:col-span-3 space-y-4">
          <Card>
            <CardHeader className="py-3.5">
              <div>
                <CardTitle>Upcoming & Overdue</CardTitle>
                <CardDescription>Next 7 days ({CRM_TODAY_DATE} → {upcomingWindowEnd})</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-4 space-y-4 text-xs">
              {/* Overdue Follow-ups */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-rose-700 uppercase tracking-wider text-[10px]">
                    Overdue Follow-ups
                  </span>
                  <StatusPill tone={overdueFollowUps.length > 0 ? 'danger' : 'success'} hideIcon>
                    {overdueFollowUps.length}
                  </StatusPill>
                </div>
                {overdueFollowUps.length === 0 ? (
                  <p className="text-[13px] text-slate-600">No overdue follow-ups in scope.</p>
                ) : (
                  overdueFollowUps.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => openEventDetails(ev)}
                      className="w-full text-left p-2.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-50 space-y-0.5"
                    >
                      <p className="font-semibold text-rose-900 truncate">{ev.title}</p>
                      {ev.customerName && (
                        <p className="text-[11px] font-medium text-rose-800 truncate">{ev.customerName}</p>
                      )}
                      <p className="text-[11px] text-rose-700">
                        Due {ev.date} • {ev.employeeName}
                      </p>
                    </button>
                  ))
                )}
              </div>

              {/* Next 7 Days */}
              <div className="space-y-2 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-600 uppercase tracking-wider text-[10px]">
                    Next 7 Days
                  </span>
                  <StatusPill tone="accent" hideIcon>
                    {next7DaysEvents.length}
                  </StatusPill>
                </div>
                {next7DaysEvents.length === 0 ? (
                  <p className="text-[13px] text-slate-600">No open events in next 7 days.</p>
                ) : (
                  <div className="space-y-2">
                    {next7DaysEvents.slice(0, 8).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => openEventDetails(ev)}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 space-y-1"
                      >
                        <div className="flex items-center gap-1.5">
                          {EVENT_TYPE_STYLES[ev.eventType].icon}
                          <span className="font-semibold text-slate-900 truncate">{ev.title}</span>
                        </div>
                        {ev.customerName && (
                          <p className="text-[12px] font-medium text-slate-700 truncate">
                            {ev.customerName}
                          </p>
                        )}
                        <p className="text-[13px] text-slate-600">
                          {ev.date} {ev.startTime} • {ev.eventType}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
        )}
      </div>

      {/* Shared Event Creation Form Drawer */}
      <ScheduleEventDrawer
        open={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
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
                      EVENT_TYPE_STYLES[selectedEvent.eventType].chipClass
                    )}
                  >
                    {EVENT_TYPE_STYLES[selectedEvent.eventType].icon}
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
                        setSelectedEventId(null);
                        navigate(`/customers/${selectedEvent.customerId}`);
                      }}
                      className="block font-semibold text-accent hover:underline text-left"
                    >
                      {selectedEvent.customerName}
                    </button>
                  ) : selectedEvent.leadId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEventId(null);
                        navigate(`/leads/${selectedEvent.leadId}`);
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

            {canEditSelectedEvent && detailMode === 'overview' && selectedEvent.status !== 'Cancelled' && (
              <div className="grid grid-cols-3 gap-2">
                {selectedEvent.status !== 'Completed' && (
                  <Button size="sm" onClick={() => setDetailMode('complete')}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Complete
                  </Button>
                )}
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
              </div>
            )}

            {detailMode === 'complete' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateScheduleEventStatus({
                    source: selectedEvent.source,
                    id: selectedEvent.id,
                    action: 'complete',
                    outcome: outcomeInput,
                    outcomeRemarks: remarksInput,
                  });
                  setSelectedEventId(null);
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
                  <Button type="submit" size="sm">
                    Save Completion
                  </Button>
                </div>
              </form>
            )}

            {detailMode === 'reschedule' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!rescheduleDate || !rescheduleReason.trim()) return;
                  updateScheduleEventStatus({
                    source: selectedEvent.source,
                    id: selectedEvent.id,
                    action: 'reschedule',
                    date: rescheduleDate,
                    startTime: rescheduleTime,
                    durationMinutes: rescheduleDuration,
                    rescheduleReason,
                  });
                  setSelectedEventId(null);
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
                  <Button type="submit" size="sm">
                    Confirm Reschedule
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
          updateScheduleEventStatus({
            source: selectedEvent.source,
            id: selectedEvent.id,
            action: 'cancel',
            cancelReason: cancelReason || 'Cancelled by user from Calendar',
          });
          setSelectedEventId(null);
        }}
        title="Cancel Scheduled Event?"
        description={`Are you sure you want to cancel "${selectedEvent?.title ?? 'this event'}"? Status will update to Cancelled across Calendar and Customer Timeline.`}
        confirmLabel="Yes, Cancel Event"
        tone="danger"
      />
    </div>
  );
};
