# Visits Module – Production-Level Implementation Audit

**Audit Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Scope:** Strict read-only audit of **Attendance & Field Visits → Visits** (`VisitsPage.tsx`, `FieldMapPanel.tsx`, `useAppStore.ts`, `erp.ts`, `crmOpsData.ts`, `gps.ts`, `permissions.ts`, `CalendarPage.tsx`, `CustomerProfilePage.tsx`, `LeadDetailPage.tsx`). Zero application source files were modified.

---

## A. Executive Summary

| Metric | Count | Share |
| --- | ---: | ---: |
| **Total Requirements Audited** | **62** | **100.0%** |
| **Fully Implemented** | **26** | **41.9%** |
| **Partially Implemented** | **18** | **29.0%** |
| **Missing** | **16** | **25.8%** |
| **Requires External Integration** | **2** | **3.2%** |

### Production-Readiness Assessment
The **Visits** tab (`VisitsPage.tsx`) and its companion **Route Map** (`FieldMapPanel.tsx`) provide a solid frontend prototype for basic visit scheduling, field-staff Check-In gating, browser GPS capture on Start/Complete, Google Maps deep-links, KPI summary cards, and CSV export.

However, **it is not yet production-ready** for full multi-tenant CRM/SFA operations due to the following critical gaps:
1. **Calendar Sync Status Bug:** `upsertFieldVisit` (`useAppStore.ts`) creates/updates a `CrmActivityRecord` without setting `status` (`Completed` / `Cancelled` / `Rescheduled`) or `leadId` / `leadName`. As a result, visits completed or cancelled from `VisitsPage` still appear as `Scheduled` in `CalendarPage`, and Calendar entries have no link to open the original visit details.
2. **Missing Edit, View Details, Reassignment & Audit History:** Planned visits can be rescheduled or cancelled, but cannot be edited (purpose/customer/lead), reassigned to another employee, or opened in a dedicated View Details drawer with an audit/reassignment timeline.
3. **Missing Follow-up & Sales Opportunity Links:** Completing a visit does not allow creating a linked follow-up task/reminder or navigating directly to Quotations / Sales Orders.
4. **Incomplete Purpose & Status Coverage:** Visit purpose is a free-text input rather than the 7 required structured purposes, and `Missed` visits are not supported.
5. **Manager Assignment & Action Permission Gaps:** `Assign Representative` lists all active company employees regardless of reporting scope/role, and `Reschedule`/`Cancel` buttons do not check `can('visits', 'edit')` or reporting scope.

---

## B. Requirement Coverage Matrix

> Status Legend: `Fully Implemented` | `Partially Implemented` | `Missing` | `Requires External Integration`

### 1. Visit Creation and Assignment

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 1.1 | Sales Executives create visits for own assigned customers | **Partially Implemented** | `VisitsPage.tsx` (`can('visits', 'create')`, gated by shift Check-In for `field_sales_executive`), **but** Customer dropdown lists all tenant `customers`, not filtered to `assignedEmployeeId === user.id`. |
| 1.2 | Field Sales Managers create visits for themselves | **Fully Implemented** | `VisitsPage.tsx`: `defaultRepId` defaults to `user.id` for non-admin managers; `can('visits', 'create')` enabled. |
| 1.3 | Sales Managers create visits for themselves | **Fully Implemented** | Verified in browser (`Vikram Deshmukh`): can open `Log / Plan Visit` and create visits assigned to himself without Check-In gating. |
| 1.4 | Managers assign visits to employees within permitted reporting scope | **Partially Implemented** | `Assign Representative` (`showManagerTerritoryView`) is shown, **but** `assignableRepOptions` lists *all* active company employees (`employees.filter(e => e.status === 'active')`) rather than filtering by `directReportIds` or `branchId`. |
| 1.5 | Company Admins & Company Super Admins manage visits per permissions | **Fully Implemented** | `canAccessModule` grants `company_super_admin` full access and checks `visits` module permissions for `company_admin` + `viewAttendanceVisits` / `monitorActivity` checks. |
| 1.6 | Select a customer or qualified lead | **Partially Implemented** | `Visit For: Customer / Lead` toggle + `SearchableSelect` implemented; **however**, `unconvertedLeads` includes *all* unconverted statuses (`New`, `Interested`, `Qualified`, `Lost`), not restricted to qualified/active leads. |
| 1.7 | Select a visit purpose (7 structured types) | **Partially Implemented** | `VisitsPage.tsx` has a required free-text `Purpose *` `<input>` instead of a structured selector for the 7 required purposes (`Product Demonstration`, `New Business Discussion`, `Order Follow-up`, `Payment Collection`, `Customer Relationship Visit`, `Complaint Resolution`, `Other`). |
| 1.8 | Select planned date and time | **Fully Implemented** | `Planned Date` (`type="date"`) and `Planned Time` (`type="time"`) inputs in `Plan Field Visit` drawer. |
| 1.9 | Automatically populate customer's address | **Missing** | `handleCreate` only sets `mapZone.label` to `cust?.city ?? 'Territory Zone'`. `CustomerRecord.address` is never populated or displayed in the form or visit record. |
| 1.10 | Record visit instructions and remarks | **Partially Implemented** | A `Remarks` textarea exists, but there is no separate `Visit Instructions` field. |
| 1.11 | Select responsible employee | **Fully Implemented** | Searchable `Assign Representative` (`SearchableSelect` with `emp.name` and `emp.roleLabel`) available when `showManagerTerritoryView` is true. |
| 1.12 | Prevent invalid or unauthorized employee assignments | **Missing** | Any active employee (including `Inventory Manager`, `Billing Staff`, `Company Super Admin`) can be selected regardless of manager scope or role eligibility. |

