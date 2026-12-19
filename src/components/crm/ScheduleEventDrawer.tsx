import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { ScheduleEventType, TaskPriority } from '@/types/erp';
import { CRM_TODAY_DATE, addMinutesToTime } from '@/data/crmOpsData';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';

export const SCHEDULABLE_EVENT_TYPES: ScheduleEventType[] = [
  'Customer meeting',
  'Sales appointment',
  'Follow-up',
  'Call-back',
  'Field visit',
  'Task deadline',
];

interface ScheduleEventDrawerProps {
  open: boolean;
  onClose: () => void;
  defaultEventType?: ScheduleEventType;
  defaultCustomerId?: string;
  lockCustomer?: boolean;
  defaultEmployeeId?: string;
  defaultDate?: string;
}

export const ScheduleEventDrawer: React.FC<ScheduleEventDrawerProps> = ({
  open,
  onClose,
  defaultEventType = 'Customer meeting',
  defaultCustomerId = '',
  lockCustomer = false,
  defaultEmployeeId,
  defaultDate = CRM_TODAY_DATE,
}) => {
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const leads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const createScheduleEvent = useAppStore((s) => s.createScheduleEvent);

  const { user, can, scopeOf, directReportIds } = usePermissions();

  const [eventType, setEventType] = useState<ScheduleEventType>(defaultEventType);
  const [title, setTitle] = useState('');
  const [selectedEntity, setSelectedEntity] = useState(
    defaultCustomerId ? `cust:${defaultCustomerId}` : ''
  );
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [startTime, setStartTime] = useState('14:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [location, setLocation] = useState('Online Conference Room');
  const [notes, setNotes] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(15);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [attendeesInput, setAttendeesInput] = useState('');

  const calScope = scopeOf('calendar');

  const assignableEmployees = useMemo(() => {
    if (!user) return [];
    const active = employees.filter((e) => e.status === 'active');
    if (user.roleCategory === 'company_super_admin' || calScope === 'company') {
      return active;
    }
    if (calScope === 'branch' && user.branchId) {
      return active.filter((e) => e.branchId === user.branchId);
    }
    if (calScope === 'direct_reports') {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    return active.filter((e) => e.id === user.id);
  }, [employees, user, calScope, directReportIds]);

  const availableTypes = useMemo(() => {
    return SCHEDULABLE_EVENT_TYPES.filter((t) => {
      if (t === 'Task deadline') return can('tasks', 'create') || can('calendar', 'create');
      return true;
    });
  }, [can]);

  useEffect(() => {
    if (!open || !user) return;
    setEventType(defaultEventType);
    setTitle('');
    setSelectedEntity(defaultCustomerId ? `cust:${defaultCustomerId}` : '');
    setEmployeeId(defaultEmployeeId || user.id);
    setDate(defaultDate || CRM_TODAY_DATE);
    setStartTime('14:00');
    setDurationMinutes(defaultEventType === 'Follow-up' || defaultEventType === 'Call-back' ? 30 : 45);
    setLocation(
      defaultEventType === 'Field visit' ? 'Customer Site' : 'Online Conference Room'
    );
    setNotes('');
    setReminderMinutes(15);
    setShowMoreOptions(false);
    setPriority('Medium');
    setAttendeesInput('');
  }, [open, defaultEventType, defaultCustomerId, defaultEmployeeId, defaultDate, user]);

  const showLocation =
    eventType === 'Customer meeting' ||
    eventType === 'Sales appointment' ||
    eventType === 'Field visit';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date || !employeeId) return;
    const attendees = attendeesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const resolvedCustomerId = selectedEntity.startsWith('cust:')
      ? selectedEntity.slice(5)
      : undefined;
    const resolvedLeadId = selectedEntity.startsWith('lead:')
      ? selectedEntity.slice(5)
      : undefined;

    createScheduleEvent({
      eventType,
      title: title.trim(),
      customerId: resolvedCustomerId,
      leadId: resolvedLeadId,
      employeeId,
      date,
      startTime,
      durationMinutes,
      location: showLocation ? location : undefined,
      notes,
      reminderMinutes,
      priority,
      attendees,
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Schedule Event"
      subtitle="Unified calendar event form synced with activities, schedule, and customer timeline"
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Event Type</label>
            <select
              value={eventType}
              onChange={(e) => {
                const next = e.target.value as ScheduleEventType;
                setEventType(next);
                if (next === 'Field visit' && location === 'Online Conference Room') {
                  setLocation('Customer Site');
                }
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {availableTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Assigned Employee</label>
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {assignableEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.roleLabel})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Title *</label>
          <input
            required
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`e.g. ${eventType} — Proposal & Contract Alignment`}
            className="w-full h-9 px-3 rounded-lg border border-slate-200"
          />
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Customer (if applicable)</label>
          <select
            value={selectedEntity}
            disabled={lockCustomer}
            onChange={(e) => setSelectedEntity(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-100 disabled:text-slate-600"
          >
            <option value="">Internal / No Specific Customer</option>
            <optgroup label="Customers">
              {customers.map((c) => (
                <option key={c.id} value={`cust:${c.id}`}>
                  {c.businessName} ({c.contactPerson})
                </option>
              ))}
            </optgroup>
            {leads.filter((l) => l.status !== 'Converted').length > 0 && (
              <optgroup label="Leads">
                {leads
                  .filter((l) => l.status !== 'Converted')
                  .map((l) => (
                    <option key={l.id} value={`lead:${l.id}`}>
                      {l.companyName ? `${l.leadName} (${l.companyName})` : l.leadName}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Date *</label>
            <input
              required
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Start Time *</label>
            <input
              required
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Duration</label>
            <select
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white"
            >
              <option value={15}>15 mins</option>
              <option value={30}>30 mins</option>
              <option value={45}>45 mins</option>
              <option value={60}>60 mins</option>
              <option value={90}>90 mins</option>
              <option value={120}>2 hours</option>
            </select>
          </div>
        </div>
        <p className="text-[13px] text-slate-600 -mt-2">
          Ends at <span className="font-mono text-slate-600">{addMinutesToTime(startTime, durationMinutes)}</span>
        </p>

        {showLocation && (
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Location / Venue</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Boardroom, Video Link, or Customer Site"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
        )}

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Agenda points, key context, or prep notes..."
            className="w-full p-2.5 rounded-lg border border-slate-200"
          />
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="font-semibold text-slate-700 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-amber-600" />
            Reminder (Bell Alert)
          </span>
          <select
            value={reminderMinutes}
            onChange={(e) => setReminderMinutes(Number(e.target.value))}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
          >
            <option value={0}>No reminder</option>
            <option value={5}>5 mins before</option>
            <option value={15}>15 mins before</option>
            <option value={30}>30 mins before</option>
            <option value={60}>1 hour before</option>
          </select>
        </div>

        <button
          type="button"
          data-ignore-dirty="true"
          onClick={() => setShowMoreOptions((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
        >
          {showMoreOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          More options
        </button>

        {showMoreOptions && (
          <div className="space-y-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Additional Attendees (comma-separated)
              </label>
              <input
                type="text"
                value={attendeesInput}
                onChange={(e) => setAttendeesInput(e.target.value)}
                placeholder="e.g. Rajesh Verma, Vikram Deshmukh"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        )}

        <ModalActions>
          <ModalCancelButton />
          <Button type="submit">Save {eventType}</Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};
