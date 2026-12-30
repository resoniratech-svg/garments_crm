import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  Mic,
  MicOff,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Search,
  Volume2,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { CallOutcome, CustomerRecord, LeadRecord } from '@/types/erp';
import { getTodayIsoDate } from '@/utils/gps';
import {
  type BackendCustomerPayload,
  type BackendLeadPayload,
  backendCustomerToFrontend,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import {
  type BackendUserPayload,
  to10DigitPhone,
} from '@/services/rbacMapper';
import { Button, Drawer, ModalActions, ModalCancelButton, StatusPill } from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

function todayPlusDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const OUTCOME_BACKEND_MAP: Record<CallOutcome, string> = {
  Connected: 'CONNECTED',
  'Not Connected': 'NOT_CONNECTED',
  Busy: 'BUSY',
  'Not Reachable': 'NOT_REACHABLE',
  'Call Back Required': 'CALL_BACK_REQUIRED',
};

export const CALL_OUTCOMES: CallOutcome[] = [
  'Connected',
  'Not Connected',
  'Not Reachable',
  'Busy',
  'Call Back Required',
];

interface CallLoggerDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  initialTargetType?: 'lead' | 'customer';
  initialLeadId?: string;
  initialCustomerId?: string;
  lockCustomer?: boolean;
  lockTarget?: boolean;
}

