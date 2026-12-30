# Revised Production Architecture Plan: Multi-Customer, Multi-Stop Field Journey

**Status:** Revised Plan — Awaiting Explicit Approval (No source files modified)  
**Repository:** `resonira-saas-erp-prototype`  
**Scope:** Visits screen (`VisitsPage.tsx`), Plan Field Journey form, `FieldVisitRecord` / `FieldVisitStop` / `FieldVisitBreak` models, stop execution lifecycle, Calendar stop sync, GPS event capture, break management, delay calculation, and `FieldMapPanel.tsx`. *(Task Manager integration remains excluded.)*

---

## 1. Revised Data Model (`src/types/erp.ts`)

Extends the existing `FieldVisitRecord` (`tenantVisits`) cleanly so existing store actions, `localStorage` persistence, `FieldMapPanel`, and `CalendarPage` remain backward-compatible without creating a second visit system.

### Core Types & Identifiers
```ts
export type JourneyStatus =
  | 'Planned'
  | 'Started'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled'
  | 'Missed';

export type StopDestinationType =
  | 'Customer'
  | 'Lead'
  | 'Supplier'
  | 'Other Business Location';

export type StopExecutionStatus =
  | 'Planned'
  | 'Travel Started'
  | 'Arrived'
  | 'Meeting Started'
  | 'Meeting Completed'
  | 'Unable to Complete'
  | 'Skipped'
  | 'Cancelled'
  | 'Rescheduled';

export type GpsCaptureStatus =
  | 'Verified'
  | 'Low Accuracy'
  | 'Permission Denied'
  | 'GPS Unavailable';

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyMeters: number;       // Rounded metres from pos.coords.accuracy
  capturedAtIso: string;        // Device UTC ISO timestamp
  captureStatus: GpsCaptureStatus;
}

export interface JourneyEventLog {
  id: string;                   // Unique immutable event ID
  idempotencyKey: string;       // e.g. `${journeyId}:${stopId ?? 'journey'}:${eventType}:${sequenceOrTs}`
  tenantId: string;
  journeyId: string;
  stopId?: string;
  employeeId: string;
  eventType:
    | 'journey_planned'
    | 'journey_started'
    | 'journey_completed'
    | 'journey_cancelled'
    | 'stop_reordered'
    | 'stop_rescheduled'
    | 'travel_started'
    | 'stop_arrived'
    | 'meeting_started'
    | 'meeting_completed'
    | 'stop_exception'
    | 'break_started'
    | 'break_ended';
  occurredAtIso: string;
  occurredTimeLocal: string;    // HH:MM in tenant timezone
  actorName: string;
  gps?: GeoPoint;
  gpsStatus: GpsCaptureStatus | 'Not Required';
  details?: string;
}
```

### Clarifying `Delayed` (Separate Flag vs. Execution Status)
- **`isDelayed: boolean` + `delayMinutes?: number` should be a separate flag, NOT a replacement for `StopExecutionStatus`.**
- *Why:* If `Delayed` replaced `Arrived` or `Meeting Started`, the UI would lose whether the employee is currently *in transit*, *arrived*, or *in a meeting*. Keeping `status: StopExecutionStatus` for the step state and `isDelayed: boolean` + `delayMinutes: number` (plus optional `delayReason?: string`) allows a stop to be flagged `Delayed (+18m)` **while retaining** its real execution status (`Arrived`, `Meeting Started`, or `Meeting Completed`).

