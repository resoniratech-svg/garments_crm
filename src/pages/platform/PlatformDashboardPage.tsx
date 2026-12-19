import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Building2,
  CreditCard,
  Eye,
  KeyRound,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
  const [selectedCompany, setSelectedCompany] = useState<PlatformCompanyRecord | null>(null);
  const [supportDrawerOpen, setSupportDrawerOpen] = useState(false);

  const data = PLATFORM_DASHBOARD_DATA;
  const totalCompaniesCount = data.summary.totalCompanies + Math.max(0, platformCompanies.length - data.companies.length);
  const activeCompaniesCount = data.summary.activeCompanies + Math.max(0, platformCompanies.filter((c) => c.status === 'Active').length - data.companies.filter((c) => c.status === 'Active').length);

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

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Resonira Platform Console' },
          { label: 'Dashboard' },
        ]}
        title="Platform Control Overview"
        description="Monitor tenant subscriptions, seat consumption, and governance across Resonira ERP."
        badge={<StatusPill tone="accent">Tenant Data Isolated</StatusPill>}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSupportDrawerOpen(true)}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Support Access Queue ({data.supportAccessRequests.length})
            </Button>
            <Button
              size="sm"
              onClick={() => {
                navigate('/platform/onboarding');
                addToast({
                  title: 'Tenant Onboarding',
                  description: 'Full guided provisioning wizard opens in Phase 2.',
                  tone: 'info',
                });
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Onboard Company
            </Button>
          </>
        }
      />

      {/* Isolation Policy Banner */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-indigo-950">
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            <strong>Zero-Visibility Boundary:</strong> Platform Super Admins manage companies, plans, and usage telemetry only. Tenant customers, employees, orders, and financials remain inaccessible unless a time-boxed Support Access request is approved.
          </span>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Registered Companies"
          value={totalCompaniesCount}
          delta={`${activeCompaniesCount} Active`}
          deltaTone="positive"
          subtitle={`${data.summary.trialCompanies} Trial • ${data.summary.suspendedCompanies} Suspended`}
          icon={<Building2 className="w-4 h-4" />}
          onClick={() => navigate('/platform/companies')}
        />
        <StatCard
          label="Active Subscriptions"
          value={activeCompaniesCount}
          delta={`${data.summary.expiringSoonSubscriptions} Expiring Soon`}
          deltaTone="neutral"
          subtitle="Across 4 commercial tiers"
          icon={<CreditCard className="w-4 h-4" />}
          onClick={() => navigate('/platform/subscriptions')}
        />
        <StatCard
          label="Provisioned User Seats"
          value={data.summary.totalPlatformSeats.toLocaleString()}
          delta="+6.4% MoM"
          deltaTone="positive"
          subtitle={`${data.summary.storageAllocatedTb} TB allocated`}
          icon={<Users className="w-4 h-4" />}
          onClick={() => navigate('/platform/usage')}
        />
        <StatCard
          label="24h API Throughput"
          value={data.summary.apiRequests24h}
          delta="99.98% Uptime"
          deltaTone="positive"
          subtitle="Multi-region SaaS gateway"
          icon={<Activity className="w-4 h-4" />}
          onClick={() => navigate('/platform/usage')}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Platform Growth & Seat Utilization</CardTitle>
              <CardDescription>Active tenant user seats across the last 6 months</CardDescription>
            </div>
            <StatusPill tone="info" hideIcon>
              Global Telemetry
            </StatusPill>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.usageTrend} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="platUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#4F46E5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="activeUsers"
                  name="Active Seats"
                  stroke="#4F46E5"
                  strokeWidth={2.2}
                  fill="url(#platUsers)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Subscription Plan Distribution</CardTitle>
              <CardDescription>Companies grouped by active commercial tier</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.planDistribution} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="plan" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Companies" radius={[6, 6, 0, 0]} barSize={36}>
                  {data.planDistribution.map((entry) => (
                    <Cell key={entry.plan} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Tables: Tenant Directory Preview & Platform Activity */}
      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-5">
        <Card className="2xl:col-span-7 overflow-hidden">
          <CardHeader>
            <div>
              <CardTitle>Recent Registrations & Key Tenants</CardTitle>
              <CardDescription>Click a row to inspect subscription metadata (business data stays hidden)</CardDescription>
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
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Seats</th>
                  <th className="py-2.5 px-3">Renewal</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {platformCompanies.map((co) => (
                  <tr key={co.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-900">{co.name}</p>
                      <p className="text-[13px] text-slate-600">
                        {co.code} • {co.region}
                      </p>
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-700 whitespace-nowrap">{co.plan}</td>
                    <td className="py-3 px-3 tabular-nums text-slate-700 whitespace-nowrap">
                      {co.activeUsers}/{co.seatLimit}
                    </td>
                    <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{co.renewalDate}</td>
                    <td className="py-3 px-3">
                      <StatusPill tone={statusTone(co.status)}>{co.status}</StatusPill>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="whitespace-nowrap"
                        onClick={() => setSelectedCompany(co)}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Metadata
                      </Button>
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
              <CardDescription>Provisioning, subscription & support-access logs</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/platform/audit-log')}>
              Audit log
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {platformAuditLog.map((act) => (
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
        title={selectedCompany?.name ?? ''}
        subtitle={
          selectedCompany
            ? `${selectedCompany.code} • Region ${selectedCompany.region}`
            : undefined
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
                  setSupportDrawerOpen(true);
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
                <p className="text-slate-500">Subscription Plan</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">{selectedCompany.plan}</p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusPill tone={statusTone(selectedCompany.status)}>
                    {selectedCompany.status}
                  </StatusPill>
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Active Seats</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                  {selectedCompany.activeUsers} / {selectedCompany.seatLimit}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200">
                <p className="text-slate-500">Storage Used</p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                  {selectedCompany.storageGb} GB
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

      {/* Support Access Drawer */}
      <Drawer
        open={supportDrawerOpen}
        onClose={() => setSupportDrawerOpen(false)}
        title="Audited Support Access Requests"
        subtitle="Time-boxed, tenant-approved support access sessions"
      >
        <div className="space-y-3">
          {data.supportAccessRequests.map((req) => (
            <div key={req.id} className="p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{req.tenantName}</span>
                <StatusPill tone={req.status === 'Active' ? 'success' : 'warning'}>
                  {req.status}
                </StatusPill>
              </div>
              <p className="text-slate-600">{req.reason}</p>
              <div className="pt-2 border-t border-slate-100 text-[13px] text-slate-600 space-y-0.5">
                <p>Requested by: {req.requestedBy}</p>
                <p>Approver: {req.approver}</p>
                <p>Time limit: {req.durationMinutes} mins • {req.expiresAt}</p>
              </div>
            </div>
          ))}
        </div>
      </Drawer>
    </div>
  );
};