export const CallLoggerDrawer: React.FC<CallLoggerDrawerProps> = ({
  open,
  onClose,
  onSaved,
  initialTargetType,
  initialLeadId,
  initialCustomerId,
  lockCustomer = false,
  lockTarget = false,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { user } = usePermissions();

  const isLocked = lockCustomer || lockTarget;

  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [activeEmployees, setActiveEmployees] = useState<
    Array<{ id: string; name: string; designation: string }>
  >([]);
  const [saving, setSaving] = useState(false);

  const [stage, setStage] = useState<'dialing' | 'log'>('dialing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);

  const [targetType, setTargetType] = useState<'lead' | 'customer'>('customer');
  const [targetSearch, setTargetSearch] = useState('');
  const [leadId, setLeadId] = useState('');
  const [customerId, setCustomerId] = useState('');

  const [outcome, setOutcome] = useState<CallOutcome>('Connected');
  const [durationLabel, setDurationLabel] = useState('02m 45s');
  const [remarks, setRemarks] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [followUpDate, setFollowUpDate] = useState(() => todayPlusDaysIso(1));
  const [followUpTime, setFollowUpTime] = useState('11:00');
  const [followUpEmployeeId, setFollowUpEmployeeId] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [reminderSet, setReminderSet] = useState(true);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const resolvedType: 'lead' | 'customer' =
      initialTargetType ?? (initialLeadId ? 'lead' : 'customer');
    setStage('dialing');
    setElapsedSec(0);
    setMuted(false);
    setTargetType(resolvedType);
    setTargetSearch('');
    setOutcome('Connected');
    setDurationLabel('02m 45s');
    setRemarks('');
    setFollowUpRequired(false);
    setFollowUpDate(todayPlusDaysIso(1));
    setFollowUpTime('11:00');
    setFollowUpEmployeeId(user?.id || '');
    setFollowUpNotes('');
    setReminderSet(true);

    (async () => {
      const [leadRes, custRes, empRes] = await Promise.all([
        apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100').catch(() => ({
          items: [],
        })),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
          items: [],
        })),
        apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
          items: [],
        })),
      ]);
      if (!active) return;

      const mappedLeads = (leadRes.items ?? []).map(backendLeadToFrontend);
      const mappedCusts = (custRes.items ?? []).map(backendCustomerToFrontend);
      const mappedEmps = (empRes.items ?? [])
        .filter((u) => u.status === 'ACTIVE')
        .map((u) => ({
          id: u.id,
          name: `${u.firstName} ${u.lastName}`.trim(),
          designation: u.designation || u.roleLabel || 'Staff',
        }));
      if (mappedEmps.length === 0 && user) {
        mappedEmps.push({
          id: user.id,
          name: user.name,
          designation: user.roleLabel || 'Staff',
        });
      }

      setLeads(mappedLeads);
      setCustomers(mappedCusts);
      setActiveEmployees(mappedEmps);

      const openLeads = mappedLeads.filter((l) => l.status !== 'Converted');
      setLeadId(initialLeadId || openLeads[0]?.id || mappedLeads[0]?.id || '');
      setCustomerId(initialCustomerId || mappedCusts[0]?.id || '');
      setFollowUpEmployeeId(user?.id || mappedEmps[0]?.id || '');
    })();

    return () => {
      active = false;
    };
  }, [open, initialTargetType, initialLeadId, initialCustomerId, user]);

  useEffect(() => {
    if (!open || stage !== 'dialing') return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, stage]);

  const filteredLeads = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    const list = leads.filter((l) => l.status !== 'Converted' || l.id === leadId);
    if (!q) return list;
    return list.filter((l) =>
      `${l.leadName} ${l.companyName ?? ''} ${l.mobileNumber} ${l.code}`
        .toLowerCase()
        .includes(q)
    );
  }, [leads, leadId, targetSearch]);

  const filteredCustomers = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      `${c.businessName} ${c.contactPerson} ${c.phone} ${c.code}`
        .toLowerCase()
        .includes(q)
    );
  }, [customers, targetSearch]);

  useEffect(() => {
    if (!open || isLocked) return;
    if (targetType === 'lead' && filteredLeads.length > 0 && !filteredLeads.some((l) => l.id === leadId)) {
      setLeadId(filteredLeads[0].id);
    }
    if (targetType === 'customer' && filteredCustomers.length > 0 && !filteredCustomers.some((c) => c.id === customerId)) {
      setCustomerId(filteredCustomers[0].id);
    }
  }, [open, isLocked, targetType, filteredLeads, filteredCustomers, leadId, customerId]);

  const selectedLead = leads.find((l) => l.id === leadId);
  const selectedCustomer = customers.find((c) => c.id === customerId);

  const displayEntityName =
    targetType === 'lead'
      ? selectedLead
        ? selectedLead.companyName
          ? `${selectedLead.leadName} (${selectedLead.companyName})`
          : selectedLead.leadName
        : 'Lead'
      : selectedCustomer?.businessName ?? 'Customer';

  const displayContact =
    targetType === 'lead'
      ? selectedLead?.leadName ?? 'Lead Contact'
      : selectedCustomer?.contactPerson ?? 'Primary Contact';

  const displayPhone =
    targetType === 'lead'
      ? selectedLead?.mobileNumber ?? '—'
      : selectedCustomer?.phone ?? '—';

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  };

  const handleEndSimulatedCall = () => {
    if (elapsedSec > 0) {
      setDurationLabel(formatTimer(elapsedSec));
    }
    setStage('log');
  };

  const handleOutcomeChange = (next: CallOutcome) => {
    setOutcome(next);
    if (next === 'Call Back Required') {
      setFollowUpRequired(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (targetType === 'lead' && !selectedLead) return;
    if (targetType === 'customer' && !selectedCustomer) return;

    const cleanPhone = to10DigitPhone(displayPhone);
    setSaving(true);
    try {
      await apiRequest('/calls', {
        method: 'POST',
        body: {
          targetType: targetType === 'lead' ? 'LEAD' : 'CUSTOMER',
          leadId: targetType === 'lead' ? selectedLead!.id : null,
          customerId: targetType === 'customer' ? selectedCustomer!.id : null,
          contactPerson: displayContact,
          ...(cleanPhone.length === 10 ? { phone: cleanPhone } : {}),
          employeeId: user.id,
          outcome: OUTCOME_BACKEND_MAP[outcome] ?? 'CONNECTED',
          durationSeconds: elapsedSec > 0 ? elapsedSec : undefined,
          durationLabel: durationLabel.trim() || '01m 00s',
          remarks: remarks.trim() || null,
          callDate: getTodayIsoDate(),
          followUpRequired,
          ...(followUpRequired
            ? {
                followUpDate,
                followUpTime: followUpTime || undefined,
                followUpEmployeeId: followUpEmployeeId || user.id,
                followUpNotes: followUpNotes.trim() || null,
                reminderSet,
              }
            : {}),
        },
      });
      addToast({
        title: 'Call logged',
        description: `Recorded call with ${displayEntityName}.`,
        tone: 'success',
      });
      onSaved?.();
      onClose();
    } catch (err) {
      addToast({
        title: 'Failed to log call',
        description: err instanceof ApiError ? err.message : 'Unable to save call log.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const targetSelectorBlock = (
    <div className="space-y-3">
      <div>
        <label className="block font-semibold text-slate-700 mb-1.5">
          Record Call Against
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(['lead', 'customer'] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                setTargetType(type);
                setTargetSearch('');
              }}
              className={cn(
                'h-9 rounded-lg border text-xs font-semibold transition-colors',
                targetType === type
                  ? 'bg-accent text-white border-accent'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              )}
            >
              {type === 'lead' ? 'Lead' : 'Customer'}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block font-semibold text-slate-700 mb-1">
          Search & Select {targetType === 'lead' ? 'Lead' : 'Customer'}
        </label>
        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={targetSearch}
            onChange={(e) => setTargetSearch(e.target.value)}
            placeholder={`Search ${targetType} by name, company, or phone...`}
            className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
          />
        </div>
        {targetType === 'lead' ? (
          <select
            value={leadId}
            onChange={(e) => setLeadId(e.target.value)}
            required
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
          >
            {filteredLeads.length === 0 ? (
              <option value="">No matching leads</option>
            ) : (
              filteredLeads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.leadName}
                  {l.companyName ? ` — ${l.companyName}` : ''} ({l.mobileNumber})
                </option>
              ))
            )}
          </select>
        ) : (
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            required
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
          >
            {filteredCustomers.length === 0 ? (
              <option value="">No matching customers</option>
            ) : (
              filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName} ({c.contactPerson}) — {c.phone}
                </option>
              ))
            )}
          </select>
        )}
      </div>
    </div>
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={stage === 'dialing' ? 'Simulated Call Sheet' : 'Log Call & Follow-up'}
      subtitle={
        stage === 'dialing'
          ? 'Active simulated call session — end call to log outcome and follow-up'
          : 'Record call against a Lead or Customer and optionally schedule a linked follow-up'
      }
      size="sm"
      resetDirtyKey={stage}
    >
      {stage === 'dialing' ? (
        <div className="space-y-4 text-sm">
          {!isLocked && targetSelectorBlock}
          <div className="rounded-2xl bg-navy-900 text-white p-5 space-y-5 shadow-elevated">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {elapsedSec < 2 ? 'Dialing (Simulated)...' : 'Connected (Simulated)'}
              </span>
              <span className="font-mono text-sm font-semibold text-slate-200 tabular-nums flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {formatTimer(elapsedSec)}
              </span>
            </div>

            <div className="text-center py-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-white/10 flex items-center justify-center mb-3">
                <PhoneForwarded className="w-6 h-6 text-emerald-400" />
              </div>
              <p className="text-base font-bold text-white">{displayContact}</p>
              <p className="text-xs text-slate-300 mt-0.5">{displayEntityName}</p>
              <p className="text-sm font-mono text-emerald-300 mt-2">{displayPhone}</p>
            </div>

            <div className="flex items-center justify-center gap-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setMuted((m) => !m)}
                className="bg-white/10 border-white/15 text-white hover:bg-white/20"
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {muted ? 'Unmute' : 'Mute'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="bg-white/10 border-white/15 text-white hover:bg-white/20"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Speaker
              </Button>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <Button
                type="button"
                variant="danger"
                className="w-full justify-center"
                onClick={handleEndSimulatedCall}
              >
                <PhoneOff className="w-4 h-4" />
                End Call & Log Outcome
              </Button>
              <button
                type="button"
                onClick={() => setStage('log')}
                className="text-[13px] text-slate-300 hover:text-white transition-colors py-1"
              >
                Skip dialer and enter call log manually
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {!isLocked ? (
            targetSelectorBlock
          ) : (
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-900">{displayEntityName}</p>
                <p className="text-[13px] text-slate-600">
                  {displayContact} • {displayPhone}
                </p>
              </div>
              <StatusPill tone={targetType === 'lead' ? 'info' : 'accent'} hideIcon>
                {targetType === 'lead' ? 'Lead' : 'Customer'}
              </StatusPill>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Call Outcome</label>
              <select
                value={outcome}
                onChange={(e) => handleOutcomeChange(e.target.value as CallOutcome)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                {CALL_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Duration</label>
              <input
                type="text"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                placeholder="03m 15s"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Discussion Notes</label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Summary of conversation, requirements, objections, and next steps..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                <PhoneCall className="w-3.5 h-3.5 text-accent" />
                Follow-up Required
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setFollowUpRequired(false)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-semibold transition-colors',
                    !followUpRequired
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => setFollowUpRequired(true)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-semibold transition-colors',
                    followUpRequired
                      ? 'bg-accent text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  Yes
                </button>
              </div>
            </div>

            {followUpRequired && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Follow-up Date
                    </label>
                    <input
                      type="date"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                      required={followUpRequired}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Follow-up Time
                    </label>
                    <input
                      type="time"
                      value={followUpTime}
                      onChange={(e) => setFollowUpTime(e.target.value)}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Assigned Employee
                  </label>
                  <select
                    value={followUpEmployeeId}
                    onChange={(e) => setFollowUpEmployeeId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                  >
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.designation})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Follow-up Notes
                  </label>
                  <textarea
                    rows={2}
                    value={followUpNotes}
                    onChange={(e) => setFollowUpNotes(e.target.value)}
                    placeholder="What needs to be covered in the follow-up..."
                    className="w-full p-2 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reminderSet}
                    onChange={(e) => setReminderSet(e.target.checked)}
                    className="rounded border-slate-300 text-accent"
                  />
                  <Bell className="w-3.5 h-3.5 text-amber-600" />
                  <span>Set reminder for this follow-up</span>
                </label>
              </div>
            )}
          </div>

          <ModalActions className="justify-between">
            <Button type="button" variant="ghost" size="sm" onClick={() => setStage('dialing')}>
              Back to Call Sheet
            </Button>
            <div className="flex items-center gap-2">
              <ModalCancelButton />
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Call Log'}
              </Button>
            </div>
          </ModalActions>
        </form>
      )}
    </Drawer>
  );
};