### `FieldVisitStop` (Child Stop Model)
```ts
export interface FieldVisitStop {
  id: string;                        // Unique stop ID (`stop-${uuid/base36}`)
  journeyId: string;                 // Parent FieldVisitRecord.id
  tenantId: string;                  // Explicit tenant isolation key
  sequence: number;                  // 1-based ordered stop index
  destinationType: StopDestinationType;
  customerId?: string;
  leadId?: string;
  destinationName: string;
  address: string;
  alternateAddressUsed?: boolean;
  contactPerson?: string;
  phone?: string;
  purpose: string;

  // Planned Schedule (Tenant Timezone)
  plannedDate: string;               // YYYY-MM-DD
  plannedArrivalTime: string;        // HH:MM
  estimatedMeetingMinutes?: number;
  instructions?: string;
  remarks?: string;

  // Execution Timestamps & GPS
  status: StopExecutionStatus;
  isDelayed?: boolean;
  delayMinutes?: number;
  delayReason?: string;
  exceptionReason?: string;

  departedAt?: string;               // HH:MM (tenant TZ)
  departedAtIso?: string;
  departureGps?: GeoPoint;
  departureGpsStatus?: GpsCaptureStatus;

  arrivedAt?: string;                // HH:MM (tenant TZ)
  arrivedAtIso?: string;
  arrivalGps?: GeoPoint;
  arrivalGpsStatus?: GpsCaptureStatus;

  meetingStartedAt?: string;         // HH:MM (tenant TZ)
  meetingStartedAtIso?: string;
  meetingEndedAt?: string;           // HH:MM (tenant TZ)
  meetingEndedAtIso?: string;
  meetingCompletionGps?: GeoPoint;
  meetingCompletionGpsStatus?: GpsCaptureStatus;

  travelMinutes?: number;            // Net of overlapping breaks
  meetingMinutes?: number;           // Net of overlapping breaks

  // Outcome
  outcome?: string;
  outcomeRemarks?: string;
  followUpRequired?: boolean;
  nextFollowUpDate?: string;

  // History
  reorderHistory?: Array<{ at: string; by: string; fromSeq: number; toSeq: number }>;
  rescheduleHistory?: Array<{ at: string; by: string; from: string; to: string; reason?: string }>;
}
```

### `FieldVisitBreak` (Journey-Level Break) & `FieldVisitRecord` (Parent Journey)
- `FieldVisitBreak`: `{ id, journeyId, label: string, reason?: string, startedAt: string, startedAtIso: string, endedAt?: string, endedAtIso?: string, durationMinutes?: number, startGps?: GeoPoint, endGps?: GeoPoint }`.
- `FieldVisitRecord`: Adds `tenantId`, `recordKind?: 'journey' | 'single_visit'`, `plannedDepartureTime?: string`, `startedAt?: string`, `startedAtIso?: string`, `startGps?: GeoPoint`, `startGpsStatus?: GpsCaptureStatus`, `completedAt?: string`, `completedAtIso?: string`, `endGps?: GeoPoint`, `endGpsStatus?: GpsCaptureStatus`, `eventLogs?: JourneyEventLog[]`, `processedEventKeys?: string[]` (for idempotency).
- Also extend `CrmActivityRecord` (`src/types/erp.ts`) with optional `linkedStopId?: string` so Calendar maps cleanly to individual stops.

---

## 2. Separation of Attendance Check-in vs. Journey Start

| Aspect | Attendance Check-In (`AttendancePage`) | Journey Start (`VisitsPage`) |
| :--- | :--- | :--- |
| **Business Meaning** | Employee's working-day start (shift begins). | Employee begins fieldwork travel from the planned origin (`startLocationName`). |
| **Trigger** | `Check In Now` on Attendance tab / shift banner. | `Start Journey` on a `Planned` journey. |
| **Record Updated** | `AttendanceRecord` (`checkInTime`, `coordinates`, `accuracyMeters`). | `FieldVisitRecord` (`status: 'Started'`, `startedAt`, `startedAtIso`, `startGps`). |
| **Strict Rule** | **Attendance Check-In never sets `startedAt` or `startGps` on a Journey, and Journey Start never substitutes for Attendance Check-In.** (If `visitActionsGated` is active for field staff, Check-In is still required first, after which the rep explicitly taps `Start Journey` when departing.) |

---

## 3. Revised Journey & Stop Lifecycles

### Journey Lifecycle
- `Planned` → `Started` (rep clicks `Start Journey`, capturing origin departure time + GPS) → `In Progress` (first stop transitions to `Travel Started` or `Arrived`) → `Completed` (rep clicks `Complete Journey` once all stops are in a terminal state: `Meeting Completed`, `Unable to Complete`, `Skipped`, or `Cancelled`).
- Exceptions: `Cancelled`, `Missed` (`plannedDate < getTenantTodayDate(tenant.timezone)` while still `Planned`).

