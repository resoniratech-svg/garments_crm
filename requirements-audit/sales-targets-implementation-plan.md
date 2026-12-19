# Sales Targets & Performance Management — Implementation Plan

**Document Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Scope:** Implementation plan only (Zero source files modified). Based on the approved business rules in [sales-targets-business-rules.md](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/requirements-audit/sales-targets-business-rules.md).

---

## 1. Affected Files, Types, Store Functions & Permissions

| Area | File | Specific Symbols / Sections Affected |
| --- | --- | --- |
| **Data Models** | `src/types/erp.ts` | `SalesTargetRecord` (L769), `SalesOrderRecord` (L1038), `InvoiceRecord`, `PaymentRecord`, `PosSaleRecord` (L1149), `ReturnExchangeRecord` (L1178). Add `reportingManagerId` / `storeId` snapshots, `effectiveFrom`, `effectiveTo`, `status`, `approvedBy`, `approvedAt`, `createdById`, `auditHistory`, and `netCashPaid` / `storeCreditRedeemed` on POS sales. |
| **Date / Timezone Helper** | `src/utils/date.ts` *(new small utility)* or `src/data/crmOpsData.ts` | Tenant-timezone date helper (`getTenantTodayDate(tenant.timezone)` and `getPeriodLabels(isoDate)` returning `{ daily: 'YYYY-MM-DD', monthly: 'YYYY-MM' }`). |
| **Target Calculation Helper** | `src/data/catalogueTargetsData.ts` | `computeTargetAchieved` (L495), `INITIAL_SALES_TARGETS` (L21). Add `applyTargetDelta` / `computeNonOverlappingSummary` helpers. |
| **State & Transaction Rollups** | `src/store/useAppStore.ts` | `upsertSalesTarget` (L3206), `approveSalesTarget` *(new)*, `confirmSalesOrder` (L4514), `cancelSalesOrder`, `createInvoice` (L4773), `recordPayment` (L4895), `completePosSale` (L5061), `approveReturnResolution`, plus `merge()` hydration migration (L5755). |
| **Sales Targets UI** | `src/pages/tenant/SalesTargetsPage.tsx` | Breadcrumb (`Sales Management`), non-overlapping KPI summary, `Edit` / `Reassign` / `Approve` drawers, `effectiveFrom`/`effectiveTo` & period pickers, **Performance Comparison** view tab/section, `storeId` scoping fix (L74-76). |
| **Reports & Dashboard** | `src/pages/tenant/ReportsPage.tsx`, `src/pages/tenant/TenantDashboardPage.tsx` | `ReportsPage.tsx:315-346` (add `targetScope` filtering, Daily/Monthly filter, CSV export); `TenantDashboardPage.tsx:192-194` (filter by `status === 'Approved'` and active period). |
| **Permissions** | `src/services/permissions.ts`, `src/data/users.ts`, `src/data/orgData.ts` | Existing `sales_targets` grants (`view`, `create`, `edit`, `approve`, `manage`, `export`); add `approve` for `company_super_admin` / operational `company_admin` where appropriate; keep `Sales Manager` / `Field Sales Manager` / `Store Manager` `create`/`edit` submitting for Admin approval. |

---

## 2. Mapping Approved Business Rules to Implementation

