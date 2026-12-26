import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2, LogIn, MapPin } from 'lucide-react-native';
import { usePermissions } from '@/hooks/usePermissions';
import { captureAttendanceGps } from '@/services/gps';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { getTodayIsoDate } from '@/utils/date';
import { Button } from '@/components/ui/Button';

export const ShiftBanner: React.FC = () => {
  const { user, tenant, directReportIds, isExecutive, accent, accentSoft, accentBorder, accentFg } = usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const attendance = useCrmStore((s) => s.attendance);
  const checkIn = useCrmStore((s) => s.checkIn);
  const [busy, setBusy] = useState(false);

  if (!user || !isExecutive) return null;

  const today = getTodayIsoDate(tenant?.timezone);
  const todayRecord = attendance.find((a) => a.employeeId === user.id && a.date === today);

  if (todayRecord) {
    return (
      <View style={[styles.banner, { backgroundColor: COLORS.successSoft, borderColor: COLORS.successBorder }]}>
        <CheckCircle2 size={18} color={COLORS.success} />
        <View style={styles.textWrap}>
          <Text style={[styles.title, { color: COLORS.successFg }]}>
            {todayRecord.checkOutTime
              ? `Shift completed (${todayRecord.checkInTime} – ${todayRecord.checkOutTime})`
              : `Checked in at ${todayRecord.checkInTime}`}
          </Text>
          <Text style={[styles.sub, { color: COLORS.successFg }]}>
            GPS Status: {todayRecord.locationStatus}
          </Text>
        </View>
      </View>
    );
  }

  const handleCheckIn = async () => {
    setBusy(true);
    const gps = await captureAttendanceGps();

    const res = checkIn(
      {
        employeeId: user.id,
        employeeName: user.name,
        branchId: user.branchId ?? tenant?.branches[0]?.id ?? '',
        branchName: user.branchName ?? tenant?.branches[0]?.name ?? 'HQ',
        locationStatus: gps.locationStatus,
        coordinates: gps.coordinates,
        accuracyMeters: gps.accuracyMeters,
        checkInLocation: gps.snapshot,
      },
      { user, directReportIds, tenant }
    );
    setBusy(false);
    if (!res.ok) {
      addToast({ title: res.error ?? 'Could not check in', tone: 'warning' });
      return;
    }
    addToast({
      title: `Shift check-in recorded${res.record ? ` (${res.record.status})` : ''}`,
      description:
        gps.locationStatus === 'Verified'
          ? gps.address ?? 'Coordinates verified. Address unavailable.'
          : `Checked in with status: ${gps.locationStatus}.`,
      tone:
        gps.locationStatus === 'Verified' &&
        !gps.isInaccurate &&
        res.record?.status === 'Present'
          ? 'success'
          : 'warning',
    });
  };

  return (
    <View style={[styles.banner, { backgroundColor: accentSoft, borderColor: accentBorder }]}>
      <MapPin size={18} color={accentFg} />
      <View style={styles.textWrap}>
        <Text style={[styles.title, { color: accentFg }]}>Start your shift</Text>
        <Text style={[styles.sub, { color: COLORS.textSecondary }]}>
          Check in with location consent to begin today’s visits.
        </Text>
      </View>
      <Button
        label="Check In"
        size="sm"
        accentColor={accent}
        loading={busy}
        icon={<LogIn size={14} color={COLORS.white} />}
        onPress={handleCheckIn}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: 10,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '700',
  },
  sub: {
    fontSize: 11,
    marginTop: 1,
  },
});