### Stop Execution Lifecycle (Strict Linear Sequence)
```
Planned ──▶ Travel Started ──▶ Arrived ──▶ Meeting Started ──▶ Meeting Completed
```
- **Exception States:** `Unable to Complete`, `Skipped`, `Cancelled`, `Rescheduled` (all require `exceptionReason`).
- **`Delayed` Flag:** Set automatically (`isDelayed = true`, `delayMinutes = actualArrival - plannedArrival`) whenever `arrivedAt > plannedArrivalTime`, regardless of whether the stop is currently `Arrived`, `Meeting Started`, or `Meeting Completed`.
- **Mandatory Meeting Completion:** `Complete Meeting` requires both **Outcome** (one of the 8 standardized values) and **Remarks**.
- **No Auto-Completion of Journey:** Completing Stop 1 (`Meeting Completed`) **never** marks the parent Journey `Completed` — the employee returns to the Journey view to take a break or start travel to Stop 2, and explicitly completes the Journey at the end.

---

## 4. Calendar Integration Design (No Task Manager Integration)

- **Current Mechanism (`useAppStore.ts` `upsertFieldVisit`, lines 3024–3074 & `CalendarPage.tsx`, lines 1092–1101):**
  - `upsertFieldVisit` creates/updates `CrmActivityRecord` entries in `s.activities[tid]` with `type: 'visit'`, `eventCategory: 'Field visit'`, and `linkedVisitId`.
- **Revised Stop-Level Calendar Sync:**
  1. **One Calendar Event Per Planned Stop:** When a Journey with N stops is saved or updated, `upsertFieldVisit` writes **1 `CrmActivityRecord` per stop** using deterministic ID `${tid}-act-vis-${visit.id}-${stop.id}` with `linkedVisitId: visit.id` and `linkedStopId: stop.id`.
  2. **Per-Stop Metadata on Calendar:** Each Calendar event displays that stop's `destinationName` (Customer/Lead/Supplier), `address`, `purpose`, `employeeName`, `plannedDate`, and `plannedArrivalTime` (with stop status mapped: `Meeting Completed` → `'Completed'`, `Cancelled`/`Skipped` → `'Cancelled'`, otherwise `'Scheduled'`).
  3. **Duplicate & Orphan Prevention:** Before updating `s.activities[tid]`, filter out any existing `a.linkedVisitId === visit.id` whose `a.linkedStopId` is no longer in `visit.stops` (handling removed stops or legacy migration), and upsert matching `(linkedVisitId, linkedStopId)` entries in place.
  4. **Editing / Rescheduling / Cancelling:** Updating, rescheduling, or cancelling a stop (or the parent journey) immediately updates or cancels its exact Calendar event(s). Clicking the Calendar event opens the Visit/Journey drawer directly via `?tab=visits&visitId=${visit.id}`.

---

## 5. Route Planning, Time & Delay Calculations

### Clear Separation of Time Metrics
1. **Planned Departure:** `journey.plannedDepartureTime` (entered by manager).
2. **Planned Arrival per Stop:** `stop.plannedArrivalTime` (entered manually by manager until a road-routing API is connected; **zero fabricated road distances or traffic ETAs**).
3. **Actual Departure:** `journey.startedAt` (for Stop 1 leg from origin) or previous stop's `meetingEndedAt` / current stop's `departedAt`.
4. **Actual Arrival:** `stop.arrivedAt` (when rep taps `Mark Arrived`).
5. **Actual Meeting Start & Completion:** `stop.meetingStartedAt` → `stop.meetingEndedAt`.
6. **Break Duration:** Sum of `(break.endedAt - break.startedAt)` across `journey.breaks[]`.

