import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Eye,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

interface DashboardCompanyRow {
  id: string;
  slug: string;
  code: string;
  workspaceCode: string;
  name: string;
  displayName: string;
  legalName: string | null;
  region: string | null;
  status: string;
  displayStatus: string;
  currency: string;
  currencySymbol: string;
  planName: string;
  mrr: number;
  activeUsers: number;
  userCount: number;
  enabledModulesCount: number;
  renewalDate: string | null;
  registeredAt: string | null;
  activatedAt: string | null;
}

interface DashboardAuditRow {
  id: string;
  category: string | null;
  outcome: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  createdAt: string;
  platformAdmin: { id: string; fullName: string; email: string } | null;
  targetTenant: {
    id: string;
    workspaceCode: string;
    profile: { displayName: string } | null;
  } | null;
}

interface PlatformDashboardPayload {
  kpis: {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    expiringSoonCount: number;
    pendingCompanies: number;
    suspendedCompanies: number;
    closedCompanies: number;
    totalActiveTenantUsers: number;
    mrrTotal: number;
    supportAccessQueueCount: number;
    pendingSupportCount: number;
    activeSupportCount: number;
  };
  recentCompanies: DashboardCompanyRow[];
  recentAuditLogs: DashboardAuditRow[];
}

interface CompanyMetadataPayload {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  region: string | null;
  displayStatus: string;
  registeredAt: string | null;
  renewalDate: string | null;
  activeUsers: number;
  enabledModules: string[];
}

const statusTone = (status: string) => {
  switch (status) {
    case 'Active':
      return 'success' as const;
    case 'Trial':
      return 'info' as const;
    case 'Expiring Soon':
    case 'Pending':
      return 'warning' as const;
    case 'Suspended':
    case 'Closed':
      return 'danger' as const;
    default:
      return 'neutral' as const;
  }
};

