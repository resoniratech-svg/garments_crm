import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { isSalesExecutiveRole, useAppStore } from '@/store/useAppStore';
import { setOnSessionExpired } from '@/services/apiClient';
import { ALL_NAV_ITEMS, getDefaultTenantRoute } from '@/config/navigation';
import { AppShell } from '@/components/shell/AppShell';
import { WorkingModeGate } from '@/components/shell/WorkingModeGate';
import { ToastContainer } from '@/components/shell/ToastContainer';
import { LoginPage } from '@/pages/LoginPage';
import { PlatformDashboardPage } from '@/pages/platform/PlatformDashboardPage';
import { TenantOnboardingPage } from '@/pages/platform/TenantOnboardingPage';
import { TenantDashboardPage } from '@/pages/tenant/TenantDashboardPage';
import { CompanySettingsPage } from '@/pages/tenant/CompanySettingsPage';
import { AdminManagementPage } from '@/pages/tenant/AdminManagementPage';
import { EmployeesPage } from '@/pages/tenant/EmployeesPage';
import { EmployeeProfilePage } from '@/pages/tenant/EmployeeProfilePage';
import { RolesPermissionsPage } from '@/pages/tenant/RolesPermissionsPage';
import { CustomersPage } from '@/pages/tenant/CustomersPage';
import { CustomerProfilePage } from '@/pages/tenant/CustomerProfilePage';
import { LeadsPage } from '@/pages/tenant/LeadsPage';
import { LeadDetailPage } from '@/pages/tenant/LeadDetailPage';
import { CallsPage } from '@/pages/tenant/CallsPage';
import { TasksPage } from '@/pages/tenant/TasksPage';
import { CalendarPage } from '@/pages/tenant/CalendarPage';
import { SalesTargetsPage } from '@/pages/tenant/SalesTargetsPage';
import { QuotationsPage } from '@/pages/tenant/QuotationsPage';
import { SalesOrdersPage } from '@/pages/tenant/SalesOrdersPage';
import { CustomerLedgerPage } from '@/pages/tenant/CustomerLedgerPage';
import { PosBillingPage } from '@/pages/tenant/PosBillingPage';
import { DailyClosingPage } from '@/pages/tenant/DailyClosingPage';
import { AuditLogsPage } from '@/pages/tenant/AuditLogsPage';
import { SubscriptionPage } from '@/pages/tenant/SubscriptionPage';
import {
  AttendanceVisitsHubPage,
  InventoryHubPage,
  InvoicesPaymentsHubPage,
  LocationsHubPage,
  NotificationsApprovalsHubPage,
  ProductCatalogueHubPage,
  ReportsAnalyticsHubPage,
  SalesHistoryReturnsHubPage,
} from '@/pages/tenant/TabbedModules';
import { LeavesPage } from '@/pages/tenant/LeavesPage';
import {
  PlatformCompaniesPage,
  PlatformPlansPage,
  PlatformSubscriptionsPage,
  PlatformUsagePage,
} from '@/pages/platform/PlatformTenantsBillingPages';
import {
  PlatformAdminsPage,
  PlatformSupportAccessPage,
  PlatformAuditLogPage,
  PlatformSettingsPage,
} from '@/pages/platform/PlatformGovernancePages';
import { ModulePlaceholderPage } from '@/pages/ModulePlaceholderPage';

const RedirectToTab: React.FC<{ to: string; tab: string }> = ({ to, tab }) => {
  const [searchParams] = useSearchParams();
  const next = new URLSearchParams(searchParams);
  next.set('tab', tab);
  return <Navigate to={`${to}?${next.toString()}`} replace />;
};

