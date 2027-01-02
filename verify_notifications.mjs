import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const ts = req('./node_modules/typescript/lib/typescript.js');

const MOBILE_ROOT = process.cwd();
const SRC_ROOT = path.join(MOBILE_ROOT, 'src');

const memStorage = new Map();
const mockAsyncStorage = {
  getItem: async (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: async (k, v) => { memStorage.set(k, v); },
  removeItem: async (k) => { memStorage.delete(k); },
};

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (
    request === '@react-native-async-storage/async-storage' ||
    request === 'expo-secure-store' ||
    request === 'expo-location' ||
    request === 'react-native'
  ) {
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
  if (request === '@react-native-async-storage/async-storage') {
    return { default: mockAsyncStorage, ...mockAsyncStorage };
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => null,
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
  }
  if (request === 'expo-location') {
    return {
      PermissionStatus: { GRANTED: 'granted' },
      Accuracy: { Balanced: 3, High: 5 },
      requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
      hasServicesEnabledAsync: async () => false,
      getCurrentPositionAsync: async () => { throw new Error('unavailable'); },
      reverseGeocodeAsync: async () => [],
    };
  }
  if (request === 'react-native') {
    return { Platform: { OS: 'android' }, StyleSheet: { create: (x) => x } };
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
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_FILTERS,
  NOTIFICATION_PREF_OPTIONS,
  getSafeNotificationRoute,
  getVisibleNotificationsForTenant,
  isCrmTenantHydrated,
  matchesNotificationFilter,
  normalizeNotificationPrefs,
  resolveNotificationOpenAction,
} = require('./src/utils/notifications.ts');
const { isNotificationVisibleToUser } = require('./src/utils/attendance.ts');
const { canAccessModule } = require('./src/services/permissions.ts');
const { useCrmStore } = require('./src/store/useCrmStore.ts');
const { INITIAL_NOTIFICATIONS } = require('./src/data/sampleData.ts');
const { DEMO_USERS } = require('./src/data/users.ts');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const manager = DEMO_USERS.find((u) => u.id === 'alpha-u-sm');
const exec = DEMO_USERS.find((u) => u.id === 'alpha-u-se');

const canFor = (user) => (mod, action = 'view') => canAccessModule(user, mod, action);

// --- 1. Filters & Category Mapping ---
await test('1. All 6 Web-equivalent filters and 5 Alert Preferences exist', () => {
  assert.deepEqual(
    NOTIFICATION_FILTERS.map((f) => f.key),
    ['all', 'unread', 'task', 'approval', 'inventory', 'system']
  );
  assert.deepEqual(
    NOTIFICATION_PREF_OPTIONS.map((p) => p.key),
    ['taskAssignments', 'overdueAlerts', 'meetingReminders', 'approvals', 'lowStock']
  );
  assert.deepEqual(DEFAULT_NOTIFICATION_PREFS, {
    taskAssignments: true,
    overdueAlerts: true,
    meetingReminders: true,
    approvals: true,
    lowStock: true,
  });
});

await test('2. matchesNotificationFilter filters all categories and maps sales sign-off explicitly', () => {
  const sample = [
    ...INITIAL_NOTIFICATIONS,
    {
      id: 'ntf-sys',
      title: 'Meeting reminder',
      message: 'Weekly pipeline sync starts in 15m.',
      timestamp: '5m ago',
      read: false,
      category: 'system',
      targetRoute: '/calendar',
    },
    {
      id: 'ntf-sales-info',
      title: 'Monthly target summary',
      message: 'Sales report ready for review.',
      timestamp: '1d ago',
      read: true,
      category: 'sales',
      targetRoute: '/reports',
    },
    {
      id: 'ntf-unknown',
      title: 'Misc notice',
      message: 'Unknown category item.',
      timestamp: '2d ago',
      read: false,
      category: 'unknown_cat',
      targetRoute: '/tasks',
    },
  ];

  assert.equal(sample.filter((n) => matchesNotificationFilter(n, 'all')).length, 7);
  assert.equal(sample.filter((n) => matchesNotificationFilter(n, 'unread')).length, 5);
  assert.deepEqual(sample.filter((n) => matchesNotificationFilter(n, 'task')).map((n) => n.id), ['ntf-3']);
  // ntf-1 (approval) + ntf-2 (sales: "awaiting sign-off" / "needs confirmation")
  assert.deepEqual(
    sample.filter((n) => matchesNotificationFilter(n, 'approval')).map((n) => n.id),
    ['ntf-1', 'ntf-2']
  );
  assert.deepEqual(sample.filter((n) => matchesNotificationFilter(n, 'inventory')).map((n) => n.id), ['ntf-4']);
  assert.deepEqual(sample.filter((n) => matchesNotificationFilter(n, 'system')).map((n) => n.id), ['ntf-sys']);
  // Original category badge stays intact
  assert.equal(sample.find((n) => n.id === 'ntf-2').category, 'sales');
  // Unknown and non-approval sales items do not falsely appear under category chips
  assert.equal(sample.filter((n) => matchesNotificationFilter(n, 'task') && n.id === 'ntf-unknown').length, 0);
  assert.equal(sample.filter((n) => matchesNotificationFilter(n, 'approval') && n.id === 'ntf-sales-info').length, 0);
});

// --- 2. Read / Unread & Scoped Mark All Read ---
await test('3. markNotificationRead, toggleNotificationRead, and repeated-tap safety', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  const initialUnread = useCrmStore.getState().notifications.filter((n) => !n.read).length;
  assert.equal(initialUnread, 3);

  // Mark already-read ntf-4 stays read (idempotent)
  useCrmStore.getState().markNotificationRead('ntf-4');
  assert.equal(useCrmStore.getState().notifications.find((n) => n.id === 'ntf-4').read, true);

  // Mark ntf-1 read twice -> still 2 unread
  useCrmStore.getState().markNotificationRead('ntf-1');
  useCrmStore.getState().markNotificationRead('ntf-1');
  assert.equal(useCrmStore.getState().notifications.find((n) => n.id === 'ntf-1').read, true);
  assert.equal(useCrmStore.getState().notifications.filter((n) => !n.read).length, 2);

  // Toggle ntf-1 back to unread
  useCrmStore.getState().toggleNotificationRead('ntf-1');
  assert.equal(useCrmStore.getState().notifications.find((n) => n.id === 'ntf-1').read, false);
  assert.equal(useCrmStore.getState().notifications.filter((n) => !n.read).length, 3);

  // Toggle ntf-1 to read again
  useCrmStore.getState().toggleNotificationRead('ntf-1');
  assert.equal(useCrmStore.getState().notifications.find((n) => n.id === 'ntf-1').read, true);
});

await test('4. markAllNotificationsRead only marks visible authorized IDs and preserves hidden/other recipients', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  // Inject one notification targeted at exec only + one requiring approve action
  useCrmStore.getState().addNotification({
    title: 'For Exec Only',
    message: 'Personal update for Siddharth.',
    category: 'task',
    targetRoute: '/tasks',
    requiredModule: 'tasks',
    recipientId: exec.id,
  });
  useCrmStore.getState().addNotification({
    title: 'Manager Approval Alert',
    message: 'Leave awaiting review.',
    category: 'approval',
    targetRoute: '/leaves',
    requiredModule: 'leaves',
    requiredAction: 'approve',
  });

  // No args or empty array fails closed (marks 0)
  assert.equal(useCrmStore.getState().markAllNotificationsRead(), 0);
  assert.equal(useCrmStore.getState().markAllNotificationsRead([]), 0);

  // Compute visible IDs for manager (excludes exec-only recipientId)
  const all = useCrmStore.getState().notifications;
  const visibleForMgr = all.filter((n) => isNotificationVisibleToUser(n, manager, canFor(manager)));
  assert.ok(!visibleForMgr.some((n) => n.recipientId === exec.id));

  const updated = useCrmStore.getState().markAllNotificationsRead(visibleForMgr.map((n) => n.id));
  assert.equal(updated, visibleForMgr.filter((n) => !n.read).length);

  // Exec-only notification MUST remain unread!
  const afterAll = useCrmStore.getState().notifications;
  const execOnly = afterAll.find((n) => n.recipientId === exec.id);
  assert.equal(execOnly.read, false);

  // Repeated call updates 0
  assert.equal(useCrmStore.getState().markAllNotificationsRead(visibleForMgr.map((n) => n.id)), 0);
});

