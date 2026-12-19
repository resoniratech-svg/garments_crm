# Resonira ERP Prototype — Phase 1 Codebase Audit

**Project root:** `resonira-saas-erp-prototype`  
**Audit date:** 2026-12-10  
**Scope:** Static inspection of existing source code (`src/`). Zero application source files were modified.

---

## 1. Sidebar Items & Routes Inventory

Routes are declared in `src/App.tsx` and navigation trees are defined in `src/config/navigation.ts` (`PLATFORM_NAV_SECTIONS` and `TENANT_NAV_SECTIONS`). Every item in `ALL_NAV_ITEMS` is currently matched by a dedicated `<Route>` in `src/App.tsx` (none currently fall back to `src/pages/ModulePlaceholderPage.tsx`).

### 1.1 Tenant Workspace Navigation (`TENANT_NAV_SECTIONS`)

| Section | Sidebar Label | Route | Component (`src/pages/tenant/...`) | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Overview | Dashboard | `/dashboard` | `TenantDashboardPage.tsx` | **Partial** | Role-aware views exist, but several KPIs/charts/approvals/activities read semi-static `tenantDatasets` alongside live slices. |
| Organization | Employees | `/employees` | `EmployeesPage.tsx` | **Partial** | Directory, 4-step wizard, and permissions tab work; still uses Department/Team filters & columns, and Profile `Activity` tab hardcodes `"Checked In (09:04)"` and reads `datasets.tasksPreview` instead of live records. |
| Organization | Roles & Permissions | `/roles-permissions` | `RolesPermissionsPage.tsx` | **Working** | Role template builder, custom roles, permission matrix, employee overrides, access simulator, and permission history all mutate Zustand state with ceiling clamping. |
| Organization | Branches | `/branches` | `LocationsPage.tsx` (`kind="branches"`) | **Working** | List, create, and detail drawer bound to `tenants[activeTenantId].branches`. |
| Organization | Stores | `/stores` | `LocationsPage.tsx` (`kind="stores"`) | **Working** | List, create, and detail drawer bound to `tenantStores[activeTenantId]`. |
| Organization | Warehouses | `/warehouses` | `LocationsPage.tsx` (`kind="warehouses"`) | **Working** | List, create, and detail drawer bound to `tenantWarehouses[activeTenantId]`. |
| CRM & Activities | Customers | `/customers` | `CustomersPage.tsx` | **Partial** | CRUD + duplicate check work; Profile Timeline shows Calls, Visits, Tasks, and Meetings, but excludes Quotations, Orders, Invoices, Payments, and inline follow-up/notes editing. |
| CRM & Activities | Calls | `/calls` | `CallsPage.tsx` | **Working** | Call simulation UI + user-entered outcome logging + optional automatic follow-up task creation in `tenantTasks`. |
| CRM & Activities | Attendance | `/attendance` | `AttendancePage.tsx` | **Working** | Check-in/out, consent banner, location-denied simulation, correction requests, and manager approval. |
| CRM & Activities | Visits | `/visits` | `VisitsPage.tsx` | **Partial** | Plan/complete visits and static dot territory plot work; lacks route sequencing / itinerary view and standalone customer-visit calendar sync. |
| CRM & Activities | Tasks | `/tasks` | `TasksPage.tsx` | **Working** | List and Kanban board views, creation/assignment, progress updates, completion remarks, and manager review; still supports `team` assignee type. |
| CRM & Activities | Calendar | `/calendar` | `CalendarPage.tsx` | **Partial** | Day/Week/Month/Agenda views link `tenantMeetings` + `tenantTasks`, but omit `tenantVisits` and `Calls` follow-up dates. |
| CRM & Activities | Sales Targets | `/sales-targets` | `SalesTargetsPage.tsx` | **Partial** | Configurable basis (`confirmed_orders`, `invoiced_value`, `collected_payments`; quotations excluded by default) updates dynamically; includes `team` entity targets and `scope === 'team'` is ungrouped (`filterByDataScope` returns all). |
| Products & Inventory | Product Catalogue | `/product-catalogue` | `ProductCataloguePage.tsx` | **Working** | Multi-variant products, tenant-configured optional attributes, and permission-gated `costPrice` / `margins`. |
| Products & Inventory | Categories | `/categories` | `CategoriesPage.tsx` | **Working** | Product categories and tenant-configurable optional product attribute definitions. |
| Products & Inventory | Inventory | `/inventory` | `InventoryPage.tsx` | **Working** | Product/variant/warehouse balances (`onHand`, `reserved`, `available`, `damaged`), Receipt, Issue, Cycle Count, Adjustment, and gated Cost Valuation. |
| Products & Inventory | Stock Movements | `/stock-movements` | `StockMovementsPage.tsx` | **Working** | Immutable movement ledger with filters and audited quantity-only export. |
| Products & Inventory | Transfers | `/transfers` | `TransfersPage.tsx` | **Working** | Multi-step workflow (`Requested` → `Approved` → `Dispatched` → `Received` / `Confirmed`) updating source/destination warehouse balances. |
| Products & Inventory | QR / Barcode | `/qr-barcode` | `QrBarcodePage.tsx` | **Working** | Label format previews (`standard`, `compact`, `bin`), valid/invalid/foreign-tenant scan simulation; print/download buttons are mock toast actions. |
| Sales & Transactions | Quotations | `/quotations` | `QuotationsPage.tsx` | **Working** | Draft, discount approval, Send, Accept/Reject, convert to Sales Order; PDF print/share button is toast-only inside preview drawer. |
| Sales & Transactions | Sales Orders | `/sales-orders` | `SalesOrdersPage.tsx` | **Working** | Direct orders, approval, stock availability check & reservation lock, invoice creation, and cancellation. |
| Sales & Transactions | Dispatch | `/dispatch` | `DispatchPage.tsx` | **Working** | Picking quantities per line, carrier/AWB entry, partial/full dispatch, and automatic stock deduction. |
| Sales & Transactions | Invoices | `/invoices` | `InvoicesPage.tsx` | **Working** | Direct and order-based invoicing, due/paid/outstanding tracking, ledger posting, and PDF preview drawer (print button is toast-only). |
| Sales & Transactions | Payments | `/payments` | `PaymentsPage.tsx` | **Working** | Multi-invoice payment allocation, refund toggle (permission-gated), customer ledger credit entries, and invoice balance updates. |
| Sales & Transactions | Customer Ledger | `/customer-ledger` | `CustomerLedgerPage.tsx` | **Working** | Chronological debit/credit statement with running balance and audited export. |
| Store Operations | POS / Billing | `/pos-billing` | `PosBillingPage.tsx` | **Working** | Counter product search, QR/SKU scan, cart, permitted discounts, store credit redemption, receipt drawer, and stock deduction. |
| Store Operations | Sales History | `/sales-history` | `SalesHistoryPage.tsx` | **Working** | Counter bill search, method filter, receipt preview (print toast-only), and handoff to Returns via `?bill=`. |
| Store Operations | Returns & Exchanges | `/returns-exchanges` | `ReturnsExchangesPage.tsx` | **Working** | Return initiation, inspection hold (non-sellable until inspected/accepted), approval, credit notes, store credit wallet, and exchange stock deduction. |
| Store Operations | Daily Closing | `/daily-closing` | `DailyClosingPage.tsx` | **Working** | Shift cash float reconciliation, payment breakdown, variance calculation, and closing log. |
| Insights | Reports | `/reports` | `ReportsPage.tsx` | **Working** | Permission-gated report tabs (`Sales`, `Employee & Activity`, `Targets`, `Inventory`, `Financial`), branch/date filters, and audited CSV/PDF toast exports. |
| Insights | Analytics | `/analytics` | `AnalyticsPage.tsx` | **Partial** | Recharts revenue/branch charts (gated by `revenue` + `viewSalesReports`) + activity/warehouse charts; revenue/branch charts rely on static `datasets.salesTrend` and `tenant.branches[].revenueMonthly`. |
| Administration | Admin Management | `/admin-management` | `AdminManagementPage.tsx` | **Working** | Company Super Admin UI to create/edit Company Admins, toggle grouped delegation authority, and set scopes/ceilings. |
| Administration | Notifications | `/notifications` | `NotificationsPage.tsx` | **Partial** | Lists `tenantNotifications` + preferences toggles; lacks an integrated `Approvals` tab (pending approvals live only on `TenantDashboardPage`). |
| Administration | Audit Logs | `/audit-logs` | `AuditLogsPage.tsx` | **Working** | Read-only searchable/filterable log of role changes, exports, approvals, settings, and transactions. |
| Administration | Company Settings | `/company-settings` | `CompanySettingsPage.tsx` | **Working** | White-label branding, localization/tax, document numbering/templates, and approval/security rules. |
| Administration | Subscription | `/subscription` | `SubscriptionPage.tsx` | **Working** | Placeholder plan tier, seat/storage meters, enabled module badges, and support/upgrade request drawer. |

