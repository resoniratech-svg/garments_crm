import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp } from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCustomerPayload,
  type BackendLeadPayload,
  backendCustomerToFrontend,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import {
  type UsersListResponse,
  filterSalesExecutiveEmployees,
  unwrapUsersList,
} from '@/services/rbacMapper';
import { CustomerRecord, LeadRecord, ScheduleEventType, TaskPriority } from '@/types/erp';
import { getTodayIsoDate } from '@/utils/gps';
import { addMinutesToTime } from '@/data/crmOpsData';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';

export const SCHEDULABLE_EVENT_TYPES: ScheduleEventType[] = [
  'Customer meeting',
  'Sales appointment',
  'Follow-up',
  'Call-back',
  'Field visit',
  'Task deadline',
];

const KIND_MAP: Record<
  ScheduleEventType,
  'MEETING' | 'EVENT' | 'FOLLOW_UP' | 'CALL_BACK' | 'FIELD_VISIT' | 'TASK'
> = {
  'Customer meeting': 'MEETING',
  'Sales appointment': 'MEETING',
  'Follow-up': 'FOLLOW_UP',
  'Call-back': 'CALL_BACK',
  'Field visit': 'FIELD_VISIT',
  'Task deadline': 'TASK',
};

const EVENT_TYPE_MAP: Record<
  ScheduleEventType,
  'MEETING' | 'FOLLOW_UP' | 'CALL_BACK' | 'FIELD_VISIT' | 'TASK'
> = {
  'Customer meeting': 'MEETING',
  'Sales appointment': 'MEETING',
  'Follow-up': 'FOLLOW_UP',
  'Call-back': 'CALL_BACK',
  'Field visit': 'FIELD_VISIT',
  'Task deadline': 'TASK',
};

interface ScheduleEventDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  defaultEventType?: ScheduleEventType;
  defaultCustomerId?: string;
  lockCustomer?: boolean;
  defaultEmployeeId?: string;
  defaultDate?: string;
}

