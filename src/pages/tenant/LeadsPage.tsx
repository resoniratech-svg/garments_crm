import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Lock,
  PhoneCall,
  Plus,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendFollowUpPayload,
  type BackendLeadPayload,
  backendFollowUpToActivity,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import { getTodayIsoDate } from '@/utils/gps';
import { CrmActivityRecord, LeadRecord, LeadStatus } from '@/types/erp';
import { CallLoggerDrawer } from '@/components/crm/CallLoggerDrawer';
import { ConvertLeadDrawer } from '@/components/crm/ConvertLeadDrawer';
import { LeadEditorDrawer } from '@/components/crm/LeadEditorDrawer';
import { LeadViewModal } from '@/components/crm/LeadViewModal';
import {
  CompleteFollowUpDrawer,
  ScheduleFollowUpDrawer,
} from '@/components/crm/FollowUpDrawer';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

type LeadTabKey =
  | 'all'
  | 'New'
  | 'Interested'
  | 'Qualified'
  | 'follow_ups_due'
  | 'Converted'
  | 'Lost';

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

export const LeadsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can } = usePermissions();
  const canViewLeads = can('leads', 'view');

  const [scopedLeads, setScopedLeads] = useState<LeadRecord[]>([]);
  const [followUpActivities, setFollowUpActivities] = useState<
    Array<CrmActivityRecord & { derivedBackendStatus: 'PENDING' | 'OVERDUE' | 'COMPLETED' | 'CANCELLED' }>
  >([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<LeadTabKey>('all');
  const [search, setSearch] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);

  const [callLeadId, setCallLeadId] = useState<string | null>(null);
  const [viewingLeadId, setViewingLeadId] = useState<string | null>(null);
  const [scheduleLead, setScheduleLead] = useState<LeadRecord | null>(null);
  const [convertTarget, setConvertTarget] = useState<LeadRecord | null>(null);
  const [completingFollowUp, setCompletingFollowUp] = useState<CrmActivityRecord | null>(null);

  const loadLeadsData = useCallback(async () => {
    if (!canViewLeads) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [leadRes, fuRes] = await Promise.all([
        apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100'),
        apiRequest<{ items: BackendFollowUpPayload[] }>(
          '/follow-ups?targetType=LEAD&pageSize=100'
        ).catch(() => ({ items: [] })),
      ]);

      setScopedLeads((leadRes.items ?? []).map(backendLeadToFrontend));
      setFollowUpActivities(
        (fuRes.items ?? []).map((f) => ({
          ...backendFollowUpToActivity(f),
          derivedBackendStatus: f.derivedStatus,
        }))
      );
    } catch (err) {
      addToast({
        title: 'Failed to load leads',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewLeads, addToast]);

  useEffect(() => {
    loadLeadsData();
  }, [loadLeadsData]);

  // All open (pending/overdue/upcoming) follow-ups linked to Leads
  const leadFollowUpsDue = useMemo(() => {
    const todayIso = getTodayIsoDate();
    const leadIds = new Set(scopedLeads.map((l) => l.id));
    return followUpActivities
      .filter((a) => {
        if (a.derivedBackendStatus === 'COMPLETED' || a.derivedBackendStatus === 'CANCELLED') {
          return false;
        }
        return Boolean(a.leadId && leadIds.has(a.leadId));
      })
      .map((a) => {
        const derivedStatus = a.derivedBackendStatus === 'OVERDUE' ? ('Overdue' as const) : ('Pending' as const);
        const bucket: 'Overdue' | 'Due Today' | 'Upcoming' =
          a.date < todayIso
            ? 'Overdue'
            : a.date === todayIso
            ? 'Due Today'
            : 'Upcoming';
        const lead = scopedLeads.find((l) => l.id === a.leadId);
        return { ...a, derivedStatus, bucket, lead };
      })
      .filter((a) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return `${a.title} ${a.description} ${a.leadName ?? ''} ${a.employeeName}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [followUpActivities, scopedLeads, search]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedLeads.filter((l) => {
      if (
        activeTab !== 'all' &&
        activeTab !== 'follow_ups_due' &&
        l.status !== activeTab
      ) {
        return false;
      }
      if (q) {
        const hay = `${l.leadName} ${l.companyName ?? ''} ${l.mobileNumber} ${l.leadSource} ${l.code} ${l.assignedEmployeeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedLeads, activeTab, search]);

  const tabCounts = useMemo(
    () => ({
      all: scopedLeads.length,
      New: scopedLeads.filter((l) => l.status === 'New').length,
      Interested: scopedLeads.filter((l) => l.status === 'Interested').length,
      Qualified: scopedLeads.filter((l) => l.status === 'Qualified').length,
      follow_ups_due: leadFollowUpsDue.length,
      Converted: scopedLeads.filter((l) => l.status === 'Converted').length,
      Lost: scopedLeads.filter((l) => l.status === 'Lost').length,
    }),
    [scopedLeads, leadFollowUpsDue.length]
  );

  if (!tenant || !user) return null;

  if (!can('leads', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Leads' }]}
          title="Leads"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Leads Restricted"
              description="Your role does not permit viewing the lead pipeline."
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

  const tabs: Array<{ key: LeadTabKey; label: string; count: number; highlightDanger?: boolean }> = [
    { key: 'all', label: 'All Leads', count: tabCounts.all },
    { key: 'New', label: 'New', count: tabCounts.New },
    { key: 'Interested', label: 'Interested', count: tabCounts.Interested },
    { key: 'Qualified', label: 'Qualified', count: tabCounts.Qualified },
    {
      key: 'follow_ups_due',
      label: 'Follow-ups Due',
      count: tabCounts.follow_ups_due,
      highlightDanger: leadFollowUpsDue.some((f) => f.bucket === 'Overdue'),
    },
    { key: 'Converted', label: 'Converted', count: tabCounts.Converted },
    { key: 'Lost', label: 'Lost', count: tabCounts.Lost },
  ];

  const handleConvert = (lead: LeadRecord) => {
    setConvertTarget(lead);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'CRM & Activities' },
          { label: 'Leads' },
        ]}
        title="Leads & Follow-ups"
        description="Track prospects, manage due follow-ups, log calls, and convert qualified leads to customers."
        badge={<StatusPill tone="accent">{scopedLeads.length} Leads</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          can('leads', 'create') && (
            <Button
              size="sm"
              onClick={() => {
                setEditingLead(null);
                setEditorOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Lead
            </Button>
          )
        }
      />

      {/* Search, Status & Employee Filter */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'follow_ups_due'
                  ? 'Search due follow-ups by lead, subject, or employee...'
                  : 'Search lead name, company, mobile, source, or code...'
              }
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as LeadTabKey)}
              aria-label="Filter by lead status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              {tabs.map((tab) => (
                <option key={tab.key} value={tab.key}>
                  {tab.label} ({tab.count})
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Follow-ups Due View */}
      {activeTab === 'follow_ups_due' ? (
        <div className="space-y-3">
          {leadFollowUpsDue.length === 0 ? (
            <Card>
              <CardContent className="p-6">
                <EmptyState
                  icon={<Clock className="w-6 h-6" />}
                  title="No follow-ups due"
                  description="All lead follow-ups are completed. Schedule a follow-up from any lead or call log."
                />
              </CardContent>
            </Card>
          ) : (
            leadFollowUpsDue.map((fu) => (
              <Card
                key={fu.id}
                className={cn(
                  fu.bucket === 'Overdue' && 'border-rose-200 bg-rose-50/30'
                )}
              >
                <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusPill
                        tone={
                          fu.bucket === 'Overdue'
                            ? 'danger'
                            : fu.bucket === 'Due Today'
                            ? 'warning'
                            : 'info'
                        }
                      >
                        {fu.bucket === 'Overdue' ? (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Overdue
                          </span>
                        ) : (
                          fu.bucket
                        )}
                      </StatusPill>
                      {fu.lead && (
                        <StatusPill tone={LEAD_STATUS_TONE[fu.lead.status]} hideIcon>
                          Lead: {fu.lead.status}
                        </StatusPill>
                      )}
                      <span className="font-mono text-slate-600">
                        Due {fu.date}
                        {fu.time ? ` ${fu.time}` : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => fu.leadId && setViewingLeadId(fu.leadId)}
                        className="text-sm font-bold text-slate-900 hover:text-accent text-left"
                      >
                        {fu.leadName || fu.customerName}
                      </button>
                      {fu.lead?.mobileNumber && (
                        <span className="text-slate-500 font-mono">
                          • {fu.lead.mobileNumber}
                        </span>
                      )}
                    </div>

                    <p className="font-semibold text-slate-800">{fu.title}</p>
                    <p className="text-slate-600">{fu.description}</p>
                    <p className="text-slate-500">
                      Assigned to:{' '}
                      <span className="font-medium text-slate-700">
                        {fu.employeeName}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    {fu.leadId &&
                      fu.lead?.status !== 'Converted' &&
                      fu.lead?.status !== 'Lost' &&
                      can('calls', 'create') && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setCallLeadId(fu.leadId!)}
                          className="h-7 px-2.5 text-[11.5px] font-semibold border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/80 hover:border-emerald-300"
                        >
                          <PhoneCall className="w-3 h-3" />
                          Call
                        </Button>
                      )}
                    {can('leads', 'edit') && (
                      <Button
                        size="sm"
                        onClick={() => setCompletingFollowUp(fu)}
                        className="h-7 px-2.5 text-[11.5px] font-semibold"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Complete
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      ) : (
        /* Leads Table */
        <Card className="overflow-hidden">
          {filteredLeads.length === 0 ? (
            <CardContent className="p-6">
              <EmptyState
                icon={<UserPlus className="w-6 h-6" />}
                title={loading ? 'Loading leads...' : 'No leads found'}
                description={
                  loading
                    ? 'Fetching lead pipeline from the server.'
                    : 'Create a new lead or adjust your status/search filters.'
                }
              />
            </CardContent>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Lead Name</th>
                    <th className="py-3 px-4">Mobile Number</th>
                    <th className="py-3 px-4">Lead Source</th>
                    <th className="py-3 px-4">Assigned Employee</th>
                    <th className="py-3 px-4">Lead Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLeads.map((lead) => {
                    return (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setViewingLeadId(lead.id)}
                            className="text-left group"
                          >
                            <p className="font-semibold text-slate-900 group-hover:text-accent whitespace-nowrap">
                              {lead.leadName}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 text-xs whitespace-nowrap">
                          {lead.mobileNumber}
                        </td>
                        <td className="py-3 px-4 text-slate-700 text-xs whitespace-nowrap">
                          {lead.leadSource}
                        </td>
                        <td className="py-3 px-4 text-slate-700 text-xs font-medium whitespace-nowrap">
                          {lead.assignedEmployeeName}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusPill tone={LEAD_STATUS_TONE[lead.status]}>
                            {lead.status}
                          </StatusPill>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              title={`View ${lead.leadName}`}
                              aria-label={`View ${lead.leadName}`}
                              onClick={() => setViewingLeadId(lead.id)}
                              className="h-7 w-7 p-0 border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            {lead.status !== 'Converted' &&
                              lead.status !== 'Lost' &&
                              can('calls', 'create') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setCallLeadId(lead.id)}
                                  className="h-7 px-2.5 text-[11.5px] font-semibold border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/80 hover:border-emerald-300"
                                >
                                  <PhoneCall className="w-3 h-3" />
                                  Call
                                </Button>
                              )}
                            {lead.status !== 'Converted' &&
                              lead.status !== 'Lost' &&
                              can('leads', 'edit') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setScheduleLead(lead)}
                                  className="h-7 px-2.5 text-[11.5px] font-semibold border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80 hover:border-indigo-300"
                                >
                                  <Calendar className="w-3 h-3" />
                                  Follow-up
                                </Button>
                              )}
                            {lead.status === 'Qualified' && can('leads', 'edit') && (
                              <Button
                                size="sm"
                                onClick={() => handleConvert(lead)}
                              >
                                <UserCheck className="w-3 h-3" />
                                Convert
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* View Lead Modal */}
      <LeadViewModal
        lead={scopedLeads.find((l) => l.id === viewingLeadId) ?? null}
        onClose={() => setViewingLeadId(null)}
        onEdit={(leadToEdit) => {
          setEditingLead(leadToEdit);
          setEditorOpen(true);
        }}
        onUpdated={loadLeadsData}
      />

      {/* Create / Edit Lead Drawer */}
      <LeadEditorDrawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSaved={loadLeadsData}
        lead={editingLead}
      />

      {/* Log Call against Lead */}
      <CallLoggerDrawer
        open={Boolean(callLeadId)}
        onClose={() => setCallLeadId(null)}
        onSaved={loadLeadsData}
        initialTargetType="lead"
        initialLeadId={callLeadId ?? undefined}
        lockTarget
      />

      {/* Schedule Follow-up against Lead */}
      <ScheduleFollowUpDrawer
        open={Boolean(scheduleLead)}
        onClose={() => setScheduleLead(null)}
        onSaved={loadLeadsData}
        targetType="lead"
        leadId={scheduleLead?.id}
        entityName={
          scheduleLead
            ? scheduleLead.companyName
              ? `${scheduleLead.leadName} (${scheduleLead.companyName})`
              : scheduleLead.leadName
            : undefined
        }
        defaultEmployeeId={scheduleLead?.assignedEmployeeId}
      />

      {/* Complete Follow-up (and optionally schedule next) */}
      <CompleteFollowUpDrawer
        activity={completingFollowUp}
        onClose={() => setCompletingFollowUp(null)}
        onSaved={loadLeadsData}
        onScheduleNext={(completed) => {
          const lead = scopedLeads.find((l) => l.id === completed.leadId);
          if (lead) setScheduleLead(lead);
        }}
      />

      <ConvertLeadDrawer
        lead={convertTarget}
        onClose={() => setConvertTarget(null)}
        onConverted={loadLeadsData}
      />
    </div>
  );
};
