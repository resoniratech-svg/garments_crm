import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ChevronRight, Lock } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { apiRequest } from '@/services/apiClient';
import type { NotificationItem } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

interface BackendNotificationItem {
  id: string;
  title: string;
  message: string;
  category: 'TASK' | 'APPROVAL' | 'INVENTORY' | 'SYSTEM' | 'SALES';
  targetRoute?: string | null;
  requiredModule?: string | null;
  isRead: boolean;
  createdAt: string;
}

function mapCategory(
  cat: BackendNotificationItem['category']
): NotificationItem['category'] {
  const lower = cat.toLowerCase();
  if (lower === 'task') return 'task';
  if (lower === 'approval') return 'approval';
  if (lower === 'inventory') return 'inventory';
  return 'system';
}

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();
  const canViewNotifications = can('notifications', 'view');

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread' | 'task' | 'approval' | 'inventory' | 'system'>('all');

  const loadNotifications = useCallback(async () => {
    if (!canViewNotifications) return;
    try {
      const res = await apiRequest<{ items: BackendNotificationItem[] }>(
        '/notifications?pageSize=100'
      );
      setNotifications(
        (res.items ?? []).map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          category: mapCategory(n.category),
          targetRoute: n.targetRoute || '/dashboard',
          requiredModule: (n.requiredModule as NotificationItem['requiredModule']) || undefined,
          read: n.isRead,
          timestamp: n.createdAt ? String(n.createdAt).slice(0, 16).replace('T', ' ') : '',
        }))
      );
    } catch (err) {
      addToast({
        title: 'Failed to load notifications',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewNotifications, addToast]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const markRead = async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
    );
    try {
      await apiRequest(`/notifications/${notificationId}/read`, { method: 'PATCH' });
    } catch {
      // Optimistic read already applied
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      addToast({ title: 'All notifications marked read', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Unable to mark notifications read',
        tone: 'error',
      });
    }
  };

  const authorized = useMemo(
    () => notifications.filter((n) => !n.requiredModule || can(n.requiredModule, 'view')),
    [notifications, can]
  );

  const filtered = useMemo(() => {
    if (filter === 'all') return authorized;
    if (filter === 'unread') return authorized.filter((n) => !n.read);
    return authorized.filter((n) => n.category === filter);
  }, [authorized, filter]);

  if (!tenant) return null;

  if (!can('notifications', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Notifications' }]} title="Notifications" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Notifications Restricted" description="Your role does not permit viewing notifications." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Administration' }, { label: 'Notifications' }]}
        title="Notifications & Alert Preferences"
        description={`Real-time task, approval, meeting, and threshold alerts inside ${tenant.name}.`}
        badge={<StatusPill tone="accent">{authorized.filter((n) => !n.read).length} Unread</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          authorized.some((n) => !n.read) && (
            <Button size="sm" variant="outline" onClick={() => void handleMarkAllRead()}>
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </Button>
          )
        }
      />

      <div className="space-y-4">
        <div className="flex items-center justify-end">
          <select
            aria-label="Filter notifications"
            value={filter}
            onChange={(e) =>
              setFilter(
                e.target.value as 'all' | 'unread' | 'task' | 'approval' | 'inventory' | 'system'
              )
            }
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
          >
            <option value="all">All ({authorized.length})</option>
            <option value="unread">
              Unread ({authorized.filter((n) => !n.read).length})
            </option>
            <option value="task">Tasks</option>
            <option value="approval">Approvals</option>
            <option value="inventory">Low Stock</option>
            <option value="system">System & Meetings</option>
          </select>
        </div>

        <Card>
          <CardContent className="p-4 space-y-2.5">
            {filtered.length === 0 ? (
              <EmptyState icon={<Bell className="w-6 h-6" />} title="No notifications in this filter" description="Alerts from tasks, approvals, and meetings will appear here." />
            ) : (
              filtered.map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    'p-3.5 rounded-xl border flex items-start justify-between gap-3 transition-colors',
                    n.read ? 'bg-white border-slate-200' : 'bg-accent-soft/45 border-accent-border'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      markRead(n.id);
                      navigate(n.targetRoute);
                    }}
                    className="text-left flex-1 min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      {!n.read && <span className="w-2 h-2 rounded-full bg-accent shrink-0" />}
                      <span className="text-xs font-bold text-slate-900">{n.title}</span>
                      <StatusPill tone="neutral" hideIcon>{n.category}</StatusPill>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    <p className="text-[13px] text-slate-600 mt-1">{n.timestamp}</p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {!n.read && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void markRead(n.id)}
                      >
                        Mark read
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void markRead(n.id);
                        navigate(n.targetRoute);
                      }}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
