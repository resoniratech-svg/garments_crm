import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const datasets = useAppStore((s) => s.tenantDatasets[s.activeTenantId]);
  const balances = useAppStore((s) => s.tenantStockBalances[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const tasks = useAppStore((s) => s.tenantTasks[s.activeTenantId] ?? []);
  const calls = useAppStore((s) => s.tenantCalls[s.activeTenantId] ?? []);
  const visits = useAppStore((s) => s.tenantVisits[s.activeTenantId] ?? []);

  const { user, tenant, can, canSeeSensitive, hasCapability } = usePermissions();

  if (!tenant || !user) return null;

  if (!can('analytics', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Analytics' }]} title="Analytics" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Analytics Restricted" description="Your role does not permit viewing workspace analytics." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const role = user.roleCategory;
  const showSalesCharts =
    canSeeSensitive('revenue') &&
    (hasCapability('viewSalesReports') || role === 'company_super_admin' || role === 'sales_manager');

  const activityData = [
    { metric: 'Tasks', count: tasks.length },
    { metric: 'Calls', count: calls.length },
    { metric: 'Visits', count: visits.length },
    { metric: 'Active Staff', count: datasets?.kpis.activeEmployees ?? 0 },
  ];

  const warehouseStockData = warehouses.map((w) => {
    const whBalances = balances.filter((b) => b.warehouseId === w.id);
    return {
      warehouse: w.code,
      available: whBalances.reduce((s, b) => s + computeAvailableStock(b), 0),
      reserved: whBalances.reduce((s, b) => s + b.reserved, 0),
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Insights' }, { label: 'Analytics' }]}
        title="Workspace Analytics"
        description={`Interactive trends and comparative insights for ${tenant.name} (strictly scoped by role).`}
        badge={<StatusPill tone="accent" hideIcon>{activeTenantId.toUpperCase()}</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {showSalesCharts && datasets && (
          <>
            <Card className="lg:col-span-7">
              <CardHeader>
                <div>
                  <CardTitle>Revenue vs Collections ({tenant.currency})</CardTitle>
                  <CardDescription>6-month comparative trajectory</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={datasets.salesTrend} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: number) => fmt(v)} />
                    <Area type="monotone" dataKey="revenue" name="Revenue" stroke={tenant.theme.accent} fill={tenant.theme.accentSoft} strokeWidth={2} />
                    <Area type="monotone" dataKey="collections" name="Collections" stroke="#10B981" fill="transparent" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <div>
                  <CardTitle>Branch Revenue vs Target</CardTitle>
                  <CardDescription>Monthly performance per branch</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tenant.branches} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: number) => fmt(v)} />
                    <Bar dataKey="revenueMonthly" name="Achieved" fill={tenant.theme.accent} radius={[6, 6, 0, 0]} />
                    <Bar dataKey="targetMonthly" name="Target" fill="#CBD5E1" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </>
        )}

        <Card className="lg:col-span-6">
          <CardHeader>
            <div>
              <CardTitle>Operational Activity Volume</CardTitle>
              <CardDescription>Tasks, customer calls, and field visits in workspace</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activityData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="metric" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="count" name="Count" fill={tenant.theme.accent} radius={[6, 6, 0, 0]} barSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {can('inventory', 'view') && (
          <Card className="lg:col-span-6">
            <CardHeader>
              <div>
                <CardTitle>Warehouse Stock Distribution</CardTitle>
                <CardDescription>Unreserved available vs order-reserved units</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={warehouseStockData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="warehouse" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="available" name="Available" fill="#10B981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="reserved" name="Reserved" fill="#0EA5E9" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};
