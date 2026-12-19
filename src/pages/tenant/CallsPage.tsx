import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Lock,
  PhoneCall,
  Plus,
  Search,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, deriveFollowUpStatus } from '@/data/crmOpsData';
import { CrmActivityRecord } from '@/types/erp';
import { CALL_OUTCOMES, CallLoggerDrawer } from '@/components/crm/CallLoggerDrawer';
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

interface CallDrawerState {
  open: boolean;
  targetType?: 'lead' | 'customer';
  leadId?: string;
  customerId?: string;
  lockTarget?: boolean;
}

export const CallsPage: React.FC = () => {
  const navigate = useNavigate();
  const allCalls = useAppStore((s) => s.tenantCalls[s.activeTenantId] ?? []);
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const { user, tenant, can, scopeOf, directReportIds } = usePermissions();

  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState<'all' | 'lead' | 'customer'>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');

  const [callDrawer, setCallDrawer] = useState<CallDrawerState>({ open: false });
  const [completingFollowUp, setCompletingFollowUp] = useState<CrmActivityRecord | null>(null);
  const [nextFollowUpTarget, setNextFollowUpTarget] = useState<{
    targetType: 'lead' | 'customer';
    leadId?: string;
    customerId?: string;
    entityName?: string;
    employeeId?: string;
  } | null>(null);

  const callScope = scopeOf('calls');
  const scopedCalls = useMemo(
    () => filterByDataScope(allCalls, user, callScope, directReportIds),
    [allCalls, user, callScope, directReportIds]
  );

  const employeeOptions = useMemo(() => {
    const map = new Map<string, string>();
    scopedCalls.forEach((c) => {
      if (!map.has(c.employeeId)) map.set(c.employeeId, c.employeeName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [scopedCalls]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedCalls.filter((c) => {
      const resolvedTarget = c.targetType ?? (c.leadId && !c.customerId ? 'lead' : 'customer');
      if (targetFilter !== 'all' && resolvedTarget !== targetFilter) return false;
      if (employeeFilter !== 'all' && c.employeeId !== employeeFilter) return false;
      if (outcomeFilter !== 'all' && c.outcome !== outcomeFilter) return false;
      if (dateFilter && (c.callDate ?? CRM_TODAY_DATE) !== dateFilter) return false;
      if (q) {
        const hay = `${c.customerName} ${c.leadName ?? ''} ${c.contactPerson} ${c.phone} ${c.remarks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedCalls, search, targetFilter, employeeFilter, outcomeFilter, dateFilter]);

  const activityById = useMemo(() => {
    const map = new Map<string, (typeof activities)[number]>();
    activities.forEach((a) => map.set(a.id, a));
    return map;
  }, [activities]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    targetFilter !== 'all' ||
    employeeFilter !== 'all' ||
    outcomeFilter !== 'all' ||
    Boolean(dateFilter);

  const clearFilters = () => {
    setSearch('');
    setTargetFilter('all');
    setEmployeeFilter('all');
    setOutcomeFilter('all');
    setDateFilter('');
  };

  if (!tenant || !user) return null;

  if (!can('calls', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Calls' }]}
          title="Calls"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Call Logs Restricted"
              description="Your role does not permit viewing communication logs."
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

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'CRM & Activities' },
          { label: 'Calls' },
        ]}
        title="Calls & Communication Log"
        description={`Log and track outbound & inbound calls across leads and customers in ${tenant.name}.`}
        badge={<StatusPill tone="accent">{filtered.length} Logs</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          can('calls', 'create') && (
            <Button size="sm" onClick={() => setCallDrawer({ open: true })}>
              <Plus className="w-3.5 h-3.5" />
              Log Call
            </Button>
          )
        }
      />

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by lead, customer, phone, or notes..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={targetFilter}
                onChange={(e) => setTargetFilter(e.target.value as 'all' | 'lead' | 'customer')}
                aria-label="Filter calls by record type"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">Leads & Customers</option>
                <option value="lead">Leads Only</option>
                <option value="customer">Customers Only</option>
              </select>
              <select
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                aria-label="Filter calls by employee"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Employees</option>
                {employeeOptions.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter calls by date"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              />
              {hasActiveFilters && (
                <Button size="sm" variant="ghost" onClick={clearFilters}>
                  Clear Filters
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            {['all', ...CALL_OUTCOMES].map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setOutcomeFilter(o)}
                className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  outcomeFilter === o
                    ? 'bg-accent text-white border-accent'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {o === 'all' ? 'All Outcomes' : o}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Calls Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<PhoneCall className="w-6 h-6" />}
              title="No matching call logs"
              description="Adjust your search or filters, or click Log Call to record a new call."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Lead / Customer</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Notes & Follow-up</th>
                  <th className="py-3 px-4">Logged By</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((c) => {
                  const linkedAct = c.linkedFollowUpActivityId
                    ? activityById.get(c.linkedFollowUpActivityId)
                    : undefined;
                  const fuDerived =
                    c.followUpCompleted || linkedAct?.status === 'Completed'
                      ? 'Completed'
                      : linkedAct
                      ? deriveFollowUpStatus(linkedAct, CRM_TODAY_DATE)
                      : c.followUpDate && c.followUpDate < CRM_TODAY_DATE
                      ? 'Overdue'
                      : c.followUpDate
                      ? 'Pending'
                      : null;

                  const isLeadCall =
                    (c.targetType === 'lead' || Boolean(c.leadId)) && !c.customerId;
                  const targetPath = isLeadCall
                    ? `/leads/${c.leadId}`
                    : c.customerId && c.customerId !== 'direct'
                    ? `/customers/${c.customerId}`
                    : null;
                  const displayTitle = isLeadCall
                    ? c.leadName || c.customerName
                    : c.customerName;

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <StatusPill tone={isLeadCall ? 'info' : 'accent'} hideIcon>
                              {isLeadCall ? 'Lead' : 'Customer'}
                            </StatusPill>
                            {targetPath ? (
                              <button
                                type="button"
                                onClick={() => navigate(targetPath)}
                                className="font-semibold text-slate-900 hover:text-accent text-left"
                              >
                                {displayTitle}
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-900">
                                {displayTitle}
                              </span>
                            )}
                          </div>
                          <p className="text-[13px] text-slate-600">
                            {c.contactPerson} • {c.phone}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill
                          tone={
                            c.outcome === 'Connected'
                              ? 'success'
                              : c.outcome === 'Call Back Required'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {c.outcome}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{c.durationLabel}</td>
                      <td className="py-3 px-4 text-slate-600 max-w-sm space-y-1.5">
                        <p className="line-clamp-2">{c.remarks || '—'}</p>
                        {c.followUpDate && fuDerived && (
                          <div className="flex items-center gap-2 flex-wrap">
                            <StatusPill
                              tone={
                                fuDerived === 'Completed'
                                  ? 'success'
                                  : fuDerived === 'Overdue'
                                  ? 'danger'
                                  : 'warning'
                              }
                            >
                              Follow-up {fuDerived}: {c.followUpDate}
                              {c.followUpTime ? ` ${c.followUpTime}` : ''}
                            </StatusPill>
                            {fuDerived !== 'Completed' &&
                              linkedAct &&
                              can('calls', 'edit') && (
                                <button
                                  type="button"
                                  onClick={() => setCompletingFollowUp(linkedAct)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Complete
                                </button>
                              )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-800">{c.employeeName}</p>
                        <p className="text-[13px] text-slate-600">
                          {c.callDate ?? CRM_TODAY_DATE} • {c.timestamp}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {can('calls', 'create') && (isLeadCall ? c.leadId : c.customerId) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setCallDrawer({
                                open: true,
                                targetType: isLeadCall ? 'lead' : 'customer',
                                leadId: isLeadCall ? c.leadId : undefined,
                                customerId: !isLeadCall ? c.customerId : undefined,
                                lockTarget: true,
                              })
                            }
                          >
                            <PhoneCall className="w-3 h-3" />
                            Call Again
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CallLoggerDrawer
        open={callDrawer.open}
        onClose={() => setCallDrawer({ open: false })}
        initialTargetType={callDrawer.targetType}
        initialLeadId={callDrawer.leadId}
        initialCustomerId={callDrawer.customerId}
        lockTarget={callDrawer.lockTarget}
      />

      <CompleteFollowUpDrawer
        activity={completingFollowUp}
        onClose={() => setCompletingFollowUp(null)}
        onScheduleNext={(completed) => {
          const isLead =
            completed.targetType === 'lead' ||
            (Boolean(completed.leadId) && !completed.customerId);
          setNextFollowUpTarget({
            targetType: isLead ? 'lead' : 'customer',
            leadId: isLead ? completed.leadId : undefined,
            customerId: !isLead ? completed.customerId : undefined,
            entityName: isLead
              ? completed.leadName || completed.customerName
              : completed.customerName,
            employeeId: completed.employeeId,
          });
        }}
      />

      <ScheduleFollowUpDrawer
        open={Boolean(nextFollowUpTarget)}
        onClose={() => setNextFollowUpTarget(null)}
        targetType={nextFollowUpTarget?.targetType ?? 'customer'}
        leadId={nextFollowUpTarget?.leadId}
        customerId={nextFollowUpTarget?.customerId}
        entityName={nextFollowUpTarget?.entityName}
        defaultEmployeeId={nextFollowUpTarget?.employeeId}
      />
    </div>
  );
};