export const ScheduleEventDrawer: React.FC<ScheduleEventDrawerProps> = ({
  open,
  onClose,
  onSaved,
  defaultEventType = 'Customer meeting',
  defaultCustomerId = '',
  lockCustomer = false,
  defaultEmployeeId,
  defaultDate,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { user, can } = usePermissions();

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [assignableEmployees, setAssignableEmployees] = useState<
    Array<{ id: string; name: string; roleLabel: string }>
  >([]);
  const [customEventTypes, setCustomEventTypes] = useState<string[]>([]);
  const [isOtherType, setIsOtherType] = useState(false);
  const [customTypeDraft, setCustomTypeDraft] = useState('');
  const [customTypeError, setCustomTypeError] = useState('');
  const [addingCustomType, setAddingCustomType] = useState(false);
  const [saving, setSaving] = useState(false);

  const [eventType, setEventType] = useState<string>(defaultEventType);
  const [title, setTitle] = useState('');
  const [selectedEntity, setSelectedEntity] = useState(
    defaultCustomerId ? `cust:${defaultCustomerId}` : ''
  );
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(defaultDate || getTodayIsoDate());
  const [startTime, setStartTime] = useState('14:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [location, setLocation] = useState('Online Conference Room');
  const [notes, setNotes] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(15);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [attendeesInput, setAttendeesInput] = useState('');

  const availableTypes = useMemo(() => {
    const builtIn = SCHEDULABLE_EVENT_TYPES.filter((t) => {
      if (t === 'Task deadline') return can('tasks', 'create') || can('calendar', 'create');
      return true;
    });
    const seen = new Set(builtIn.map((t) => t.toLowerCase()));
    const extras: string[] = [];
    for (const ct of customEventTypes) {
      const trimmed = ct.trim();
      if (!trimmed) continue;
      if (!seen.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase());
        extras.push(trimmed);
      }
    }
    return [...builtIn, ...extras];
  }, [can, customEventTypes]);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    setEventType(defaultEventType);
    setIsOtherType(false);
    setCustomTypeDraft('');
    setCustomTypeError('');
    setTitle('');
    setSelectedEntity(defaultCustomerId ? `cust:${defaultCustomerId}` : '');
    setEmployeeId('');
    setDate(defaultDate || getTodayIsoDate());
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

    Promise.all([
      apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100').catch(() => ({
        items: [],
      })),
      apiRequest<UsersListResponse>('/users?pageSize=100').catch(() => []),
      apiRequest<Array<{ id: string; name: string }>>('/calendar/event-types').catch(() => []),
    ]).then(([custRes, leadRes, userRes, typesRes]) => {
      if (!active) return;
      setCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
      setLeads((leadRes.items ?? []).map(backendLeadToFrontend));
      const emps = filterSalesExecutiveEmployees(unwrapUsersList(userRes));
      setAssignableEmployees(emps);
      const preferred =
        defaultEmployeeId && emps.some((e) => e.id === defaultEmployeeId)
          ? defaultEmployeeId
          : emps[0]?.id || '';
      setEmployeeId(preferred);
      setCustomEventTypes((typesRes ?? []).map((t) => t.name).filter(Boolean));
    });

    return () => {
      active = false;
    };
  }, [open, defaultEventType, defaultCustomerId, defaultEmployeeId, defaultDate, user]);

  const showLocation =
    isOtherType ||
    (eventType !== 'Follow-up' && eventType !== 'Call-back' && eventType !== 'Task deadline');

  const handleAddCustomEventType = async (): Promise<string | null> => {
    const trimmed = customTypeDraft.trim();
    if (!trimmed) {
      setCustomTypeError('Enter a new event type name');
      return null;
    }
    setAddingCustomType(true);
    setCustomTypeError('');
    try {
      const created = await apiRequest<{ id: string; name: string }>('/calendar/event-types', {
        method: 'POST',
        body: { name: trimmed },
      });
      const resolvedName = created.name || trimmed;
      setCustomEventTypes((prev) =>
        prev.some((p) => p.toLowerCase() === resolvedName.toLowerCase())
          ? prev
          : [...prev, resolvedName]
      );
      setEventType(resolvedName);
      setIsOtherType(false);
      setCustomTypeDraft('');
      addToast({ title: `Added "${resolvedName}" to Event Types`, tone: 'success' });
      return resolvedName;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to add event type.';
      setCustomTypeError(msg);
      return null;
    } finally {
      setAddingCustomType(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) return;
    if (!employeeId) {
      addToast({
        title: 'Assigned Employee required',
        description: 'Please select a Field Executive or Store Executive.',
        tone: 'error',
      });
      return;
    }

    let resolvedType = eventType;
    if (isOtherType) {
      const added = await handleAddCustomEventType();
      if (!added) return;
      resolvedType = added;
    }

    const resolvedCustomerId = selectedEntity.startsWith('cust:')
      ? selectedEntity.slice(5)
      : null;
    const resolvedLeadId = selectedEntity.startsWith('lead:')
      ? selectedEntity.slice(5)
      : null;

    const startDateObj = new Date(`${date}T${startTime}:00`);
    const endDateObj = new Date(startDateObj.getTime() + durationMinutes * 60000);
    const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const isBuiltIn = (SCHEDULABLE_EVENT_TYPES as string[]).includes(resolvedType);
    const typedBuiltIn = resolvedType as ScheduleEventType;

    setSaving(true);
    try {
      const payload =
        resolvedType === 'Customer meeting'
          ? {
              kind: 'MEETING' as const,
              eventType: 'MEETING' as const,
              meetingType: 'IN_PERSON' as const,
            }
          : resolvedType === 'Sales appointment'
          ? {
              kind: 'EVENT' as const,
              eventType: 'MEETING' as const,
              customEventType: 'Sales appointment',
            }
          : isBuiltIn
          ? {
              kind: KIND_MAP[typedBuiltIn],
              eventType: EVENT_TYPE_MAP[typedBuiltIn],
              ...(typedBuiltIn === 'Field visit' ? { meetingType: 'SITE_VISIT' as const } : {}),
            }
          : {
              kind: 'EVENT' as const,
              eventType: 'OTHER' as const,
              customEventType: resolvedType,
            };

      await apiRequest('/calendar/events', {
        method: 'POST',
        body: {
          ...payload,
          title: title.trim(),
          description: notes.trim() || null,
          agenda: notes.trim() || null,
          ownerUserId: employeeId,
          customerId: resolvedCustomerId,
          leadId: resolvedLeadId,
          startAt: startDateObj.toISOString(),
          endAt: endDateObj.toISOString(),
          timezone: browserTimezone,
          location: showLocation ? location.trim() || null : null,
          reminderMinutes: reminderMinutes > 0 ? reminderMinutes : null,
        },
      });
      addToast({ title: 'Event scheduled', tone: 'success' });
      onSaved?.();
      onClose();
    } catch (err) {
      addToast({
        title: 'Failed to schedule event',
        description: err instanceof ApiError ? err.message : 'Unable to schedule event.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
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
              value={isOtherType ? '__OTHER__' : eventType}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__OTHER__') {
                  setIsOtherType(true);
                  setCustomTypeError('');
                  return;
                }
                setIsOtherType(false);
                setCustomTypeError('');
                setEventType(val);
                if (val === 'Field visit' && location === 'Online Conference Room') {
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
              <option value="__OTHER__">Other</option>
            </select>
            {isOtherType && (
              <div className="mt-2 space-y-1">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customTypeDraft}
                    onChange={(e) => {
                      setCustomTypeDraft(e.target.value);
                      if (customTypeError && e.target.value.trim()) setCustomTypeError('');
                    }}
                    placeholder="Enter new event type"
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={addingCustomType || !customTypeDraft.trim()}
                    onClick={handleAddCustomEventType}
                    className="h-9 shrink-0"
                  >
                    {addingCustomType ? 'Adding...' : 'Add'}
                  </Button>
                </div>
                {customTypeError && (
                  <p className="text-xs text-rose-600">{customTypeError}</p>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Assigned Employee</label>
            <select
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {assignableEmployees.length === 0 ? (
                <option value="">No Field / Store Executive found</option>
              ) : (
                assignableEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.roleLabel})
                  </option>
                ))
              )}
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
            placeholder={`e.g. ${isOtherType && customTypeDraft.trim() ? customTypeDraft.trim() : eventType} — Proposal & Contract Alignment`}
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
            {[
              ...customers.map((c) => ({
                value: `cust:${c.id}`,
                label: c.contactPerson
                  ? `${c.businessName} (${c.contactPerson}) - Customer`
                  : `${c.businessName} - Customer`,
              })),
              ...leads
                .filter((l) => l.status !== 'Converted')
                .map((l) => ({
                  value: `lead:${l.id}`,
                  label: `${l.companyName ? `${l.leadName} (${l.companyName})` : l.leadName} - Lead`,
                })),
            ]
              .sort((a, b) => a.label.localeCompare(b.label))
              .map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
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
          <Button type="submit" disabled={saving || addingCustomType || assignableEmployees.length === 0}>
            {saving
              ? 'Scheduling...'
              : `Save ${isOtherType && customTypeDraft.trim() ? customTypeDraft.trim() : eventType}`}
          </Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};
