# Production-Level Sales Targets & Performance Management Audit

**Audit Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Scope:** Strict read-only inspection of `SalesTargetsPage.tsx`, `catalogueTargetsData.ts`, `useAppStore.ts`, `erp.ts`, `TenantDashboardPage.tsx`, `ReportsPage.tsx`, `AnalyticsPage.tsx`, `QuotationsPage.tsx`, `PosBillingPage.tsx`, `permissions.ts`, `users.ts`, and `orgData.ts`. Zero source files were modified.

---

## 1. Current Sales Targets Screen Assessment

The existing [SalesTargetsPage.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/SalesTargetsPage.tsx) (`/sales-targets`) provides:
- **Configurable Achievement Basis Card:** Allows authorized users (`can('sales_targets', 'edit' | 'manage')`) to toggle between `Confirmed Order Value`, `Invoiced Value`, and `Collected Payment Value`, plus a checkbox for `Include accepted quotations in achievement` (unchecked by default).
- **3 Summary KPIs:** `Total Target Value`, `Achieved (Selected Basis)`, and `Remaining to Goal`, plus header badge (`overallPct% Overall`).
- **Two Filter Rows:** Entity filter (`All Targets`, `Employees`, `Direct Reports`, `Stores`) and Period filter (`All Periods`, `Monthly`, `Daily`).
- **Targets Table & History Drawer:** Displays Owner, Period (`Daily` / `Monthly` + `periodLabel`), Target, Achieved, Remaining, Progress bar (with `Quotes: ₹...` caption), and a `Details` button opening a read-only History drawer.
- **`+ Set Target` Modal:** Allows creating a new target (`Target Level`, `Select Owner`, `Period Type`, `Period Label`, `Target Amount`).

### What Is Incomplete, Confusing, or Incorrect
1. **KPI Double-Counting:** `totalTarget` and `totalAchieved` (`SalesTargetsPage.tsx:106-107`) sum **all** filtered rows together—combining `Employee` (`₹12,00,000`), `Direct Reports` (`₹45,00,000`), and `Store` (`₹2,50,000`) into `₹59,50,000`, AND mixing `Daily` with `Monthly` targets.
2. **Stale Breadcrumb:** `SalesTargetsPage.tsx:168` still renders `CRM & Activities > Sales Targets` even though sidebar navigation moved `Sales Targets` to `Sales Management`.
3. **No Edit, Reassign, Delete, or Approval:** Once created, a target cannot be edited, reassigned, or approved (`SalesTargetRecord` has no `status`, `approvedBy`, `effectiveFrom`, `effectiveTo`, or `assignedManagerId`).
4. **No Team Comparison or Performance Breakdown:** No ranking/comparison chart/table for employees or stores, and no drill-down to the underlying orders/invoices/POS bills.

---

## 2. Existing Routes, Components & Data Model Inventory

