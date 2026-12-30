import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '@/services/apiClient';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Boxes,
  Check,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  GitBranch,
  History,
  Lock,
  MapPin,
  Package,
  QrCode,
  Receipt,
  RefreshCw,
  Store,
  Truck,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import { ModuleKey } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmbeddedTabProvider,
  EmptyState,
  PageHeader,
  StatusPill,
  TabBar,
} from '@/components/ui/primitives';
import { LocationsPage } from '@/pages/tenant/LocationsPage';
import { AttendancePage } from '@/pages/tenant/AttendancePage';
import { VisitsPage } from '@/pages/tenant/VisitsPage';
import { FieldMapPanel } from '@/components/crm/FieldMapPanel';
import { ProductCataloguePage } from '@/pages/tenant/ProductCataloguePage';
import { QrBarcodePage } from '@/pages/tenant/QrBarcodePage';
import { InventoryPage } from '@/pages/tenant/InventoryPage';
import { StockMovementsPage } from '@/pages/tenant/StockMovementsPage';
import { TransfersPage } from '@/pages/tenant/TransfersPage';
import { SalesOrdersPage } from '@/pages/tenant/SalesOrdersPage';
import { DispatchPage } from '@/pages/tenant/DispatchPage';
import { InvoicesPage } from '@/pages/tenant/InvoicesPage';
import { PaymentsPage } from '@/pages/tenant/PaymentsPage';
import { SalesHistoryPage } from '@/pages/tenant/SalesHistoryPage';
import { ReturnsExchangesPage } from '@/pages/tenant/ReturnsExchangesPage';
import { ReportsPage } from '@/pages/tenant/ReportsPage';
import { AnalyticsPage } from '@/pages/tenant/AnalyticsPage';
import { NotificationsPage } from '@/pages/tenant/NotificationsPage';

interface TabDef {
  id: string;
  label: string;
  module: ModuleKey;
  icon?: React.ReactNode;
  badge?: string | number;
  render: () => React.ReactNode;
}

const TabbedWorkspaceShell: React.FC<{
  sectionLabel: string;
  title: string;
  description: string;
  tabs: TabDef[];
  defaultTabId?: string;
}> = ({ sectionLabel, title, description, tabs, defaultTabId }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenant, can } = usePermissions();

  if (!tenant) return null;

  const visibleTabs = tabs.filter((t) => can(t.module, 'view'));

  if (visibleTabs.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: sectionLabel }, { label: title }]}
          title={title}
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title={`${title} Restricted`}
              description="Your current role permissions do not allow viewing any tabs in this section."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const requestedTab = searchParams.get('tab');
  const active =
    visibleTabs.find((t) => t.id === requestedTab) ??
    visibleTabs.find((t) => t.id === defaultTabId) ??
    visibleTabs[0];

  const handleSelectTab = (tabId: string) => {
    setSearchParams({ tab: tabId }, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: sectionLabel },
          { label: title },
        ]}
        title={title}
        description={description}
        onNavigate={(to) => navigate(to)}
      />

      <TabBar
        tabs={visibleTabs.map((t) => ({
          id: t.id,
          label: t.label,
          icon: t.icon,
          badge: t.badge,
        }))}
        activeTab={active.id}
        onChange={handleSelectTab}
      />

      <EmbeddedTabProvider>{active.render()}</EmbeddedTabProvider>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                       Merged Workspace Hub Components                      */
/* -------------------------------------------------------------------------- */

export const LocationsHubPage: React.FC = () => {
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const branches = useAppStore((s) => s.tenants[s.activeTenantId]?.branches ?? []);
  const stores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);

  return (
    <TabbedWorkspaceShell
      key={activeTenantId}
      sectionLabel="Organization"
      title="Locations"
      description="Manage regional branches, customer-facing stores, and stock warehouses across your company."
      tabs={[
        {
          id: 'branches',
          label: 'Branches',
          module: 'branches',
          icon: <GitBranch className="w-3.5 h-3.5" />,
          badge: branches.length,
          render: () => <LocationsPage kind="branches" />,
        },
        {
          id: 'stores',
          label: 'Stores',
          module: 'stores',
          icon: <Store className="w-3.5 h-3.5" />,
          badge: stores.length,
          render: () => <LocationsPage kind="stores" />,
        },
        {
          id: 'warehouses',
          label: 'Warehouses',
          module: 'warehouses',
          icon: <Warehouse className="w-3.5 h-3.5" />,
          badge: warehouses.length,
          render: () => <LocationsPage kind="warehouses" />,
        },
      ]}
    />
  );
};