const ProtectedRoutes: React.FC = () => {
  const currentUser = useAppStore((s) => s.currentUser);
  const environment = useAppStore((s) => s.environment);
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const activeWorkingMode = useAppStore((s) => s.activeWorkingMode);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const tenants = useAppStore((s) => s.tenants);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (
    environment === 'tenant' &&
    isSalesExecutiveRole(currentUser.roleCategory) &&
    (!activeWorkingMode || (activeWorkingMode === 'IN_HOUSE' && !activeStoreId))
  ) {
    return <WorkingModeGate />;
  }

  const defaultRoute =
    environment === 'platform'
      ? '/platform/dashboard'
      : getDefaultTenantRoute(currentUser, tenants[activeTenantId]);

  const implementedIds = new Set([
    'platform_dashboard',
    'platform_onboarding',
    'dashboard',
    'company_settings',
    'admin_management',
    'employees',
    'roles_permissions',
    'branches',
    'stores',
    'warehouses',
    'leads',
    'customers',
    'calls',
    'attendance',
    'leaves',
    'visits',
    'tasks',
    'calendar',
    'notifications',
    'sales_targets',
    'categories',
    'product_catalogue',
    'qr_barcode',
    'inventory',
    'stock_movements',
    'transfers',
    'quotations',
    'sales_orders',
    'dispatch',
    'invoices',
    'payments',
    'customer_ledger',
    'pos_billing',
    'sales_history',
    'returns_exchanges',
    'daily_closing',
    'reports',
    'analytics',
    'audit_logs',
    'subscription',
    'platform_companies',
    'platform_plans',
    'platform_subscriptions',
    'platform_usage',
    'platform_admins',
    'platform_support_access',
    'platform_audit_log',
    'platform_settings',
  ]);

  const placeholderItems = ALL_NAV_ITEMS.filter(
    (item) => !implementedIds.has(item.id)
  );

  return (
    <AppShell>
      <Routes key={environment === 'tenant' ? activeTenantId : 'platform'}>
        <Route
          path="/platform/dashboard"
          element={
            environment === 'platform' ? (
              <PlatformDashboardPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/onboarding"
          element={
            environment === 'platform' ? (
              <TenantOnboardingPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/companies"
          element={
            environment === 'platform' ? (
              <PlatformCompaniesPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/plans"
          element={
            environment === 'platform' ? (
              <PlatformPlansPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/subscriptions"
          element={
            environment === 'platform' ? (
              <PlatformSubscriptionsPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/usage"
          element={
            environment === 'platform' ? (
              <PlatformUsagePage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/admins"
          element={
            environment === 'platform' ? (
              <PlatformAdminsPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/support-access"
          element={
            environment === 'platform' ? (
              <PlatformSupportAccessPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/audit-log"
          element={
            environment === 'platform' ? (
              <PlatformAuditLogPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/platform/settings"
          element={
            environment === 'platform' ? (
              <PlatformSettingsPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="/dashboard"
          element={
            environment === 'tenant' ? (
              <TenantDashboardPage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/company-settings"
          element={
            environment === 'tenant' ? (
              <CompanySettingsPage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/admin-management"
          element={
            environment === 'tenant' ? (
              <AdminManagementPage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/employees"
          element={
            environment === 'tenant' ? (
              <EmployeesPage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/employees/:employeeId"
          element={
            environment === 'tenant' ? (
              <EmployeeProfilePage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/roles-permissions"
          element={
            environment === 'tenant' ? (
              <RolesPermissionsPage />
            ) : (
              <Navigate to="/platform/dashboard" replace />
            )
          }
        />
        <Route
          path="/departments"
          element={
            environment === 'tenant' ? <Navigate to="/employees" replace /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/teams"
          element={
            environment === 'tenant' ? <Navigate to="/employees" replace /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/locations"
          element={
            environment === 'tenant' ? <LocationsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/branches"
          element={
            environment === 'tenant' ? <RedirectToTab to="/locations" tab="branches" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/stores"
          element={
            environment === 'tenant' ? <RedirectToTab to="/locations" tab="stores" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/warehouses"
          element={
            environment === 'tenant' ? <RedirectToTab to="/locations" tab="warehouses" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/leads"
          element={
            environment === 'tenant' ? <LeadsPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/leads/:leadId"
          element={
            environment === 'tenant' ? <LeadDetailPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/customers"
          element={
            environment === 'tenant' ? <CustomersPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/customers/:customerId"
          element={
            environment === 'tenant' ? <CustomerProfilePage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/calls"
          element={
            environment === 'tenant' ? <CallsPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/attendance-visits"
          element={
            environment === 'tenant' ? <AttendanceVisitsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/leaves"
          element={
            environment === 'tenant' ? <LeavesPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/attendance"
          element={
            environment === 'tenant' ? <RedirectToTab to="/attendance-visits" tab="attendance" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/visits"
          element={
            environment === 'tenant' ? <RedirectToTab to="/attendance-visits" tab="visits" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/tasks"
          element={
            environment === 'tenant' ? <TasksPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/calendar"
          element={
            environment === 'tenant' ? <CalendarPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/notifications"
          element={
            environment === 'tenant' ? <NotificationsApprovalsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/sales-targets"
          element={
            environment === 'tenant' ? <SalesTargetsPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/categories"
          element={
            environment === 'tenant' ? <RedirectToTab to="/product-catalogue" tab="products" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/product-catalogue"
          element={
            environment === 'tenant' ? <ProductCatalogueHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/qr-barcode"
          element={
            environment === 'tenant' ? <RedirectToTab to="/product-catalogue" tab="qr" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/inventory"
          element={
            environment === 'tenant' ? <InventoryHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/stock-movements"
          element={
            environment === 'tenant' ? <RedirectToTab to="/inventory" tab="movements" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/transfers"
          element={
            environment === 'tenant' ? <RedirectToTab to="/inventory" tab="transfers" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/quotations"
          element={
            environment === 'tenant' ? <QuotationsPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/sales-orders"
          element={
            environment === 'tenant' ? <SalesOrdersPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/dispatch"
          element={
            environment === 'tenant' ? <Navigate to="/sales-orders" replace /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/invoices"
          element={
            environment === 'tenant' ? <InvoicesPaymentsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/payments"
          element={
            environment === 'tenant' ? <RedirectToTab to="/invoices" tab="payments" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/customer-ledger"
          element={
            environment === 'tenant' ? <CustomerLedgerPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/pos-billing"
          element={
            environment === 'tenant' ? <PosBillingPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/sales-history"
          element={
            environment === 'tenant' ? <SalesHistoryReturnsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/returns-exchanges"
          element={
            environment === 'tenant' ? <RedirectToTab to="/sales-history" tab="returns" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/daily-closing"
          element={
            environment === 'tenant' ? <DailyClosingPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/reports"
          element={
            environment === 'tenant' ? <ReportsAnalyticsHubPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/analytics"
          element={
            environment === 'tenant' ? <RedirectToTab to="/reports" tab="analytics" /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/audit-logs"
          element={
            environment === 'tenant' ? <AuditLogsPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />
        <Route
          path="/subscription"
          element={
            environment === 'tenant' ? <SubscriptionPage /> : <Navigate to="/platform/dashboard" replace />
          }
        />

        {placeholderItems.map((item) => (
          <Route
            key={item.id}
            path={item.path}
            element={<ModulePlaceholderPage item={item} />}
          />
        ))}

        <Route path="*" element={<Navigate to={defaultRoute} replace />} />
      </Routes>
    </AppShell>
  );
};

export function App() {
  const currentUser = useAppStore((s) => s.currentUser);
  const authBooting = useAppStore((s) => s.authBooting);
  const environment = useAppStore((s) => s.environment);
  const hydrateAuthSession = useAppStore((s) => s.hydrateAuthSession);

  useEffect(() => {
    setOnSessionExpired(() => {
      void useAppStore.getState().signOut(true);
    });
    void hydrateAuthSession();
  }, [hydrateAuthSession]);

  if (authBooting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-muted text-sm text-slate-600">
        Restoring workspace session...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={
            currentUser ? (
              <Navigate
                to={environment === 'platform' ? '/platform/dashboard' : '/dashboard'}
                replace
              />
            ) : (
              <LoginPage />
            )
          }
        />
        <Route path="/*" element={<ProtectedRoutes />} />
      </Routes>
      <ToastContainer />
    </BrowserRouter>
  );
}

export default App;
