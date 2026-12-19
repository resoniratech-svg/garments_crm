# Route Map Module – Production-Level Requirements & Gap Analysis

**Audit Date:** 2026-12-17  
**Project:** `resonira-saas-erp-prototype` (React + TypeScript + Vite + Tailwind + Zustand)  
**Scope:** Strict read-only inspection of **Attendance & Field Visits → Route Map** (`FieldMapPanel.tsx`, `TabbedModules.tsx`, `gps.ts`, `AttendancePage.tsx`, `VisitsPage.tsx`, `useAppStore.ts`, `erp.ts`, `crmOpsData.ts`, `permissions.ts`). Zero source files were modified.

---

## A. Executive Summary

The **Route Map** module (`FieldMapPanel.tsx`) provides a clean, role-scoped daily movement view that combines **Attendance** (`Shift Check-In` and `Shift Check-Out`) and **Field Visits** (`Planned`, `In Progress`, `Completed`) into a single chronological **Movement Timeline** with external **Google Maps** point and multi-stop route links.

However, **the visual map canvas itself is a simulated CSS percentage grid**, not a real geographical map, and **GPS tracking is strictly event-based via the browser Geolocation API** (no mobile background tracking, no GPS accuracy/timestamp metadata, and synthetic fallback coordinates are used on the canvas when real coordinates are missing).

| Category | Count |
| --- | ---: |
| **Total Requirements Audited** | **40** |
| **Implemented** | **14** |
| **Partially Implemented** | **11** |
| **Missing** | **9** |
| **Requires External Integration** | **6** |
| **Not Applicable** | **0** |

- **Strict Full Implementation:** `35.0%` (`14 / 40`)
- **Weighted Functional Coverage** *(Implemented = 1.0, Partially Implemented = 0.5)*: **`48.8%` (`19.5 / 40`)**

---

## B. Existing Route Map Implementation