### 1.2 Orphan Routes Still Active in `src/App.tsx` (Removed from Sidebar)
- `/departments` (`src/App.tsx:281-285` → `src/pages/tenant/DepartmentsPage.tsx`) — **Partial/Legacy**: removed from `src/config/navigation.ts`, but route, store slice (`tenantDepartments`), and page still exist.
- `/teams` (`src/App.tsx:287-291` → `src/pages/tenant/TeamsPage.tsx`) — **Partial/Legacy**: removed from `src/config/navigation.ts`, but route, store slice (`tenantTeams`), and page still exist.

### 1.3 Platform Console Navigation (`PLATFORM_NAV_SECTIONS`)

| Section | Sidebar Label | Route | Component (`src/pages/platform/...`) | Status | Notes |
| --- | --- | --- | --- | --- | --- |
| Platform Overview | Dashboard | `/platform/dashboard` | `PlatformDashboardPage.tsx` | **Partial** | Reads static `PLATFORM_DASHBOARD_DATA` KPI totals/charts (`totalCompanies: 18`, `recentActivity`) alongside live `platformCompanies`, so newly onboarded companies do not increment top KPI/chart metrics; `Onboard Company` toast still says *"opens in Phase 2"*. |
| Platform Overview | Companies | `/platform/companies` | `PlatformTenantsBillingPages.tsx` (`PlatformCompaniesPage`) | **Working** | Lists `platformCompanies`, filters, metadata drawer, and Suspend/Activate toggles. |
| Platform Overview | Onboarding | `/platform/onboarding` | `TenantOnboardingPage.tsx` | **Working** | Multi-step tenant provisioning creating isolated tenant config, branches, warehouses, catalogue, settings, and Company Super Admin. |
| Billing & Telemetry | Plans & Features | `/platform/plans` | `PlatformTenantsBillingPages.tsx` (`PlatformPlansPage`) | **Working** | Placeholder commercial tier definitions and module limit editor. |
| Billing & Telemetry | Subscriptions | `/platform/subscriptions` | `PlatformTenantsBillingPages.tsx` (`PlatformSubscriptionsPage`) | **Working** | Assigns placeholder plan tiers and renewals to companies. |
| Billing & Telemetry | Usage | `/platform/usage` | `PlatformTenantsBillingPages.tsx` (`PlatformUsagePage`) | **Working** | Seat/storage/API usage bar chart and tenant consumption table. |
| Governance & Support | Platform Admins | `/platform/admins` | `PlatformGovernancePages.tsx` (`PlatformAdminsPage`) | **Working** | List/add/activate/deactivate internal Resonira platform operators. |
| Governance & Support | Support Access | `/platform/support-access` | `PlatformGovernancePages.tsx` (`PlatformSupportAccessPage`) | **Working** | Time-boxed audited support access requests with approve/revoke flow logged to `platformAuditLog`. |
| Governance & Support | Audit Log | `/platform/audit-log` | `PlatformGovernancePages.tsx` (`PlatformAuditLogPage`) | **Working** | Platform-level governance audit trail. |
| Governance & Support | Platform Settings | `/platform/settings` | `PlatformGovernancePages.tsx` (`PlatformSettingsPage`) | **Working** | Global trial days, max support duration, MFA toggle, and default region. |