const formatDate = (val?: string | null) => {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? val
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatDateTime = (val?: string | null) => {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? val
    : d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
};

export const PlatformDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [dashboard, setDashboard] = useState<PlatformDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCompany, setSelectedCompany] = useState<DashboardCompanyRow | null>(null);
  const [selectedMetadata, setSelectedMetadata] = useState<CompanyMetadataPayload | null>(null);
  const [loadingMetadata, setLoadingMetadata] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<PlatformDashboardPayload>('/platform/dashboard');
        if (active) setDashboard(res);
      } catch (err) {
        if (active) {
          addToast({
            title: 'Failed to load platform dashboard',
            description: err instanceof ApiError ? err.message : 'Unexpected server error',
            tone: 'error',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [addToast]);

  const handleInspectCompany = async (co: DashboardCompanyRow) => {
    setSelectedCompany(co);
    setSelectedMetadata(null);
    setLoadingMetadata(true);
    try {
      const meta = await apiRequest<CompanyMetadataPayload>(
        `/platform/companies/${co.id}/metadata`
      );
      setSelectedMetadata(meta);
    } catch (err) {
      addToast({
        title: 'Could not load company metadata',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoadingMetadata(false);
    }
  };

  const kpis = dashboard?.kpis;
  const recentCompanies = dashboard?.recentCompanies ?? [];
  const recentAuditLogs = dashboard?.recentAuditLogs ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Resonira Platform Console' },
          { label: 'Dashboard' },
        ]}
        title="Platform Control Overview"
        description="Monitor registered companies, onboarding, support access, and platform governance."
        badge={<StatusPill tone="accent">Tenant Data Isolated</StatusPill>}
      />

      {/* Isolation Policy Banner */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-indigo-950">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            <strong>Zero-Visibility Boundary:</strong> Platform Super Admins manage companies, module access, and governance only. Tenant customers, employees, orders, and financials remain inaccessible unless a time-boxed Support Access request is approved.
          </span>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Total Registered Companies"
          value={loading ? '—' : (kpis?.totalCompanies ?? 0)}
          delta={`${kpis?.activeCompanies ?? 0} Active`}
          deltaTone="positive"
          subtitle={`${kpis?.trialCompanies ?? 0} Trial • ${kpis?.suspendedCompanies ?? 0} Suspended`}
          icon={<Building2 className="w-4 h-4" />}
          onClick={() => navigate('/platform/companies')}
        />
        <StatCard
          label="Active Companies"
          value={loading ? '—' : (kpis?.activeCompanies ?? 0)}
          delta={`${kpis?.expiringSoonCount ?? 0} Expiring Soon`}
          deltaTone={(kpis?.expiringSoonCount ?? 0) > 0 ? 'warning' : 'neutral'}
          subtitle="Operational tenant workspaces"
          icon={<CheckCircle2 className="w-4 h-4" />}
          onClick={() => navigate('/platform/companies')}
        />
        <StatCard
          label="Support Access Queue"
          value={loading ? '—' : (kpis?.supportAccessQueueCount ?? 0)}
          delta={`${kpis?.pendingSupportCount ?? 0} Pending`}
          deltaTone={(kpis?.pendingSupportCount ?? 0) > 0 ? 'warning' : 'positive'}
          subtitle="Time-boxed diagnostic sessions"
          icon={<KeyRound className="w-4 h-4" />}
          onClick={() => navigate('/platform/support-access')}
        />
      </div>

      {/* Bottom Tables: Tenant Directory Preview & Platform Activity */}
      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-5">
        <Card className="2xl:col-span-7 overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Recent Registrations & Key Tenants</CardTitle>
              <CardDescription>Click a row to inspect company metadata (business data stays hidden)</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/platform/companies')}>
              View all
            </Button>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-2.5 px-3">Company</th>
                  <th className="py-2.5 px-3">Region</th>
                  <th className="py-2.5 px-3">Renewal</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      Loading tenant workspaces...
                    </td>
                  </tr>
                ) : recentCompanies.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      No registered tenant companies yet.
                    </td>
                  </tr>
                ) : (
                  recentCompanies.slice(0, 5).map((co) => (
                    <tr key={co.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-900">{co.name}</p>
                        <p className="text-[13px] text-slate-600">{co.code}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{co.region ?? '—'}</td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {formatDate(co.renewalDate)}
                      </td>
                      <td className="py-3 px-3">
                        <StatusPill tone={statusTone(co.displayStatus)}>{co.displayStatus}</StatusPill>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleInspectCompany(co)}
                          title={`Inspect ${co.name} metadata`}
                          aria-label={`Inspect ${co.name}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="2xl:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Recent Platform Governance Activity</CardTitle>
              <CardDescription>Provisioning, company status & support-access logs</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/platform/audit-log')}>
              Audit log
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <p className="py-6 text-center text-xs text-slate-500">Loading recent activity...</p>
            ) : recentAuditLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No platform governance logs recorded yet.</p>
            ) : (
              recentAuditLogs.slice(0, 5).map((act) => {
                const targetLabel =
                  act.targetTenant?.profile?.displayName ??
                  act.targetTenant?.workspaceCode ??
                  'Platform';
                const actorLabel = act.platformAdmin?.fullName ?? 'System';
                return (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusPill tone="neutral" hideIcon>
                          {act.category ?? 'Governance'}
                        </StatusPill>
                        <span className="text-xs font-semibold text-slate-900">{targetLabel}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{act.action}</p>
                      <p className="text-[13px] text-slate-600 mt-1">
                        {actorLabel} • {formatDateTime(act.createdAt)}
                      </p>
                    </div>
                    <StatusPill
                      tone={
                        act.outcome === 'Flagged' || act.outcome === 'Failed'
                          ? 'warning'
                          : act.outcome === 'Approved'
                          ? 'info'
                          : 'success'
                      }
                    >
                      {act.outcome}
                    </StatusPill>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tenant Metadata Quick Drawer */}
      <Drawer
        open={Boolean(selectedCompany)}
        onClose={() => {
          setSelectedCompany(null);
          setSelectedMetadata(null);
        }}
        title={selectedCompany ? `${selectedCompany.name} — Metadata` : ''}
        subtitle={
          selectedCompany
            ? `${selectedCompany.code} • ${selectedCompany.region ?? 'Global'}`
            : ''
        }
        footer={
          selectedCompany && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  addToast({
                    title: 'Support access request required',
                    description: `To view ${selectedCompany.name}'s workspace, submit an audited Support Access request.`,
                    tone: 'warning',
                  });
                  setSelectedCompany(null);
                  navigate('/platform/support-access');
                }}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Request Support Access
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setSelectedCompany(null);
                  setSelectedMetadata(null);
                }}
              >
                Close
              </Button>
            </>
          )
        }
      >
        {selectedCompany && (
          <div className="space-y-4 text-sm">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 flex items-start gap-2.5 text-amber-900">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Tenant business records (customers, employees, sales, inventory, and financials) are hidden from Platform Console by default.
              </span>
            </div>
            {loadingMetadata ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Loading workspace metadata...
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Status</p>
                  <div className="mt-1">
                    <StatusPill
                      tone={statusTone(selectedMetadata?.displayStatus ?? selectedCompany.displayStatus)}
                    >
                      {selectedMetadata?.displayStatus ?? selectedCompany.displayStatus}
                    </StatusPill>
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Active Users</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                    {selectedMetadata?.activeUsers ?? selectedCompany.activeUsers}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Subscribed Modules</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                    {selectedMetadata
                      ? selectedMetadata.enabledModules.length
                      : selectedCompany.enabledModulesCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Region</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {selectedMetadata?.region ?? selectedCompany.region ?? '—'}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Registered On</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {formatDate(selectedMetadata?.registeredAt ?? selectedCompany.registeredAt)}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500">Next Renewal</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    {formatDate(selectedMetadata?.renewalDate ?? selectedCompany.renewalDate)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
