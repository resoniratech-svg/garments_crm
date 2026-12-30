# Attendance & Field Visits — Technical & Business Workflow Audit

**Status:** Audit Only (No source files modified)  
**Repository:** `resonira-saas-erp-prototype`  
**Scope:** Attendance, Field Visits, Multi-Stop Routes, Breaks, GPS Capture, Route Map, Movement Timeline, Audit History, Manager Monitoring, and Reports.

---

## 1. Existing Architecture & Exact Affected Files

### UI Components & Pages
- **`src/pages/tenant/TabbedModules.tsx`** (`AttendanceVisitsHubPage`, lines 198–260):
  - Houses three sub-tabs: `Attendance` (`AttendancePage`), `Field Visits` (`VisitsPage`), and `Route Map` (`FieldMapPanel`).
  - Gates access for `company_admin` without `monitorActivity` or `viewAttendanceVisits` capabilities.
- **`src/pages/tenant/AttendancePage.tsx`** (645 lines):
  - Employee shift Check-In / Check-Out card (gated by `isFieldStaffCheckInRole(user.roleCategory)` — `field_sales_executive`, `sales_manager`).
  - Attendance filter bar, log table, CSV export, and check-out correction request/approval drawer.
- **`src/pages/tenant/VisitsPage.tsx`** (2,040 lines):
  - KPI strip (`Scheduled / Planned`, `In Progress`, `Completed`, `Missed`).
  - **Plan / Edit Field Visit** drawer (`openPlanDrawer`, `handleCreateOrUpdate`), including optional **Multi-Stop Route** (`startLocationName` + `stopInputs`).
  - **Scheduled & Completed Visits** table with Eye (View) button (`setViewVisit`).
  - **Field Visit Details** drawer (`viewVisit`), rendering visit metadata, **Route Stops** efficiency strip (`Distance`, `Travel Time`, `On-Site Time`, `Break Time`), **Break** controls (`Start Break` / `End Break`), per-stop leg execution (`Start Travel` → `Mark Reached` → `Complete Task`), **Visit Execution & Schedule Actions** (`Start Visit` / `Start Journey`, `Complete`, `Edit Visit`, `Reassign`, `Reschedule`, `Cancel`, `Create Quotation`, `Create Sales Order`), and **Audit & Activity History**.
  - **Complete Field Visit** drawer (`handleCompleteVisit`), **Complete Stop Task** drawer (`handleConfirmCompleteStop`), **Reschedule**, **Reassign**, and **Cancel** drawers, plus CSV export (`handleExportCsv`).
- **`src/components/crm/FieldMapPanel.tsx`** (500 lines):
  - Renders **Territory Route** (an HTML/CSS grid canvas with percentage-positioned pins and an SVG `<polyline>`) and **Movement Timeline** for a selected `employeeId` and `selectedDate`, plus an external **Open Route in Google Maps** link.
- **`src/pages/tenant/ReportsPage.tsx`** (lines 41–42, 409–455):
  - Shows aggregate counts (`Attendance Records` count, `Field Visits` count) and per-employee visit counts (`empVisits`). Does **not** include travel duration, distance, break duration, on-site meeting duration, or planned-vs-actual adherence reports.

### State, Types, Seed Data & Utilities
- **`src/store/useAppStore.ts`**:
  - Persists `tenantAttendance`, `tenantVisits`, and `activities` in browser **`localStorage`** via Zustand `persist`.
  - Actions: `checkInAttendance` (line 2576), `checkOutAttendance` (line 2628), `requestAttendanceCorrection` (line 2663), `reviewAttendanceCorrection` (line 2706), `upsertFieldVisit` (line 3024, also mirrors visit into `activities` calendar feed).
  - Note: There are **no** dedicated store actions for stop transitions, breaks, or live GPS pings; `VisitsPage.tsx` mutates `FieldVisitRecord` locally and saves the whole record via `upsertFieldVisit(updated, false)`.
- **`src/types/erp.ts`** (lines 647–736):
  - `AttendanceRecord`, `FieldVisitAuditEntry`, `FieldVisitStop`, `FieldVisitBreak`, `FieldVisitRecord`.
- **`src/utils/gps.ts`** (134 lines):
  - `captureBrowserGps`, `calculateDistanceKm`, `diffMinutesHHMM`, `getGoogleMapsPointUrl`, `getGoogleMapsRouteUrl`, `fallbackCoordsFromZone`, `FIELD_STAFF_CHECKIN_ROLES`.
