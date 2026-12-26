import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  AlertTriangle,
  Bell,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react-native';
import { EventDetailsSheet } from '@/components/calendar/EventDetailsSheet';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { ScheduleEventType, TaskPriority } from '@/types/erp';
import {
  annotateCalendarConflicts,
  CALENDAR_DURATION_OPTIONS,
  CALENDAR_REMINDER_OPTIONS,
  deriveCalendarStatus,
  filterCalendarActivities,
  filterSameTenantActiveEmployees,
  findTimeSlotConflict,
  getDefaultDurationForEventType,
  getOverdueFollowUps,
  getUpcomingNext7DaysEvents,
  groupCalendarEventsByDate,
  isValidCalendarTimeHHMM,
  isValidIsoDate,
  matchesCalendarEntityFilter,
  UnifiedCalendarEvent,
} from '@/utils/calendar';
import {
  addMinutesToTime,
  buildMondayFirstMonthGrid,
  formatMonthHeading,
  getTodayIsoDate,
  getWeekDatesFor,
  shiftIsoDate,
  shiftMonthIso,
  timeToMinutes,
} from '@/utils/date';

type ScreenMode = 'calendar' | 'employee';
type ViewMode = 'day' | 'week' | 'month' | 'agenda';
type ScopeMode = 'my' | 'direct_reports';
type StatusFilter = 'All' | 'Scheduled' | 'Rescheduled' | 'Completed' | 'Overdue' | 'Cancelled';

const EVENT_CATEGORIES: ScheduleEventType[] = [
  'Customer meeting',
  'Sales appointment',
  'Follow-up',
  'Call-back',
  'Field visit',
  'Task deadline',
];

const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'Scheduled',
  'Rescheduled',
  'Completed',
  'Overdue',
  'Cancelled',
];

