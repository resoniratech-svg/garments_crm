import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING } from '@/theme';
import { getTodayIsoDate } from '@/utils/date';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface IsoDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function parseIsoDateParts(iso?: string): IsoDateParts | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > maxDay) return null;
  return { year, month, day };
}

export function toIsoDateString(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatDisplayDate(iso?: string): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return '';
  return `${String(parts.day).padStart(2, '0')} ${MONTH_SHORT[parts.month - 1]} ${parts.year}`;
}

/**
 * Returns a 7-column calendar grid (leading/trailing nulls for padding)
 * using UTC weekday/month calculations so local timezones never shift dates.
 */
export function buildCalendarMonthGrid(year: number, month: number): Array<number | null> {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

interface DatePickerFieldProps {
  value: string; // 'YYYY-MM-DD' or ''
  onChange: (isoDate: string) => void;
  placeholder?: string;
  accentColor?: string;
  allowClear?: boolean;
  disabled?: boolean;
  minDate?: string; // 'YYYY-MM-DD' inclusive lower bound
  maxDate?: string; // 'YYYY-MM-DD' inclusive upper bound
  timeZone?: string;
  containerStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export const DatePickerField: React.FC<DatePickerFieldProps> = ({
  value,
  onChange,
  placeholder = 'Select date',
  accentColor = '#4F46E5',
  allowClear = true,
  disabled = false,
  minDate,
  maxDate,
  timeZone = 'Asia/Kolkata',
  containerStyle,
  accessibilityLabel = 'Select date filter',
}) => {
  const insets = useSafeAreaInsets();
  const todayIso = getTodayIsoDate(timeZone);
  const [open, setOpen] = useState(false);

  const initialParts = parseIsoDateParts(value) ?? parseIsoDateParts(todayIso) ?? { year: 2026, month: 12, day: 1 };
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const handleOpen = () => {
    if (disabled) return;
    const parts = parseIsoDateParts(value) ?? parseIsoDateParts(todayIso);
    if (parts) {
      setViewYear(parts.year);
      setViewMonth(parts.month);
    }
    setOpen(true);
  };

  const shiftMonth = (delta: number) => {
    let nextMonth = viewMonth + delta;
    let nextYear = viewYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  };

  const cells = useMemo(() => buildCalendarMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const displayValue = formatDisplayDate(value);

  return (
    <>
      <View style={[styles.field, disabled && styles.fieldDisabled, containerStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={handleOpen}
          style={({ pressed }) => [
            styles.fieldTrigger,
            !disabled && pressed && { opacity: 0.72 },
          ]}
        >
          <Calendar size={15} color={disabled ? COLORS.textMuted : value ? accentColor : COLORS.textPlaceholder} />
          <Text
            numberOfLines={1}
            style={[
              styles.fieldText,
              (!displayValue || disabled) && styles.placeholderText,
            ]}
          >
            {displayValue || placeholder}
          </Text>
        </Pressable>
        {allowClear && value && !disabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear selected date"
            hitSlop={8}
            onPress={() => onChange('')}
            style={styles.clearBtn}
          >
            <X size={14} color={COLORS.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <View style={[styles.overlay, { paddingBottom: Math.max(insets.bottom, SPACING.lg) }]}>
          <Pressable
            accessibilityLabel="Close date picker"
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
          />
          <View style={styles.dialog}>
            <View style={styles.header}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                onPress={() => shiftMonth(-1)}
                style={styles.navBtn}
              >
                <ChevronLeft size={18} color={COLORS.textPrimary} />
              </Pressable>
              <Text style={styles.monthTitle}>
                {MONTH_NAMES[viewMonth - 1]} {viewYear}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                onPress={() => shiftMonth(1)}
                style={styles.navBtn}
              >
                <ChevronRight size={18} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((wd) => (
                <Text key={wd} style={styles.weekLabel}>
                  {wd}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {cells.map((day, idx) => {
                if (day === null) {
                  return <View key={`empty-${idx}`} style={styles.dayCell} />;
                }
                const iso = toIsoDateString(viewYear, viewMonth, day);
                const isSelected = value === iso;
                const isToday = todayIso === iso;
                const isOutOfRange = Boolean(
                  (minDate && iso < minDate) || (maxDate && iso > maxDate)
                );
                return (
                  <Pressable
                    key={iso}
                    accessibilityRole="button"
                    accessibilityLabel={formatDisplayDate(iso)}
                    accessibilityState={{ disabled: isOutOfRange, selected: isSelected }}
                    disabled={isOutOfRange}
                    onPress={() => {
                      if (isOutOfRange) return;
                      onChange(iso);
                      setOpen(false);
                    }}
                    style={[
                      styles.dayCell,
                      isToday && !isSelected && [styles.todayCell, { borderColor: accentColor }],
                      isSelected && { backgroundColor: accentColor },
                      isOutOfRange && styles.dayCellDisabled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        isToday && !isSelected && { color: accentColor, fontWeight: '700' },
                        isSelected && { color: COLORS.white, fontWeight: '700' },
                        isOutOfRange && styles.dayTextDisabled,
                      ]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.footer}>
              {(() => {
                const todayDisabled = Boolean(
                  (minDate && todayIso < minDate) || (maxDate && todayIso > maxDate)
                );
                return (
                  <Pressable
                    disabled={todayDisabled}
                    accessibilityState={{ disabled: todayDisabled }}
                    onPress={() => {
                      if (todayDisabled) return;
                      onChange(todayIso);
                      setOpen(false);
                    }}
                    style={[styles.footerBtn, todayDisabled && { opacity: 0.4 }]}
                  >
                    <Text style={[styles.footerBtnText, { color: accentColor }]}>Today</Text>
                  </Pressable>
                );
              })()}
              <View style={styles.footerRight}>
                {allowClear && value ? (
                  <Pressable
                    onPress={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    style={styles.footerBtn}
                  >
                    <Text style={[styles.footerBtnText, { color: COLORS.dangerFg }]}>Clear</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setOpen(false)} style={styles.footerBtn}>
                  <Text style={[styles.footerBtnText, { color: COLORS.textSecondary }]}>Close</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    minWidth: 0,
  },
  fieldDisabled: {
    backgroundColor: COLORS.surfaceSubtle,
    opacity: 0.7,
  },
  fieldTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  fieldText: {
    flex: 1,
    fontSize: FONT_SIZE.xs,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  placeholderText: {
    color: COLORS.textPlaceholder,
    fontWeight: '500',
  },
  clearBtn: {
    padding: 2,
    borderRadius: RADIUS.full,
  },
  overlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.card,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceSubtle,
  },
  monthTitle: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.full,
    marginVertical: 1,
  },
  dayCellDisabled: {
    opacity: 0.3,
  },
  todayCell: {
    borderWidth: 1.5,
  },
  dayText: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textPrimary,
    fontWeight: '500',
  },
  dayTextDisabled: {
    color: COLORS.textMuted,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  footerBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  footerBtnText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
  },
});
