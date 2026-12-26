import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING } from '@/theme';

interface StatCardProps {
  label: string;
  value: string | number;
  delta?: string;
  deltaTone?: 'positive' | 'warning' | 'danger' | 'neutral';
  subtitle?: string;
  icon?: React.ReactNode;
  accentSoft?: string;
  onPress?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  delta,
  deltaTone = 'neutral',
  subtitle,
  icon,
  accentSoft = COLORS.accentSoft,
  onPress,
}) => {
  const deltaColor =
    deltaTone === 'positive'
      ? COLORS.successFg
      : deltaTone === 'warning'
      ? COLORS.warningFg
      : deltaTone === 'danger'
      ? COLORS.dangerFg
      : COLORS.textSecondary;

  const deltaBg =
    deltaTone === 'positive'
      ? COLORS.successSoft
      : deltaTone === 'warning'
      ? COLORS.warningSoft
      : deltaTone === 'danger'
      ? COLORS.dangerSoft
      : COLORS.surfaceSubtle;

  const inner = (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <Text style={styles.label} numberOfLines={2}>
          {label}
        </Text>
        {icon ? <View style={[styles.iconBox, { backgroundColor: accentSoft }]}>{icon}</View> : null}
      </View>
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {delta ? (
        <View style={[styles.deltaBadge, { backgroundColor: deltaBg }]}>
          <Text style={[styles.deltaText, { color: deltaColor }]} numberOfLines={1}>
            {delta}
          </Text>
        </View>
      ) : null}
      {subtitle ? (
        <Text style={styles.subtitle} numberOfLines={2}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.wrapper, pressed && { opacity: 0.85 }]}
      >
        {inner}
      </Pressable>
    );
  }
  return <View style={styles.wrapper}>{inner}</View>;
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
  },
  card: {
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md + 2,
    ...SHADOWS.card,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  label: {
    flex: 1,
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    fontSize: FONT_SIZE.xl,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginTop: 8,
    fontVariant: ['tabular-nums'],
  },
  deltaBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    marginTop: 6,
  },
  deltaText: {
    fontSize: 11,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 5,
    lineHeight: 15,
  },
});
