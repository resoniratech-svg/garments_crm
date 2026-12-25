import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '@/store/useAppStore';
import { PERMISSION_MATRIX_MODULES } from '@/services/permissions';
import { PLATFORM_DASHBOARD_DATA } from '@/data/platformData';
import { PlatformCompanyRecord, PlatformPlanDef } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Drawer,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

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

export const PlatformCompaniesPage: React.FC = () => {
  const navigate = useNavigate();
  const companies = useAppStore((s) => s.platformCompanies);
  const tenants = useAppStore((s) => s.tenants);
  const tenantEmployees = useAppStore((s) => s.tenantEmployees);
  const togglePlatformCompanyStatus = useAppStore((s) => s.togglePlatformCompanyStatus);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inspectCo, setInspectCo] = useState<PlatformCompanyRecord | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<PlatformCompanyRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (q && !`${c.name} ${c.code} ${c.region}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [companies, search, statusFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Companies' }]}
        title="Registered Tenant Companies"
        description="Provision, inspect metadata, and activate or suspend workspaces without exposing tenant business records."
        badge={<StatusPill tone="accent">{companies.length} Workspaces</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company name, code, or region..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <select aria-label="Filter companies by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800">
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Trial">Trial</option>
            <option value="Expiring Soon">Expiring Soon</option>
            <option value="Suspended">Suspended</option>
          </select>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Company & Code</th>
                <th className="py-3 px-4">Subscription</th>
                <th className="py-3 px-4">Modules</th>
                <th className="py-3 px-4">Region</th>
                <th className="py-3 px-4">Renewal</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((co) => {
                const tCfg = tenants[co.id];
                const price = tCfg?.subscriptionPrice ?? co.mrr;
                const sym = tCfg?.currencySymbol ?? '$';
                const cycle = tCfg?.billingCycle ?? 'Monthly';
                const modCount = tCfg?.enabledModules?.length ?? PERMISSION_MATRIX_MODULES.length;
                return (
                  <tr key={co.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{co.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{co.code}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap tabular-nums">
                      {sym}{price.toLocaleString()} / {cycle}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {modCount} module{modCount === 1 ? '' : 's'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{co.region}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{co.renewalDate}</td>
                    <td className="py-3 px-4"><StatusPill tone={statusTone(co.status)}>{co.status}</StatusPill></td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectCo(co)}
                          title={`Inspect ${co.name} metadata`}
                          aria-label={`Inspect ${co.name}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmToggle(co)}
                        >
                          {co.status === 'Suspended' ? 'Reactivate' : 'Suspend'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={Boolean(inspectCo)}
        onClose={() => setInspectCo(null)}
        title={inspectCo?.name ?? ''}
        subtitle={inspectCo ? `${inspectCo.code} • ${inspectCo.region}` : undefined}
      >
        {inspectCo && (() => {
          const tCfg = tenants[inspectCo.id];
          const csa = (tenantEmployees[inspectCo.id] ?? []).find(
            (e) => e.roleCategory === 'company_super_admin'
          );
          const price = tCfg?.subscriptionPrice ?? inspectCo.mrr;
          const sym = tCfg?.currencySymbol ?? '$';
          const cycle = tCfg?.billingCycle ?? 'Monthly';
          const enabledMods = tCfg?.enabledModules ?? PERMISSION_MATRIX_MODULES.map((m) => m.key);

          return (
            <div className="space-y-4 text-sm">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Tenant customers, employees, sales, and inventory remain isolated. Request Support Access for diagnostic sessions.</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Status</p>
                  <div className="mt-1">
                    <StatusPill tone={statusTone(inspectCo.status)}>{inspectCo.status}</StatusPill>
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Subscription</p>
                  <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                    {sym}{price.toLocaleString()} / {cycle}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Legal Entity</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {tCfg?.legalName ?? inspectCo.name}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Currency & Region</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {tCfg?.currency ?? 'USD'} ({sym}) • {inspectCo.region}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Registered On</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{inspectCo.registeredAt}</p>
                </div>
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="text-slate-500 text-xs">Next Renewal</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{inspectCo.renewalDate}</p>
                </div>
                {csa && (
                  <div className="col-span-2 p-3 rounded-xl border border-slate-200">
                    <p className="text-slate-500 text-xs">Company Super Admin</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {csa.name} • <span className="font-mono text-xs text-slate-600">{csa.email}</span>
                    </p>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  Subscribed Modules ({enabledMods.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {enabledMods.map((modKey) => {
                    const label =
                      PERMISSION_MATRIX_MODULES.find((m) => m.key === modKey)?.label ?? modKey;
                    return (
                      <StatusPill key={modKey} tone="info" hideIcon>
                        {label}
                      </StatusPill>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirmToggle)}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && togglePlatformCompanyStatus(confirmToggle.id)}
        title={
          confirmToggle?.status === 'Suspended'
            ? `Reactivate ${confirmToggle.name}?`
            : `Suspend ${confirmToggle?.name}?`
        }
        description={
          confirmToggle?.status === 'Suspended'
            ? 'Restores workspace login access for all active users in this tenant.'
            : 'Temporarily blocks tenant workspace logins while preserving all records.'
        }
        confirmLabel={confirmToggle?.status === 'Suspended' ? 'Reactivate' : 'Suspend'}
        tone={confirmToggle?.status === 'Suspended' ? 'primary' : 'danger'}
      />
    </div>
  );
};

export const PlatformPlansPage: React.FC = () => {
  const navigate = useNavigate();
  const plans = useAppStore((s) => s.platformPlans);
  const updatePlatformPlanDef = useAppStore((s) => s.updatePlatformPlanDef);

  const [editing, setEditing] = useState<PlatformPlanDef | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Plans & Features' }]}
        title="Subscription Plans & Feature Limits"
        description="Placeholder commercial tiers, seat allowances, storage quotas, and module entitlements."
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {plans.map((p) => (
          <Card key={p.id} className="flex flex-col justify-between">
            <CardHeader>
              <div>
                <CardTitle>{p.id}</CardTitle>
                <CardDescription>{p.monthlyFeePlaceholder}</CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setEditing({ ...p })}>
                <Edit3 className="w-3.5 h-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p>Seat Limit: <strong className="tabular-nums">{p.seatLimit} users</strong></p>
                <p>Storage Quota: <strong className="tabular-nums">{p.storageLimitGb} GB</strong></p>
              </div>
              <ul className="space-y-1.5">
                {p.highlights.map((h) => (
                  <li key={h} className="flex items-center gap-1.5 text-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    {h}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>

      <Drawer open={Boolean(editing)} onClose={() => setEditing(null)} title={`Edit ${editing?.id ?? ''} Limits`}>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updatePlatformPlanDef(editing);
              setEditing(null);
            }}
            className="space-y-4 text-sm"
          >
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Seat Limit</label>
              <input
                type="number"
                min={5}
                value={editing.seatLimit}
                onChange={(e) => setEditing({ ...editing, seatLimit: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Storage Quota (GB)</label>
              <input
                type="number"
                min={5}
                value={editing.storageLimitGb}
                onChange={(e) => setEditing({ ...editing, storageLimitGb: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
              />
            </div>
            <ModalActions>
              <ModalCancelButton />
              <Button type="submit">Save Plan Policy</Button>
            </ModalActions>
          </form>
        )}
      </Drawer>
    </div>
  );
};

export const PlatformSubscriptionsPage: React.FC = () => {
  const navigate = useNavigate();
  const companies = useAppStore((s) => s.platformCompanies);
  const updateCompanySubscriptionPlan = useAppStore((s) => s.updateCompanySubscriptionPlan);
  const togglePlatformCompanyStatus = useAppStore((s) => s.togglePlatformCompanyStatus);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Subscriptions' }]}
        title="Tenant Subscriptions"
        description="Manage trials, renewals, upgrades/downgrades, and workspace suspension (placeholder data only)."
        onNavigate={(to) => navigate(to)}
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Tenant</th>
                <th className="py-3 px-4">Current Plan</th>
                <th className="py-3 px-4">Renewal Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Change Tier</th>
                <th className="py-3 px-4 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    <p className="text-[11px] font-mono text-slate-500">{c.code}</p>
                  </td>
                  <td className="py-3 px-4 font-bold text-slate-900">{c.plan}</td>
                  <td className="py-3 px-4 font-mono text-slate-600">{c.renewalDate}</td>
                  <td className="py-3 px-4"><StatusPill tone={statusTone(c.status)}>{c.status}</StatusPill></td>
                  <td className="py-3 px-4">
                    <select
                      value={c.plan}
                      onChange={(e) =>
                        updateCompanySubscriptionPlan(
                          c.id,
                          e.target.value as PlatformCompanyRecord['plan']
                        )
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
                    >
                      <option value="Starter">Starter</option>
                      <option value="Growth">Growth</option>
                      <option value="Scale">Scale</option>
                      <option value="Enterprise">Enterprise</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => togglePlatformCompanyStatus(c.id)}
                    >
                      {c.status === 'Suspended' ? 'Reactivate' : 'Suspend'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PlatformUsagePage: React.FC = () => {
  const navigate = useNavigate();
  const companies = useAppStore((s) => s.platformCompanies);

  const totalSeats = companies.reduce((s, c) => s + c.activeUsers, 0);
  const totalStorage = companies.reduce((s, c) => s + c.storageGb, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Usage' }]}
        title="Platform Usage & Telemetry"
        description="Aggregate seat consumption, storage allocation, and API throughput across tenants."
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Tracked Demo Seats" value={totalSeats} icon={<Building2 className="w-4 h-4" />} />
        <StatCard label="Tracked Storage" value={`${totalStorage.toFixed(1)} GB`} icon={<CreditCard className="w-4 h-4" />} />
        <StatCard label="API Requests (24h)" value={PLATFORM_DASHBOARD_DATA.summary.apiRequests24h} icon={<Activity className="w-4 h-4" />} />
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Monthly API Calls (Millions)</CardTitle>
            <CardDescription>Platform-wide gateway volume across all active workspaces</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={PLATFORM_DASHBOARD_DATA.usageTrend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <Tooltip />
              <Bar dataKey="apiCallsMillions" name="API Calls (M)" fill="#4F46E5" radius={[6, 6, 0, 0]} barSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
};