| Layer | File / Symbol | Purpose |
| --- | --- | --- |
| **Route & Sidebar** | [App.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/App.tsx#L394-L398), [navigation.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/config/navigation.ts#L219) | `/sales-targets` under **Sales Management** (`sales_targets`). |
| **Main Screen** | [SalesTargetsPage.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/SalesTargetsPage.tsx) | Basis configuration, KPIs, entity/period filters, targets table, `+ Set Target` modal, History drawer. |
| **Data Model** | [erp.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/types/erp.ts#L762-L790) | `TargetBasis`, `TenantTargetSettings`, `SalesTargetRecord` (`entityType: 'employee' \| 'direct_reports' \| 'store'`, `periodType: 'Daily' \| 'Monthly'`, `confirmedOrdersValue`, `invoicedValue`, `collectedPaymentsValue`, `quotationsValue`, `history`). |
| **Helper & Seed Data** | [catalogueTargetsData.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/data/catalogueTargetsData.ts#L10-L505) | `DEFAULT_TARGET_SETTINGS`, `INITIAL_TARGET_SETTINGS`, `INITIAL_SALES_TARGETS`, `computeTargetAchieved`. |
| **Store Actions** | [useAppStore.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/store/useAppStore.ts#L3189-L3225) | `updateTargetSettings`, `upsertSalesTarget`; incremented in `confirmSalesOrder` (`L4514`), `createInvoice` (`L4773`), `recordPayment` (`L4895`), and `completePosSale` (`L5061`). |
| **Consumers** | [TenantDashboardPage.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/TenantDashboardPage.tsx#L192-L194), [ReportsPage.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/ReportsPage.tsx#L315-L346) | Live Dashboard target KPIs & Reports `Target Reports` tab. |

---

## 3. Client Requirements Coverage Matrix

### Module 1 — Employee & Sales Team Management (Target Context)
| Requirement | Classification | Evidence & Notes |
| --- | --- | --- |
| Employee-wise performance monitoring | **Implemented and working** | `SalesTargetsPage`, `EmployeeProfilePage`, `TenantDashboardPage`. |
| Separate store and field sales teams | **Implemented and working** | Distinct `store_sales_executive`, `field_sales_executive`, `store_manager`, `field_sales_manager` roles (`orgData.ts`). |
| Manager and employee access levels | **Implemented and working** | `scopeOf('sales_targets')`: `company`, `direct_reports`, `store`, `own`. |
| Sales team assignment and management | **Partially implemented** | `reportingManagerId` exists on employees, but `SalesTargetsPage` does not validate `direct_reports` against `reportingManagerId` during achievement rollups. |
| Department-wise user management | **Missing** | `SalesTargetRecord` has no `department` scope; employees have `roleCategory` rather than department target pools. |
| Employee activity and performance history | **Implemented and working** | `EmployeeProfilePage.tsx` shows calls, visits, orders, and `history` drawer shows target deltas. |

### Module 6 — Sales Target & Performance Management
| No. | Requirement | Classification | Evidence & Notes |
| --- | --- | --- | --- |
| 1 | Daily sales target allocation | **Partially implemented** | `periodType: 'Daily'` exists in `+ Set Target`, but `periodLabel` is free-text and store transaction rollups ignore `periodType`/`periodLabel`. |
| 2 | Monthly sales target allocation | **Implemented and working** | Default `Monthly` target allocation with `2026-12` label works in UI. |
| 3 | Employee-wise targets | **Implemented and working** | `entityType: 'employee'` supported in creation, filtering, and achievement updates. |
| 4 | Store-wise targets | **Partially implemented** | `entityType: 'store'` exists, **but** `SalesTargetsPage:74-76` shows *all* store targets to any `store`-scoped user without matching `user.storeId`, and `completePosSale` only credits store targets (not the cashier/sales rep). |
| 5 | Sales achievement tracking | **Partially implemented** | `confirmSalesOrder`, `createInvoice`, `recordPayment`, and `completePosSale` increment target counters, **but** refunds/returns/cancellations never deduct. |
| 6 | Target versus actual performance | **Implemented and working** | Displayed per row (`Target`, `Achieved`, `Remaining`, `%`) and in `ReportsPage`. |
| 7 | Daily performance reports | **Partially implemented** | `Daily` filter exists in `SalesTargetsPage`, **but** `ReportsPage` `Target Reports` tab has no Daily/Monthly filter, date filter, or CSV export. |
| 8 | Monthly performance reports | **Partially implemented** | `ReportsPage` lists targets, without period filtering or trend comparison. |
| 9 | Target achievement percentage | **Implemented and working** | Computed dynamically (`achieved / targetAmount * 100`). |
| 10 | Sales team performance comparison | **Missing** | No leaderboard, team ranking, or bar comparison across reps/stores. |
| 11 | Performance dashboard | **Partially implemented** | `TenantDashboardPage` shows personal/direct-reports achievement KPIs, but lacks store/employee target comparison widgets. |

### Module 10 — Store Sales Management (Target Connection)
| Requirement | Classification | Evidence & Notes |
| --- | --- | --- |
| Store-wise sales tracking | **Implemented and working** | `completePosSale` (`useAppStore.ts:5061`) updates matching `store` target. |
| Sales executive-wise sales records | **Partially implemented** | B2B orders track `ownerId`, **but** POS sales (`completePosSale`) do not credit the `store_sales_executive` / cashier's employee target. |
| Product-wise sales reports | **Missing** | Neither `SalesTargetsPage` nor `ReportsPage` breaks down sales by product/SKU. |
| Daily sales entries & Daily Closing | **Implemented and working** | `PosBillingPage` & `DailyClosingPage` record daily counter sales. |
| Customer purchase history | **Implemented and working** | `CustomerProfilePage` shows quotations, orders, invoices, and POS purchases. |
| Store-level sales reporting | **Partially implemented** | `SalesHistoryPage` tracks store bills, but `ReportsPage` lacks a dedicated store-level target vs actual breakdown. |

---

## 4–7. Working, Partially Implemented, Missing & Incorrect Calculations

### Working Features
- Configurable achievement basis (`Confirmed Order Value`, `Invoiced Value`, `Collected Payment Value`) with Quotations excluded by default (`SalesTargetsPage.tsx:183-246`).
- Role-scoped viewing (`company`, `direct_reports`, `store`, `own`) and multi-tenant key isolation (`tenantTargets[activeTenantId]`).
- Automatic increment hooks when confirming a Sales Order, posting an Invoice, recording a Payment, or completing a POS Sale.

### Incorrect or Inconsistent Calculations (Critical Bugs Found in Code)
1. **KPI Double-Counting (`SalesTargetsPage.tsx:106-107`):** Summing `Employee` + `Direct Reports` + `Store` + `Daily` + `Monthly` into one `Total Target Value` (`₹59,50,000`) counts `Siddharth Nair`'s `₹12,00,000` twice (once as Employee, once inside `Vikram Deshmukh`'s `₹45,00,000` Direct Reports target) and mixes Daily with Monthly goals.
2. **Unscoped `direct_reports` Credit (`useAppStore.ts:4515, 4774, 4896`):** `t.entityId === order.ownerId || t.entityType === 'direct_reports'` credits **every** `direct_reports` target in the tenant regardless of whether `order.ownerId` actually reports to `t.entityId`.
3. **No Period Matching on Transaction Updates (`useAppStore.ts:4514, 4773, 4895, 5061`):** Confirming an order or POS sale credits **all** targets for that owner/store—whether `Daily` or `Monthly`, and regardless of `periodLabel` (`2026-12` vs `2026-12-10`).
4. **Returns, Refunds & Cancellations Never Deduct:**
   - `recordPayment` (`L4896`) skips `isRefund`, so refunds never reduce `collectedPaymentsValue`.
   - Order cancellation (`cancelSalesOrder`) and POS Returns (`processReturnExchange`) have **zero** target adjustment logic.
5. **Quotation Double-Counting Risk (`catalogueTargetsData.ts:504`):** `settings.includeQuotations ? base + target.quotationsValue : base` adds `quotationsValue` on top of `confirmedOrdersValue` even if the quotation was already converted to an order.

---

## 8. Recommended Production-Level Workflow

1. **Create Target:** Authorized Manager/Admin clicks **Set Target** → chooses **Scope** (`Employee`, `Store`, or `Team/Direct Reports`), **Owner**, **Period** (`Monthly` or `Daily` with date/month picker), **Target Amount**, **Effective Dates**, and **Approving Manager**.
2. **Approval:** Targets created by a Manager enter `Pending Approval` (or auto-approve if created by `Company Super Admin`); only `Approved` targets count in live dashboards.
3. **Daily vs. Monthly Relationship (Recommended):**
   - **Independent Allocation with Optional Auto-Split Helper:** Allow allocating `Daily` targets (primarily for Store POS counters) and `Monthly` targets (for Field/B2B reps and Stores) independently, **or** auto-suggest a daily run-rate (`monthlyTarget / workingDays`).
   - **Strict Rule to Prevent Double-Counting:** Summary KPIs must group by `Period Type` (`Monthly` vs `Daily`) and `Target Level` (`Employee` vs `Team` vs `Store`) separately—never summing `Employee + Direct Reports` or `Daily + Monthly` in one total.
4. **Live Achievement Calculation:** Derive achieved values from actual confirmed orders/invoices/payments/POS sales matching `(tenantId, ownerId/storeId, periodDateRange)` rather than blind += counters, and automatically subtract returns/cancellations/refunds.

---

## 9–10. Achievement Calculation & Attribution Rules

| Basis | Advantages | Consequences |
| --- | --- | --- |
| **Confirmed Sales Order Value** | Immediate sales motivation when deal is closed. | Risk of overstating revenue if orders are later cancelled. |
| **Posted Invoice Value** | Aligns with billed revenue & accounting ledger. | Lags behind order booking until warehouse dispatch/billing. |
| **Collected Payment Value** | Protects cash flow; prevents fake/unpaid bookings. | Sales reps depend on collections/finance follow-through. |

**Mandatory Business Rules:**
- **Excluded by default:** Quotations, Draft/Pending-Approval Orders, and Cancelled Orders **must not** count.
- **Deductions:** Cancelled orders, Credit Notes, POS Returns, and Refunds **must deduct** from achieved values in the relevant period.
- **Attribution Rules:**
  - *Field Sales Executive creates order:* Credits the Executive (`order.ownerId`) and rolls up **only** to their `reportingManagerId`'s `direct_reports` target.
  - *Store Sales Executive completes POS sale:* Credits **both** the Store (`store.id`) target and the Executive's individual target (if they have an Employee target), without double-counting in company totals.
  - *Manager creates order on behalf of rep:* Credits the designated `order.ownerId` (rep), not the creator, unless the manager is the `ownerId`.
  - *Multiple contributors:* Requires explicit primary owner (`100%`) or split percentages (needs client business approval).

---

## 11. Role-Wise Permission Matrix (Current vs. Recommended)

| Role | Current `sales_targets` Grant (`users.ts` / `orgData.ts`) | Recommended Production Permissions |
| --- | --- | --- |
| **Platform Super Admin** | Blocked (`environment === 'platform'`) | Blocked (no tenant sales target access). |
| **Company Super Admin** | `manage` (`company`) | Create, Edit, Assign, Approve, Reassign, View Company, Export. |
| **Company Admin (Op / Restricted)** | `view, create, edit` (`company`) / None | Operational Admin: View/Create/Edit/Export per ceiling; Restricted Admin: None. |
| **Sales Manager** | `view, create, edit` (`direct_reports`) | Create/Edit/Assign/Reassign within `direct_reports`; View Team & Export. |
| **Field Sales Manager** | `view, create, edit` (`direct_reports`) | Create/Edit/Assign within `direct_reports` field team; View Team & Export. |
| **Field Sales Executive** | `view` (`own`) | Read-only own targets & personal achievement. |
| **Store Manager** | `view` (`store`) | View & allocate `Daily`/`Monthly` targets for own `storeId` + store staff; Export store report. |
| **Store Sales Executive** | `view` (`own`) | Read-only own targets & personal POS/quote achievement. |
| **Accounts Manager** | None | Read-only `company` view (useful for `Invoiced` / `Collected` reconciliation). |

---

## 12. Recommended Minimal-Screen Structure

Keep everything inside the existing `/sales-targets` route (`SalesTargetsPage.tsx`) using **clean tabs/drawers**—**no new sidebar items or extra pages**:
1. **Targets & Allocation (Default Tab):** Basis config bar (collapsible/compact), **separate Monthly vs Daily KPI cards** (no Employee+Manager double-counting), filters, Targets table with **`Edit`**, **`Reassign`**, **`Approve`**, and **`Details`** drawer, plus **`+ Set Target`** drawer.
2. **Performance Comparison (Tab 2):** Side-by-side Employee & Store comparison table/bars (`Target`, `Achieved`, `%`, `Gap`, status indicator for underperformers).
3. **Target History (Drawer / Tab 3):** Historical periods (`2026-11`, `2026-10`, etc.) and per-target delta/audit timeline.

---

## 13. Dashboard & Reporting Recommendations

- **`SalesTargetsPage`:** Owns target configuration, allocation, approvals, edit/reassign, and live team/store target-vs-actual comparison.
- **`TenantDashboardPage`:** Shows role-appropriate summary widget (Rep's personal `%` vs Manager's team `%` vs Admin's company `%`—using non-overlapping totals).
- **`ReportsPage` (`/reports?tab=targets`):** Owns formal **Daily** and **Monthly** Target vs Actual reports with **Period Filter**, **Scope Filtering** (currently missing in `ReportsPage.tsx:329`), **Product-wise sales breakdown**, and **CSV/Excel Export**—avoiding duplicate export/report screens inside `SalesTargetsPage`.

---

## 14. Multi-Tenant & Data Integrity Concerns

- **Tenant Isolation:** `tenantTargets[activeTenantId]` and `tenantTargetSettings[activeTenantId]` properly isolate companies.
- **Multi-Store Scoping Bug:** `SalesTargetsPage.tsx:74-76` filters `targetScope === 'store'` with `t.entityType === 'store'`—if a company has 2 stores, Store Manager A sees Store B's targets! Must filter by `user.storeId` / `user.branchId`.
- **Employee Transfers & Auditability:** Changing an employee's `storeId` or `reportingManagerId` should not retroactively rewrite closed historical period targets; store `periodStart`, `periodEnd`, `branchId`, `storeId`, and `managerId` snapshot on each `SalesTargetRecord`.
- **Date Consistency:** Replace hardcoded `'2026-12-10'` / `'Today'` strings with consistent tenant timezone date helpers.

---

## 15. Prioritized Implementation Plan (For Future Approval)

- **P0 (Critical Calculation & Data Integrity Fixes):**
  1. Fix KPI double-counting in `SalesTargetsPage.tsx` (separate `Monthly` vs `Daily` and avoid summing `Employee` + `Direct Reports`).
  2. Fix `useAppStore.ts` target rollups to match `(reportingManagerId, periodType, periodLabel)`, credit POS sales to `store_sales_executive` as well as `store`, and **deduct** on order cancellation, POS returns, and payment refunds.
  3. Fix `store` scope filtering (`SalesTargetsPage.tsx:74-76`) and `ReportsPage.tsx:329` scope filtering.
  4. Update `SalesTargetsPage` breadcrumb from `CRM & Activities` to `Sales Management`.
- **P1 (Production Workflow & Comparison):**
  1. Add `Edit`, `Reassign`, and `Approve` actions + `Effective From/To` & date/month pickers in `SalesTargetsPage.tsx`.
  2. Add **Performance Comparison** tab (Employee & Store ranking, underperformer flags).
  3. Add Daily/Monthly filters & CSV export to `ReportsPage` `Target Reports` tab.
- **P2 (Advanced Analytics & Governance):**
  1. Product-wise sales breakdown in `ReportsPage`, historical period archive, and employee transfer snapshot preservation.

---

## 16. Questions Requiring Client / Business Clarification

1. **Order / Sale Attribution:** When a Manager creates an order on behalf of a Field Rep, or when two reps collaborate on one deal, should 100% credit go to the assigned Account Owner or support split percentages?
2. **Daily vs. Monthly Targets:** Should Daily targets be created independently (e.g. for Store POS counters) or auto-derived from Monthly targets (`Monthly / Working Days`)?
3. **Target Approval:** Does a Sales Manager's target allocation require Company Admin/Super Admin approval before becoming active, or is it active immediately?
4. **Achievement Basis Policy:** For Store POS vs. B2B Field Sales, should both share one company-wide basis (`Confirmed Orders` / `Invoiced` / `Collected`), or should POS always count immediately on settled counter receipt?
5. **Accepted Quotations:** Should the `Include accepted quotations` toggle be permanently disabled for Store/Field reps and restricted strictly to Super Admin?
