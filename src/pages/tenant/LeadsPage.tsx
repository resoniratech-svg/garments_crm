import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  PhoneCall,
  Plus,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, deriveFollowUpStatus } from '@/data/crmOpsData';
import { CrmActivityRecord, LeadRecord, LeadStatus } from '@/types/erp';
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
  const allLeads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const { user, tenant, can, scopeOf, directReportIds } = usePermissions();

  const [activeTab, setActiveTab] = useState<LeadTabKey>('all');
  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);

  const [callLeadId, setCallLeadId] = useState<string | null>(null);
  const [scheduleLead, setScheduleLead] = useState<LeadRecord | null>(null);
  const [convertTarget, setConvertTarget] = useState<LeadRecord | null>(null);
  const [completingFollowUp, setCompletingFollowUp] = useState<CrmActivityRecord | null>(null);

  const leadScope = scopeOf('leads');
  const scopedLeads = useMemo(
    () => filterByDataScope(allLeads, user, leadScope, directReportIds),
    [allLeads, user, leadScope, directReportIds]
  );

  // Map leadId -> next pending/overdue follow-up (earliest date)
  const nextFollowUpByLead = useMemo(() => {
    const map = new Map<
      string,
      CrmActivityRecord & { derivedStatus: 'Pending' | 'Overdue' | 'Completed' }
    >();
    activities
      .filter((a) => a.type === 'follow_up' && a.leadId)
      .forEach((a) => {
        const derivedStatus = deriveFollowUpStatus(a, CRM_TODAY_DATE);
        if (derivedStatus === 'Completed') return;
        const existing = map.get(a.leadId!);
        if (!existing || a.date < existing.date) {
          map.set(a.leadId!, { ...a, derivedStatus });
        }
      });
    return map;
  }, [activities]);

  // All open (pending/overdue/upcoming) follow-ups linked to Leads (and also any open CRM follow-ups for Follow-ups Due view)
  const leadFollowUpsDue = useMemo(() => {
    const leadIds = new Set(scopedLeads.map((l) => l.id));
    return activities
      .filter((a) => {
        if (a.type !== 'follow_up') return false;
        const derived = deriveFollowUpStatus(a, CRM_TODAY_DATE);
        if (derived === 'Completed') return false;
        if (a.leadId) return leadIds.has(a.leadId);
        return false;
      })
      .map((a) => {
        const derivedStatus = deriveFollowUpStatus(a, CRM_TODAY_DATE);
        const bucket: 'Overdue' | 'Due Today' | 'Upcoming' =
          a.date < CRM_TODAY_DATE
            ? 'Overdue'
            : a.date === CRM_TODAY_DATE
            ? 'Due Today'
            : 'Upcoming';
        const lead = scopedLeads.find((l) => l.id === a.leadId);
        return { ...a, derivedStatus, bucket, lead };
      })
      .filter((a) => {
        if (ownerFilter !== 'all' && a.employeeId !== ownerFilter) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return `${a.title} ${a.description} ${a.leadName ?? ''} ${a.employeeName}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [activities, scopedLeads, ownerFilter, search]);

  const ownerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    scopedLeads.forEach((l) => {
      if (!seen.has(l.assignedEmployeeId)) {
        seen.set(l.assignedEmployeeId, l.assignedEmployeeName);
      }
    });
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [scopedLeads]);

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
      if (ownerFilter !== 'all' && l.assignedEmployeeId !== ownerFilter) return false;
      if (q) {
        const hay = `${l.leadName} ${l.companyName ?? ''} ${l.mobileNumber} ${l.leadSource} ${l.code} ${l.assignedEmployeeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedLeads, activeTab, ownerFilter, search]);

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

      {/* Pipeline & Follow-ups Due Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors',
                active
                  ? 'bg-accent text-white border-accent shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-full text-[11px] tabular-nums',
                  active
                    ? 'bg-white/20 text-white'
                    : tab.highlightDanger
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-slate-100 text-slate-600'
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Employee Filter */}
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
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            aria-label="Filter by assigned employee"
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
          >
            <option value="all">All Assigned Employees</option>
            {ownerOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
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
                        onClick={() => fu.leadId && navigate(`/leads/${fu.leadId}`)}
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
                    {fu.leadId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/leads/${fu.leadId}`)}
                      >
                        Open Lead
                      </Button>
                    )}
                    {fu.leadId && can('calls', 'create') && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setCallLeadId(fu.leadId!)}
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        Call
                      </Button>
                    )}
                    {can('leads', 'edit') && (
                      <Button
                        size="sm"
                        onClick={() => setCompletingFollowUp(fu)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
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
                title="No leads found"
                description="Create a new lead or adjust your status/search filters."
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
                    <th className="py-3 px-4">Next Follow-up Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLeads.map((lead) => {
                    const nextFu = nextFollowUpByLead.get(lead.id);
                    const isOverdue = nextFu?.derivedStatus === 'Overdue';
                    return (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => navigate(`/leads/${lead.id}`)}
                            className="text-left group"
                          >
                            <p className="font-semibold text-slate-900 group-hover:text-accent">
                              {lead.leadName}
                            </p>
                            <p className="text-[12.5px] text-slate-500">
                              {lead.companyName ? `${lead.companyName} • ` : ''}
                              <span className="font-mono">{lead.code}</span>
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 text-xs">
                          {lead.mobileNumber}
                        </td>
                        <td className="py-3 px-4 text-slate-700 text-xs">
                          {lead.leadSource}
                        </td>
                        <td className="py-3 px-4 text-slate-700 text-xs font-medium">
                          {lead.assignedEmployeeName}
                        </td>
                        <td className="py-3 px-4">
                          <StatusPill tone={LEAD_STATUS_TONE[lead.status]}>
                            {lead.status}
                          </StatusPill>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {nextFu ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={cn(
                                  'font-mono font-medium',
                                  isOverdue ? 'text-rose-700' : 'text-slate-700'
                                )}
                              >
                                {nextFu.date}
                              </span>
                              <StatusPill
                                tone={isOverdue ? 'danger' : 'warning'}
                                hideIcon
                              >
                                {isOverdue ? 'Overdue' : 'Pending'}
                              </StatusPill>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => navigate(`/leads/${lead.id}`)}
                            >
                              View
                              <ArrowRight className="w-3 h-3" />
                            </Button>
                            {lead.status !== 'Converted' &&
                              lead.status !== 'Lost' &&
                              can('calls', 'create') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setCallLeadId(lead.id)}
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

      {/* Create / Edit Lead Drawer */}
      <LeadEditorDrawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        lead={editingLead}
      />

      {/* Log Call against Lead */}
      <CallLoggerDrawer
        open={Boolean(callLeadId)}
        onClose={() => setCallLeadId(null)}
        initialTargetType="lead"
        initialLeadId={callLeadId ?? undefined}
        lockTarget
      />

      {/* Schedule Follow-up against Lead */}
      <ScheduleFollowUpDrawer
        open={Boolean(scheduleLead)}
        onClose={() => setScheduleLead(null)}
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
        onScheduleNext={(completed) => {
          const lead = scopedLeads.find((l) => l.id === completed.leadId);
          if (lead) setScheduleLead(lead);
        }}
      />

      <ConvertLeadDrawer
        lead={convertTarget}
        onClose={() => setConvertTarget(null)}
      />
    </div>
  );
};
