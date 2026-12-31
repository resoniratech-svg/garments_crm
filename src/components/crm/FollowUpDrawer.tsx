import React, { useEffect, useState } from 'react';
import { Bell, CalendarPlus, CheckCircle2 } from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { type UsersListResponse, unwrapUsersList } from '@/services/rbacMapper';
import { CrmActivityRecord } from '@/types/erp';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';

function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

interface ScheduleFollowUpDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  targetType: 'lead' | 'customer';
  leadId?: string;
  customerId?: string;
  entityName?: string;
  defaultEmployeeId?: string;
}

export const ScheduleFollowUpDrawer: React.FC<ScheduleFollowUpDrawerProps> = ({
  open,
  onClose,
  onSaved,
  targetType,
  leadId,
  customerId,
  entityName,
  defaultEmployeeId,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { user } = usePermissions();

  const [activeEmployees, setActiveEmployees] = useState<
    Array<{ id: string; name: string; designation: string }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(tomorrowIso);
  const [time, setTime] = useState('11:00');
  const [employeeId, setEmployeeId] = useState('');
  const [notes, setNotes] = useState('');
  const [reminderSet, setReminderSet] = useState(true);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setTitle(entityName ? `Follow-up: ${entityName}` : '');
    setDate(tomorrowIso());
    setTime('11:00');
    setEmployeeId(defaultEmployeeId || user?.id || '');
    setNotes('');
    setReminderSet(true);

    apiRequest<UsersListResponse>('/users?pageSize=100')
      .then((res) => {
        if (!active) return;
        const emps = unwrapUsersList(res)
          .filter((u) => u.status === 'ACTIVE')
          .map((u) => ({
            id: u.id,
            name: `${u.firstName} ${u.lastName}`.trim(),
            designation: u.designation || u.roleLabel || 'Staff',
          }));
        if (emps.length === 0 && user) {
          emps.push({ id: user.id, name: user.name, designation: user.roleLabel || 'Staff' });
        }
        setActiveEmployees(emps);
        setEmployeeId((prev) => prev || defaultEmployeeId || user?.id || emps[0]?.id || '');
      })
      .catch(() => {
        if (!active || !user) return;
        setActiveEmployees([
          { id: user.id, name: user.name, designation: user.roleLabel || 'Staff' },
        ]);
      });

    return () => {
      active = false;
    };
  }, [open, entityName, defaultEmployeeId, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    setSaving(true);
    try {
      await apiRequest('/follow-ups', {
        method: 'POST',
        body: {
          targetType: targetType === 'lead' ? 'LEAD' : 'CUSTOMER',
          leadId: targetType === 'lead' ? leadId ?? null : null,
          customerId: targetType === 'customer' ? customerId ?? null : null,
          assignedEmployeeId: employeeId || undefined,
          title: title.trim() || `Follow-up: ${entityName || 'Account'}`,
          description: notes.trim() || null,
          dueDate: date,
          dueTime: time || null,
          reminderSet,
        },
      });
      addToast({ title: 'Follow-up scheduled', tone: 'success' });
      onSaved?.();
      onClose();
    } catch (err) {
      addToast({
        title: 'Failed to schedule follow-up',
        description: err instanceof ApiError ? err.message : 'Unable to save follow-up.',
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
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Follow-up'}
          </Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};

interface CompleteFollowUpDrawerProps {
  activity: CrmActivityRecord | null;
  onClose: () => void;
  onSaved?: () => void;
  onScheduleNext?: (completedActivity: CrmActivityRecord) => void;
}

export const CompleteFollowUpDrawer: React.FC<CompleteFollowUpDrawerProps> = ({
  activity,
  onClose,
  onSaved,
  onScheduleNext,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (activity) {
      setOutcomeNotes('');
    }
  }, [activity]);

  const handleComplete = async (scheduleAnother: boolean) => {
    if (!activity) return;
    setSaving(true);
    try {
      await apiRequest(`/follow-ups/${activity.id}/complete`, {
        method: 'POST',
        body: {
          completionNotes: outcomeNotes.trim() || 'Follow-up completed',
        },
      });
      addToast({ title: 'Follow-up completed', tone: 'success' });
      const target = activity;
      onSaved?.();
      onClose();
      if (scheduleAnother && onScheduleNext) {
        onScheduleNext(target);
      }
    } catch (err) {
      addToast({
        title: 'Failed to complete follow-up',
        description: err instanceof ApiError ? err.message : 'Unable to complete follow-up.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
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
                  disabled={saving}
                  onClick={() => handleComplete(true)}
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Complete & Schedule Next
                </Button>
              )}
              <Button type="submit" disabled={saving}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Complete'}
              </Button>
            </div>
          </ModalActions>
        </form>
      )}
    </Drawer>
  );
};
