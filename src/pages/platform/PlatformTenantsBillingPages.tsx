import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { PERMISSION_MATRIX_MODULES } from '@/services/permissions';
import { PLATFORM_DASHBOARD_DATA } from '@/data/platformData';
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

interface BackendPlatformCompany {
  id: string;
  slug: string;
  code: string;
  workspaceCode: string;
  name: string;
  displayName: string;
  legalName: string | null;
  region: string | null;
  status: 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  displayStatus: string;
  registeredAt: string | null;
  activatedAt: string | null;
  renewalDate: string | null;
  suspendedAt: string | null;
  activeUsers: number;
  currency: string;
  currencySymbol: string;
  mrr: number;
  enabledModulesCount: number;
  subscription: {
    planName: string;
    billingCycle: 'MONTHLY' | 'ANNUAL';
    subscriptionPrice: number;
    currency: string;
    seatsLimit: number;
    storageLimitGb: number;
    enabledModules: string[];
    renewalDate: string | null;
    status: string;
  } | null;
}

interface BackendCompanyMetadata extends BackendPlatformCompany {
  enabledModules: string[];
  companySuperAdmin: {
    name: string;
    email: string;
  } | null;
}

interface BackendPlatformPlan {
  id: string;
  code: string;
  name: string;
  seatLimit: number;
  storageLimitGb: number;
  monthlyFee: number;
  annualFee: number;
  monthlyFeePlaceholder: string;
  highlights: string[];
  includesMultiBranch: boolean;
  includesAdvancedAnalytics: boolean;
  isActive: boolean;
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

const formatCycle = (cycle?: string) => (cycle === 'ANNUAL' ? 'Annual' : 'Monthly');

export const PlatformCompaniesPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [companies, setCompanies] = useState<BackendPlatformCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inspectCo, setInspectCo] = useState<BackendPlatformCompany | null>(null);
  const [inspectMetadata, setInspectMetadata] = useState<BackendCompanyMetadata | null>(null);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<BackendPlatformCompany | null>(null);
  const [toggling, setToggling] = useState(false);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: BackendPlatformCompany[] }>(
        '/platform/companies?pageSize=100'
      );
      setCompanies(res.items ?? []);
    } catch (err) {
      addToast({
        title: 'Failed to load companies',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadCompanies();
  }, [loadCompanies]);

  const handleInspect = async (co: BackendPlatformCompany) => {
    setInspectCo(co);
    setInspectMetadata(null);
    setLoadingInspect(true);
    try {
      const meta = await apiRequest<BackendCompanyMetadata>(
        `/platform/companies/${co.id}/metadata`
      );
      setInspectMetadata(meta);
    } catch (err) {
      addToast({
        title: 'Failed to load company metadata',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoadingInspect(false);
    }
  };

  const handleToggleStatus = async (co: BackendPlatformCompany) => {
    setToggling(true);
    try {
      const nextStatus = co.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
      await apiRequest(`/platform/companies/${co.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      addToast({
        title: nextStatus === 'ACTIVE' ? `${co.name} reactivated` : `${co.name} suspended`,
        tone: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      });
      setConfirmToggle(null);
      await loadCompanies();
    } catch (err) {
      addToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setToggling(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'all' && c.displayStatus !== statusFilter) return false;
      if (q && !`${c.name} ${c.code} ${c.region ?? ''}`.toLowerCase().includes(q)) return false;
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
            <option value="Pending">Pending</option>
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
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading registered companies...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No matching companies found.
                  </td>
                </tr>
              ) : (
                filtered.map((co) => {
                  const price = co.subscription?.subscriptionPrice ?? co.mrr ?? 0;
                  const sym = co.currencySymbol || '$';
                  const cycle = formatCycle(co.subscription?.billingCycle);
                  const modCount = co.enabledModulesCount;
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
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{co.region ?? '—'}</td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {formatDate(co.renewalDate)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill tone={statusTone(co.displayStatus)}>{co.displayStatus}</StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleInspect(co)}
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
                            {co.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={Boolean(inspectCo)}
        onClose={() => {
          setInspectCo(null);
          setInspectMetadata(null);
        }}
        title={inspectCo?.name ?? ''}
        subtitle={inspectCo ? `${inspectCo.code} • ${inspectCo.region ?? 'Global'}` : undefined}
      >
        {inspectCo && (() => {
          const meta = inspectMetadata;
          const price = meta?.subscription?.subscriptionPrice ?? inspectCo.subscription?.subscriptionPrice ?? inspectCo.mrr;
          const sym = meta?.currencySymbol ?? inspectCo.currencySymbol ?? '$';
          const cycle = formatCycle(meta?.subscription?.billingCycle ?? inspectCo.subscription?.billingCycle);
          const enabledMods = meta?.enabledModules ?? inspectCo.subscription?.enabledModules ?? [];

          return (
            <div className="space-y-4 text-sm">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Tenant customers, employees, sales, and inventory remain isolated. Request Support Access for diagnostic sessions.</span>
              </div>
              {loadingInspect ? (
                <p className="py-6 text-center text-xs text-slate-500">Loading metadata...</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500 text-xs">Status</p>
                      <div className="mt-1">
                        <StatusPill tone={statusTone(meta?.displayStatus ?? inspectCo.displayStatus)}>
                          {meta?.displayStatus ?? inspectCo.displayStatus}
                        </StatusPill>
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
                        {meta?.legalName ?? inspectCo.legalName ?? inspectCo.name}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500 text-xs">Currency & Region</p>
                      <p className="font-semibold text-slate-900 mt-0.5">
                        {meta?.currency ?? inspectCo.currency ?? 'USD'} ({sym}) • {meta?.region ?? inspectCo.region ?? '—'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500 text-xs">Registered On</p>
                      <p className="font-semibold text-slate-900 mt-0.5">
                        {formatDate(meta?.registeredAt ?? inspectCo.registeredAt)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500 text-xs">Next Renewal</p>
                      <p className="font-semibold text-slate-900 mt-0.5">
                        {formatDate(meta?.renewalDate ?? inspectCo.renewalDate)}
                      </p>
                    </div>
                    {meta?.companySuperAdmin && (
                      <div className="col-span-2 p-3 rounded-xl border border-slate-200">
                        <p className="text-slate-500 text-xs">Company Super Admin</p>
                        <p className="font-semibold text-slate-900 mt-0.5">
                          {meta.companySuperAdmin.name} •{' '}
                          <span className="font-mono text-xs text-slate-600">
                            {meta.companySuperAdmin.email}
                          </span>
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
                </>
              )}
            </div>
          );
        })()}
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirmToggle)}
        onClose={() => !toggling && setConfirmToggle(null)}
        onConfirm={() => confirmToggle && handleToggleStatus(confirmToggle)}
        title={
          confirmToggle?.status === 'SUSPENDED'
            ? `Reactivate ${confirmToggle.name}?`
            : `Suspend ${confirmToggle?.name}?`
        }
        description={
          confirmToggle?.status === 'SUSPENDED'
            ? 'Restores workspace login access for all active users in this tenant.'
            : 'Temporarily blocks tenant workspace logins while preserving all records.'
        }
        confirmLabel={
          toggling
            ? 'Updating...'
            : confirmToggle?.status === 'SUSPENDED'
            ? 'Reactivate'
            : 'Suspend'
        }
        tone={confirmToggle?.status === 'SUSPENDED' ? 'primary' : 'danger'}
      />
    </div>
  );
};

export const PlatformPlansPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [plans, setPlans] = useState<BackendPlatformPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<BackendPlatformPlan | null>(null);
  const [saving, setSaving] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<BackendPlatformPlan[]>('/platform/plans');
      setPlans(data ?? []);
    } catch (err) {
      addToast({
        title: 'Failed to load plans',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const updated = await apiRequest<BackendPlatformPlan>(`/platform/plans/${editing.id}`, {
        method: 'PUT',
        body: {
          seatLimit: editing.seatLimit,
          storageLimitGb: editing.storageLimitGb,
        },
      });
      setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      addToast({ title: `${updated.name} plan updated`, tone: 'success' });
      setEditing(null);
    } catch (err) {
      addToast({
        title: 'Failed to update plan',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Plans & Features' }]}
        title="Subscription Plans & Feature Limits"
        description="Commercial tiers, seat allowances, storage quotas, and module entitlements."
        onNavigate={(to) => navigate(to)}
      />

      {loading ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading subscription plans...
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {plans.map((p) => (
            <Card key={p.id} className="flex flex-col justify-between">
              <CardHeader>
                <div>
                  <CardTitle>{p.name}</CardTitle>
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
                  {(p.highlights ?? []).map((h) => (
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
      )}

      <Drawer open={Boolean(editing)} onClose={() => !saving && setEditing(null)} title={`Edit ${editing?.name ?? ''} Limits`}>
        {editing && (
          <form onSubmit={handleSavePlan} className="space-y-4 text-sm">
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
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Plan Policy'}
              </Button>
            </ModalActions>
          </form>
        )}
      </Drawer>
    </div>
  );
};

export const PlatformSubscriptionsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [companies, setCompanies] = useState<BackendPlatformCompany[]>([]);
  const [plans, setPlans] = useState<BackendPlatformPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [compRes, planRes] = await Promise.all([
        apiRequest<{ items: BackendPlatformCompany[] }>('/platform/companies?pageSize=100'),
        apiRequest<BackendPlatformPlan[]>('/platform/plans'),
      ]);
      setCompanies(compRes.items ?? []);
      setPlans(planRes ?? []);
    } catch (err) {
      addToast({
        title: 'Failed to load subscriptions',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePlanChange = async (tenantId: string, planName: string) => {
    setBusyId(tenantId);
    try {
      await apiRequest(`/platform/companies/${tenantId}/subscription`, {
        method: 'PATCH',
        body: { planName },
      });
      addToast({ title: `Subscription changed to ${planName}`, tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Failed to update subscription',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (c: BackendPlatformCompany) => {
    setBusyId(c.id);
    try {
      const nextStatus = c.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
      await apiRequest(`/platform/companies/${c.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      addToast({
        title: nextStatus === 'ACTIVE' ? `${c.name} reactivated` : `${c.name} suspended`,
        tone: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Failed to update tenant status',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const planNames =
    plans.length > 0 ? plans.map((p) => p.name) : ['Starter', 'Growth', 'Scale', 'Enterprise'];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Subscriptions' }]}
        title="Tenant Subscriptions"
        description="Manage trials, renewals, upgrades/downgrades, and workspace suspension."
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
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading tenant subscriptions...
                  </td>
                </tr>
              ) : (
                companies.map((c) => {
                  const currentPlan = c.subscription?.planName ?? 'Starter';
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{c.code}</p>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">{currentPlan}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {formatDate(c.renewalDate)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill tone={statusTone(c.displayStatus)}>{c.displayStatus}</StatusPill>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={busyId === c.id}
                          value={currentPlan}
                          onChange={(e) => handlePlanChange(c.id, e.target.value)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
                        >
                          {planNames.map((pn) => (
                            <option key={pn} value={pn}>
                              {pn}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === c.id}
                          onClick={() => handleToggleStatus(c)}
                        >
                          {c.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PlatformUsagePage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const [companies, setCompanies] = useState<BackendPlatformCompany[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ items: BackendPlatformCompany[] }>(
          '/platform/companies?pageSize=100'
        );
        if (active) setCompanies(res.items ?? []);
      } catch (err) {
        if (active) {
          addToast({
            title: 'Failed to load usage summary',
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

  const totalSeats = companies.reduce((s, c) => s + (c.activeUsers ?? 0), 0);
  const totalAllocatedStorage = companies.reduce(
    (s, c) => s + (c.subscription?.storageLimitGb ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Usage' }]}
        title="Platform Usage & Telemetry"
        description="Aggregate seat consumption, storage allocation, and API throughput across tenants."
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Active Tenant Seats"
          value={loading ? '—' : totalSeats}
          icon={<Building2 className="w-4 h-4" />}
        />
        <StatCard
          label="Allocated Storage Quota"
          value={loading ? '—' : `${totalAllocatedStorage.toLocaleString()} GB`}
          icon={<CreditCard className="w-4 h-4" />}
        />
        <StatCard
          label="API Requests (24h)"
          value={PLATFORM_DASHBOARD_DATA.summary.apiRequests24h}
          icon={<Activity className="w-4 h-4" />}
        />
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
