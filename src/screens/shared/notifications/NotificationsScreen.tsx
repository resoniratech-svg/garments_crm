import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { NotificationPreferences } from '@/types/erp';
import {
  DEFAULT_NOTIFICATION_PREFS,
  getSafeNotificationRoute,
  getVisibleNotificationsForTenant,
  isCrmTenantHydrated,
  matchesNotificationFilter,
  NOTIFICATION_FILTERS,
  NOTIFICATION_PREF_OPTIONS,
  NotificationFilterKey,
  resolveNotificationOpenAction,
} from '@/utils/notifications';

export const NotificationsScreen: React.FC = () => {
  const router = useRouter();
  const { user, tenant, can, hasCapability, accent, accentSoft, accentBorder } =
    usePermissions();
  const canOpenApprovals =
    hasCapability('approveTransactions') ||
    can('quotations', 'approve') ||
    can('sales_orders', 'approve') ||
    can('leaves', 'approve') ||
    can('attendance', 'approve');

  const notifications = useCrmStore((s) => s.notifications);
  const notificationPrefs = useCrmStore((s) => s.notificationPrefs);
  const crmTenantId = useCrmStore((s) => s.tenantId);
  const markRead = useCrmStore((s) => s.markNotificationRead);
  const toggleRead = useCrmStore((s) => s.toggleNotificationRead);
  const markAllRead = useCrmStore((s) => s.markAllNotificationsRead);
  const updateNotificationPrefs = useCrmStore((s) => s.updateNotificationPrefs);

  const [filter, setFilter] = useState<NotificationFilterKey>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [prefsExpanded, setPrefsExpanded] = useState(true);

  const activeTenantId = tenant?.id ?? null;
  const isCrmHydratedForTenant = isCrmTenantHydrated(activeTenantId, crmTenantId);
  const activePrefs = isCrmHydratedForTenant
    ? notificationPrefs
    : DEFAULT_NOTIFICATION_PREFS;

  const prevTenantIdRef = useRef<string | null>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setFilter('all');
      setFeedback(null);
      setPrefsExpanded(true);
    }
  }, [activeTenantId]);

  const visible = useMemo(
    () =>
      getVisibleNotificationsForTenant({
        activeTenantId,
        crmTenantId,
        notifications,
        user,
        can,
      }),
    [activeTenantId, crmTenantId, notifications, user, can]
  );

  const unreadCount = useMemo(
    () => visible.filter((n) => !n.read).length,
    [visible]
  );

  const filterCounts = useMemo(() => {
    const counts: Record<NotificationFilterKey, number> = {
      all: visible.length,
      unread: unreadCount,
      task: 0,
      approval: 0,
      inventory: 0,
      system: 0,
    };
    for (const n of visible) {
      if (matchesNotificationFilter(n, 'task')) counts.task += 1;
      if (matchesNotificationFilter(n, 'approval')) counts.approval += 1;
      if (matchesNotificationFilter(n, 'inventory')) counts.inventory += 1;
      if (matchesNotificationFilter(n, 'system')) counts.system += 1;
    }
    return counts;
  }, [visible, unreadCount]);

  const filtered = useMemo(
    () => visible.filter((n) => matchesNotificationFilter(n, filter)),
    [visible, filter]
  );

  const handleMarkAllRead = () => {
    if (!isCrmHydratedForTenant || unreadCount === 0) return;
    const updated = markAllRead(visible.map((n) => n.id));
    if (updated > 0) {
      setFeedback(
        `Marked ${updated} notification${updated === 1 ? '' : 's'} as read.`
      );
    }
  };

  const handleTogglePref = (key: keyof NotificationPreferences) => {
    if (!isCrmHydratedForTenant) return;
    updateNotificationPrefs({
      ...activePrefs,
      [key]: !activePrefs[key],
    });
    setFeedback('Alert preferences saved.');
  };

  const handleOpenNotification = (id: string) => {
    const result = resolveNotificationOpenAction({
      activeTenantId,
      crmTenantId,
      notificationId: id,
      notifications,
      user,
      can,
    });
    if (!result.ok) {
      if (result.message) {
        setFeedback(result.message);
      }
      return;
    }
    markRead(result.notification.id);
    setFeedback(null);
    router.push(result.route as any);
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title="Notifications"
        subtitle="Workspace alerts & preferences"
        showBack
        rightAction={
          canOpenApprovals ? (
            <Button
              label="Approvals"
              size="sm"
              variant="outline"
              onPress={() => router.push('/(app)/approvals')}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Unread count + Scoped Mark All Read */}
        <View style={styles.topActions}>
          <StatusPill
            label={`${unreadCount} Unread`}
            tone={unreadCount > 0 ? 'accent' : 'neutral'}
            hideDot
          />
          <Button
            label="Mark All Read"
            size="sm"
            variant="ghost"
            disabled={unreadCount === 0}
            icon={
              <CheckCheck
                size={15}
                color={unreadCount === 0 ? COLORS.textMuted : accent}
              />
            }
            onPress={handleMarkAllRead}
          />
        </View>

        {feedback ? (
          <View style={[styles.feedbackBanner, { borderColor: accentBorder, backgroundColor: accentSoft }]}>
            <Text style={styles.feedbackText}>{feedback}</Text>
            <Pressable
              onPress={() => setFeedback(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss message"
            >
              <Text style={[styles.feedbackDismiss, { color: accent }]}>Dismiss</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Category Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {NOTIFICATION_FILTERS.map((f) => {
            const active = filter === f.key;
            const count = filterCounts[f.key];
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${f.label} (${count})`}
                style={[
                  styles.filterChip,
                  active && { backgroundColor: accent, borderColor: accent },
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}
                >
                  {f.label} ({count})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Notification List */}
        {visible.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Bell size={24} color={COLORS.textMuted} />}
              title="All caught up"
              description="No new alerts in your workspace right now."
            />
          </Card>
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Bell size={24} color={COLORS.textMuted} />}
              title="No notifications in this filter"
              description="Alerts from tasks, approvals, and meetings will appear here."
            />
          </Card>
        ) : (
          filtered.map((n) => {
            const safeRoute = getSafeNotificationRoute(n.targetRoute);
            return (
              <Card
                key={n.id}
                style={
                  !n.read
                    ? { backgroundColor: accentSoft, borderColor: accentBorder }
                    : undefined
                }
              >
                <Pressable
                  onPress={() => handleOpenNotification(n.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${n.read ? 'Read' : 'Unread'} notification: ${n.title}. ${n.message}`}
                  style={styles.cardBodyPressable}
                >
                  <View style={styles.row}>
                    <View style={styles.titleWrap}>
                      {!n.read ? (
                        <View
                          style={[styles.unreadDot, { backgroundColor: accent }]}
                        />
                      ) : null}
                      <Text
                        style={[
                          styles.title,
                          n.read ? styles.titleRead : styles.titleUnread,
                        ]}
                      >
                        {n.title}
                      </Text>
                    </View>
                    <StatusPill
                      label={n.category}
                      tone={n.read ? 'neutral' : 'accent'}
                      hideDot
                    />
                  </View>
                  <Text style={styles.message}>{n.message}</Text>
                </Pressable>

                <View style={styles.cardFooter}>
                  <Text style={styles.time}>{n.timestamp}</Text>
                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={() => {
                        if (!isCrmHydratedForTenant) return;
                        toggleRead(n.id);
                        setFeedback(null);
                      }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={
                        n.read
                          ? `Mark "${n.title}" as unread`
                          : `Mark "${n.title}" as read`
                      }
                      style={styles.toggleReadBtn}
                    >
                      <Text style={[styles.toggleReadText, { color: accent }]}>
                        {n.read ? 'Mark Unread' : 'Read'}
                      </Text>
                    </Pressable>
                    {safeRoute ? (
                      <Pressable
                        onPress={() => handleOpenNotification(n.id)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Open "${n.title}"`}
                        style={styles.chevronBtn}
                      >
                        <ChevronRight size={16} color={COLORS.textMuted} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              </Card>
            );
          })
        )}

        {/* Alert Preferences */}
        <Card style={styles.prefsCard}>
          <Pressable
            onPress={() => setPrefsExpanded((prev) => !prev)}
            accessibilityRole="button"
            accessibilityState={{ expanded: prefsExpanded }}
            accessibilityLabel="Toggle Alert Preferences"
            style={styles.prefsHeaderRow}
          >
            <View style={styles.prefsHeaderText}>
              <CardHeader
                title="Alert Preferences"
                subtitle="Saved workspace alert configuration"
              />
            </View>
            {prefsExpanded ? (
              <ChevronUp size={18} color={COLORS.textMuted} />
            ) : (
              <ChevronDown size={18} color={COLORS.textMuted} />
            )}
          </Pressable>

          {prefsExpanded ? (
            <View style={styles.prefsList}>
              <Text style={styles.prefsNote}>
                Preferences are saved per workspace. They do not currently suppress generated alerts.
              </Text>
              {NOTIFICATION_PREF_OPTIONS.map((opt, idx) => {
                const enabled = activePrefs[opt.key];
                return (
                  <View
                    key={opt.key}
                    style={[
                      styles.prefRow,
                      idx > 0 && styles.prefRowBorder,
                    ]}
                  >
                    <Text style={styles.prefLabel}>{opt.label}</Text>
                    <Switch
                      value={enabled}
                      disabled={!isCrmHydratedForTenant}
                      onValueChange={() => handleTogglePref(opt.key)}
                      trackColor={{ false: COLORS.border, true: accent }}
                      thumbColor={COLORS.white}
                      accessibilityLabel={opt.label}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: enabled }}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  topActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  feedbackText: {
    flex: 1,
    fontSize: FONT_SIZE.xs,
    color: COLORS.textPrimary,
    fontWeight: '500',
  },
  feedbackDismiss: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterChipTextActive: {
    color: COLORS.white,
  },
  cardBodyPressable: {
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.full,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
    color: COLORS.textPrimary,
  },
  titleUnread: {
    fontWeight: '700',
  },
  titleRead: {
    fontWeight: '600',
  },
  message: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  time: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toggleReadBtn: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSubtle,
  },
  toggleReadText: {
    fontSize: 11,
    fontWeight: '700',
  },
  chevronBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefsCard: {
    marginTop: 4,
    gap: 8,
  },
  prefsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  prefsHeaderText: {
    flex: 1,
  },
  prefsList: {
    gap: 2,
  },
  prefsNote: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginBottom: 4,
    lineHeight: 16,
  },
  prefRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 6,
  },
  prefRowBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  prefLabel: {
    flex: 1,
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
});
