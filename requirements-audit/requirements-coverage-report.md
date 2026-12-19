# Complete ERP Requirements Coverage Audit — Resonira ERP

**Audit Date:** 2026-12-15  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Primary Reference:** *Archana Garments – CRM, Sales Force Automation & Inventory Management System Project Proposal* (Resonira Technologies)  
**Audit Scope:** Strict read-only inspection of frontend source code, routes, state, forms, workflows, multi-tenancy, and mobile/external boundaries. Zero existing files were modified.

---

## A. Executive Summary

| Metric | Count | Share of Core Scope (88) |
| --- | ---: | ---: |
| **Total Core Client Requirements Audited (Modules 1–11 + Deliverables 12–13)** | **88** | **100.0%** |
| **Implemented** | **32** | **36.4%** |
| **Partially Implemented** | **42** | **47.7%** |
| **Missing** | **8** | **9.1%** |
| **Requires External Integration** | **6** | **6.8%** |
| **Not Applicable (Web Prototype Scope)** | **0** | **0.0%** |

- **Strict Full-Implementation Coverage:** **36.4%** (`32 / 88`)
- **Weighted Functional Coverage** *(Implemented = 1.0, Partially Implemented = 0.5)*: **60.2%** (`53 / 88`)
- **Future-Scope Features (Audited Separately in Section 7):** Out of 10 future-scope items in Section 13 of the proposal, **3 are Implemented** (Multi-Branch Management, Inter-Branch Transfers, Advanced Retail POS), **2 are Partially Implemented** (Barcode-Based Billing, Advanced Analytics), **4 are Missing** (Purchase Management, Supplier/Vendor Management, Expense Management, Incentive & Commission Management), and **1 Requires External Integration** (WhatsApp Business Integration).

### Key Takeaways
1. **Strongest Modules:** **Module 9 (Inventory & QR System)** (`9/11` Implemented) and **Module 2 (Customer CRM)** (`6/9` Implemented) have deep, connected state in `useAppStore.ts` with variant/SKU-level stock tracking, QR generation/download/printing/camera scanning, and unified customer timelines.
2. **Primary Gaps in Web Prototype:**
   - **Exports & PDFs are mostly simulated:** `QuotationsPage`, `InvoicesPage`, `CustomerLedgerPage`, `PosBillingPage`, `SalesHistoryPage`, and `ReportsPage` fire toast notifications instead of generating real PDF/Excel downloads or print views (only `StockMovementsPage` exports a real CSV file, and `QrBarcodePage` generates real PNG/SVG/A4 print).
   - **Store Sales Reporting (Module 10) & Admin Dashboard/Reports (Module 11):** Missing product-wise/SKU-wise sales reports, store-level reporting tab, follow-up/meeting summaries on Dashboard/Reports, and working `dateRange` filtering in `ReportsPage`.
   - **Hardcoded Demo Date (`2026-12-10`) & Disconnected Settings:** Several modules (`CallsPage`, `AttendancePage`, `TasksPage`, `InvoicesPage`, `PosBillingPage`, `DailyClosingPage`) hardcode `'2026-12-10'` and ignore prefixes/thresholds configured in `CompanySettingsPage`.
   - **Garment Domain Leakage:** Zero occurrences of `"Archana"`, but garment/apparel copy and product seeds leak into all tenants (including non-garment tenants `Company Beta` and `Company Gamma`).
   - **Native Mobile & External APIs:** React Native Android/iOS app, device phone book, PSTN/VoIP calling, real GPS/Google Maps, and WhatsApp Business require dedicated mobile/external integration.

---

## B. Module-Wise Coverage Matrix

> Allowed Statuses: `Implemented` | `Partially Implemented` | `Missing` | `Not Applicable` | `Requires External Integration`

### Module 1 — Employee & Sales Team Management

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Employee & Sales Team | Employee registration & profile management | `EmployeesPage.tsx` (`/employees`), `EmployeeProfilePage.tsx` (`/employees/:employeeId`) | Partially Implemented | Table `View` opens summary drawer instead of `/employees/:employeeId`; no Delete action | Link `View` (or add `Full Profile` button in modal) to `/employees/:employeeId`; add safe Delete for unreferenced employees |
| Employee & Sales Team | Separate roles for store & field sales teams | `RolesPermissionsPage.tsx` (`/roles-permissions`), `users.ts` | Implemented | — | Keep `store_sales_executive`, `field_sales_executive`, `store_manager`, `field_sales_manager` |
| Employee & Sales Team | Admin, manager & employee access levels | `AdminManagementPage.tsx` (`/admin-management`), `RolesPermissionsPage.tsx` | Implemented | Admin creation drawer pre-fills hardcoded demo values (`Nikhil Verma`), lacks phone & deactivate toggle | Clear default values on create; add validation messages and admin deactivate toggle |
| Employee & Sales Team | Role-based access control | `RolesPermissionsPage.tsx`, `permissions.ts` | Partially Implemented | `hideDataScope` and `hideSecondarySections` hide Data Scope, Sensitive Fields, and Capabilities on Role Templates | Expose Data Scope & Capabilities on Role Templates or document profile-only overrides |
| Employee & Sales Team | Employee-wise performance monitoring | `ReportsPage.tsx` (`/reports`), `EmployeeProfilePage.tsx` | Partially Implemented | `Employee & Activity` report shows only Calls, Visits, Tasks Done (no sales, targets, attendance) | Add Sales Revenue, Target %, Attendance, Follow-ups, and Meetings columns |
| Employee & Sales Team | Sales team assignment & management | — (`/teams` redirects to `/employees`) | Missing | `teamId`/`teamName` removed by prior directive; only `reportingManagerId` exists | Re-introduce optional Sales Team grouping if required by client |
| Employee & Sales Team | Employee activity history | `EmployeeProfilePage.tsx` (`/employees/:employeeId`) | Implemented | — | Link directly from Employees table/drawer so managers can reach it easily |
| Employee & Sales Team | Department-wise user management | — (`/departments` redirects to `/employees`) | Missing | `department` field removed across `EmployeeRecord` and filters | Re-introduce optional Department master/field if required by Archana Garments |

