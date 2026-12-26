import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const ts = req('./node_modules/typescript/lib/typescript.js');

const MOBILE_ROOT = process.cwd();
const SRC_ROOT = path.join(MOBILE_ROOT, 'src');

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'expo-location' || request === 'react-native') {
    return request;
  }
  if (request.startsWith('@/')) {
    const base = path.join(SRC_ROOT, request.slice(2));
    for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
      if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
        return base + ext;
      }
    }
  }
  return origResolve.call(this, request, parent, isMain, options);
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'expo-location') {
    return {
      PermissionStatus: { GRANTED: 'granted' },
      Accuracy: { Balanced: 3, High: 5 },
    };
  }
  if (request === 'react-native') {
    return {
      Linking: { canOpenURL: async () => true, openURL: async () => {} },
      Platform: { OS: 'android' },
      StyleSheet: { create: (x) => x },
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

const require = req;
for (const ext of ['.ts', '.tsx']) {
  require.extensions[ext] = (mod, filename) => {
    const src = fs.readFileSync(filename, 'utf8');
    const out = ts.transpileModule(src, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        strict: false,
      },
    });
    mod._compile(out.outputText, filename);
  };
}

const {
  buildRouteTimeline,
  calculateDistanceKm,
  computeRouteCounts,
  computeRouteMetrics,
  dedupeConsecutiveCoordinates,
  formatElapsedDuration,
  getRouteGoogleMapsUrl,
  getSelectableRouteEmployees,
  isValidCoordinate,
  isValidRouteTimeHHMM,
  parseRouteTimestampMs,
  zonedWallTimeToUtcMs,
} = require('./src/utils/routeMap.ts');
const { getTodayIsoDate } = require('./src/utils/date.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. GPS validation
await test('1. isValidCoordinate validates real coordinates and rejects invalid values', () => {
  assert.equal(isValidCoordinate({ lat: 12.9716, lng: 77.5946 }), true);
  assert.equal(isValidCoordinate({ lat: -90, lng: 180 }), true);
  assert.equal(isValidCoordinate({ lat: 91, lng: 77.5 }), false);
  assert.equal(isValidCoordinate({ lat: 12.9, lng: -181 }), false);
  assert.equal(isValidCoordinate({ lat: NaN, lng: 77.5 }), false);
  assert.equal(isValidCoordinate({ lat: Infinity, lng: 77.5 }), false);
  assert.equal(isValidCoordinate({ lat: '12.9', lng: 77.5 }), false);
  assert.equal(isValidCoordinate(null), false);
  assert.equal(isValidCoordinate(undefined), false);
});

// 2. Employee scope & explicit tenant isolation
await test('2. getSelectableRouteEmployees enforces tenantId, active status, SE self-only, and SM direct reports', () => {
  const emps = [
    { id: 'se1', status: 'active', tenantId: 'alpha', roleCategory: 'field_sales_executive' },
    { id: 'se2', status: 'active', tenantId: 'alpha', roleCategory: 'field_sales_executive' },
    { id: 'se3', status: 'inactive', tenantId: 'alpha', roleCategory: 'field_sales_executive' },
    { id: 'beta1', status: 'active', tenantId: 'beta', roleCategory: 'field_sales_executive' },
    { id: 'missing1', status: 'active' },
    { id: 'sm1', status: 'active', tenantId: 'alpha', roleCategory: 'sales_manager' },
  ];

  // Sales Executive own scope
  assert.deepEqual(
    getSelectableRouteEmployees(emps, { id: 'se1', roleCategory: 'field_sales_executive' }, 'own', [], false, 'alpha').map((e) => e.id),
    ['se1']
  );

  // Sales Manager direct reports scope
  assert.deepEqual(
    getSelectableRouteEmployees(emps, { id: 'sm1', roleCategory: 'sales_manager' }, 'direct_reports', ['se1'], true, 'alpha').map((e) => e.id),
    ['se1', 'sm1']
  );

  // Company scope still rejects cross-tenant, inactive, and missing tenantId
  assert.deepEqual(
    getSelectableRouteEmployees(emps, { id: 'sm1', roleCategory: 'company_super_admin' }, 'company', [], true, 'alpha').map((e) => e.id),
    ['se1', 'se2', 'sm1']
  );

  // Missing tenantId returns []
  assert.deepEqual(
    getSelectableRouteEmployees(emps, { id: 'sm1', roleCategory: 'company_super_admin' }, 'company', [], true, null),
    []
  );
});

// 3. Haversine distance calculations
await test('3. calculateDistanceKm computes known Haversine distances accurately and handles identical/invalid points', () => {
  // Bengaluru (12.9716, 77.5946) to Mysuru (12.2958, 76.6394) ≈ 128.1 km straight-line
  const blr = { lat: 12.9716, lng: 77.5946 };
  const mys = { lat: 12.2958, lng: 76.6394 };
  const d = calculateDistanceKm(blr, mys);
  assert.ok(d !== null && Math.abs(d - 128.1) < 1.5, `Expected ~128.1 km, got ${d}`);

  // Identical coordinates -> 0 km
  assert.equal(calculateDistanceKm(blr, blr), 0);

  // Invalid coordinates -> null
  assert.equal(calculateDistanceKm(blr, null), null);
  assert.equal(calculateDistanceKm({ lat: 999, lng: 0 }, mys), null);
});

// 4. Consecutive duplicate coordinate deduplication (preserves non-consecutive revisits)
await test('4. dedupeConsecutiveCoordinates removes consecutive duplicates while preserving revisits', () => {
  const a = { lat: 12.97, lng: 77.59 };
  const b = { lat: 12.98, lng: 77.60 };
  assert.deepEqual(dedupeConsecutiveCoordinates([a, a, b, b, a]), [a, b, a]);
  assert.deepEqual(dedupeConsecutiveCoordinates([{ lat: 999, lng: 0 }, a, a]), [a]);
});

// 5. Route timeline, total distance, elapsed span, per-point deltas, Google Maps URL & empty route
await test('5. buildRouteTimeline, computeRouteMetrics, and getRouteGoogleMapsUrl compute honest metrics', () => {
  const date = '2026-12-25';
  const ptA = { lat: 12.9716, lng: 77.5946 };
  const ptB = { lat: 12.9352, lng: 77.6245 };
  const ptC = { lat: 12.9141, lng: 77.6412 };

  const timeline = buildRouteTimeline({
    employeeId: 'se1',
    selectedDate: date,
    referenceDate: date,
    timeZone: 'Asia/Kolkata',
    attendance: [
      {
        id: 'att1',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        branchName: 'HQ',
        date,
        checkInTime: '09:00',
        checkOutTime: '12:20',
        status: 'Present',
        locationStatus: 'Verified',
        coordinates: ptA,
        checkOutCoordinates: ptC,
        accuracyMeters: 15,
      },
    ],
    visits: [
      {
        id: 'v1',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        customerName: 'Royal Looms',
        purpose: 'Demo',
        plannedDate: date,
        plannedTime: '10:00',
        actualTime: '10:15',
        status: 'Completed',
        mapZone: { x: 40, y: 50, label: 'Koramangala' },
        coordinates: ptB,
        locationStatus: 'Verified',
      },
      {
        id: 'v2-dup',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        customerName: 'Royal Annex',
        purpose: 'Follow-up',
        plannedDate: date,
        plannedTime: '10:30',
        actualTime: '10:45',
        status: 'Completed',
        mapZone: { x: 42, y: 52, label: 'Koramangala' },
        coordinates: ptB, // consecutive duplicate
        locationStatus: 'Verified',
      },
      {
        id: 'v3-nogps',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        customerName: 'Silk Plaza',
        purpose: 'Intro',
        plannedDate: date,
        plannedTime: '11:30',
        status: 'Planned',
        mapZone: { x: 60, y: 60, label: 'HSR' },
      },
      {
        id: 'v-cancelled',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        customerName: 'Skip Me',
        purpose: 'Intro',
        plannedDate: date,
        plannedTime: '11:00',
        status: 'Cancelled',
        mapZone: { x: 50, y: 50, label: 'Skip' },
        coordinates: ptA,
      },
    ],
  });

  // Chronological order, Cancelled excluded
  assert.equal(timeline.length, 5);
  assert.deepEqual(timeline.map((s) => s.time), ['09:00', '10:15', '10:45', '11:30', '12:20']);

  // Per-point deltas: first point undefined, no-GPS visit has no distanceFromPreviousKm
  assert.equal(timeline[0].distanceFromPreviousKm, undefined);
  assert.equal(timeline[0].minutesFromPrevious, undefined);
  assert.ok(typeof timeline[1].distanceFromPreviousKm === 'number' && timeline[1].distanceFromPreviousKm > 0);
  assert.equal(timeline[1].minutesFromPrevious, 75);
  assert.equal(timeline[2].distanceFromPreviousKm, 0); // consecutive duplicate GPS
  assert.equal(timeline[3].distanceFromPreviousKm, undefined); // missing GPS

  const metrics = computeRouteMetrics(timeline);
  assert.equal(metrics.totalPoints, 5);
  assert.equal(metrics.gpsPoints, 4);
  assert.equal(metrics.elapsedMinutes, 200); // 09:00 -> 12:20
  assert.equal(formatElapsedDuration(metrics.elapsedMinutes), '3 hr 20 min');

  const expectedTotal =
    (calculateDistanceKm(ptA, ptB) ?? 0) + (calculateDistanceKm(ptB, ptC) ?? 0);
  assert.ok(Math.abs(metrics.totalDistanceKm - expectedTotal) < 0.05);

  const counts = computeRouteCounts(timeline);
  assert.deepEqual(counts, { totalPoints: 5, gpsPoints: 4 });

  // Google Maps URL deduplicates consecutive ptB
  const url = getRouteGoogleMapsUrl(timeline);
  assert.ok(url && url.includes('origin=12.9716%2C77.5946'));
  assert.ok(url.includes('destination=12.9141%2C77.6412'));
  assert.ok(url.includes('waypoints=12.9352%2C77.6245'));
  assert.equal(url.includes('%7C'), false, 'Duplicate consecutive waypoint should be removed');

  // Empty route & invalid timestamps
  assert.deepEqual(computeRouteMetrics([]), {
    totalPoints: 0,
    gpsPoints: 0,
    totalDistanceKm: null,
    elapsedMinutes: null,
  });
  assert.equal(getRouteGoogleMapsUrl([]), null);
  assert.equal(isValidRouteTimeHHMM('09:00'), true);
  assert.equal(isValidRouteTimeHHMM('25:99'), false);
  assert.equal(formatElapsedDuration(null), '—');
  assert.equal(formatElapsedDuration(45), '45 min');
});

// 6. Timezone & static screen wiring check (UI rendering/taps NOT executed in Node)
await test('6. Timezone helper and RouteMapScreen wiring verified', () => {
  assert.match(getTodayIsoDate('Asia/Kolkata'), /^\d{4}-\d{2}-\d{2}$/);
  const src = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/sales-executive/activities/RouteMapScreen.tsx'),
    'utf8'
  );
  assert.ok(src.includes('getTodayIsoDate(tenant?.timezone)'));
  assert.ok(src.includes('timeZone={tenant?.timezone}'));
  assert.ok(src.includes('tenant?.id ?? null'));
  assert.ok(src.includes('Estimated Point-to-Point Distance'));
  assert.ok(src.includes('Elapsed Route Span'));
  assert.ok(src.includes('not actual road-driving distance'));
  assert.ok(src.includes('(Read-only)'));
  assert.ok(src.includes('computeRouteMetrics'));
  assert.ok(src.includes('prevTenantIdRef'));
  assert.ok(src.includes('found.tenantId === activeTenantId'));
});