### 1.4 Non-Sidebar Utility Route
- `/login` (`src/pages/LoginPage.tsx`) — **Working** (credential sign-in + Demo Access Panel + Forgot Password modal).

---

## 2. Missing or Incomplete Features by Area

1. **Customer Timeline (`src/pages/tenant/CustomersPage.tsx:91-160`):**
   - Timeline currently aggregates only `calls`, `visits`, `tasks`, and `meetings`.
   - **Missing:** Quotations, Sales Orders, Invoices, Payments, POS bills, Returns/Credit Notes, and an inline interactive Follow-up creator or editable Notes history inside the customer drawer.
2. **Calls & Follow-ups (`src/pages/tenant/CallsPage.tsx:82-105`, `src/store/useAppStore.ts`):**
   - Call logging works and optionally creates a follow-up `TaskRecord`.
   - **Incomplete:** No dedicated follow-up completion/reschedule list directly on `CallsPage`, and follow-up dates from calls do not automatically render on `CalendarPage`.
3. **Unified Calendar (`src/pages/tenant/CalendarPage.tsx:58-245`):**
   - Links `tenantMeetings` and `tenantTasks` across Day, Week, Month, and Agenda views.
   - **Missing:** Does not surface `tenantVisits` (scheduled Field Visits) or `CallLogRecord.followUpDate` (scheduled callbacks) or appointments separately.
4. **Tasks (`src/pages/tenant/TasksPage.tsx`):**
   - Supports list & Kanban board, due dates, priority, progress notes, and completion review.
   - **Incomplete / Legacy:** Still offers `assigneeType: 'team'` (`src/pages/tenant/TasksPage.tsx:59,433-456`) referencing `tenantTeams`.
5. **Attendance & Visits Map (`src/pages/tenant/AttendancePage.tsx`, `src/pages/tenant/VisitsPage.tsx:211-265`):**
   - Attendance check-in/out, consent banner, location-denied toggle, and correction workflow are complete.
   - **Missing:** `VisitsPage` renders a static grid plot (`Manager Territory Overview`) with coordinate dots (`mapZone.x`/`y`), but has **no route sequence / travel order / path visualization**, and Attendance and Visits live on separate routes rather than one tabbed module.
