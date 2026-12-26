import React, { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Redirect, Stack, usePathname, useRouter } from 'expo-router';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadingState } from '@/components/ui/LoadingState';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS } from '@/theme';
import {
  ATTENDANCE_AUTO_CLOSED_MESSAGE,
  evaluateMandatoryAttendanceAccess,
  isAttendanceExemptRoute,
  isMandatoryAttendanceRole,
} from '@/utils/attendance';

export default function AppLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const currentUser = useAuthStore((s) => s.currentUser);
  const addToast = useAuthStore((s) => s.addToast);
  const { tenant } = usePermissions();
  const crmTenantId = useCrmStore((s) => s.tenantId);
  const attendance = useCrmStore((s) => s.attendance);
  const reconcileMidnightAutoCheckOut = useCrmStore(
    (s) => s.reconcileMidnightAutoCheckOut
  );

  const isCrmHydratedForTenant = Boolean(tenant?.id && crmTenantId === tenant.id);

  // Reconcile any prior-day open attendance records at tenant midnight on mount,
  // tenant switch, and whenever the app resumes to foreground.
  useEffect(() => {
    if (!isHydrated || !currentUser || !isCrmHydratedForTenant) return;

    const runReconcile = () => {
      const closed = reconcileMidnightAutoCheckOut(tenant?.timezone);
      if (closed > 0) {
        addToast({
          title: ATTENDANCE_AUTO_CLOSED_MESSAGE,
          description: `${closed} previous shift${closed === 1 ? ' was' : 's were'} closed at 12:00 AM.`,
          tone: 'warning',
        });
      }
    };

    runReconcile();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        runReconcile();
      }
    });
    return () => sub.remove();
  }, [
    isHydrated,
    currentUser,
    isCrmHydratedForTenant,
    tenant?.timezone,
    reconcileMidnightAutoCheckOut,
    addToast,
  ]);

  if (!isHydrated) {
    return <LoadingState message="Loading workspace..." />;
  }
  if (!currentUser) {
    return <Redirect href="/(auth)/login" />;
  }

  const requiresAttendance = isMandatoryAttendanceRole(currentUser);
  const isExemptRoute = isAttendanceExemptRoute(pathname);
  const access = evaluateMandatoryAttendanceAccess({
    user: currentUser,
    tenant,
    crmTenantId,
    attendance,
  });

  const blockCurrentRoute =
    requiresAttendance &&
    !isExemptRoute &&
    isCrmHydratedForTenant &&
    !access.allowed;

  return (
    <View style={styles.root}>
      <Stack screenOptions={{ headerShown: false }} />
      {blockCurrentRoute ? (
        <View style={[StyleSheet.absoluteFill, styles.blockedBackdrop]} pointerEvents="auto" />
      ) : null}
      <ConfirmDialog
        visible={blockCurrentRoute}
        title={
          access.status === 'checked_out'
            ? 'Shift Completed for Today'
            : 'Attendance Check-In Required'
        }
        description={
          access.reason ??
          'Attendance check-in is required. Please check in before performing business activities.'
        }
        confirmLabel="Go to Attendance"
        cancelLabel="My Profile"
        onConfirm={() => router.replace('/(app)/attendance')}
        onCancel={() => router.replace('/(app)/profile')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  blockedBackdrop: {
    backgroundColor: COLORS.background,
    zIndex: 10,
    elevation: 10,
  },
});