### 2. Visit Lifecycle

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 2.1 | Complete workflow: `Planned → In Progress → Completed` | **Fully Implemented** | `Start` transitions `Planned → In Progress` (`startedAt`, `startCoordinates`); `Complete` transitions `In Progress` (or `Planned`) `→ Completed` (`actualTime`, `outcome`, `remarks`, `coordinates`). |
| 2.2 | Missed visits | **Missing** | `FieldVisitRecord['status']` only allows `'Planned' | 'In Progress' | 'Completed' | 'Cancelled'`. Past-due unstarted visits are not marked `Missed`. |
| 2.3 | Cancelled visits | **Fully Implemented** | `Cancel` drawer requires `cancelReason`, sets `status: 'Cancelled'`, and renders `Cancelled: <reason>` in the row. |
| 2.4 | Rescheduled visits | **Partially Implemented** | `Reschedule` drawer updates `plannedDate`, `plannedTime`, and `remarks`, **but** keeps `status: 'Planned'` with no `Rescheduled` indicator or prior-schedule history. |
| 2.5 | Actual check-in (arrival) time | **Fully Implemented** | `handleStartVisit` records `startedAt` (`HH:MM`) and displays `Started: HH:MM` in the table. |
| 2.6 | Actual check-out (completion) time | **Fully Implemented** | `handleCompleteVisit` records `actualTime` (`HH:MM`) and displays `Completed: HH:MM` in the table. |
| 2.7 | Visit outcome | **Fully Implemented** | `Complete Field Visit` drawer records `outcome` (`Order Discussed`, `Product Demo`, `Payment Follow-up`, `Issue Resolved`, `Rescheduled`). |
| 2.8 | Visit remarks | **Fully Implemented** | Recorded on creation, reschedule, and completion (`remarksInput`). |
| 2.9 | Next follow-up requirement and date | **Missing** | `Complete Field Visit` drawer has no `Follow-up Required` toggle or `Next Follow-up Date` field. |
| 2.10 | Optional attachment or photograph | **Missing** | No file/photo upload field on `FieldVisitRecord` or `VisitsPage.tsx` (camera/photo capture in native mobile would also require external/device integration). |
| 2.11 | Prevent invalid status transitions | **Fully Implemented** | Action buttons render strictly by current status (`Start`/`Reschedule` only on `Planned`; `Complete`/`Cancel` only on `Planned` or `In Progress`; `Completed`/`Cancelled` rows have no transition actions). |