6. **Sales Targets (`src/pages/tenant/SalesTargetsPage.tsx`):**
   - Basis switching (`confirmed_orders`, `invoiced_value`, `collected_payments`) and quotation exclusion work.
   - **Incomplete / Legacy:** Still uses `team` entity targets (`entityType: 'team'`) instead of direct-reports grouping, and `scope === 'team'` is unimplemented in `filterByDataScope` (`src/services/permissions.ts:403-405`).
7. **Product Variants & QR Scan (`src/pages/tenant/ProductCataloguePage.tsx`, `src/pages/tenant/QrBarcodePage.tsx`):**
   - Multi-variant attributes, SKUs, label previews, valid/invalid/foreign QR detection work cleanly and hide `costPrice`/`margins` when unauthorized.
   - **Incomplete:** `ProductCatalogue`, `Categories`, and `QR / Barcode` are three separate pages instead of tabs inside one Product Catalogue module.
8. **Inventory Operations (`src/pages/tenant/InventoryPage.tsx`, `StockMovementsPage.tsx`, `TransfersPage.tsx`):**
   - Stock balances (`onHand`, `reserved`, `available`, `damaged`), Receipt, Issue, Cycle Count, Adjustment (mandatory reason), Movements ledger, and 4-step Transfers are implemented.
   - **Gap:** Stock, Movements, Transfers, and Adjustments are split across three separate routes rather than tabs under `Inventory`.
9. **Quotation → Order → Invoice → Payment (`QuotationsPage.tsx`, `SalesOrdersPage.tsx`, `DispatchPage.tsx`, `InvoicesPage.tsx`, `PaymentsPage.tsx`):**
   - Functional store chain (`convertQuotationToOrder` → `confirmSalesOrder` reserving stock → `dispatchSalesOrder` deducting stock → `createInvoice` posting debit to ledger → `recordPayment` updating invoice & ledger balance) works.
   - **Incomplete:** Quotation approval actions (`Pending Approval` quotes) live inline on `QuotationsPage` and partially in `TenantDashboardPage`'s static `approvalQueue`, rather than feeding live into a unified Notifications/Approvals center. `Dispatch` is a separate page instead of a tab inside `Sales Orders`, and `Payments` is separate from `Invoices`.
10. **POS & Returns (`PosBillingPage.tsx`, `SalesHistoryPage.tsx`, `ReturnsExchangesPage.tsx`, `DailyClosingPage.tsx`):**
    - Counter cart, scan, store credit, inspection-gated returns (held non-sellable until inspected/accepted), credit notes, and daily shift closing work end-to-end.
    - **Incomplete:** `SalesHistoryPage` and `ReturnsExchangesPage` are separate routes instead of tabs inside one `Sales History & Returns` module.
11. **Dashboards (`TenantDashboardPage.tsx`, `PlatformDashboardPage.tsx`):**
    - `TenantDashboardPage` still reads static `tenantDatasets[tid]` for `salesTrend`, `stockTrend`, `recentActivities`, `topPerformers`, `approvalQueue`, and some `kpis` (`openQuotations`, `quotationConversionRate`, `overdueInvoicesCount`, `pendingDispatches`). Similarly, `EmployeesPage` Profile `Activity` tab (`src/pages/tenant/EmployeesPage.tsx:649-684`) hardcodes `"Checked In (09:04)"` and reads `datasets.tasksPreview` rather than live `tenantAttendance` / `tenantTasks`.
    - `PlatformDashboardPage` mixes static `PLATFORM_DASHBOARD_DATA.summary` / charts with live `platformCompanies`.
12. **Platform Console (`PlatformDashboardPage.tsx`, `PlatformTenantsBillingPages.tsx`, `PlatformGovernancePages.tsx`):**
    - **Incomplete / Over-split:** Uses 10 sidebar routes (`Dashboard`, `Companies`, `Onboarding`, `Plans & Features`, `Subscriptions`, `Usage`, `Platform Admins`, `Support Access`, `Audit Log`, `Platform Settings`) instead of the target 5 consolidated items (`Dashboard`, `Companies`, `Subscription Plans`, `Subscriptions`, `Platform Administration`), and `Usage` / `Onboarding` live separately rather than within Companies/Subscriptions/Admin tabs.

---

## 3. Buttons or Forms That Do Nothing (Mock / Toast-Only / Local-Only)

