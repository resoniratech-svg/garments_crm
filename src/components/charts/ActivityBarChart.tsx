import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { toggleChartSelection } from '@/services/analytics';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';

export interface ActivityBarChartItem {
  key: string;
  label: string;
  count: number;
}

interface ActivityBarChartProps {
  items: ActivityBarChartItem[];
  barColor?: string;
}

export const ActivityBarChart: React.FC<ActivityBarChartProps> = ({
  items,
  barColor = COLORS.accent,
}) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  if (!items || items.length === 0) {
    return (
      <EmptyState
        title="No activity metrics"
        description="Operational activity metrics will appear when authorized data is available."
      />
    );
  }

  const maxCount = Math.max(1, ...items.map((i) => Math.max(0, i.count)));
  const selectedItem = selectedKey
    ? items.find((i) => i.key === selectedKey) ?? null
    : null;

  return (
    <View style={styles.wrap}>
      {selectedItem ? (
        <Pressable
          onPress={() => setSelectedKey(null)}
          accessibilityRole="button"
          accessibilityLabel={`${selectedItem.label}: ${Math.max(0, selectedItem.count)} records in scope. Tap to dismiss.`}
          style={[styles.detailStrip, { borderColor: barColor }]}
        >
          <Text style={styles.detailText}>
            <Text style={styles.detailStrong}>{selectedItem.label}:</Text>{' '}
            {Math.max(0, selectedItem.count)} in authorized scope
          </Text>
          <Text style={styles.dismissText}>Tap to dismiss</Text>
        </Pressable>
      ) : null}

      {items.map((item) => {
        const safeCount = Math.max(0, item.count);
        const pct = safeCount > 0 ? Math.max(3, Math.round((safeCount / maxCount) * 100)) : 0;
        const isSel = selectedItem?.key === item.key;
        return (
          <Pressable
            key={item.key}
            onPress={() =>
              setSelectedKey((prev) => toggleChartSelection(prev, item.key))
            }
            style={[
              styles.row,
              isSel && [styles.rowSelected, { borderColor: barColor }],
            ]}
            accessible
            accessibilityRole="button"
            accessibilityState={{ selected: isSel }}
            accessibilityLabel={`${item.label}: ${safeCount}`}
          >
            <View style={styles.header}>
              <Text style={styles.label} numberOfLines={1}>
                {item.label}
              </Text>
              <Text style={styles.count}>{safeCount}</Text>
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  { width: `${pct}%`, backgroundColor: barColor },
                ]}
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  detailStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    gap: 8,
  },
  detailText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, flex: 1 },
  detailStrong: { fontWeight: '800', color: COLORS.textPrimary },
  dismissText: { fontSize: 10, color: COLORS.textMuted },
  row: {
    gap: 4,
    padding: 6,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  rowSelected: { backgroundColor: COLORS.surfaceSubtle },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  count: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 10,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADIUS.full,
  },
});
