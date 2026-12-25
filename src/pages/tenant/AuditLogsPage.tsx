import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ScrollText, Search } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const AuditLogsPage: React.FC = () => {
  const navigate = useNavigate();
  const auditLogs = useAppStore((s) => s.tenantAuditLogs[s.activeTenantId] ?? []);
  const { tenant, can } = usePermissions();

  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');

  const modules = useMemo(
    () => ['all', ...Array.from(new Set(auditLogs.map((a) => a.module)))],
    [auditLogs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((a) => {
      if (moduleFilter !== 'all' && a.module !== moduleFilter) return false;
      if (outcomeFilter !== 'all' && a.outcome !== outcomeFilter) return false;
      if (q) {
        const hay = `${a.userName} ${a.action} ${a.module} ${a.recordRef} ${a.changeSummary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, moduleFilter, outcomeFilter, search]);

  if (!tenant) return null;

  if (!can('audit_logs', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Audit Logs' }]} title="Audit Logs" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Audit Logs Restricted" description="Your role does not permit viewing security and transaction audit logs." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Administration' }, { label: 'Audit Logs' }]}
        title="Tenant Audit Logs"
        description={`Immutable read-only audit trail covering exports, role changes, approvals, settings, and transactions in ${tenant.name}.`}
        badge={<StatusPill tone="neutral" hideIcon>Read-Only • {auditLogs.length} Events</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, action, record reference, or summary..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select aria-label="Filter by module" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800">
              {modules.map((m) => (
                <option key={m} value={m}>{m === 'all' ? 'All Modules' : m}</option>
              ))}
            </select>
            <select aria-label="Filter by outcome" value={outcomeFilter} onChange={(e) => setOutcomeFilter(e.target.value)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800">
              <option value="all">All Outcomes</option>
              <option value="Success">Success</option>
              <option value="Approved">Approved</option>
              <option value="Exported">Exported</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<ScrollText className="w-6 h-6" />} title="No audit events match filters" description="Events from reports exports, settings, and approvals appear here automatically." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Date & Time</th>
                  <th className="py-3 px-3">User</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Module</th>
                  <th className="py-3 px-3">Record</th>
                  <th className="py-3 px-3">Action</th>
                  <th className="py-3 px-3">Summary</th>
                  <th className="py-3 px-4">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                      {a.timestamp}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                      {a.userName}
                    </td>
                    <td className="py-3 px-3 text-[13px] text-slate-600 whitespace-nowrap">
                      {a.userRole}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusPill tone="neutral" hideIcon>{a.module}</StatusPill>
                    </td>
                    <td className="py-3 px-3 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                      {a.recordRef}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                      {a.action}
                    </td>
                    <td className="py-3 px-3 text-[13px] text-slate-600 max-w-[280px] truncate" title={a.changeSummary}>
                      {a.changeSummary}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill
                        tone={
                          a.outcome === 'Blocked'
                            ? 'danger'
                            : a.outcome === 'Exported'
                            ? 'info'
                            : 'success'
                        }
                      >
                        {a.outcome}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