| File & Line | Control / Form | Actual Behaviour |
| --- | --- | --- |
| `src/pages/LoginPage.tsx:50,206-213` | `"Remember me"` checkbox | Toggles local React state `rememberMe`; value is never read in `handleSubmit` or persisted to storage. |
| `src/pages/LoginPage.tsx:396-411` | Forgot Password → `"Send reset request"` | Closes modal and shows `"Password reset simulated"` toast; no account lookup or state update. |
| `src/pages/platform/PlatformDashboardPage.tsx:88-100` | `"Onboard Company"` button | Navigates to `/platform/onboarding` AND fires an obsolete toast: `"Full guided provisioning wizard opens in Phase 2."` |
| `src/pages/tenant/QrBarcodePage.tsx:290-315` | `"Print Label"` / `"Download Label"` buttons | Trigger informational toasts only (`"Mock print job sent..."` / `"Downloaded label SVG..."`); no real SVG/print output. |
| `src/pages/tenant/QuotationsPage.tsx:350-361` | `"Print / Share PDF"` button (Preview Drawer) | Fires toast `"PDF ready for ..."` only; does not print or download or log audit entry. |
| `src/pages/tenant/InvoicesPage.tsx:245-255` | `"Print Invoice"` button (Preview Drawer) | Fires toast `"Invoice PDF ready..."` only; no print/PDF action. |
| `src/pages/tenant/SalesHistoryPage.tsx:168` | Receipt `"Print"` button (Receipt Drawer) | Fires toast `"Printed ..."` only. |
| `src/pages/tenant/PosBillingPage.tsx:526` | POS Completed Receipt Print/Action toast | Fires toast notification only (no printable output). |
| `src/pages/tenant/ReportsPage.tsx:93-109` | `"Export CSV"` / `"Export PDF"` buttons | Records an audited entry in `tenantAuditLogs` via `logTenantAudit` and displays toast, without generating a downloadable `.csv`/`.pdf` Blob file. |
| `src/pages/tenant/CustomerLedgerPage.tsx:66-85` | `"Export Statement"` button | Logs audit event + shows toast; no file download. |
| `src/pages/tenant/StockMovementsPage.tsx:79-96` | `"Export Ledger"` button | Logs audit event + shows toast; no file download. |
| `src/pages/tenant/SubscriptionPage.tsx:57,118-145` | `"Request Subscription Change or Support"` form | Displays `"Submits a placeholder request..."` toast/submission feedback only without modifying tenant subscription status on Platform side. |

---

## 4. Permission Service & Company Admin Delegation Limit Check

- **Central Permission Service Exists:** Yes — `src/services/permissions.ts` exports `canAccessModule`, `getModuleScope`, `canViewSensitiveField`, `hasSpecialCapability`, `isWithinDelegationCeiling`, `canManageRoleCategory`, `clampProfileToCeiling`, and `filterByDataScope`. It is wrapped for components in `src/hooks/usePermissions.ts` (`usePermissions`).
- **Can a Company Admin Grant Beyond Their Own Limit?**
  - **No, across UI and store for modules/actions/scopes/capabilities:**
    - In `src/pages/tenant/RolesPermissionsPage.tsx:99-103,158-165` and `src/pages/tenant/EmployeesPage.tsx:205-207`, `isCompanyAdmin` triggers `clampProfileToCeiling(profile, user.delegationCeiling, user.permissions)`, and permission matrix checkboxes outside the ceiling are visibly disabled.
    - In `src/store/useAppStore.ts`, `updateEmployeePermissions` and `saveRoleTemplate` (`src/store/useAppStore.ts:1330-1335`) re-run `clampProfileToCeiling(...)` against the acting `company_admin`'s `delegationCeiling` and own `permissions` before persisting to state.
    - `canManageRoleCategory` (`src/services/permissions.ts:107-122`) blocks `company_admin` from creating/managing `company_super_admin` or peer `company_admin` accounts and restricts role assignment to `delegationCeiling.manageableRoleCategories`.
  - **Gaps / Nuances Found in `src/services/permissions.ts`:**
    1. **`team` data scope is unimplemented in `filterByDataScope` (`src/services/permissions.ts:403-405`):**
       ```ts
       if (scope === 'team') {
         return records;
       }
       ```
       Anyone with `'team'` scope receives all tenant records (identical to `'company'` scope) instead of direct reports.
    2. **`user` / manager-based filtering:** `filterByDataScope` does not use `reportingManagerId` hierarchy for "Direct reports" yet because `'team'` currently returns all records unconditionally.

---

## 5. Tenant Data Separation & Cross-Module State Sharing

- **Per-Tenant Separation (`Alpha` / `Beta` / `Gamma`):**
  - **Cleanly Separated:** All domain slices in `src/store/useAppStore.ts` (`tenants`, `tenantDatasets`, `tenantEmployees`, `tenantDepartments`, `tenantTeams`, `tenantRoleTemplates`, `tenantPermissionHistory`, `tenantNotifications`, `tenantCustomers`, `tenantCalls`, `tenantAttendance`, `tenantVisits`, `tenantTasks`, `tenantMeetings`, `tenantTargetSettings`, `tenantTargets`, `tenantAttributes`, `tenantCategories`, `tenantProducts`, `tenantStockBalances`, `tenantStockMovements`, `tenantStockTransfers`, `tenantQuotations`, `tenantSalesOrders`, `tenantDispatches`, `tenantInvoices`, `tenantPayments`, `tenantLedgerEntries`, `tenantPosSales`, `tenantReturns`, `tenantCreditNotes`, `tenantStoreCredits`, `tenantDailyClosings`, `tenantAuditLogs`, `tenantExtendedSettings`) are stored as `Record<string, ...>` keyed by `TenantId`.
  - `<Routes key={environment === 'tenant' ? activeTenantId : 'platform'}>` in `src/App.tsx:128` remounts workspace pages cleanly on tenant switch, and `switchTenantDemo` (`src/store/useAppStore.ts:683-715`) resets drawers/modals and reapplies tenant CSS variables.