### Module 2 — Customer CRM & Phone Book Integration

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Customer CRM | Customer database management | `CustomersPage.tsx` (`/customers`) | Implemented | No Delete, Duplicate Merge, or CSV Export | Add Archive/Delete and CSV Export |
| Customer CRM | Contact name, mobile, address & business details | `CustomerEditorDrawer.tsx`, `CustomerProfilePage.tsx` | Partially Implemented | No UI to add/edit `additionalContacts` or `tags` or `branchId`; no phone/email validation | Add secondary contacts & tags editor and inline validation messages |
| Customer CRM | Phone book / contact integration with mobile devices | `ContactImportModal.tsx` (`/customers`) | Requires External Integration | Reads hardcoded `SAMPLE_MOBILE_CONTACTS`; no real device address book or CSV/vCard import | Keep mobile bridge for React Native; add CSV/vCard upload for Web |
| Customer CRM | Customer categorization | `CustomersPage.tsx` | Implemented | — | — |
| Customer CRM | Customer assignment to sales executives | `CustomersPage.tsx`, `CustomerProfilePage.tsx` | Implemented | — | — |
| Customer CRM | Customer interaction history | `CustomerProfilePage.tsx` (`Timeline` tab) | Implemented | — | — |
| Customer CRM | Customer notes & remarks | `CustomerProfilePage.tsx` (`Notes` tab) | Implemented | — | — |
| Customer CRM | Follow-up scheduling | `CustomerProfilePage.tsx` (`Follow-ups` tab), `CalendarPage.tsx` | Implemented | — | — |
| Customer CRM | Customer-wise sales history | `CustomerProfilePage.tsx` (`Sales History` tab) | Partially Implemented | Displays Quotes, Orders, Invoices, Payments, but omits POS counter sales (`tenantPosSales`) and Returns/Credit Notes | Include `tenantPosSales` and `tenantReturns` in Customer Sales History |

### Module 3 — In-App Calling & Call Logging

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| In-App Calling | Call customers directly through app | `CallLoggerDrawer.tsx` | Requires External Integration | Simulated dialer timer; `Speaker` button has no handler; no real PSTN/VoIP/device dialer | Connect `tel:` / Twilio / native RN dialer; wire or remove decorative `Speaker` button |
| In-App Calling | Phone book integration for calling | `CallLoggerDrawer.tsx`, `CustomerProfilePage.tsx` | Requires External Integration | Secondary contact `Call` button ignores that contact's phone; cannot dial ad-hoc numbers | Pass selected contact's phone/name into `CallLoggerDrawer` |
| In-App Calling | Customer-linked call activity logging | `CallsPage.tsx` (`/calls`), `CallLoggerDrawer.tsx` | Implemented | `callDate` hardcoded to `'2026-12-10'` | Use current date dynamically |
| In-App Calling | Call outcome recording (5 required outcomes) | `CallLoggerDrawer.tsx` | Implemented | — | — |
| In-App Calling | Call remarks & feedback | `CallLoggerDrawer.tsx`, `CallsPage.tsx` | Implemented | — | — |
| In-App Calling | Follow-up date & time scheduling | `CallLoggerDrawer.tsx`, `CallsPage.tsx`, `CalendarPage.tsx` | Implemented | — | — |
| In-App Calling | Employee-wise call reports & admin monitoring | `CallsPage.tsx`, `ReportsPage.tsx` | Partially Implemented | No search box, customer filter, or CSV/PDF export on `/calls` | Add customer/keyword search and audited CSV export to `CallsPage` |

### Module 4 — GPS Attendance & Field Sales Tracking

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| GPS Attendance | Employee check-in & check-out | `AttendancePage.tsx` (`/attendance-visits?tab=attendance`) | Partially Implemented | Uses simulated `Sim Clock` dropdown and hardcoded `'2026-12-10'` | Use live device/system timestamp with simulated override only in demo mode |
| GPS Attendance | GPS coordinate verification | `AttendancePage.tsx` | Requires External Integration | Uses `Simulate location denied` checkbox; no real lat/lng or geofence check | Capture `navigator.geolocation` (web) / native GPS (RN) and store lat/lng |
| GPS Attendance | Google Maps integration | `FieldMapPanel.tsx` (`/attendance-visits?tab=map`) | Requires External Integration | Static CSS percentage grid labeled `"Sample data (Mock Map)"` | Integrate Google Maps Platform SDK with real coordinates |
| GPS Attendance | Date, time & location capture | `AttendancePage.tsx`, `VisitsPage.tsx` | Partially Implemented | Stores branch/zone string without exact lat/lng or reverse-geocoded address | Add lat/lng & address capture fields |
| GPS Attendance | Field visit location recording & history | `VisitsPage.tsx` (`/attendance-visits?tab=visits`) | Partially Implemented | No search, date, status, or rep filters; `In Progress` unreachable; no Edit/Cancel on Visits tab | Add filters, `Start Visit`, `Edit`, and `Cancel` actions on `VisitsPage` |
| GPS Attendance | Route map visualization & movement tracking | `FieldMapPanel.tsx` | Partially Implemented | Plots visit zones only; does not plot attendance check-in pins or real GPS breadcrumbs | Plot check-in/check-out markers alongside visit stops |
| GPS Attendance | Attendance reports | `AttendancePage.tsx` | Partially Implemented | No date range, employee, or status filters; no export | Add filters and CSV export to `AttendancePage` |
| GPS Attendance | Late check-in & early check-out monitoring | `AttendancePage.tsx` | Implemented | — | — |