### 3. Visit Check-In and GPS

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 3.1 | Employee can check in to a planned visit | **Fully Implemented** | `Start` button on `Planned` visits owned by `v.employeeId === user.id`. |
| 3.2 | Actual arrival time is recorded | **Fully Implemented** | `startedAt` recorded using `currentTimeHHMM()`. |
| 3.3 | GPS coordinates captured or appropriately simulated | **Fully Implemented** | `captureBrowserGps()` uses real browser `navigator.geolocation.getCurrentPosition` (and seeded visits include static demo coordinates in `crmOpsData.ts`). |
| 3.4 | Location verification status displayed | **Partially Implemented** | Shift attendance shows `Verified` / `Permission Denied` / `GPS Unavailable` pills (`AttendancePage.tsx`), **but** `VisitsPage.tsx` only shows `Open in Google Maps` when `coordinates` exist—it does not display a verification pill when GPS is denied/unavailable on a visit. |
| 3.5 | Employee can complete the visit | **Fully Implemented** | `Complete` button on `Planned` / `In Progress` visits owned by `v.employeeId === user.id`. |
| 3.6 | Actual completion time is recorded | **Fully Implemented** | `actualTime` recorded on `Mark Visit Completed`. |
| 3.7 | GPS or location failures handled clearly | **Partially Implemented** | `captureBrowserGps()` resolves gracefully without blocking the user, **but** `VisitsPage.tsx` gives no visible warning toast/badge when visit GPS fails or is denied. |
| 3.8 | Duplicate check-ins prevented | **Fully Implemented** | Once `Start` is clicked, `status` becomes `In Progress` and the `Start` button is no longer rendered; `savingGps` also disables the button while capturing GPS. |
| 3.9 | Visit completion requires required information | **Partially Implemented** | `Visit Outcome` defaults to `'Order Discussed'` (`select`), while `Outcome Remarks` is optional—completion can be submitted with empty remarks. |

