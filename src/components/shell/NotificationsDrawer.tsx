import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { apiRequest } from '@/services/apiClient';
import type { NotificationItem } from '@/types/erp';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Boxes,
  Calendar,
  CheckCheck,
  CheckSquare,
  ClipboardCheck,
  CreditCard,
  PhoneCall,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { PLATFORM_DASHBOARD_DATA } from '@/data/platformData';
import { useTopEscape } from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

interface NotificationsPopoverProps {
  anchorRef?: React.RefObject<HTMLElement | null>;
}

const getNotificationIcon = (category?: string, read?: boolean) => {
  const baseIconClass = 'w-4 h-4';
  const wrapClass = read
    ? 'bg-slate-100 text-slate-500'
    : 'bg-accent-soft text-accent-fg';

  switch (category) {
    case 'approval':
      return {
        icon: <ClipboardCheck className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-indigo-50 text-indigo-600',
      };
    case 'inventory':
      return {
        icon: <Boxes className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-amber-50 text-amber-600',
      };
    case 'task':
      return {
        icon: <CheckSquare className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-sky-50 text-sky-600',
      };
    case 'calendar':
    case 'meeting':
      return {
        icon: <Calendar className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-violet-50 text-violet-600',
      };
    case 'call':
    case 'crm':
    case 'followup':
      return {
        icon: <PhoneCall className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-600',
      };
    case 'payment':
    case 'subscription':
      return {
        icon: <CreditCard className={baseIconClass} />,
        bg: read ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-600',
      };
    case 'security':
    case 'admin':
      return {
        icon: <ShieldCheck className={baseIconClass} />,
        bg: wrapClass,
      };
    default:
      return {
        icon: <Sparkles className={baseIconClass} />,
        bg: wrapClass,
      };
  }
};

