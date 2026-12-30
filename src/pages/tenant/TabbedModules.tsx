import React from 'react';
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

const ApprovalsTabPanel: React.FC = () => {
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const tenantDatasets = useAppStore((s) => s.tenantDatasets);
  const resolvedApprovalIds = useAppStore((s) => s.resolvedApprovalIds[s.activeTenantId] ?? []);
  const resolveApprovalItem = useAppStore((s) => s.resolveApprovalItem);
  const { user, tenant, can, canSeeSensitive, hasCapability } = usePermissions();

  if (!tenant || !user) return null;

  const data = tenantDatasets[activeTenantId];
  const pendingApprovals = (data?.approvalQueue ?? []).filter(
    (item) =>
      !resolvedApprovalIds.includes(item.id) &&
      can(item.module, 'view') &&
      (user.roleCategory === 'company_super_admin' || can(item.module, 'approve'))
  );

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
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
};

export const NotificationsApprovalsHubPage: React.FC = () => {
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const notifications = useAppStore((s) => s.tenantNotifications[s.activeTenantId] ?? []);
  const tenantDatasets = useAppStore((s) => s.tenantDatasets);
  const resolvedApprovalIds = useAppStore((s) => s.resolvedApprovalIds[s.activeTenantId] ?? []);
  const { user, can } = usePermissions();

  const unreadCount = notifications.filter(
    (n) => !n.read && (!n.requiredModule || can(n.requiredModule, 'view'))
  ).length;
  const openApprovalsCount = (tenantDatasets[activeTenantId]?.approvalQueue ?? []).filter(
    (item) =>
      !resolvedApprovalIds.includes(item.id) &&
      can(item.module, 'view') &&
      (user?.roleCategory === 'company_super_admin' || can(item.module, 'approve'))
  ).length;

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
          badge: openApprovalsCount > 0 ? openApprovalsCount : undefined,
          render: () => <ApprovalsTabPanel />,
        },
      ]}
    />
  );
};