- **Shared Across Modules vs Isolated Per Screen:**
  - **Shared Across Modules (Working):**
    - `CallsPage` (`addCallLog`) creates follow-up tasks in `tenantTasks` and updates `CustomersPage` timeline.
    - `QuotationsPage` → `SalesOrdersPage` → `DispatchPage` → `InvoicesPage` → `PaymentsPage` → `CustomerLedgerPage` → `SalesTargetsPage` share live Zustand slices (`tenantQuotations`, `tenantSalesOrders`, `tenantDispatches`, `tenantInvoices`, `tenantPayments`, `tenantLedgerEntries`, `tenantStockBalances`, `tenantStockMovements`, `tenantTargets`).
    - `PosBillingPage` → `SalesHistoryPage` → `ReturnsExchangesPage` → `DailyClosingPage` share `tenantPosSales`, `tenantReturns`, `tenantCreditNotes`, `tenantStoreCredits`, and `tenantStockBalances`.
    - `ReportsPage`, `CustomerLedgerPage`, and `StockMovementsPage` exports append to `tenantAuditLogs` viewed in `AuditLogsPage`.
  - **Isolated / Semi-Static (Not Fully Shared):**
    - `TenantDashboardPage.tsx` charts (`salesTrend`, `stockTrend`), `recentActivities`, `topPerformers`, `approvalQueue`, and some KPIs (`openQuotations`, `overdueInvoicesCount`, `pendingDispatches`) read static `tenantDatasets[tid]` instead of deriving live values from `tenantQuotations`, `tenantSalesOrders`, `tenantInvoices`, `tenantStockMovements`, and `tenantTargets`.
    - `EmployeesPage.tsx` Profile `Activity` tab (`L649-684`) reads static `datasets.tasksPreview` and hardcodes `"Checked In (09:04)"` instead of reading `tenantAttendance`, `tenantTasks`, `tenantCalls`, and `tenantVisits`.
    - `CalendarPage.tsx` does not subscribe to `tenantVisits` or `tenantCalls`.
    - `PlatformDashboardPage.tsx` KPIs, charts, `recentActivity`, and `supportAccessRequests` badge read `PLATFORM_DASHBOARD_DATA` instead of deriving live metrics from `platformCompanies`, `platformSupportRequests`, and `platformAuditLog`.

---

## 6. Every Occurrence of `Departments` and `Teams` (Files & Line Numbers)

All references matching `department` or `team` (including filters, columns, fields, mock data, types, capabilities, and scopes) across `src/` (22 files):

### `src/types/erp.ts` (17 matches)
- `L23-24`: `| 'departments'` and `| 'teams'` in `TenantModuleKey`
- `L86`: `| 'team'` in `DataScope`
- `L105`: `| 'manageDepartmentsTeams'` in `SpecialCapability`
- `L132`: `allowedTeamIds: string[];` in `DelegationCeiling`
- `L189`, `L193`: `department: string;`, `teamName?: string;` in `UserAccount`
- `L296-297`, `L309`: `teamTargetAmount`, `teamAchievedAmount`, `team: string;` in `TenantDashboardData`
- `L394`, `L402`, `L405`, `L413-414`: `OrgDepartment`, `OrgTeam`, `departmentId`, `teamId?`
- `L574`: `assigneeType: 'employee' | 'team';` in `TaskRecord`
- `L630`: `entityType: 'employee' | 'team' | 'store';` in `SalesTargetRecord`

### `src/App.tsx` (8 matches)
- `L15-16`: imports of `DepartmentsPage`, `TeamsPage`
- `L80-81`: `'departments'`, `'teams'` in `implementedIds`
- `L281-291`: `<Route path="/departments" ...>` and `<Route path="/teams" ...>`

### `src/services/permissions.ts` (9 matches)
- `L19`: `team: 3` in `SCOPE_RANK`
- `L147`, `L163`: `manageDepartmentsTeams` in `EMPTY_CAPABILITIES` / `FULL_CAPABILITIES`
- `L185`, `L195`: `'team'`, `team: 'Selected Team'` in `DATA_SCOPE_ORDER` / `DATA_SCOPE_LABELS`
- `L232`: `{ key: 'manageDepartmentsTeams', label: 'Manage Departments & Teams', group: 'Workforce' }`
- `L254-255`: `'departments'` and `'teams'` in `PERMISSION_MATRIX_MODULES`
- `L403`: `if (scope === 'team')` in `filterByDataScope`