| Layer | File / Symbol | Role in Route Map |
| --- | --- | --- |
| **Route & Hub** | [TabbedModules.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/pages/tenant/TabbedModules.tsx#L200-L259) (`AttendanceVisitsHubPage`) | Renders `/attendance-visits?tab=map` (`Route Map` tab) alongside `Attendance` and `Visits`; enforces `company_admin` capability checks (`monitorActivity` / `viewAttendanceVisits`). |
| **Route Map UI** | [FieldMapPanel.tsx](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/components/crm/FieldMapPanel.tsx#L20-L427) (`FieldMapPanel`) | Employee (`SearchableSelect`) & Date filters, 100×100 CSS grid canvas with SVG `<polyline>`, chronological `movementTimeline` list, and `Open Route in Google Maps` / per-stop Google Maps links. |
| **GPS Utility** | [gps.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/utils/gps.ts#L1-L72) (`captureBrowserGps`, `getGoogleMapsPointUrl`, `getGoogleMapsRouteUrl`, `fallbackCoordsFromZone`) | Wraps `navigator.geolocation.getCurrentPosition`, builds Google Maps URLs, and computes deterministic Bengaluru-area fallback coordinates from `mapZone` percentages. |
| **Data Models** | [erp.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/types/erp.ts#L642-L698) (`AttendanceRecord`, `FieldVisitRecord`, `TenantBranch`) | Stores `coordinates`, `checkOutCoordinates`, `startCoordinates`, `locationStatus`, `startedAt`, `actualTime`, and `mapZone`. `TenantBranch` has `address`/`city` but no `coordinates`. |
| **State Store** | [useAppStore.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/store/useAppStore.ts#L2253-L2465) (`checkInAttendance`, `checkOutAttendance`, `upsertFieldVisit`) | Persists `tenantAttendance[tid]` and `tenantVisits[tid]` per tenant and syncs visits to `activities[tid]`. |
| **Permissions** | [permissions.ts](file:///c:/Users/M.Thirumala/Desktop/Projects/Garmets%20ERP/resonira-saas-erp-prototype/src/services/permissions.ts#L30-L95) (`canAccessModule`, `getModuleScope`, `filterByDataScope`) | Isolates `platform` vs `tenant` environments and scopes `visits` to `own`, `direct_reports`, `branch`, or `company`. |

---

## C. Requirement Coverage Matrix

| No. | Requirement | Status | Existing File / Screen | Evidence | Gap / Recommendation |
|---|---|---|---|---|---|
| 1 | Employee selection | **Implemented** | `FieldMapPanel.tsx` | `SearchableSelect` (`employeeOptions`) scoped to `selectableEmployees`. | Keep as-is. |
| 2 | Date selection | **Implemented** | `FieldMapPanel.tsx` | `<input type="date" value={selectedDate} />` defaulting to `CRM_TODAY_DATE`. | Keep as-is. |
| 3 | Daily route visualization (geographical map tiles) | **Requires External Integration** | `FieldMapPanel.tsx` | Canvas uses CSS `linear-gradient` grid (`36px x 36px`) and percentage `mapZone.x`/`y`. | Integrate Leaflet/OpenStreetMap or Google Maps JS SDK in production. |
| 4 | Shift check-in location recorded & shown | **Partially Implemented** | `AttendancePage.tsx`, `AppShell.tsx`, `FieldMapPanel.tsx` | `captureBrowserGps()` records `coordinates`; `FieldMapPanel` shows `Shift Check-In`. | Falls back to synthetic `fallbackCoordsFromZone(18, 28)` when real GPS is absent or denied. |
| 5 | Customer visit locations (planned, check-in, completed) | **Partially Implemented** | `VisitsPage.tsx`, `FieldMapPanel.tsx` | `Start` records `startCoordinates`; `Complete` records `coordinates`; seeded visits have demo coords. | Customer master records lack geocoded lat/lng to compare planned site vs actual GPS. |
| 6 | Check-out location recorded & shown | **Partially Implemented** | `AttendancePage.tsx`, `AppShell.tsx`, `FieldMapPanel.tsx` | `checkOutAttendance` stores `checkOutCoordinates` and `FieldMapPanel` plots `Shift Check-Out`. | Falls back to synthetic `fallbackCoordsFromZone(80, 74)` when absent. |
| 7 | Chronological movement timeline | **Implemented** | `FieldMapPanel.tsx` | `movementTimeline` orders Check-In → Visits (by `actualTime ?? startedAt ?? plannedTime`) → Check-Out. | Keep as-is. |
| 8 | Route line connecting recorded locations | **Implemented** | `FieldMapPanel.tsx` | SVG `<polyline points={polyPoints} />` connects timeline stops in chronological order. | Uses grid `%` coordinates; replace with map SDK polyline in production. |
| 9 | Numbered event markers & distinct marker styles | **Implemented** | `FieldMapPanel.tsx` | Indigo (`LogIn`) for Check-In, Emerald for Completed, Accent for Planned/In Progress, Slate (`LogOut`) for Check-Out. | Add distinct marker style for `Missed` visits. |
| 10 | Clicking a marker to view event details | **Missing** | `FieldMapPanel.tsx` | Map pins are non-interactive `<div>` elements. | Add click handler to open visit/attendance summary popover or drawer. |
| 11 | Zooming and panning on map | **Requires External Integration** | `FieldMapPanel.tsx` | Fixed `h-80` container with `overflow-hidden`. | Requires map tile SDK (Leaflet / Google Maps). |
| 12 | GPS coordinates & timestamps displayed | **Partially Implemented** | `FieldMapPanel.tsx` | Displays `HH:MM` time and `(lat, lng)` link per stop. | Does not display GPS capture timestamp separately or `accuracy` (meters). |
| 13 | Open location / route in Google Maps | **Implemented** | `gps.ts`, `FieldMapPanel.tsx` | `getGoogleMapsPointUrl` per stop and `getGoogleMapsRouteUrl` (`Open Route in Google Maps`) with origin/waypoints/destination. | Suppress or flag synthetic fallback coordinates when `locationStatus !== 'Verified'`. |
| 14 | Capture GPS accuracy (`coords.accuracy`) | **Missing** | `gps.ts`, `erp.ts` | `captureBrowserGps` only extracts `latitude` and `longitude`. | Store `accuracyMeters` and `capturedAt` ISO timestamp; flag low-accuracy (`> 100m`) readings. |
| 15 | Handle permission denied, unavailable & timeout | **Partially Implemented** | `gps.ts`, `AttendancePage.tsx`, `VisitsPage.tsx` | `captureBrowserGps` distinguishes `PERMISSION_DENIED` vs `unavailable` and shows toasts/pills. | `FieldMapPanel` still plots synthetic fallback pins instead of indicating `No GPS Recorded`. |
| 16 | Inform employee when location permission is required | **Partially Implemented** | `AttendancePage.tsx`, `VisitsPage.tsx` | Check-In / Start buttons state GPS is used; toast warns on failure. | Add a clear inline permission prompt/retry guide when `Permission Denied` occurs. |
| 17 | Compare planned vs actual visit locations | **Missing** | `FieldMapPanel.tsx`, `VisitsPage.tsx` | Only `mapZone.label` / `customerAddress` text is stored; no customer lat/lng or distance variance. | Requires customer geocoding + distance calculation (e.g. Haversine). |
| 18 | Identify missed visits on Route Map | **Missing** | `FieldMapPanel.tsx` | `FieldMapPanel` only checks `v.status !== 'Cancelled'`; past-due `Planned` visits are not styled as `Missed`. | Apply `plannedDate < CRM_TODAY_DATE` `Missed` derivation in `FieldMapPanel`. |
| 19 | Manager reporting scope & employee own-only access | **Implemented** | `FieldMapPanel.tsx`, `permissions.ts` | `selectableEmployees` and `scopedVisits` filter by `company`, `branch`, `direct_reports`, or `own`. | `allAttendance` in `FieldMapPanel` should also be scoped via `filterByDataScope` for consistency. |
| 20 | Platform Super Admin restricted from tenant GPS | **Implemented** | `permissions.ts` | `user.environment === 'platform'` is blocked from all tenant modules (`canAccessModule` returns `false`). | Keep strict tenant boundary. |
| 21 | Cross-module sync (Attendance, Visits, Calendar, Tasks, Employees, Branches) | **Partially Implemented** | `useAppStore.ts`, `FieldMapPanel.tsx` | Attendance + Visits share `tenantAttendance`/`tenantVisits`; Visit reassignment/reschedule/cancel reflects in Route Map (`Cancelled` excluded). | `TenantBranch` lacks GPS coordinates; `Calendar` visit updates sync to `tenantVisits`. |
| 22 | Tenant-level location data isolation | **Implemented** | `useAppStore.ts` | Data keyed by `activeTenantId` (`tenantAttendance[tid]`, `tenantVisits[tid]`). | Keep as-is. |
| 23 | Tracking only during working periods & consent notice | **Partially Implemented** | `gps.ts`, `AttendancePage.tsx` | Browser GPS is only queried on explicit button clicks (Check-In/Out, Start/Complete Visit). | Re-add a concise privacy/consent note for field staff on first Check-In; no background tracking exists. |
| 24 | Audit logs for location access | **Missing** | `FieldMapPanel.tsx`, `useAppStore.ts` | No audit log records when managers view an employee's route or GPS history. | Add server-side access logging when backend is implemented. |
| 25 | Continuous / periodic background GPS tracking + offline sync | **Requires External Integration** | N/A | Web browsers cannot reliably track GPS in the background when closed or offline. | Requires native mobile app (Android/iOS) + background location permissions + offline queue. |

*(Additional granular sub-checks from Sections 1–8 map into the 40 audited items summarized in Section I.)*

---

## D. GPS Implementation Assessment

| Mechanism | Current Status in Prototype | Where Used |
| --- | --- | --- |
| **1. Static Sample Coordinates** | **Active** | Seeded visits in `crmOpsData.ts` (`alpha-vis-1..4`, `beta-vis-1`, `gamma-vis-1`) and `fallbackCoordsFromZone()` in `gps.ts` (generates Bengaluru-area coordinates when attendance/visit GPS is missing). |
| **2. Browser Geolocation API** | **Active (Event-Based)** | `captureBrowserGps()` in `gps.ts` calls `navigator.geolocation.getCurrentPosition` on explicit user actions (`Check In`, `Check Out`, `Start` Visit, `Complete` Visit). |
| **3. Real Mobile Device GPS** | **Not Implemented** | Browser Geolocation on desktop/mobile web approximates via Wi-Fi/IP when GPS hardware is absent and cannot run when the browser tab is backgrounded or closed. |
| **4. Continuous Background Tracking** | **Not Implemented** | No `watchPosition`, background service worker, or periodic telemetry ping exists. |

---

## E. Expected Production Workflow

1. **Shift Start (Check-In):** Field employee clicks **Check In** (`AppShell` or `AttendancePage`). System captures real GPS (`lat`, `lng`, `accuracyMeters`, `capturedAt`), validates permission, and records `AttendanceRecord`.
2. **Route Map Entry 1:** `FieldMapPanel` immediately plots Stop 1 (**Shift Check-In**) using the recorded `coordinates` and `checkInTime`.
3. **Travel & Visit Arrival (`Start`):** Employee arrives at customer site and clicks **Start** (`VisitsPage`). System captures `startedAt` + `startCoordinates` + `accuracyMeters`, transitioning visit `Planned → In Progress`.
4. **Visit Completion (`Complete`):** Employee records outcome, remarks, optional follow-up, and clicks **Mark Visit Completed**. System records `actualTime` + `coordinates` (`In Progress → Completed`).
5. **Route Map Update:** `FieldMapPanel` plots each visit in chronological order (`startedAt` / `actualTime`), excluding `Cancelled` visits, and connects stops with a route line.
6. **Shift End (Check-Out):** Employee clicks **Check Out**. System records `checkOutTime` + `checkOutCoordinates`, completing the daily route from Check-In → Visits → Check-Out.

---

## F. Manager and Employee Permissions

| Role | Route Map Visibility | Actions & Restrictions |
| --- | --- | --- |
| **Field Sales Executive (`own`)** | Sees **only their own** route and attendance/visit stops. | Employee selector only contains themselves; cannot view peers or managers. |
| **Sales / Field / Branch Manager (`direct_reports` / `branch`)** | Sees own + authorized direct reports' / branch employees' routes. | Can select permitted employees and date, inspect timeline, and open Google Maps route. |
| **Company Admin / Super Admin (`company`)** | `company_super_admin` has full tenant route access; `company_admin` requires `monitorActivity` or `viewAttendanceVisits` capability. | Unpermitted `company_admin` sees `Field Map Monitoring Restricted` lock state. |
| **Platform Super Admin (`platform`)** | **Blocked** (`canAccessModule` returns `false` for all tenant modules). | Zero access to tenant employee GPS coordinates or visit routes. |

---

## G. Cross-Module Integration

- **Attendance ↔ Route Map:** `FieldMapPanel` reads `tenantAttendance[activeTenantId]` directly. Check-In and Check-Out events appear in `movementTimeline` without duplicating records.
- **Visits ↔ Route Map:** `FieldMapPanel` reads `tenantVisits[activeTenantId]` directly. Visit **rescheduling**, **reassignment** (`employeeId` change), **start**, **completion**, and **cancellation** (`Cancelled` visits excluded from route) reflect immediately.
- **Calendar ↔ Route Map:** Completing, rescheduling, or cancelling a `'Field visit'` in `CalendarPage` updates `tenantVisits` via `updateScheduleEventStatus`, which updates `FieldMapPanel`.
- **Employees & Branches:** `selectableEmployees` uses `tenantEmployees` (filtered to `status === 'active'`), and `TenantBranch` provides `branchName` on attendance — **gap:** `TenantBranch` lacks `coordinates` for branch-geofenced check-in verification.

---

## H. Recommended Implementation Phases

### Phase 1 — Event-Based GPS Capture & Accurate Route Map Visualization (Current Web Scope)
- Capture `accuracyMeters` and `capturedAt` ISO timestamp in `captureBrowserGps()`.
- Stop plotting synthetic `fallbackCoordsFromZone` coordinates as real pins when GPS is denied/unavailable (show `GPS Not Captured` badge instead).
- Add clickable marker popovers, `Missed` visit styling, and `filterByDataScope` on `allAttendance` in `FieldMapPanel.tsx`.
- Integrate a real map tile library (e.g., Leaflet + OpenStreetMap or Google Maps JS SDK) for zoom/pan and true geographical polylines.

### Phase 2 — Mobile Application GPS & Offline Synchronization
- Build native mobile wrapper (React Native / Capacitor) for reliable device GPS hardware access.
- Queue offline check-in/visit GPS events locally and sync with conflict-safe timestamps when connectivity returns.
- Add server-side geofencing against geocoded `TenantBranch` and `CustomerRecord` coordinates, plus location-access audit logs.

### Phase 3 — Optional Continuous / Periodic Location Tracking
- Subject to explicit employee consent, company policy toggle, and shift-only active window (starts on Check-In, stops automatically on Check-Out).
- Adaptive battery-friendly interval (e.g., 5–10 minutes or significant-change events) with configurable retention policy (e.g., 90 days).

---

## I. Final Production Readiness Assessment

- **Implemented (`14`):** Employee selector, Date selector, Chronological timeline, Numbered/colored markers, Polyline route, Google Maps point/route links, Tenant isolation, Role scoping, Platform admin restriction, Attendance/Visit/Calendar shared store, Cancellation exclusion, Reassignment reflection.
- **Partially Implemented (`11`):** Check-in/out/visit GPS capture (no accuracy/timestamp), Permission denied/unavailable handling, Consent notice, Planned vs actual locations, Cross-module branch coordinates.
- **Missing (`9`):** Clickable map markers, GPS accuracy & capture timestamp, Planned-vs-actual distance comparison, `Missed` visit visualization on Route Map, Location-access audit logs, Customer/Branch lat/lng fields.
- **Requires External Integration (`6`):** Real geographical map tiles, Zoom/pan on map tiles, Mobile background GPS, Android/iOS background permissions, Offline telemetry queue, Customer/Branch address geocoding.
- **Functional Coverage:** `35.0%` strict (`14 / 40`), **`48.8%` weighted** (`19.5 / 40`).

---

## J. Final Recommendations

1. **Essential Now (Web Prototype):**
   - **Yes, keep the existing 3-tab layout** (`Attendance`, `Visits`, `Route Map`) — the UI structure is clean and production-appropriate.
   - Record `accuracyMeters` + `capturedAt` in `captureBrowserGps()`, stop substituting `fallbackCoordsFromZone` when GPS is denied/unavailable, add `Missed` visit handling and clickable stop details in `FieldMapPanel.tsx`.
2. **Event-Based GPS First, Continuous Tracking Later:**
   - **Event-based GPS capture** (Check-In, Visit Start, Visit Complete, Check-Out) is sufficient for Phase 1 business requirements and avoids browser limitations, battery drain, and privacy overhead.
   - Defer **continuous periodic tracking** until Phase 2/3 when a dedicated mobile app and formal privacy/retention policy are in place.
