import React, { useEffect, useMemo, useState } from 'react';
import { Bell, CalendarPlus, CheckCircle2 } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { CrmActivityRecord } from '@/types/erp';
import { CRM_TODAY_DATE, shiftIsoDate } from '@/data/crmOpsData';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';

interface ScheduleFollowUpDrawerProps {
  open: boolean;
  onClose: () => void;
  targetType: 'lead' | 'customer';
  leadId?: string;
  customerId?: string;
  entityName?: string;
  defaultEmployeeId?: string;
}

export const ScheduleFollowUpDrawer: React.FC<ScheduleFollowUpDrawerProps> = ({
  open,
  onClose,
  targetType,
  leadId,
  customerId,
  entityName,
  defaultEmployeeId,
}) => {
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const addFollowUpActivity = useAppStore((s) => s.addFollowUpActivity);
  const { user } = usePermissions();

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees]
  );

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(shiftIsoDate(CRM_TODAY_DATE, 1));
  const [time, setTime] = useState('11:00');
  const [employeeId, setEmployeeId] = useState('');
  const [notes, setNotes] = useState('');
  const [reminderSet, setReminderSet] = useState(true);

  useEffect(() => {
    if (!open) return;
    setTitle(entityName ? `Follow-up: ${entityName}` : '');
    setDate(shiftIsoDate(CRM_TODAY_DATE, 1));
    setTime('11:00');
    setEmployeeId(defaultEmployeeId || user?.id || activeEmployees[0]?.id || '');
    setNotes('');
    setReminderSet(true);
  }, [open, entityName, defaultEmployeeId, user, activeEmployees]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    addFollowUpActivity({
      targetType,
      leadId,
      customerId,
      employeeId,
      title: title.trim() || `Follow-up: ${entityName || 'Account'}`,
      description: notes.trim() || 'Scheduled follow-up.',
      date,
      time,
      reminderSet,
    });
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Schedule Follow-up"
      subtitle={
        entityName
          ? `Linked to ${targetType === 'lead' ? 'Lead' : 'Customer'}: ${entityName}`
          : 'Schedule a follow-up assigned to an employee'
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Follow-up Subject</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Share revised quote & confirm order"
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Follow-up Date *</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Follow-up Time</label>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Assigned Employee</label>
          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
          >
            {activeEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name} ({emp.designation})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Follow-up Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Agenda, pricing discussion, or action items..."
            className="w-full p-2.5 rounded-lg border border-slate-200"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={reminderSet}
            onChange={(e) => setReminderSet(e.target.checked)}
            className="rounded border-slate-300 text-accent"
          />
          <Bell className="w-3.5 h-3.5 text-amber-600" />
          <span>Enable follow-up reminder</span>
        </label>

        <ModalActions>
          <ModalCancelButton />
          <Button type="submit">Save Follow-up</Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};

interface CompleteFollowUpDrawerProps {
  activity: CrmActivityRecord | null;
  onClose: () => void;
  onScheduleNext?: (completedActivity: CrmActivityRecord) => void;
}

export const CompleteFollowUpDrawer: React.FC<CompleteFollowUpDrawerProps> = ({
  activity,
  onClose,
  onScheduleNext,
}) => {
  const completeFollowUpActivity = useAppStore((s) => s.completeFollowUpActivity);
  const [outcomeNotes, setOutcomeNotes] = useState('');

  useEffect(() => {
    if (activity) {
      setOutcomeNotes('');
    }
  }, [activity]);

  const handleComplete = (scheduleAnother: boolean) => {
    if (!activity) return;
    completeFollowUpActivity(
      activity.id,
      outcomeNotes.trim() || 'Follow-up completed'
    );
    const target = activity;
    onClose();
    if (scheduleAnother && onScheduleNext) {
      onScheduleNext(target);
    }
  };

  return (
    <Drawer
      open={Boolean(activity)}
      onClose={onClose}
      title="Complete Follow-up"
      subtitle={activity ? `${activity.title} • Due ${activity.date}` : undefined}
      size="sm"
    >
      {activity && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleComplete(false);
          }}
          className="space-y-4 text-sm"
        >
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1">
            <p className="font-semibold text-slate-900">{activity.title}</p>
            <p className="text-slate-600">{activity.description}</p>
            <p className="text-slate-500">
              Assigned to: <span className="font-medium text-slate-700">{activity.employeeName}</span>
            </p>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Follow-up Outcome & Notes
            </label>
            <textarea
              rows={3}
              required
              value={outcomeNotes}
              onChange={(e) => setOutcomeNotes(e.target.value)}
              placeholder="Record what happened, customer/lead response, and decision..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <ModalActions className="flex-wrap justify-between">
            <ModalCancelButton />
            <div className="flex items-center gap-2 flex-wrap">
              {onScheduleNext && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleComplete(true)}
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Complete & Schedule Next
                </Button>
              )}
              <Button type="submit">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Complete
              </Button>
            </div>
          </ModalActions>
        </form>
      )}
    </Drawer>
  );
};