### Module 5 — Task Assignment & Management

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Task Management | Create & assign employee tasks | `TasksPage.tsx` (`/tasks`) | Implemented | — | — |
| Task Management | Assign tasks to individuals or teams | `TasksPage.tsx` | Partially Implemented | Assignee dropdown supports single employee only; `direct_reports` / team assignment missing | Add multi-assignee or group/direct-reports assignment option |
| Task Management | Set task deadlines & priority | `TasksPage.tsx` | Implemented | — | — |
| Task Management | Task descriptions, instructions & completion remarks | `TasksPage.tsx` | Partially Implemented | No Edit Task after creation; attachment is a plain text filename string | Add Edit Task modal and real file attachment/preview |
| Task Management | Pending, completed & overdue task tracking | `TasksPage.tsx` | Partially Implemented | Overdue derived from hardcoded `CRM_TODAY_DATE` (`'2026-12-10'`) | Compare against live `new Date()` |
| Task Management | Daily task reports | `TasksPage.tsx` (`Daily report` drawer) | Partially Implemented | Filters by `dueDate === reportDate` only; no employee filter or CSV export | Include tasks completed on `reportDate`; add employee filter & CSV export |
| Task Management | Management monitoring of employee workload | `TasksPage.tsx` (Workload Strip) | Implemented | — | — |

### Module 6 — Sales Target & Performance Management

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Sales Targets | Daily & monthly sales target allocation | `SalesTargetsPage.tsx` (`/sales-targets`) | Partially Implemented | Create only; no Edit or Delete button on existing target rows | Add Edit and Delete actions wired to `upsertSalesTarget` |
| Sales Targets | Employee-wise & store-wise targets | `SalesTargetsPage.tsx`, `useAppStore.ts` | Partially Implemented | B2B orders/invoices don't credit store targets; POS doesn't credit employee targets; `store` scope shows all stores | Filter `store` scope by `user.storeId`; credit employee/store targets consistently |
| Sales Targets | Sales achievement tracking | `SalesTargetsPage.tsx` | Implemented | — | — |
| Sales Targets | Target vs actual & achievement % | `SalesTargetsPage.tsx` | Partially Implemented | Progress % clamped at `100%` (`Math.min(100, ...)`), hiding overachievement | Display true percentage (e.g. `118%`) while clamping only bar width |
| Sales Targets | Daily & monthly performance reports | `ReportsPage.tsx` (`Target Reports` tab) | Partially Implemented | `dateRange` filter in `ReportsPage` does not filter target data | Wire `dateRange` and `branchFilter` to Target Reports |
| Sales Targets | Sales team performance comparison & dashboard | `SalesTargetsPage.tsx`, `AnalyticsPage.tsx` | Missing | No employee-vs-employee or store-vs-store comparison chart on `/sales-targets` | Add comparative bar chart and leaderboard on `/sales-targets` |

### Module 7 — Meetings, Scheduling & Calendar

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Meetings & Calendar | Schedule customer meetings & sales appointments | `CalendarPage.tsx` (`/calendar`), `ScheduleEventDrawer.tsx` | Implemented | — | — |
| Meetings & Calendar | Assign meetings to employees with location & customer | `ScheduleEventDrawer.tsx` | Implemented | — | — |
| Meetings & Calendar | Daily, weekly & monthly calendar views | `CalendarPage.tsx` | Partially Implemented | Day and Week views render card lists rather than hourly time-slot grids | Add hourly time-slot grid for Day/Week views |
| Meetings & Calendar | Follow-up scheduling & rescheduling | `CalendarPage.tsx` | Partially Implemented | `Cancel` dialog lacks `cancelReason` input; no general Edit event form (title/location/notes/assignee) | Add Edit Event drawer and wire `cancelReason` input in `ConfirmDialog` |
| Meetings & Calendar | Meeting reminders | `CalendarPage.tsx`, `NotificationsDrawer.tsx` | Partially Implemented | Fires an immediate static bell entry on save; no timed/push/email reminders | Add scheduled time-based trigger / snooze in live app |
| Meetings & Calendar | Meeting completion status, remarks & outcomes | `CalendarPage.tsx` | Implemented | — | — |

