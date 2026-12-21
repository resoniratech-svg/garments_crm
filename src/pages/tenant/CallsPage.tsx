import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Lock,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, deriveFollowUpStatus } from '@/data/crmOpsData';
import { CALL_OUTCOMES } from '@/components/crm/CallLoggerDrawer';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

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

  const callMetrics = useMemo(() => {
    const total = filtered.length;
    const connected = filtered.filter((c) => c.outcome === 'Connected').length;
    const missed = filtered.filter(
      (c) =>
        c.outcome === 'Not Connected' ||
        c.outcome === 'Not Reachable' ||
        c.outcome === 'Busy'
    ).length;
    const callback = filtered.filter((c) => c.outcome === 'Call Back Required').length;
    const connectRate = total > 0 ? Math.round((connected / total) * 100) : 0;
    return { total, connected, missed, callback, connectRate };
  }, [filtered]);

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
        description={`Audit outbound & inbound call activity logged from Leads and Customers in ${tenant.name}.`}
        badge={<StatusPill tone="accent">{filtered.length} Logs</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Live Call Analytics Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Calls Logged"
          value={callMetrics.total}
          delta={dateFilter ? dateFilter : 'All Dates'}
          deltaTone="neutral"
          subtitle="Filtered communication logs"
          icon={<PhoneCall className="w-4 h-4" />}
        />
        <StatCard
          label="Connected Calls"
          value={callMetrics.connected}
          delta={`${callMetrics.connectRate}% Connect Rate`}
          deltaTone={callMetrics.connectRate >= 50 ? 'positive' : 'neutral'}
          subtitle="Successful prospect & client conversations"
          icon={<PhoneIncoming className="w-4 h-4" />}
        />
        <StatCard
          label="Not Connected / Missed"
          value={callMetrics.missed}
          delta="Retry via Leads or Customers"
          deltaTone={callMetrics.missed > 0 ? 'warning' : 'neutral'}
          subtitle="Not connected, unreachable, or busy"
          icon={<PhoneMissed className="w-4 h-4" />}
        />
        <StatCard
          label="Call Back Required"
          value={callMetrics.callback}
          delta={callMetrics.callback > 0 ? 'Action Needed' : 'Clear'}
          deltaTone={callMetrics.callback > 0 ? 'warning' : 'positive'}
          subtitle="Requested follow-up callback"
          icon={<PhoneOutgoing className="w-4 h-4" />}
        />
      </div>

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
              description="Adjust your search or filters. Calls are logged directly from the Leads and Customers screens."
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
                        {targetPath && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => navigate(targetPath)}
                          >
                            View
                            <ArrowRight className="w-3 h-3" />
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
    </div>
  );
};