const PRIORITIES: TaskPriority[] = ['High', 'Medium', 'Low'];
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const CalendarScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, isManager, can, accent, accentSoft } = usePermissions();
  const canCreateCalendar = can('calendar', 'create');
  const canEditCalendar = can('calendar', 'edit');
  const canCreateTasks = can('tasks', 'create');
  const canEditTasks = can('tasks', 'edit');
  const canViewTasks = can('tasks', 'view');
  const canViewVisits = can('visits', 'view');
  const canViewLeaves = can('leaves', 'view');

  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);
  const allActivities = useCrmStore((s) => s.activities);
  const allVisits = useCrmStore((s) => s.visits);
  const allTasks = useCrmStore((s) => s.tasks);
  const allLeaves = useCrmStore((s) => s.leaves);
  const allCustomers = useCrmStore((s) => s.customers);
  const allLeads = useCrmStore((s) => s.leads);
  const addActivity = useCrmStore((s) => s.addActivity);
  const createTask = useCrmStore((s) => s.createTask);
  const updateActivityStatus = useCrmStore((s) => s.updateActivityStatus);
  const rescheduleActivity = useCrmStore((s) => s.rescheduleActivity);
  const updateTask = useCrmStore((s) => s.updateTask);
  const updateTaskStatus = useCrmStore((s) => s.updateTaskStatus);
  const completeVisit = useCrmStore((s) => s.completeVisit);
  const rescheduleVisit = useCrmStore((s) => s.rescheduleVisit);
  const cancelVisit = useCrmStore((s) => s.cancelVisit);
  const addNotification = useCrmStore((s) => s.addNotification);

  const activeEmployeeIds = useMemo(
    () => employees.filter((e) => e.status === 'active').map((e) => e.id),
    [employees]
  );

  const taskActor: TaskActionActor = useMemo(
    () => ({
      user,
      directReportIds,
      tenant,
      activeEmployeeIds,
    }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );

  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);

  // Strictly scoped entity pools (never leak unscoped Customers/Leads/Employees)
  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const leads = useMemo(
    () =>
      filterByDataScope(allLeads, user, scopeOf('leads'), directReportIds).filter(
        (l) => l.status !== 'Converted'
      ),
    [allLeads, user, scopeOf, directReportIds]
  );
  const allowedCustomerIds = useMemo(
    () => new Set(customers.map((c) => c.id)),
    [customers]
  );
  const allowedLeadIds = useMemo(
    () => new Set(leads.map((l) => l.id)),
    [leads]
  );

  const calScope = scopeOf('calendar') ?? 'own';
  const canUseDirectReports =
    calScope === 'direct_reports' || calScope === 'branch' || calScope === 'company';

  // Top-level mode, view, navigation, scope & filters
  const [screenMode, setScreenMode] = useState<ScreenMode>('calendar');
  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [selectedDate, setSelectedDate] = useState(today);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(
    canUseDirectReports && isManager ? 'direct_reports' : 'my'
  );
  const effectiveScope: ScopeMode =
    scopeMode === 'direct_reports' && canUseDirectReports ? 'direct_reports' : 'my';

  const [employeeFilter, setEmployeeFilter] = useState('All');
  const [customerFilter, setCustomerFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState<'All' | ScheduleEventType>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | TaskPriority>('All');
  const [showAvailable, setShowAvailable] = useState(false);
  const [upcomingOpen, setUpcomingOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Searchable picker sheets
  const [empPickerOpen, setEmpPickerOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [custPickerOpen, setCustPickerOpen] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [entityPickerOpen, setEntityPickerOpen] = useState(false);
  const [entitySearch, setEntitySearch] = useState('');

  // Event Details sheet
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  // Schedule Event sheet state
  const [createOpen, setCreateOpen] = useState(false);
  const [eventType, setEventType] = useState<ScheduleEventType>('Customer meeting');
  const [assigneeId, setAssigneeId] = useState(user?.id ?? '');
  const [entityChoice, setEntityChoice] = useState(''); // '' = Internal / No Specific Customer
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(today);
  const [startTime, setStartTime] = useState('14:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [durationDirty, setDurationDirty] = useState(false);
  const [location, setLocation] = useState('Online Conference Room');
  const [locationDirty, setLocationDirty] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [reminderMinutes, setReminderMinutes] = useState(15);
  const [attendeesText, setAttendeesText] = useState('');
  const [notes, setNotes] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);
  const [formError, setFormError] = useState('');

  const assignableEmployees = useMemo(() => {
    if (!user) return [];
    const active = filterSameTenantActiveEmployees(employees, tenant?.id);
    if (canUseDirectReports) {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    return active.filter((e) => e.id === user.id);
  }, [employees, tenant?.id, user, canUseDirectReports, directReportIds]);

  const scopedEmployees = useMemo(() => {
    if (!user) return [];
    const active = filterSameTenantActiveEmployees(employees, tenant?.id);
    if (effectiveScope === 'my') return active.filter((e) => e.id === user.id);
    return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
  }, [employees, tenant?.id, user, effectiveScope, directReportIds]);

  const canShowEmployeeSchedule = canUseDirectReports && assignableEmployees.length > 1;
  const effectiveScreenMode: ScreenMode =
    screenMode === 'employee' && canShowEmployeeSchedule ? 'employee' : 'calendar';

  // Unified Calendar events with proper activity filtering, dynamic Overdue, Approved Leaves & Conflict detection
  const allUnifiedEvents = useMemo<UnifiedCalendarEvent[]>(() => {
    const items: UnifiedCalendarEvent[] = [];
    const linkedTaskIds = new Set<string>();

    // 1. Activities (excludes plain notes and non-Call-back call logs)
    const scopedActs = filterByDataScope(
      filterCalendarActivities(allActivities),
      user,
      scopeOf('calendar'),
      directReportIds
    );
    scopedActs.forEach((a) => {
      if (a.type === 'follow_up' && a.linkedTaskId) {
        linkedTaskIds.add(a.linkedTaskId);
      }
      const evType: ScheduleEventType =
        a.eventCategory ??
        (a.type === 'visit'
          ? 'Field visit'
          : a.type === 'follow_up'
          ? 'Follow-up'
          : a.type === 'call'
          ? 'Call-back'
          : 'Customer meeting');
      const st = a.time && /^\d{1,2}:\d{2}$/.test(a.time) ? a.time : '10:00';
      const dur = a.durationMinutes ?? (evType === 'Follow-up' || evType === 'Call-back' ? 30 : 45);
      const end = a.endTime ?? addMinutesToTime(st, dur);
      const isDeadlineLike = evType === 'Follow-up' || evType === 'Call-back';
      items.push({
        id: a.id,
        sourceId: a.id,
        source: 'activity',
        eventType: evType,
        title: a.title,
        description: a.description,
        date: a.date,
        startTime: st,
        endTime: end,
        durationMinutes: dur,
        customerId: a.customerId || undefined,
        leadId: a.leadId || undefined,
        customerName:
          a.leadName ||
          (a.customerName && a.customerName !== 'Internal / General' ? a.customerName : undefined),
        employeeId: a.employeeId,
        employeeName: a.employeeName,
        branchId: a.branchId,
        location: a.location,
        status: deriveCalendarStatus(a.status, a.date, today, isDeadlineLike),
        priority: a.priority,
        reminderMinutes: a.reminderMinutes,
        reminderSet: Boolean(a.reminderSet || (a.reminderMinutes ?? 0) > 0),
        attendees: a.attendees,
        outcome: a.outcome,
        outcomeRemarks: a.outcomeRemarks ?? a.completionNotes,
        rescheduleReason: a.rescheduleReason,
        cancelReason: a.cancelReason,
      });
    });

    // 2. Field Visits
    if (canViewVisits) {
      const scopedVisits = filterByDataScope(allVisits, user, scopeOf('visits'), directReportIds);
      scopedVisits.forEach((v) => {
        const st = v.plannedTime && /^\d{1,2}:\d{2}$/.test(v.plannedTime) ? v.plannedTime : '11:00';
        const dur = 45;
        items.push({
          id: `vcal-${v.id}`,
          sourceId: v.id,
          source: 'visit',
          eventType: 'Field visit',
          title: `Visit: ${v.purpose}`,
          description: v.instructions || v.outcome || v.remarks || '',
          date: v.plannedDate,
          startTime: st,
          endTime: addMinutesToTime(st, dur),
          durationMinutes: dur,
          customerId: v.customerId || undefined,
          leadId: v.leadId || undefined,
          customerName: v.customerName || undefined,
          employeeId: v.employeeId,
          employeeName: v.employeeName,
          branchId: v.branchId,
          location: v.customerAddress,
          status: deriveCalendarStatus(
            v.status === 'Planned' ? 'Scheduled' : v.status === 'Missed' ? 'Overdue' : v.status,
            v.plannedDate,
            today,
            v.status === 'Planned'
          ),
          reminderSet: false,
          outcome: v.outcome,
          outcomeRemarks: v.remarks,
          rescheduleReason: v.auditHistory?.find((h) => h.action === 'Rescheduled')?.details,
          cancelReason: v.cancelReason,
        });
      });
    }

    // 3. Task deadlines (deduplicate tasks already represented by a linked follow-up activity)
    if (canViewTasks) {
      const scopedTasks = filterByDataScope(allTasks, user, scopeOf('tasks'), directReportIds);
      scopedTasks.forEach((t) => {
        if (linkedTaskIds.has(t.id)) return;
        const st = t.dueTime && /^\d{1,2}:\d{2}$/.test(t.dueTime) ? t.dueTime : '17:00';
        const dur = 30;
        items.push({
          id: `tcal-${t.id}`,
          sourceId: t.id,
          source: 'task',
          eventType: 'Task deadline',
          title: t.title,
          description: t.completionRemarks || t.progressNote || t.description,
          date: t.dueDate,
          startTime: st,
          endTime: addMinutesToTime(st, dur),
          durationMinutes: dur,
          customerId: t.customerId,
          customerName: t.customerName,
          employeeId: t.assigneeId,
          employeeName: t.assigneeName,
          branchId: t.branchId,
          status: deriveCalendarStatus(t.status, t.dueDate, today, true),
          priority: t.priority,
          reminderSet: Boolean(t.reminderSet),
          outcomeRemarks: t.completionRemarks,
        });
      });
    }

    // 4. Approved Leave blocks (read-only, gated by leaves:view & data scope)
    if (canViewLeaves) {
      const scopedLeaves = filterByDataScope(
        allLeaves,
        user,
        scopeOf('leaves') ?? scopeOf('attendance'),
        directReportIds
      ).filter((lv) => lv.status === 'Approved');
      scopedLeaves.forEach((lv) => {
        let cur = lv.fromDate;
        for (let step = 0; step < 31 && cur <= lv.toDate; step += 1) {
          items.push({
            id: `lvcal-${lv.id}-${cur}`,
            sourceId: lv.id,
            source: 'leave',
            isLeave: true,
            eventType: 'On Leave',
            title: `${lv.employeeName} — On Leave`,
            description: `${lv.leaveType} (${lv.dayMode})`,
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

    return annotateCalendarConflicts(items).sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date) : timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    );
  }, [
    allActivities,
    allVisits,
    allTasks,
    allLeaves,
    user,
    scopeOf,
    directReportIds,
    canViewVisits,
    canViewTasks,
    canViewLeaves,
    today,
  ]);

  const scopeEvents = useMemo(() => {
    if (!user) return [];
    if (effectiveScope === 'my') {
      return allUnifiedEvents.filter((e) => e.employeeId === user.id);
    }
    return allUnifiedEvents.filter(
      (e) => e.employeeId === user.id || directReportIds.includes(e.employeeId)
    );
  }, [allUnifiedEvents, user, effectiveScope, directReportIds]);

  const customerFilterOptions = useMemo(() => {
    const items: Array<{ value: string; label: string; kind: 'Customer' | 'Lead' }> = [];
    customers.forEach((c) => {
      items.push({ value: `cust:${c.id}`, label: c.businessName, kind: 'Customer' });
    });
    leads.forEach((l) => {
      const label = l.companyName || l.leadName;
      items.push({ value: `lead:${l.id}`, label, kind: 'Lead' });
    });
    return items.sort((a, b) => a.label.localeCompare(b.label));
  }, [customers, leads]);

  const selectedCustomerFilterLabel = useMemo(() => {
    if (customerFilter === 'All') return 'All Customers';
    if (customerFilter === 'internal') return 'Internal / No Customer';
    return customerFilterOptions.find((o) => o.value === customerFilter)?.label ?? 'Selected';
  }, [customerFilter, customerFilterOptions]);

  const activeFilterCount =
    (employeeFilter !== 'All' ? 1 : 0) +
    (customerFilter !== 'All' ? 1 : 0) +
    (typeFilter !== 'All' ? 1 : 0) +
    (statusFilter !== 'All' ? 1 : 0) +
    (priorityFilter !== 'All' ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  const clearFilters = () => {
    setEmployeeFilter('All');
    setCustomerFilter('All');
    setTypeFilter('All');
    setStatusFilter('All');
    setPriorityFilter('All');
  };

  const filteredEvents = useMemo(() => {
    return scopeEvents.filter((ev) => {
      if (employeeFilter !== 'All' && ev.employeeId !== employeeFilter) return false;
      if (!matchesCalendarEntityFilter(ev, customerFilter)) return false;
      if (typeFilter !== 'All' && ev.eventType !== typeFilter) return false;
      if (statusFilter !== 'All' && ev.status !== statusFilter) return false;
      if (priorityFilter !== 'All' && ev.priority !== priorityFilter) return false;
      return true;
    });
  }, [scopeEvents, employeeFilter, customerFilter, typeFilter, statusFilter, priorityFilter]);

  const weekDates = useMemo(() => getWeekDatesFor(selectedDate), [selectedDate]);
  const monthGridCells = useMemo(() => buildMondayFirstMonthGrid(selectedDate), [selectedDate]);

  const overdueFollowUps = useMemo(() => getOverdueFollowUps(scopeEvents), [scopeEvents]);

  const next7DaysEvents = useMemo(
    () => getUpcomingNext7DaysEvents(scopeEvents, today),
    [scopeEvents, today]
  );

  const selectedEvent = useMemo(
    () => allUnifiedEvents.find((e) => e.id === selectedEventId) ?? null,
    [allUnifiedEvents, selectedEventId]
  );

  // Real time-range overlap warning for Schedule Event sheet (checks selected assigneeId!)
  const scheduleConflict = useMemo(() => {
    if (!createOpen || !isValidIsoDate(eventDate) || !isValidCalendarTimeHHMM(startTime)) {
      return null;
    }
    const owner = assigneeId || user?.id || '';
    return findTimeSlotConflict(allUnifiedEvents, owner, eventDate, startTime.trim(), durationMinutes);
  }, [createOpen, assigneeId, user?.id, allUnifiedEvents, eventDate, startTime, durationMinutes]);

  const openSchedule = (presetEmployeeId?: string, presetDate?: string) => {
    if (!canCreateCalendar) {
      addToast({ title: 'Permission denied', description: 'You cannot create calendar events.', tone: 'error' });
      return;
    }
    const resolvedOwner =
      presetEmployeeId && assignableEmployees.some((e) => e.id === presetEmployeeId)
        ? presetEmployeeId
        : user?.id ?? '';
    setEventType('Customer meeting');
    setAssigneeId(resolvedOwner);
    setEntityChoice(''); // Default: Internal / No Specific Customer
    setTitle('');
    setEventDate(presetDate ?? selectedDate);
    setStartTime('14:00');
    setDurationMinutes(getDefaultDurationForEventType('Customer meeting'));
    setDurationDirty(false);
    setLocation('Online Conference Room');
    setLocationDirty(false);
    setPriority('Medium');
    setReminderMinutes(15);
    setAttendeesText('');
    setNotes('');
    setFormError('');
    setCreateOpen(true);
  };

  const stepDate = (dir: -1 | 1) => {
    if (effectiveScreenMode === 'employee' || viewMode === 'day') {
      setSelectedDate((d) => shiftIsoDate(d, dir));
    } else if (viewMode === 'week') {
      setSelectedDate((d) => shiftIsoDate(d, dir * 7));
    } else {
      setSelectedDate((d) => shiftMonthIso(d, dir));
    }
  };

  const showLocationField =
    eventType === 'Customer meeting' ||
    eventType === 'Sales appointment' ||
    eventType === 'Field visit';

  const handleSaveEvent = () => {
    if (!canCreateCalendar || !user) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    if (savingEvent) return;
    if (!title.trim()) {
      setFormError('Event title is required.');
      return;
    }
    if (!isValidIsoDate(eventDate.trim())) {
      setFormError('Please select a valid date.');
      return;
    }
    if (!isValidCalendarTimeHHMM(startTime)) {
      setFormError('Enter a valid start time in 24-hour HH:MM format (00:00–23:59).');
      return;
    }
    const assignedEmp = assignableEmployees.find((e) => e.id === assigneeId);
    if (!assignedEmp) {
      setFormError('Select an authorized employee.');
      return;
    }
    if (eventType === 'Task deadline' && !canCreateTasks) {
      setFormError('You do not have permission to create task deadlines.');
      return;
    }

    setFormError('');
    setSavingEvent(true);
    try {
      const cust = entityChoice.startsWith('cust:')
        ? customers.find((c) => c.id === entityChoice.slice(5))
        : undefined;
      const lead = entityChoice.startsWith('lead:')
        ? leads.find((l) => l.id === entityChoice.slice(5))
        : undefined;
      const attendees = attendeesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const hasReminder = reminderMinutes > 0;
      const endTime = addMinutesToTime(startTime.trim(), durationMinutes);

      if (eventType === 'Task deadline') {
        const taskRes = createTask(
          {
            title: title.trim(),
            description: notes.trim() || 'Scheduled task deadline from Calendar.',
            priority,
            status: 'Pending',
            dueDate: eventDate.trim(),
            dueTime: startTime.trim(),
            assigneeType: 'employee',
            assigneeId: assignedEmp.id,
            assigneeName: assignedEmp.name,
            createdById: user.id,
            createdByName: user.name,
            branchId: assignedEmp.branchId ?? user.branchId ?? '',
            customerId: cust?.id,
            customerName: cust?.businessName ?? lead?.companyName ?? lead?.leadName,
            reminderSet: hasReminder,
          },
          taskActor
        );
        if (!taskRes.ok) {
          setFormError(taskRes.error ?? 'Unable to create task deadline.');
          return;
        }
      } else {
        addActivity({
          type:
            eventType === 'Customer meeting' || eventType === 'Sales appointment'
              ? 'meeting'
              : eventType === 'Field visit'
              ? 'visit'
              : 'follow_up',
          eventCategory: eventType,
          targetType: lead ? 'lead' : cust ? 'customer' : undefined,
          customerId: cust?.id ?? '',
          customerName: cust?.businessName ?? '',
          leadId: lead?.id,
          leadName: lead?.companyName || lead?.leadName,
          employeeId: assignedEmp.id,
          employeeName: assignedEmp.name,
          branchId: cust?.branchId ?? lead?.branchId ?? assignedEmp.branchId ?? user.branchId,
          title: title.trim(),
          description: notes.trim() || `${eventType} scheduled via mobile calendar.`,
          date: eventDate.trim(),
          time: startTime.trim(),
          endTime,
          durationMinutes,
          location: showLocationField ? location.trim() || undefined : undefined,
          priority,
          reminderMinutes,
          reminderSet: hasReminder,
          attendees: attendees.length > 0 ? attendees : undefined,
          status: eventType === 'Follow-up' || eventType === 'Call-back' ? 'Pending' : 'Scheduled',
        });
      }

      if (hasReminder) {
        addNotification({
          title: `Reminder (${reminderMinutes}m): ${title.trim()}`,
          message: `${eventType} for ${assignedEmp.name} on ${eventDate} (${startTime.trim()}–${endTime})`,
          category: eventType === 'Task deadline' || eventType === 'Follow-up' ? 'task' : 'system',
          targetRoute: '/(app)/calendar',
          requiredModule: 'calendar',
        });
      }

      setCreateOpen(false);
      addToast({
        title: eventType === 'Task deadline' ? 'Task deadline created' : 'Event scheduled',
        description: `${eventDate.trim()} ${startTime.trim()}–${endTime}`,
        tone: 'success',
      });
    } catch {
      setFormError('Failed to save event. Please try again.');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleCompleteEvent = (ev: UnifiedCalendarEvent, outcome: string, remarks: string) => {
    if (ev.source === 'task') {
      if (!canEditTasks) {
        addToast({ title: 'Permission denied', description: 'You cannot complete tasks.', tone: 'error' });
        return;
      }
      const res = updateTaskStatus(
        ev.sourceId,
        'Completed',
        remarks ? `${outcome}: ${remarks}` : outcome,
        taskActor
      );
      if (!res.ok) {
        addToast({ title: res.error ?? 'Permission denied', tone: 'error' });
        return;
      }
    } else if (!canEditCalendar) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    } else if (ev.source === 'activity') {
      const res = updateActivityStatus(ev.sourceId, 'Completed', remarks || outcome, outcome, taskActor);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Unable to complete event', tone: 'error' });
        return;
      }
    } else if (ev.source === 'visit') {
      const res = completeVisit(
        ev.sourceId,
        { outcome, remarks: remarks || outcome },
        taskActor
      );
      if (!res.ok) {
        addToast({ title: res.error ?? 'Permission denied', tone: 'error' });
        return;
      }
    }
    addToast({ title: 'Event completed', tone: 'success' });
  };

  const handleRescheduleEvent = (
    ev: UnifiedCalendarEvent,
    date: string,
    time: string,
    dur: number,
    reason: string
  ) => {
    if (!user) return;
    if (ev.source === 'task') {
      if (!canEditTasks) {
        addToast({ title: 'Permission denied', description: 'You cannot edit tasks.', tone: 'error' });
        return;
      }
      const existingTask = allTasks.find((t) => t.id === ev.sourceId);
      const nextNote = existingTask?.progressNote
        ? `${existingTask.progressNote}\nRescheduled: ${reason}`
        : `Rescheduled: ${reason}`;
      const res = updateTask(
        ev.sourceId,
        { dueDate: date, dueTime: time, progressNote: nextNote },
        taskActor
      );
      if (!res.ok) {
        addToast({ title: res.error ?? 'Permission denied', tone: 'error' });
        return;
      }
    } else if (!canEditCalendar) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    } else if (ev.source === 'activity') {
      const res = rescheduleActivity(ev.sourceId, date, time, reason, dur, taskActor);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Unable to reschedule event', tone: 'error' });
        return;
      }
    } else if (ev.source === 'visit') {
      const res = rescheduleVisit(ev.sourceId, date, time, taskActor, reason);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Permission denied', tone: 'error' });
        return;
      }
    }
    addToast({ title: 'Event rescheduled', description: `${date} ${time}`, tone: 'success' });
  };

  const handleCancelEvent = (ev: UnifiedCalendarEvent, reason: string) => {
    if (!canEditCalendar) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    if (ev.status === 'Cancelled' || ev.status === 'Completed') return;
    if (ev.source === 'activity') {
      const res = updateActivityStatus(ev.sourceId, 'Cancelled', reason, undefined, taskActor);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Unable to cancel event', tone: 'error' });
        return;
      }
    } else if (ev.source === 'visit') {
      const res = cancelVisit(ev.sourceId, reason, taskActor);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Permission denied', tone: 'error' });
        return;
      }
    }
    addToast({ title: 'Event cancelled', tone: 'warning' });
  };

  const renderEventCard = (ev: UnifiedCalendarEvent, compact = false) => (
    <Pressable
      key={ev.id}
      onPress={() => {
        if (ev.isLeave) {
          router.push('/(app)/leaves');
          return;
        }
        setSelectedEventId(ev.id);
      }}
      style={[
        styles.eventCard,
        compact && styles.eventCardCompact,
        ev.isLeave && styles.leaveCard,
        ev.hasConflict && styles.conflictCard,
        (ev.status === 'Completed' || ev.status === 'Cancelled') && { opacity: 0.72 },
      ]}
    >
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.eventTime, { color: ev.isLeave ? COLORS.dangerFg : accent }]}>
            {ev.date} • {ev.startTime}–{ev.endTime} • {ev.eventType}
          </Text>
          <Text
            style={[
              styles.eventTitle,
              ev.status === 'Cancelled' && { textDecorationLine: 'line-through' },
            ]}
          >
            {ev.title}
          </Text>
          <Text style={styles.eventMeta}>
            {ev.customerName ? `${ev.customerName} • ` : ''}
            {ev.employeeName}
            {ev.location ? ` • ${ev.location}` : ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <StatusPill label={ev.status} tone={ev.isLeave ? 'warning' : mapStatusToTone(ev.status)} />
          {ev.priority ? (
            <StatusPill
              label={ev.priority}
              tone={ev.priority === 'High' ? 'danger' : ev.priority === 'Medium' ? 'warning' : 'neutral'}
              hideDot
            />
          ) : null}
          {ev.hasConflict ? <StatusPill label="Conflict" tone="danger" hideDot /> : null}
        </View>
      </View>
      {!compact && ev.reminderSet && ev.status !== 'Completed' && ev.status !== 'Cancelled' ? (
        <View style={styles.remRow}>
          <Bell size={11} color={COLORS.warningFg} />
          <Text style={styles.remText}>
            Reminder{ev.reminderMinutes ? ` (${ev.reminderMinutes}m)` : ''}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );

  // Employee Schedule buckets for `selectedDate`
  const employeeBuckets = useMemo(() => {
    const visibleEmps = scopedEmployees.filter(
      (e) => employeeFilter === 'All' || e.id === employeeFilter
    );
    return visibleEmps.map((emp) => {
      const empDayEvents = filteredEvents
        .filter((ev) => ev.employeeId === emp.id && ev.date === selectedDate)
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
      return {
        emp,
        events: empDayEvents,
        planned: empDayEvents.filter((ev) => ev.status !== 'Cancelled' && !ev.isLeave).length,
        completed: empDayEvents.filter((ev) => ev.status === 'Completed').length,
        conflicts: empDayEvents.filter((ev) => ev.hasConflict).length,
      };
    });
  }, [scopedEmployees, employeeFilter, filteredEvents, selectedDate]);

  const scheduledBuckets = employeeBuckets.filter((b) => b.events.length > 0);
  const availableBuckets = employeeBuckets.filter((b) => b.events.length === 0);

  const selectedEmployeeLabel =
    employeeFilter === 'All'
      ? 'All Employees'
      : scopedEmployees.find((e) => e.id === employeeFilter)?.name ?? 'Employee';

  const agendaGroupedByDate = useMemo(
    () => groupCalendarEventsByDate(filteredEvents),
    [filteredEvents]
  );

  const agendaOrMonthFiltered = useMemo(() => {
    if (viewMode === 'day') return filteredEvents.filter((e) => e.date === selectedDate);
    if (viewMode === 'month') {
      const prefix = selectedDate.slice(0, 7);
      return filteredEvents.filter((e) => e.date.startsWith(prefix));
    }
    return filteredEvents;
  }, [filteredEvents, viewMode, selectedDate]);

  return (
    <View style={styles.root}>
      <AppHeader
        title={isManager ? 'Team Calendar' : 'Calendar'}
        subtitle={`${filteredEvents.length} events • ${effectiveScreenMode === 'employee' ? 'WORK PLAN' : viewMode.toUpperCase()}`}
        showBack
        rightAction={
          canCreateCalendar ? (
            <Button
              label="Schedule"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={() => openSchedule(user?.id, selectedDate)}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Top-level Mode Tabs (Managers with direct reports only) */}
        {canShowEmployeeSchedule ? (
          <View style={styles.modeRow}>
            {([
              ['calendar', 'Calendar Views'],
              ['employee', 'Employee Schedule'],
            ] as const).map(([key, label]) => {
              const active = effectiveScreenMode === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setScreenMode(key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[styles.modeBtn, active && { backgroundColor: accent }]}
                >
                  <Text style={[styles.modeText, active && { color: COLORS.white }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* Date Navigation: Prev / Today / Next + DatePickerField */}
        <Card style={{ gap: 10, padding: SPACING.md }}>
          <View style={styles.navRow}>
            <Pressable onPress={() => stepDate(-1)} style={styles.stepBtn} accessibilityLabel="Previous">
              <ChevronLeft size={18} color={COLORS.textPrimary} />
            </Pressable>
            <Button
              label="Today"
              size="sm"
              variant="outline"
              onPress={() => setSelectedDate(today)}
            />
            <Pressable onPress={() => stepDate(1)} style={styles.stepBtn} accessibilityLabel="Next">
              <ChevronRight size={18} color={COLORS.textPrimary} />
            </Pressable>
            <DatePickerField
              value={selectedDate}
              onChange={setSelectedDate}
              allowClear={false}
              accentColor={accent}
              timeZone={tenant?.timezone}
              containerStyle={{ flex: 1, minWidth: 128 }}
              accessibilityLabel="Select calendar date"
            />
          </View>

          {effectiveScreenMode === 'calendar' ? (
            <View style={styles.subModeRow}>
              {(['day', 'week', 'month', 'agenda'] as ViewMode[]).map((m) => {
                const active = viewMode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setViewMode(m)}
                    style={[styles.subModeBtn, active && { backgroundColor: accentSoft, borderColor: accent }]}
                  >
                    <Text style={[styles.subModeText, active && { color: accent, fontWeight: '700' }]}>
                      {m.charAt(0).toUpperCase() + m.slice(1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Always-visible compact primary row: Scope (managers) + Filters toggle + Clear */}
          <View style={styles.scopeRow}>
            {canUseDirectReports ? (
              <>
                {([
                  ['my', 'My Schedule'],
                  ['direct_reports', 'My Direct Reports'],
                ] as const).map(([key, label]) => {
                  const active = effectiveScope === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => {
                        setScopeMode(key);
                        setEmployeeFilter('All');
                      }}
                      style={[styles.smallChip, active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
                    >
                      <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{label}</Text>
                    </Pressable>
                  );
                })}
              </>
            ) : null}
            <Pressable
              onPress={() => setFiltersOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={
                activeFilterCount > 0
                  ? `Toggle filters (${activeFilterCount} active)`
                  : 'Toggle filters'
              }
              style={[
                styles.smallChip,
                styles.filterToggleChip,
                (filtersOpen || activeFilterCount > 0) && {
                  backgroundColor: accentSoft,
                  borderColor: accent,
                },
              ]}
            >
              <SlidersHorizontal
                size={12}
                color={filtersOpen || activeFilterCount > 0 ? accent : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.smallChipText,
                  (filtersOpen || activeFilterCount > 0) && { color: accent, fontWeight: '700' },
                ]}
              >
                {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
              </Text>
              {filtersOpen ? (
                <ChevronUp size={12} color={accent} />
              ) : (
                <ChevronDown
                  size={12}
                  color={activeFilterCount > 0 ? accent : COLORS.textSecondary}
                />
              )}
            </Pressable>
            {hasActiveFilters ? (
              <Pressable
                onPress={clearFilters}
                accessibilityRole="button"
                accessibilityLabel="Clear all calendar filters"
                style={[
                  styles.smallChip,
                  styles.filterToggleChip,
                  { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder },
                ]}
              >
                <X size={12} color={COLORS.dangerFg} />
                <Text style={[styles.smallChipText, { color: COLORS.dangerFg }]}>Clear Filters</Text>
              </Pressable>
            ) : null}
          </View>

          {/* Expandable Filters Panel */}
          {filtersOpen ? (
            <View style={styles.filtersPanel}>
              <Text style={styles.filterMiniLabel}>Employee & Customer</Text>
              <View style={styles.pickerRow}>
                {canUseDirectReports && scopedEmployees.length > 1 ? (
                  <Pressable onPress={() => { setEmpSearch(''); setEmpPickerOpen(true); }} style={styles.pickerBtn}>
                    <Users size={13} color={COLORS.textMuted} />
                    <Text numberOfLines={1} style={styles.pickerText}>{selectedEmployeeLabel}</Text>
                    <ChevronDown size={13} color={COLORS.textMuted} />
                  </Pressable>
                ) : (
                  <View style={[styles.pickerBtn, styles.pickerBtnDisabled]}>
                    <Users size={13} color={COLORS.textMuted} />
                    <Text numberOfLines={1} style={[styles.pickerText, { color: COLORS.textSecondary }]}>
                      {user?.name ?? 'My Schedule'}
                    </Text>
                  </View>
                )}
                <Pressable onPress={() => { setCustSearch(''); setCustPickerOpen(true); }} style={styles.pickerBtn}>
                  <Search size={13} color={COLORS.textMuted} />
                  <Text numberOfLines={1} style={styles.pickerText}>
                    {selectedCustomerFilterLabel}
                  </Text>
                  <ChevronDown size={13} color={COLORS.textMuted} />
                </Pressable>
              </View>

              <Text style={styles.filterMiniLabel}>Event Type</Text>
              <View style={styles.chips}>
                {(['All', ...EVENT_CATEGORIES] as const).map((t) => {
                  const active = typeFilter === t;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => setTypeFilter(t)}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{t}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.filterMiniLabel}>Status</Text>
              <View style={styles.chips}>
                {STATUS_FILTERS.map((st) => {
                  const active = statusFilter === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setStatusFilter(st)}
                      style={[styles.smallChip, active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
                    >
                      <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{st}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.filterMiniLabel}>Priority</Text>
              <View style={styles.chips}>
                <Pressable
                  onPress={() => setPriorityFilter('All')}
                  style={[
                    styles.smallChip,
                    priorityFilter === 'All' && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text style={[styles.smallChipText, priorityFilter === 'All' && { color: COLORS.white }]}>
                    All Priorities
                  </Text>
                </Pressable>
                {PRIORITIES.map((p) => {
                  const active = priorityFilter === p;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => setPriorityFilter(active ? 'All' : p)}
                      style={[styles.smallChip, active && { backgroundColor: COLORS.warningFg, borderColor: COLORS.warningFg }]}
                    >
                      <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{p}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </Card>

        {/* EMPLOYEE SCHEDULE MODE */}
        {effectiveScreenMode === 'employee' ? (
          <Card style={{ gap: 12 }}>
            <CardHeader
              title={`Daily Work Plan — ${selectedDate}`}
              subtitle={`${scheduledBuckets.length} scheduled • ${availableBuckets.length} available`}
            />
            {scheduledBuckets.length === 0 ? (
              <EmptyState
                icon={<CalendarIcon size={22} color={COLORS.textMuted} />}
                title="No events scheduled on this date"
                description="All authorized employees are available."
              />
            ) : (
              scheduledBuckets.map(({ emp, events, planned, completed, conflicts }) => (
                <View key={emp.id} style={styles.empBucket}>
                  <View style={styles.empHead}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.empName}>{emp.name}</Text>
                      <Text style={styles.empStats}>
                        {planned} Planned • {completed} Completed
                        {conflicts > 0 ? ` • ${conflicts} Conflict` : ''}
                      </Text>
                    </View>
                    {canCreateCalendar ? (
                      <Button
                        label="Add Day Event"
                        size="sm"
                        variant="outline"
                        icon={<Plus size={12} color={COLORS.textPrimary} />}
                        onPress={() => openSchedule(emp.id, selectedDate)}
                      />
                    ) : null}
                  </View>
                  <View style={{ gap: 8, marginTop: 8 }}>
                    {events.map((ev) => renderEventCard(ev, true))}
                  </View>
                </View>
              ))
            )}

            {availableBuckets.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Pressable
                  onPress={() => setShowAvailable((v) => !v)}
                  style={styles.availToggle}
                >
                  <Text style={styles.availToggleText}>
                    {showAvailable ? 'Hide Available' : `Show Available (${availableBuckets.length})`}
                  </Text>
                  {showAvailable ? (
                    <ChevronUp size={16} color={COLORS.textSecondary} />
                  ) : (
                    <ChevronDown size={16} color={COLORS.textSecondary} />
                  )}
                </Pressable>
                {showAvailable
                  ? availableBuckets.map(({ emp }) => (
                      <View key={emp.id} style={styles.availRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.empName}>{emp.name}</Text>
                          <Text style={styles.empStats}>{emp.roleLabel} • Available</Text>
                        </View>
                        {canCreateCalendar ? (
                          <Button
                            label="Add Day Event"
                            size="sm"
                            variant="outline"
                            onPress={() => openSchedule(emp.id, selectedDate)}
                          />
                        ) : null}
                      </View>
                    ))
                  : null}
              </View>
            ) : null}
          </Card>
        ) : (
          <>
            {/* Collapsible Upcoming & Overdue Summary */}
            <Card style={{ padding: SPACING.md }}>
              <Pressable
                onPress={() => setUpcomingOpen((v) => !v)}
                style={styles.summaryHeader}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryTitle}>Upcoming & Overdue</Text>
                  <Text style={styles.summarySub}>
                    {overdueFollowUps.length} overdue follow-ups • {next7DaysEvents.length} next 7 days
                  </Text>
                </View>
                {upcomingOpen ? (
                  <ChevronUp size={18} color={COLORS.textMuted} />
                ) : (
                  <ChevronDown size={18} color={COLORS.textMuted} />
                )}
              </Pressable>
              {upcomingOpen ? (
                <View style={{ gap: 10, marginTop: 10 }}>
                  <Text style={styles.sectionMini}>Overdue Follow-ups ({overdueFollowUps.length})</Text>
                  {overdueFollowUps.length === 0 ? (
                    <Text style={styles.mutedText}>No overdue follow-ups in scope.</Text>
                  ) : (
                    overdueFollowUps.map((ev) => renderEventCard(ev, true))
                  )}
                  <Text style={[styles.sectionMini, { marginTop: 6 }]}>
                    Next 7 Days ({next7DaysEvents.length})
                  </Text>
                  {next7DaysEvents.length === 0 ? (
                    <Text style={styles.mutedText}>No upcoming open events.</Text>
                  ) : (
                    <>
                      {next7DaysEvents.slice(0, 8).map((ev) => renderEventCard(ev, true))}
                      {next7DaysEvents.length > 8 ? (
                        <Text style={styles.mutedText}>
                          +{next7DaysEvents.length - 8} more upcoming events in the next 7 days
                        </Text>
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
            </Card>

            {/* MONTH GRID VIEW */}
            {viewMode === 'month' ? (
              <Card style={{ padding: SPACING.md, gap: 8 }}>
                <Text style={styles.gridTitle}>{formatMonthHeading(selectedDate)}</Text>
                <View style={styles.weekdayRow}>
                  {WEEKDAY_SHORT.map((wd) => (
                    <Text key={wd} style={styles.weekdayLabel}>{wd}</Text>
                  ))}
                </View>
                <View style={styles.monthGrid}>
                  {monthGridCells.map((iso, idx) => {
                    if (!iso) return <View key={`pad-${idx}`} style={styles.monthCell} />;
                    const dayEvs = filteredEvents.filter((e) => e.date === iso);
                    const hasConf = dayEvs.some((e) => e.hasConflict);
                    const isTodayCell = iso === today;
                    const isSel = iso === selectedDate;
                    return (
                      <Pressable
                        key={iso}
                        onPress={() => {
                          setSelectedDate(iso);
                          setViewMode('day');
                        }}
                        style={[
                          styles.monthCell,
                          styles.monthDayBox,
                          isTodayCell && { borderColor: accent, borderWidth: 1.5 },
                          isSel && { backgroundColor: accentSoft },
                        ]}
                      >
                        <Text style={[styles.monthDayNum, isTodayCell && { color: accent, fontWeight: '800' }]}>
                          {Number(iso.slice(8, 10))}
                        </Text>
                        {dayEvs.length > 0 ? (
                          <View style={styles.dotRow}>
                            <View style={[styles.countDot, { backgroundColor: hasConf ? COLORS.danger : accent }]}>
                              <Text style={styles.countDotText}>{dayEvs.length}</Text>
                            </View>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </Card>
            ) : viewMode === 'week' ? (
              /* GROUPED MON–SUN WEEK VIEW */
              <View style={{ gap: 10 }}>
                {weekDates.map((d, i) => {
                  const dayEvs = filteredEvents.filter((e) => e.date === d);
                  const isTodayDay = d === today;
                  return (
                    <Card key={d} style={{ padding: SPACING.md, gap: 8 }}>
                      <Pressable
                        onPress={() => {
                          setSelectedDate(d);
                          setViewMode('day');
                        }}
                        style={styles.weekDayHead}
                      >
                        <Text style={[styles.weekDayTitle, isTodayDay && { color: accent }]}>
                          {WEEKDAY_SHORT[i]} • {d}
                        </Text>
                        <StatusPill
                          label={`${dayEvs.length}`}
                          tone={isTodayDay ? 'accent' : dayEvs.length > 0 ? 'info' : 'neutral'}
                          hideDot
                        />
                      </Pressable>
                      {dayEvs.length === 0 ? (
                        <Text style={styles.mutedText}>No events</Text>
                      ) : (
                        dayEvs.map((ev) => renderEventCard(ev, true))
                      )}
                    </Card>
                  );
                })}
              </View>
            ) : viewMode === 'agenda' ? (
              agendaGroupedByDate.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={<CalendarIcon size={24} color={COLORS.textMuted} />}
                    title="No scheduled events"
                    description="Adjust filters or schedule a meeting, follow-up, or appointment."
                  />
                </Card>
              ) : (
                <View style={{ gap: 12 }}>
                  {agendaGroupedByDate.map((group) => (
                    <View key={group.date} style={{ gap: 8 }}>
                      <View style={styles.weekDayHead}>
                        <Text style={[styles.sectionMini, group.date === today && { color: accent }]}>
                          {group.date === today ? `Today • ${group.date}` : group.date}
                        </Text>
                        <StatusPill
                          label={`${group.events.length}`}
                          tone={group.date === today ? 'accent' : 'info'}
                          hideDot
                        />
                      </View>
                      {group.events.map((ev) => renderEventCard(ev))}
                    </View>
                  ))}
                </View>
              )
            ) : agendaOrMonthFiltered.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<CalendarIcon size={24} color={COLORS.textMuted} />}
                  title="No scheduled events"
                  description="Adjust filters or schedule a meeting, follow-up, or appointment."
                />
              </Card>
            ) : (
              <View style={{ gap: 10 }}>
                {agendaOrMonthFiltered.map((ev) => renderEventCard(ev))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Searchable Employee Filter Sheet */}
      <BottomSheet visible={empPickerOpen} title="Filter by Employee" onClose={() => setEmpPickerOpen(false)}>
        <Input
          placeholder="Search employee..."
          value={empSearch}
          onChangeText={setEmpSearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <View style={{ gap: 6, marginTop: 12 }}>
          <Pressable
            onPress={() => { setEmployeeFilter('All'); setEmpPickerOpen(false); }}
            style={[styles.listOption, employeeFilter === 'All' && { backgroundColor: accentSoft }]}
          >
            <Text style={styles.listOptionText}>All Employees</Text>
          </Pressable>
          {scopedEmployees
            .filter((e) => !empSearch.trim() || e.name.toLowerCase().includes(empSearch.trim().toLowerCase()))
            .map((emp) => (
              <Pressable
                key={emp.id}
                onPress={() => { setEmployeeFilter(emp.id); setEmpPickerOpen(false); }}
                style={[styles.listOption, employeeFilter === emp.id && { backgroundColor: accentSoft }]}
              >
                <Text style={styles.listOptionText}>{emp.name}</Text>
                <Text style={styles.listOptionSub}>{emp.roleLabel}</Text>
              </Pressable>
            ))}
        </View>
      </BottomSheet>

      {/* Searchable Customer / Lead Filter Sheet */}
      <BottomSheet visible={custPickerOpen} title="Filter by Customer / Lead" onClose={() => setCustPickerOpen(false)}>
        <Input
          placeholder="Search customer or lead..."
          value={custSearch}
          onChangeText={setCustSearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <View style={{ gap: 6, marginTop: 12 }}>
          <Pressable
            onPress={() => { setCustomerFilter('All'); setCustPickerOpen(false); }}
            style={[styles.listOption, customerFilter === 'All' && { backgroundColor: accentSoft }]}
          >
            <Text style={styles.listOptionText}>All Customers</Text>
          </Pressable>
          <Pressable
            onPress={() => { setCustomerFilter('internal'); setCustPickerOpen(false); }}
            style={[styles.listOption, customerFilter === 'internal' && { backgroundColor: accentSoft }]}
          >
            <Text style={styles.listOptionText}>Internal / No Specific Customer</Text>
          </Pressable>
          {customerFilterOptions
            .filter((o) => !custSearch.trim() || o.label.toLowerCase().includes(custSearch.trim().toLowerCase()))
            .map((o) => (
              <Pressable
                key={o.value}
                onPress={() => { setCustomerFilter(o.value); setCustPickerOpen(false); }}
                style={[styles.listOption, customerFilter === o.value && { backgroundColor: accentSoft }]}
              >
                <Text style={styles.listOptionText}>{o.label}</Text>
                <Text style={styles.listOptionSub}>{o.kind}</Text>
              </Pressable>
            ))}
        </View>
      </BottomSheet>

      {/* Event Details & Action Sheet */}
      <EventDetailsSheet
        event={selectedEvent}
        allEvents={allUnifiedEvents}
        onClose={() => setSelectedEventId(null)}
        canEdit={canEditCalendar}
        canEditTasks={canEditTasks}
        allowedCustomerIds={allowedCustomerIds}
        allowedLeadIds={allowedLeadIds}
        timeZone={tenant?.timezone}
        accent={accent}
        onComplete={handleCompleteEvent}
        onReschedule={handleRescheduleEvent}
        onCancel={handleCancelEvent}
      />

      {/* Schedule Event Sheet */}
      <BottomSheet
        visible={createOpen}
        title="Schedule Event"
        onClose={() => {
          if (savingEvent) return;
          setCreateOpen(false);
        }}
      >
        {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
        {scheduleConflict ? (
          <View style={styles.warnBox}>
            <AlertTriangle size={14} color={COLORS.warningFg} />
            <Text style={styles.warnText}>
              Overlap warning: "{scheduleConflict.title}" ({scheduleConflict.startTime}–{scheduleConflict.endTime})
            </Text>
          </View>
        ) : null}

        <Text style={styles.label}>Event Type</Text>
        <View style={styles.chips}>
          {EVENT_CATEGORIES.filter((cat) => cat !== 'Task deadline' || canCreateTasks).map((cat) => (
            <Pressable
              key={cat}
              onPress={() => {
                setEventType(cat);
                if (!locationDirty) {
                  setLocation(cat === 'Field visit' ? 'Customer Site' : 'Online Conference Room');
                }
                if (!durationDirty) {
                  setDurationMinutes(getDefaultDurationForEventType(cat));
                }
              }}
              style={[styles.chip, eventType === cat && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, eventType === cat && { color: COLORS.white }]}>{cat}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Assigned Employee</Text>
        {canUseDirectReports && assignableEmployees.length > 1 ? (
          <View style={styles.chips}>
            {assignableEmployees.map((emp) => (
              <Pressable
                key={emp.id}
                onPress={() => setAssigneeId(emp.id)}
                style={[styles.smallChip, assigneeId === emp.id && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.smallChipText, assigneeId === emp.id && { color: COLORS.white }]}>
                  {emp.name}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={[styles.pickerBtn, styles.pickerBtnDisabled]}>
            <Users size={13} color={COLORS.textMuted} />
            <Text style={[styles.pickerText, { color: COLORS.textSecondary }]}>
              {assignableEmployees.find((e) => e.id === assigneeId)?.name ??
                user?.name ??
                'Unassigned'}
            </Text>
          </View>
        )}

        <Input
          label="Event Title *"
          value={title}
          onChangeText={(v) => { setTitle(v); if (formError) setFormError(''); }}
          placeholder={`e.g. ${eventType} — Catalog alignment`}
          containerStyle={{ marginTop: 12 }}
        />

        <Text style={styles.label}>Date *</Text>
        <DatePickerField
          value={eventDate}
          onChange={setEventDate}
          allowClear={false}
          accentColor={accent}
          timeZone={tenant?.timezone}
          accessibilityLabel="Event date"
        />

        <Input
          label="Start Time (HH:MM) *"
          value={startTime}
          onChangeText={(v) => {
            setStartTime(v);
            if (formError) setFormError('');
          }}
          placeholder="14:00"
          containerStyle={{ marginTop: 12 }}
        />

        <Text style={styles.label}>Duration</Text>
        <View style={styles.chips}>
          {CALENDAR_DURATION_OPTIONS.map((mins) => (
            <Pressable
              key={mins}
              onPress={() => {
                setDurationMinutes(mins);
                setDurationDirty(true);
              }}
              style={[styles.smallChip, durationMinutes === mins && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.smallChipText, durationMinutes === mins && { color: COLORS.white }]}>
                {mins === 120 ? '2 hours' : `${mins} min`}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.endPreview}>
          Ends at{' '}
          {isValidCalendarTimeHHMM(startTime)
            ? addMinutesToTime(startTime.trim(), durationMinutes)
            : '--:--'}
        </Text>

        <Text style={styles.label}>Customer / Lead (optional)</Text>
        <Pressable
          onPress={() => {
            setEntitySearch('');
            setEntityPickerOpen(true);
          }}
          style={styles.pickerBtn}
        >
          <Search size={14} color={COLORS.textMuted} />
          <Text numberOfLines={1} style={styles.pickerText}>
            {!entityChoice
              ? 'Internal / No Specific Customer'
              : entityChoice.startsWith('cust:')
              ? customers.find((c) => c.id === entityChoice.slice(5))?.businessName ?? 'Selected Customer'
              : (() => {
                  const l = leads.find((x) => x.id === entityChoice.slice(5));
                  return l ? `Lead: ${l.companyName || l.leadName}` : 'Selected Lead';
                })()}
          </Text>
          <ChevronDown size={14} color={COLORS.textMuted} />
        </Pressable>

        {showLocationField ? (
          <Input
            label="Location / Venue"
            value={location}
            onChangeText={(val) => {
              setLocation(val);
              setLocationDirty(true);
            }}
            placeholder="Online Conference Room / Customer Site"
            containerStyle={{ marginTop: 12 }}
          />
        ) : null}

        <Text style={styles.label}>Reminder</Text>
        <View style={styles.chips}>
          {CALENDAR_REMINDER_OPTIONS.map((mins) => (
            <Pressable
              key={mins}
              onPress={() => setReminderMinutes(mins)}
              style={[styles.smallChip, reminderMinutes === mins && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.smallChipText, reminderMinutes === mins && { color: COLORS.white }]}>
                {mins === 0 ? 'No reminder' : `${mins} min`}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Priority</Text>
        <View style={styles.chips}>
          {PRIORITIES.map((p) => (
            <Pressable
              key={p}
              onPress={() => setPriority(p)}
              style={[styles.smallChip, priority === p && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.smallChipText, priority === p && { color: COLORS.white }]}>{p}</Text>
            </Pressable>
          ))}
        </View>

        <Input
          label="Attendees (comma-separated)"
          value={attendeesText}
          onChangeText={setAttendeesText}
          placeholder="e.g. Rajesh, Vikram"
          containerStyle={{ marginTop: 12 }}
        />
        <Input
          label="Notes"
          value={notes}
          onChangeText={setNotes}
          multiline
          placeholder="Agenda points or prep notes..."
          containerStyle={{ marginTop: 12 }}
        />

        <Button
          label={savingEvent ? 'Saving…' : `Save ${eventType}`}
          fullWidth
          disabled={savingEvent}
          accentColor={accent}
          style={{ marginTop: 18 }}
          onPress={handleSaveEvent}
        />
      </BottomSheet>

      {/* Searchable Customer / Lead Picker for Schedule Event Form */}
      <BottomSheet
        visible={entityPickerOpen}
        title="Select Customer or Lead"
        onClose={() => setEntityPickerOpen(false)}
      >
        <Input
          placeholder="Search customer or lead..."
          value={entitySearch}
          onChangeText={setEntitySearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <View style={{ gap: 6, marginTop: 12 }}>
          <Pressable
            onPress={() => {
              setEntityChoice('');
              setEntityPickerOpen(false);
            }}
            style={[styles.listOption, entityChoice === '' && { backgroundColor: accentSoft }]}
          >
            <Text style={styles.listOptionText}>Internal / No Specific Customer</Text>
          </Pressable>
          {customers
            .filter(
              (c) =>
                !entitySearch.trim() ||
                c.businessName.toLowerCase().includes(entitySearch.trim().toLowerCase()) ||
                c.contactPerson.toLowerCase().includes(entitySearch.trim().toLowerCase())
            )
            .map((c) => {
              const val = `cust:${c.id}`;
              return (
                <Pressable
                  key={val}
                  onPress={() => {
                    setEntityChoice(val);
                    setEntityPickerOpen(false);
                  }}
                  style={[styles.listOption, entityChoice === val && { backgroundColor: accentSoft }]}
                >
                  <Text style={styles.listOptionText}>{c.businessName}</Text>
                  <Text style={styles.listOptionSub}>Customer • {c.contactPerson}</Text>
                </Pressable>
              );
            })}
          {leads
            .filter((l) => {
              const q = entitySearch.trim().toLowerCase();
              return (
                !q ||
                l.leadName.toLowerCase().includes(q) ||
                (l.companyName ?? '').toLowerCase().includes(q)
              );
            })
            .map((l) => {
              const val = `lead:${l.id}`;
              return (
                <Pressable
                  key={val}
                  onPress={() => {
                    setEntityChoice(val);
                    setEntityPickerOpen(false);
                  }}
                  style={[styles.listOption, entityChoice === val && { backgroundColor: accentSoft }]}
                >
                  <Text style={styles.listOptionText}>{l.companyName || l.leadName}</Text>
                  <Text style={styles.listOptionSub}>Lead • {l.leadName}</Text>
                </Pressable>
              );
            })}
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 36 },
  modeRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: RADIUS.lg,
    padding: 4,
    gap: 4,
  },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: RADIUS.md, alignItems: 'center' },
  modeText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  subModeRow: { flexDirection: 'row', gap: 6 },
  subModeBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
  },
  subModeText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  scopeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pickerRow: { flexDirection: 'row', gap: 8 },
  pickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
    minWidth: 0,
  },
  pickerText: { flex: 1, fontSize: 11, fontWeight: '600', color: COLORS.textPrimary },
  pickerBtnDisabled: { opacity: 0.72 },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  summaryTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  summarySub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  sectionMini: { fontSize: 11, fontWeight: '700', color: COLORS.textHeading, textTransform: 'uppercase' },
  mutedText: { fontSize: FONT_SIZE.xs, color: COLORS.textMuted },
  gridTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  weekdayRow: { flexDirection: 'row' },
  weekdayLabel: { flex: 1, textAlign: 'center', fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  monthCell: { width: '14.2857%', padding: 2, minHeight: 52 },
  monthDayBox: {
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  monthDayNum: { fontSize: 11, fontWeight: '600', color: COLORS.textPrimary },
  dotRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 2 },
  countDot: {
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.full,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countDotText: { fontSize: 9, fontWeight: '800', color: COLORS.white },
  weekDayHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekDayTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  eventCard: {
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  eventCardCompact: { padding: SPACING.sm + 2, borderRadius: RADIUS.md },
  leaveCard: { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder },
  conflictCard: { borderColor: COLORS.danger, borderWidth: 1.5 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  eventTime: { fontSize: 11, fontWeight: '700' },
  eventTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  eventMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  remRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  remText: { fontSize: 10, fontWeight: '600', color: COLORS.warningFg },
  empBucket: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceSubtle,
  },
  empHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  empName: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  empStats: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  availToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  availToggleText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  availRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  listOption: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  listOptionText: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textPrimary },
  listOptionSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
  endPreview: { fontSize: 11, color: COLORS.textMuted, marginTop: 6, fontWeight: '600' },
  errorText: {
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 8,
    borderRadius: RADIUS.md,
    fontSize: FONT_SIZE.xs,
    marginBottom: 8,
  },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    marginBottom: 8,
  },
  warnText: { fontSize: 11, fontWeight: '700', color: COLORS.warningFg, flex: 1 },
  filterToggleChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  filtersPanel: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  filterMiniLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
});
