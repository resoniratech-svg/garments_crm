import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Bell } from 'lucide-react-native';
import { TenantLogoMark } from '@/components/branding/Logos';
import { usePermissions } from '@/hooks/usePermissions';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { getVisibleNotificationsForTenant } from '@/utils/notifications';

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  rightAction?: React.ReactNode;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  showBack = false,
  rightAction,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { user, tenant, accent, can } = usePermissions();
  const normalizedPath = pathname
    .replace(/^\/\(app\)/, '')
    .replace(/^\/\(tabs\)/, '')
    .toLowerCase();
  const isOnNotifications =
    normalizedPath === '/notifications' || normalizedPath.startsWith('/notifications/');
  const notifications = useCrmStore((s) => s.notifications);
  const crmTenantId = useCrmStore((s) => s.tenantId);
  const unread = getVisibleNotificationsForTenant({
    activeTenantId: tenant?.id ?? null,
    crmTenantId,
    notifications,
    user,
    can,
  }).filter((n) => !n.read).length;

  const defaultSubtitle =
    [tenant?.name?.trim(), user?.roleLabel?.trim()].filter(Boolean).join(' • ') || 'Workspace';

  return (
    <View style={[styles.wrap, { paddingTop: Math.max(insets.top, 8) + 6 }]}>
      <View style={styles.row}>
        <View style={styles.left}>
          {showBack ? (
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)'))}
              style={styles.iconBtn}
              hitSlop={8}
            >
              <ArrowLeft size={20} color={COLORS.textPrimary} />
            </Pressable>
          ) : (
            <TenantLogoMark tenant={tenant} size={34} />
          )}
          <View style={styles.titleBlock}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle ?? defaultSubtitle}
            </Text>
          </View>
        </View>

        <View style={styles.right}>
          {rightAction}
          <Pressable
            disabled={isOnNotifications}
            accessibilityState={{ disabled: isOnNotifications }}
            onPress={() => {
              if (isOnNotifications) return;
              router.push('/(app)/notifications');
            }}
            style={styles.iconBtn}
            hitSlop={8}
          >
            <Bell size={19} color={COLORS.textSecondary} />
            {unread > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => router.push('/(app)/profile')}
            style={[styles.avatar, { backgroundColor: `${accent}1A`, borderColor: `${accent}44` }]}
          >
            <Text style={[styles.avatarText, { color: accent }]}>
              {user?.avatarInitials ?? 'U'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingHorizontal: SPACING.md + 2,
    paddingBottom: SPACING.sm + 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: FONT_SIZE.md + 1,
    fontWeight: '800',
    color: COLORS.textHeading,
  },
  subtitle: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 6,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '700',
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '800',
  },
});