| # | Approved Business Rule | Concrete Code Implementation |
| --- | --- | --- |
| **1** | **Returns & Cancellations Deduction (Approval-Date Period)** | • `cancelSalesOrder`: deduct `order.grandTotal` from `confirmedOrdersValue` for targets matching `(ownerId / reportingManagerId, approvalDate period)`.<br>• `approveReturnResolution`: on return approval/completion (`approvedDate` in `tenant.timezone`), deduct `return.refundAmount` from `confirmedOrdersValue` and `invoicedValue` on the **approval-date period** (`approvedDate`).<br>• `recordPayment(..., isRefund: true)`: deduct `amount` from `collectedPaymentsValue` only when an actual cash/bank/UPI refund settles. |
| **2** | **Store Credit vs. Cash Refunds (Incremental Cash Only)** | • In `approveReturnResolution`: if `resolution === 'Store Credit'`, deduct from `confirmedOrdersValue`/`invoicedValue` (net return) **without** deducting `collectedPaymentsValue`.<br>• In `completePosSale`: compute `cashCollected = Math.max(0, grandTotal - storeCreditApplied)`; credit `collectedPaymentsValue` only with `cashCollected` (while `confirmedOrdersValue`/`invoicedValue` count `netPayable` or `grandTotal` minus credit applied). |
| **3** | **Employee Transfers (Snapshot Attribution)** | • Stamp `reportingManagerId` and `storeId` on `SalesOrderRecord`, `InvoiceRecord`, `PosSaleRecord`, and `SalesTargetRecord` at creation.<br>• Target rollups match `order.reportingManagerId` (or `emp.reportingManagerId` snapshot) instead of looping all `direct_reports` targets. Post-transfer transactions automatically carry the new `storeId`/`reportingManagerId`. |
| **4** | **Shared Sales (100% Primary Owner in Phase 1)** | • Credit `100%` of B2B order/invoice/payment to `order.ownerId` and `100%` of POS sale to `posSale.cashierId` (plus `posSale.storeId`). Explicit percentage splits deferred to Phase 2. |
| **5** | **Target Revisions, Effective Dates & Admin Approval** | • Add `status: 'Draft' \| 'Pending Approval' \| 'Approved' \| 'Rejected' \| 'Closed'`, `effectiveFrom`, `effectiveTo`, and `auditHistory` (`previousAmount`, `newAmount`, `previousOwner`, `reason`, `updatedBy`, `timestamp`).<br>• Revisions by Managers set `status: 'Pending Approval'`; Company Admin / Super Admin (`can('sales_targets', 'approve')`) approves. Closed periods (`effectiveTo < tenantToday`) are read-only. |
| **6** | **Company Timezone & Milestone Date** | • Format milestone dates (`order.confirmedAt`, `invoice.issueDate`, `payment.date`, `posSale.date`) using `Intl.DateTimeFormat('en-CA', { timeZone: tenant.timezone })` (`YYYY-MM-DD` and `YYYY-MM`). Match transaction milestone date against `target.periodType` + `target.periodLabel`. |

---

## 3. Double-Counting Prevention Architecture

To guarantee **zero double-counting** across `Employee`, `Direct Reports`, `Store`, `Daily`, and `Monthly` views:

1. **At Transaction Rollup Time (`useAppStore.ts`):**
   - A single helper `applyTargetTransactionDelta({ tid, ownerId, reportingManagerId, storeId, milestoneDate, deltas, note })` updates:
     - Matching `employee` target (`t.entityId === ownerId`) **for that matching period** (`Daily === YYYY-MM-DD` or `Monthly === YYYY-MM`).
     - Matching `direct_reports` target (`t.entityId === reportingManagerId`) **for that matching period** (never unrelated managers!).
     - Matching `store` target (`t.entityId === storeId`) **for that matching period**.
   - Only `status === 'Approved'` (or legacy unstatused) targets are updated.
2. **At Summary KPI Time (`SalesTargetsPage.tsx` & `TenantDashboardPage.tsx`):**
   - **Never sum `Employee + Direct Reports + Store` or `Daily + Monthly` in one KPI card.**
   - Split KPI display cleanly by active scope/period:
     - **Period Separation:** KPI cards compute totals for the **selected Period** (`Monthly` by default when `All Periods` is chosen, with a separate `Daily` summary pill or toggle—never adding Daily + Monthly together).
     - **Hierarchy Separation:** When `entityFilter === 'all'`, Company-Wide KPIs sum **only non-overlapping leaf targets** (e.g., `Store` targets + `Employee` targets not already rolled up under a `Direct Reports` target, or display **Employee Total**, **Team Rollup Total**, and **Store Total** side-by-side) and compute **Company Net Achieved** from unique qualifying transactions (`Orders + POS`).

---

## 4. Phased Implementation Plan

### Phase 1 — Data Model, Timezone Helper & Accurate Store Rollups (`erp.ts`, `catalogueTargetsData.ts`, `useAppStore.ts`)
- **Scope:** Types, snapshot fields, `applyTargetTransactionDelta`, period/timezone matching, returns/cancellations/refunds deductions, Store Credit incremental cash rule, and `merge()` migration for seeded `INITIAL_SALES_TARGETS` (`status: 'Approved'`).
- **Acceptance Criteria:**
  - Confirming a B2B order for Rep A updates Rep A (`Employee`) and Rep A's manager (`Direct Reports`), **not** Manager B.
  - Completing a POS sale with `₹1,000` Store Credit + `₹500` UPI credits `₹500` to `collectedPaymentsValue`.
  - Cancelling an order or approving a cash return deducts from the approval-date period's target.
  - A transaction on `2026-12-10` updates `Daily (2026-12-10)` once and `Monthly (2026-12)` once.

