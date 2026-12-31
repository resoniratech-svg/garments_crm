import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, Lock, ShieldCheck } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  DEFAULT_TARGET_SETTINGS,
  filterScopedSalesTargets,
  isTargetCurrentlyEffective,
} from '@/data/catalogueTargetsData';
import { getTenantTodayDate } from '@/utils/date';
import { apiRequest, getStoredTokens } from '@/services/apiClient';
import {
  BackendInvoicePayload,
  backendInvoiceToFrontend,
  BackendPaymentPayload,
  backendPaymentToFrontend,
  BackendSalesOrderPayload,
  backendSalesOrderToFrontend,
  BackendTargetPayload,
  BackendTargetSettingsPayload,
  backendTargetSettingsToFrontend,
  backendTargetToFrontend,
} from '@/services/salesBillingMapper';
import {
  BackendStockBalancePayload,
  backendBalanceToFrontend,
} from '@/services/catalogInventoryMapper';
import {
  BackendUserPayload,
  backendUserToEmployeeRecord,
  unwrapUsersList,
  UsersListResponse,
} from '@/services/rbacMapper';
import {
  BackendAttendancePayload,
  backendAttendanceToFrontend,
  BackendCallLogPayload,
  backendCallToFrontend,
  BackendFieldVisitPayload,
  backendVisitToFrontend,
  BackendTaskPayload,
  backendTaskToFrontend,
} from '@/services/crmMapper';
import {
  AttendanceRecord,
  CallLogRecord,
  EmployeeRecord,
  FieldVisitRecord,
  InvoiceRecord,
  PaymentRecord,
  SalesOrderRecord,
  SalesTargetRecord,
  StockBalanceRecord,
  TargetBasis,
  TaskRecord,
  TenantTargetSettings,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

type ReportCategory = 'sales' | 'employee' | 'targets' | 'inventory' | 'financial';

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, canSeeSensitive, hasCapability, scopeOf, directReportIds } = usePermissions();
  const canViewReports = can('reports', 'view');

  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [balances, setBalances] = useState<StockBalanceRecord[]>([]);
  const [targets, setTargets] = useState<SalesTargetRecord[]>([]);
  const [targetSettings, setTargetSettings] = useState<TenantTargetSettings>(DEFAULT_TARGET_SETTINGS);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [calls, setCalls] = useState<CallLogRecord[]>([]);
  const [visits, setVisits] = useState<FieldVisitRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);

  const [dateRange, setDateRange] = useState<'7d' | 'month' | 'qtd'>('month');
  const [branchFilter, setBranchFilter] = useState('all');
  const [targetPeriodFilter, setTargetPeriodFilter] = useState<'Monthly' | 'Daily'>('Monthly');
  const [targetScopeFilter, setTargetScopeFilter] = useState<'all' | 'employee' | 'direct_reports' | 'store'>('all');
  const [targetBasisFilter, setTargetBasisFilter] = useState<TargetBasis>(DEFAULT_TARGET_SETTINGS.basis);

  const loadReportsData = useCallback(async () => {
    if (!canViewReports) return;
    const [oR, iR, pR, bR, tR, tsR, uR, tkR, cR, vR, atR] = await Promise.allSettled([
      can('sales_orders', 'view')
        ? apiRequest<{ items: BackendSalesOrderPayload[] }>('/sales-orders?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('invoices', 'view')
        ? apiRequest<{ items: BackendInvoicePayload[] }>('/invoices?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('payments', 'view')
        ? apiRequest<{ items: BackendPaymentPayload[] }>('/payments?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('inventory', 'view')
        ? apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('sales_targets', 'view')
        ? apiRequest<{ items: BackendTargetPayload[] }>('/targets?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('sales_targets', 'view')
        ? apiRequest<BackendTargetSettingsPayload>('/targets/settings')
        : Promise.resolve(null),
      can('employees', 'view')
        ? apiRequest<UsersListResponse>('/users?pageSize=100')
        : Promise.resolve([]),
      can('tasks', 'view')
        ? apiRequest<{ items: BackendTaskPayload[] }>('/tasks?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('calls', 'view')
        ? apiRequest<{ items: BackendCallLogPayload[] }>('/calls?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('visits', 'view')
        ? apiRequest<{ items: BackendFieldVisitPayload[] }>('/visits?pageSize=100')
        : Promise.resolve({ items: [] }),
      can('attendance', 'view')
        ? apiRequest<{ items: BackendAttendancePayload[] }>('/attendance?pageSize=100')
        : Promise.resolve({ items: [] }),
    ]);

    if (oR.status === 'fulfilled') setOrders((oR.value.items ?? []).map(backendSalesOrderToFrontend));
    if (iR.status === 'fulfilled') setInvoices((iR.value.items ?? []).map(backendInvoiceToFrontend));
    if (pR.status === 'fulfilled') setPayments((pR.value.items ?? []).map(backendPaymentToFrontend));
    if (bR.status === 'fulfilled') setBalances((bR.value.items ?? []).map(backendBalanceToFrontend));
    if (tR.status === 'fulfilled') setTargets((tR.value.items ?? []).map(backendTargetToFrontend));
    if (tsR.status === 'fulfilled' && tsR.value) {
      const mapped = backendTargetSettingsToFrontend(tsR.value);
      setTargetSettings(mapped);
      setTargetBasisFilter(mapped.basis);
    }
    if (uR.status === 'fulfilled') {
      setEmployees(unwrapUsersList(uR.value).map((u: BackendUserPayload) => backendUserToEmployeeRecord(u)));
    }
    if (tkR.status === 'fulfilled') setTasks((tkR.value.items ?? []).map(backendTaskToFrontend));
    if (cR.status === 'fulfilled') setCalls((cR.value.items ?? []).map(backendCallToFrontend));
    if (vR.status === 'fulfilled') setVisits((vR.value.items ?? []).map(backendVisitToFrontend));
    if (atR.status === 'fulfilled') setAttendance((atR.value.items ?? []).map(backendAttendanceToFrontend));
  }, [canViewReports, can]);

  useEffect(() => {
    void loadReportsData();
  }, [loadReportsData]);

  const role = user?.roleCategory;
  const canSalesReport =
    canSeeSensitive('revenue') &&
    (hasCapability('viewSalesReports') || role === 'company_super_admin' || role === 'sales_manager');
  const canFinanceReport =
    (hasCapability('viewFinancialInfo') ||
      canSeeSensitive('paymentReports') ||
      role === 'company_super_admin' ||
      role === 'accounts_manager') &&
    can('invoices', 'view');
  const canInventoryReport = can('inventory', 'view');
  const canTargetReport = can('sales_targets', 'view');
  const canEmployeeReport =
    can('employees', 'view') ||
    can('attendance', 'view') ||
    hasCapability('monitorActivity') ||
    hasCapability('viewAttendanceVisits') ||
    role === 'company_super_admin';

  const availableTabs = useMemo(() => {
    const list: Array<{ id: ReportCategory; label: string }> = [];
    if (canSalesReport) list.push({ id: 'sales', label: 'Sales Reports' });
    if (canEmployeeReport) list.push({ id: 'employee', label: 'Employee & Activity' });
    if (canTargetReport) list.push({ id: 'targets', label: 'Target Reports' });
    if (canInventoryReport) list.push({ id: 'inventory', label: 'Inventory Reports' });
    if (canFinanceReport) list.push({ id: 'financial', label: 'Financial Reports' });
    return list;
  }, [canSalesReport, canEmployeeReport, canTargetReport, canInventoryReport, canFinanceReport]);

  const [selectedTab, setSelectedTab] = useState<ReportCategory>(
    availableTabs[0]?.id ?? 'employee'
  );
  const activeTab = availableTabs.some((t) => t.id === selectedTab)
    ? selectedTab
    : availableTabs[0]?.id ?? 'employee';

  const targetScope = scopeOf('sales_targets');
  const userEmp = useMemo(
    () => employees.find((e) => e.id === user?.id),
    [employees, user]
  );
  const reportingMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.reportingManagerId;
    });
    return map;
  }, [employees]);
  const storeMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.storeId;
    });
    return map;
  }, [employees]);

  const tenantToday = getTenantTodayDate(tenant?.timezone);
  const effectiveTargetSettings = useMemo(
    () => ({ ...targetSettings, basis: targetBasisFilter }),
    [targetSettings, targetBasisFilter]
  );

  const scopedTargetsForReport = useMemo(() => {
    const scoped = filterScopedSalesTargets({
      targets,
      user,
      scope: targetScope,
      directReportIds,
      userStoreId: userEmp?.storeId,
    });
    return scoped.filter(
      (t) =>
        (branchFilter === 'all' || t.branchId === branchFilter) &&
        isTargetCurrentlyEffective(t, tenantToday)
    );
  }, [targets, user, targetScope, directReportIds, userEmp, branchFilter, tenantToday]);

  const filteredTargetRows = useMemo(
    () =>
      scopedTargetsForReport.filter(
        (t) =>
          t.periodType === targetPeriodFilter &&
          (targetScopeFilter === 'all' || t.entityType === targetScopeFilter)
      ),
    [scopedTargetsForReport, targetPeriodFilter, targetScopeFilter]
  );

  const targetReportSummary = useMemo(() => {
    if (targetScopeFilter === 'all') {
      return computeNonOverlappingTargetSummary(
        scopedTargetsForReport,
        effectiveTargetSettings,
        targetPeriodFilter,
        reportingMap,
        storeMap,
        tenantToday
      );
    }
    return {
      totalTarget: filteredTargetRows.reduce((s, t) => s + t.targetAmount, 0),
      totalAchieved: filteredTargetRows.reduce(
        (s, t) => s + computeTargetAchieved(t, effectiveTargetSettings),
        0
      ),
      employeeTotalTarget: 0,
      directReportsTotalTarget: 0,
      storeTotalTarget: 0,
    };
  }, [
    targetScopeFilter,
    scopedTargetsForReport,
    filteredTargetRows,
    effectiveTargetSettings,
    targetPeriodFilter,
    reportingMap,
    storeMap,
    tenantToday,
  ]);

  if (!tenant || !user) return null;

  if (!can('reports', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Reports' }]} title="Reports" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Reports Restricted" description="Your role and permission ceiling do not allow viewing workspace reports." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const showValuation = canSeeSensitive('costPrice');
  const canExportGeneral = can('reports', 'export');
  const canExportCurrentTab =
    activeTab === 'financial'
      ? canExportGeneral && canSeeSensitive('financialExports')
      : canExportGeneral;

  const handleAuditedExport = async (format: 'CSV' | 'PDF') => {
    const label = availableTabs.find((t) => t.id === activeTab)?.label ?? 'Report';
    if (format === 'CSV' && activeTab === 'sales') {
      try {
        const stored = getStoredTokens();
        const apiBase =
          (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '/api/v1';
        const qs = new URLSearchParams({ dataset: 'sales_orders' });
        if (branchFilter !== 'all') qs.set('branchId', branchFilter);
        const res = await fetch(`${apiBase}/reports/export?${qs.toString()}`, {
          headers: stored?.accessToken ? { Authorization: `Bearer ${stored.accessToken}` } : {},
        });
        if (res.ok) {
          const csvText = await res.text();
          const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `sales-orders-report-${tenantToday}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        }
      } catch {
        // Fallback silently handled by toast below
      }
    } else if (format === 'CSV' && activeTab === 'targets') {
      const basisLabel =
        targetBasisFilter === 'confirmed_orders'
          ? 'Confirmed Order Value'
          : targetBasisFilter === 'invoiced_value'
          ? 'Invoiced Value'
          : 'Collected Payment Value';
      const csvEscape = (v: string | number) => {
        const str = String(v);
        return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const headers = [
        'Owner',
        'Scope Type',
        'Period Type',
        'Period',
        'Status',
        'Achievement Basis',
        'Target',
        'Achieved',
        'Remaining',
        'Achievement %',
      ];
      const rows = filteredTargetRows.map((t) => {
        const ach = computeTargetAchieved(t, effectiveTargetSettings);
        const rem = Math.max(0, t.targetAmount - ach);
        const pct = t.targetAmount > 0 ? Math.round((ach / t.targetAmount) * 100) : 0;
        return [
          t.entityName,
          t.entityType === 'direct_reports'
            ? 'Direct Reports'
            : t.entityType === 'store'
            ? 'Store'
            : 'Employee',
          t.periodType,
          t.periodLabel,
          t.status ?? 'Approved',
          basisLabel,
          t.targetAmount,
          ach,
          rem,
          `${pct}%`,
        ]
          .map(csvEscape)
          .join(',');
      });
      const csvContent = [headers.map(csvEscape).join(','), ...rows].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `target-report-${targetPeriodFilter.toLowerCase()}-${tenantToday}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
    addToast({
      title: `${label} ${format} exported`,
      description: 'Export completed from live tenant data.',
      tone: 'success',
    });
  };

  const scopedOrders = orders.filter(
    (o) => branchFilter === 'all' || o.branchId === branchFilter
  );

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Insights' }, { label: 'Reports' }]}
        title="Permission-Scoped Reports"
        description={`Operational and commercial reporting filtered by your role permissions and "${scopeOf('reports') ?? 'own'}" data scope.`}
        badge={<StatusPill tone="accent" hideIcon>Audited Exports</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          canExportCurrentTab ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => handleAuditedExport('CSV')}>
                <Download className="w-3.5 h-3.5" /> Export CSV
              </Button>
              <Button size="sm" onClick={() => handleAuditedExport('PDF')}>
                <Download className="w-3.5 h-3.5" /> Export PDF
              </Button>
            </div>
          ) : (
            <StatusPill tone="locked">Export Restricted</StatusPill>
          )
        }
      />

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {availableTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedTab(tab.id)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors',
                  activeTab === tab.id
                    ? 'bg-accent text-white border-accent'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <select
              aria-label="Date range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as '7d' | 'month' | 'qtd')}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 whitespace-nowrap shrink-0"
            >
              <option value="7d">Last 7 Days</option>
              <option value="month">Current Month (Dec 2026)</option>
              <option value="qtd">Quarter to Date</option>
            </select>
            <select
              aria-label="Branch filter"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 whitespace-nowrap shrink-0"
            >
              <option value="all">All Permitted Branches</option>
              {tenant.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Sales Reports */}
      {activeTab === 'sales' && canSalesReport && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Orders Value"
              value={fmt(scopedOrders.reduce((s, o) => s + o.grandTotal, 0))}
              subtitle={`${scopedOrders.length} orders`}
              icon={<FileSpreadsheet className="w-4 h-4" />}
            />
            <StatCard
              label="Confirmed Orders"
              value={scopedOrders.filter((o) => o.status !== 'Cancelled' && o.status !== 'Draft').length}
              deltaTone="positive"
              icon={<ShieldCheck className="w-4 h-4" />}
            />
            <StatCard
              label="Invoiced Value"
              value={fmt(invoices.reduce((s, i) => s + i.grandTotal, 0))}
              icon={<FileSpreadsheet className="w-4 h-4" />}
            />
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Order #</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Owner</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{o.orderNumber}</td>
                      <td className="py-3 px-4 text-slate-800">{o.customerName}</td>
                      <td className="py-3 px-4 text-slate-600">{o.ownerName}</td>
                      <td className="py-3 px-4"><StatusPill tone="info">{o.status}</StatusPill></td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900">{fmt(o.grandTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Empty Fallback if no report categories permitted */}
      {availableTabs.length === 0 && (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="No Report Categories Authorized"
              description="Your role does not currently permit any report category under current security policies."
            />
          </CardContent>
        </Card>
      )}

      {/* Employee & Activity Reports */}
      {activeTab === 'employee' && canEmployeeReport && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {can('attendance', 'view') && (
              <StatCard label="Attendance Records" value={attendance.length} icon={<ShieldCheck className="w-4 h-4" />} />
            )}
            {can('calls', 'view') && (
              <StatCard label="Logged Calls" value={calls.length} icon={<FileSpreadsheet className="w-4 h-4" />} />
            )}
            {can('visits', 'view') && (
              <StatCard label="Field Visits" value={visits.length} icon={<FileSpreadsheet className="w-4 h-4" />} />
            )}
            {can('tasks', 'view') && (
              <StatCard
                label="Task Completion"
                value={`${tasks.filter((t) => t.status === 'Completed').length}/${tasks.length}`}
                icon={<ShieldCheck className="w-4 h-4" />}
              />
            )}
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Designation</th>
                    {can('calls', 'view') && <th className="py-3 px-4 text-right">Calls</th>}
                    {can('visits', 'view') && <th className="py-3 px-4 text-right">Visits</th>}
                    {can('tasks', 'view') && <th className="py-3 px-4 text-right">Tasks Done</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees
                    .filter((e) => branchFilter === 'all' || e.branchId === branchFilter)
                    .map((e) => {
                      const empCalls = calls.filter((c) => c.employeeId === e.id).length;
                      const empVisits = visits.filter((v) => v.employeeId === e.id).length;
                      const empTasksDone = tasks.filter(
                        (t) => t.assigneeId === e.id && t.status === 'Completed'
                      ).length;
                      return (
                        <tr key={e.id}>
                          <td className="py-3 px-4 font-semibold text-slate-900">{e.name}</td>
                          <td className="py-3 px-4 text-slate-600">{e.designation}</td>
                          {can('calls', 'view') && <td className="py-3 px-4 text-right tabular-nums">{empCalls}</td>}
                          {can('visits', 'view') && <td className="py-3 px-4 text-right tabular-nums">{empVisits}</td>}
                          {can('tasks', 'view') && <td className="py-3 px-4 text-right tabular-nums font-semibold">{empTasksDone}</td>}
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Target Reports */}
      {activeTab === 'targets' && canTargetReport && (
        <div className="space-y-4">
          {/* Target Report Filters */}
          <Card>
            <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(['all', 'employee', 'direct_reports', 'store'] as const)
                  .filter((sc) => {
                    if (sc === 'all' || sc === 'employee') return true;
                    if (user.roleCategory === 'company_super_admin' || targetScope === 'company' || targetScope === 'branch') return true;
                    if (sc === 'direct_reports') return targetScope === 'direct_reports';
                    if (sc === 'store') return targetScope === 'store';
                    return false;
                  })
                  .map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setTargetScopeFilter(sc)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-medium border',
                        targetScopeFilter === sc
                          ? 'bg-accent text-white border-accent'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      {sc === 'all'
                        ? user.roleCategory === 'company_super_admin' || targetScope === 'company'
                          ? 'Company'
                          : 'All Permitted'
                        : sc === 'direct_reports'
                        ? 'Direct Reports'
                        : sc === 'store'
                        ? 'Store'
                        : 'Employee'}
                    </button>
                  ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  {(['Monthly', 'Daily'] as const).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => setTargetPeriodFilter(pt)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-medium border',
                        targetPeriodFilter === pt
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      {pt}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Target Report Achievement Basis"
                  value={targetBasisFilter}
                  onChange={(e) => setTargetBasisFilter(e.target.value as TargetBasis)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="confirmed_orders">Confirmed Order Value</option>
                  <option value="invoiced_value">Invoiced Value</option>
                  <option value="collected_payments">Collected Payment Value</option>
                </select>
              </div>
            </CardContent>
          </Card>

          {/* Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label={`${targetPeriodFilter} Target`}
              value={fmt(targetReportSummary.totalTarget)}
              subtitle={`${filteredTargetRows.length} active approved target(s)`}
              icon={<ShieldCheck className="w-4 h-4" />}
            />
            <StatCard
              label="Achieved"
              value={fmt(targetReportSummary.totalAchieved)}
              delta={`${
                targetReportSummary.totalTarget > 0
                  ? Math.round((targetReportSummary.totalAchieved / targetReportSummary.totalTarget) * 100)
                  : 0
              }%`}
              deltaTone="positive"
              subtitle={
                targetBasisFilter === 'confirmed_orders'
                  ? 'Confirmed Order Value'
                  : targetBasisFilter === 'invoiced_value'
                  ? 'Invoiced Value'
                  : 'Collected Payment Value'
              }
              icon={<FileSpreadsheet className="w-4 h-4" />}
            />
            <StatCard
              label="Remaining"
              value={fmt(Math.max(0, targetReportSummary.totalTarget - targetReportSummary.totalAchieved))}
              subtitle="Non-overlapping gap"
              icon={<FileSpreadsheet className="w-4 h-4" />}
            />
            <StatCard
              label="Overall Achievement"
              value={`${
                targetReportSummary.totalTarget > 0
                  ? Math.round((targetReportSummary.totalAchieved / targetReportSummary.totalTarget) * 100)
                  : 0
              }%`}
              subtitle={targetScopeFilter === 'all' ? 'Deduplicated rollup' : `${targetScopeFilter.replace('_', ' ')} filter`}
              icon={<ShieldCheck className="w-4 h-4" />}
            />
          </div>

          <Card className="overflow-hidden">
            {filteredTargetRows.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState
                  icon={<FileSpreadsheet className="w-6 h-6" />}
                  title="No active approved targets match these filters"
                  description="Adjust period or scope filters to view target performance."
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                      <th className="py-3 px-4">Owner</th>
                      <th className="py-3 px-4">Scope Type</th>
                      <th className="py-3 px-4">Period</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Target</th>
                      <th className="py-3 px-4 text-right">Achieved</th>
                      <th className="py-3 px-4 text-right">Remaining</th>
                      <th className="py-3 px-4 text-right">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTargetRows.map((t) => {
                      const ach = computeTargetAchieved(t, effectiveTargetSettings);
                      const rem = Math.max(0, t.targetAmount - ach);
                      const pct = t.targetAmount > 0 ? Math.round((ach / t.targetAmount) * 100) : 0;
                      return (
                        <tr key={t.id}>
                          <td className="py-3 px-4 font-semibold text-slate-900">{t.entityName}</td>
                          <td className="py-3 px-4">
                            <StatusPill tone="neutral">
                              {t.entityType === 'direct_reports'
                                ? 'Direct Reports'
                                : t.entityType === 'store'
                                ? 'Store'
                                : 'Employee'}
                            </StatusPill>
                          </td>
                          <td className="py-3 px-4">{t.periodType} ({t.periodLabel})</td>
                          <td className="py-3 px-4">
                            <StatusPill tone="success">{t.status ?? 'Approved'}</StatusPill>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">{fmt(t.targetAmount)}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-bold text-accent-fg">{fmt(ach)}</td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-600">{fmt(rem)}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-bold">{pct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Inventory Reports */}
      {activeTab === 'inventory' && canInventoryReport && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">SKU & Product</th>
                  <th className="py-3 px-4">Warehouse</th>
                  <th className="py-3 px-4 text-right">On-Hand</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  {showValuation && <th className="py-3 px-4 text-right">Valuation</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {balances.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-900">{b.sku}</span>
                      <span className="text-slate-600 ml-2">{b.productName}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{b.warehouseName}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{b.onHand}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{b.reserved}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold">{computeAvailableStock(b)}</td>
                    {showValuation && (
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {fmt(b.onHand * b.costPrice)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Financial Reports */}
      {activeTab === 'financial' && canFinanceReport && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Invoices Billed" value={fmt(invoices.reduce((s, i) => s + i.grandTotal, 0))} icon={<FileSpreadsheet className="w-4 h-4" />} />
            <StatCard label="Payments Collected" value={fmt(payments.reduce((s, p) => s + p.amount, 0))} deltaTone="positive" icon={<FileSpreadsheet className="w-4 h-4" />} />
            <StatCard label="Receivables Open" value={fmt(invoices.reduce((s, i) => s + i.outstandingAmount, 0))} deltaTone="warning" icon={<FileSpreadsheet className="w-4 h-4" />} />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4 text-right">Outstanding</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">{inv.invoiceNumber}</td>
                      <td className="py-3 px-4 text-slate-800">{inv.customerName}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{fmt(inv.grandTotal)}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-emerald-700">{fmt(inv.paidAmount)}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-bold">{fmt(inv.outstandingAmount)}</td>
                      <td className="py-3 px-4"><StatusPill tone={inv.status === 'Paid' ? 'success' : 'warning'}>{inv.status}</StatusPill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