### `src/components/permissions/AuthorityHierarchyDiagram.tsx` (1 match)
- `L96`: mentions `Team` scope in hierarchy description

### `src/store/useAppStore.ts` (40 matches)
- `L19, L21`: imports `OrgDepartment`, `OrgTeam`
- `L121-123, L126`: imports `createDefaultDepartmentsForTenant`, `createDefaultTeamsForTenant`, `INITIAL_DEPARTMENTS`, `INITIAL_TEAMS`
- `L174-175, L482-483`: `tenantDepartments`, `tenantTeams` state slices
- `L283-284, L1374-1405`: `upsertDepartment`, `upsertTeam` actions
- `L852-853, L893-894, L936, L984-990`: onboarding defaults for departments, teams, and `teamTargetAmount`/`teamAchievedAmount`
- `L1109, L1265-1266`: employee/admin `department` & `departmentId` summaries/assignments
- `L2627, L2886, L3008`: `t.entityType === 'team'` sales target rollup updates

### `src/data/tenants.ts` (2 matches)
- `L6-7`: `'departments'`, `'teams'` in `ALL_TENANT_MODULES`

### `src/data/orgData.ts` (22 matches)
- `L3-4`: `OrgDepartment`, `OrgTeam` imports
- `L107`: Sales Manager role template description mentions `teams` & `team targets`
- `L187-225`: `INITIAL_DEPARTMENTS` (`L187-210`), `INITIAL_TEAMS` (`L211-225`)
- `L229-255`: `matchedDept`, `matchedTeam`, `departmentId`, `teamId` employee mapping
- `L321-335`: `createDefaultDepartmentsForTenant`, `createDefaultTeamsForTenant`

### `src/data/users.ts` (38 matches)
- `L20-21, L70-71, L124, L154, L164, L174-175, L193, L226`: `departments`, `teams`, `manageDepartmentsTeams`, `allowedTeamIds`, `'team'` scope on Super Admin & Company Admin profiles
- `L236-254, L308`: `'team'` scope across Sales Manager & Inventory Manager modules (`teams` module on `L238`)
- `L358, L419, L438, L458, L478, L481, L498, L501, L518, L537`: `department` and `teamName` fields on demo personas

### `src/data/tenantDatasets.ts` (13 matches)
- `L28-29, L246-247, L414-415`: `teamTargetAmount` / `teamAchievedAmount` for Alpha/Beta/Gamma
- `L211-213, L381-382, L537-538`: `team` label property in `topPerformers` for Alpha/Beta/Gamma

### `src/data/catalogueTargetsData.ts` (6 matches)
- `L43, L55, L96, L145, L414, L416`: `entityType: 'team'` targets and default `'Core Commercial Team'`

### `src/pages/LoginPage.tsx` (1 match)
- `L30`: Sales Manager demo card subtitle `'Team pipeline & approvals'`

### `src/pages/tenant/DepartmentsPage.tsx` (entire file — 25 occurrences, `L6-198`)
- Standalone Departments management page (`tenantDepartments`, `OrgDepartment`, create/edit drawer).

### `src/pages/tenant/TeamsPage.tsx` (entire file — 43 occurrences, `L6-281`)
- Standalone Teams & reporting hierarchy page (`tenantTeams`, `OrgTeam`, create/edit drawer).

### `src/pages/tenant/EmployeesPage.tsx` (32 matches)
- `L41-42`: `departments`, `teams` store selectors
- `L79`: `deptFilter` filtering logic
- `L135-160, L235-245`: default/saved `department`, `departmentId`, `teamId`, `teamName`
- `L272, L333-334, L363`: description & **`"All Departments"` filter dropdown**
- `L373, L405-407`: **`"Department & Team"` table column**
- `L527, L588-590`: Profile subtitle & **`"Department / Team"` info card**
- `L824-844`: Wizard Step 2 **Department** and **Team** select fields

### `src/pages/tenant/AdminManagementPage.tsx` (35 matches)
- `L53, L65, L101-105, L150, L177, L203, L232, L243, L252, L271, L282, L331, L342, L362, L380, L398, L416, L425`: `manageDeptsTeams`, `allowedTeamIds`, `'team'` scopes, preset toggles
- `L657, L659`: Delegation toggles (`Departments & Teams`, `team activity`)
- `L710, L731-763`: `<option value="team">Selected Team</option>` and **`Team Scope (Allowed Teams)` picker UI**

### `src/pages/tenant/RolesPermissionsPage.tsx` (1 match)
- `L353`: displays `Department: {selectedEmp.department}`

### `src/pages/tenant/ReportsPage.tsx` (2 matches)
- `L282, L300`: `<th className="py-3 px-4">Department</th>` and `{e.department}` in Employee & Activity table

### `src/pages/tenant/SalesTargetsPage.tsx` (15 matches)
- `L39, L46, L52, L66, L127-129, L167, L278, L447-473`: `tenantTeams` selector, `'team'` filter pill, `'team'` entityType option, and `teams.map(...)` dropdown