export const AttendanceVisitsHubPage: React.FC = () => {
  const { user, hasCapability } = usePermissions();
  const activeWorkingMode = useAppStore((s) => s.activeWorkingMode);
  const isSalesExecInHouse =
    (user?.roleCategory === 'field_sales_executive' ||
      user?.roleCategory === 'store_sales_executive') &&
    activeWorkingMode === 'IN_HOUSE';
  const isUnpermittedAdmin =
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  if (isUnpermittedAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'CRM & Activities' }, { label: 'Attendance & Field Visits' }]}
          title="Attendance & Field Visits"
          badge={<StatusPill tone="locked">Monitoring Restricted</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Employee Monitoring Restricted"
              description="An Admin without monitoring or attendance/visits delegation cannot view employee attendance logs, field visits, or route maps."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <TabbedWorkspaceShell
      sectionLabel="CRM & Activities"
      title={isSalesExecInHouse ? 'Store Shift Attendance' : 'Attendance & Field Visits'}
      description={
        isSalesExecInHouse
          ? 'Check-in/out logs and shift attendance corrections.'
          : 'Check-in/out logs, attendance corrections, customer visits, and field route tracking.'
      }
      tabs={[
        {
          id: 'attendance',
          label: 'Attendance',
          module: 'attendance',
          icon: <ClipboardCheck className="w-3.5 h-3.5" />,
          render: () => <AttendancePage />,
        },
        ...(!isSalesExecInHouse
          ? [
              {
                id: 'visits',
                label: 'Visits',
                module: 'visits' as const,
                icon: <MapPin className="w-3.5 h-3.5" />,
                render: () => <VisitsPage />,
              },
              {
                id: 'map',
                label: 'Route Map',
                module: 'visits' as const,
                icon: <MapPin className="w-3.5 h-3.5" />,
                render: () => <FieldMapPanel />,
              },
            ]
          : []),
      ]}
    />
  );
};

export const ProductCatalogueHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Products & Inventory"
    title="Product Catalogue"
    description="Manage products, multi-variant SKUs, and QR/barcode labels."
    tabs={[
      {
        id: 'products',
        label: 'Products',
        module: 'product_catalogue',
        icon: <Package className="w-3.5 h-3.5" />,
        render: () => <ProductCataloguePage />,
      },
      {
        id: 'qr',
        label: 'QR / Barcode',
        module: 'qr_barcode',
        icon: <QrCode className="w-3.5 h-3.5" />,
        render: () => <QrBarcodePage />,
      },
    ]}
  />
);

export const InventoryHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Products & Inventory"
    title="Inventory"
    description="Track on-hand, reserved, available, and damaged stock, movements, and inter-warehouse transfers."
    tabs={[
      {
        id: 'stock',
        label: 'Stock',
        module: 'inventory',
        icon: <Boxes className="w-3.5 h-3.5" />,
        render: () => <InventoryPage />,
      },
      {
        id: 'movements',
        label: 'Movements',
        module: 'stock_movements',
        icon: <History className="w-3.5 h-3.5" />,
        render: () => <StockMovementsPage />,
      },
      {
        id: 'transfers',
        label: 'Transfers',
        module: 'transfers',
        icon: <RefreshCw className="w-3.5 h-3.5" />,
        render: () => <TransfersPage />,
      },
    ]}
  />
);

export const SalesOrdersHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Sales Management"
    title="Sales Orders"
    description="Manage sales orders, stock availability reservations, picking, and dispatch fulfilment."
    tabs={[
      {
        id: 'orders',
        label: 'Sales Orders',
        module: 'sales_orders',
        icon: <ClipboardList className="w-3.5 h-3.5" />,
        render: () => <SalesOrdersPage />,
      },
      {
        id: 'dispatch',
        label: 'Dispatch',
        module: 'dispatch',
        icon: <Truck className="w-3.5 h-3.5" />,
        render: () => <DispatchPage />,
      },
    ]}
  />
);

export const InvoicesPaymentsHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Sales & Transactions"
    title="Invoices & Payments"
    description="Issue commercial invoices, collect customer payments, and allocate settlements across balances."
    tabs={[
      {
        id: 'invoices',
        label: 'Invoices',
        module: 'invoices',
        icon: <Receipt className="w-3.5 h-3.5" />,
        render: () => <InvoicesPage />,
      },
      {
        id: 'payments',
        label: 'Payments',
        module: 'payments',
        icon: <Wallet className="w-3.5 h-3.5" />,
        render: () => <PaymentsPage />,
      },
    ]}
  />
);

