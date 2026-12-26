import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { EmptyState } from '@/components/ui/EmptyState';
import { toggleChartSelection } from '@/services/analytics';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { TrendPoint } from '@/types/erp';

interface OrdersVsQuotesChartProps {
  data: TrendPoint[];
  accentColor?: string;
}

export const OrdersVsQuotesChart: React.FC<OrdersVsQuotesChartProps> = ({
  data,
  accentColor = COLORS.accent,
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <EmptyState
        title="No order vs quote history"
        description="Monthly orders and quotations will appear once activity is recorded."
      />
    );
  }

  const safeSelected =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? selectedIndex
      : null;
  const selectedPoint = safeSelected !== null ? data[safeSelected] : null;

  const width = 320;
  const height = 180;
  const padLeft = 34;
  const padBottom = 26;
  const padTop = 10;
  const padRight = 8;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [Math.max(0, d.quotations), Math.max(0, d.orders)])
  );
  const groupW = chartW / Math.max(1, data.length);
  const barW = Math.min(14, groupW * 0.28);

  const ticks = [0, 0.5, 1];
  const a11ySummary = data
    .map((d) => `${d.period}: ${d.orders} orders, ${d.quotations} quotations`)
    .join('; ');

  return (
    <View>
      <View
        style={styles.legendRow}
        accessible
        accessibilityLabel={`Orders vs Quotations chart. ${a11ySummary}`}
      >
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: COLORS.chartSlate }]} />
          <Text style={styles.legendText}>Quotations</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: accentColor }]} />
          <Text style={styles.legendText}>Confirmed Orders</Text>
        </View>
        <Text style={styles.hintText}>Tap month for details</Text>
      </View>

      {selectedPoint ? (
        <Pressable
          onPress={() => setSelectedIndex(null)}
          accessibilityRole="button"
          accessibilityLabel={`${selectedPoint.period}: ${selectedPoint.orders} orders, ${selectedPoint.quotations} quotations. Tap to dismiss.`}
          style={[styles.tooltip, { borderColor: accentColor }]}
        >
          <View style={styles.tooltipHeader}>
            <Text style={styles.tooltipTitle}>{selectedPoint.period}</Text>
            <Text style={styles.tooltipDismiss}>Tap to dismiss</Text>
          </View>
          <View style={styles.tooltipValuesRow}>
            <Text style={[styles.tooltipVal, { color: accentColor }]}>
              Orders: {selectedPoint.orders}
            </Text>
            <Text style={[styles.tooltipVal, { color: COLORS.textSecondary }]}>
              Quotations: {selectedPoint.quotations}
            </Text>
          </View>
        </Pressable>
      ) : null}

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
                {Math.round(maxVal * t)}
              </SvgText>
            </React.Fragment>
          );
        })}

        {data.map((d, idx) => {
          const centerX = padLeft + idx * groupW + groupW / 2;
          const safeQ = Math.max(0, d.quotations);
          const safeO = Math.max(0, d.orders);
          const qH = safeQ > 0 ? Math.max(2, (safeQ / maxVal) * chartH) : 0;
          const oH = safeO > 0 ? Math.max(2, (safeO / maxVal) * chartH) : 0;
          const isSel = safeSelected === idx;
          const dimmed = safeSelected !== null && !isSel;
          return (
            <React.Fragment key={`${d.period}-${idx}`}>
              {isSel ? (
                <Rect
                  x={padLeft + idx * groupW + 2}
                  y={padTop}
                  width={Math.max(0, groupW - 4)}
                  height={chartH}
                  rx={6}
                  fill={COLORS.surfaceSubtle}
                />
              ) : null}
              {qH > 0 ? (
                <Rect
                  x={centerX - barW - 2}
                  y={padTop + chartH - qH}
                  width={barW}
                  height={qH}
                  rx={3}
                  fill={COLORS.chartSlate}
                  opacity={dimmed ? 0.35 : 1}
                />
              ) : null}
              {oH > 0 ? (
                <Rect
                  x={centerX + 2}
                  y={padTop + chartH - oH}
                  width={barW}
                  height={oH}
                  rx={3}
                  fill={accentColor}
                  opacity={dimmed ? 0.35 : 1}
                />
              ) : null}
              <SvgText
                x={centerX}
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

      <View style={styles.selectorRow}>
        {data.map((d, idx) => {
          const isSel = safeSelected === idx;
          return (
            <Pressable
              key={`oq-sel-${d.period}-${idx}`}
              onPress={() =>
                setSelectedIndex((prev) => toggleChartSelection(prev, idx))
              }
              accessibilityRole="button"
              accessibilityState={{ selected: isSel }}
              accessibilityLabel={`Select ${d.period}: ${d.orders} orders, ${d.quotations} quotations`}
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
