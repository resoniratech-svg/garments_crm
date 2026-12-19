# Production-Level ERP Sidebar & Navigation Analysis — Resonira ERP

**Audit Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Scope:** Strict read-only inspection of `src/config/navigation.ts`, `src/App.tsx`, `src/components/shell/AppShell.tsx`, `src/pages/tenant/TabbedModules.tsx`, `src/services/permissions.ts`, `src/data/users.ts`, and `src/data/orgData.ts`. Zero source files were modified.

---

## 1. Current Sidebar Assessment

The existing tenant sidebar in [navigation.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/config/navigation.ts#L149-L287) is already well-organized for a minimal-screen SaaS ERP:
- **8 Tenant Sections / 23 Sidebar Items** covering **34+ granular `TenantModuleKey` permissions** by grouping sub-modules into tabbed hubs (`TabbedModules.tsx`) via `anyOfModules` and `<RedirectToTab>` routes in `App.tsx`.
- **Platform vs. Tenant Separation:** `PLATFORM_NAV_SECTIONS` (`10` items in `3` sections) and `TENANT_NAV_SECTIONS` (`23` items in `8` sections) are completely separated in `AppShell.tsx` (`environment === 'platform' ? PLATFORM_NAV_SECTIONS : TENANT_NAV_SECTIONS`).
- **Strengths:** Clean domain grouping, zero duplicate top-level links currently, role-filtered visibility (`can(item.id, 'view') || anyOfModules`), and capability-based hiding of `/attendance-visits` for unpermitted `company_admin` users (`isAdminWithoutMonitoring`).
- **Main Misalignment:** `Sales Targets` (`/sales-targets`) currently sits under **CRM & Activities** rather than **Sales Management / Sales & Transactions**, even though [SalesTargetsPage.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/SalesTargetsPage.tsx) measures commercial revenue, quotations, and orders achievement.

---

## 2. Existing Module & Route Inventory

### A. Tenant Workspace (`TENANT_NAV_SECTIONS` & `App.tsx`)

| Current Section | Sidebar Label | Route | Underlying Page / Tab Hub | Linked `ModuleKey`(s) |
| --- | --- | --- | --- | --- |
| **Overview** | Dashboard | `/dashboard` | `DashboardPage` | `dashboard` |
| **Organization** | Employees | `/employees` (+ `/employees/:employeeId`) | `EmployeesPage`, `EmployeeProfilePage` | `employees` |
| **Organization** | Roles & Permissions | `/roles-permissions` | `RolesPermissionsPage` | `roles_permissions` |
| **Organization** | Locations | `/locations` | `LocationsHubPage` (Branches, Stores, Warehouses) | `branches`, `stores`, `warehouses` |
| **CRM & Activities** | Leads | `/leads` (+ `/leads/:leadId`) | `LeadsPage`, `LeadDetailPage` | `leads` (fallback `customers`) |
| **CRM & Activities** | Customers | `/customers` (+ `/customers/:customerId`) | `CustomersPage`, `CustomerProfilePage` | `customers` |
| **CRM & Activities** | Calls | `/calls` | `CallsPage` | `calls` |
| **CRM & Activities** | Calendar | `/calendar` | `CalendarPage` | `calendar` |
| **CRM & Activities** | Tasks | `/tasks` | `TasksPage` | `tasks` |
| **CRM & Activities** | Attendance & Field Visits | `/attendance-visits` | `AttendanceVisitsHubPage` (`Attendance`, `Visits`, `Route Map`) | `attendance`, `visits` |
| **CRM & Activities** | Sales Targets | `/sales-targets` | `SalesTargetsPage` | `sales_targets` |
| **Products & Inventory** | Product Catalogue | `/product-catalogue` (`/categories`, `/qr-barcode` redirect) | `ProductCatalogueHubPage` (Products, Categories, QR/Barcode) | `product_catalogue`, `categories`, `qr_barcode` |
| **Products & Inventory** | Inventory | `/inventory` (`/stock-movements`, `/transfers` redirect) | `InventoryHubPage` (Stock Balances, Movements, Transfers) | `inventory`, `stock_movements`, `transfers` |
| **Sales & Transactions** | Quotations | `/quotations` | `QuotationsPage` | `quotations` |
| **Sales & Transactions** | Sales Orders | `/sales-orders` (`/dispatch` redirects) | `SalesOrdersHubPage` (Orders, Dispatch) | `sales_orders`, `dispatch` |
| **Sales & Transactions** | Invoices & Payments | `/invoices` (`/payments` redirects) | `InvoicesPaymentsHubPage` (Invoices, Payments) | `invoices`, `payments` |
| **Sales & Transactions** | Customer Ledger | `/customer-ledger` | `CustomerLedgerPage` | `customer_ledger` |
| **Store Operations** | POS / Billing | `/pos-billing` | `PosBillingPage` | `pos_billing` |
| **Store Operations** | Sales History & Returns | `/sales-history` (`/returns-exchanges` redirects) | `SalesHistoryReturnsHubPage` (Sales History, Returns) | `sales_history`, `returns_exchanges` |
| **Store Operations** | Daily Closing | `/daily-closing` | `DailyClosingPage` | `daily_closing` |
| **Insights** | Reports & Analytics | `/reports` (`/analytics` redirects) | `ReportsAnalyticsHubPage` (Reports, Analytics) | `reports`, `analytics` |
| **Administration** | Admin Management | `/admin-management` | `AdminManagementPage` | `admin_management` |
| **Administration** | Notifications | `/notifications` | `NotificationsApprovalsHubPage` | `notifications` |
| **Administration** | Audit Logs | `/audit-logs` | `AuditLogsPage` | `audit_logs` |
| **Administration** | Company Settings | `/company-settings` | `CompanySettingsPage` | `company_settings` |
| **Administration** | Subscription | `/subscription` | `SubscriptionPage` | `subscription` |

### B. Platform Console (`PLATFORM_NAV_SECTIONS`)
- **Platform Overview:** `Dashboard` (`/platform/dashboard`), `Companies` (`/platform/companies`), `Onboarding` (`/platform/onboarding`)
- **Billing & Telemetry:** `Plans & Features` (`/platform/plans`), `Subscriptions` (`/platform/subscriptions`), `Usage` (`/platform/usage`)
- **Governance & Support:** `Platform Admins` (`/platform/admins`), `Support Access` (`/platform/support-access`), `Audit Log` (`/platform/audit-log`), `Platform Settings` (`/platform/settings`)

---

## 3. Proposed Production-Level Sidebar (Recommended)

Evaluating your proposed structure against the minimal-screen principle and existing tabbed hubs:

- **OVERVIEW:** `Dashboard`
- **ORGANIZATION:** `Employees`, `Roles & Permissions`, `Locations`
- **CRM & ACTIVITIES:** `Leads`, `Customers`, `Calls`, `Calendar`, `Tasks`, `Attendance & Field Visits`
- **SALES MANAGEMENT:** `Sales Targets` *(moved here from CRM & Activities)*, `Quotations`, `Sales Orders`, `Invoices & Payments`, `Customer Ledger`
- **PRODUCTS & INVENTORY:** `Product Catalogue`, `Inventory` *(keep `Transfers` and `Stock Movements` as tabs inside `InventoryHubPage` rather than adding a duplicate `Transfers` sidebar item)*
- **STORE OPERATIONS:** `POS / Billing`, `Sales History & Returns`, `Daily Closing`
- **INSIGHTS:** `Reports & Analytics`
- **ADMINISTRATION:** `Admin Management`, `Notifications`, `Audit Logs`, `Company Settings`, `Subscription`

---

## 4. Current vs. Proposed Navigation Comparison

| Area | Current State | User Proposed | Audit Recommendation |
| --- | --- | --- | --- |
| **Sales Targets** | Under **CRM & Activities** | Under **SALES MANAGEMENT** | **Accept Move:** `SalesTargetsPage` is a commercial sales KPI module, not a CRM activity. |
| **Sales Section Title** | **Sales & Transactions** | **SALES MANAGEMENT** | **Accept Rename:** Aligns naturally with `Sales Targets` + B2B/commercial sales pipeline. |
| **Transfers** | Tab inside `InventoryHubPage` (`/inventory?tab=transfers`; `/transfers` redirects) | Separate item under **PRODUCTS & INVENTORY** | **Keep Inside `Inventory`:** Adding a separate `Transfers` item creates a duplicate entry for the same `/inventory` hub and violates the minimal-screen principle. |
| **All Other Sections** | Overview, Organization, Store Ops, Insights, Administration | Identical | **Keep Unchanged:** Already matches production ERP conventions. |

---

## 5. Role-Wise Sidebar Visibility Matrix

Based strictly on existing permission profiles in [users.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/data/users.ts#L15-L336) and [orgData.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/data/orgData.ts#L16-L180):

| Sidebar Item | Platform Admin | Co. Super Admin | Co. Admin (Op / Restricted) | Sales Mgr | Field Sales Mgr | Field Sales Exec | Store Mgr | Store Sales Exec *(current)* | Inventory Mgr | Inventory Staff | Billing Staff | Accounts Mgr |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Platform Console (10 items)** | **✓** | — | — | — | — | — | — | — | — | — | — | — |
| **Dashboard** | — | ✓ | ✓ / ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Employees** | — | ✓ | ✓ / ✓ | ✓ | ✓ | — | ✓ | — | — | — | — | — |
| **Roles & Permissions** | — | ✓ | ✓ / ✓ | — | — | — | — | — | — | — | — | — |
| **Locations** | — | ✓ | ✓ / — | — | — | — | — | — | ✓ | — | — | — |
| **Leads** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | ✓ | ✓ |
| **Customers** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | ✓ | ✓ |
| **Calls** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | — | ✓ | — | — | — | — |
| **Calendar** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | — | ✓ | — | — | — | — |
| **Tasks** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| **Attendance & Field Visits** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| **Sales Targets** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | — | — | — | — |
| **Product Catalogue** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| **Inventory** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| **Quotations** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | — | ✓ | — | — | — | ✓ |
| **Sales Orders** | — | ✓ | ✓ / — | ✓ | ✓ | ✓ | — | ✓ | ✓ | ✓ | — | ✓ |
| **Invoices & Payments** | — | ✓ | ✓ / — | ✓ | ✓ | — | — | — | — | — | ✓ | ✓ |
| **Customer Ledger** | — | ✓ | ✓ / — | ✓ | ✓ | — | — | — | — | — | — | ✓ |
| **POS / Billing** | — | ✓ | ✓ / — | — | — | — | ✓ | — *(gap)* | — | — | ✓ | — |
| **Sales History & Returns** | — | ✓ | ✓ / — | — | — | — | ✓ | — *(gap)* | ✓ | — | ✓ | ✓ |
| **Daily Closing** | — | ✓ | ✓ / — | — | — | — | ✓ | — | — | — | ✓ | ✓ |
| **Reports & Analytics** | — | ✓ | ✓ / — | ✓ | ✓ | — | ✓ | — | ✓ | — | — | ✓ |
| **Admin Management** | — | ✓ | — / — | — | — | — | — | — | — | — | — | — |
| **Notifications** | — | ✓ | ✓ / ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Audit Logs** | — | ✓ | ✓ / — | — | — | — | — | — | — | — | — | — |
| **Company Settings** | — | ✓ | — / — | — | — | — | — | — | — | — | — | — |
| **Subscription** | — | ✓ | — / — | — | — | — | — | — | — | — | — | — |

> **Important Distinction — Menu Visibility vs. Route Authorization:**  
> `AppShell.tsx` hides unauthorized sidebar items via `can(item.id, 'view')`, while `App.tsx` only checks `environment === 'tenant'` at the `<Route>` level and relies on each page component's internal `if (!can(...))` guard for direct URL access.

---

## 6. Multi-Tenant Access Considerations

- **Strict Environment Isolation:** `permissions.ts` (`lines 38-41`) blocks `platform` users from all tenant modules and `tenant` users from all `platform_*` modules. `App.tsx` redirects mismatched environments to `/platform/dashboard` or `/dashboard`.
- **Tenant Feature Entitlements:** `canAccessModule` checks `tenant.enabledModules` (allowing multi-tenant plan gating per company).
- **Zero Hardcoded Client Leakage in Navigation:** `navigation.ts` and `AppShell.tsx` use dynamic `tenant.name`, `tenant.code`, and `tenant.plan` without hardcoding any specific client brand.

---

## 7. Modules That Should Be Grouped Together

- **Sales Pipeline & Receivables (`SALES MANAGEMENT`):** `Sales Targets` + `Quotations` + `Sales Orders` (including `Dispatch` tab) + `Invoices & Payments` (including `Payments` tab) + `Customer Ledger` form one cohesive B2B/commercial revenue lifecycle.
- **Inventory & Transfers (`InventoryHubPage`):** Keep `Inventory`, `Stock Movements`, and `Transfers` together as tabs under **Inventory** (avoiding a separate `Transfers` sidebar item).
- **Counter Sales (`STORE OPERATIONS`):** `POS / Billing` + `Sales History & Returns` + `Daily Closing` belong together for retail/store counter staff.
- **CRM & Field Execution (`CRM & ACTIVITIES`):** `Leads`, `Customers`, `Calls`, `Calendar`, `Tasks`, and `Attendance & Field Visits` (`Attendance`, `Visits`, `Route Map`).

---

## 8. Modules That Should Remain Separate

- **POS / Billing vs. Quotations / Sales Orders:** Counter POS is fast walk-in retail checkout, whereas Quotations/Sales Orders support B2B approvals, credit, and warehouse dispatch.
- **Sales Targets vs. Reports & Analytics:** `Sales Targets` is operational target allocation/tracking for reps and managers; `Reports & Analytics` is cross-module BI and audited exports.
- **Platform Console vs. Tenant Administration:** Platform provisioning (`Companies`, `Plans`, `Support Access`) must stay strictly separate from tenant `Administration` (`Admin Management`, `Company Settings`, `Subscription`).

---

## 9. Missing Navigation or Permission Issues Found in Code

1. **`Sales Targets` Misplaced Under CRM:** Currently in `CRM & Activities` (`navigation.ts:196`) instead of `Sales Management`.
2. **`Store Sales Executive` Missing Store POS Permissions:** In `orgData.ts:155-162`, `tpl-store-sales-exec` uses `buildSalesExecutiveProfile()`, which grants `calls`/`visits` instead of `pos_billing` and `sales_history`. (Recommendation: give Store Sales Executives a dedicated profile with `pos_billing`/`sales_history` rather than field `visits`.)
3. **`Leads` Automatically Inherits `Customers` View:** In `permissions.ts:62-63`, any role granted `customers` (`Billing Staff`, `Store Manager`, `Accounts Manager`) automatically sees `Leads` in the sidebar even if `leads` was not explicitly granted.
4. **No Central Route-Level Module Guard in `App.tsx`:** `App.tsx` checks `environment` only; module permission enforcement depends on each individual page implementing `can(...)`.

---

## 10. Final Recommendation & Implementation Priority

1. **P0 — Move `Sales Targets` to `Sales Management` (`navigation.ts`):** Update section title `'Sales & Transactions'` → `'Sales Management'` and move `{ id: 'sales_targets', ... }` to the top of that section. Keep all existing routes (`/sales-targets`) unchanged.
2. **P0 — Do NOT Split `Transfers` Out of `Inventory`:** Keep `Transfers` inside `InventoryHubPage` (`/inventory?tab=transfers`) to preserve the minimal-screen architecture.
3. **P1 — Fix `Store Sales Executive` & `Leads` Permission Presets (`orgData.ts`, `permissions.ts`):** Align `tpl-store-sales-exec` with `Store Operations` (`pos_billing`, `sales_history`) and separate `leads` permission from `customers` if non-sales roles (`Billing Staff`, `Accounts Manager`) shouldn't see the `Leads` menu.
4. **P2 — Add Central `<ModuleGuard>` Wrapper in `App.tsx`:** Enforce `canAccessModule` consistently at the router level in addition to page-level checks.

---

## 11. Implemented Changes & Validation Results (2026-12-17)

The approved P0 sidebar update and role-based permission corrections have been implemented:

1. **Moved `Sales Targets` to `Sales Management` ([navigation.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/config/navigation.ts)):**
   - Renamed `'Sales & Transactions'` to `'Sales Management'` and moved `sales_targets` (`/sales-targets`) out of `'CRM & Activities'` to the top of `'Sales Management'`.
   - Kept `Transfers` inside `InventoryHubPage` (`/inventory?tab=transfers`; `/transfers` redirect preserved).
2. **Corrected `Store Sales Executive` Role Profile ([orgData.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/data/orgData.ts)):**
   - Added `buildStoreSalesExecutiveProfile()` granting `pos_billing`, `sales_history`, `returns_exchanges`, `customers`, `product_catalogue`, `inventory`, `qr_barcode`, `quotations`, `sales_targets`, `attendance`, `tasks`, and `notifications` without `calls` or `visits`.
3. **Removed `Leads → Customers` Permission Fallback ([permissions.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/services/permissions.ts), [users.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/data/users.ts), [useAppStore.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/store/useAppStore.ts)):**
   - Removed the implicit `customers` fallback for `leads` in `canAccessModule` and `getModuleScope`, and added `leads` to `PERMISSION_MATRIX_MODULES`.
   - Added explicit `leads` grants to `Company Super Admin`, `Company Admin (Operational)`, `Sales Manager`, and `Sales Executive`, plus a `localStorage` hydration migration in `useAppStore.ts` (`merge`).

### Validation Results
- **Build (`npm run build`):** `tsc -b && vite build` passed with exit code `0`.
- **Browser Verification (`http://localhost:5173`):**
  - **Rohan Kulkarni (Company Super Admin):** `Sales Management` contains `Sales Targets`; `CRM & Activities` no longer contains `Sales Targets`; `Products & Inventory` has only `Product Catalogue` and `Inventory` (`/transfers` redirects to `/inventory?tab=transfers`). On `/roles-permissions`, `Store Sales Executive` grants `POS / Billing` and `Sales History` (and not `Calls`/`Visits`).
  - **Divya Sharma (Billing Staff):** Sees `Customers` in the sidebar and does **not** see `Leads`.
  - **Siddharth Nair (Sales Executive):** Sees `Leads` in `CRM & Activities` and `Sales Targets` in `Sales Management`.
  - **Platform Super Admin (Aarav Menon):** Platform Console sidebar remains completely separate from tenant navigation.