### Tenant Timezone & Delay Calculation
- Use `src/utils/date.ts` (`getTenantTodayDate(tenant.timezone)` + a new `getTenantCurrentTimeHHMM(tenant.timezone)` using `Intl.DateTimeFormat`) so all dates and `HH:MM` timestamps are evaluated in the **tenant's configured timezone** (eliminating hardcoded `CRM_TODAY_DATE` mismatches).
- **Arrival Delay Formula:**
  `delayMinutes = toMinutes(stop.arrivedAt) - toMinutes(stop.plannedArrivalTime)`
  - If `delayMinutes > 0`: `stop.isDelayed = true`, `stop.delayMinutes = delayMinutes` (displayed as `+18m Delayed`).
  - If `delayMinutes <= 0`: `stop.isDelayed = false`, `stop.delayMinutes = 0` (`On Time`).

---

## 6. Break Management Workflow

- **Journey-Level Breaks:** Breaks sit on `FieldVisitRecord.breaks[]` and are accessible in the Journey execution panel whenever the Journey is `Started` or `In Progress` and no stop is actively `In Transit` or `Meeting Started`.
- **Actions:** `Start Break` (select label/reason e.g. `Lunch Break`, `Tea / Short Break`, `Fuel / Vehicle`, `Other` + optional remarks) and `End Break`.
- **Data Recorded:** `startedAt`, `startedAtIso`, `endedAt`, `endedAtIso`, `durationMinutes`, optional `startGps` / `endGps`, and immutable `break_started` / `break_ended` entries in `eventLogs`.
- **Impact on Travel & Meeting Durations:**
  - Because breaks cannot overlap an active meeting, `meetingMinutes = diffMinutes(meetingStartedAt, meetingEndedAt)`.
  - If a rep pauses for a break between stops (or after a stop before starting travel to the next stop), break minutes are tracked in `totalBreakMinutes` and **excluded** from `travelMinutes` (any break window overlapping `[departedAt, arrivedAt]` is subtracted so travel time reflects actual transit).

---

## 7. GPS Event Architecture & Audit Reliability

1. **Honest `captureBrowserGps()` (`src/utils/gps.ts`):**
   - Returns `{ coordinates: { lat, lng }, accuracyMeters, capturedAtIso, captureStatus, permissionDenied, unavailable }`.
   - `accuracyMeters <= 100` → `'Verified'`; `accuracyMeters > 100` → `'Low Accuracy'`; denied → `'Permission Denied'`; hardware/timeout → `'GPS Unavailable'`.
2. **Strict No-Fabrication Rule:**
   - **Never** copy `AttendanceRecord.coordinates`, planned customer coordinates, or `fallbackCoordsFromZone()` onto any Journey/Stop/Break GPS field.
   - If GPS capture fails, store `gps: undefined` and `gpsStatus: 'Permission Denied' | 'GPS Unavailable'`, notify the rep, and offer **Retry GPS** or **Proceed with GPS Flag** (logged honestly in `eventLogs`).
3. **Duplicate-Event Protection (Idempotency):**
   - Each Journey maintains `processedEventKeys: string[]` and `savingGps` UI lock.
   - Before applying any transition (`travel_started`, `stop_arrived`, `meeting_started`, `meeting_completed`, `break_started`, `break_ended`), check `processedEventKeys` and validate the allowed state transition (`Planned → Travel Started → Arrived → Meeting Started → Meeting Completed`) so double-clicks cannot record duplicate events.

---

## 8. Production Boundaries (Levels A, B, and C)

| Level | Architecture | Capabilities & Explicit Limitations |
| :--- | :--- | :--- |
| **A. Current Frontend / `localStorage` Prototype** | React + Zustand `persist` (`localStorage`) + Browser Geolocation API (`getCurrentPosition`). | • Event-based GPS at button clicks only.<br>• Data stored only in the local browser.<br>• **No** cross-device live manager sync.<br>• **No** background GPS when tab is minimized/closed.<br>• **No** road routing API. |
| **B. Backend-Powered Multi-Device Sync** | REST/GraphQL API + PostgreSQL/PostGIS + WebSockets/SSE + Google Maps Directions/JS SDK. | • Required for managers on desktop to see field reps' updates live across devices.<br>• Server-side idempotency (`idempotencyKey`), immutable `journey_events` table, and proxied road-routing ETA. |
| **C. Mobile / Hybrid App (`React Native` / `Capacitor`)** | Native mobile client with OS foreground service & background location permissions + offline SQLite queue. | • Required for continuous background GPS tracking when the phone screen is locked or app is backgrounded.<br>• Requires explicit employee consent, battery-optimized ping intervals, and automatic stop-at-checkout enforcement. |

