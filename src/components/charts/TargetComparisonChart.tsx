import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { toggleChartSelection } from '@/services/analytics';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';

export interface TargetComparisonChartRow {
  id: string;
  owner: string;
  target: number;
  achieved: number;
  pct: number;
  remaining?: number;
}

interface TargetComparisonChartProps {
  rows: TargetComparisonChartRow[];
  formatCurrency: (amount: number) => string;
  accentColor?: string;
  showRemainingDetail?: boolean;
}

export const TargetComparisonChart: React.FC<TargetComparisonChartProps> = ({
  rows,
  formatCurrency,
  accentColor = COLORS.accent,
  showRemainingDetail = false,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const maxVal = Math.max(
    1,
    ...rows.flatMap((r) => [r.target, r.achieved])
  );

  const selectedRow = selectedId
    ? rows.find((r) => r.id === selectedId) ?? null
    : null;

  return (
    <View style={styles.container}>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: COLORS.chartSlate }]} />
          <Text style={styles.legendText}>Target</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>Achieved</Text>
        </View>
        {showRemainingDetail ? (
          <Text style={styles.hintText}>Tap row for details</Text>
        ) : null}
      </View>

      {showRemainingDetail && selectedRow ? (
        <Pressable
          onPress={() => setSelectedId(null)}
          accessibilityRole="button"
          accessibilityLabel={`${selectedRow.owner}: Achieved ${formatCurrency(selectedRow.achieved)}, Target ${formatCurrency(selectedRow.target)}, Remaining ${formatCurrency(selectedRow.remaining ?? Math.max(0, selectedRow.target - selectedRow.achieved))}, ${selectedRow.pct}%. Tap to dismiss.`}
          style={[styles.detailCard, { borderColor: accentColor }]}
        >
          <View style={styles.detailHeader}>
            <Text style={styles.detailTitle} numberOfLines={1}>
              {selectedRow.owner}
            </Text>
            <Text style={styles.detailDismiss}>Tap to dismiss</Text>
          </View>
          <View style={styles.detailMetrics}>
            <Text style={styles.detailMetric}>
              Achieved: <Text style={styles.detailStrong}>{formatCurrency(selectedRow.achieved)}</Text>
            </Text>
            <Text style={styles.detailMetric}>
              Target: <Text style={styles.detailStrong}>{formatCurrency(selectedRow.target)}</Text>
            </Text>
            <Text style={styles.detailMetric}>
              Remaining:{' '}
              <Text style={styles.detailStrong}>
                {formatCurrency(
                  selectedRow.remaining ?? Math.max(0, selectedRow.target - selectedRow.achieved)
                )}
              </Text>
            </Text>
            <Text style={[styles.detailStrong, { color: accentColor }]}>
              {selectedRow.pct}%
            </Text>
          </View>
        </Pressable>
      ) : null}

      <View style={styles.rowsWrap}>
        {rows.map((row) => {
          const isSel = selectedRow?.id === row.id;
          const remaining = row.remaining ?? Math.max(0, row.target - row.achieved);
          const targetPct = Math.max(2, Math.round((row.target / maxVal) * 100));
          const achievedPct = row.achieved > 0 ? Math.max(2, Math.round((row.achieved / maxVal) * 100)) : 0;
          return (
            <Pressable
              key={row.id}
              onPress={
                showRemainingDetail
                  ? () => setSelectedId((prev) => toggleChartSelection(prev, row.id))
                  : undefined
              }
              disabled={!showRemainingDetail}
              style={[
                styles.row,
                isSel && [styles.rowSelected, { borderColor: accentColor }],
              ]}
              accessible
              accessibilityRole={showRemainingDetail ? 'button' : 'summary'}
              accessibilityState={showRemainingDetail ? { selected: isSel } : undefined}
              accessibilityLabel={`${row.owner}: Target ${formatCurrency(row.target)}, Achieved ${formatCurrency(row.achieved)}, Remaining ${formatCurrency(remaining)} (${row.pct}%)`}
            >
              <View style={styles.rowHeader}>
                <Text style={styles.ownerName} numberOfLines={1}>
                  {row.owner}
                </Text>
                <Text style={styles.pctText}>{row.pct}%</Text>
              </View>

              <View style={styles.barGroup}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${targetPct}%`, backgroundColor: COLORS.chartSlate },
                    ]}
                  />
                </View>
                <Text style={styles.barValue}>{formatCurrency(row.target)}</Text>
              </View>

              <View style={styles.barGroup}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { width: `${achievedPct}%`, backgroundColor: accentColor },
                    ]}
                  />
                </View>
                <Text style={[styles.barValue, { color: COLORS.textPrimary, fontWeight: '700' }]}>
                  {formatCurrency(row.achieved)}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { gap: 12 },
  legendRow: { flexDirection: 'row', gap: 14, alignItems: 'center', flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  hintText: { fontSize: 10, color: COLORS.textMuted, marginLeft: 'auto' },
  detailCard: {
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    gap: 4,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  detailTitle: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '800', color: COLORS.textPrimary },
  detailDismiss: { fontSize: 10, color: COLORS.textMuted },
  detailMetrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  detailMetric: { fontSize: 11, color: COLORS.textSecondary, fontVariant: ['tabular-nums'] },
  detailStrong: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  rowsWrap: { gap: 10 },
  row: { gap: 5, padding: 6, borderRadius: RADIUS.md, borderWidth: 1, borderColor: 'transparent' },
  rowSelected: { backgroundColor: COLORS.surfaceSubtle },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  ownerName: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  pctText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  barGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barTrack: { flex: 1, height: 10, borderRadius: RADIUS.full, backgroundColor: COLORS.surfaceSubtle, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: RADIUS.full },
  barValue: { width: 92, textAlign: 'right', fontSize: 10, fontWeight: '600', color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
});