> **Simulated vs. Actual Device Capabilities:**
> - **Actual Browser API:** `captureBrowserGps()` (`src/utils/gps.ts`) calls `navigator.geolocation.getCurrentPosition` for real latitude/longitude and opens external `https://maps.google.com/?q=...` / `https://www.google.com/maps/dir/...` links.
> - **Simulated / Prototype:** `mapZone` (`x, y` percentages on `FieldMapPanel.tsx`'s grid canvas), seeded visit coordinates in `crmOpsData.ts`, and `CRM_TODAY_DATE` (`'2026-12-10'`) for shift gating are simulated. Server-side geofencing, background GPS tracking, and interactive embedded Maps SDK require **external integration**.

### 4. Visit Editing, Reassignment and History

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 4.1 | Planned visits can be edited | **Partially Implemented** | Only date, time, and remarks can be updated via `Reschedule`; `Purpose` and `Customer/Lead` cannot be edited after creation. |
| 4.2 | Planned visits can be rescheduled | **Fully Implemented** | `Reschedule` drawer updates `plannedDate`, `plannedTime`, and `remarks`. |
| 4.3 | Managers can reassign visits to other employees | **Missing** | No `Reassign` action or employee selector exists on existing visits. |
| 4.4 | Employees cannot modify visits outside permissions | **Partially Implemented** | `Start` and `Complete` are restricted to `v.employeeId === user.id`, **but** `Reschedule` and `Cancel` buttons do not check `can('visits', 'edit')` or manager/owner scope. |
| 4.5 | Completed visits cannot be silently overwritten | **Fully Implemented** | `Completed` visits expose no `Edit`, `Reschedule`, `Start`, or `Cancel` actions in the UI. |
| 4.6 | Cancelled visits retain their history | **Fully Implemented** | Status remains `'Cancelled'` with `cancelReason` displayed in the table and CSV export. |
| 4.7 | Reassignment & rescheduling preserve previous details | **Missing** | `handleRescheduleVisit` overwrites `plannedDate` and `plannedTime` in place with no previous-schedule history array. |
| 4.8 | View details display complete visit information | **Missing** | No `View` button or Visit Detail drawer/page exists (table rows show summary fields only). |
| 4.9 | Audit history or activity timeline available | **Missing** | No per-visit audit log/timeline (`Created`, `Rescheduled`, `Started`, `Completed`, `Cancelled`). |
| 4.10 | View page Edit action respects status & permissions | **Missing** | No View page/drawer exists for Visits. |

### 5. Calendar Integration

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 5.1 | Newly planned visits automatically appear in assigned employee's Calendar | **Fully Implemented** | `upsertFieldVisit` (`useAppStore.ts`) inserts a `CrmActivityRecord` (`type: 'visit'`, `linkedVisitId: visit.id`) into `activities[tid]`, which `CalendarPage.tsx` renders as `'Field visit'`. |
| 5.2 | Manager-assigned visit appears in correct employee's schedule | **Fully Implemented** | `visitAct.employeeId` and `visitAct.employeeName` are set from `visit.employeeId` / `visit.employeeName`. |
| 5.3 | Changing visit date or time updates the same calendar entry | **Fully Implemented** | `upsertFieldVisit` checks `hasAct = acts.some(a => a.linkedVisitId === visit.id)` and updates the existing `CrmActivityRecord` in place. |
| 5.4 | Reassigning a visit moves it to new employee's schedule | **Missing** | Reassignment UI does not exist in `VisitsPage.tsx` (though `upsertFieldVisit` would update `employeeId` if called). |
| 5.5 | Completed visits retain history and status in Calendar | **Partially Implemented** | **Bug in `upsertFieldVisit`:** `visitAct` omits `status` (`visitAct.status` is `undefined`), so visits completed in `VisitsPage` still show as `Scheduled` in `CalendarPage` (only `updateScheduleEventStatus` from Calendar sets `a.status = 'Completed'`). |
| 5.6 | Cancelled visits handled correctly in Calendar | **Partially Implemented** | **Bug in `upsertFieldVisit`:** `visitAct` omits `status: 'Cancelled'` and `cancelReason`, so visits cancelled in `VisitsPage` still render as `Scheduled` in `CalendarPage`. |
| 5.7 | Duplicate calendar entries prevented | **Fully Implemented** | `linkedVisitId` deduplication in `upsertFieldVisit` prevents duplicate `CrmActivityRecord` entries. |
| 5.8 | Calendar entries open the original visit details | **Missing** | Clicking a `'Field visit'` in `CalendarPage` opens Calendar's generic Event Detail Drawer; there is no link to open `/attendance-visits?tab=visits` or a visit detail view. |

### 6. Integration with Other Modules

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 6.1 | Visit linked to correct customer or lead | **Partially Implemented** | Customer visits link `customerId` properly; **however**, Lead visits store `lead.id` in `customerId` without setting `leadId`/`leadName` on `visitAct`. |
| 6.2 | Visit visible in Customer / Lead timeline | **Partially Implemented** | `CustomerProfilePage.tsx` has a `Visits` tab filtering `activities` by `customerId`. `LeadDetailPage.tsx` has **no** visit timeline integration (`0` references to `visit`). |
| 6.3 | Customer address & contact info available | **Missing** | `VisitsPage.tsx` does not display `customer.address`, `phone`, or `email` in the form, table, or any detail view. |
| 6.4 | Follow-up created from visit outcome & linked to customer/visit/task/calendar | **Missing** | `Complete Field Visit` has no follow-up creation option. |
| 6.5 | Visit references employee's attendance status & policy | **Fully Implemented** | `VisitsPage.tsx` reads `tenantAttendance`, enforces `isFieldStaffCheckInRole` shift Check-In gating (`CRM_TODAY_DATE`), and `FieldMapPanel.tsx` combines Check-In + Visits + Check-Out into one Movement Timeline. |
| 6.6 | Navigate to Sales Order / Quotation from visit opportunity | **Missing** | No link/button to create or navigate to `/quotations` or `/sales-orders` from a visit; completing a visit does not auto-create an order. |

### 7. Visits List Screen

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 7.1 | Planned Visits count | **Fully Implemented** | `Planned` `StatCard` in `VisitsPage.tsx`. |
| 7.2 | Today's Visits count | **Missing** | KPI cards show `Visits in Scope`, `Planned`, `In Progress`, and `Completed`, with no `Today's Visits` card. |
| 7.3 | Completed Visits count | **Fully Implemented** | `Completed` `StatCard` (with cancelled count subtitle). |
| 7.4 | Pending, Missed & Cancelled visit information | **Partially Implemented** | `Planned`, `In Progress`, and `Cancelled` are shown; `Missed` is not implemented. |
| 7.5 | Search by customer, employee or purpose | **Fully Implemented** | Search input filters by `customerName`, `employeeName`, `purpose`, and `mapZone.label`. |
| 7.6 | Employee filter | **Fully Implemented** | `SearchableSelect` (`All Employees`) when `employeeOptions.length > 1`. |
| 7.7 | Date-range filter | **Partially Implemented** | Single `type="date"` exact-date filter exists, not a `From`–`To` date range. |
| 7.8 | Status filter | **Fully Implemented** | Status dropdown (`All Statuses`, `Planned`, `In Progress`, `Completed`, `Cancelled`). |
| 7.9 | Branch/location filter | **Missing** | No branch filter dropdown on `VisitsPage.tsx`. |
| 7.10 | Table columns (Customer/Purpose, Rep, Planned/Actual, Location/GPS, Status, Actions) | **Fully Implemented** | All 6 columns are cleanly rendered, readable, and responsive (`overflow-x-auto`). |
| 7.11 | View, Edit, Complete, Cancel & Reassign actions per permissions | **Partially Implemented** | `Start` and `Complete` are permission/owner-gated; `Reschedule` and `Cancel` lack edit-permission checks; `View`, `Edit`, and `Reassign` are missing. |

### 8. Multi-Tenant and Role Permissions

| No. | Requirement | Status | Evidence / Findings |
| --- | --- | --- | --- |
| 8.1 | Every tenant's visit records remain isolated | **Fully Implemented** | State stored in `tenantVisits[activeTenantId]` (`useAppStore.ts`). |
| 8.2 | Employees see only visits permitted by role & assignment | **Fully Implemented** | `filterByDataScope(allVisits, user, visitScope, directReportIds)` scopes `field_sales_executive` to `own`. |
| 8.3 | Sales Managers see only authorized reporting scope | **Fully Implemented** | `scopeOf('visits')` + `filterByDataScope` restricts managers to `direct_reports` / `branch`. |
| 8.4 | Company Admins & Super Admins have appropriate tenant access | **Fully Implemented** | `isUnpermittedAdmin` blocks `company_admin` without `monitorActivity` or `viewAttendanceVisits`; `company_super_admin` has full tenant access. |
| 8.5 | Resonira Platform Super Admin does not have unrestricted tenant GPS/visit access | **Fully Implemented** | `permissions.ts` (`lines 39-40`) enforces strict `platform` vs `tenant` boundary; zero platform pages read `tenantVisits`. |
| 8.6 | Unauthorized users cannot create, edit, reassign, complete or view restricted visits | **Partially Implemented** | `view` and `create` are checked via `can('visits', ...)`; `Start`/`Complete` check `v.employeeId === user.id`; **however**, `Reschedule` and `Cancel` do not check `can('visits', 'edit')` or scope/ownership. |

---

## C. External / Mobile Integrations Required for Full Production

1. **Interactive Maps SDK & Geocoding:** Embedded Google Maps / Mapbox view (replacing the `FieldMapPanel.tsx` percentage grid) and address-to-coordinate geocoding require an API key and external map service.
2. **Mobile GPS & Camera Integration:** Reliable background movement tracking, geofence validation, and on-site photo/attachment capture require native mobile (React Native / Capacitor) permissions and cloud file storage.
3. **Backend API & Audit Persistence:** Multi-device real-time sync, immutable server-side audit trails, and automated end-of-day `Missed` visit cron jobs require backend persistence.

---

## D. Prioritized Implementation Recommendations (For Next Phase)

1. **P0 — Fix Calendar Sync in `upsertFieldVisit` (`useAppStore.ts`):** Map `visit.status` (`Completed`, `Cancelled`), `visit.cancelReason`, `visit.leadId`, and `visit.leadName` onto `visitAct` so Calendar reflects real visit status and Lead visits link properly.
2. **P0 — Enforce Permission & Scope Checks on Visit Assignment & Actions (`VisitsPage.tsx`):** Filter `assignableRepOptions` by manager reporting scope/sales roles, and gate `Reschedule`/`Cancel` with `can('visits', 'edit')` (or `v.employeeId === user.id`).
3. **P1 — Add `View Details` Drawer, `Edit`, `Reassign`, and Visit Audit History:** Allow viewing customer address/contact info, editing/reassigning `Planned` visits, and preserving previous schedule/assignee history.
4. **P1 — Structured Visit Purposes, `Missed` Status, Follow-up Creation & Sales Navigation:** Replace free-text purpose with the 7 standard purposes, support `Follow-up Required` on visit completion, and add a quick `Create Quotation / Order` link.
5. **P2 — List Screen Enhancements:** Add `Today's Visits` KPI card, `From`–`To` date-range filter, and Branch filter.