// 7. Overnight / cross-midnight / multi-day duration & per-point deltas (runtime)
await test('7. Overnight cross-midnight (23:30 -> 01:15), multi-day, invalid/missing/duplicate timestamps, and bare HH:MM safety', () => {
  const date = '2026-12-24';
  const ptA = { lat: 12.9716, lng: 77.5946 };
  const ptB = { lat: 12.9352, lng: 77.6245 };

  // Cross-midnight attendance via checkInLocation.capturedAt & checkOutLocation.capturedAt
  const overnightTimeline = buildRouteTimeline({
    employeeId: 'se1',
    selectedDate: date,
    referenceDate: date,
    attendance: [
      {
        id: 'att-overnight',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        branchName: 'HQ',
        date,
        checkInTime: '23:30',
        checkOutTime: '01:15',
        status: 'Present',
        locationStatus: 'Verified',
        coordinates: ptA,
        checkOutCoordinates: ptB,
        checkInLocation: { capturedAt: '2026-12-24T23:30:00Z', locationStatus: 'Verified', addressStatus: 'resolved' },
        checkOutLocation: { capturedAt: '2026-12-25T01:15:00Z', locationStatus: 'Verified', addressStatus: 'resolved' },
      },
    ],
    visits: [],
  });

  assert.equal(overnightTimeline.length, 2);
  assert.equal(overnightTimeline[0].kind, 'checkin');
  assert.equal(overnightTimeline[1].kind, 'checkout');
  assert.equal(overnightTimeline[0].minutesFromPrevious, undefined);
  assert.equal(overnightTimeline[1].minutesFromPrevious, 105);
  const overnightMetrics = computeRouteMetrics(overnightTimeline);
  assert.equal(overnightMetrics.elapsedMinutes, 105);
  assert.equal(formatElapsedDuration(overnightMetrics.elapsedMinutes), '1 hr 45 min');

  // Multi-day duration with complete ISO timestamps
  const multiDay = computeRouteMetrics([
    {
      id: 'm1', kind: 'checkin', time: '09:00', title: 'Start', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 16, mapY: 24, usedSchematicFallback: true,
      timestampMs: parseRouteTimestampMs('2026-12-24T09:00:00Z'),
    },
    {
      id: 'm2', kind: 'checkout', time: '10:30', title: 'End', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 84, mapY: 76, usedSchematicFallback: true,
      timestampMs: parseRouteTimestampMs('2026-12-26T10:30:00Z'),
    },
  ]);
  assert.equal(multiDay.elapsedMinutes, 2970);

  // Duplicate timestamps -> 0 min (never negative)
  const dup = computeRouteMetrics([
    {
      id: 'd1', kind: 'checkin', time: '10:00', title: 'A', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 16, mapY: 24, usedSchematicFallback: true,
      timestampMs: parseRouteTimestampMs('2026-12-25T10:00:00Z'),
    },
    {
      id: 'd2', kind: 'checkout', time: '10:00', title: 'B', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 84, mapY: 76, usedSchematicFallback: true,
      timestampMs: parseRouteTimestampMs('2026-12-25T10:00:00Z'),
    },
  ]);
  assert.equal(dup.elapsedMinutes, 0);

  // Bare HH:MM records without date context / timestampMs -> safe null (never invent date)
  const bare = computeRouteMetrics([
    {
      id: 'b1', kind: 'checkin', time: '23:30', title: 'A', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 16, mapY: 24, usedSchematicFallback: true,
    },
    {
      id: 'b2', kind: 'checkout', time: '01:15', title: 'B', subtitle: '', employeeName: 'E',
      statusLabel: 'Present', statusTone: 'success', mapX: 84, mapY: 76, usedSchematicFallback: true,
    },
  ]);
  assert.equal(bare.elapsedMinutes, null);

  // Invalid / missing timestamps & missing/invalid timezones
  assert.equal(parseRouteTimestampMs('not-a-timestamp', 'bad', '2026-12-25', 'Asia/Kolkata'), undefined);
  assert.equal(parseRouteTimestampMs(undefined, '10:00', undefined, 'Asia/Kolkata'), undefined);
  assert.equal(parseRouteTimestampMs(undefined, '25:99', '2026-12-25', 'Asia/Kolkata'), undefined);
  assert.equal(parseRouteTimestampMs(undefined, '10:00', '2026-12-25', undefined), undefined);
  assert.equal(parseRouteTimestampMs(undefined, '10:00', '2026-12-25', 'Invalid/Zone'), undefined);
  assert.ok(typeof parseRouteTimestampMs(undefined, '10:00', '2026-12-25', 'Asia/Kolkata') === 'number');
});

