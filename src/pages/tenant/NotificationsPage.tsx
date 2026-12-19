import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ChevronRight, Lock } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { NotificationPreferences } from '@/types/erp';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const notifications = useAppStore((s) => s.tenantNotifications[s.activeTenantId] ?? []);
  const prefs = useAppStore((s) => s.tenantNotificationPrefs[s.activeTenantId]);
  const markRead = useAppStore((s) => s.markNotificationRead);
  const toggleNotificationRead = useAppStore((s) => s.toggleNotificationRead);
  const markAllRead = useAppStore((s) => s.markAllNotificationsRead);
  const updateNotificationPrefs = useAppStore((s) => s.updateNotificationPrefs);
  const { tenant, can } = usePermissions();

  const [filter, setFilter] = useState<'all' | 'unread' | 'task' | 'approval' | 'inventory' | 'system'>('all');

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

  const togglePref = (key: keyof NotificationPreferences) => {
    if (!prefs) return;
    updateNotificationPrefs({ ...prefs, [key]: !prefs[key] });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Administration' }, { label: 'Notifications' }]}
        title="Notifications & Alert Preferences"
        description={`Real-time task, approval, meeting, and threshold alerts inside ${tenant.name}.`}
        badge={<StatusPill tone="accent">{authorized.filter((n) => !n.read).length} Unread</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <Button variant="outline" size="sm" onClick={markAllRead}>
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                ['all', 'All'],
                ['unread', 'Unread'],
                ['task', 'Tasks'],
                ['approval', 'Approvals'],
                ['inventory', 'Low Stock'],
                ['system', 'System & Meetings'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                  filter === k ? 'bg-accent text-white border-accent' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                )}
              >
                {label}
              </button>
            ))}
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
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleNotificationRead(n.id)}
                      >
                        {n.read ? 'Mark unread' : 'Read'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          markRead(n.id);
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

        <Card className="lg:col-span-4">
          <CardHeader>
            <div>
              <CardTitle>Alert Preferences</CardTitle>
              <CardDescription>Toggle which workspace events notify you</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {prefs &&
              (
                [
                  ['taskAssignments', 'Task Assignments & Updates'],
                  ['overdueAlerts', 'Overdue Task & Follow-up Alerts'],
                  ['meetingReminders', 'Calendar Meeting Reminders'],
                  ['approvals', 'Approval Requests'],
                  ['lowStock', 'Low Stock Threshold Alerts'],
                ] as Array<[keyof NotificationPreferences, string]>
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-800">{label}</span>
                  <input
                    type="checkbox"
                    checked={prefs[key]}
                    onChange={() => togglePref(key)}
                    className="rounded border-slate-300 text-accent"
                  />
                </label>
              ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
