import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Eye,
  Lock,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCallLogPayload,
  type BackendCustomerPayload,
  type BackendLeadPayload,
  backendCallToFrontend,
  backendCustomerToFrontend,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import { getTodayIsoDate } from '@/utils/gps';
import { CallLogRecord, CustomerRecord, LeadRecord } from '@/types/erp';
import { CALL_OUTCOMES } from '@/components/crm/CallLoggerDrawer';
import { LeadViewModal } from '@/components/crm/LeadViewModal';
import { LeadEditorDrawer } from '@/components/crm/LeadEditorDrawer';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';
import { CustomerEditorDrawer } from '@/components/crm/CustomerEditorDrawer';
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
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can } = usePermissions();
  const canViewCalls = can('calls', 'view');

  const [scopedCalls, setScopedCalls] = useState<CallLogRecord[]>([]);
  const [allLeads, setAllLeads] = useState<LeadRecord[]>([]);
  const [allCustomers, setAllCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState<'all' | 'lead' | 'customer'>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');

  const [viewingLeadId, setViewingLeadId] = useState<string | null>(null);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [leadEditorOpen, setLeadEditorOpen] = useState(false);

  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [customerEditorOpen, setCustomerEditorOpen] = useState(false);

  const loadCallsData = useCallback(async () => {
    if (!canViewCalls) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [callRes, leadRes, custRes] = await Promise.all([
        apiRequest<{ items: BackendCallLogPayload[] }>('/calls?pageSize=100'),
        apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100').catch(() => ({
          items: [],
        })),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
          items: [],
        })),
      ]);
      setScopedCalls((callRes.items ?? []).map(backendCallToFrontend));
      setAllLeads((leadRes.items ?? []).map(backendLeadToFrontend));
      setAllCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
    } catch (err) {
      addToast({
        title: 'Failed to load call logs',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewCalls, addToast]);

  useEffect(() => {
    loadCallsData();
  }, [loadCallsData]);

  const filtered = useMemo(() => {
    const todayIso = getTodayIsoDate();
    const q = search.trim().toLowerCase();
    return scopedCalls.filter((c) => {
      const resolvedTarget = c.targetType ?? (c.leadId && !c.customerId ? 'lead' : 'customer');
      if (targetFilter !== 'all' && resolvedTarget !== targetFilter) return false;
      if (outcomeFilter !== 'all' && c.outcome !== outcomeFilter) return false;
      if (dateFilter && (c.callDate ?? todayIso) !== dateFilter) return false;
      if (q) {
        const hay = `${c.customerName} ${c.leadName ?? ''} ${c.contactPerson} ${c.phone} ${c.remarks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedCalls, search, targetFilter, outcomeFilter, dateFilter]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    targetFilter !== 'all' ||
    outcomeFilter !== 'all' ||
    Boolean(dateFilter);

  const clearFilters = () => {
    setSearch('');
    setTargetFilter('all');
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
        description="Audit outbound & inbound call activity logged from Leads and Customers."
        badge={<StatusPill tone="accent">{filtered.length} Logs</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Live Call Analytics Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Calls Logged"
          value={callMetrics.total}
          icon={<PhoneCall className="w-4 h-4" />}
        />
        <StatCard
          label="Connected Calls"
          value={callMetrics.connected}
          icon={<PhoneIncoming className="w-4 h-4" />}
        />
        <StatCard
          label="Not Connected / Missed"
          value={callMetrics.missed}
          icon={<PhoneMissed className="w-4 h-4" />}
        />
        <StatCard
          label="Call Back Required"
          value={callMetrics.callback}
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
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value)}
                aria-label="Filter calls by outcome"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Outcomes</option>
                {CALL_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {o}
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
        </CardContent>
      </Card>

      {/* Calls Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<PhoneCall className="w-6 h-6" />}
              title={loading ? 'Loading call logs...' : 'No matching call logs'}
              description={
                loading
                  ? 'Fetching communication history from server.'
                  : 'Adjust your search or filters. Calls are logged directly from the Leads and Customers screens.'
              }
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Lead / Customer</th>
                  <th className="py-3 px-4">Logged By</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Notes & Follow-up</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((c) => {
                  const todayIso = getTodayIsoDate();
                  const fuDerived = c.followUpCompleted
                    ? 'Completed'
                    : c.followUpDate && c.followUpDate < todayIso
                    ? 'Overdue'
                    : c.followUpDate
                    ? 'Pending'
                    : null;

                  const isLeadCall =
                    (c.targetType === 'lead' || Boolean(c.leadId)) && !c.customerId;
                  const canOpenModal = Boolean(
                    isLeadCall ? c.leadId : c.customerId && c.customerId !== 'direct'
                  );
                  const openRecordModal = () => {
                    if (isLeadCall && c.leadId) {
                      setViewingLeadId(c.leadId);
                    } else if (c.customerId && c.customerId !== 'direct') {
                      setViewingCustomerId(c.customerId);
                    }
                  };
                  const displayTitle =
                    c.contactPerson ||
                    (isLeadCall ? c.leadName || c.customerName : c.customerName);

                  const timeOnly = c.timestamp.replace(/^(Today|Yesterday),\s*/i, '');
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {canOpenModal ? (
                              <button
                                type="button"
                                onClick={openRecordModal}
                                className="font-semibold text-slate-900 hover:text-accent text-left leading-snug"
                              >
                                {displayTitle}
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-900 leading-snug">
                                {displayTitle}
                              </span>
                            )}
                            <span className="text-[11px] font-medium text-slate-400">
                              • {isLeadCall ? 'Lead' : 'Customer'}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-slate-500">
                            {c.phone}
                          </p>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="text-xs font-semibold text-slate-800 leading-snug">
                          {c.employeeName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {c.callDate ?? todayIso} • {timeOnly}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            c.outcome === 'Connected'
                              ? 'text-emerald-700'
                              : c.outcome === 'Call Back Required'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {c.outcome}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {c.durationLabel}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-xs space-y-1">
                        <p className="line-clamp-2">{c.remarks || '—'}</p>
                        {c.followUpDate && fuDerived && (
                          <p
                            className={`text-[11px] font-medium whitespace-nowrap ${
                              fuDerived === 'Completed'
                                ? 'text-emerald-700'
                                : fuDerived === 'Overdue'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            Follow-up {fuDerived}: {c.followUpDate}
                            {c.followUpTime ? ` ${c.followUpTime}` : ''}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canOpenModal && (
                          <Button
                            size="sm"
                            variant="outline"
                            title={`View ${displayTitle}`}
                            aria-label={`View ${displayTitle}`}
                            onClick={openRecordModal}
                            className="h-7 w-7 p-0 border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5"
                          >
                            <Eye className="w-3.5 h-3.5" />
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

      <LeadViewModal
        lead={allLeads.find((l) => l.id === viewingLeadId) ?? null}
        onClose={() => setViewingLeadId(null)}
        onEdit={(leadToEdit) => {
          setEditingLead(leadToEdit);
          setLeadEditorOpen(true);
        }}
        onUpdated={loadCallsData}
      />

      <LeadEditorDrawer
        open={leadEditorOpen}
        onClose={() => setLeadEditorOpen(false)}
        onSaved={loadCallsData}
        lead={editingLead}
      />

      <CustomerViewModal
        customer={allCustomers.find((cust) => cust.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
        onEdit={(custToEdit) => {
          setEditingCustomer(custToEdit);
          setCustomerEditorOpen(true);
        }}
        onUpdated={loadCallsData}
      />

      <CustomerEditorDrawer
        open={customerEditorOpen}
        onClose={() => setCustomerEditorOpen(false)}
        onSaved={loadCallsData}
        editingCustomer={editingCustomer}
      />
    </div>
  );
};
