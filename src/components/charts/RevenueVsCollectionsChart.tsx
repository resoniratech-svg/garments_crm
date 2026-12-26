import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';
import { EmptyState } from '@/components/ui/EmptyState';
import { toggleChartSelection } from '@/services/analytics';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { TrendPoint } from '@/types/erp';

interface RevenueVsCollectionsChartProps {
  data: TrendPoint[];
  accentColor?: string;
  accentSoftColor?: string;
  formatCompact?: (amount: number) => string;
  formatCurrency?: (amount: number) => string;
  showValues?: boolean;
}

function defaultCompact(n: number): string {
  if (n >= 10000000) return `${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return `${Math.round(n)}`;
}

export const RevenueVsCollectionsChart: React.FC<RevenueVsCollectionsChartProps> = ({
  data,
  accentColor = COLORS.accent,
  accentSoftColor = COLORS.accentSoft,
  formatCompact = defaultCompact,
  formatCurrency = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`,
  showValues = true,
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <EmptyState
        title="No trend data available"
        description="Monthly revenue and collections will appear once history is recorded."
      />
    );
  }

  const safeSelected =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? selectedIndex
      : null;
  const selectedPoint = safeSelected !== null ? data[safeSelected] : null;

  const width = 320;
  const height = 190;
  const padLeft = 40;
  const padRight = 12;
  const padBottom = 26;
  const padTop = 12;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.revenue, d.collections])
  );
  const stepX = data.length > 1 ? chartW / (data.length - 1) : 0;

  const pointX = (idx: number) =>
    data.length > 1 ? padLeft + idx * stepX : padLeft + chartW / 2;
  const pointY = (val: number) =>
    padTop + chartH - (Math.max(0, val) / maxVal) * chartH;

  const revPts = data.map((d, idx) => `${pointX(idx)},${pointY(d.revenue)}`).join(' ');
  const colPts = data.map((d, idx) => `${pointX(idx)},${pointY(d.collections)}`).join(' ');

  const areaPath =
    data.length > 1
      ? [
          `M ${pointX(0)} ${padTop + chartH}`,
          ...data.map((d, idx) => `L ${pointX(idx)} ${pointY(d.revenue)}`),
          `L ${pointX(data.length - 1)} ${padTop + chartH}`,
          'Z',
        ].join(' ')
      : '';

  const ticks = [0, 0.5, 1];
  const a11ySummary = showValues
    ? data
        .map(
          (d) =>
            `${d.period}: Revenue ${formatCompact(d.revenue)}, Collections ${formatCompact(d.collections)}`
        )
        .join('; ')
    : 'Revenue and collections values are restricted.';

  return (
    <View>
      <View
        style={styles.legendRow}
        accessible
        accessibilityLabel={`Revenue vs Collections chart. ${a11ySummary}`}
      >
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>Revenue</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: COLORS.success }]} />
          <Text style={styles.legendText}>Collections</Text>
        </View>
        <Text style={styles.hintText}>Tap month for details</Text>
      </View>

      {selectedPoint ? (
        <Pressable
          onPress={() => setSelectedIndex(null)}
          accessibilityRole="button"
          accessibilityLabel={
            showValues
              ? `${selectedPoint.period}: Revenue ${formatCurrency(selectedPoint.revenue)}, Collections ${formatCurrency(selectedPoint.collections)}. Tap to dismiss.`
              : `${selectedPoint.period}: Values restricted. Tap to dismiss.`
          }
          style={[styles.tooltip, { borderColor: accentColor }]}
        >
          <View style={styles.tooltipHeader}>
            <Text style={styles.tooltipTitle}>{selectedPoint.period}</Text>
            <Text style={styles.tooltipDismiss}>Tap to dismiss</Text>
          </View>
          {showValues ? (
            <View style={styles.tooltipValuesRow}>
              <Text style={[styles.tooltipVal, { color: accentColor }]}>
                Rev: {formatCurrency(selectedPoint.revenue)}
              </Text>
              <Text style={[styles.tooltipVal, { color: COLORS.successFg }]}>
                Col: {formatCurrency(selectedPoint.collections)}
              </Text>
            </View>
          ) : (
            <Text style={styles.tooltipMeta}>Restricted</Text>
          )}
        </Pressable>
      ) : null}

      <View style={styles.svgWrap}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          {ticks.map((t) => {
            const y = padTop + chartH - t * chartH;
            return (
              <React.Fragment key={t}>
                <Line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke={COLORS.border}
                  strokeDasharray="3,3"
                  strokeWidth={1}
                />
                <SvgText
                  x={padLeft - 6}
                  y={y + 4}
                  fontSize={9}
                  fill={COLORS.textMuted}
                  textAnchor="end"
                >
                  {showValues ? formatCompact(maxVal * t) : '—'}
                </SvgText>
              </React.Fragment>
            );
          })}

          {areaPath ? (
            <Path d={areaPath} fill={accentSoftColor} opacity={0.85} />
          ) : null}

          {safeSelected !== null ? (
            <Line
              x1={pointX(safeSelected)}
              y1={padTop}
              x2={pointX(safeSelected)}
              y2={padTop + chartH}
              stroke={accentColor}
              strokeDasharray="3,3"
              strokeWidth={1.2}
              opacity={0.7}
            />
          ) : null}

          {data.length > 1 ? (
            <>
              <Polyline
                points={revPts}
                fill="none"
                stroke={accentColor}
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <Polyline
                points={colPts}
                fill="none"
                stroke={COLORS.success}
                strokeWidth={2.2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          ) : null}

          {data.map((d, idx) => {
            const cx = pointX(idx);
            const isSel = safeSelected === idx;
            return (
              <React.Fragment key={`${d.period}-${idx}`}>
                <Circle
                  cx={cx}
                  cy={pointY(d.revenue)}
                  r={isSel ? 5.5 : 3}
                  fill={accentColor}
                  stroke={isSel ? COLORS.white : undefined}
                  strokeWidth={isSel ? 1.5 : 0}
                />
                <Circle
                  cx={cx}
                  cy={pointY(d.collections)}
                  r={isSel ? 5.5 : 3}
                  fill={COLORS.success}
                  stroke={isSel ? COLORS.white : undefined}
                  strokeWidth={isSel ? 1.5 : 0}
                />
                <SvgText
                  x={cx}
                  y={height - 8}
                  fontSize={10}
                  fontWeight={isSel ? '700' : '400'}
                  fill={isSel ? COLORS.textPrimary : COLORS.textMuted}
                  textAnchor="middle"
                >
                  {d.period}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
      </View>

      <View style={styles.selectorRow}>
        {data.map((d, idx) => {
          const isSel = safeSelected === idx;
          return (
            <Pressable
              key={`sel-${d.period}-${idx}`}
              onPress={() =>
                setSelectedIndex((prev) => toggleChartSelection(prev, idx))
              }
              accessibilityRole="button"
              accessibilityState={{ selected: isSel }}
              accessibilityLabel={
                showValues
                  ? `Select ${d.period}: Revenue ${formatCurrency(d.revenue)}, Collections ${formatCurrency(d.collections)}`
                  : `Select ${d.period}: Values restricted`
              }
              style={[
                styles.monthChip,
                isSel && { backgroundColor: accentColor, borderColor: accentColor },
              ]}
            >
              <Text
                style={[
                  styles.monthChipText,
                  isSel && { color: COLORS.white },
                ]}
              >
                {d.period}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
    marginBottom: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendText: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  hintText: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginLeft: 'auto',
  },
  tooltip: {
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    marginBottom: 8,
    gap: 2,
  },
  tooltipHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tooltipTitle: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  tooltipDismiss: {
    fontSize: 10,
    color: COLORS.textMuted,
  },
  tooltipValuesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  tooltipVal: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tooltipMeta: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textMuted,
  },
  svgWrap: { width: '100%' },
  selectorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 6,
  },
  monthChip: {
    flex: 1,
    minWidth: 42,
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  monthChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
});