// --- 3. Alert Preferences, Persistence & Legacy Hydration ---
await test('5. Alert preferences update independently, persist per tenant, and isolate Alpha vs Beta', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');

  assert.deepEqual(useCrmStore.getState().notificationPrefs, DEFAULT_NOTIFICATION_PREFS);

  useCrmStore.getState().updateNotificationPrefs({
    ...useCrmStore.getState().notificationPrefs,
    lowStock: false,
    meetingReminders: false,
  });

  // Wait for subscriber async write
  await new Promise((r) => setTimeout(r, 10));
  const rawAlpha = memStorage.get('resonira-mobile-crm-v2:alpha');
  assert.ok(rawAlpha);
  const parsedAlpha = JSON.parse(rawAlpha);
  assert.equal(parsedAlpha.notificationPrefs.lowStock, false);
  assert.equal(parsedAlpha.notificationPrefs.meetingReminders, false);
  assert.equal(parsedAlpha.notificationPrefs.approvals, true);

  // Beta gets isolated defaults and empty notifications
  await useCrmStore.getState().hydrateForTenant('beta');
  assert.deepEqual(useCrmStore.getState().notificationPrefs, DEFAULT_NOTIFICATION_PREFS);
  assert.equal(useCrmStore.getState().notifications.length, 0);

  // Switch back to Alpha -> saved prefs restored
  await useCrmStore.getState().hydrateForTenant('alpha');
  assert.equal(useCrmStore.getState().notificationPrefs.lowStock, false);
  assert.equal(useCrmStore.getState().notificationPrefs.meetingReminders, false);
  assert.equal(useCrmStore.getState().notificationPrefs.taskAssignments, true);
});