### Module 8 — Quotation & Invoice Management

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Quotations & Invoices | Create & manage quotations (customer, product, qty, discount, tax) | `QuotationsPage.tsx` (`/quotations`), `LineItemsEditor.tsx` | Partially Implemented | No Edit/Delete on drafts; no search, date, or customer filters; `scopeOf('quotations')` unused | Add Edit/Delete on drafts, search/filters, and enforce `scopeOf` |
| Quotations & Invoices | Quotation PDF generation & download | `QuotationsPage.tsx` | Partially Implemented | `Print / Share PDF` only shows toast; preview omits Tax%, Line Total, Terms, Address | Build full printable template + real `window.print()` / PDF download |
| Quotations & Invoices | Quotation approval & status tracking | `QuotationsPage.tsx` | Partially Implemented | Hardcodes `> 5%` threshold instead of reading `CompanySettings` | Read `quoteApprovalDiscountThreshold` from tenant settings |
| Quotations & Invoices | Convert quotations into invoices | `QuotationsPage.tsx` -> `SalesOrdersPage.tsx` -> `InvoicesPage.tsx` | Partially Implemented | Requires converting to Sales Order first; no direct `Quote → Invoice` button | Add optional `Convert directly to Invoice` action on Accepted quotes |
| Quotations & Invoices | Invoice generation, numbering & download | `InvoicesPage.tsx` (`/invoices`) | Partially Implemented | Preview omits line items (`previewInv.lines`); `Print Invoice` is toast-only; ignores prefix settings | Render full itemized invoice preview with real print/PDF and configured prefix |
| Quotations & Invoices | Customer-wise transaction history | `CustomerLedgerPage.tsx` (`/customer-ledger`) | Partially Implemented | No date range filter; excludes POS sales; `Export Statement` is toast-only | Add date range filter, include POS sales, and export real CSV/PDF |
| Quotations & Invoices | Payment status tracking | `PaymentsPage.tsx` (`/payments`), `InvoicesPage.tsx` | Implemented | — | — |

### Module 9 — Inventory Management & QR Code System

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Inventory & QR | Product registration, image upload & model/design ID | `ProductCataloguePage.tsx` (`/product-catalogue`) | Implemented | — | — |
| Inventory & QR | Product category & attribute management | `CategoriesPage.tsx` (`/product-catalogue?tab=categories`) | Implemented | — | — |
| Inventory & QR | Colour, size & SKU variant management | `ProductCataloguePage.tsx` | Implemented | — | — |
| Inventory & QR | Variant-wise & warehouse/store-wise stock tracking | `InventoryPage.tsx` (`/inventory`) | Implemented | — | — |
| Inventory & QR | Supplier details where applicable | `ProductCataloguePage.tsx`, `InventoryPage.tsx` | Partially Implemented | `ProductRecord.supplier` unused in UI; Receipt `Supplier` only concatenated into `reason` | Add Supplier field to Product form and dedicated `supplierName` on Receipt/Ledger |
| Inventory & QR | QR code generation, download (PNG/SVG) & printing | `QrBarcodePage.tsx` (`/product-catalogue?tab=qr`), `QrLabelKit.tsx` | Implemented | — | — |
| Inventory & QR | Mobile/camera QR scanning & variant stock lookup | `QrBarcodePage.tsx` | Implemented | — | — |
| Inventory & QR | Stock-in (Receipt) & stock-out (Issue) management | `InventoryPage.tsx` | Implemented | — | — |
| Inventory & QR | Stock count & inventory adjustment records | `InventoryPage.tsx`, `StockMovementsPage.tsx` | Implemented | — | — |
| Inventory & QR | Low-stock alerts & stock movement history | `InventoryPage.tsx`, `StockMovementsPage.tsx` | Implemented | — | — |
| Inventory & QR | Inventory reports | `ReportsPage.tsx` (`Inventory Reports`), `AnalyticsPage.tsx` | Partially Implemented | Flat SKU table with no model-wise or size-wise grouping; CSV/PDF exports are toast-only | Add Model/Size summary grouping and real CSV/PDF download |

### Module 10 — Store Sales Management

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Store Sales | Store-wise sales tracking | `PosBillingPage.tsx` (`/pos`), `SalesHistoryPage.tsx` (`/sales-history`) | Partially Implemented | `SalesHistoryPage` lacks a Store dropdown filter and store-wise totals summary | Add Store filter and per-store summary cards |
| Store Sales | Sales executive-wise sales records | `PosBillingPage.tsx`, `SalesHistoryPage.tsx` | Partially Implemented | POS hardcodes `cashierId = currentUser.id`; no assisted-by Sales Executive picker or filter | Add optional `Sales Executive` attribution field on POS and filter in Sales History |
| Store Sales | Product-wise sales reports | — | Missing | No product-wise, model-wise, or SKU-wise sales report anywhere | Add `Product & Store Sales` report tab or section in `ReportsPage` |
| Store Sales | Daily sales entries & closing | `PosBillingPage.tsx`, `DailyClosingPage.tsx` (`/daily-closing`) | Partially Implemented | Hardcoded `'2026-12-10'`; `DailyClosingPage` sums refunds across all stores; no Print/PDF receipt | Filter refunds by `storeId` & date; add manager closing approval & real print |
| Store Sales | Store sales performance & target tracking | — | Missing | Store screens show no store or executive target vs achieved metrics | Add Store Target progress widget on `PosBillingPage` / `DailyClosingPage` |
| Store Sales | Customer purchase history | `SalesHistoryPage.tsx`, `CustomerProfilePage.tsx` | Partially Implemented | `CustomerProfilePage` omits POS counter bills and returns | Merge `tenantPosSales` & `tenantReturns` into Customer Profile Sales History |
| Store Sales | Store-level sales reporting | `ReportsPage.tsx`, `AnalyticsPage.tsx` | Missing | `ReportsPage` has only `branchFilter` (no `storeFilter`, no POS/Store Sales tab) | Add `Store Sales Report` tab with Store & Executive filters |