export const SalesHistoryReturnsHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Store Operations"
    title="Sales History & Returns"
    description="Review store counter bills, inspect returns before restock acceptance, and manage credit notes."
    tabs={[
      {
        id: 'sales',
        label: 'Sales',
        module: 'sales_history',
        icon: <History className="w-3.5 h-3.5" />,
        render: () => <SalesHistoryPage />,
      },
      {
        id: 'returns',
        label: 'Returns & Exchanges',
        module: 'returns_exchanges',
        icon: <RefreshCw className="w-3.5 h-3.5" />,
        render: () => <ReturnsExchangesPage />,
      },
    ]}
  />
);

export const ReportsAnalyticsHubPage: React.FC = () => (
  <TabbedWorkspaceShell
    sectionLabel="Insights"
    title="Reports & Analytics"
    description="Permission-scoped operational reports, interactive visual trends, and audited exports."
    tabs={[
      {
        id: 'reports',
        label: 'Reports',
        module: 'reports',
        icon: <FileSpreadsheet className="w-3.5 h-3.5" />,
        render: () => <ReportsPage />,
      },
      {
        id: 'analytics',
        label: 'Analytics',
        module: 'analytics',
        icon: <BarChart3 className="w-3.5 h-3.5" />,
        render: () => <AnalyticsPage />,
      },
    ]}
  />
);

interface LiveApprovalRow {
  id: string;
  entityId: string;
  kind: 'quotation' | 'sales_order' | 'stock_adjustment';
  type: string;
  module: 'quotations' | 'sales_orders' | 'inventory';
  reference: string;
  subject: string;
  amount?: number;
  requestedBy: string;
  submittedAt: string;
}