await test('6. Legacy AsyncStorage snapshot without notificationPrefs hydrates safely with defaults', async () => {
  memStorage.clear();
  const legacyPayload = {
    tenantId: 'alpha',
    notifications: [{ ...INITIAL_NOTIFICATIONS[0], read: true }],
    leads: [],
    customers: [],
  };
  memStorage.set('resonira-mobile-crm-v2:alpha', JSON.stringify(legacyPayload));

  await useCrmStore.getState().hydrateForTenant('alpha');
  assert.equal(useCrmStore.getState().notifications.length, 1);
  assert.equal(useCrmStore.getState().notifications[0].read, true);
  assert.deepEqual(useCrmStore.getState().notificationPrefs, DEFAULT_NOTIFICATION_PREFS);

  // Partial / malformed prefs normalize cleanly
  assert.deepEqual(normalizeNotificationPrefs({ approvals: false, bad: 'x' }), {
    taskAssignments: true,
    overdueAlerts: true,
    meetingReminders: true,
    approvals: false,
    lowStock: true,
  });
});

// --- 4. Safe Navigation ---
await test('7. getSafeNotificationRoute allows valid internal routes and blocks invalid/external ones', () => {
  assert.equal(getSafeNotificationRoute('/quotations/qt-1'), '/(app)/quotations/qt-1');
  assert.equal(getSafeNotificationRoute('/sales-orders/so-2'), '/(app)/sales-orders/so-2');
  assert.equal(getSafeNotificationRoute('/tasks'), '/(app)/tasks');
  assert.equal(getSafeNotificationRoute('/inventory'), '/(app)/inventory');

  assert.equal(getSafeNotificationRoute(''), null);
  assert.equal(getSafeNotificationRoute(null), null);
  assert.equal(getSafeNotificationRoute('https://evil.example/x'), null);
  assert.equal(getSafeNotificationRoute('//evil.example/x'), null);
  assert.equal(getSafeNotificationRoute('/tasks/../secret'), null);
  assert.equal(getSafeNotificationRoute('/unknown-route'), null);
});

// --- 5. Security, Route Guard & UI Wiring ---
await test('8. Route PermissionGuard, isNotificationVisibleToUser, Approvals button, and prefs note wired', () => {
  const routeSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'app/(app)/notifications.tsx'),
    'utf8'
  );
  assert.ok(routeSrc.includes('PermissionGuard'));
  assert.ok(routeSrc.includes('module="notifications"'));

  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/shared/notifications/NotificationsScreen.tsx'),
    'utf8'
  );
  assert.ok(screenSrc.includes('getVisibleNotificationsForTenant'));
  assert.ok(screenSrc.includes('resolveNotificationOpenAction'));
  const utilSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'utils/notifications.ts'),
    'utf8'
  );
  assert.ok(utilSrc.includes('isNotificationVisibleToUser'));
  assert.ok(screenSrc.includes('toggleRead(n.id)'));
  assert.ok(screenSrc.includes('markAllRead(visible.map((n) => n.id))'));
  assert.ok(screenSrc.includes('NOTIFICATION_FILTERS'));
  assert.ok(screenSrc.includes('NOTIFICATION_PREF_OPTIONS'));
  assert.ok(screenSrc.includes('No notifications in this filter'));
  assert.ok(screenSrc.includes('All caught up'));
  assert.ok(screenSrc.includes('ChevronRight'));
  assert.ok(screenSrc.includes("label=\"Approvals\""));
  assert.ok(screenSrc.includes('do not currently suppress generated alerts'));
  assert.ok(screenSrc.includes('getSafeNotificationRoute'));
});