### Module 11 — Admin Dashboard & Business Reports

| Module | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Dashboard & Reports | Total employees & store/field team overview | `TenantDashboardPage.tsx` (`/dashboard`) | Partially Implemented | Attendance/employee count hidden from Super Admin; no Store vs Field team split | Add Store vs Field Team summary card for Admin/Super Admin |
| Dashboard & Reports | Attendance, check-in status & field visit locations | `TenantDashboardPage.tsx` | Partially Implemented | `tenantVisits` never loaded on Dashboard; attendance hidden from Super Admin | Add live Field Visits & Check-in summary widget |
| Dashboard & Reports | Daily & monthly sales + target vs achieved | `TenantDashboardPage.tsx` | Partially Implemented | Admin dashboard omits Daily POS sales and Target vs Achieved KPIs | Add Daily Sales & Company/Branch Target vs Achieved card |
| Dashboard & Reports | Call, follow-up, meeting & task summaries | `TenantDashboardPage.tsx`, `ReportsPage.tsx` | Partially Implemented | Follow-ups & Meetings absent from Dashboard & Reports; Tasks hidden from Super Admin | Add CRM Activity (Calls, Follow-ups, Meetings, Tasks) summary block |
| Dashboard & Reports | Quotations, invoices & inventory/low-stock overview | `TenantDashboardPage.tsx` | Partially Implemented | Low-Stock card hidden when `canApproveAny` is true; uses static `lowStockItems` | Render live `Low-Stock Alerts` separately from `Pending Approvals` |
| Dashboard & Reports | Size-wise & model-wise stock availability in reports | `ReportsPage.tsx` | Missing | Inventory Report shows flat SKU rows with no Model or Size grouping/columns | Add Model-wise & Size-wise breakdown columns/view |
| Dashboard & Reports | Employee performance reports | `ReportsPage.tsx` (`Employee & Activity`) | Partially Implemented | Missing attendance, sales revenue, targets, follow-ups, and meetings | Expand Employee Performance table with sales & CRM metrics |
| Dashboard & Reports | Business reports export (PDF & Excel) | `ReportsPage.tsx` | Partially Implemented | `Export CSV`/`PDF` are toast-only; no Excel (`.xlsx`) export; `dateRange` filter unused | Implement real CSV/XLSX/PDF export and wire `dateRange` filter |

### Deliverables 12 & 13 — Web Portal & Sales Executive Mobile App

| Deliverable | Client Requirement | Existing Screen/Route | Status | Missing Fields/Actions | Recommended Change |
| --- | --- | --- | --- | --- | --- |
| Web CRM & Admin Portal | Responsive desktop, tablet & mobile-friendly Web CRM | `AppShell.tsx`, all routes | Implemented | — | — |
| Web CRM & Admin Portal | Multi-tenant SaaS separation & RBAC | `App.tsx`, `tenants.ts`, `permissions.ts` | Partially Implemented | Garment/apparel UI text & product seeds leak into non-garment tenants (`Beta`, `Gamma`, new onboarding) | Make catalogue seed & labels industry-neutral (`Product`, `Style/Model`) |
| Mobile App (Android/iOS) | Dedicated Sales Executive Mobile App (React Native) | — | Missing | No React Native Android/iOS project exists in workspace | Build React Native app in Stage 2 sharing API/contracts |
| Mobile App (Android/iOS) | Native mobile capabilities (Contacts, Telephony, GPS/Maps, Push, Offline) | Simulated in Web (`ContactImportModal`, `CallLoggerDrawer`, `AttendancePage`, `FieldMapPanel`) | Requires External Integration | Device contacts, native call-status, background GPS, Google Maps SDK, push notifications | Implement via React Native native modules & Google Maps Platform |

---

## C. Missing Screens Report

| Module | Screen Name | Purpose | Required Fields | Required Actions | Connected Workflow |
| --- | --- | --- | --- | --- | --- |
| **Module 10: Store Sales** | **Product & Store Sales Report** *(tab inside `ReportsPage.tsx` or `SalesHistoryPage.tsx`)* | Provide product-wise, model-wise, SKU-wise, store-wise, and sales-executive-wise sales breakdowns | Date Range, Store, Branch, Sales Executive, Category, Product/Model, SKU, Qty Sold, Gross/Discount/Net Sales | Filter, Search, Sort, Export CSV / Excel / PDF | Reads `tenantPosSales` + `tenantInvoices` -> Feeds Store Targets & Admin Reports |
| **Module 6: Sales Targets** | **Target Comparison & Leaderboard View** *(section/tab inside `SalesTargetsPage.tsx`)* | Compare target vs achieved across employees and stores side-by-side | Period, Role/Branch/Store, Target, Achieved, Variance, Achievement % | Filter by Daily/Monthly, Compare Employees/Stores, Export | Reads `tenantTargets` + `Orders/Invoices/Payments/POS` -> Feeds Admin Dashboard |
| **Module 1: Employee Mgmt** *(only if client insists on original proposal)* | **Teams / Department Directory** *(optional restore)* | Group store/field sales reps into teams or departments | Team/Dept Name, Lead/Manager, Assigned Members, Branch | Create, Edit, Assign Members, Filter | Links Employees -> Team Tasks -> Team Reports |
| **Deliverable 13: Mobile App** | **Mobile Sales Executive App Shell & Field Screens** *(React Native — Stage 2)* | Native Android/iOS app for field/store executives (Login, Customers, Native Call/Log, GPS Check-in/out, Route Map, Tasks, Targets, Calendar, QR Scan, Stock Lookup) | Device GPS, Camera QR, Contacts Permission, Auth Token | Check-in/out, Call, Log Visit, Scan QR, Update Task | Syncs with Backend API -> Feeds Web CRM & Admin Dashboard |

