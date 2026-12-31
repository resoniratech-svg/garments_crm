import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Lock, TrendingUp } from 'lucide-react';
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
import { apiRequest } from '@/services/apiClient';
import {
  BackendStockBalancePayload,
  backendBalanceToFrontend,
} from '@/services/catalogInventoryMapper';
import {
  BackendWarehousePayload,
  backendWarehouseToOrgWarehouse,
  unwrapUsersList,
  UsersListResponse,
} from '@/services/rbacMapper';
import type { OrgWarehouse, StockBalanceRecord } from '@/types/erp';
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

interface BackendAnalyticsPayload {
  kpis: {
    confirmedOrdersValue: number;
    collectedPaymentsValue: number;
    callsLogged: number;
    totalVisits: number;
    completedVisits: number;
    delayedVisits: number;
  };
  leaderboard: Array<{
    userId: string;
    employeeName: string;
    ordersCount: number;
    ordersValue: number;
  }>;
  charts: {
    dailyRevenueTrend: Array<{ date: string; amount: number }>;
    quotationsByStatus: Array<{ status: string; count: number; amount: number }>;
    leadsFunnel: Array<{ status: string; count: number }>;
    activeTargets: Array<{ id: string; name: string; periodType: string; targetAmount: number }>;
  };
}

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, canSeeSensitive, hasCapability } = usePermissions();
  const canViewAnalytics = can('analytics', 'view');

  const [analytics, setAnalytics] = useState<BackendAnalyticsPayload | null>(null);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [tasksCount, setTasksCount] = useState(0);
  const [staffCount, setStaffCount] = useState(0);

  const loadAnalytics = useCallback(async () => {
    if (!canViewAnalytics) return;
    try {
      const [aRes, bRes, wRes, tRes, uRes] = await Promise.allSettled([
        apiRequest<BackendAnalyticsPayload>('/reports/analytics'),
        can('inventory', 'view')
          ? apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100')
          : Promise.resolve({ items: [] }),
        can('inventory', 'view')
          ? apiRequest<BackendWarehousePayload[] | { items?: BackendWarehousePayload[] }>('/warehouses')
          : Promise.resolve<BackendWarehousePayload[]>([]),
        can('tasks', 'view')
          ? apiRequest<{ pagination?: { total: number }; items?: unknown[] }>('/tasks?pageSize=1')
          : Promise.resolve<{ pagination?: { total: number }; items?: unknown[] }>({ pagination: { total: 0 }, items: [] }),
        can('employees', 'view')
          ? apiRequest<UsersListResponse>('/users?pageSize=100')
          : Promise.resolve<UsersListResponse>([]),
      ]);

      if (aRes.status === 'fulfilled') setAnalytics(aRes.value);
      if (bRes.status === 'fulfilled') {
        setBalances((bRes.value.items ?? []).map(backendBalanceToFrontend));
      }
      if (wRes.status === 'fulfilled') {
        const wItems = Array.isArray(wRes.value) ? wRes.value : wRes.value.items ?? [];
        setWarehouses(wItems.map(backendWarehouseToOrgWarehouse));
      }
      if (tRes.status === 'fulfilled') {
        setTasksCount(tRes.value.pagination?.total ?? tRes.value.items?.length ?? 0);
      }
      if (uRes.status === 'fulfilled') {
        const usersVal = uRes.value;
        setStaffCount(
          Array.isArray(usersVal)
            ? usersVal.length
            : unwrapUsersList(usersVal).length
        );
      }
    } catch (err) {
      addToast({
        title: 'Failed to load analytics',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewAnalytics, can, addToast]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  if (!tenant || !user) return null;

  if (!canViewAnalytics) {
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

  const trendData = (analytics?.charts.dailyRevenueTrend ?? []).map((p) => ({
    period: p.date,
    revenue: p.amount,
  }));

  const targetChartData = (analytics?.charts.activeTargets ?? []).map((t) => ({
    name: t.name.slice(0, 14),
    targetAmount: t.targetAmount,
  }));

  const activityData = [
    { metric: 'Tasks', count: tasksCount },
    { metric: 'Calls', count: analytics?.kpis.callsLogged ?? 0 },
    { metric: 'Visits', count: analytics?.kpis.totalVisits ?? 0 },
    { metric: 'Active Staff', count: staffCount },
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
        badge={<StatusPill tone="accent" hideIcon>{tenant.code}</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {showSalesCharts && (
          <>
            <Card className="lg:col-span-7">
              <CardHeader>
                <div>
                  <CardTitle>Confirmed Revenue Trend ({tenant.currency})</CardTitle>
                  <CardDescription>Daily confirmed sales order trajectory</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                {trendData.length === 0 ? (
                  <EmptyState
                    icon={<TrendingUp className="w-5 h-5" />}
                    title="No revenue data in period"
                    description="Confirm sales orders to populate revenue trend."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(v: number) => fmt(v)} />
                      <Area type="monotone" dataKey="revenue" name="Revenue" stroke={tenant.theme.accent} fill={tenant.theme.accentSoft} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <div>
                  <CardTitle>Active Sales Targets</CardTitle>
                  <CardDescription>Configured revenue quotas across teams and stores</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                {targetChartData.length === 0 ? (
                  <EmptyState
                    icon={<BarChart3 className="w-5 h-5" />}
                    title="No active targets"
                    description="Assign sales targets to visualize quotas."
                  />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={targetChartData} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(v: number) => fmt(v)} />
                      <Bar dataKey="targetAmount" name="Target" fill={tenant.theme.accent} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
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
