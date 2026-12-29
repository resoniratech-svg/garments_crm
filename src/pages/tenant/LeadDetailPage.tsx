import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  Mail,
  NotebookPen,
  Phone,
  PhoneCall,
  Plus,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCallLogPayload,
  type BackendFieldVisitPayload,
  type BackendFollowUpPayload,
  type BackendLeadPayload,
  FRONTEND_TO_BACKEND_LEAD_STATUS,
  backendCallToFrontend,
  backendFollowUpToActivity,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import {
  CallLogRecord,
  CrmActivityRecord,
  LeadRecord,
  LeadStatus,
} from '@/types/erp';
import { CallLoggerDrawer } from '@/components/crm/CallLoggerDrawer';
import { ConvertLeadDrawer } from '@/components/crm/ConvertLeadDrawer';
import { LeadEditorDrawer } from '@/components/crm/LeadEditorDrawer';
import {
  CompleteFollowUpDrawer,
  ScheduleFollowUpDrawer,
} from '@/components/crm/FollowUpDrawer';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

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

export const LeadDetailPage: React.FC = () => {
  const { leadId } = useParams<{ leadId: string }>();
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can } = usePermissions();
  const canViewLeads = can('leads', 'view');

  const [lead, setLead] = useState<LeadRecord | null>(null);
  const [leadCalls, setLeadCalls] = useState<CallLogRecord[]>([]);
  const [leadFollowUps, setLeadFollowUps] = useState<
    Array<CrmActivityRecord & { derivedStatus: 'Pending' | 'Overdue' | 'Completed' }>
  >([]);
  const [leadNotes, setLeadNotes] = useState<CrmActivityRecord[]>([]);
  const [leadVisits, setLeadVisits] = useState<CrmActivityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingAction, setSavingAction] = useState(false);

  const [callDrawerOpen, setCallDrawerOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [completingFollowUp, setCompletingFollowUp] = useState<CrmActivityRecord | null>(null);

  const [noteDrawerOpen, setNoteDrawerOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const [lostDrawerOpen, setLostDrawerOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');

  const loadLeadDetail = useCallback(async () => {
    if (!canViewLeads || !leadId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const leadRaw = await apiRequest<BackendLeadPayload>(`/leads/${leadId}`);
      setLead(backendLeadToFrontend(leadRaw));

      const [callRes, fuRes, noteRes, visitRes] = await Promise.all([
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
        apiRequest<{ items: BackendFieldVisitPayload[] }>('/visits?pageSize=50').catch(() => ({
          items: [],
        })),
      ]);

      setLeadCalls((callRes.items ?? []).map(backendCallToFrontend));
      setLeadFollowUps(
        (fuRes.items ?? [])
          .map((f) => {
            const act = backendFollowUpToActivity(f);
            const derivedStatus =
              f.derivedStatus === 'COMPLETED' || f.derivedStatus === 'CANCELLED'
                ? ('Completed' as const)
                : f.derivedStatus === 'OVERDUE'
                ? ('Overdue' as const)
                : ('Pending' as const);
            return { ...act, derivedStatus };
          })
          .sort((a, b) => a.date.localeCompare(b.date))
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
      setLeadVisits(
        (visitRes.items ?? [])
          .filter((v) => v.leadId === leadId)
          .map((v) => ({
            id: v.id,
            type: 'visit' as const,
            leadId: v.leadId ?? undefined,
            customerId: v.customerId ?? '',
            customerName: v.targetName,
            employeeId: v.employeeId,
            employeeName: v.employeeName,
            title: v.purpose,
            description: v.remarks ?? v.outcome ?? '',
            date: v.plannedDate,
            time: v.plannedTime,
            timestamp: `${v.plannedDate} ${v.plannedTime}`,
            status:
              v.status === 'COMPLETED'
                ? 'Completed'
                : v.status === 'CANCELLED'
                ? 'Cancelled'
                : 'Scheduled',
            linkedVisitId: v.id,
          }))
      );
    } catch {
      setLead(null);
    } finally {
      setLoading(false);
    }
  }, [canViewLeads, leadId]);

  useEffect(() => {
    loadLeadDetail();
  }, [loadLeadDetail]);

  const nextFollowUp = useMemo(() => {
    return leadFollowUps.find((f) => f.derivedStatus !== 'Completed') ?? null;
  }, [leadFollowUps]);

  if (!tenant || !user) return null;

  if (!can('leads', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Leads', to: '/leads' }, { label: 'Detail' }]}
          title="Lead Detail"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Leads Restricted"
              description="Your role does not permit viewing lead details."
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

  if (!lead) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Leads', to: '/leads' }, { label: loading ? 'Loading' : 'Not Found' }]}
          title={loading ? 'Loading Lead...' : 'Lead Not Available'}
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<UserPlus className="w-6 h-6" />}
              title={loading ? 'Loading lead details...' : 'Lead not found in your scope'}
              description={
                loading
                  ? 'Fetching lead data from server.'
                  : 'This lead does not exist in the current tenant or falls outside your data scope.'
              }
              action={
                <Button size="sm" onClick={() => navigate('/leads')}>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Leads
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const branch = tenant.branches.find((b) => b.id === lead.branchId);
  const displayName = lead.companyName
    ? `${lead.leadName} (${lead.companyName})`
    : lead.leadName;
  const isClosed = lead.status === 'Converted' || lead.status === 'Lost';

  const handleStatusUpdate = async (st: LeadStatus, reasonText?: string) => {
    setSavingAction(true);
    try {
      await apiRequest(`/leads/${lead.id}`, {
        method: 'PATCH',
        body: {
          status: FRONTEND_TO_BACKEND_LEAD_STATUS[st],
          ...(reasonText ? { lostReason: reasonText } : {}),
        },
      });
      await loadLeadDetail();
      addToast({ title: `Lead updated to ${st}`, tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : 'Unable to update lead.',
        tone: 'error',
      });
    } finally {
      setSavingAction(false);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setSavingAction(true);
    try {
      await apiRequest(`/leads/${lead.id}/notes`, {
        method: 'POST',
        body: {
          title: noteTitle.trim() || 'Lead Note',
          description: noteBody.trim(),
        },
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteDrawerOpen(false);
      await loadLeadDetail();
      addToast({ title: 'Lead note added', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to save note',
        description: err instanceof ApiError ? err.message : 'Unable to save note.',
        tone: 'error',
      });
    } finally {
      setSavingAction(false);
    }
  };

  const handleConvert = () => {
    setConvertOpen(true);
  };

  const handleMarkLost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostReason.trim()) return;
    await handleStatusUpdate('Lost', lostReason.trim());
    setLostReason('');
    setLostDrawerOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Leads', to: '/leads' },
          { label: lead.leadName },
        ]}
        title={lead.leadName}
        description={`${lead.code}${lead.companyName ? ` • ${lead.companyName}` : ''} • Source: ${lead.leadSource} • Assigned: ${lead.assignedEmployeeName}`}
        badge={<StatusPill tone={LEAD_STATUS_TONE[lead.status]}>{lead.status}</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={() => navigate('/leads')}>
              <ArrowLeft className="w-3.5 h-3.5" />
              All Leads
            </Button>
            {!isClosed && can('calls', 'create') && (
              <Button size="sm" onClick={() => setCallDrawerOpen(true)}>
                <PhoneCall className="w-3.5 h-3.5" />
                Add Call
              </Button>
            )}
            {!isClosed && can('leads', 'edit') && (
              <Button size="sm" variant="outline" onClick={() => setScheduleOpen(true)}>
                <Calendar className="w-3.5 h-3.5" />
                Schedule Follow-up
              </Button>
            )}
            {can('leads', 'edit') && (
              <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                <Edit3 className="w-3.5 h-3.5" />
                Edit Lead
              </Button>
            )}
            {lead.status === 'Qualified' && can('leads', 'edit') && (
              <Button size="sm" onClick={handleConvert}>
                <UserCheck className="w-3.5 h-3.5" />
                Convert to Customer
              </Button>
            )}
            {!isClosed && can('leads', 'edit') && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setLostReason('');
                  setLostDrawerOpen(true);
                }}
              >
                <XCircle className="w-3.5 h-3.5" />
                Mark as Lost
              </Button>
            )}
            {lead.status === 'Converted' && lead.convertedCustomerId && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate(`/customers/${lead.convertedCustomerId}`)}
              >
                <Building2 className="w-3.5 h-3.5" />
                View Customer
              </Button>
            )}
          </div>
        }
      />

      {/* Next Follow-up Banner */}
      {nextFollowUp && (
        <Card
          className={cn(
            nextFollowUp.derivedStatus === 'Overdue'
              ? 'border-rose-300 bg-rose-50/50'
              : 'border-amber-200 bg-amber-50/40'
          )}
        >
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusPill
                  tone={nextFollowUp.derivedStatus === 'Overdue' ? 'danger' : 'warning'}
                >
                  {nextFollowUp.derivedStatus === 'Overdue' ? (
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> Next Follow-up Overdue
                    </span>
                  ) : (
                    'Next Follow-up'
                  )}
                </StatusPill>
                <span className="font-mono font-semibold text-slate-800">
                  {nextFollowUp.date}
                  {nextFollowUp.time ? ` at ${nextFollowUp.time}` : ''}
                </span>
                <span className="text-slate-600">
                  • Assigned to <strong>{nextFollowUp.employeeName}</strong>
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-900">{nextFollowUp.title}</p>
              <p className="text-slate-600">{nextFollowUp.description}</p>
            </div>
            {can('leads', 'edit') && (
              <Button
                size="sm"
                onClick={() => setCompletingFollowUp(nextFollowUp)}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Complete Follow-up
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Lead Information + Status & Owner */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Lead Information</CardTitle>
            <CardDescription>Contact details, source, and pipeline status</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <p className="text-slate-500">Lead Name</p>
              <p className="text-sm font-semibold text-slate-900">{lead.leadName}</p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Company / Store</p>
              <p className="text-sm font-semibold text-slate-900">
                {lead.companyName || '—'}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Mobile Number</p>
              <p className="font-mono text-slate-800 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                {lead.mobileNumber}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Email</p>
              <p className="text-slate-800 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                {lead.email || '—'}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Lead Source</p>
              <p className="font-medium text-slate-800">{lead.leadSource}</p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Branch & Created</p>
              <p className="text-slate-800">
                {branch?.name ?? lead.branchId} • <span className="font-mono">{lead.createdAt}</span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status & Assignment</CardTitle>
            <CardDescription>Current stage and assigned employee</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Current Status</span>
              <StatusPill tone={LEAD_STATUS_TONE[lead.status]}>{lead.status}</StatusPill>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Assigned Employee</span>
              <span className="font-semibold text-slate-900">
                {lead.assignedEmployeeName}
              </span>
            </div>
            {lead.status === 'Lost' && lead.lostReason && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
                <strong>Lost Reason:</strong> {lead.lostReason}
              </div>
            )}
            {!isClosed && can('leads', 'edit') && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Quick Stage Update
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['New', 'Interested', 'Qualified'] as LeadStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={lead.status === st || savingAction}
                      onClick={() => handleStatusUpdate(st)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                        lead.status === st
                          ? 'bg-accent text-white border-accent'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Follow-up History & Call History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Follow-up History */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Follow-up History ({leadFollowUps.length})</CardTitle>
              <CardDescription>
                Pending, overdue, and completed follow-ups linked to this lead
              </CardDescription>
            </div>
            {!isClosed && can('leads', 'edit') && (
              <Button size="sm" variant="outline" onClick={() => setScheduleOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                Schedule
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {leadFollowUps.length === 0 ? (
              <EmptyState
                icon={<Clock className="w-5 h-5" />}
                title="No follow-ups scheduled"
                description="Schedule a follow-up or log a call with a follow-up date."
              />
            ) : (
              leadFollowUps.map((fu) => (
                <div
                  key={fu.id}
                  className={cn(
                    'p-3 rounded-xl border space-y-1.5',
                    fu.derivedStatus === 'Overdue'
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-slate-200 bg-white'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <StatusPill
                        tone={
                          fu.derivedStatus === 'Completed'
                            ? 'success'
                            : fu.derivedStatus === 'Overdue'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {fu.derivedStatus}
                      </StatusPill>
                      {fu.linkedCallId && (
                        <StatusPill tone="accent" hideIcon>
                          From Call
                        </StatusPill>
                      )}
                    </div>
                    <span className="font-mono text-slate-600">
                      {fu.date}
                      {fu.time ? ` ${fu.time}` : ''}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900">{fu.title}</p>
                  <p className="text-slate-600">{fu.description}</p>
                  {fu.completionNotes && (
                    <p className="text-emerald-700">
                      <strong>Outcome:</strong> {fu.completionNotes} ({fu.completedAt})
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-slate-500">Owner: {fu.employeeName}</span>
                    {fu.derivedStatus !== 'Completed' && can('leads', 'edit') && (
                      <Button
                        size="sm"
                        onClick={() => setCompletingFollowUp(fu)}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Complete
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Call History */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Call History ({leadCalls.length})</CardTitle>
              <CardDescription>
                Calls logged against this lead and their outcomes
              </CardDescription>
            </div>
            {!isClosed && can('calls', 'create') && (
              <Button size="sm" variant="outline" onClick={() => setCallDrawerOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                Add Call
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {leadCalls.length === 0 ? (
              <EmptyState
                icon={<PhoneCall className="w-5 h-5" />}
                title="No calls logged yet"
                description="Click Add Call to record an outbound or discovery call."
              />
            ) : (
              leadCalls.map((call) => (
                <div
                  key={call.id}
                  className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <StatusPill
                      tone={
                        call.outcome === 'Connected'
                          ? 'success'
                          : call.outcome === 'Call Back Required'
                          ? 'warning'
                          : 'neutral'
                      }
                    >
                      {call.outcome}
                    </StatusPill>
                    <span className="font-mono text-slate-600">
                      {call.callDate ?? call.timestamp} • {call.durationLabel}
                    </span>
                  </div>
                  <p className="text-slate-700">{call.remarks || 'No discussion notes.'}</p>
                  {call.followUpDate && (
                    <p className="text-amber-700 font-medium">
                      Follow-up scheduled: {call.followUpDate}
                      {call.followUpTime ? ` ${call.followUpTime}` : ''}
                      {call.followUpAssignedEmployeeName
                        ? ` (${call.followUpAssignedEmployeeName})`
                        : ''}
                    </p>
                  )}
                  <p className="text-slate-500">Logged by: {call.employeeName}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Field Visits Section */}
      {leadVisits.length > 0 && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Field Visits ({leadVisits.length})</CardTitle>
              <CardDescription>Planned and completed field visits linked to this lead</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {leadVisits.map((v) => (
              <div
                key={v.id}
                className="p-3 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900">{v.title}</p>
                  <p className="text-slate-600">{v.description}</p>
                  <p className="text-slate-500 font-mono">
                    {v.date} {v.time ?? ''} • {v.employeeName}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusPill
                    tone={
                      v.status === 'Completed'
                        ? 'success'
                        : v.status === 'Cancelled'
                          ? 'danger'
                          : 'info'
                    }
                  >
                    {v.status ?? 'Scheduled'}
                  </StatusPill>
                  {v.linkedVisitId && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/attendance-visits?tab=visits&visitId=${v.linkedVisitId}`)}
                    >
                      View Visit
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Notes Section */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Notes ({leadNotes.length + (lead.notes ? 1 : 0)})</CardTitle>
            <CardDescription>Lead summary and activity notes</CardDescription>
          </div>
          {can('leads', 'edit') && (
            <Button size="sm" variant="outline" onClick={() => setNoteDrawerOpen(true)}>
              <NotebookPen className="w-3.5 h-3.5" />
              Add Note
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {lead.notes && (
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
              <p className="font-semibold text-slate-900 mb-1">Lead Summary Note</p>
              <p className="text-slate-700">{lead.notes}</p>
            </div>
          )}
          {leadNotes.map((n) => (
            <div key={n.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-slate-900">{n.title}</p>
                <span className="text-slate-500">
                  {n.date} • {n.employeeName}
                </span>
              </div>
              <p className="text-slate-700">{n.description}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Drawers */}
      <CallLoggerDrawer
        open={callDrawerOpen}
        onClose={() => setCallDrawerOpen(false)}
        onSaved={loadLeadDetail}
        initialTargetType="lead"
        initialLeadId={lead.id}
        lockTarget
      />

      <ScheduleFollowUpDrawer
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        onSaved={loadLeadDetail}
        targetType="lead"
        leadId={lead.id}
        entityName={displayName}
        defaultEmployeeId={lead.assignedEmployeeId}
      />

      <CompleteFollowUpDrawer
        activity={completingFollowUp}
        onClose={() => setCompletingFollowUp(null)}
        onSaved={loadLeadDetail}
        onScheduleNext={() => setScheduleOpen(true)}
      />

      <LeadEditorDrawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={loadLeadDetail}
        lead={lead}
      />

      <ConvertLeadDrawer
        lead={convertOpen ? lead : null}
        onClose={() => setConvertOpen(false)}
        onConverted={loadLeadDetail}
      />

      {/* Add Note Drawer */}
      <Drawer
        open={noteDrawerOpen}
        onClose={() => setNoteDrawerOpen(false)}
        title="Add Lead Note"
        subtitle={`Record note for ${lead.leadName}`}
        size="sm"
      >
        <form onSubmit={handleCreateNote} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Note Title</label>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="e.g. Sample requirements & pricing feedback"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Note Details *</label>
            <textarea
              rows={4}
              required
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Enter lead notes..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save Note</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Mark as Lost Drawer */}
      <Drawer
        open={lostDrawerOpen}
        onClose={() => setLostDrawerOpen(false)}
        title="Mark Lead as Lost"
        subtitle={`Record why ${lead.leadName} did not convert`}
        size="sm"
      >
        <form onSubmit={handleMarkLost} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Lost Reason *</label>
            <textarea
              rows={3}
              required
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              placeholder="e.g. Pricing mismatch, competitor chosen, or timeline postponed"
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" variant="danger">
              Confirm Mark as Lost
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