*(Note: Purchase Management, Supplier Master, Expense Management, and Commission Payout screens are also missing as screens, but are classified under **Future-Scope Features** in Section 7 rather than mandatory current-scope screens.)*

---

## D. Existing Screen Improvement Report

| Screen (`File`) | Current Implementation | Missing Fields | Missing Buttons / Actions | Workflow Problems | Recommended UI Changes |
| --- | --- | --- | --- | --- | --- |
| **`EmployeesPage.tsx`** | List + Add/Edit drawer + Summary View modal | `joiningDate`, `address`, `notes` only in Profile page | Direct link from `View` modal to full `/employees/:employeeId`; Delete unused employee | `EmployeeProfilePage` is effectively unreachable from table `View` | Add `"Open Full Profile"` button in View Employee modal |
| **`RolesPermissionsPage.tsx`** | Role templates, custom role creator, Access Preview | Data Scope, Sensitive Fields, Capabilities hidden (`hideDataScope`, `hideSecondarySections`) | Edit Data Scope & Capabilities on Role Templates | Admins cannot adjust template-level Data Scope from Matrix tab | Enable Data Scope & Capabilities editing on custom/editable templates |
| **`CustomerEditorDrawer.tsx` & `CustomerProfilePage.tsx`** | Short create/edit drawer + 5-tab profile | `additionalContacts` editor, `tags` editor, `branchId` | Inline validation errors; Delete/Archive; CSV Export | Secondary contact `Call` button ignores contact phone; `Sales History` omits POS bills | Add repeatable secondary contacts UI, pass contact phone to `CallLoggerDrawer`, include `tenantPosSales` |
| **`CallsPage.tsx` & `CallLoggerDrawer.tsx`** | Dialer simulation + outcome log + call table | Search input, customer filter; ad-hoc phone input | Working `Speaker` action; Edit/Delete call; Export CSV | Hardcoded `callDate: '2026-12-10'` | Use live date, add search & export, pass contact phone |
| **`AttendancePage.tsx` & `VisitsPage.tsx`** | Simulated check-in/out + correction approval + visit logger + mock map | Date range, employee, status filters; GPS lat/lng; `Visits` search/date/rep filters | `Start Visit` (`In Progress`), `Edit Visit`, `Cancel Visit` on Visits tab; Export CSV | Hardcoded `'2026-12-10'`; `FieldMapPanel` ignores attendance check-in pins | Add filters/export, wire `Start`/`Edit`/`Cancel` on Visits, plot check-in pins on Map |
| **`TasksPage.tsx`** | List/Board + Workload strip + Daily Report | Team/multi-assignee option; real attachment upload | `Edit Task`, `Delete Task`, CSV export on Daily Report | Overdue uses `'2026-12-10'`; Daily Report checks `dueDate` only | Use live date, add Edit/Delete & CSV export, support completion-date in Daily Report |
| **`SalesTargetsPage.tsx`** | Basis settings + Set Target + Details drawer | — | `Edit Target`, `Delete Target`, Comparison chart | B2B doesn't credit store targets; POS doesn't credit employee targets; `store` scope unfiltered; % clamped at 100 | Add Edit/Delete, fix `store` scope filter, unclamp >100% label, add comparison chart |
| **`CalendarPage.tsx` & `ScheduleEventDrawer.tsx`** | Day/Week/Month/Agenda + Employee Schedule + Conflict check | Hourly time-grid; `cancelReason` input in ConfirmDialog | `Edit Event` (title, location, notes, assignee, reminder) | Cancelling a Task marks it `Completed`; `tenantMeetings` not read on load | Add Edit Event mode, wire `cancelReason`, add hourly grid option |
| **`QuotationsPage.tsx` & `InvoicesPage.tsx`** | Draft/Approve/Send/Accept/Convert + Invoice/Payment | Search, Customer filter, Date filter; itemized lines in Invoice Preview | Real PDF download / `window.print()`; Direct `Quote → Invoice`; Edit/Delete drafts | Ignores `CompanySettings` prefixes & discount threshold; `scopeOf` not applied in Quotes | Render full itemized PDF/print preview, wire `CompanySettings`, add filters & direct Quote→Invoice |
| **`CustomerLedgerPage.tsx`** | Chronological Debit/Credit ledger | Date range filter | Real CSV/PDF statement download | `Export Statement` is toast-only; excludes POS counter bills | Implement real CSV/PDF export, add date filter, include POS sales |
| **`PosBillingPage.tsx`, `SalesHistoryPage.tsx`, `DailyClosingPage.tsx`, `ReturnsExchangesPage.tsx`** | POS cart + receipt + inspection returns + shift closing | POS `Sales Executive` attribution; Store/Executive/Date filters on Sales History; multi-line return picker | Real Receipt print; Manager `Approve` on Daily Closing | Hardcoded `'2026-12-10'`; Daily Closing sums all stores' refunds; Returns only reads `lines[0]` | Filter closing refunds by `storeId`/date, add executive picker & history filters, allow selecting any bill line for return |
| **`TenantDashboardPage.tsx`, `ReportsPage.tsx`, `AnalyticsPage.tsx`** | Role-adaptive KPIs + 5 report tabs + 4 charts | Admin Daily Sales, Target vs Achieved, Field Visits, Follow-ups, Meetings; Model/Size stock grouping | Real CSV / Excel / PDF download in `ReportsPage` | `dateRange` filter unused; Low-Stock card hidden when `canApproveAny` is true; `AnalyticsPage` uses static datasets | Wire `dateRange`/`storeFilter`, show live Low-Stock & CRM/Target widgets to Admin, implement real file exports |
| **`ProductCataloguePage.tsx` & `CategoriesPage.tsx`** | Garment variant matrix + category attributes + QR/Barcode | `Supplier` field on Product form (seeded in data, hidden in UI) | Industry-neutral labels for non-garment tenants | Garment copy/seeds shown to `Beta` & `Gamma` tenants; `QrBarcodePage` duplicates `QrLabelKit` helpers | Expose `Supplier` field, make copy/seeds tenant-configurable, deduplicate `QrLabelKit` |

