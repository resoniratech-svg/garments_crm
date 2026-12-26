import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS, FONT_SIZE, RADIUS } from '@/theme';

interface TargetProgressBarProps {
  label: string;
  sublabel?: string;
  rightText: string;
  percent: number;
  color?: string;
}

export const TargetProgressBar: React.FC<TargetProgressBarProps> = ({
  label,
  sublabel,
  rightText,
  percent,
  color = COLORS.accent,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <View style={styles.leftText}>
          <Text style={styles.label} numberOfLines={1}>
            {label}
          </Text>
          {sublabel ? (
            <Text style={styles.sublabel} numberOfLines={1}>
              {' '}• {sublabel}
            </Text>
          ) : null}
        </View>
        <Text style={styles.rightText}>{rightText}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${clamped}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  leftText: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  label: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  sublabel: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  rightText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 8,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADIUS.full,
  },
});