- **`src/data/crmOpsData.ts`** (lines 570–720):
  - Seeded mock data `INITIAL_ATTENDANCE` and `INITIAL_VISITS` (hardcoded dates `2026-12-09` / `2026-12-10`, hardcoded `mapZone` percentages, and sample coordinates).
- **`src/data/users.ts` & `src/services/permissions.ts`**:
  - Role permissions (`attendance`, `visits`) and special capabilities (`monitorActivity`, `viewAttendanceVisits`).

---

## 2. Current Implemented Workflow (Step-by-Step Trace)

| Step | UI Control | Function Called | Data Saved | GPS Captured? | Timestamp Real or Generated? | Persistence | Manager Immediate Visibility? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Manager schedules field visit** | `+ Plan Field Visit` → `Plan Field Visit` form submit (`VisitsPage.tsx`) | `handleCreateOrUpdate` → `upsertFieldVisit(visit, true)` | `FieldVisitRecord` (`status: 'Planned'`, optional `stops[]`, `mapZone` computed via modulo math) | Calls `captureBrowserGps()` on **manager's** browser (meaning it records the *manager's* desk coordinates on `visit.coordinates`, not the customer's or rep's!). | Uses form `plannedDate` / `plannedTime`; audit entry uses `nowLabel()`. | Browser `localStorage` only (`tenantVisits`). | **No** across devices/browsers (same-browser state only; no backend/WebSocket). |
| **2. Employee starts working day** | `Check In Now` (`AttendancePage.tsx` or `VisitsPage.tsx` banner) | `handleCheckIn` / `handleQuickCheckIn` → `checkInAttendance(...)` | `AttendanceRecord` (`date`, `checkInTime`, `status`, `locationStatus`, `coordinates`) | Real browser `navigator.geolocation.getCurrentPosition` (`lat`, `lng` only; **no accuracy**). Falls back to `undefined` if denied/unavailable. | Real device `new Date()` (`HH:MM`) unless `simulatedTime` param is passed programmatically. | Browser `localStorage` only (`tenantAttendance`). | Same-browser state only; no live server sync. |
| **3. Employee starts travelling** | `Start Journey` / `Start Visit` (or `Start Travel` on Stop #N in `Field Visit Details` drawer) | `handleStartVisit` or `handleStartStopTravel` → `upsertFieldVisit(..., false)` | Visit `status: 'In Progress'`, `startedAt`, `startCoordinates`; Stop `status: 'In Transit'`, `departedAt`, `departureCoordinates` | Calls `captureBrowserGps()`. **Defect:** If GPS fails/times out, silently falls back to `visit.coordinates ?? todayMyRecord?.coordinates` (stale/manager/check-in GPS) without flagging it as fallback! | Real `HH:MM` (`currentTimeHHMM()`). | Browser `localStorage` only. | Same-browser state only. |
| **4. Employee reaches first destination** | `Mark Reached` on an `In Transit` stop (`VisitsPage.tsx` line 1630) | `handleMarkStopArrived(liveVisit, stop.id)` → `upsertFieldVisit` | Stop `status: 'Arrived'`, `arrivedAt`, `arrivalCoordinates`, `distanceKm`, `travelMinutes` | Calls `captureBrowserGps()`, silently falling back to `visit.coordinates ?? todayMyRecord?.coordinates`. | Real `HH:MM` (`diffMinutesHHMM` calculates whole minutes; wraps/fails across midnight). | Browser `localStorage` only. | Same-browser state only. |
| **5. Employee starts & completes customer meeting** | **Multi-stop:** `Complete Task` on `Arrived` stop (`openCompleteStopModal`).<br>**Single-stop:** `Complete` button (`setSelectedVisit`). | `handleConfirmCompleteStop` or `handleCompleteVisit` → `upsertFieldVisit` | **Defect:** There is **no "Start Meeting"** button/timestamp! On-site meeting duration (`onSiteMinutes`) is approximated as `arrivedAt → completedAt` on multi-stop, and **not tracked at all** on single-stop visits. | Calls `captureBrowserGps()`, silently falling back to previous coordinates. | Real `HH:MM` (`completedAt` or `actualTime`). | Browser `localStorage` only. | Same-browser state only. |
| **6. Employee records meeting outcome** | **Multi-stop:** `Complete Stop Task` drawer (`stopOutcome`, `stopRemarks`).<br>**Single-stop:** `Complete Field Visit` drawer (`outcomeInput`, `remarksInput`, `followUpRequired`). | `handleConfirmCompleteStop` or `handleCompleteVisit` | **Inconsistent outcomes!** Single-stop has: `Order Discussed`, `Product Demo`, `Payment Follow-up`, `Issue Resolved`, `Rescheduled`. Multi-stop has: `Task Completed`, `Order Booked`, `Payment Collected`, `Sample Approved`, `Follow-Up Needed`, `Customer Unavailable`. | Captured on submit (with silent fallback). | Real `HH:MM`. | Browser `localStorage` only. | Same-browser state only. |
| **7. Employee takes a break** | `Start Break` / `End Break` inside `Field Visit Details` drawer (`VisitsPage.tsx` lines 1468–1518) | `handleStartBreak` / `handleEndBreak` → `upsertFieldVisit` | Appends `FieldVisitBreak` (`label: 'Lunch Break' | 'Tea / Short Break'`, `startedAt`, `endedAt`, `durationMinutes`, `coordinates`) onto `visit.breaks[]` | Calls `captureBrowserGps()` with fallback to `visit.coordinates`. | Real `HH:MM`. | Browser `localStorage` only. | Same-browser state only. |
| **8. Employee starts travelling to next destination** | `Start Travel` on next `Pending` stop (`VisitsPage.tsx` line 1620) | `handleStartStopTravel` → `upsertFieldVisit` | Next stop `status: 'In Transit'`, `departedAt`, `departureCoordinates` | Calls `captureBrowserGps()` with silent fallback to `visit.coordinates ?? todayMyRecord?.coordinates`. | Real `HH:MM`. | Browser `localStorage` only. | Same-browser state only. |
| **9. Employee reaches & completes next visit** | `Mark Reached` → `Complete Task` | `handleMarkStopArrived` → `handleConfirmCompleteStop` | Updates stop; when `updatedStops.every(s => s.status === 'Completed')`, sets `visit.status = 'Completed'`, `actualTime = nowTime` | Calls `captureBrowserGps()` with silent fallback. | Real `HH:MM`. | Browser `localStorage` only. | Same-browser state only. |
| **10. Employee checks out at end of day** | `Check Out` (`AttendancePage.tsx` line 315) — **not available on `VisitsPage.tsx`** | `handleCheckOut` → `checkOutAttendance(id, undefined, gps.coordinates)` | Updates `AttendanceRecord` with `checkOutTime`, `checkOutCoordinates`, `status` (`Early Check-Out` if `< 17:00`, else `Checked Out`) | Calls `captureBrowserGps()`; if unavailable/denied, preserves `undefined` (`checkOutCoordinates: coordinates ?? a.checkOutCoordinates`). | Real `HH:MM` (unless `simulatedTime` passed). | Browser `localStorage` only. | Same-browser state only. |

---

## 3. Actual GPS & Location Tracking Audit

1. **Browser Geolocation (`src/utils/gps.ts`):**
   - **Real vs. Simulated:** `captureBrowserGps()` uses real `navigator.geolocation.getCurrentPosition` (4s high-accuracy timeout, then 5s low-accuracy fallback).
   - **Accuracy Missing:** `GpsCaptureResult` only returns `{ coordinates: { lat, lng }, permissionDenied, unavailable }`. **`pos.coords.accuracy` (meters) is never read, stored, or displayed anywhere** in `AttendanceRecord`, `FieldVisitRecord`, `FieldVisitStop`, or `FieldVisitBreak`.
   - **Permission Denial & Unavailability:** Properly detected via `err.code === err.PERMISSION_DENIED` vs hardware/timeout failure (`unavailable: true`). `AttendancePage` sets `locationStatus: 'Permission Denied' | 'GPS Unavailable' | 'Verified'`.
   - **Silent Fallback Defect in `VisitsPage.tsx`:** In `handleStartVisit`, `handleStartStopTravel`, `handleMarkStopArrived`, and `handleConfirmCompleteStop`, if live GPS fails, the code falls back to `visit.coordinates ?? todayMyRecord?.coordinates`, **still marking `locationStatus` as `'Verified'`** if an old coordinate exists! This creates false GPS verification.
   - **Synthetic Fallback in `FieldMapPanel.tsx`:** When plotting the Route Map and Movement Timeline, any missing coordinate calls `fallbackCoordsFromZone(x, y)` which invents fake Bengaluru coordinates (`12.92 + ...`, `77.54 + ...`).

2. **Mapping & Route / Distance Calculations:**
   - **No Embedded Map Service:** `FieldMapPanel.tsx` does **not** render Google Maps, Mapbox, or Leaflet. It renders a static CSS grid canvas (`36px x 36px`) where pins are placed at **hardcoded percentage offsets** (`mapX = 18, mapY = 28` for Check-In; `baseX = 34 + idx * 16` for Stops; `mapX = 80, mapY = 74` for Check-Out; `v.mapZone.x/y` for single-stop visits) — **NOT by actual lat/lng projection**.
   - **External Google Maps Links Only:** `getGoogleMapsPointUrl` and `getGoogleMapsRouteUrl` generate outbound `https://maps.google.com/...` URLs.
   - **Straight-Line Distance Only:** `calculateDistanceKm` uses Haversine straight-line formula (`R = 6371`), not road distance or Google Directions API routing.

3. **Background Tracking & Live Manager Updates:**
   - **No Background Tracking:** There is no `watchPosition`, Service Worker, native mobile wrapper (React Native/Capacitor), or periodic heartbeat. Browser tabs cannot reliably track GPS in the background or when locked.
   - **No Live Manager Feed:** All state lives in browser `localStorage`. A manager on another computer/browser receives **zero** updates from an employee's device.

---

## 4. Comparison Table: Required Workflow vs. Existing Implementation

| Required capability | Existing implementation | Missing or incorrect | Required change |
|---|---|---|---|
| **A. Start of working day** (Check-in time, lat, lng, GPS accuracy) | `AttendancePage` & `VisitsPage` quick check-in capture `checkInTime` + `lat`/`lng`. | `pos.coords.accuracy` is discarded; `locationStatus` defaults to `'Verified'` in `checkInAttendance` if `gpsUnavailable` isn't explicitly passed. | Capture & store `accuracyMeters` (`pos.coords.accuracy`), device timestamp (ISO + timezone), and explicit `gpsSource`. |
| **B. Travel to each destination** (Departure/arrival time, GPS, accuracy, planned vs actual travel duration) | Multi-stop `FieldVisitStop` records `departedAt`, `arrivedAt`, `departureCoordinates`, `arrivalCoordinates`, `travelMinutes`, `distanceKm`. | Single-stop visits have **no travel leg** at all; no `plannedTravelMinutes` or planned-vs-actual comparison; no GPS accuracy; silent fallback to stale coordinates. | Unify single-stop & multi-stop under a `Journey` + `Stop` model; store `plannedArrivalTime`, `plannedTravelMinutes`, `accuracyMeters`, and flag fallback/missing GPS honestly. |
| **C. Customer meeting** (Meeting start/end time, purpose, discussion, standardized outcomes) | `Complete Stop Task` / `Complete Field Visit` capture outcome & remarks on completion. | **No "Start Meeting" action/timestamp**; single-stop and multi-stop have **two different outcome lists**, neither matching the required 6 outcomes (`Order Booked`, `Quotation Required`, `Follow-up Required`, `Customer Not Available`, `Meeting Rescheduled`, `Other`). | Add explicit `Start Meeting` (`meetingStartedAt`) → `End / Complete Meeting` (`meetingEndedAt`); standardize the 6 outcome options across all visits/stops. |
| **D. Break** (Start/end break, separate from travel & meeting time) | `Start Break` / `End Break` exist inside `Field Visit Details` drawer (multi-stop visits only). | Breaks are **attached to a `FieldVisitRecord`** instead of the employee's daily shift/journey, and are **not available** on single-stop visits or when no visit is open. | Move `Break` to the employee's daily `FieldJourney` / shift level so employees can start/end breaks between any stops. |
| **E. Multiple destinations** (Chronological journey history across stops) | `FieldVisitRecord.stops[]` supports ordered stops; `FieldMapPanel` plots `Movement Timeline`. | **Confusing dual model:** a `FieldVisitRecord` is tied to *one* `customerId` at the top level, yet `stops[]` are free-text `locationName` strings not linked to different customers or individual `Visit` outcomes/orders. | Separate **Daily Field Journey** (1 per employee/day, containing ordered `Stops` & `Breaks`) from **Visit** (1 appointment per customer stop). |
| **F. End of day** (Checkout time, GPS, complete daily activity & journey report) | `AttendancePage` has `Check Out` (`checkOutTime`, `checkOutCoordinates`); `VisitsPage` has CSV export of visits. | Checkout is not accessible on the Visits tab; no GPS accuracy on checkout; **no combined Daily Activity & Journey Report** (attendance + travel + meetings + breaks + outcomes). | Add End-of-Day Checkout summary & generate a unified Daily Journey Report (and add it to `ReportsPage.tsx`). |
| **G. Manager monitoring** (Last known location, accuracy, last update time, planned vs actual arrival, delays, durations, visit statuses, route & event history) | `FieldMapPanel` shows 1 employee's day on a static CSS grid; `VisitsPage` shows 4 KPI counts + visit table. | **No live team monitoring board** showing all active field reps' last known location, accuracy, and last ping time; no planned-vs-actual arrival/delay columns; `FieldMapPanel` uses synthetic coordinates (`fallbackCoordsFromZone`) and fake `%` positions. | Build a Manager Live / Latest Status view backed by a real `LocationEvent` append-only log, real map tiles (Leaflet/Google Maps), and planned-vs-actual delay calculations. |

---

## 5. Key Defects & Technical Limitations Summary
1. **Mock / Synthetic Coordinates Masked as Real:** `fallbackCoordsFromZone()` generates fake Bengaluru coordinates on the map when GPS is missing, and `VisitsPage` silently reuses old `visit.coordinates` / `todayMyRecord.coordinates` while keeping `locationStatus: 'Verified'`.
2. **Static Grid Map Instead of Real GIS Map:** `FieldMapPanel.tsx` draws pins using arbitrary percentages (`mapX`, `mapY`), so pin positions do **not** reflect real geographic distance or direction.
3. **Missing Event Timestamps & Accuracy:** No `meetingStartedAt`, no `accuracyMeters` (`pos.coords.accuracy`), and `CRM_TODAY_DATE` (`2026-12-10`) is hardcoded in `VisitsPage.tsx` (`getEffectiveStatus`) and `FieldMapPanel.tsx` (`selectedDate`), whereas `AttendancePage` uses `getTodayIsoDate()`.
4. **Dual Visit Execution Paths:** Single-stop visits (`Start Visit` → `Complete`) and multi-stop visits (`Start Journey` → `Start Travel` → `Mark Reached` → `Complete Task`) have different state transitions, different outcome dropdowns, and different break availability.
5. **No Backend Persistence & Browser Limitations:** Everything is stored in `localStorage`. Managers cannot see updates from another device, and web browsers throttle/stop geolocation when minimized or locked (requiring a native/hybrid mobile app for true background tracking).

---

## 6. Proposed Production-Level Workflow & Data Model

Keep these 6 domain concepts strictly separate:
1. **`Attendance` (1 per employee per day):** Shift `checkInTime` / `checkOutTime`, GPS + `accuracyMeters`, `locationStatus`, branch.
2. **`FieldJourney` (1 per field employee per day):** Daily route container (`employeeId`, `date`, `status: 'Not Started' | 'Active' | 'On Break' | 'Completed'`, `lastLocationEventId`, `totalDistanceKm`, `totalTravelMinutes`, `totalMeetingMinutes`, `totalBreakMinutes`).
3. **`Visit` (1 per planned customer/lead appointment):** `customerId`/`leadId`, `purpose`, `plannedDate`, `plannedTime`, `status: 'Planned' | 'In Progress' | 'Completed' | 'Missed' | 'Cancelled' | 'Rescheduled'`, and **`MeetingOutcome`** (`Order Booked`, `Quotation Required`, `Follow-up Required`, `Customer Not Available`, `Meeting Rescheduled`, `Other`, plus `discussionNotes`, `remarks`).
4. **`JourneyStop` (ordered leg inside `FieldJourney` linking to a `Visit`):** `sequence`, `visitId`, `plannedArrivalTime`, `plannedTravelMinutes`, `departedAt`, `arrivedAt`, `meetingStartedAt`, `meetingEndedAt`, `travelDurationMinutes`, `meetingDurationMinutes`, `delayMinutes`, `distanceKm`, `status: 'Pending' | 'In Transit' | 'Arrived' | 'In Meeting' | 'Completed' | 'Skipped'`.
5. **`BreakRecord` (inside `FieldJourney`):** `label`, `startedAt`, `endedAt`, `durationMinutes`, start/end `LocationEvent` IDs.
6. **`LocationEvent` (append-only immutable audit stream):** `{ id, tenantId, employeeId, journeyId?, visitId?, stopId?, eventType: 'check_in' | 'travel_start' | 'arrival' | 'meeting_start' | 'meeting_end' | 'break_start' | 'break_end' | 'check_out' | 'ping', timestampIso, lat, lng, accuracyMeters, captureStatus: 'Verified' | 'Low Accuracy' | 'Permission Denied' | 'Unavailable', source: 'web' | 'mobile' }`.

### Recommended UI Structure (Preserving Existing Tabs & Design System)
- **Attendance tab:** Shift Check-In / Check-Out (showing GPS lat/lng + `±Xm` accuracy), Attendance Log, Correction Requests.
- **Field Visits & Journey tab:**
  - *For Field Staff:* Top **Today's Journey** bar (`Check In` → `Active Stop` controls: `Start Travel` → `Mark Arrived` → `Start Meeting` → `Complete Meeting & Outcome` → `Start/End Break` → `Check Out`), plus scheduled visits list.
  - *For Managers:* **Team Journey Monitor** table (Rep, Current State, Last Known Location + `±Xm` accuracy + Last Update Time, Planned vs Actual Arrival / Delay, Completed/Pending/Missed counts) + Visits list.
- **Route Map & Timeline tab:** Real map widget (Leaflet/OSM or Google Maps JS SDK) plotting actual `LocationEvent` coordinates chronologically, paired with the unified `LocationEvent` timeline (Check-In → Travel → Arrival → Meeting → Break → Check-Out).

---

## 7. Backend, Mobile & Security Requirements
- **Backend API & DB (PostgreSQL + PostGIS or indexed `tenant_id, employee_id, timestamp_iso`):** REST/WebSocket endpoints for `POST /attendance/check-in`, `POST /journeys/events` (idempotent event ingestion), and `GET /journeys/live-monitor` (scoped by RBAC).
- **Mobile Background Tracking:** Web browsers cannot track GPS reliably when the screen is off or app is backgrounded. Continuous background pings require a native/React Native/Capacitor mobile client with OS foreground-service/location permissions and offline SQLite queue + retry sync.
- **Security, Privacy & Permissions:**
  - Enforce `tenantId` isolation on every query/event.
  - Respect `attendance` / `visits` scopes (`own`, `direct_reports`, `branch`, `company`) and `monitorActivity` / `viewAttendanceVisits` capabilities.
  - Stop location capture immediately on `check_out`; never capture GPS outside active shift hours; disclose GPS accuracy & consent clearly.

---

## 8. Phased Implementation Plan
- **Phase 1 — Data Model & GPS Accuracy Integrity:** Add `accuracyMeters`, `LocationEvent`, `meetingStartedAt`/`meetingEndedAt`, standardized 6 meeting outcomes, and remove silent coordinate fallbacks and hardcoded `CRM_TODAY_DATE` mismatches.
- **Phase 2 — Unified Journey / Stop / Break Execution Flow:** Unify single-stop & multi-stop visits into `FieldJourney` + `JourneyStop`, move Breaks to Journey level, and align `Attendance` Check-Out with Journey completion.
- **Phase 3 — Manager Monitoring & Daily Journey Reports:** Add planned-vs-actual arrival/delay metrics, last-known-location & accuracy table, and Daily Activity & Journey Report in `ReportsPage`.
- **Phase 4 — Backend Persistence, Real Map & Mobile Sync:** Replace `localStorage` with backend APIs, replace static CSS grid in `FieldMapPanel` with Leaflet/Google Maps, and integrate mobile foreground-service location pings.

---

## 9. Acceptance Criteria & Test Scenarios
1. **GPS Accuracy & Honest Failure:** Check-in, departure, arrival, meeting start/end, break, and checkout record real `lat`, `lng`, `accuracyMeters`, and ISO timestamp; denying permission records `Permission Denied` with `undefined` coordinates (never silently reusing stale/synthetic coordinates).
2. **Unified Journey Lifecycle:** Employee completes a 3-stop day (Travel → Arrival → Meeting Start → Meeting End with standardized outcome → Break → Next Stop → Check-Out) with separate `travelMinutes`, `meetingMinutes`, and `breakMinutes` summing accurately.
3. **Manager Visibility & Permissions:** Manager (`direct_reports`) sees only direct reports' live/latest locations, planned-vs-actual arrival delays, and chronological `LocationEvent` history; an Admin without `monitorActivity`/`viewAttendanceVisits` remains locked out.