const ApprovalsTabPanel: React.FC = () => {
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, canSeeSensitive, hasCapability } = usePermissions();
  const [pendingApprovals, setPendingApprovals] = useState<LiveApprovalRow[]>([]);

  const loadApprovals = useCallback(async () => {
    if (!tenant || !user) return;
    const rows: LiveApprovalRow[] = [];
    const [qRes, soRes, adjRes] = await Promise.allSettled([
      can('quotations', 'approve') || user.roleCategory === 'company_super_admin'
        ? apiRequest<{ items: Array<{ id: string; quotationNumber: string; customerName: string; totalAmount: number; status: string; createdByName?: string; createdAt: string }> }>('/quotations?pageSize=50')
        : Promise.resolve({ items: [] }),
      can('sales_orders', 'approve') || user.roleCategory === 'company_super_admin'
        ? apiRequest<{ items: Array<{ id: string; orderNumber: string; customerName: string; totalAmount: number; status: string; createdByName?: string; createdAt: string }> }>('/sales-orders?pageSize=50')
        : Promise.resolve({ items: [] }),
      can('inventory', 'approve') || user.roleCategory === 'company_super_admin'
        ? apiRequest<{ items: Array<{ id: string; adjustmentNumber: string; adjustmentReason: string; status: string; requestedByUser?: { firstName: string; lastName: string }; createdAt: string }> }>('/inventory/adjustments/pending')
        : Promise.resolve({ items: [] }),
    ]);
    if (qRes.status === 'fulfilled') {
      for (const q of qRes.value.items ?? []) {
        if (q.status === 'PENDING_APPROVAL') {
          rows.push({
            id: `qt-${q.id}`,
            entityId: q.id,
            kind: 'quotation',
            type: 'Quotation Discount',
            module: 'quotations',
            reference: q.quotationNumber,
            subject: `${q.customerName} — Discount approval needed`,
            amount: Number(q.totalAmount),
            requestedBy: q.createdByName || 'Sales Rep',
            submittedAt: String(q.createdAt).slice(0, 10),
          });
        }
      }
    }
    if (soRes.status === 'fulfilled') {
      for (const o of soRes.value.items ?? []) {
        if (o.status === 'PENDING_APPROVAL') {
          rows.push({
            id: `so-${o.id}`,
            entityId: o.id,
            kind: 'sales_order',
            type: 'Sales Order',
            module: 'sales_orders',
            reference: o.orderNumber,
            subject: `${o.customerName} — Order confirmation approval`,
            amount: Number(o.totalAmount),
            requestedBy: o.createdByName || 'Sales Rep',
            submittedAt: String(o.createdAt).slice(0, 10),
          });
        }
      }
    }
    if (adjRes.status === 'fulfilled') {
      for (const a of adjRes.value.items ?? []) {
        if (a.status === 'PENDING_APPROVAL') {
          const reqName = a.requestedByUser
            ? `${a.requestedByUser.firstName} ${a.requestedByUser.lastName}`.trim()
            : 'Inventory Staff';
          rows.push({
            id: `adj-${a.id}`,
            entityId: a.id,
            kind: 'stock_adjustment',
            type: 'Stock Adjustment',
            module: 'inventory',
            reference: a.adjustmentNumber,
            subject: a.adjustmentReason,
            requestedBy: reqName,
            submittedAt: String(a.createdAt).slice(0, 10),
          });
        }
      }
    }
    setPendingApprovals(rows);
  }, [tenant, user, can]);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const handleDecision = async (row: LiveApprovalRow, approve: boolean) => {
    try {
      if (row.kind === 'quotation') {
        await apiRequest(`/quotations/${row.entityId}/review`, {
          method: 'POST',
          body: { decision: approve ? 'SENT' : 'REJECTED' },
        });
      } else if (row.kind === 'sales_order') {
        await apiRequest(`/sales-orders/${row.entityId}/review`, {
          method: 'POST',
          body: { decision: approve ? 'APPROVED' : 'REJECTED' },
        });
      } else {
        await apiRequest(`/inventory/adjustments/${row.entityId}/review`, {
          method: 'POST',
          body: { decision: approve ? 'APPROVE' : 'REJECT' },
        });
      }
      addToast({ title: `${row.reference} ${approve ? 'approved' : 'declined'}`, tone: approve ? 'success' : 'info' });
      await loadApprovals();
    } catch (err) {
      addToast({
        title: 'Approval action failed',
        description: err instanceof Error ? err.message : 'Unable to review item',
        tone: 'error',
      });
    }
  };

  if (!tenant || !user) return null;

  const showRevenue =
    canSeeSensitive('revenue') &&
    (hasCapability('viewSalesReports') ||
      user.roleCategory === 'company_super_admin' ||
      user.roleCategory === 'sales_manager' ||
      user.roleCategory === 'accounts_manager');

  const fmt = (amount: number) => formatTenantCurrency(tenant, amount);

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Pending Approvals Queue</CardTitle>
          <CardDescription>
            Authorized quotation, order, return, and stock adjustment approvals for {tenant.name}
          </CardDescription>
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
            description="All pending quotations, orders, and stock adjustments within your authority have been reviewed."
          />
        ) : (
          pendingApprovals.map((apr) => (
            <div
              key={apr.id}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <StatusPill tone="neutral" hideIcon>
                      {apr.type}
                    </StatusPill>
                    <span className="text-xs font-bold text-slate-900">{apr.reference}</span>
                  </div>
                  <p className="text-xs text-slate-700 mt-1">{apr.subject}</p>
                </div>
                {apr.amount !== undefined && showRevenue && (
                  <span className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                    {fmt(apr.amount)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="text-[13px] text-slate-600">
                  {apr.requestedBy} • {apr.submittedAt}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleDecision(apr, false)}
                  >
                    <X className="w-3 h-3" />
                    Decline
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void handleDecision(apr, true)}
                  >
                    <Check className="w-3 h-3" />
                    Approve
                  </Button>
                </div>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
};

export const NotificationsApprovalsHubPage: React.FC = () => {
  const { can } = usePermissions();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!can('notifications', 'view')) return;
    apiRequest<{ unreadCount?: number }>('/notifications?pageSize=1')
      .then((res) => setUnreadCount(res.unreadCount ?? 0))
      .catch(() => {});
  }, [can]);

  return (
    <TabbedWorkspaceShell
      sectionLabel="Administration"
      title="Notifications & Approvals"
      description="Monitor workspace alerts, notification preferences, and sign-off approval queues."
      tabs={[
        {
          id: 'notifications',
          label: 'Notifications',
          module: 'notifications',
          icon: <Bell className="w-3.5 h-3.5" />,
          badge: unreadCount > 0 ? unreadCount : undefined,
          render: () => <NotificationsPage />,
        },
        {
          id: 'approvals',
          label: 'Approvals',
          module: 'notifications',
          icon: <CheckSquare className="w-3.5 h-3.5" />,
          render: () => <ApprovalsTabPanel />,
        },
      ]}
    />
  );
};