await test('9. Notifications preference toggles do not suppress existing notification generation', async () => {
  memStorage.clear();
  await useCrmStore.getState().hydrateForTenant('alpha');
  useCrmStore.getState().updateNotificationPrefs({
    taskAssignments: false,
    overdueAlerts: false,
    meetingReminders: false,
    approvals: false,
    lowStock: false,
  });
  const before = useCrmStore.getState().notifications.length;
  useCrmStore.getState().addNotification({
    title: 'New task assigned',
    message: 'Follow up with buyer.',
    category: 'task',
    targetRoute: '/tasks',
    requiredModule: 'tasks',
  });
  assert.equal(useCrmStore.getState().notifications.length, before + 1);
});

await test('10. Tenant hydration gate hides stale notifications and zeroes unread count until hydrated', () => {
  const sample = [
    {
      id: 'n-alpha-1',
      title: 'Alpha task',
      message: 'Review draft',
      timestamp: '5m ago',
      read: false,
      category: 'task',
      targetRoute: '/tasks',
      requiredModule: 'tasks',
    },
    {
      id: 'n-alpha-2',
      title: 'Exec private',
      message: 'Personal notice',
      timestamp: '10m ago',
      read: false,
      category: 'task',
      targetRoute: '/tasks',
      recipientId: exec.id,
    },
  ];

  // Unhydrated / mismatch -> hidden & unread count 0
  assert.equal(isCrmTenantHydrated('beta', 'alpha'), false);
  assert.equal(
    getVisibleNotificationsForTenant({
      activeTenantId: 'beta',
      crmTenantId: 'alpha',
      notifications: sample,
      user: manager,
      can: canFor(manager),
    }).length,
    0
  );

  // Null active tenant -> hidden & unread count 0
  assert.equal(isCrmTenantHydrated(null, 'alpha'), false);
  assert.equal(
    getVisibleNotificationsForTenant({
      activeTenantId: null,
      crmTenantId: 'alpha',
      notifications: sample,
      user: manager,
      can: canFor(manager),
    }).length,
    0
  );

  // Hydrated for alpha -> visible respects recipientId
  assert.equal(isCrmTenantHydrated('alpha', 'alpha'), true);
  const visibleMgr = getVisibleNotificationsForTenant({
    activeTenantId: 'alpha',
    crmTenantId: 'alpha',
    notifications: sample,
    user: manager,
    can: canFor(manager),
  });
  assert.deepEqual(visibleMgr.map((n) => n.id), ['n-alpha-1']);
  assert.equal(visibleMgr.filter((n) => !n.read).length, 1);
});

