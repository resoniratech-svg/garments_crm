import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Eye,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { PLATFORM_DASHBOARD_DATA } from '@/data/platformData';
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
import { PlatformCompanyRecord } from '@/types/erp';

export const PlatformDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const platformCompanies = useAppStore((s) => s.platformCompanies);
  const platformAuditLog = useAppStore((s) => s.platformAuditLog);
  const tenants = useAppStore((s) => s.tenants);
  const [selectedCompany, setSelectedCompany] = useState<PlatformCompanyRecord | null>(null);

  const data = PLATFORM_DASHBOARD_DATA;
  const totalCompaniesCount = platformCompanies.length;
  const activeCompaniesCount = platformCompanies.filter((c) => c.status === 'Active').length;
  const trialCompaniesCount = platformCompanies.filter((c) => c.status === 'Trial').length;
  const suspendedCompaniesCount = platformCompanies.filter((c) => c.status === 'Suspended').length;
  const expiringSoonCount = platformCompanies.filter((c) => c.status === 'Expiring Soon').length;
  const pendingSupportCount = data.supportAccessRequests.filter((r) => r.status !== 'Active').length;

  const statusTone = (status: PlatformCompanyRecord['status']) => {
    switch (status) {
      case 'Active':
        return 'success';
      case 'Trial':
        return 'info';
      case 'Expiring Soon':
        return 'warning';
      case 'Suspended':
        return 'danger';
    }
  };

  const selectedTenantConfig = selectedCompany ? tenants[selectedCompany.id] : undefined;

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
          value={totalCompaniesCount}
          delta={`${activeCompaniesCount} Active`}
          deltaTone="positive"
          subtitle={`${trialCompaniesCount} Trial • ${suspendedCompaniesCount} Suspended`}
          icon={<Building2 className="w-4 h-4" />}
          onClick={() => navigate('/platform/companies')}
        />
        <StatCard
          label="Active Companies"
          value={activeCompaniesCount}
          delta={`${expiringSoonCount} Expiring Soon`}
          deltaTone={expiringSoonCount > 0 ? 'warning' : 'neutral'}
          subtitle="Operational tenant workspaces"
          icon={<CheckCircle2 className="w-4 h-4" />}
          onClick={() => navigate('/platform/companies')}
        />
        <StatCard
          label="Support Access Queue"
          value={data.supportAccessRequests.length}
          delta={`${pendingSupportCount} Pending`}
          deltaTone={pendingSupportCount > 0 ? 'warning' : 'positive'}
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
                {platformCompanies.slice(0, 5).map((co) => (
                  <tr key={co.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-900">{co.name}</p>
                      <p className="text-[13px] text-slate-600">{co.code}</p>
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{co.region}</td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{co.renewalDate}</td>
                    <td className="py-3 px-3">
                      <StatusPill tone={statusTone(co.status)}>{co.status}</StatusPill>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedCompany(co)}
                        title={`Inspect ${co.name} metadata`}
                        aria-label={`Inspect ${co.name}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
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
            {platformAuditLog.slice(0, 5).map((act) => (
              <div
                key={act.id}
                className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusPill tone="neutral" hideIcon>
                      {act.category}
                    </StatusPill>
                    <span className="text-xs font-semibold text-slate-900">{act.targetTenant}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{act.action}</p>
                  <p className="text-[13px] text-slate-600 mt-1">
                    {act.actor} • {act.timestamp}
                  </p>
                </div>
                <StatusPill
                  tone={
                    act.outcome === 'Flagged'
                      ? 'warning'
                      : act.outcome === 'Approved'
                      ? 'info'
                      : 'success'
                  }
                >
                  {act.outcome}
                </StatusPill>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Tenant Metadata Quick Drawer */}
      <Drawer
        open={Boolean(selectedCompany)}
        onClose={() => setSelectedCompany(null)}
        title={selectedCompany ? `${selectedCompany.name} — Metadata` : ''}
        subtitle={selectedCompany ? `${selectedCompany.code} • ${selectedCompany.region}` : ''}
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
              <Button size="sm" onClick={() => setSelectedCompany(null)}>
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
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusPill tone={statusTone(selectedCompany.status)}>
                    {selectedCompany.status}
                  </StatusPill>
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Active Users</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                  {selectedCompany.activeUsers}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Subscribed Modules</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                  {selectedTenantConfig ? selectedTenantConfig.enabledModules.length : 'All'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Region</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {selectedCompany.region}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Registered On</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {selectedCompany.registeredAt}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Next Renewal</p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">
                  {selectedCompany.renewalDate}
                </p>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