export const NotificationsDrawer: React.FC<NotificationsPopoverProps> = ({ anchorRef }) => {
  const open = useAppStore((s) => s.notificationsDrawerOpen);
  const setOpen = useAppStore((s) => s.setNotificationsDrawerOpen);
  const environment = useAppStore((s) => s.environment);
  const { can } = usePermissions();
  const navigate = useNavigate();

  const [liveNotifications, setLiveNotifications] = useState<NotificationItem[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [shiftX, setShiftX] = useState(0);

  const loadNotifications = useCallback(async () => {
    if (environment !== 'tenant' || !can('notifications', 'view')) return;
    try {
      const res = await apiRequest<{
        items: Array<{
          id: string;
          title: string;
          message: string;
          category: string;
          targetRoute?: string | null;
          requiredModule?: string | null;
          isRead: boolean;
          createdAt: string;
        }>;
      }>('/notifications?pageSize=25');
      setLiveNotifications(
        (res.items ?? []).map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          category: (n.category.toLowerCase() === 'sales' ? 'system' : n.category.toLowerCase()) as NotificationItem['category'],
          targetRoute: n.targetRoute || '/dashboard',
          requiredModule: (n.requiredModule as NotificationItem['requiredModule']) || undefined,
          read: n.isRead,
          timestamp: n.createdAt ? String(n.createdAt).slice(0, 16).replace('T', ' ') : '',
        }))
      );
    } catch {
      // Non-blocking
    }
  }, [environment, can]);

  useEffect(() => {
    if (open) {
      void loadNotifications();
    }
  }, [open, loadNotifications]);

  const markRead = async (id: string) => {
    setLiveNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    setLiveNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
    } catch {
      // ignore
    }
  };

  useTopEscape(open, () => setOpen(false));

  // Keep panel clamped within horizontal viewport bounds on smaller screens
  useLayoutEffect(() => {
    if (!open) {
      setShiftX(0);
      return;
    }

    const updatePosition = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const anchor = anchorRef?.current ?? panel.parentElement;
      if (!anchor) return;
      const anchorRect = anchor.getBoundingClientRect();
      const panelWidth = Math.min(372, window.innerWidth - 16);
      const naturalLeft = anchorRect.right - panelWidth;
      if (naturalLeft < 8) {
        setShiftX(8 - naturalLeft);
      } else {
        setShiftX(0);
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [open, anchorRef]);

  if (!open) return null;

  const items =
    environment === 'platform'
      ? PLATFORM_DASHBOARD_DATA.recentActivity.map((a) => ({
          id: a.id,
          title: a.category,
          message: `${a.action} — ${a.targetTenant}`,
          timestamp: a.timestamp,
          read: false,
          category: a.category.toLowerCase(),
          targetRoute: '/platform/audit-log',
        }))
      : liveNotifications.filter(
          (n) => !n.requiredModule || can(n.requiredModule, 'view')
        );

  const unreadItems = items.filter((n) => !n.read);

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label="Notifications"
      data-notification-dropdown="true"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={shiftX !== 0 ? { transform: `translateX(${shiftX}px)` } : undefined}
      // pt-2 keeps a continuous pointer hover bridge between the bell button and visible panel
      className="absolute right-0 top-full pt-2 z-40 w-[min(372px,calc(100vw-1rem))]"
    >
      <div className="bg-white rounded-xl border border-slate-200/95 shadow-elevated overflow-hidden flex flex-col max-h-[470px]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-900">Notifications</h3>
            {unreadItems.length > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-accent-soft text-accent-fg text-[12px] font-semibold tabular-nums">
                {unreadItems.length} new
              </span>
            )}
          </div>
          {environment === 'tenant' && unreadItems.length > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent-fg hover:underline whitespace-nowrap shrink-0"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all as read
            </button>
          )}
        </div>

        {/* Notification List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {items.length === 0 ? (
            <div className="py-10 px-6 text-center">
              <div className="w-10 h-10 mx-auto rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2.5">
                <Bell className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-900">All caught up</p>
              <p className="text-[13px] text-slate-500 mt-1">
                No notifications within your authorized workspace modules.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const { icon, bg } = getNotificationIcon(item.category, item.read);
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (environment === 'tenant' && !item.read) markRead(item.id);
                    setOpen(false);
                    navigate(item.targetRoute);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (environment === 'tenant' && !item.read) markRead(item.id);
                      setOpen(false);
                      navigate(item.targetRoute);
                    }
                  }}
                  className={cn(
                    'w-full text-left px-4 py-3 transition-colors flex items-start gap-3 cursor-pointer',
                    item.read
                      ? 'bg-white hover:bg-slate-50'
                      : 'bg-accent-soft/25 hover:bg-accent-soft/45'
                  )}
                >
                  <div
                    className={cn(
                      'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                      bg
                    )}
                  >
                    {icon}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          'text-[13.5px] leading-snug',
                          item.read ? 'font-medium text-slate-800' : 'font-semibold text-slate-900'
                        )}
                      >
                        {item.title}
                      </p>
                      {!item.read && (
                        <button
                          type="button"
                          title="Mark as read"
                          aria-label={`Mark "${item.title}" as read`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (environment === 'tenant') markRead(item.id);
                          }}
                          className="p-1 -mr-1 -mt-0.5 rounded-full hover:bg-slate-200/70 transition-colors shrink-0"
                        >
                          <span className="block w-2 h-2 rounded-full bg-accent" />
                        </button>
                      )}
                    </div>
                    <p className="text-[13px] text-slate-600 mt-0.5 leading-snug line-clamp-2">
                      {item.message}
                    </p>
                    <p className="text-[12px] text-slate-500 mt-1">{item.timestamp}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        {environment === 'tenant' && can('notifications', 'view') && (
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between shrink-0">
            <span className="text-[12px] text-slate-500">
              Showing {items.length} notification{items.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/notifications');
              }}
              className="text-[12.5px] font-semibold text-accent-fg hover:underline"
            >
              View all notifications
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