// 8. Critical mixed UTC capturedAt + tenant-local wall-clock HH:MM (Asia/Kolkata), DST & non-whole-hour offsets
await test('8. Mixed Asia/Kolkata UTC capturedAt (03:30Z = 09:00 IST) + Field Visit 10:00 IST = 60 min (never 390 min), plus DST & offsets', () => {
  const mixedTimeline = buildRouteTimeline({
    employeeId: 'se1',
    selectedDate: '2026-12-25',
    referenceDate: '2026-12-25',
    timeZone: 'Asia/Kolkata',
    attendance: [
      {
        id: 'att-ist',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        branchName: 'HQ',
        date: '2026-12-25',
        checkInTime: '09:00',
        status: 'Present',
        locationStatus: 'Verified',
        coordinates: { lat: 12.9716, lng: 77.5946 },
        checkInLocation: {
          capturedAt: '2026-12-25T03:30:00.000Z', // 09:00 IST
          locationStatus: 'Verified',
          addressStatus: 'resolved',
        },
      },
    ],
    visits: [
      {
        id: 'vis-ist',
        employeeId: 'se1',
        employeeName: 'Siddharth',
        customerName: 'Royal Looms',
        purpose: 'Demo',
        plannedDate: '2026-12-25',
        plannedTime: '10:00', // 10:00 IST = 04:30Z
        status: 'Planned',
        mapZone: { x: 40, y: 50, label: 'Central' },
        coordinates: { lat: 12.9352, lng: 77.6245 },
      },
    ],
  });

  assert.equal(mixedTimeline.length, 2);
  assert.equal(mixedTimeline[0].kind, 'checkin');
  assert.equal(mixedTimeline[1].kind, 'visit');
  assert.equal(mixedTimeline[1].minutesFromPrevious, 60);
  const mixedMetrics = computeRouteMetrics(mixedTimeline);
  assert.equal(mixedMetrics.elapsedMinutes, 60);
  assert.equal(formatElapsedDuration(mixedMetrics.elapsedMinutes), '1 hr 00 min');

  // Non-whole-hour offset: Asia/Kathmandu (+05:45) -> 10:00 = 04:15Z
  assert.equal(
    zonedWallTimeToUtcMs('2026-12-25', '10:00', 'Asia/Kathmandu'),
    Date.parse('2026-12-25T04:15:00.000Z')
  );

  // Tenant-local date around UTC midnight: 2026-12-25 00:30 IST = 2026-12-24 19:00Z
  assert.equal(
    zonedWallTimeToUtcMs('2026-12-25', '00:30', 'Asia/Kolkata'),
    Date.parse('2026-12-24T19:00:00.000Z')
  );

  // DST spring-forward nonexistent time in America/New_York (2026-03-08 02:30 does not exist) -> undefined
  assert.equal(zonedWallTimeToUtcMs('2026-03-08', '02:30', 'America/New_York'), undefined);

  // DST standard vs daylight offset in America/New_York
  assert.equal(
    zonedWallTimeToUtcMs('2026-01-15', '10:00', 'America/New_York'),
    Date.parse('2026-01-15T15:00:00.000Z') // EST (-05:00)
  );
  assert.equal(
    zonedWallTimeToUtcMs('2026-07-15', '10:00', 'America/New_York'),
    Date.parse('2026-07-15T14:00:00.000Z') // EDT (-04:00)
  );
});

console.log(`\nALL ${passed}/${passed} ROUTE MAP VERIFICATION TESTS PASSED`);
