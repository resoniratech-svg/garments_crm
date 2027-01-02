import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  getAuthorizedModesForUser,
  getAuthorizedStoreIdsForUser,
  isSalesExecutiveRole,
  useAppStore,
} from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { PLATFORM_NAV_SECTIONS, TENANT_NAV_SECTIONS } from '@/config/navigation';
import { ResoniraLogoMark, TenantLogoMark, cn } from '@/components/branding/Logos';
import { ConfirmDialog, StatusPill } from '@/components/ui/primitives';
import { CommandSearchModal } from '@/components/shell/CommandSearchModal';
import { NotificationsDrawer } from '@/components/shell/NotificationsDrawer';
import {
  captureBrowserGps,
  getTodayIsoDate,
  isFieldStaffCheckInRole,
  isShiftRestrictedExecutiveRole,
} from '@/utils/gps';
import { apiRequest } from '@/services/apiClient';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const currentUser = useAppStore((s) => s.currentUser);
  const environment = useAppStore((s) => s.environment);
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const mobileMenuOpen = useAppStore((s) => s.mobileMenuOpen);
  const notificationsOpen = useAppStore((s) => s.notificationsDrawerOpen);
  const allAttendance = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const checkInAttendance = useAppStore((s) => s.checkInAttendance);
  const checkOutAttendance = useAppStore((s) => s.checkOutAttendance);
  const syncMyShiftStatus = useAppStore((s) => s.syncMyShiftStatus);

  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);
  const setNotificationsDrawerOpen = useAppStore((s) => s.setNotificationsDrawerOpen);
  const signOut = useAppStore((s) => s.signOut);
  const activeWorkingMode = useAppStore((s) => s.activeWorkingMode);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const setWorkingMode = useAppStore((s) => s.setWorkingMode);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const tenantStores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);

  const { can, hasCapability, tenant } = usePermissions();
  const [shiftBannerDismissed, setShiftBannerDismissed] = useState(false);
  const [checkingShiftGps, setCheckingShiftGps] = useState(false);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [liveUnreadCount, setLiveUnreadCount] = useState(0);
  const navigate = useNavigate();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const canReadNotifications = environment === 'tenant' && can('notifications', 'view');

  useEffect(() => {
    if (environment !== 'tenant' || !isFieldStaffCheckInRole(currentUser?.roleCategory)) return;
    void syncMyShiftStatus();
    const handleFocus = () => {
      void syncMyShiftStatus();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, [environment, currentUser?.id, currentUser?.roleCategory, activeTenantId, syncMyShiftStatus]);

  useEffect(() => {
    if (!canReadNotifications) return;
    let active = true;
    apiRequest<{ unreadCount?: number }>('/notifications?pageSize=1')
      .then((res) => {
        if (active && typeof res.unreadCount === 'number') {
          setLiveUnreadCount(res.unreadCount);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canReadNotifications, notificationsOpen, activeTenantId]);

  const notifWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notificationsOpen) return;

    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (notifWrapperRef.current && !notifWrapperRef.current.contains(e.target as Node)) {
        setNotificationsDrawerOpen(false);
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [notificationsOpen, setNotificationsDrawerOpen]);

  if (!currentUser) return null;

  const navSections =
    environment === 'platform' ? PLATFORM_NAV_SECTIONS : TENANT_NAV_SECTIONS;

  const isAdminWithoutMonitoring =
    currentUser.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  const isSalesExec = isSalesExecutiveRole(currentUser.roleCategory);
  const authorizedModes = getAuthorizedModesForUser(currentUser);
  const authorizedStoreIds = getAuthorizedStoreIdsForUser(currentUser, tenantStores);
  const authorizedStores = tenantStores.filter((s) => authorizedStoreIds.includes(s.id));
  const activeStoreObj = tenantStores.find((s) => s.id === activeStoreId);

  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items
        .filter((item) => {
          if (isAdminWithoutMonitoring && item.path === '/attendance-visits') {
            return false;
          }
          if (environment === 'tenant' && isSalesExec) {
            if (
              activeWorkingMode === 'FIELD' &&
              (item.id === 'pos_billing' || item.id === 'sales_history' || item.id === 'daily_closing')
            ) {
              return false;
            }
          }
          return can(item.id, 'view') || Boolean(item.anyOfModules?.some((m) => can(m, 'view')));
        })
        .map((item) => {
          if (
            environment === 'tenant' &&
            item.path === '/attendance-visits' &&
            ((isSalesExec && activeWorkingMode === 'IN_HOUSE') || !can('visits', 'view'))
          ) {
            return { ...item, label: 'Attendance' };
          }
          return item;
        }),
    }))
    .filter((section) => section.items.length > 0);

  const unreadCount = environment === 'platform' ? 2 : liveUnreadCount;

  const renderSidebarContent = (isMobile = false) => {
    const labelVisClass = isMobile
      ? 'block'
      : sidebarCollapsed
      ? 'hidden'
      : 'hidden lg:block';
    const inlineVisClass = isMobile
      ? 'inline'
      : sidebarCollapsed
      ? 'hidden'
      : 'hidden lg:inline';

    return (
      <div className="flex flex-col h-full bg-navy-900 text-slate-200 select-none overflow-hidden">
        {/* Top Fixed Identity + Role Chip (Never overlaps scrolled nav) */}
        <div className="shrink-0 border-b border-white/10">
          <div className="h-16 px-4 flex items-center justify-between gap-2">
            <div className={cn('flex items-center gap-3 min-w-0', !isMobile && (sidebarCollapsed ? 'mx-auto' : 'mx-auto lg:mx-0'))}>
              {environment === 'platform' ? (
                <ResoniraLogoMark size={34} className="shrink-0" />
              ) : tenant ? (
                <TenantLogoMark tenant={tenant} size={34} className="shrink-0" />
              ) : null}

              <div className={cn('min-w-0', labelVisClass)}>
                <p className="text-[15px] font-bold text-white truncate tracking-tight leading-snug">
                  {environment === 'platform' ? 'Resonira Console' : tenant?.name}
                </p>
                <p className="text-xs font-medium text-slate-300 truncate mt-0.5">
                  {environment === 'platform'
                    ? 'Multi-Tenant Control Plane'
                    : `${tenant?.code} • ${tenant?.plan}`}
                </p>
              </div>
            </div>

            {isMobile ? (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={toggleSidebar}
                className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {sidebarCollapsed ? (
                  <ChevronRight className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>
            )}
          </div>

          {/* Environment & Role Badge inside fixed top region */}
          <div className={cn('px-3.5 pb-3', labelVisClass)}>
            <div
              className={cn(
                'px-2.5 py-1.5 rounded-lg border text-[12.5px] font-semibold flex items-center justify-between gap-2',
                environment === 'platform'
                  ? 'bg-indigo-500/20 border-indigo-400/35 text-indigo-100'
                  : 'bg-white/[0.07] border-white/15 text-slate-100'
              )}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
                <span className="truncate">{currentUser.roleLabel}</span>
              </span>
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-300 shrink-0">
                {environment === 'platform' ? 'SaaS' : tenant?.currency}
              </span>
            </div>
          </div>
        </div>

        {/* Scrollable Navigation Sections */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3.5 space-y-5" aria-label="Primary navigation">
          {visibleSections.map((section) => (
            <div key={section.title}>
              <p className={cn('px-3 mb-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-slate-400', labelVisClass)}>
                {section.title}
              </p>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.id}
                      to={item.path}
                      onClick={() => isMobile && setMobileMenuOpen(false)}
                      title={!isMobile ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 px-3 py-2 rounded-lg text-[14.5px] leading-snug transition-all duration-150 group',
                          isActive
                            ? 'bg-accent text-white font-semibold shadow-sm'
                            : 'text-slate-200 font-medium hover:text-white hover:bg-white/[0.08]',
                          !isMobile && (sidebarCollapsed ? 'justify-center px-2' : 'justify-center px-2 lg:justify-start lg:px-3')
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              'w-[18px] h-[18px] shrink-0 transition-colors',
                              isActive ? 'text-white' : 'text-slate-300 group-hover:text-white'
                            )}
                          />
                          <span className={cn('truncate flex-1', inlineVisClass)}>{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Shell Footer — Resonira Technologies Attribution */}
        <div className="p-3 border-t border-white/10 shrink-0">
          <div className={cn('flex items-center gap-2.5 px-1.5 py-1', !isMobile && (sidebarCollapsed ? 'justify-center' : 'justify-center lg:justify-start'))}>
            <ResoniraLogoMark size={24} className="shrink-0" />
            <div className={cn('min-w-0', labelVisClass)}>
              <p className="text-[13px] font-semibold text-slate-100 truncate">Resonira ERP</p>
              <p className="text-[11.5px] text-slate-300 truncate">Resonira Technologies</p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-surface-muted text-slate-900">
      {/* Tablet (icons-only w-[72px]) & Desktop Sidebar */}
      <aside
        className={cn(
          'hidden md:flex flex-col shrink-0 border-r border-slate-800/40 transition-all duration-200 sticky top-0 h-screen overflow-hidden w-[72px]',
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-64'
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Phone Sidebar Drawer (< md) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200/90 sticky top-0 z-30 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

          {/* Right Controls: Mode/Store Switcher, Field Check-In, Notifications, Profile Menu */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {environment === 'tenant' && isSalesExec && activeWorkingMode && (
              <div className="hidden md:flex items-center gap-1.5">
                {authorizedModes.length > 1 ? (
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setWorkingMode('IN_HOUSE')}
                      className={cn(
                        'px-2.5 py-1 rounded-md transition-colors',
                        activeWorkingMode === 'IN_HOUSE'
                          ? 'bg-accent text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      In-House
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkingMode('FIELD')}
                      className={cn(
                        'px-2.5 py-1 rounded-md transition-colors',
                        activeWorkingMode === 'FIELD'
                          ? 'bg-accent text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Field
                    </button>
                  </div>
                ) : (
                  <StatusPill tone="info" hideIcon>
                    {activeWorkingMode === 'IN_HOUSE' ? 'In-House Mode' : 'Field Mode'}
                  </StatusPill>
                )}
                {activeWorkingMode === 'IN_HOUSE' && activeStoreObj && (
                  authorizedStores.length > 1 ? (
                    <select
                      value={activeStoreObj.id}
                      onChange={(e) => setActiveStore(e.target.value)}
                      aria-label="Switch Active Store"
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                    >
                      {authorizedStores.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <StatusPill tone="neutral" hideIcon>
                      {activeStoreObj.name}
                    </StatusPill>
                  )
                )}
              </div>
            )}
            {environment === 'tenant' &&
              isFieldStaffCheckInRole(currentUser?.roleCategory) &&
              can('attendance', 'view') &&
              (() => {
                const todayRecord = allAttendance.find(
                  (a) => a.employeeId === currentUser?.id && a.date === getTodayIsoDate()
                );
                if (!todayRecord) {
                  return (
                    <button
                      type="button"
                      disabled={checkingShiftGps}
                      onClick={async () => {
                        setCheckingShiftGps(true);
                        try {
                          const gps = await captureBrowserGps();
                          await checkInAttendance(
                            gps.permissionDenied,
                            undefined,
                            gps.coordinates,
                            gps.unavailable,
                            {
                              accuracyMeters: gps.accuracyMeters,
                              capturedAddress: gps.capturedAddress,
                            }
                          );
                        } finally {
                          setCheckingShiftGps(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {checkingShiftGps ? 'Checking In...' : 'Check In'}
                    </button>
                  );
                }
                if (!todayRecord.checkOutTime) {
                  return (
                    <button
                      type="button"
                      disabled={checkingShiftGps}
                      onClick={async () => {
                        if (isShiftRestrictedExecutiveRole(currentUser?.roleCategory)) {
                          setConfirmCheckOutOpen(true);
                          return;
                        }
                        setCheckingShiftGps(true);
                        try {
                          const gps = await captureBrowserGps();
                          await checkOutAttendance(todayRecord.id, undefined, gps.coordinates, {
                            accuracyMeters: gps.accuracyMeters,
                            capturedAddress: gps.capturedAddress,
                          });
                        } finally {
                          setCheckingShiftGps(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      {checkingShiftGps ? 'Checking Out...' : `Checked In (${todayRecord.checkInTime})`}
                    </button>
                  );
                }
                return (
                  <StatusPill tone="success" className="hidden md:inline-flex shrink-0">
                    Shift Done ({todayRecord.checkInTime} → {todayRecord.checkOutTime})
                  </StatusPill>
                );
              })()}

            <div ref={notifWrapperRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setNotificationsDrawerOpen(!notificationsOpen);
                }}
                aria-expanded={notificationsOpen}
                aria-haspopup="true"
                className={cn(
                  'relative p-2 rounded-lg border transition-colors',
                  notificationsOpen
                    ? 'border-accent-border bg-accent-soft/60 text-accent-fg'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                )}
                aria-label="Open notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              <NotificationsDrawer anchorRef={notifWrapperRef} />
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                }}
                className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors"
              >
                <div className="w-8 h-8 rounded-lg bg-accent text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {currentUser.avatarInitials}
                </div>
                <div className="hidden sm:block text-left min-w-0">
                  <p className="text-[13.5px] font-semibold text-slate-900 truncate max-w-[140px] leading-tight">
                    {currentUser.name}
                  </p>
                  <p className="text-[12px] font-medium text-slate-600 truncate max-w-[140px] mt-0.5">
                    {currentUser.roleLabel}
                  </p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl border border-slate-200 shadow-elevated z-20 overflow-hidden">
                    <div className="p-3.5 bg-slate-50/80 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-accent text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {currentUser.avatarInitials}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {currentUser.name}
                          </p>
                          <p className="text-xs text-slate-500 truncate">{currentUser.email}</p>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                        <StatusPill tone="accent" hideIcon>
                          {currentUser.roleLabel}
                        </StatusPill>
                        <StatusPill tone="neutral" hideIcon>
                          {currentUser.employeeCode}
                        </StatusPill>
                      </div>
                    </div>

                    <div className="p-1.5">
                      <div className="px-2.5 py-1.5 text-[11px] text-slate-500 flex items-center gap-2">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {currentUser.designation}
                          {currentUser.branchName ? ` • ${currentUser.branchName}` : ''}
                        </span>
                      </div>

                      <div className="mt-1 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setProfileMenuOpen(false);
                            signOut();
                            navigate('/login');
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Sign out
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {environment === 'tenant' &&
            isFieldStaffCheckInRole(currentUser?.roleCategory) &&
            can('attendance', 'view') &&
            (!shiftBannerDismissed || isShiftRestrictedExecutiveRole(currentUser?.roleCategory)) &&
            (() => {
              const todayRec = allAttendance.find(
                (a) => a.employeeId === currentUser?.id && a.date === getTodayIsoDate()
              );
              if (!todayRec) {
                return (
                  <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-950">
                      <MapPin className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                      <span>
                        <strong>Shift Not Started (Read-Only Mode):</strong>{' '}
                        {isShiftRestrictedExecutiveRole(currentUser?.roleCategory)
                          ? 'Please Check In before adding, editing, or deleting any records. You can still view details.'
                          : 'Please Check In with GPS to start tracking today’s shift.'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={checkingShiftGps}
                        onClick={async () => {
                          setCheckingShiftGps(true);
                          try {
                            const gps = await captureBrowserGps();
                            await checkInAttendance(
                              gps.permissionDenied,
                              undefined,
                              gps.coordinates,
                              gps.unavailable,
                              {
                                accuracyMeters: gps.accuracyMeters,
                                capturedAddress: gps.capturedAddress,
                              }
                            );
                          } finally {
                            setCheckingShiftGps(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        {checkingShiftGps ? 'Capturing GPS...' : 'Check In Now'}
                      </button>
                      {!isShiftRestrictedExecutiveRole(currentUser?.roleCategory) && (
                        <button
                          type="button"
                          onClick={() => setShiftBannerDismissed(true)}
                          aria-label="Dismiss shift reminder"
                          className="p-1 rounded-md text-amber-700 hover:bg-amber-100"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }
              if (
                todayRec.checkOutTime &&
                isShiftRestrictedExecutiveRole(currentUser?.roleCategory)
              ) {
                return (
                  <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs text-slate-800">
                      <LogOut className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        <strong>
                          Shift Checked Out ({todayRec.checkInTime} → {todayRec.checkOutTime}):
                        </strong>{' '}
                        Your shift attendance is recorded. Actions are locked in read-only mode until your next check-in.
                      </span>
                    </div>
                  </div>
                );
              }
              return null;
            })()}
          <ConfirmDialog
            open={confirmCheckOutOpen}
            onClose={() => setConfirmCheckOutOpen(false)}
            onConfirm={() => {
              const todayRec = allAttendance.find(
                (a) => a.employeeId === currentUser?.id && a.date === getTodayIsoDate()
              );
              setConfirmCheckOutOpen(false);
              if (!todayRec) return;
              void (async () => {
                setCheckingShiftGps(true);
                try {
                  const gps = await captureBrowserGps();
                  await checkOutAttendance(todayRec.id, undefined, gps.coordinates, {
                    accuracyMeters: gps.accuracyMeters,
                    capturedAddress: gps.capturedAddress,
                  });
                } finally {
                  setCheckingShiftGps(false);
                }
              })();
            }}
            title="Check Out & End Shift?"
            description="Once you check out, creating, editing, or deleting records will be locked in read-only mode until your next shift check-in."
            confirmLabel="Check Out Now"
            tone="danger"
          />
          {children}
        </main>

        {/* Persistent Resonira ERP Footer */}
        <footer className="border-t border-slate-200/80 bg-white/80 px-6 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-[13px] text-slate-600">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-800">Resonira ERP</span>
            <span>•</span>
            <span>Developed by Resonira Technologies</span>
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            {environment === 'platform' ? (
              <span>Platform Control Plane v1.0 (Prototype)</span>
            ) : (
              tenant && (
                <span>
                  Tenant Workspace: <strong className="font-semibold text-slate-800">{tenant.name}</strong> ({tenant.code}) • {tenant.timezone}
                </span>
              )
            )}
          </div>
        </footer>
      </div>

      <CommandSearchModal />
    </div>
  );
};