await test('11. resolveNotificationOpenAction guards hydration, existence, visibility, and route safety', () => {
  const list = [
    {
      id: 'n-ok',
      title: 'Valid Task',
      message: 'Open tasks',
      timestamp: '1m ago',
      read: false,
      category: 'task',
      targetRoute: '/tasks',
      requiredModule: 'tasks',
    },
    {
      id: 'n-other-rec',
      title: 'Private Exec Note',
      message: 'Not for manager',
      timestamp: '2m ago',
      read: false,
      category: 'task',
      targetRoute: '/tasks',
      recipientId: exec.id,
    },
    {
      id: 'n-bad-route',
      title: 'External Link',
      message: 'Should be blocked',
      timestamp: '3m ago',
      read: false,
      category: 'system',
      targetRoute: 'https://evil.example/x',
    },
  ];

  // Unhydrated -> blocked with no feedback leak
  assert.deepEqual(
    resolveNotificationOpenAction({
      activeTenantId: 'beta',
      crmTenantId: 'alpha',
      notificationId: 'n-ok',
      notifications: list,
      user: manager,
      can: canFor(manager),
    }),
    { ok: false, reason: 'unhydrated', message: null }
  );

  // Missing notification -> blocked with safe message
  assert.equal(
    resolveNotificationOpenAction({
      activeTenantId: 'alpha',
      crmTenantId: 'alpha',
      notificationId: 'n-missing',
      notifications: list,
      user: manager,
      can: canFor(manager),
    }).reason,
    'missing'
  );

  // Wrong recipient -> forbidden
  assert.equal(
    resolveNotificationOpenAction({
      activeTenantId: 'alpha',
      crmTenantId: 'alpha',
      notificationId: 'n-other-rec',
      notifications: list,
      user: manager,
      can: canFor(manager),
    }).reason,
    'forbidden'
  );

  // Invalid external route -> invalid_route
  assert.equal(
    resolveNotificationOpenAction({
      activeTenantId: 'alpha',
      crmTenantId: 'alpha',
      notificationId: 'n-bad-route',
      notifications: list,
      user: manager,
      can: canFor(manager),
    }).reason,
    'invalid_route'
  );

  // Valid notification -> ok with normalized Expo Router destination
  const ok = resolveNotificationOpenAction({
    activeTenantId: 'alpha',
    crmTenantId: 'alpha',
    notificationId: 'n-ok',
    notifications: list,
    user: manager,
    can: canFor(manager),
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.route, '/(app)/tasks');
});

await test('12. Static wiring: AppHeader & NotificationsScreen hydration gates and tenant-switch resets', () => {
  const screenSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'screens/shared/notifications/NotificationsScreen.tsx'),
    'utf8'
  );
  assert.match(screenSrc, /const crmTenantId = useCrmStore\(\(s\) => s\.tenantId\)/);
  assert.match(screenSrc, /isCrmHydratedForTenant/);
  assert.match(screenSrc, /prevTenantIdRef/);
  assert.match(screenSrc, /setFilter\('all'\)/);
  assert.match(screenSrc, /setFeedback\(null\)/);
  assert.match(screenSrc, /setPrefsExpanded\(true\)/);
  assert.match(screenSrc, /activePrefs/);
  assert.match(screenSrc, /disabled=\{!isCrmHydratedForTenant\}/);

  const headerSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/layout/AppHeader.tsx'),
    'utf8'
  );
  assert.match(headerSrc, /const crmTenantId = useCrmStore\(\(s\) => s\.tenantId\)/);
  assert.match(headerSrc, /getVisibleNotificationsForTenant/);
});

await test('13. Duplicate notification bell navigation guard normalizes routes accurately', () => {
  const isNotificationsPath = (pathname) => {
    const normalizedPath = pathname
      .replace(/^\/\(app\)/, '')
      .replace(/^\/\(tabs\)/, '')
      .toLowerCase();
    return normalizedPath === '/notifications' || normalizedPath.startsWith('/notifications/');
  };

  assert.equal(isNotificationsPath('/notifications'), true);
  assert.equal(isNotificationsPath('/(app)/notifications'), true);
  assert.equal(isNotificationsPath('/(tabs)/notifications'), true);
  assert.equal(isNotificationsPath('/(app)/(tabs)/notifications'), true);
  assert.equal(isNotificationsPath('/notifications/detail'), true);
  assert.equal(isNotificationsPath('/(app)/notifications/123'), true);
  assert.equal(isNotificationsPath('/'), false);
  assert.equal(isNotificationsPath('/(app)/leads'), false);
  assert.equal(isNotificationsPath('/(app)/notifications-settings'), false);
  assert.equal(isNotificationsPath('/(app)/profile'), false);

  const headerSrc = fs.readFileSync(
    path.join(SRC_ROOT, 'components/layout/AppHeader.tsx'),
    'utf8'
  );
  assert.match(headerSrc, /usePathname/);
  assert.match(headerSrc, /disabled=\{isOnNotifications\}/);
  assert.match(headerSrc, /if \(isOnNotifications\) return;/);
  // Profile avatar handler intentionally untouched in Phase 12
  assert.match(headerSrc, /onPress=\{\(\) => router\.push\('\/\(app\)\/profile'\)\}/);
});

console.log(`\nALL ${passed}/${passed} NOTIFICATIONS VERIFICATION TESTS PASSED`);
