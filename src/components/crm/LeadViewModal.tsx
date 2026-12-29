import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Mail,
  NotebookPen,
  Pencil,
  Phone,
  PhoneCall,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCallLogPayload,
  type BackendFollowUpPayload,
  FRONTEND_TO_BACKEND_LEAD_STATUS,
  backendCallToFrontend,
  backendFollowUpToActivity,
} from '@/services/crmMapper';
import { CallLogRecord, CrmActivityRecord, LeadRecord, LeadStatus } from '@/types/erp';
import {
  Button,
  Drawer,
  ModalActions,
  StatusPill,
} from '@/components/ui/primitives';

const LEAD_STATUS_TONE: Record<
  LeadStatus,
  'info' | 'warning' | 'accent' | 'success' | 'danger'
> = {
  New: 'info',
  Interested: 'warning',
  Qualified: 'accent',
  Converted: 'success',
  Lost: 'danger',
};

interface LeadViewModalProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onEdit: (lead: LeadRecord) => void;
  onUpdated?: () => void;
}

export const LeadViewModal: React.FC<LeadViewModalProps> = ({
  lead,
  onClose,
  onEdit,
  onUpdated,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();

  const [leadCalls, setLeadCalls] = useState<CallLogRecord[]>([]);
  const [leadFollowUps, setLeadFollowUps] = useState<
    Array<CrmActivityRecord & { derivedStatus: 'Pending' | 'Overdue' | 'Completed' }>
  >([]);
  const [leadNotes, setLeadNotes] = useState<CrmActivityRecord[]>([]);
  const [confirmLost, setConfirmLost] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const loadModalDetails = useCallback(async (leadId: string) => {
    const [callRes, fuRes, noteRes] = await Promise.all([
      apiRequest<{ items: BackendCallLogPayload[] }>(
        `/calls?targetType=LEAD&leadId=${leadId}&pageSize=50`
      ).catch(() => ({ items: [] })),
      apiRequest<{ items: BackendFollowUpPayload[] }>(
        `/follow-ups?targetType=LEAD&leadId=${leadId}&pageSize=50`
      ).catch(() => ({ items: [] })),
      apiRequest<
        Array<{
          id: string;
          title: string;
          description: string;
          createdByName: string;
          createdAt: string;
        }>
      >(`/leads/${leadId}/notes`).catch(() => []),
    ]);

    setLeadCalls((callRes.items ?? []).map(backendCallToFrontend));
    setLeadFollowUps(
      (fuRes.items ?? []).map((f) => {
        const act = backendFollowUpToActivity(f);
        const derivedStatus =
          f.derivedStatus === 'COMPLETED' || f.derivedStatus === 'CANCELLED'
            ? 'Completed'
            : f.derivedStatus === 'OVERDUE'
            ? 'Overdue'
            : 'Pending';
        return { ...act, derivedStatus };
      })
    );
    setLeadNotes(
      (noteRes ?? []).map((n) => ({
        id: n.id,
        type: 'note',
        customerId: '',
        customerName: '',
        employeeId: '',
        employeeName: n.createdByName,
        title: n.title,
        description: n.description,
        date: n.createdAt.slice(0, 10),
        timestamp: n.createdAt.slice(0, 10),
      }))
    );
  }, []);

  useEffect(() => {
    if (!lead) return;
    loadModalDetails(lead.id);
  }, [lead, loadModalDetails]);

  const branchName = useMemo(() => {
    if (!lead || !tenant) return 'Main Branch';
    return tenant.branches.find((b) => b.id === lead.branchId)?.name ?? lead.branchId;
  }, [lead, tenant]);

  const handleClose = () => {
    setConfirmLost(false);
    setLostReason('');
    onClose();
  };

  const handleStatusChange = async (st: LeadStatus, reason?: string) => {
    if (!lead) return;
    setSavingStatus(true);
    try {
      await apiRequest(`/leads/${lead.id}`, {
        method: 'PATCH',
        body: {
          status: FRONTEND_TO_BACKEND_LEAD_STATUS[st],
          ...(reason ? { lostReason: reason } : {}),
        },
      });
      addToast({ title: `Lead updated to ${st}`, tone: 'success' });
      onUpdated?.();
    } catch (err) {
      addToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : 'Unable to update lead.',
        tone: 'error',
      });
    } finally {
      setSavingStatus(false);
    }
  };

  const handleConfirmLost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead || !lostReason.trim()) return;
    await handleStatusChange('Lost', lostReason.trim());
    setConfirmLost(false);
    setLostReason('');
  };

  const canEditLead = Boolean(
    lead && can('leads', 'edit') && lead.status !== 'Converted'
  );

  return (
    <Drawer
      open={Boolean(lead)}
      onClose={handleClose}
      title={lead ? lead.leadName : 'Lead Details'}
      subtitle={
        lead
          ? `${lead.code} • ${lead.companyName || 'Individual Prospect'} • ${lead.leadSource}`
          : undefined
      }
      size="lg"
    >
      {lead && (
        <div className="space-y-4 text-sm">
          {/* Top Summary Card */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusPill tone={LEAD_STATUS_TONE[lead.status]}>
                  {lead.status}
                </StatusPill>
                {lead.status !== 'Converted' &&
                  lead.status !== 'Lost' &&
                  can('leads', 'edit') && (
                    <div className="inline-flex items-center gap-1 ml-1">
                      {(['New', 'Interested', 'Qualified'] as LeadStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={savingStatus}
                          onClick={() => handleStatusChange(st)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${
                            lead.status === st
                              ? 'bg-accent text-white border-accent'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}
              </div>

              {canEditLead && (
                <Button
                  size="sm"
                  variant="outline"
                  title="Edit Lead"
                  aria-label="Edit Lead"
                  onClick={() => {
                    handleClose();
                    onEdit(lead);
                  }}
                  className="h-8 w-8 p-0 shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1 border-t border-slate-200/80">
              <div>
                <p className="text-slate-500">Mobile Number</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5 inline-flex items-center gap-1">
                  <Phone className="w-3 h-3 text-slate-400" />
                  {lead.mobileNumber}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Email</p>
                <p className="font-medium text-slate-900 mt-0.5 inline-flex items-center gap-1 truncate max-w-full">
                  <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">{lead.email || '—'}</span>
                </p>
              </div>
              <div>
                <p className="text-slate-500">Company / Store</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {lead.companyName || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Lead Source</p>
                <p className="font-semibold text-slate-900 mt-0.5">{lead.leadSource}</p>
              </div>
              <div>
                <p className="text-slate-500">Assigned Employee</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {lead.assignedEmployeeName}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Branch & Created</p>
                <p className="font-medium text-slate-900 mt-0.5">
                  {branchName} • {lead.createdAt}
                </p>
              </div>
            </div>

            {lead.status === 'Lost' && lead.lostReason && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <span className="font-semibold">Lost Reason:</span> {lead.lostReason}
              </div>
            )}
          </div>

          {/* Follow-up History & Call History */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                  Follow-up History ({leadFollowUps.length})
                </h4>
              </div>
              {leadFollowUps.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  No follow-ups scheduled yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {leadFollowUps.map((fu) => (
                    <div
                      key={fu.id}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 truncate">
                          {fu.title}
                        </span>
                        <StatusPill
                          tone={
                            fu.derivedStatus === 'Completed'
                              ? 'success'
                              : fu.derivedStatus === 'Overdue'
                              ? 'danger'
                              : 'warning'
                          }
                          hideIcon
                        >
                          {fu.derivedStatus}
                        </StatusPill>
                      </div>
                      <p className="text-slate-500">
                        {fu.date}
                        {fu.time ? ` ${fu.time}` : ''} • {fu.employeeName}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
                  Call History ({leadCalls.length})
                </h4>
              </div>
              {leadCalls.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  No calls logged yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {leadCalls.map((call) => (
                    <div
                      key={call.id}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <StatusPill
                          tone={
                            call.outcome === 'Connected'
                              ? 'success'
                              : call.outcome === 'Call Back Required'
                              ? 'warning'
                              : 'neutral'
                          }
                          hideIcon
                        >
                          {call.outcome}
                        </StatusPill>
                        <span className="font-mono text-slate-500">
                          {call.durationLabel}
                        </span>
                      </div>
                      {call.remarks && (
                        <p className="text-slate-700 line-clamp-2">{call.remarks}</p>
                      )}
                      <p className="text-slate-400">
                        {call.callDate ?? call.timestamp} • {call.employeeName}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Notes */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
            <h4 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <NotebookPen className="w-3.5 h-3.5 text-slate-600" />
              Notes & Context
            </h4>
            {lead.notes ? (
              <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                {lead.notes}
              </p>
            ) : null}
            {leadNotes.length > 0 ? (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                {leadNotes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{n.title}</span>
                      <span className="text-slate-400">
                        {n.date} • {n.employeeName}
                      </span>
                    </div>
                    {n.description && (
                      <p className="text-slate-600 mt-0.5">{n.description}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : !lead.notes ? (
              <p className="text-xs text-slate-400">
                Lead {lead.code} created from {lead.leadSource} • Assigned to{' '}
                {lead.assignedEmployeeName}.
              </p>
            ) : null}
          </div>

          {/* Inline Mark as Lost Confirmation */}
          {confirmLost && (
            <form
              onSubmit={handleConfirmLost}
              className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5"
            >
              <label className="block text-xs font-semibold text-rose-900">
                Reason for marking as Lost *
              </label>
              <input
                type="text"
                required
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
                placeholder="e.g. Budget mismatch, went with competitor..."
                className="w-full h-9 px-3 rounded-lg border border-rose-200 bg-white text-xs"
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setConfirmLost(false);
                    setLostReason('');
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" variant="danger">
                  Confirm Mark as Lost
                </Button>
              </div>
            </form>
          )}

          <ModalActions>
            {lead.status !== 'Converted' &&
              lead.status !== 'Lost' &&
              can('leads', 'edit') &&
              !confirmLost && (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={() => setConfirmLost(true)}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Mark as Lost
                </Button>
              )}
            <Button type="button" size="sm" variant="outline" onClick={handleClose}>
              Close
            </Button>
          </ModalActions>
        </div>
      )}
    </Drawer>
  );
};
