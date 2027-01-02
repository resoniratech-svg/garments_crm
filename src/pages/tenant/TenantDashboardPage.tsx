import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { getDefaultTenantRoute } from '@/config/navigation';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Building2,
  Check,
  CheckSquare,
  ClipboardCheck,
  FileText,
  Lock,
  MapPin,
  Receipt,
  ShoppingBag,
  Store,
  Target,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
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
import { isSalesExecutiveRole, useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { computeAvailableStock } from '@/data/inventoryData';
import {
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  DEFAULT_TARGET_SETTINGS,
  filterScopedSalesTargets,
  formatTargetPeriodLabel,
  isTargetCurrentlyEffective,
} from '@/data/catalogueTargetsData';
import { getTenantTodayDate } from '@/utils/date';
import { apiRequest } from '@/services/apiClient';
import {
  BackendCustomerPayload,
  backendCustomerToFrontend,
  BackendTaskPayload,
  backendTaskToFrontend,
} from '@/services/crmMapper';
import {
  BackendStockBalancePayload,
  backendBalanceToFrontend,
  BackendStockMovementPayload,
  backendMovementToFrontend,
} from '@/services/catalogInventoryMapper';
import {
  BackendUserPayload,
  backendUserToEmployeeRecord,
  BackendWarehousePayload,
  backendWarehouseToOrgWarehouse,
  unwrapUsersList,
  UsersListResponse,
} from '@/services/rbacMapper';
import {
  BackendDispatchPayload,
  backendDispatchToFrontend,
  BackendInvoicePayload,
  backendInvoiceToFrontend,
  BackendPaymentPayload,
  backendPaymentToFrontend,
  BackendQuotationPayload,
  backendQuotationToFrontend,
  BackendSalesOrderPayload,
  backendSalesOrderToFrontend,
  BackendTargetPayload,
  BackendTargetSettingsPayload,
  backendTargetSettingsToFrontend,
  backendTargetToFrontend,
} from '@/services/salesBillingMapper';
import {
  BackendDailyClosingPayload,
  backendClosingToFrontend,
  BackendReturnPayload,
  backendReturnToFrontend,
  BackendStoreSalePayload,
  backendStoreSaleToFrontend,
} from '@/services/storeOpsMapper';
import type {
  ActivityFeedItem,
  ApprovalQueueItem,
  CustomerRecord,
  DailyClosingRecord,
  DispatchRecord,
  EmployeeRecord,
  InvoiceRecord,
  OrgWarehouse,
  PaymentRecord,
  PosSaleRecord,
  QuotationRecord,
  ReturnExchangeRecord,
  SalesOrderRecord,
  SalesTargetRecord,
  StockBalanceRecord,
  StockMovementRecord,
  TaskRecord,
  TenantDashboardData,
  TenantTargetSettings,
} from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

interface BackendDashboardOverview {
  sections: {
    organization?: {
      activeEmployeesCount?: number | null;
    } | null;
    salesAndBilling?: {
      quotationsCount?: number | null;
      salesOrdersCount?: number | null;
      unpaidInvoicesCount?: number | null;
      receivablesOutstanding?: string | null;
      todayPosSalesTotal?: string | null;
      todayPosTransactionsCount?: number | null;
    } | null;
    recentAuditLogs?: Array<{
      id: string;
      action: string;
      module: string;
      entityType: string;
      entityId: string | null;
      createdAt: string;
      user?: { id: string; firstName: string; lastName: string; email: string } | null;
    }> | null;
  };
}

export const TenantDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const activeWorkingMode = useAppStore((s) => s.activeWorkingMode);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const tenantStores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, canSeeSensitive, hasCapability, scopeOf, directReportIds } = usePermissions();

  const [selectedLocationId, setSelectedLocationId] = useState<string>('all');
  const [backendOverview, setBackendOverview] = useState<BackendDashboardOverview | null>(null);
  const [tenantTasks, setTenantTasks] = useState<TaskRecord[]>([]);
  const [warehouses, setWarehouses] = useState<OrgWarehouse[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalanceRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [targets, setTargets] = useState<SalesTargetRecord[]>([]);
  const [targetSettings, setTargetSettings] = useState<TenantTargetSettings>(DEFAULT_TARGET_SETTINGS);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [posSales, setPosSales] = useState<PosSaleRecord[]>([]);
  const [storeReturns, setStoreReturns] = useState<ReturnExchangeRecord[]>([]);
  const [tenantCustomers, setTenantCustomers] = useState<CustomerRecord[]>([]);
  const [tenantQuotations, setTenantQuotations] = useState<QuotationRecord[]>([]);
  const [tenantOrders, setTenantOrders] = useState<SalesOrderRecord[]>([]);
  const [tenantDispatches, setTenantDispatches] = useState<DispatchRecord[]>([]);
  const [tenantInvoices, setTenantInvoices] = useState<InvoiceRecord[]>([]);
  const [tenantPayments, setTenantPayments] = useState<PaymentRecord[]>([]);
  const [tenantDailyClosings, setTenantDailyClosings] = useState<DailyClosingRecord[]>([]);
  const [checkedInTodayCount, setCheckedInTodayCount] = useState(0);
  const [pendingAdjustmentRows, setPendingAdjustmentRows] = useState<ApprovalQueueItem[]>([]);
  const [resolvedApprovalIds, setResolvedApprovalIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedLocationId('all');
  }, [activeTenantId, user?.id]);

  const loadDashboardData = useCallback(async () => {
    if (!user || !tenant) return;
    const branchParam =
      selectedLocationId !== 'all' ? `?branchId=${encodeURIComponent(selectedLocationId)}` : '';
    const [
      dashR,
      tasksR,
      whR,
      balR,
      movR,
      tgtR,
      tgtSetR,
      empR,
      posR,
      retR,
      custR,
      qtR,
      soR,
      dispR,
      invR,
      payR,
      clsR,
      attR,
      adjR,
    ] = await Promise.allSettled([
      apiRequest<BackendDashboardOverview>(`/dashboard${branchParam}`),
      can('tasks', 'view') ? apiRequest<{ items: BackendTaskPayload[] }>('/tasks?pageSize=100') : Promise.resolve({ items: [] }),
      can('inventory', 'view') || can('warehouses', 'view') ? apiRequest<BackendWarehousePayload[] | { items?: BackendWarehousePayload[] }>('/warehouses') : Promise.resolve<BackendWarehousePayload[]>([]),
      can('inventory', 'view') ? apiRequest<{ items: BackendStockBalancePayload[] }>('/inventory/balances?pageSize=100') : Promise.resolve({ items: [] }),
      can('inventory', 'view') ? apiRequest<{ items: BackendStockMovementPayload[] }>('/inventory/movements?pageSize=100') : Promise.resolve({ items: [] }),
      can('sales_targets', 'view') ? apiRequest<{ items: BackendTargetPayload[] }>('/targets?pageSize=100') : Promise.resolve({ items: [] }),
      can('sales_targets', 'view') ? apiRequest<BackendTargetSettingsPayload>('/targets/settings') : Promise.resolve(null),
      can('employees', 'view') ? apiRequest<UsersListResponse>('/users?pageSize=100') : Promise.resolve([]),
      can('pos_billing', 'view') || can('sales_history', 'view') ? apiRequest<{ items: BackendStoreSalePayload[] }>('/pos/sales?pageSize=100') : Promise.resolve({ items: [] }),
      can('returns_exchanges', 'view') ? apiRequest<{ items: BackendReturnPayload[] }>('/returns?pageSize=100') : Promise.resolve({ items: [] }),
      can('customers', 'view') ? apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100') : Promise.resolve({ items: [] }),
      can('quotations', 'view') ? apiRequest<{ items: BackendQuotationPayload[] }>('/quotations?pageSize=100') : Promise.resolve({ items: [] }),
      can('sales_orders', 'view') ? apiRequest<{ items: BackendSalesOrderPayload[] }>('/sales-orders?pageSize=100') : Promise.resolve({ items: [] }),
      can('dispatch', 'view') ? apiRequest<{ items: BackendDispatchPayload[] }>('/dispatches?pageSize=100') : Promise.resolve({ items: [] }),
      can('invoices', 'view') ? apiRequest<{ items: BackendInvoicePayload[] }>('/invoices?pageSize=100') : Promise.resolve({ items: [] }),
      can('payments', 'view') ? apiRequest<{ items: BackendPaymentPayload[] }>('/payments?pageSize=100') : Promise.resolve({ items: [] }),
      can('daily_closing', 'view') ? apiRequest<{ items: BackendDailyClosingPayload[] }>('/closings?pageSize=100') : Promise.resolve({ items: [] }),
      can('attendance', 'view') ? apiRequest<{ items: Array<{ date?: string; attendanceDate?: string; checkInAt?: string | null }> }>('/attendance?pageSize=100') : Promise.resolve({ items: [] }),
      can('inventory', 'approve') ? apiRequest<{ items: Array<{ id: string; adjustmentNumber: string; adjustmentReason: string; requestedByUser?: { firstName: string; lastName: string }; createdAt: string }> }>('/inventory/adjustments/pending') : Promise.resolve({ items: [] }),
    ]);

    if (dashR.status === 'fulfilled') setBackendOverview(dashR.value);
    if (tasksR.status === 'fulfilled') setTenantTasks((tasksR.value.items ?? []).map(backendTaskToFrontend));
    if (whR.status === 'fulfilled') {
      const whItems = Array.isArray(whR.value) ? whR.value : whR.value.items ?? [];
      setWarehouses(whItems.map(backendWarehouseToOrgWarehouse));
    }
    if (balR.status === 'fulfilled') setStockBalances((balR.value.items ?? []).map(backendBalanceToFrontend));
    if (movR.status === 'fulfilled') setMovements((movR.value.items ?? []).map(backendMovementToFrontend));
    if (tgtR.status === 'fulfilled') setTargets((tgtR.value.items ?? []).map(backendTargetToFrontend));
    if (tgtSetR.status === 'fulfilled' && tgtSetR.value) setTargetSettings(backendTargetSettingsToFrontend(tgtSetR.value));
    if (empR.status === 'fulfilled') setEmployees(unwrapUsersList(empR.value).map((u: BackendUserPayload) => backendUserToEmployeeRecord(u)));
    if (posR.status === 'fulfilled') setPosSales((posR.value.items ?? []).map(backendStoreSaleToFrontend));
    if (retR.status === 'fulfilled') setStoreReturns((retR.value.items ?? []).map(backendReturnToFrontend));
    if (custR.status === 'fulfilled') setTenantCustomers((custR.value.items ?? []).map((c: BackendCustomerPayload) => backendCustomerToFrontend(c)));
    if (qtR.status === 'fulfilled') setTenantQuotations((qtR.value.items ?? []).map(backendQuotationToFrontend));
    if (soR.status === 'fulfilled') setTenantOrders((soR.value.items ?? []).map(backendSalesOrderToFrontend));
    if (dispR.status === 'fulfilled') setTenantDispatches((dispR.value.items ?? []).map(backendDispatchToFrontend));
    if (invR.status === 'fulfilled') setTenantInvoices((invR.value.items ?? []).map(backendInvoiceToFrontend));
    if (payR.status === 'fulfilled') setTenantPayments((payR.value.items ?? []).map(backendPaymentToFrontend));
    if (clsR.status === 'fulfilled') setTenantDailyClosings((clsR.value.items ?? []).map(backendClosingToFrontend));
    if (attR.status === 'fulfilled') {
      const todayIso = getTenantTodayDate(tenant.timezone);
      const checked = (attR.value.items ?? []).filter(
        (a) => (a.date || a.attendanceDate || '').slice(0, 10) === todayIso && Boolean(a.checkInAt)
      ).length;
      setCheckedInTodayCount(checked);
    }
    if (adjR.status === 'fulfilled') {
      setPendingAdjustmentRows(
        (adjR.value.items ?? []).map((a) => ({
          id: `adj:${a.id}`,
          type: 'Stock Adjustment' as const,
          module: 'inventory' as const,
          reference: a.adjustmentNumber,
          subject: a.adjustmentReason,
          requestedBy: a.requestedByUser
            ? `${a.requestedByUser.firstName} ${a.requestedByUser.lastName}`.trim()
            : 'Inventory Team',
          submittedAt: String(a.createdAt).slice(0, 10),
          priority: 'medium' as const,
        }))
      );
    }
  }, [user, tenant, selectedLocationId, can]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const resolveApprovalItem = useCallback(
    async (id: string, decision: 'approved' | 'rejected', reference: string) => {
      try {
        const [kind, entityId] = id.split(':');
        if (kind === 'qt') {
          await apiRequest(`/quotations/${entityId}/review`, {
            method: 'POST',
            body: { decision: decision === 'approved' ? 'SENT' : 'REJECTED' },
          });
        } else if (kind === 'so') {
          await apiRequest(`/sales-orders/${entityId}/review`, {
            method: 'POST',
            body: { decision: decision === 'approved' ? 'APPROVED' : 'REJECTED' },
          });
        } else if (kind === 'adj') {
          await apiRequest(`/inventory/adjustments/${entityId}/review`, {
            method: 'POST',
            body: { decision: decision === 'approved' ? 'APPROVE' : 'REJECT' },
          });
        }
        setResolvedApprovalIds((prev) => [...prev, id]);
        addToast({
          title: `${reference} ${decision === 'approved' ? 'approved' : 'declined'}`,
          tone: decision === 'approved' ? 'success' : 'info',
        });
        await loadDashboardData();
      } catch (err) {
        addToast({
          title: 'Approval action failed',
          description: err instanceof Error ? err.message : 'Unable to review request',
          tone: 'error',
        });
      }
    },
    [addToast, loadDashboardData]
  );

  const data: TenantDashboardData = useMemo(() => {
    const todayIso = getTenantTodayDate(tenant?.timezone);
    const totalInvoiced = tenantInvoices.reduce((s, inv) => s + inv.grandTotal, 0);
    const totalCollected = tenantPayments.reduce((s, p) => s + p.amount, 0);
    const openReceivables = tenantInvoices.reduce((s, inv) => s + inv.outstandingAmount, 0);
    const overdueCount = tenantInvoices.filter((inv) => inv.status === 'Overdue').length;
    const activeOrdersCount = tenantOrders.filter(
      (o) => o.status !== 'Cancelled' && o.status !== 'Draft'
    ).length;
    const pendingApprovalOrdersCount = tenantOrders.filter(
      (o) => o.status === 'Pending Approval'
    ).length;
    const pendingDispatchCount = tenantOrders.filter(
      (o) => o.status === 'Confirmed' || o.status === 'Processing' || o.status === 'Ready for Dispatch'
    ).length;
    const lowStockList = stockBalances
      .filter((b) => computeAvailableStock(b) < b.reorderLevel)
      .slice(0, 6)
      .map((b) => ({
        sku: b.sku,
        productName: b.productName,
        category: '',
        warehouse: b.warehouseName,
        available: computeAvailableStock(b),
        reorderLevel: b.reorderLevel,
        status: (computeAvailableStock(b) <= Math.floor(b.reorderLevel * 0.4)
          ? 'Critical'
          : 'Low') as 'Low' | 'Critical',
      }));

    const approvalQueue: ApprovalQueueItem[] = [
      ...tenantQuotations
        .filter((q) => q.status === 'Draft' && q.approvalStatus === 'Pending')
        .map((q) => ({
          id: `qt:${q.id}`,
          type: 'Quotation' as const,
          module: 'quotations' as const,
          reference: q.quoteNumber,
          subject: `${q.customerName} — Discount approval`,
          amount: q.grandTotal,
          requestedBy: q.ownerName,
          submittedAt: q.createdAt,
          priority: 'high' as const,
        })),
      ...tenantOrders
        .filter((o) => o.status === 'Pending Approval')
        .map((o) => ({
          id: `so:${o.id}`,
          type: 'Sales Order' as const,
          module: 'sales_orders' as const,
          reference: o.orderNumber,
          subject: `${o.customerName} — Sales order approval`,
          amount: o.grandTotal,
          requestedBy: o.ownerName,
          submittedAt: o.createdAt,
          priority: 'high' as const,
        })),
      ...pendingAdjustmentRows,
    ];

    const recentActivities: ActivityFeedItem[] = (backendOverview?.sections.recentAuditLogs ?? []).map(
      (a) => ({
        id: a.id,
        module: (a.module as ActivityFeedItem['module']) || 'dashboard',
        title: a.action,
        detail: `${a.entityType}${a.entityId ? ` (${a.entityId})` : ''}`,
        actor: a.user ? `${a.user.firstName} ${a.user.lastName}`.trim() : 'System',
        status: 'info' as const,
        timestamp: String(a.createdAt).slice(0, 16).replace('T', ' '),
      })
    );

    const salesTrendMap = new Map<string, { revenue: number; collections: number; orders: number; quotations: number }>();
    for (const inv of tenantInvoices) {
      const m = inv.issueDate.slice(0, 7);
      const prev = salesTrendMap.get(m) ?? { revenue: 0, collections: 0, orders: 0, quotations: 0 };
      salesTrendMap.set(m, { ...prev, revenue: prev.revenue + inv.grandTotal });
    }
    for (const pay of tenantPayments) {
      const m = pay.date.slice(0, 7);
      const prev = salesTrendMap.get(m) ?? { revenue: 0, collections: 0, orders: 0, quotations: 0 };
      salesTrendMap.set(m, { ...prev, collections: prev.collections + pay.amount });
    }
    const salesTrend =
      salesTrendMap.size > 0
        ? Array.from(salesTrendMap.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([period, v]) => ({ period, ...v }))
        : [{ period: todayIso.slice(0, 7), revenue: totalInvoiced, collections: totalCollected, orders: activeOrdersCount, quotations: tenantQuotations.length }];

    const inboundUnits = movements
      .filter((m) => m.quantityDelta > 0)
      .reduce((s, m) => s + m.quantityDelta, 0);
    const outboundUnits = movements
      .filter((m) => m.quantityDelta < 0)
      .reduce((s, m) => s + Math.abs(m.quantityDelta), 0);

    const todayPos = posSales.filter((ps) => ps.date === todayIso);
    const quoteWinPct =
      tenantQuotations.length > 0
        ? `${Math.round(
            (tenantQuotations.filter((q) => q.status === 'Accepted').length /
              tenantQuotations.length) *
              100
          )}%`
        : '0%';

    return {
      kpis: {
        monthlyRevenue:
          totalInvoiced > 0
            ? totalInvoiced
            : tenantOrders
                .filter((o) => o.status !== 'Cancelled' && o.status !== 'Draft')
                .reduce((s, o) => s + o.grandTotal, 0),
        revenueDelta: 'Live',
        activeOrders: backendOverview?.sections.salesAndBilling?.salesOrdersCount ?? activeOrdersCount,
        ordersPendingApproval: pendingApprovalOrdersCount,
        receivablesOutstanding: Number(
          backendOverview?.sections.salesAndBilling?.receivablesOutstanding ?? openReceivables
        ),
        overdueInvoicesCount: overdueCount,
        activeCustomers: tenantCustomers.filter((c) => c.status === 'Active').length,
        newCustomersThisMonth: tenantCustomers.filter((c) =>
          (c.createdAt || '').startsWith(todayIso.slice(0, 7))
        ).length,
        stockUnitsOnHand: stockBalances.reduce((s, b) => s + b.onHand, 0),
        stockValuation: stockBalances.reduce((s, b) => s + b.onHand * b.costPrice, 0),
        lowStockSkus: lowStockList.length,
        pendingDispatches: pendingDispatchCount || tenantDispatches.filter((d) => d.deliveryStatus !== 'Delivered').length,
        openQuotations:
          backendOverview?.sections.salesAndBilling?.quotationsCount ??
          tenantQuotations.filter((q) => q.status === 'Draft' || q.status === 'Sent').length,
        quotationConversionRate: quoteWinPct,
        pendingTasksCount: tenantTasks.filter((t) => t.status !== 'Completed').length,
        overdueTasksCount: tenantTasks.filter((t) => t.status === 'Overdue').length,
        myTargetAmount: 0,
        myAchievedAmount: 0,
        directReportsTargetAmount: 0,
        directReportsAchievedAmount: 0,
        posTodaySales: Number(
          backendOverview?.sections.salesAndBilling?.todayPosSalesTotal ??
            todayPos.reduce((s, p) => s + p.grandTotal, 0)
        ),
        posTransactionsToday:
          backendOverview?.sections.salesAndBilling?.todayPosTransactionsCount ?? todayPos.length,
        checkedInToday: checkedInTodayCount,
        activeEmployees:
          backendOverview?.sections.organization?.activeEmployeesCount ??
          employees.filter((e) => e.status === 'active').length,
      },
      salesTrend,
      stockTrend: [{ period: todayIso.slice(0, 7), inbound: inboundUnits, outbound: outboundUnits, adjustments: 0 }],
      recentActivities,
      approvalQueue,
      tasksPreview: [],
      lowStockItems: lowStockList,
      notifications: [],
      topPerformers: [],
      storeTransactions: posSales.slice(0, 5).map((ps) => ({
        invoiceNo: ps.billNumber,
        customer: ps.customerName,
        cashier: ps.cashierName,
        itemsCount: ps.lines.reduce((a, l) => a + l.quantity, 0),
        method: (ps.paymentMethod === 'Store Credit' ? 'Cash' : ps.paymentMethod) as
          | 'Card'
          | 'UPI'
          | 'Cash'
          | 'Bank Transfer',
        time: ps.timestamp,
        amount: ps.grandTotal,
        status: (ps.status === 'Completed' ? 'Paid' : 'Partially Paid') as 'Paid' | 'Partially Paid',
      })),
    };
  }, [
    tenant?.timezone,
    backendOverview,
    tenantInvoices,
    tenantPayments,
    tenantOrders,
    tenantQuotations,
    tenantDispatches,
    tenantCustomers,
    tenantTasks,
    stockBalances,
    movements,
    posSales,
    employees,
    checkedInTodayCount,
    pendingAdjustmentRows,
  ]);
  const dashScope = scopeOf('dashboard');

  const accessibleBranches = useMemo(() => {
    if (!tenant || !user) return [];
    const allowedIds = user.delegationCeiling?.allowedBranchIds;
    if (allowedIds && !allowedIds.includes('*')) {
      return tenant.branches.filter((b) => allowedIds.includes(b.id));
    }
    if (user.roleCategory === 'company_super_admin' || dashScope === 'company') {
      return tenant.branches;
    }
    return user.branchId
      ? tenant.branches.filter((b) => b.id === user.branchId)
      : tenant.branches.slice(0, 1);
  }, [tenant, user, dashScope]);

  const showLocationFilter =
    accessibleBranches.length > 1 &&
    (user?.roleCategory === 'company_super_admin' || dashScope === 'company');

  const selectedBranch = useMemo(
    () =>
      selectedLocationId === 'all'
        ? null
        : accessibleBranches.find((b) => b.id === selectedLocationId) ?? null,
    [selectedLocationId, accessibleBranches]
  );

  const totalBranchRevenue = useMemo(
    () => accessibleBranches.reduce((sum, b) => sum + b.revenueMonthly, 0),
    [accessibleBranches]
  );

  const branchShare = useMemo(() => {
    if (!selectedBranch || totalBranchRevenue <= 0) return 1;
    return selectedBranch.revenueMonthly / totalBranchRevenue;
  }, [selectedBranch, totalBranchRevenue]);

  const taskScope = scopeOf('tasks');
  const scopedTasks = useMemo(() => {
    if (!can('tasks', 'view')) return [];
    let list = tenantTasks;
    if (user?.roleCategory === 'company_super_admin' || taskScope === 'company') {
      list = tenantTasks;
    } else if (taskScope === 'direct_reports') {
      list = tenantTasks.filter(
        (t) => t.assigneeId === user?.id || directReportIds.includes(t.assigneeId)
      );
    } else if (taskScope === 'branch' && user?.branchId) {
      list = tenantTasks.filter((t) => t.branchId === user.branchId);
    } else {
      list = tenantTasks.filter((t) => t.assigneeId === user?.id);
    }
    if (selectedBranch) {
      return list.filter((t) => t.branchId === selectedBranch.id);
    }
    return list;
  }, [tenantTasks, can, user, taskScope, directReportIds, selectedBranch]);

  const openTasksCount = scopedTasks.filter((t) => t.status !== 'Completed').length;
  const overdueTasksCount = scopedTasks.filter((t) => t.status === 'Overdue').length;

  const locationWarehouseIds = useMemo(() => {
    if (!selectedBranch) return null;
    return new Set(
      warehouses.filter((w) => w.branchId === selectedBranch.id).map((w) => w.id)
    );
  }, [selectedBranch, warehouses]);

  const scopedStockBalances = useMemo(() => {
    if (!locationWarehouseIds) return stockBalances;
    return stockBalances.filter((b) => locationWarehouseIds.has(b.warehouseId));
  }, [stockBalances, locationWarehouseIds]);

  const liveOnHand =
    stockBalances.length > 0
      ? scopedStockBalances.reduce((s, b) => s + b.onHand, 0)
      : Math.round(data.kpis.stockUnitsOnHand * branchShare);
  const liveValuation =
    stockBalances.length > 0
      ? scopedStockBalances.reduce((s, b) => s + b.onHand * b.costPrice, 0)
      : Math.round(data.kpis.stockValuation * branchShare);
  const liveLowStock =
    stockBalances.length > 0
      ? scopedStockBalances.filter((b) => computeAvailableStock(b) <= b.reorderLevel)
      : [];
  const liveLowStockCount =
    stockBalances.length > 0
      ? liveLowStock.length
      : Math.round(data.kpis.lowStockSkus * branchShare);

  const displayedTrend = useMemo(() => {
    if (!selectedBranch) return data.salesTrend;
    return data.salesTrend.map((point) => ({
      ...point,
      revenue: Math.round(point.revenue * branchShare),
      collections: Math.round(point.collections * branchShare),
      orders: Math.max(1, Math.round(point.orders * branchShare)),
      quotations: Math.max(1, Math.round(point.quotations * branchShare)),
    }));
  }, [data.salesTrend, selectedBranch, branchShare]);

  const displayedLowStockWatchlist = useMemo(() => {
    if (!selectedBranch) return data.lowStockItems;
    const whNames = new Set(
      warehouses.filter((w) => w.branchId === selectedBranch.id).map((w) => w.name)
    );
    return data.lowStockItems.filter((item) => whNames.has(item.warehouse));
  }, [data.lowStockItems, selectedBranch, warehouses]);

  const tenantToday = getTenantTodayDate(tenant?.timezone);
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

  const effectiveTargets = useMemo(
    () =>
      targets.filter(
        (t) =>
          isTargetCurrentlyEffective(t, tenantToday) &&
          (!selectedBranch || t.branchId === selectedBranch.id)
      ),
    [targets, tenantToday, selectedBranch]
  );

  const dashboardStoreIds = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...(user?.authorizedStoreIds ?? []),
            ...(user?.defaultStoreId ? [user.defaultStoreId] : []),
            ...(userEmp?.authorizedStoreIds ?? []),
            ...(userEmp?.storeId ? [userEmp.storeId] : []),
            ...(activeStoreId ? [activeStoreId] : []),
          ].filter(Boolean)
        )
      ),
    [user?.authorizedStoreIds, user?.defaultStoreId, userEmp, activeStoreId]
  );

  const targetScope = scopeOf('sales_targets');
  const scopedEffectiveTargets = useMemo(
    () =>
      filterScopedSalesTargets({
        targets: effectiveTargets,
        user: user ?? null,
        scope: targetScope,
        directReportIds,
        userStoreId: activeStoreId ?? user?.defaultStoreId ?? userEmp?.storeId,
        userStoreIds: dashboardStoreIds,
      }),
    [effectiveTargets, user, targetScope, directReportIds, activeStoreId, userEmp, dashboardStoreIds]
  );

  const monthlyTargetSummary = useMemo(
    () =>
      computeNonOverlappingTargetSummary(
        scopedEffectiveTargets,
        targetSettings,
        'Monthly',
        reportingMap,
        storeMap,
        tenantToday
      ),
    [scopedEffectiveTargets, targetSettings, reportingMap, storeMap, tenantToday]
  );

  const dailyTargetSummary = useMemo(
    () =>
      computeNonOverlappingTargetSummary(
        scopedEffectiveTargets,
        targetSettings,
        'Daily',
        reportingMap,
        storeMap,
        tenantToday
      ),
    [scopedEffectiveTargets, targetSettings, reportingMap, storeMap, tenantToday]
  );

  const myTargetRec = effectiveTargets.find(
    (t) => t.entityType === 'employee' && t.entityId === user?.id && t.periodType === 'Monthly'
  );
  const directReportsTargetRec = effectiveTargets.find(
    (t) => t.entityType === 'direct_reports' && t.entityId === user?.id && t.periodType === 'Monthly'
  );
  const activeStoreTargets = useMemo(() => {
    if (user?.roleCategory !== 'store_sales_executive') return [];
    const matched = scopedEffectiveTargets.filter(
      (t) =>
        t.entityType === 'store' &&
        (activeStoreId ? (t.storeId ?? t.entityId) === activeStoreId : true)
    );
    return matched.length > 0
      ? matched
      : scopedEffectiveTargets.filter((t) => t.entityType === 'store');
  }, [user?.roleCategory, scopedEffectiveTargets, activeStoreId]);
  const storeTargetRec = activeStoreTargets[0];
  const liveStoreTarget = storeTargetRec?.targetAmount ?? 0;
  const liveStoreAchieved = storeTargetRec
    ? computeTargetAchieved(storeTargetRec, targetSettings)
    : 0;
  const storeTargetPct =
    liveStoreTarget > 0 ? Math.round((liveStoreAchieved / liveStoreTarget) * 100) : 0;
  const hasTenantTargets = targets.length > 0;
  const liveMyTarget = hasTenantTargets ? (myTargetRec?.targetAmount ?? 0) : data.kpis.myTargetAmount;
  const liveMyAchieved = myTargetRec
    ? computeTargetAchieved(myTargetRec, targetSettings)
    : hasTenantTargets
    ? 0
    : data.kpis.myAchievedAmount;

  const canApproveAny =
    user?.roleCategory === 'company_super_admin' ||
    can('quotations', 'approve') ||
    can('sales_orders', 'approve') ||
    can('inventory', 'approve');

  const pendingApprovals = useMemo(
    () =>
      data.approvalQueue.filter(
        (item) =>
          !resolvedApprovalIds.includes(item.id) &&
          can(item.module, 'view') &&
          (user?.roleCategory === 'company_super_admin' || can(item.module, 'approve'))
      ),
    [data.approvalQueue, resolvedApprovalIds, can, user?.roleCategory]
  );

  const visibleActivities = useMemo(
    () =>
      data.recentActivities.filter((act) => {
        if (!can(act.module, 'view')) return false;
        if (act.requiresSensitiveFinance && !canSeeSensitive('revenue')) return false;
        return true;
      }),
    [data.recentActivities, can, canSeeSensitive]
  );

  const recentOrders = useMemo(() => {
    if (!can('sales_orders', 'view')) return [];
    const base = selectedBranch
      ? tenantOrders.filter((o) => o.branchId === selectedBranch.id)
      : tenantOrders;
    return base.slice(0, 4);
  }, [can, tenantOrders, selectedBranch]);

  // Production-level live metrics for Sales Manager Dashboard
  const salesManagerMetrics = useMemo(() => {
    const teamIds = new Set([user?.id, ...directReportIds].filter(Boolean) as string[]);
    const quoteScope = scopeOf('quotations');
    const orderScope = scopeOf('sales_orders');
    const custScope = scopeOf('customers');

    const scopedQuotes = tenantQuotations.filter((q) => {
      if (selectedBranch && q.branchId !== selectedBranch.id) return false;
      if (quoteScope === 'company') return true;
      if (quoteScope === 'branch' && user?.branchId) return q.branchId === user.branchId;
      if (quoteScope === 'direct_reports') {
        return teamIds.has(q.ownerId) || (q.reportingManagerId ? q.reportingManagerId === user?.id : false);
      }
      return q.ownerId === user?.id;
    });

    const openQuotes = scopedQuotes.filter(
      (q) => !q.convertedOrderId && q.status !== 'Rejected' && q.status !== 'Expired'
    );
    const wonQuotesCount = scopedQuotes.filter(
      (q) => q.status === 'Accepted' || Boolean(q.convertedOrderId)
    ).length;
    const lostQuotesCount = scopedQuotes.filter(
      (q) => q.status === 'Rejected' || q.status === 'Expired'
    ).length;
    const decidedQuotesCount = wonQuotesCount + lostQuotesCount;
    const winRatePct =
      decidedQuotesCount > 0
        ? ((wonQuotesCount / decidedQuotesCount) * 100).toFixed(1)
        : scopedQuotes.length > 0
        ? ((wonQuotesCount / scopedQuotes.length) * 100).toFixed(1)
        : '0.0';
    const openPipelineValue = openQuotes.reduce((sum, q) => sum + q.grandTotal, 0);

    const scopedMgrOrders = tenantOrders.filter((o) => {
      if (selectedBranch && o.branchId !== selectedBranch.id) return false;
      if (orderScope === 'company') return true;
      if (orderScope === 'branch' && user?.branchId) return o.branchId === user.branchId;
      if (orderScope === 'direct_reports') {
        return teamIds.has(o.ownerId) || (o.reportingManagerId ? o.reportingManagerId === user?.id : false);
      }
      return o.ownerId === user?.id;
    });

    const pendingApprovalOrders = scopedMgrOrders.filter((o) => o.status === 'Pending Approval');
    const pendingOrdersValue = pendingApprovalOrders.reduce((sum, o) => sum + o.grandTotal, 0);
    const confirmedOrders = scopedMgrOrders.filter(
      (o) => o.status !== 'Draft' && o.status !== 'Pending Approval' && o.status !== 'Cancelled'
    );

    const scopedMgrCustomers = tenantCustomers.filter((c) => {
      if (selectedBranch && c.branchId !== selectedBranch.id) return false;
      if (custScope === 'company') return true;
      if (custScope === 'branch' && user?.branchId) return c.branchId === user.branchId;
      if (custScope === 'direct_reports') return teamIds.has(c.assignedEmployeeId);
      return c.assignedEmployeeId === user?.id;
    });
    const activeCustomers = scopedMgrCustomers.filter((c) => c.status === 'Active');

    // Direct reports monthly target achievement (fallback to summing individual employee targets if no group target)
    const directEmpTargets = scopedEffectiveTargets.filter(
      (t) => t.entityType === 'employee' && directReportIds.includes(t.entityId) && t.periodType === 'Monthly'
    );
    const targetAmount = directReportsTargetRec
      ? directReportsTargetRec.targetAmount
      : directEmpTargets.reduce((sum, t) => sum + t.targetAmount, 0);
    const achievedAmount = directReportsTargetRec
      ? computeTargetAchieved(directReportsTargetRec, targetSettings)
      : directEmpTargets.length > 0
      ? directEmpTargets.reduce((sum, t) => sum + computeTargetAchieved(t, targetSettings), 0)
      : confirmedOrders.reduce((sum, o) => sum + o.grandTotal, 0);

    // 6-month pipeline trend ending at tenantToday's month
    const resolveMonthKey = (rawDate?: string): string => {
      const currentMonthKey = tenantToday.slice(0, 7);
      if (!rawDate) return currentMonthKey;
      const trimmed = rawDate.trim();
      if (/^\d{4}-\d{2}/.test(trimmed)) return trimmed.slice(0, 7);
      const lower = trimmed.toLowerCase();
      if (lower.startsWith('today') || lower.startsWith('yesterday')) {
        return currentMonthKey;
      }
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        return `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, '0')}`;
      }
      return currentMonthKey;
    };

    const [yearStr, monthStr] = tenantToday.split('-');
    const baseYear = Number(yearStr) || 2026;
    const baseMonth = (Number(monthStr) || 12) - 1;
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pipelineTrend = Array.from({ length: 6 }, (_, idx) => {
      const d = new Date(Date.UTC(baseYear, baseMonth - (5 - idx), 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = monthNames[d.getUTCMonth()];
      const quotationsCount = scopedQuotes.filter((q) => resolveMonthKey(q.createdAt) === key).length;
      const ordersCount = confirmedOrders.filter(
        (o) => resolveMonthKey(o.confirmedDate || o.createdAt) === key
      ).length;
      return {
        period: label,
        quotations: quotationsCount,
        orders: ordersCount,
      };
    });

    // Full direct reports leaderboard (includes all direct reports even without a target record)
    const directReportEmployees = employees.filter(
      (e) => e.status === 'active' && (e.reportingManagerId === user?.id || directReportIds.includes(e.id))
    );
    const leaderboard = directReportEmployees
      .map((emp) => {
        const empTarget = scopedEffectiveTargets.find(
          (t) => t.entityType === 'employee' && t.entityId === emp.id && t.periodType === 'Monthly'
        );
        const empOrders = confirmedOrders.filter((o) => o.ownerId === emp.id);
        const empAchieved = empTarget
          ? computeTargetAchieved(empTarget, targetSettings)
          : empOrders.reduce((sum, o) => sum + o.grandTotal, 0);
        const empTargetAmt = empTarget?.targetAmount ?? 0;
        const empOrdersCount = empTarget ? empTarget.history.length : empOrders.length;
        return {
          id: emp.id,
          name: emp.name,
          unitLabel: empTarget ? empTarget.periodLabel : emp.designation || 'Sales Executive',
          achieved: empAchieved,
          target: empTargetAmt,
          ordersCount: empOrdersCount,
        };
      })
      .sort((a, b) => b.achieved - a.achieved);

    return {
      targetAmount,
      achievedAmount,
      openQuotesCount: openQuotes.length,
      openPipelineValue,
      winRatePct,
      totalQuotesCount: scopedQuotes.length,
      confirmedOrdersCount: confirmedOrders.length,
      pendingApprovalCount: pendingApprovalOrders.length,
      pendingOrdersValue,
      activeCustomersCount: activeCustomers.length,
      totalCustomersCount: scopedMgrCustomers.length,
      pipelineTrend,
      leaderboard,
    };
  }, [
    user,
    directReportIds,
    scopeOf,
    tenantQuotations,
    tenantOrders,
    tenantCustomers,
    selectedBranch,
    scopedEffectiveTargets,
    directReportsTargetRec,
    targetSettings,
    tenantToday,
    employees,
  ]);

  if (!user || !tenant) return null;

  if (!can('dashboard', 'view')) {
    const fallbackRoute = getDefaultTenantRoute(user, tenant);
    if (fallbackRoute !== '/dashboard') {
      return <Navigate to={fallbackRoute} replace />;
    }
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Dashboard' }]}
          title="Dashboard"
          badge={<StatusPill tone="locked">Module Not Enabled</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Dashboard Not Enabled"
              description="The Dashboard module is not enabled for this workspace or your role."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const fmt = (amount: number) => formatTenantCurrency(tenant, amount);
  const role = user.roleCategory;
  const showRevenue = canSeeSensitive('revenue') && (hasCapability('viewSalesReports') || role === 'company_super_admin' || role === 'sales_manager' || role === 'accounts_manager');
  const displayedMonthlyRevenue = selectedBranch
    ? selectedBranch.revenueMonthly
    : data.kpis.monthlyRevenue;
  const displayedActiveOrders = selectedBranch
    ? Math.max(1, Math.round(data.kpis.activeOrders * branchShare))
    : data.kpis.activeOrders;
  const displayedPendingOrders = selectedBranch
    ? Math.max(0, Math.round(data.kpis.ordersPendingApproval * branchShare))
    : data.kpis.ordersPendingApproval;
  const displayedReceivables = selectedBranch
    ? Math.round(data.kpis.receivablesOutstanding * branchShare)
    : data.kpis.receivablesOutstanding;
  const displayedBranches = selectedBranch ? [selectedBranch] : accessibleBranches;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Overview' },
          { label: 'Dashboard' },
        ]}
        title="Dashboard"
        description="Overview of your business performance and daily operations."
        actions={
          <div className="flex items-center gap-2.5 flex-wrap">
            {showLocationFilter && (
              <div className="relative flex items-center">
                <MapPin className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
                <select
                  aria-label="Filter by location"
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-accent/25"
                >
                  <option value="all">All Locations</option>
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {can('pos_billing', 'create') && role === 'billing_staff' && (
              <Button size="sm" onClick={() => navigate('/pos-billing')}>
                <ShoppingBag className="w-3.5 h-3.5" />
                Launch POS Counter
              </Button>
            )}
          </div>
        }
      />

      {/* ==================================================================== */}
      {/* 1. COMPANY SUPER ADMIN & COMPANY ADMIN (PERMITTED METRICS)           */}
      {/* ==================================================================== */}
      {(role === 'company_super_admin' || role === 'company_admin') && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {showRevenue ? (
              <StatCard
                label="Monthly Revenue"
                value={fmt(displayedMonthlyRevenue)}
                delta={data.kpis.revenueDelta}
                deltaTone="positive"
                subtitle={selectedBranch ? selectedBranch.name : 'vs last month'}
                icon={<TrendingUp className="w-4 h-4" />}
                onClick={() => can('reports', 'view') && navigate('/reports')}
              />
            ) : (
              <StatCard
                label="Workforce Attendance"
                value={`${data.kpis.checkedInToday} / ${data.kpis.activeEmployees}`}
                delta="Checked In Today"
                deltaTone="positive"
                subtitle={selectedBranch ? selectedBranch.name : 'Active company roster'}
                icon={<ClipboardCheck className="w-4 h-4" />}
                onClick={() => can('attendance', 'view') && navigate('/attendance')}
              />
            )}

            {can('sales_orders', 'view') && (
              <StatCard
                label="Active Sales Orders"
                value={displayedActiveOrders}
                delta={`${displayedPendingOrders} Pending Approval`}
                deltaTone="neutral"
                subtitle={can('quotations', 'view') ? `${data.kpis.openQuotations} open quotations` : 'Order fulfilment scope'}
                icon={<FileText className="w-4 h-4" />}
                onClick={() => navigate('/sales-orders')}
              />
            )}

            {canSeeSensitive('paymentReports') && can('invoices', 'view') ? (
              <StatCard
                label="Receivables Outstanding"
                value={fmt(displayedReceivables)}
                delta={`${data.kpis.overdueInvoicesCount} Overdue`}
                deltaTone="negative"
                subtitle={selectedBranch ? selectedBranch.name : 'Across open customer invoices'}
                icon={<Wallet className="w-4 h-4" />}
                onClick={() => navigate('/invoices')}
              />
            ) : (
              <StatCard
                label="Open Tasks & Follow-ups"
                value={openTasksCount}
                delta={`${overdueTasksCount} Overdue`}
                deltaTone={overdueTasksCount > 0 ? 'negative' : 'neutral'}
                subtitle={selectedBranch ? selectedBranch.name : 'Operational task queue'}
                icon={<CheckSquare className="w-4 h-4" />}
                onClick={() => can('tasks', 'view') && navigate('/tasks')}
              />
            )}

            {can('inventory', 'view') ? (
              <StatCard
                label="Inventory Health"
                value={liveOnHand.toLocaleString()}
                delta={`${liveLowStockCount} Low Stock SKUs`}
                deltaTone={liveLowStockCount > 0 ? 'negative' : 'positive'}
                subtitle={
                  canSeeSensitive('costPrice')
                    ? `Valuation: ${fmt(liveValuation)}`
                    : `${data.kpis.pendingDispatches} pending dispatches`
                }
                icon={<Boxes className="w-4 h-4" />}
                onClick={() => navigate('/inventory')}
              />
            ) : can('customers', 'view') ? (
              <StatCard
                label="Active Customers"
                value={data.kpis.activeCustomers}
                delta={`+${data.kpis.newCustomersThisMonth} This Month`}
                deltaTone="positive"
                subtitle="CRM account directory"
                icon={<Building2 className="w-4 h-4" />}
                onClick={() => navigate('/customers')}
              />
            ) : null}
          </div>

          {can('sales_targets', 'view') && showRevenue && (monthlyTargetSummary.totalTarget > 0 || dailyTargetSummary.totalTarget > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <StatCard
                label="Active Monthly Target (Non-Overlapping)"
                value={fmt(monthlyTargetSummary.totalAchieved)}
                delta={`${
                  monthlyTargetSummary.totalTarget > 0
                    ? Math.round((monthlyTargetSummary.totalAchieved / monthlyTargetSummary.totalTarget) * 100)
                    : 0
                }% of ${fmt(monthlyTargetSummary.totalTarget)}`}
                deltaTone="positive"
                subtitle="Approved effective monthly targets only"
                icon={<Target className="w-4 h-4" />}
                onClick={() => navigate('/sales-targets')}
              />
              <StatCard
                label="Active Daily Target (Non-Overlapping)"
                value={fmt(dailyTargetSummary.totalAchieved)}
                delta={`${
                  dailyTargetSummary.totalTarget > 0
                    ? Math.round((dailyTargetSummary.totalAchieved / dailyTargetSummary.totalTarget) * 100)
                    : 0
                }% of ${fmt(dailyTargetSummary.totalTarget)}`}
                deltaTone="positive"
                subtitle="Approved effective daily targets only"
                icon={<Target className="w-4 h-4" />}
                onClick={() => navigate('/sales-targets')}
              />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {showRevenue ? (
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div>
                    <CardTitle>Revenue & Collections Trend ({tenant.currency})</CardTitle>
                    <CardDescription>
                      {selectedBranch
                        ? `6-month performance — ${selectedBranch.name}`
                        : '6-month performance across all locations'}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={displayedTrend} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={tenant.theme.accent} stopOpacity={0.24} />
                          <stop offset="95%" stopColor={tenant.theme.accent} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(value: number) => fmt(value)}
                        contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Invoiced Revenue"
                        stroke={tenant.theme.accent}
                        strokeWidth={2.2}
                        fill="url(#revGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="collections"
                        name="Collections"
                        stroke="#10B981"
                        strokeWidth={1.8}
                        fill="transparent"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            ) : (
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div>
                    <CardTitle>Tasks & Operational Queue</CardTitle>
                    <CardDescription>Assigned work and upcoming operational deadlines</CardDescription>
                  </div>
                  {can('tasks', 'view') && (
                    <Button variant="ghost" size="sm" onClick={() => navigate('/tasks')}>
                      All tasks
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  {scopedTasks.length === 0 ? (
                    <EmptyState
                      icon={<CheckSquare className="w-5 h-5" />}
                      title="No open tasks"
                      description="No active tasks match the selected location filter."
                    />
                  ) : (
                    scopedTasks.slice(0, 4).map((t) => (
                      <div key={t.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{t.title}</p>
                          <p className="text-[13px] text-slate-600 mt-0.5">
                            Assignee: {t.assigneeName} • Due {t.dueDate} {t.dueTime}
                          </p>
                        </div>
                        <StatusPill tone={t.status === 'Overdue' ? 'danger' : t.status === 'Completed' ? 'success' : t.status === 'In Progress' ? 'info' : 'warning'}>
                          {t.status}
                        </StatusPill>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            )}

            {/* Approval Queue (only shown when user holds approval permissions) */}
            {canApproveAny ? (
              <Card className="lg:col-span-5">
                <CardHeader>
                  <div>
                    <CardTitle>Pending Approvals</CardTitle>
                    <CardDescription>Requests awaiting sign-off</CardDescription>
                  </div>
                  <StatusPill tone={pendingApprovals.length > 0 ? 'warning' : 'success'} hideIcon>
                    {pendingApprovals.length} Open
                  </StatusPill>
                </CardHeader>
                <CardContent className="space-y-3">
                  {pendingApprovals.length === 0 ? (
                    <EmptyState
                      icon={<Check className="w-5 h-5" />}
                      title="Approval queue clear"
                      description="All pending quotations, orders, and stock adjustments have been reviewed."
                    />
                  ) : (
                    pendingApprovals.map((apr) => (
                      <div
                        key={apr.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <StatusPill tone="neutral" hideIcon>
                                {apr.type}
                              </StatusPill>
                              <span className="text-[13px] font-bold text-slate-900">{apr.reference}</span>
                            </div>
                            <p className="text-[13.5px] text-slate-700 mt-1">{apr.subject}</p>
                          </div>
                          {apr.amount !== undefined && showRevenue && (
                            <span className="text-[13.5px] font-bold text-slate-900 tabular-nums shrink-0">
                              {fmt(apr.amount)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                          <span className="text-[13px] text-slate-600">
                            {apr.requestedBy} • {apr.submittedAt}
                          </span>
                          {(can(apr.module, 'approve') || role === 'company_super_admin') && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => resolveApprovalItem(apr.id, 'rejected', apr.reference)}
                              >
                                <X className="w-3 h-3" />
                                Decline
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => resolveApprovalItem(apr.id, 'approved', apr.reference)}
                              >
                                <Check className="w-3 h-3" />
                                Approve
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            ) : can('inventory', 'view') ? (
              <Card className="lg:col-span-5">
                <CardHeader>
                  <div>
                    <CardTitle>Low Stock Alerts</CardTitle>
                    <CardDescription>Items below minimum reorder threshold</CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => navigate('/inventory')}>
                    Inventory
                  </Button>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {displayedLowStockWatchlist.length === 0 ? (
                    <EmptyState
                      icon={<Boxes className="w-5 h-5" />}
                      title="Stock levels healthy"
                      description="No low-stock alerts in the selected location."
                    />
                  ) : (
                    displayedLowStockWatchlist.slice(0, 4).map((item) => (
                      <div
                        key={item.sku}
                        className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{item.productName}</p>
                          <p className="text-[13px] text-slate-600 truncate">
                            <span className="font-mono">{item.sku}</span> • {item.warehouse}
                          </p>
                        </div>
                        <StatusPill tone={item.status === 'Critical' ? 'danger' : 'warning'}>
                          {item.available}/{item.reorderLevel}
                        </StatusPill>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card className="lg:col-span-5">
                <CardHeader>
                  <div>
                    <CardTitle>Recent Activity</CardTitle>
                    <CardDescription>Updates within your authorized modules</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {visibleActivities.slice(0, 4).map((act) => (
                    <div key={act.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/40">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900">{act.title}</p>
                        <span className="text-[12.5px] text-slate-500 shrink-0">{act.timestamp}</span>
                      </div>
                      <p className="text-[13px] text-slate-600 mt-0.5">{act.detail}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Branch Performance / Orders / Low Stock & Activity */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {can('branches', 'view') ? (
              <Card className="xl:col-span-7 overflow-hidden">
                <CardHeader>
                  <div>
                    <CardTitle>Branch Operations Snapshot</CardTitle>
                    <CardDescription>
                      {selectedBranch
                        ? `Performance summary for ${selectedBranch.name}`
                        : 'Active branches and operational staffing'}
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => navigate('/locations')}>
                    Locations
                  </Button>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                        <th className="py-2.5 px-4">Branch</th>
                        <th className="py-2.5 px-4">Manager</th>
                        <th className="py-2.5 px-4">Staff</th>
                        {showRevenue && <th className="py-2.5 px-4 text-right">Monthly Achieved</th>}
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {displayedBranches.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{b.name}</p>
                            <p className="text-[13px] text-slate-600">{b.code} • {b.city}</p>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{b.managerName}</td>
                          <td className="py-3 px-4 tabular-nums text-slate-700">{b.employeeCount}</td>
                          {showRevenue && (
                            <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                              {fmt(b.revenueMonthly)}
                            </td>
                          )}
                          <td className="py-3 px-4">
                            <StatusPill tone="success">Active</StatusPill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : can('sales_orders', 'view') ? (
              <Card className="xl:col-span-7 overflow-hidden">
                <CardHeader>
                  <div>
                    <CardTitle>Recent Sales Orders</CardTitle>
                    <CardDescription>Latest customer orders in progress</CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => navigate('/sales-orders')}>
                    Sales Orders
                  </Button>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                        <th className="py-2.5 px-4">Order #</th>
                        <th className="py-2.5 px-4">Customer</th>
                        {showRevenue && <th className="py-2.5 px-4 text-right">Total</th>}
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {recentOrders.map((ord) => (
                        <tr key={ord.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-semibold text-slate-900">{ord.orderNumber}</td>
                          <td className="py-3 px-4 text-slate-700">{ord.customerName}</td>
                          {showRevenue && (
                            <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                              {fmt(ord.grandTotal)}
                            </td>
                          )}
                          <td className="py-3 px-4">
                            <StatusPill tone={ord.status === 'Completed' ? 'success' : 'info'}>
                              {ord.status}
                            </StatusPill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            <Card className={can('branches', 'view') || can('sales_orders', 'view') ? 'xl:col-span-5' : 'xl:col-span-12'}>
              <CardHeader>
                <div>
                  <CardTitle>Recent Activity & Alerts</CardTitle>
                  <CardDescription>Permitted operational events and stock reminders</CardDescription>
                </div>
                {can('inventory', 'view') && displayedLowStockWatchlist.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => navigate('/inventory')}>
                    {displayedLowStockWatchlist.length} Low Stock
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-3">
                {visibleActivities.map((act) => (
                  <div key={act.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/40">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{act.title}</p>
                      <span className="text-[12.5px] text-slate-500 shrink-0">{act.timestamp}</span>
                    </div>
                    <p className="text-[13.5px] text-slate-600 mt-1">{act.detail}</p>
                    <p className="text-[12.5px] text-slate-500 mt-1">Actor: {act.actor}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {role === 'company_admin' && user.delegationCeiling && (
            <Card className="border-dashed border-accent-border bg-accent-soft/25">
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Lock className="w-4 h-4 text-accent-fg shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-semibold text-slate-900">Delegated Authority Scope</p>
                    <p className="text-[13px] text-slate-600 mt-0.5">{user.delegationCeiling.note}</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={() => navigate('/roles-permissions')}>
                  View Ceiling
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* ==================================================================== */}
      {/* 2. SALES MANAGER DASHBOARD                                           */}
      {/* ==================================================================== */}
      {(role === 'sales_manager' || role === 'field_sales_manager') && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              label="Target Achievement"
              value={fmt(salesManagerMetrics.achievedAmount)}
              subtitle={
                salesManagerMetrics.targetAmount > 0
                  ? `${Math.round((salesManagerMetrics.achievedAmount / salesManagerMetrics.targetAmount) * 100)}% of ${fmt(salesManagerMetrics.targetAmount)}`
                  : 'No monthly target set'
              }
              icon={<Target className="w-4 h-4" />}
              onClick={() => navigate('/sales-targets')}
            />
            <StatCard
              label="Open Quotations"
              value={salesManagerMetrics.openQuotesCount}
              subtitle={`Pipeline: ${fmt(salesManagerMetrics.openPipelineValue)}`}
              icon={<FileText className="w-4 h-4" />}
              onClick={() => navigate('/quotations')}
            />
            {can('sales_orders', 'approve') && (
              <StatCard
                label="Pending Order Approvals"
                value={salesManagerMetrics.pendingApprovalCount}
                subtitle={
                  salesManagerMetrics.pendingApprovalCount > 0
                    ? `${fmt(salesManagerMetrics.pendingOrdersValue)} awaiting sign-off`
                    : 'All orders reviewed'
                }
                icon={<ClipboardCheck className="w-4 h-4" />}
                onClick={() => navigate('/sales-orders')}
              />
            )}
            <StatCard
              label="Active Customers"
              value={salesManagerMetrics.activeCustomersCount}
              subtitle={`${salesManagerMetrics.totalCustomersCount} total assigned`}
              icon={<Building2 className="w-4 h-4" />}
              onClick={() => navigate('/customers')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle>Team Orders vs Quotations</CardTitle>
                  <CardDescription>
                    Live 6-month volume ({salesManagerMetrics.totalQuotesCount} quotes • {salesManagerMetrics.confirmedOrdersCount} confirmed orders)
                  </CardDescription>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />
                    Quotations
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: tenant.theme.accent }}
                    />
                    Confirmed Orders
                  </span>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={salesManagerMetrics.pipelineTrend}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                      contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                    />
                    <Bar dataKey="quotations" name="Quotations" fill="#CBD5E1" radius={[6, 6, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="orders" name="Confirmed Orders" fill={tenant.theme.accent} radius={[6, 6, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <div>
                  <CardTitle>Team Leaderboard</CardTitle>
                  <CardDescription>Confirmed order achievement vs monthly target</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {salesManagerMetrics.leaderboard.length === 0 ? (
                  <EmptyState
                    icon={<Users className="w-5 h-5" />}
                    title="No team members assigned"
                    description="Sales executives reporting to you will appear here with their live target progress."
                  />
                ) : (
                  salesManagerMetrics.leaderboard.map((rep) => {
                    const pct =
                      rep.target > 0
                        ? Math.min(100, Math.round((rep.achieved / rep.target) * 100))
                        : rep.achieved > 0
                        ? 100
                        : 0;
                    return (
                      <div key={rep.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 truncate">{rep.name}</span>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                            {canSeeSensitive('revenue')
                              ? `${fmt(rep.achieved)} (${pct}%)`
                              : `${pct}% (${rep.ordersCount} orders)`}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-accent transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{rep.unitLabel} • {rep.ordersCount} orders</span>
                          {canSeeSensitive('revenue') && rep.target > 0 && (
                            <span className="tabular-nums">Target: {fmt(rep.target)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {/* ==================================================================== */}
      {/* 3. SALES EXECUTIVE DASHBOARD (IN-HOUSE vs FIELD WORKING MODES)       */}
      {/* ==================================================================== */}
      {isSalesExecutiveRole(role) && activeWorkingMode === 'IN_HOUSE' && (() => {
        const activeStore = tenantStores.find((st) => st.id === activeStoreId) ?? null;
        const todayDate = getTenantTodayDate(tenant?.timezone);
        const storePosSales = posSales.filter((s) => s.storeId === activeStoreId);
        const todayStoreBills = storePosSales.filter((s) => s.date === todayDate);
        const todayStoreRevenue = todayStoreBills.reduce((sum, s) => sum + s.grandTotal, 0);
        const myStoreSalesTotal =
          storePosSales
            .filter((s) => s.cashierId === user.id)
            .reduce((sum, s) => sum + s.grandTotal, 0) +
          tenantOrders
            .filter(
              (o) =>
                o.ownerId === user.id &&
                o.salesChannel === 'IN_HOUSE' &&
                o.warehouseId === activeStoreId &&
                o.status !== 'Cancelled'
            )
            .reduce((sum, o) => sum + o.grandTotal, 0);
        const storeStockBalances = stockBalances.filter((b) => b.warehouseId === activeStoreId);
        const storeLowStockBalances = storeStockBalances.filter(
          (b) => computeAvailableStock(b) <= b.reorderLevel
        );
        const openQuotations = tenantQuotations.filter(
          (q) =>
            (scopeOf('quotations') !== 'own' || q.ownerId === user.id) &&
            (q.status === 'Draft' || q.status === 'Sent')
        );

        return (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Store className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-slate-900">
                      {activeStore ? activeStore.name : 'Authorized Store'}
                    </p>
                    {activeStore?.code && (
                      <span className="px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-[11px] font-semibold text-indigo-700">
                        {activeStore.code}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-slate-600">
                    In-House Store Workspace • Stock & POS billing scoped strictly to this store
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {user.roleCategory === 'store_sales_executive' && (
                  <button
                    type="button"
                    onClick={() => navigate('/sales-targets')}
                    className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 hover:border-indigo-300 text-xs transition-colors"
                    title="View store target details"
                  >
                    <Target className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="font-medium text-slate-600">Allocated Store Target:</span>
                    {activeStoreTargets.length === 0 ? (
                      <span className="font-semibold text-slate-500">Not allocated</span>
                    ) : (
                      activeStoreTargets.map((st, idx) => (
                        <span key={st.id} className="font-semibold text-indigo-700 tabular-nums">
                          {idx > 0 && <span className="text-slate-300 mx-1.5">|</span>}
                          {fmt(st.targetAmount)}{' '}
                          <span className="font-medium text-slate-500">
                            ({st.periodType} · {formatTargetPeriodLabel(st.periodType, st.periodLabel)})
                          </span>
                        </span>
                      ))
                    )}
                  </button>
                )}
                {can('pos_billing', 'create') && (
                  <Button size="sm" onClick={() => navigate('/pos-billing')}>
                    <ShoppingBag className="w-3.5 h-3.5" />
                    Launch POS Billing
                  </Button>
                )}
              </div>
            </div>

            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                user.roleCategory === 'store_sales_executive'
                  ? 'xl:grid-cols-5'
                  : 'xl:grid-cols-4'
              } gap-4`}
            >
              <StatCard
                label="Today's Store Bills"
                value={todayStoreBills.length}
                delta={fmt(todayStoreRevenue)}
                deltaTone="positive"
                subtitle={activeStore?.name ?? 'Active Store'}
                icon={<Receipt className="w-4 h-4" />}
                onClick={() => navigate('/sales-history')}
              />
              <StatCard
                label="My Store Sales"
                value={fmt(myStoreSalesTotal)}
                delta={`${storePosSales.filter((s) => s.cashierId === user.id).length} POS bills`}
                deltaTone="neutral"
                subtitle="POS & In-House orders"
                icon={<ShoppingBag className="w-4 h-4" />}
                onClick={() => navigate('/sales-history')}
              />
              <StatCard
                label="My Monthly Target"
                value={fmt(liveMyAchieved)}
                delta={`${Math.round((liveMyAchieved / Math.max(1, liveMyTarget)) * 100)}% Achieved`}
                deltaTone="positive"
                subtitle={`Goal: ${fmt(liveMyTarget)}`}
                icon={<Target className="w-4 h-4" />}
                onClick={() => navigate('/sales-targets')}
              />
              {user.roleCategory === 'store_sales_executive' && (
                <StatCard
                  label="Store Target"
                  value={fmt(liveStoreAchieved)}
                  delta={
                    liveStoreTarget > 0 ? `${storeTargetPct}% Achieved` : 'No store target'
                  }
                  deltaTone={storeTargetPct >= 100 ? 'positive' : 'neutral'}
                  subtitle={
                    storeTargetRec && liveStoreTarget > 0
                      ? `${storeTargetRec.periodType} (${formatTargetPeriodLabel(
                          storeTargetRec.periodType,
                          storeTargetRec.periodLabel
                        )})`
                      : `${activeStore?.name ?? 'Store'} • Not allocated`
                  }
                  icon={<Store className="w-4 h-4" />}
                  onClick={() => navigate('/sales-targets')}
                />
              )}
              <StatCard
                label="Store Low-Stock Alerts"
                value={storeLowStockBalances.length}
                delta={`${storeStockBalances.length} SKUs in store`}
                deltaTone={storeLowStockBalances.length > 0 ? 'warning' : 'positive'}
                subtitle="Below reorder threshold"
                icon={<AlertTriangle className="w-4 h-4" />}
                onClick={() => navigate('/inventory')}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <Card className="lg:col-span-7">
                <CardHeader>
                  <div>
                    <CardTitle>Recent Store Sales & Open Quotations</CardTitle>
                    <CardDescription>
                      Live bills at {activeStore?.name ?? 'selected store'} • {openQuotations.length} open quote(s)
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => navigate('/sales-history')}>
                    Sales history
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {storePosSales.length === 0 ? (
                    <EmptyState
                      icon={<ShoppingBag className="w-5 h-5" />}
                      title="No bills recorded in this store yet"
                      description="Launch POS Billing to create a store invoice or check out a walk-in customer."
                    />
                  ) : (
                    storePosSales.slice(0, 4).map((bill) => (
                      <div key={bill.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">
                            {bill.billNumber} • {bill.customerName}
                          </p>
                          <p className="text-[13px] text-slate-600 mt-0.5">
                            {bill.date} {bill.timestamp.includes('T') ? bill.timestamp.slice(11, 16) : bill.timestamp} • {bill.paymentMethod} • {bill.lines.length} item(s)
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-semibold text-slate-900">{fmt(bill.grandTotal)}</p>
                          <StatusPill tone={bill.paymentStatus === 'Partial' ? 'warning' : 'success'}>
                            {bill.paymentStatus === 'Partial' ? 'Partial' : bill.status}
                          </StatusPill>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader>
                  <div>
                    <CardTitle>Quick Store Actions</CardTitle>
                    <CardDescription>In-House store & counter workflows</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-2.5">
                  {[
                    ...(can('pos_billing', 'create')
                      ? [{ label: 'Launch POS / Counter Billing', path: '/pos-billing', desc: 'Scan SKUs, apply permitted discounts & bill customer' }]
                      : []),
                    { label: 'View Store Stock Availability', path: '/inventory', desc: 'Check live SKU stock at your active store' },
                    ...(can('sales_history', 'view')
                      ? [{ label: 'Sales History & Returns', path: '/sales-history', desc: 'Review store bills, process returns & exchanges' }]
                      : []),
                    ...(can('quotations', 'create')
                      ? [{ label: 'Create Customer Quotation', path: '/quotations', desc: 'Prepare store quote & convert to sales order' }]
                      : []),
                    { label: 'Record Shift Attendance', path: '/attendance', desc: 'Log store shift check-in & check-out' },
                  ].map((act) => (
                    <button
                      key={act.label}
                      type="button"
                      onClick={() => navigate(act.path)}
                      className="p-3 rounded-xl border border-slate-200 hover:border-accent-border hover:bg-accent-soft/30 text-left flex items-center justify-between transition-all"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{act.label}</p>
                        <p className="text-[13px] text-slate-600">{act.desc}</p>
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-accent shrink-0" />
                    </button>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        );
      })()}

      {isSalesExecutiveRole(role) && activeWorkingMode !== 'IN_HOUSE' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              label="My Monthly Target"
              value={fmt(liveMyAchieved)}
              delta={`${Math.round((liveMyAchieved / Math.max(1, liveMyTarget)) * 100)}% Achieved`}
              deltaTone="positive"
              subtitle={`Goal: ${fmt(liveMyTarget)}`}
              icon={<Target className="w-4 h-4" />}
              onClick={() => navigate('/sales-targets')}
            />
            <StatCard
              label="Assigned Customers"
              value={
                scopeOf('customers') === 'assigned'
                  ? tenantCustomers.filter((c) => c.assignedEmployeeId === user.id).length
                  : tenantCustomers.length
              }
              delta={scopeOf('customers') === 'assigned' ? 'Own Scope' : 'CRM Scope'}
              deltaTone="neutral"
              subtitle="Active commercial customers"
              icon={<Building2 className="w-4 h-4" />}
              onClick={() => navigate('/customers')}
            />
            <StatCard
              label="My Quotations"
              value={
                scopeOf('quotations') === 'own'
                  ? tenantQuotations.filter((q) => q.ownerId === user.id).length
                  : tenantQuotations.length
              }
              delta={`${tenantQuotations.filter((q) => q.status === 'Sent' || q.status === 'Draft').length} Active`}
              deltaTone="neutral"
              subtitle="Convert accepted quotes to orders"
              icon={<FileText className="w-4 h-4" />}
              onClick={() => navigate('/quotations')}
            />
            <StatCard
              label="My Tasks"
              value={openTasksCount}
              delta={`${scopedTasks.filter((t) => t.priority === 'High' && t.status !== 'Completed').length} High Priority`}
              deltaTone="warning"
              subtitle="Assigned to you"
              icon={<CheckSquare className="w-4 h-4" />}
              onClick={() => navigate('/tasks')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7">
              <CardHeader>
                <div>
                  <CardTitle>My Assigned Tasks & Customer Follow-ups</CardTitle>
                  <CardDescription>Scoped strictly to your personal assignments</CardDescription>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/tasks')}>
                  All tasks
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {scopedTasks.slice(0, 4).map((t) => (
                  <div key={t.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">{t.title}</p>
                      <p className="text-[13px] text-slate-600 mt-0.5">
                        {t.customerName ? `${t.customerName} • ` : ''}Due {t.dueDate} {t.dueTime}
                      </p>
                    </div>
                    <StatusPill tone={t.status === 'Overdue' ? 'danger' : t.status === 'Completed' ? 'success' : 'info'}>
                      {t.status}
                    </StatusPill>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <div>
                  <CardTitle>Quick Field Actions</CardTitle>
                  <CardDescription>Start common daily workflows</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-2.5">
                {[
                  { label: 'Record Check-In / Attendance', path: '/attendance', desc: 'Log shift start with location consent notice' },
                  { label: 'Log Customer Call', path: '/calls', desc: 'User-entered call outcome & follow-up reminder' },
                  { label: 'Schedule Field Visit', path: '/visits', desc: 'Plan customer site visit & capture remarks' },
                  { label: 'Create Customer Quotation', path: '/quotations', desc: 'Check stock availability & send quote' },
                ].map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    onClick={() => navigate(act.path)}
                    className="p-3 rounded-xl border border-slate-200 hover:border-accent-border hover:bg-accent-soft/30 text-left flex items-center justify-between transition-all"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{act.label}</p>
                      <p className="text-[13px] text-slate-600">{act.desc}</p>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-accent shrink-0" />
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      {/* ==================================================================== */}
      {/* 4. INVENTORY MANAGER DASHBOARD                                       */}
      {/* ==================================================================== */}
      {(role === 'inventory_manager' || role === 'inventory_staff') && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Total Stock Units On-Hand"
              value={liveOnHand.toLocaleString()}
              delta={selectedBranch ? selectedBranch.name : 'All Warehouses'}
              deltaTone="neutral"
              subtitle="Reserved units locked per order"
              icon={<Boxes className="w-4 h-4" />}
              onClick={() => navigate('/inventory')}
            />
            <StatCard
              label="Low Stock Alerts"
              value={liveLowStockCount}
              delta={`${liveLowStock.filter((i) => computeAvailableStock(i) <= Math.floor(i.reorderLevel * 0.4)).length} Critical`}
              deltaTone={liveLowStockCount > 0 ? 'negative' : 'positive'}
              subtitle="Below configured reorder level"
              icon={<AlertTriangle className="w-4 h-4" />}
              onClick={() => navigate('/inventory')}
            />
            <StatCard
              label="Pending Dispatches"
              value={data.kpis.pendingDispatches}
              delta="Picking Queue"
              deltaTone="neutral"
              subtitle="Confirmed orders awaiting fulfilment"
              icon={<Truck className="w-4 h-4" />}
              onClick={() => navigate('/dispatch')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-6">
              <CardHeader>
                <div>
                  <CardTitle>Weekly Inbound vs Outbound Movements</CardTitle>
                  <CardDescription>Physical stock units received and dispatched</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.stockTrend} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
                    <Bar dataKey="inbound" name="Inbound Receipts" fill={tenant.theme.accent} radius={[6, 6, 0, 0]} />
                    <Bar dataKey="outbound" name="Outbound Dispatch" fill="#94A3B8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="lg:col-span-6 overflow-hidden">
              <CardHeader>
                <div>
                  <CardTitle>Low-Stock Threshold Watchlist</CardTitle>
                  <CardDescription>SKUs requiring replenishment or inter-warehouse transfer</CardDescription>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/transfers')}>
                  Create Transfer
                </Button>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                      <th className="py-2.5 px-4">Product / SKU</th>
                      <th className="py-2.5 px-4">Warehouse</th>
                      <th className="py-2.5 px-4 text-right">Avail / Min</th>
                      <th className="py-2.5 px-4">Alert</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {displayedLowStockWatchlist.map((item) => (
                      <tr key={item.sku} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{item.productName}</p>
                          <p className="text-[13px] text-slate-600 font-mono">{item.sku}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{item.warehouse}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                          {item.available} / {item.reorderLevel}
                        </td>
                        <td className="py-3 px-4">
                          <StatusPill tone={item.status === 'Critical' ? 'danger' : 'warning'}>
                            {item.status}
                          </StatusPill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </>
      )}

      {/* ==================================================================== */}
      {/* 5. BILLING STAFF / STORE / ACCOUNTS DASHBOARD                        */}
      {/* ==================================================================== */}
      {(role === 'billing_staff' || role === 'store_manager') && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              label="Today's Counter Billing"
              value={fmt(data.kpis.posTodaySales)}
              delta={`${data.kpis.posTransactionsToday} Receipts`}
              deltaTone="positive"
              subtitle={user.storeName ?? 'Active Store Counter'}
              icon={<ShoppingBag className="w-4 h-4" />}
              onClick={() => can('pos_billing', 'view') && navigate('/pos-billing')}
            />
            <StatCard
              label="Store Invoices Pending"
              value={data.kpis.overdueInvoicesCount}
              delta="Needs Follow-up"
              deltaTone="warning"
              subtitle="Partially paid or due today"
              icon={<Receipt className="w-4 h-4" />}
              onClick={() => navigate('/invoices')}
            />
            <StatCard
              label="Shift Closing Status"
              value="Open"
              delta="Counter Active"
              deltaTone="info"
              subtitle="Reconcile cash & card at EOD"
              icon={<ClipboardCheck className="w-4 h-4" />}
              onClick={() => can('daily_closing', 'view') && navigate('/daily-closing')}
            />
            <StatCard
              label="Returns Queue"
              value={storeReturns.filter((r) => r.status === 'Pending Inspection').length}
              delta="Inspection Required"
              deltaTone="neutral"
              subtitle="Items held until accepted"
              icon={<Boxes className="w-4 h-4" />}
              onClick={() => can('returns_exchanges', 'view') && navigate('/returns-exchanges')}
            />
          </div>

          <Card className="overflow-hidden">
            <CardHeader>
              <div>
                <CardTitle>Recent Store Counter Transactions</CardTitle>
                <CardDescription>
                  Recent POS counter and invoice entries
                </CardDescription>
              </div>
              {can('daily_closing', 'view') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/daily-closing')}
                >
                  Daily Closing
                </Button>
              )}
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                    <th className="py-2.5 px-4">Bill / Invoice #</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Items</th>
                    <th className="py-2.5 px-4">Method</th>
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {(posSales.length > 0
                    ? posSales.slice(0, 5).map((ps) => ({
                        invoiceNo: ps.billNumber,
                        customer: ps.customerName,
                        itemsCount: ps.lines.reduce((a, l) => a + l.quantity, 0),
                        method: ps.paymentMethod,
                        time: ps.timestamp,
                        amount: ps.grandTotal,
                        status: ps.status === 'Completed' ? 'Paid' : 'Partially Paid',
                      }))
                    : data.storeTransactions
                  ).map((tx) => (
                    <tr key={tx.invoiceNo} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">{tx.invoiceNo}</td>
                      <td className="py-3 px-4 text-slate-700">{tx.customer}</td>
                      <td className="py-3 px-4 tabular-nums text-slate-600">{tx.itemsCount}</td>
                      <td className="py-3 px-4 text-slate-600">{tx.method}</td>
                      <td className="py-3 px-4 text-slate-500">{tx.time}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                        {fmt(tx.amount)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill tone={tx.status === 'Paid' ? 'success' : 'warning'}>
                          {tx.status}
                        </StatusPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {role === 'accounts_manager' && (() => {
        const totalInvoiced = tenantInvoices.reduce((sum, inv) => sum + inv.grandTotal, 0);
        const totalCollected = tenantPayments
          .filter((p) => !p.isRefund)
          .reduce((sum, p) => sum + p.amount, 0);
        const totalOutstanding = tenantInvoices.reduce((sum, inv) => sum + inv.outstandingAmount, 0);
        const overdueInvoices = tenantInvoices.filter((inv) => inv.status === 'Overdue');
        const openInvoices = tenantInvoices
          .filter((inv) => inv.outstandingAmount > 0)
          .slice(0, 6);
        const pendingClosings = tenantDailyClosings.filter((dc) => dc.status === 'Submitted');

        return (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Invoiced"
                value={fmt(totalInvoiced)}
                subtitle={`${tenantInvoices.length} commercial invoices`}
                icon={<FileText className="h-4 w-4 text-indigo-600" />}
                onClick={() => navigate('/invoices?tab=invoices')}
              />
              <StatCard
                label="Total Collected"
                value={fmt(totalCollected)}
                subtitle={`${tenantPayments.filter((p) => !p.isRefund).length} settled payments`}
                icon={<Wallet className="h-4 w-4 text-emerald-600" />}
                onClick={() => navigate('/invoices?tab=payments')}
              />
              <StatCard
                label="Receivables Outstanding"
                value={fmt(totalOutstanding)}
                subtitle={
                  overdueInvoices.length > 0
                    ? `${overdueInvoices.length} overdue invoice${overdueInvoices.length > 1 ? 's' : ''}`
                    : 'No overdue invoices'
                }
                icon={<Receipt className="h-4 w-4 text-amber-600" />}
                onClick={() => navigate('/invoices?tab=invoices')}
              />
              <StatCard
                label="Pending Daily Closings"
                value={String(pendingClosings.length)}
                subtitle={
                  pendingClosings.length > 0
                    ? 'Awaiting accounts approval'
                    : 'All store closings approved'
                }
                icon={<ClipboardCheck className="h-4 w-4 text-slate-600" />}
                onClick={() => navigate('/daily-closing')}
              />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader className="flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle>Overdue &amp; Open Invoices</CardTitle>
                    <CardDescription>
                      Outstanding customer receivables requiring follow-up or payment allocation.
                    </CardDescription>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('/invoices?tab=invoices')}
                  >
                    Open Invoices
                    <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                </CardHeader>
                <div className="overflow-x-auto">
                  {openInvoices.length === 0 ? (
                    <EmptyState
                      icon={<FileText className="h-6 w-6 text-slate-400" />}
                      title="All invoices settled"
                      description="There are no open or overdue receivables right now."
                    />
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-y border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-4">Invoice #</th>
                          <th className="py-2.5 px-4">Customer</th>
                          <th className="py-2.5 px-4">Due Date</th>
                          <th className="py-2.5 px-4 text-right">Total</th>
                          <th className="py-2.5 px-4 text-right">Outstanding</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {openInvoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-3 px-4 text-slate-700">{inv.customerName}</td>
                            <td className="py-3 px-4 text-slate-500">{inv.dueDate}</td>
                            <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                              {fmt(inv.grandTotal)}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                              {fmt(inv.outstandingAmount)}
                            </td>
                            <td className="py-3 px-4">
                              <StatusPill tone={inv.status === 'Overdue' ? 'danger' : 'warning'}>
                                {inv.status}
                              </StatusPill>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => navigate('/invoices?tab=payments')}
                              >
                                Record Payment
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle>Recent Payments &amp; Closings</CardTitle>
                    <CardDescription>Latest settlements &amp; counter reconciliations</CardDescription>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('/daily-closing')}
                  >
                    Closings
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {pendingClosings.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                      <p className="font-semibold">
                        {pendingClosings.length} Daily Closing{pendingClosings.length > 1 ? 's' : ''} Pending Approval
                      </p>
                      <p className="mt-0.5 text-amber-800">
                        Latest: {pendingClosings[0].closingNumber} ({pendingClosings[0].storeName})
                      </p>
                    </div>
                  )}
                  {tenantPayments.slice(0, 4).map((pay) => (
                    <div
                      key={pay.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">{pay.customerName}</p>
                        <p className="text-xs text-slate-500">
                          {pay.paymentNumber} • {pay.method} • {pay.date}
                        </p>
                      </div>
                      <span className="ml-2 shrink-0 font-semibold tabular-nums text-emerald-700">
                        {fmt(pay.amount)}
                      </span>
                    </div>
                  ))}
                  {tenantPayments.length === 0 && (
                    <p className="text-xs text-slate-500">No payments recorded yet.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        );
      })()}
    </div>
  );
};