---

## E. Workflow Gap Report

| Workflow | Expected End-to-End Flow | Observed Status & Exact Disconnection / Gap |
| --- | --- | --- |
| **A — Employee** | Employee Creation -> Role Assignment -> Team Assignment -> Login/Access | **Partially Connected:** Creation -> Role Assignment -> Login (`loginAsEmployee` / `/login`) works cleanly, but **Team & Department Assignment are missing** (removed from data model), and `EmployeesPage` `View` modal does not link to `EmployeeProfilePage`. |
| **B — Customer** | Customer Creation -> Employee Assignment -> Calling -> Interaction Logging -> Follow-up | **Connected (Web Simulated):** Customer -> Owner Reassign -> `CallLoggerDrawer` -> `activities` timeline + `tenantCalls` + `tenantTasks` + `CalendarPage` follow-up sync works end-to-end. Minor gap: secondary contact `Call` ignores contact's phone, and real telephony/phonebook require mobile/API. |
| **C — Field Sales** | Task Assignment -> Attendance Check-in -> GPS Visit -> Customer Interaction -> Check-out | **Partially Connected:** Task, Attendance, and Visit all write to `activities` / `EmployeeProfilePage`, but **Attendance & GPS/Map are simulated** (`Sim Clock`, mock percentage grid), `Attendance` check-in pins don't show on `FieldMapPanel`, and `Visits` has no `In Progress` state. |
| **D — Sales** | Customer -> Product Selection -> Quotation -> Approval -> Invoice -> Payment -> Customer Sales History | **Partially Connected:** `Quotation → Order → Dispatch → Invoice → Payment → Ledger` updates stock, targets, and balances. **Gaps:** No direct `Quote → Invoice`; Quotation/Invoice PDF downloads are toast-only; `Invoice` preview omits line items; `Customer Sales History` omits POS sales & returns. |
| **E — Inventory** | Product Creation -> Colour/Size Variants -> SKU -> Stock Receipt -> QR Generation -> Stock Lookup -> Issue/Adjustment -> Movement History | **Connected:** Fully connected end-to-end at exact `variantId`/`SKU` + `location` level (`ProductCataloguePage` -> `InventoryPage` -> `QrBarcodePage` -> `StockMovementsPage`). Minor gap: `Supplier` is not editable on Product and only stored in movement `reason` text. |
| **F — Store Sales** | Customer/Walk-in Sale -> Product/Variant Selection -> Stock Availability -> Sales Entry -> Stock Update -> Sales Reporting | **Partially Connected:** `POS → Stock Deduction → Movement Ledger → Store Target → Receipt Drawer` works, **but Store Sales Reporting is disconnected** (no product-wise/store-wise/executive-wise reports in `ReportsPage`, no executive attribution on POS, and `DailyClosingPage` mixes refunds across stores). |
| **G — Management** | Employee Activities -> Attendance -> Calls -> Tasks -> Meetings -> Sales Targets -> Inventory -> Reports -> Dashboard | **Partially Connected:** `Calls`, `Tasks`, `Inventory`, and `Sales Orders` flow into `ReportsPage` and `TenantDashboardPage`, **but `Follow-ups`, `Meetings`, `Field Visits`, `Daily POS Sales`, and `Target vs Achieved` are missing from the Admin Dashboard**, `ReportsPage` `dateRange` filter is inactive, and exports are toast-only. |

---

## F. Mobile Application Gap Report (Deliverable 13)

The client proposal specifies a **React Native (Android & iOS) Sales Executive Mobile Application** alongside the Web CRM. The web prototype currently includes **responsive web layouts and simulations**, but the following **cannot** be fulfilled by a desktop/browser prototype alone and require the native mobile app:

| Mobile App Requirement | Status in Web Prototype | Native Mobile / External Gap |
| --- | --- | --- |
| Dedicated Android & iOS React Native app + Store submission | **Missing** | Web-only Vite SPA; no React Native project exists yet. |
| Mobile Phone Book / Contacts sync (`ContactImportModal`) | **Simulated** (`SAMPLE_MOBILE_CONTACTS`) | Requires iOS/Android Contacts permission & native bridge. |
| In-App Calling & OS Call-Status / Duration Capture (`CallLoggerDrawer`) | **Simulated** (timer UI) | Requires native `tel:` / VoIP SDK and Android/iOS telephony state APIs. |
| Background / Foreground GPS Check-in & Live Field Tracking (`AttendancePage`) | **Simulated** (`locationDeniedSim` checkbox) | Requires native Location permissions, GPS coordinates, and geofencing. |
| Google Maps Route Visualization (`FieldMapPanel`) | **Simulated** (CSS grid) | Requires Google Maps Platform SDK + real lat/lng waypoints. |
| Offline-Capable Field Visits & Push Reminders | **Missing** | Requires local mobile storage/sync queue and FCM/APNs push notifications. |
| Mobile QR Code Scanning (`QrBarcodePage`) | **Implemented (Browser Camera)** | Works in mobile browser via `getUserMedia` + `jsqr`; native RN camera scanner needed for mobile app. |