### `src/pages/tenant/TasksPage.tsx` (12 matches)
- `L37, L59, L138, L142-143, L433-456`: `tenantTeams` selector, `assigneeType: 'team'`, `<option value="team">Operational Team</option>`, and team assignee dropdown

### `src/pages/tenant/TenantDashboardPage.tsx` (13 matches)
- `L73, L101, L104-105`: `taskScope === 'team'`, `teamTargetRec`, `liveTeamTarget`, `liveTeamAchieved`
- `L522-543, L565, L586, L598`: `"Team Target Achievement"`, `"Open Team Quotations"`, `"Team Queue"`, `"Team Orders vs Quotations Pipeline"`, `"Team Leaderboard"`, `{rep.team}`

### `src/pages/tenant/CalendarPage.tsx` (1 match)
- `L89`: fallback attendee string `'Team'` when customer contact is missing

### `src/pages/tenant/SubscriptionPage.tsx` (1 match)
- `L137`: label `"Notes for Resonira Team"` (internal Resonira support wording, not tenant org teams)

---

## 7. Real Customer Names or Garment-Specific Product Names

- **Scan result across all `src/` files:** **0 occurrences** of `"Archana"`, `"garment"`, `"apparel"`, `"textile"`, `"tailor"`, `"boutique"`, `"kurti"`, `"saree"`, `"shirt"`, `"trouser"`, `"denim"`, `"fabric"`, `"stitch"`, or `"gsm"`.
- **Verified Catalogue Products (`src/data/catalogueTargetsData.ts:163-385`):**
  - Company Alpha: `Modular Power Controller X4`, `Optical Flow Sensor V2`, `Heavy-Duty Transit Crate L`
  - Company Beta: `Acoustic Desk Pod Pro`, `Smart Ambient Bar 120cm`
  - Company Gamma: `Pneumatic Control Valve V9`, `High-Pressure Seal Kit`
- All product names, categories, and customer names (`Vertex Logistics Ltd.`, `Northstar Hospitality Group`, `Bavaria Precision GmbH`, etc.) are fictional and industry-neutral.

---

## 8. Screens That Can Be Merged Into Tabs

To match the consolidated sidebar architecture:

| Consolidated Sidebar Item | Current Standalone Routes / Pages to Merge | Target Tab Structure |
| --- | --- | --- |
| **Locations** | `/branches`, `/stores`, `/warehouses` (`LocationsPage.tsx` rendered 3 times) | One `Locations` page with tabs: **Branches**, **Stores**, **Warehouses** |
| **Attendance & Field Visits** | `/attendance` (`AttendancePage.tsx`) + `/visits` (`VisitsPage.tsx`) | One page with tabs: **Attendance**, **Visits**, **Map** |
| **Product Catalogue** | `/product-catalogue` (`ProductCataloguePage.tsx`) + `/categories` (`CategoriesPage.tsx`) + `/qr-barcode` (`QrBarcodePage.tsx`) | One page with tabs: **Products**, **Categories**, **QR / Barcode** |
| **Inventory** | `/inventory` (`InventoryPage.tsx`) + `/stock-movements` (`StockMovementsPage.tsx`) + `/transfers` (`TransfersPage.tsx`) | One page with tabs: **Stock**, **Movements**, **Transfers**, **Adjustments** |
| **Sales Orders** | `/sales-orders` (`SalesOrdersPage.tsx`) + `/dispatch` (`DispatchPage.tsx`) | One page with Dispatch as a workflow status step plus a **Dispatch** tab |
| **Invoices & Payments** | `/invoices` (`InvoicesPage.tsx`) + `/payments` (`PaymentsPage.tsx`) | One page with tabs: **Invoices**, **Payments** |
| **Sales History & Returns** | `/sales-history` (`SalesHistoryPage.tsx`) + `/returns-exchanges` (`ReturnsExchangesPage.tsx`) | One page with tabs: **Sales**, **Returns & Exchanges** |
| **Reports & Analytics** | `/reports` (`ReportsPage.tsx`) + `/analytics` (`AnalyticsPage.tsx`) | Single **Reports & Analytics** page with report picker / chart sections |
| **Notifications** | `/notifications` (`NotificationsPage.tsx`) + dashboard `approvalQueue` (`TenantDashboardPage.tsx`) | One page with tabs: **Notifications**, **Approvals** |
| **Platform Console** | 10 routes across `PlatformDashboardPage.tsx`, `TenantOnboardingPage.tsx`, `PlatformTenantsBillingPages.tsx`, `PlatformGovernancePages.tsx` | Consolidate into 5 sidebar items: **Dashboard**, **Companies** (onboarding drawer/wizard + company list), **Subscription Plans** (plans + usage limits), **Subscriptions**, **Platform Administration** (Admins, Support Access, Audit Log, Settings tabs) |