---

## 9. Proposed Plan Field Journey Form & Parent-Child Visits Table

- **Plan Field Journey Form:**
  - *Journey Info:* Assigned Employee, Journey Date (`getTenantTodayDate`), Starting Location, Planned Departure Time, General Remarks.
  - *Ordered Stops (`+ Add Stop`, `↑`/`↓` reorder, Remove):* Stop #, Destination Type (`Customer` | `Lead` | `Supplier` | `Other Business Location`), Customer/Lead selector (auto-fills Name, Address, Contact, Phone + *"Use alternate address"* toggle), Purpose, Planned Arrival Time, Est. Meeting Duration, Instructions, Stop Remarks.
  - *Route Preview:* Ordered origin → stops timeline with planned times and honest *"Road ETA requires Directions API"* note.
- **Visits Table (Parent-Child):**
  - *Parent Row:* Expand toggle (`▸`/`▾`), Journey Date, Employee, Starting Location, Stops Count + Destination Summary, Planned Start, Journey Status, View Journey (`Eye`).
  - *Expanded Child-Stop Sub-Table:* `#`, `Customer / Destination`, `Address`, `Purpose`, `Planned Arrival`, `Actual Arrival` (with `+Xm` delay pill), `Status`, `Outcome`.
  - *Search & Export:* Search matches parent or any child stop; CSV export writes 1 row per stop with parent journey columns repeated.

---

## 10. Revised Phased Implementation Plan & Acceptance Criteria

### Phase 1 — Data Model, Timezone Utilities, GPS Accuracy & Migration
- Update `src/types/erp.ts`, `src/utils/date.ts` (`getTenantCurrentTimeHHMM`), `src/utils/gps.ts` (`accuracyMeters`, `captureStatus`, no silent fallback), and `useAppStore.ts` (`normalizeFieldVisitRecord` in `persist.merge` + stop-level `CrmActivityRecord` Calendar sync).
- **Acceptance Criteria:** Existing `localStorage` visits migrate cleanly; `captureBrowserGps` returns `accuracyMeters` or honest failure; Calendar sync creates 1 event per stop with zero duplicates.

### Phase 2 — Plan Field Journey Form & Route Preview
- Refactor the Plan/Edit drawer in `VisitsPage.tsx` into `Plan Field Journey` with Journey Info, Ordered Stops (Customer/Lead/Supplier/Other, auto-fill + alternate address, reorder `↑`/`↓`), and Route Preview.
- **Acceptance Criteria:** Manager can plan a 3-stop multi-customer journey (e.g., Karimnagar → ABC Textiles → Horizon Ltd → Apex Engineering), reorder stops, save, and see all 3 stops synced as distinct Calendar events.

### Phase 3 — Parent-Child Visits Table, Filtering & Stop-Level CSV Export
- Implement expandable parent Journey rows with child Stop sub-tables, search across child stops, and stop-level CSV export.
- **Acceptance Criteria:** Table shows 1 clean parent row per journey, expands inline to show child stops, filters accurately, and exports 1 row per stop.

### Phase 4 — Unified Stop Execution, Breaks, Outcomes, Delay & Manager Monitoring
- Implement `Start Journey` (separate from Attendance Check-In), strict stop lifecycle (`Travel Started → Arrived → Meeting Started → Meeting Completed` + exceptions), Journey-level Breaks, standardized 8 outcomes, tenant-timezone delay calculation, `FieldMapPanel.tsx` accuracy/honest-GPS updates, and Manager monitoring summary.
- **Acceptance Criteria:** Rep completes a multi-stop journey with separate Check-In vs. Journey Start, break deduction, delay flag, and GPS accuracy; Manager sees planned vs. actual arrivals, durations, outcomes, and event log; `npm run build` and browser E2E checks pass.