---

## G. Future-Scope Features Audit (Proposal Section 13)

| Future-Scope Feature | Status in Prototype | Evidence / Notes |
| --- | --- | --- |
| Multi-Branch Management | **Implemented** | `LocationsPage.tsx` (Branches, Stores, Warehouses with custom types, search, Cards/Table views). |
| Inter-Branch Stock Transfers | **Implemented** | `TransfersPage.tsx` (Multi-SKU Draft → Approval → Dispatch → Partial/Full Receipt → Complete + self-approval/location guards). |
| Advanced Retail POS | **Implemented** | `PosBillingPage.tsx`, `SalesHistoryPage.tsx`, `ReturnsExchangesPage.tsx`, `DailyClosingPage.tsx`. |
| Barcode-Based Billing | **Partially Implemented** | `PosBillingPage.tsx` accepts barcode/SKU/QR scan input, but lacks live camera scanner and standard EAN-13/Code128 encoding. |
| Advanced Analytics | **Partially Implemented** | `AnalyticsPage.tsx` & `ReportsPage.tsx` provide charts & 5 report tabs, but use static trend data and toast-only exports. |
| Purchase Management | **Missing** | No Purchase Orders, GRN, or Vendor Bills (only manual Stock Receipt). |
| Supplier / Vendor Management | **Missing** | No Supplier master or payables; `ProductRecord.supplier` is unused in UI. |
| Expense Management | **Missing** | No expense logging, categories, or reimbursement workflow. |
| Incentive & Commission Management | **Missing** | No commission rules, slabs, or payout calculations. |
| WhatsApp Business Integration | **Requires External Integration** | No WhatsApp API or message templates present. |

---

## H. Implementation Priority

### Priority 1 — Essential Client Requirements (Close Core Functional & Reporting Gaps)
1. **Real File Exports & Printable Documents:** Implement actual `window.print()` / PDF / CSV / Excel downloads on `QuotationsPage`, `InvoicesPage` (including itemized lines in Invoice Preview), `CustomerLedgerPage`, `PosBillingPage`, `SalesHistoryPage`, and `ReportsPage`.
2. **Store Sales & Inventory Reports (`ReportsPage.tsx`):** Add **Product-wise / Model-wise / Size-wise Stock & Sales Reports**, Store & Sales Executive filters, and wire the `dateRange` filter across all report tabs.
3. **Admin Dashboard Completeness (`TenantDashboardPage.tsx`):** Surface **Daily POS Sales**, **Target vs Achieved**, **Field Visits**, **Follow-ups & Meetings counts**, and decouple **Low-Stock Alerts** from `Pending Approvals` so Super Admins see both.
4. **Replace Hardcoded `'2026-12-10'` Dates & Wire `CompanySettings`:** Use live dates across Calls, Attendance, Tasks, Invoices, POS, and Daily Closing; read configured document prefixes and quotation discount approval thresholds from `CompanySettings`.
5. **Fix Store Daily Closing & Target Attribution:** Scope `DailyClosingPage` refunds by `storeId` + date; add optional Sales Executive attribution on POS; fix `store` scope filtering and >100% progress display on `SalesTargetsPage`.

### Priority 2 — Important Operational Requirements (Workflow Polish & Consistency)
1. **Link `EmployeesPage` to `EmployeeProfilePage`** (`Open Full Profile` button) and clarify Role Template Data Scope editing in `RolesPermissionsPage`.
2. **Customer & Call Enhancements:** Add secondary contacts & tags editing in `CustomerEditorDrawer`, pass secondary contact phone into `CallLoggerDrawer`, include POS sales & returns in `CustomerProfilePage` Sales History, and add search/filters to `CallsPage`, `AttendancePage`, `VisitsPage`, `QuotationsPage`, `SalesOrdersPage`, `InvoicesPage`, and `PaymentsPage`.
3. **Calendar & Tasks Polish:** Add `Edit Task` / `Edit Event`, wire `cancelReason` into Calendar cancel dialog, allow multi-line selection in `ReturnsExchangesPage`, and add direct `Quote → Invoice` conversion.
4. **Multi-Tenant Industry Neutrality:** Remove hardcoded `"Garment"` / `"Apparel"` labels and garment-only seed data for non-garment tenants (`Beta`, `Gamma`, new onboarding).

### Priority 3 — Improvements & Future-Scope / Stage-2 Features
1. **Dedicated React Native Mobile App (Stage 2):** Implement Android/iOS Sales Executive app with real GPS/Google Maps, native Contacts sync, native Telephony/VoIP, and Push Notifications.
2. **Future-Scope Modules (as contracted):** Purchase Orders & Supplier/Vendor Management, Expense Management, Incentive & Commission Management, Standard EAN-13/Code128 Barcodes + POS Camera Scanner, and WhatsApp Business API integration.
