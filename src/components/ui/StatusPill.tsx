import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getStatusToneColors, StatusTone } from '@/theme';

interface StatusPillProps {
  label: string;
  tone?: StatusTone;
  hideDot?: boolean;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  label,
  tone = 'neutral',
  hideDot = false,
}) => {
  const colors = getStatusToneColors(tone);
  return (
    <View style={[styles.pill, { backgroundColor: colors.bg, borderColor: colors.border }]}>
      {!hideDot ? <View style={[styles.dot, { backgroundColor: colors.dot }]} /> : null}
      <Text style={[styles.text, { color: colors.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export function mapStatusToTone(status: string): StatusTone {
  const s = status.toLowerCase();
  if (['approved', 'completed', 'paid', 'present', 'active', 'converted', 'accepted', 'verified', 'checked out', 'dispatched'].includes(s)) {
    return 'success';
  }
  if (['draft', 'pending', 'pending approval', 'partially paid', 'in progress', 'late arrival', 'early check-out', 'sent', 'follow-up requested', 'scheduled', 'interested'].includes(s)) {
    return 'warning';
  }
  if (['rejected', 'overdue', 'cancelled', 'lost', 'missed', 'missed check-out', 'inactive', 'expired'].includes(s)) {
    return 'danger';
  }
  if (['confirmed', 'qualified', 'new', 'planned', 'processing', 'ready for dispatch'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  text: {
    fontSize: 11,
    fontWeight: '600',
  },
});
