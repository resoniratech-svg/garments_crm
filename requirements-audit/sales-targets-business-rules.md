# Sales Targets & Performance Management — Production Business Rules

**Document Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (Multi-Tenant SaaS ERP/CRM)  
**Status:** Proposed Production Business Rules (Analysis Only — Zero Code Modified; Pending Client/Business Sign-Off)

---

## 1. Target Hierarchy

In a multi-tenant ERP with both **Field Sales (B2B)** and **Store Sales (POS)** channels, a single sale legitimately contributes to multiple performance views, **but must never be counted more than once in Company-Wide Totals**.

### Target Levels
1. **Level 1 — Individual Employee Target (`entityType: 'employee'`):**
   - Assigned to a specific `Field Sales Executive`, `Store Sales Executive`, or selling `Manager` (`entityId = employee.id`).
2. **Level 2 — Direct Reports / Team Target (`entityType: 'direct_reports'`):**
   - Assigned to a `Sales Manager` or `Field Sales Manager` (`entityId = manager.id`).
   - Aggregates sales of employees whose `reportingManagerId === manager.id` (plus the manager's own direct sales if configured).
3. **Level 3 — Store Target (`entityType: 'store'`):**
   - Assigned to a physical retail location (`entityId = store.id`).
   - Aggregates all POS counter sales (and store-attributed orders) completed at that store.
4. **Level 4 — Company-Wide Performance (Derived Summary, Not a Separate Sum of Levels):**
   - **Rule:** Company-Wide Target & Achievement must **never** be computed by summing `Employee + Direct Reports + Store` rows together.
   - Instead, Company-Wide Achieved Sales = **Sum of unique qualifying transactions** across the tenant for the selected period, and Company-Wide Target = **Sum of non-overlapping targets at a single selected level** (e.g., all `Monthly` Store + Field Team targets, or all `Monthly` Employee targets).

---

## 2. Target Allocation Rules

1. **Tenant & Ownership Isolation:** Every `SalesTargetRecord` belongs to exactly one `tenantId`, and captures a snapshot of `branchId`, `storeId` (for store/store-staff), and `managerId` (`reportingManagerId` at allocation time) so subsequent employee transfers do not corrupt historical periods.
2. **Target Scope & Period:**
   - **Period Types:** `Monthly` (`YYYY-MM`, e.g. `2026-12`) and `Daily` (`YYYY-MM-DD`, e.g. `2026-12-10`).
   - **Uniqueness:** At most one active `Approved` target per `(tenantId, entityType, entityId, periodType, periodLabel)`.
3. **Target Lifecycle States (Recommended):**
   - `Draft` → `Pending Approval` → `Approved` → `Closed` (or `Rejected`).
   - Only `Approved` targets appear in active performance dashboards.
4. **Reassignment & Adjustments:** Changing a target amount or owner creates an immutable entry in `auditHistory` (`previousAmount`, `newAmount`, `previousOwner`, `reason`, `updatedBy`, `timestamp`).

---

## 3. Sales Attribution Rules

Sales are **never** credited to unrelated managers, branches, or stores.

| Scenario | Primary Attribution | Rollup Attribution |
| --- | --- | --- |
| **Field Sales Executive B2B Order** | `order.ownerId` (Field Sales Executive) | Rolls up **only** to the manager where `employee.reportingManagerId === managerTarget.entityId`. |
| **Store Sales Executive POS Sale** | `posSale.cashierId` / `salesExecutiveId` (Store Sales Executive's Employee target, if allocated) | Also rolls up to `posSale.storeId` (`Store` target) and `Store Manager`'s store view. |
| **Manager-Created Order (Own Deal)** | `order.ownerId` (the Manager, when `ownerId === manager.id`) | Included in Manager's own performance (and `direct_reports` team total only if team target includes manager personal quota). |
| **Manager Creates Order on Behalf of Rep** | `order.ownerId` (the assigned Account/Sales Rep, **not** the creator) | Rolls up to the rep's `reportingManagerId` (`direct_reports`). |
| **Multiple Employees Contribute to a Sale** | **Recommended Default:** `100%` to `order.ownerId` (Primary Deal Owner). | Optional future enhancement: explicit split percentages summing to `100%` (e.g., `60% / 40%`) — *requires client confirmation*. |
| **Store-Linked B2B/POS Sale** | Attributed to `store.id` only when `storeId` is present on the transaction. | Never attributed to another store or unrelated warehouse. |

---

## 4. Achievement Calculation Formulas

All calculations filter strictly by `tenantId`, `periodDateRange`, and `entityId`/`reportingManagerId`/`storeId`. **Quotations**, **Draft Orders**, and **Pending-Approval Orders** are **excluded by default**.

### Basis 1: Confirmed Sales Order Value (`confirmed_orders`)
$$\text{Achieved}_{\text{Orders}} = \sum \text{Confirmed/Dispatched/Completed Order Grand Totals} - \sum \text{Cancelled Orders} - \sum \text{Approved Return Value}$$

### Basis 2: Posted Invoice Value (`invoiced_value`)
$$\text{Achieved}_{\text{Invoiced}} = \sum \text{Posted Invoice Grand Totals} - \sum \text{Voided Invoices} - \sum \text{Issued Credit Notes / Return Adjustments}$$

### Basis 3: Collected Payment Value (`collected_payments`)
$$\text{Achieved}_{\text{Collected}} = \sum \text{Settled Customer Payments Received} - \sum \text{Cash/Bank/UPI Refunds \& Reversals}$$

### Common KPI Formulas (Per Row / Single-Level Rollup)
$$\text{Remaining to Goal} = \max\left(0,\; \text{Target Amount} - \text{Achieved Value}\right)$$
$$\text{Achievement \%} = \begin{cases} \left\lfloor \dfrac{\text{Achieved Value}}{\text{Target Amount}} \times 100 \right\rceil, & \text{if Target Amount} > 0 \\ 0\%, & \text{otherwise} \end{cases}$$

---

## 5. Returns, Cancellations & Refund Treatment

Deduction logic **differs by achievement basis** so that transactions are neither overstated nor double-deducted:

| Event | Confirmed Order Value | Posted Invoice Value | Collected Payment Value |
| --- | --- | --- | --- |
| **Quotation Created / Accepted** | Ignored (`0`) *(unless optional override enabled, excluding converted quotes)* | Ignored (`0`) | Ignored (`0`) |
| **Draft / Pending-Approval Order** | Ignored (`0`) | Ignored (`0`) | Ignored (`0`) |
| **Order Cancelled** | **Deduct** full order value (if previously confirmed in period) | No effect if never invoiced; **Void/Credit** if invoiced | No effect unless advance was refunded |
| **POS Return / Sales Return** | **Deduct** net returned item value | **Deduct** via Credit Note / Return Adjustment | **Deduct only if cash/bank/UPI refunded**; if **Store Credit** is issued, do not deduct cash collection until redeemed/refunded |
| **Partial Payment** | Full confirmed order already counted | Full posted invoice already counted | Count **only** the actual partial amount collected in the period |
| **Refund / Payment Reversal** | Deduct only if tied to an order cancellation/return | Deduct only if tied to a credit note | **Deduct** full refunded/reversed payment amount |

---

## 6. Daily and Monthly Target Rules

1. **Allocation Model (Recommended):**
   - **Independent Allocation:** `Daily` targets (primarily for Store POS counters and daily floor quotas) and `Monthly` targets (for Field Reps, Managers, and Stores) are stored and tracked independently.
   - **Optional Helper:** When creating Daily targets for a month, UI may suggest `Monthly Target ÷ Working Days`, without forcing a rigid lock.
2. **Zero Double-Counting Across Periods:**
   - A transaction dated `2026-12-10` counts **once** in the `Daily (2026-12-10)` view and **once** in the `Monthly (2026-12)` view.
   - **Strict UI Rule:** `Daily` and `Monthly` targets must **never** be summed together in a single `Total Target Value` KPI card. `SalesTargetsPage` must display **Monthly** KPIs and **Daily** KPIs separately (or scope KPIs to the active Period filter).

---

## 7. Employee, Manager and Store Aggregation

To prevent double-counting in `SalesTargetsPage`, `TenantDashboardPage`, and `ReportsPage`:
- **Never sum `Employee + Direct Reports + Store` together.**
- **When viewing `All Targets`:** Show KPIs broken down cleanly by **Employee Targets Total**, **Direct Reports Team Total**, and **Store Targets Total**—or compute **Company Net Achieved** directly from unique transactions (`Confirmed Orders + POS Sales` without double-counting B2B orders linked to a store).
- **Reporting-Line Enforcement:** A manager's `direct_reports` target sums **only** transactions where `owner.reportingManagerId === manager.id` (never unrelated teams).

---

## 8. Role-Wise Permissions (Recommended Production Matrix)

| Role | Create | Edit | Approve | Reassign | View Scope | Export |
| --- | :---: | :---: | :---: | :---: | --- | :---: |
| **Platform Super Admin** | — | — | — | — | Blocked (`platform` boundary) | — |
| **Company Super Admin** | ✓ | ✓ | ✓ | ✓ | Entire Company | ✓ |
| **Company Admin (Operational)** | ✓ *(ceiling)* | ✓ *(ceiling)* | ✓ *(if delegated)* | ✓ *(ceiling)* | Company / Branch per ceiling | ✓ |
| **Company Admin (Restricted)** | — | — | — | — | Blocked | — |
| **Sales Manager** | ✓ *(team)* | ✓ *(team)* | — *(submitted to Admin)* | ✓ *(team)* | Direct Reports + Own | ✓ |
| **Field Sales Manager** | ✓ *(team)* | ✓ *(team)* | — *(submitted to Admin)* | ✓ *(team)* | Direct Reports + Own | ✓ |
| **Field Sales Executive** | — | — | — | — | Own Targets Only | — |
| **Store Manager** | ✓ *(own store)* | ✓ *(own store)* | — | ✓ *(own store staff)* | Own `storeId` + Store Staff Only | ✓ |
| **Store Sales Executive** | — | — | — | — | Own Targets Only | — |
| **Accounts Manager** | — | — | — | — | Company (Read-Only for reconciliation) | ✓ |

---

## 9. Worked Examples (Realistic Transaction Values)

### Example A: Field Rep Sale Rolling Up Without Company Double-Counting
- **Setup:** `Siddharth Nair` (Field Sales Executive, reports to `Vikram Deshmukh`) has a Monthly Target of `₹12,00,000`. `Vikram Deshmukh` (Sales Manager) has a Direct Reports Monthly Target of `₹45,00,000`.
- **Transaction:** Siddharth confirms B2B Sales Order `SO-101` for `₹2,00,000`.
  - **Siddharth's Employee View:** Achieved increases by `+₹2,00,000`.
  - **Vikram's Direct Reports View:** Achieved increases by `+₹2,00,000` (because Siddharth's `reportingManagerId === Vikram.id`). Another Sales Manager (`Manager B`) gets **`₹0`**.
  - **Company-Wide Sales Total:** Increases by **`+₹2,00,000`** (counted **once**, not `₹4,00,000`).

### Example B: Store POS Sale (Store + Store Executive)
- **Setup:** `Indiranagar Flagship Counter` (`store-1`) has a Daily Target of `₹2,50,000` (`2026-12-10`) and Monthly Target of `₹50,00,000` (`2026-12`). Store Sales Executive `Kiran` has a Monthly Target of `₹6,00,000`.
- **Transaction:** Kiran completes a POS sale of `₹50,000` on `2026-12-10`.
  - **Indiranagar Daily (`2026-12-10`):** `+₹50,000`.
  - **Indiranagar Monthly (`2026-12`):** `+₹50,000`.
  - **Kiran's Employee Monthly (`2026-12`):** `+₹50,000`.
  - **Company-Wide Monthly Total:** **`+₹50,000`** (counted once).

### Example C: Partial Payment + Return / Credit Note Across All 3 Bases
- **Transactions for Rep `Siddharth` in `2026-12`:**
  1. Confirmed Order `SO-201`: `₹2,00,000` → Invoiced `INV-201` for `₹2,00,000` → Customer pays **`₹1,20,000`** partial payment (`₹80,000` still pending).
  2. Customer returns goods worth **`₹30,000`** → Credit Note `CN-01` (`₹30,000`) issued and `₹30,000` cash refunded.
- **Resulting Achieved Value by Basis:**
  - **Confirmed Order Value:** `₹2,00,000 - ₹30,000 = ₹1,70,000`
  - **Posted Invoice Value:** `₹2,00,000 - ₹30,000 (Credit Note) = ₹1,70,000`
  - **Collected Payment Value:** `₹1,20,000 - ₹30,000 (Cash Refund) = ₹90,000`

---

## 10. Decisions Requiring Client Confirmation

| # | Business Decision | Recommended Option | Needs Client Approval |
| :---: | --- | --- | --- |
| **1** | **Manager's Direct Reports Target Inclusion** | Include **only** direct reports' sales (separate from Manager's own personal deals unless Manager has no separate personal target). | **Yes** |
| **2** | **Multi-Employee Deal Attribution** | Credit `100%` to primary `order.ownerId` for Phase 1; defer split-commission percentages (`60/40`) to Phase 2. | **Yes** |
| **3** | **Daily vs. Monthly Allocation** | Independent allocation (Store POS Daily + Rep/Store Monthly), with optional auto-suggest `Monthly ÷ Working Days`. | **Yes** |
| **4** | **Target Approval Requirement** | Manager-created targets require `Company Super Admin` / `Company Admin` approval before activating. | **Yes** |
| **5** | **Store POS vs. B2B Achievement Basis** | Allow Store POS settled bills to count immediately under all bases (since POS is paid at counter), while B2B follows the configured basis (`Confirmed Orders` / `Invoiced` / `Collected`). | **Yes** |
| **6** | **Accepted Quotations Toggle** | Disable `Include accepted quotations` by default and restrict changing it to `Company Super Admin` only. | **Yes** |

---

## 11. Final Decision Review (Edge Cases & Policy Sign-Off)

### 1. Return Approval & Exact Deduction Point
- **Recommended Rule:** Deduct achievement **only when a return is Approved / Completed** (not when `Requested` or `Draft`). Under `Confirmed Order Value` and `Posted Invoice Value`, deduct upon Return Approval / Credit Note posting; under `Collected Payment Value`, deduct only when an actual refund is settled.
- **Example:** A customer requests a `₹15,000` return on Dec 10, which the Store Manager approves on Dec 11. Achieved sales remain unchanged on Dec 10 and decrease by `₹15,000` on Dec 11.
- **Performance Impact:** Employee, Manager, Store, and Company-wide achieved values all decrease by `-₹15,000` once approved (zero premature deductions for rejected returns).
- **Client Approval Needed:** Confirm whether return deductions should apply to the **approval date's period** (recommended) or retroactively to the **original sale date's period**.

### 2. Store-Credit Returns vs. Cash / Bank / UPI Refunds
- **Recommended Rule:**
  - **Cash / Bank / UPI Refund:** Deduct from all three bases (`Confirmed Orders`, `Posted Invoices`, `Collected Payments`).
  - **Store Credit / Exchange:** Deduct returned net value from `Confirmed Orders` and `Posted Invoices` (unless immediately swapped in an even exchange), **but do NOT deduct from `Collected Payments`** (cash remains with the company). When the customer later redeems that Store Credit, count **only any extra cash/UPI paid** so the original payment is never counted twice.
- **Example:** Customer returns a `₹4,000` jacket for Store Credit and later buys a `₹5,500` blazer using `₹4,000` credit + `₹1,500` UPI. Under `Collected Payments`, Dec 10 keeps `₹4,000` and the later sale adds `+₹1,500` (total `₹5,500`).
- **Performance Impact:** Prevents double-counting revenue in Store/Employee/Company cash collection totals while keeping gross vs. net order reporting accurate.
- **Client Approval Needed:** Confirm that Store Credit redemptions should only credit **incremental cash/card/UPI** toward `Collected Payments` (recommended).

### 3. Employee Transfers Between Stores or Reporting Managers
- **Recommended Rule:** Store `storeId`, `branchId`, and `reportingManagerId` **snapshots** on every transaction (`SalesOrder`, `PosSale`) and `SalesTargetRecord`. Historical periods remain attributed to the **original** store and manager; only **new** transactions after the transfer date roll up to the new store/manager.
- **Example:** `Siddharth Nair` transfers from Manager A to Manager B on Dec 16. His `₹5,00,000` sales from Dec 1–15 stay in Manager A's rollup; sales from Dec 16–31 roll up to Manager B.
- **Performance Impact:** Employee retains full personal history; Manager A, Manager B, and Store totals stay historically accurate; Company-wide total is unaffected.
- **Client Approval Needed:** Confirm snapshot-based historical preservation (recommended) vs. moving an employee's entire current month to the new manager.

### 4. Shared Sales Involving Multiple Employees
- **Recommended Rule:** **Phase 1 Default:** `100%` attribution to the single designated primary owner (`order.ownerId` / `posSale.cashierId`). **Phase 2 Optional:** Explicit split percentages summing to `100%` (e.g., `60% / 40%`), never `100% + 100%`.
- **Example:** Rep A and Rep B co-close a `₹1,00,000` order. In Phase 1, primary owner Rep A receives `₹1,00,000` (`₹0` to Rep B). With Phase 2 split (`60/40`), Rep A gets `₹60,000` and Rep B gets `₹40,000`.
- **Performance Impact:** Ensures Employee sum, Manager rollups, and Company-wide totals always equal `₹1,00,000` (never `₹2,00,000`).
- **Client Approval Needed:** Confirm `100%` primary-owner attribution for Phase 1.

### 5. Target Revisions, Effective Dates & Historical Preservation
- **Recommended Rule:** Every target stores `effectiveFrom`, `effectiveTo`, `status` (`Draft` → `Pending Approval` → `Approved` → `Closed`), and an immutable `auditHistory` (`previousAmount`, `newAmount`, `reason`, `updatedBy`, `timestamp`). Closed period targets are read-only; mid-period revisions update the active amount forward while preserving prior values in `auditHistory`.
- **Example:** Admin revises `Siddharth`'s Dec target from `₹10,00,000` to `₹12,00,000` on Dec 15 due to territory expansion; `auditHistory` logs `10,00,000 → 12,00,000` with reason and timestamp.
- **Performance Impact:** Keeps Employee/Manager/Store target changes transparent and auditable across periods without altering closed month results.
- **Client Approval Needed:** Confirm whether Manager-initiated target revisions require `Company Super Admin` / `Company Admin` re-approval.

### 6. Company Timezone & Transaction Milestone Date
- **Recommended Rule:** Normalize all transaction timestamps to the **tenant's configured timezone** (`tenant.timezone`, e.g., `Asia/Kolkata`) and attribute achievement to the **milestone date** of the active basis:
  - `confirmed_orders` → Order Confirmation Date
  - `invoiced_value` → Invoice Issue Date
  - `collected_payments` → Payment Settlement Date (and POS Sale Date for counter sales)
- **Example:** A quote created on Nov 30 is confirmed as an order on Dec 1 at `23:45 IST` (in `Asia/Kolkata`). It counts toward **Dec 1 Daily** and **December (`2026-12`) Monthly** targets, not November.
- **Performance Impact:** Prevents late-night UTC boundary mismatches across Employee, Manager, Store, and Company-wide daily/monthly reports.
- **Client Approval Needed:** Confirm basis-milestone date attribution (`Confirmation Date` / `Invoice Date` / `Settlement Date`) in `tenant.timezone`.