### Phase 2 — Target Lifecycle, Approvals, Revisions & Double-Counting-Safe KPIs (`SalesTargetsPage.tsx`)
- **Scope:**
  - Fix breadcrumb (`Sales Management`), `store` scope filtering (`user.storeId`), and non-overlapping KPI cards (separate `Monthly` vs `Daily` and non-overlapping hierarchy totals).
  - Update `+ Set Target` drawer with `effectiveFrom`/`effectiveTo`, structured Month/Date pickers, and role-scoped owner selection.
  - Add **`Edit`**, **`Reassign`**, and **`Approve / Reject`** drawers/actions, locking closed periods (`effectiveTo < tenantToday`) and requiring Admin approval for Manager revisions.
  - Enhance History drawer to display full `auditHistory` (`previousAmount`, `newAmount`, `reason`, `updatedBy`, `timestamp`).
- **Acceptance Criteria:**
  - Company-wide KPI never double-counts `Siddharth Nair` (`₹12L`) + `Vikram Deshmukh Direct Reports` (`₹45L`) + `Daily` (`₹2.5L`).
  - Manager creating/editing a target saves it as `Pending Approval`; Company Super Admin/Admin approves it to `Approved`.
  - Store Manager sees only their assigned `storeId` target and store staff targets.

### Phase 3 — Team/Store Comparison View & Reports/Dashboard Alignment (`SalesTargetsPage.tsx`, `ReportsPage.tsx`, `TenantDashboardPage.tsx`)
- **Scope:**
  - Add a lightweight **Performance Comparison** tab inside `SalesTargetsPage.tsx` (ranking Employees and Stores side-by-side with `%` progress and underperformer indicators—no new sidebar routes).
  - Update `ReportsPage.tsx:315-346` (`Target Reports` tab) with `targetScope` filtering, `Daily`/`Monthly` period filter, and CSV export.
  - Update `TenantDashboardPage.tsx` to read only `status === 'Approved'` targets for the active `Monthly` period.
- **Acceptance Criteria:**
  - `ReportsPage` respects `own`, `direct_reports`, `store`, and `company` scopes and exports accurate Daily/Monthly target vs. actual CSVs.

### Phase 4 — Browser E2E Verification & Audit Update
- **Scope:** `npm run build` (`tsc -b && vite build`) + browser verification across Company Super Admin, Sales Manager, Store Manager, Field Sales Executive, and Store Sales Executive.

---

## 5. Risks, Compatibility & Regressions

1. **Existing `localStorage` Seed Data Compatibility:** Existing `INITIAL_SALES_TARGETS` records in `localStorage` lack `status`, `effectiveFrom`, `effectiveTo`, `storeId`, and `auditHistory`. **Mitigation:** Add backward-compatible defaults in `useAppStore.ts` `merge()` (defaulting legacy targets to `status: 'Approved'` and `effectiveTo` from `periodLabel`).
2. **Test Data Date (`2026-12-10`):** Prototype seed data uses `CRM_TODAY_DATE = '2026-12-10'`. **Mitigation:** Use `tenant.timezone` formatter for live transactions while allowing `2026-12` / `2026-12-10` seed targets to remain testable without breaking existing demo flows.
3. **Regression Guard on POS & Order Flows:** Order confirmation, invoice posting, payment recording, and POS checkout must never throw if an employee or store has no target configured for the period (graceful no-op).

---

## 6. Phase 1 vs. Optional Future Enhancements

- **In Scope (Phase 1–3 above):** Snapshot-based attribution (`100%` primary owner), basis-specific deductions (cancels/returns/refunds), Store Credit incremental cash rule, Daily/Monthly separation, non-overlapping Company KPIs, Manager→Admin target approval, Edit/Reassign/Audit History, Store/Employee comparison tab, and scoped `ReportsPage` target export.
- **Deferred (Future Enhancements):** Multi-employee split percentages (`60% / 40%`), automated prorated daily target generation from monthly quotas, product/SKU-level target quotas, and commission/incentive payout calculations.
