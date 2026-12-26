import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Text as SvgText } from 'react-native-svg';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  LogIn,
  LogOut,
  MapPin,
  Navigation,
  Route,
  Search,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { getGoogleMapsPointUrl, openExternalUrl } from '@/services/gps';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { getTodayIsoDate, shiftIsoDate } from '@/utils/date';
import {
  buildRouteTimeline,
  computeRouteMetrics,
  formatElapsedDuration,
  getRouteGoogleMapsUrl,
  getSelectableRouteEmployees,
  isValidCoordinate,
  pickDefaultRouteEmployeeId,
  RouteTimelineStop,
} from '@/utils/routeMap';

function getStopColor(stop: RouteTimelineStop, accent: string): { bg: string; fg: string; solid: string } {
  if (stop.kind === 'checkin') {
    return { bg: '#EEF2FF', fg: '#4338CA', solid: '#4F46E5' };
  }
  if (stop.kind === 'checkout') {
    return { bg: COLORS.surfaceSubtle, fg: '#334155', solid: '#475569' };
  }
  if (stop.statusLabel === 'Completed') {
    return { bg: COLORS.successSoft, fg: COLORS.successFg, solid: COLORS.success };
  }
  if (stop.statusLabel === 'In Progress') {
    return { bg: COLORS.warningSoft, fg: COLORS.warningFg, solid: '#D97706' };
  }
  if (stop.statusLabel === 'Missed') {
    return { bg: COLORS.dangerSoft, fg: COLORS.dangerFg, solid: COLORS.danger };
  }
  return { bg: COLORS.infoSoft, fg: accent, solid: accent };
}

function truncateLabel(text: string, maxLen = 14): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export const RouteMapScreen: React.FC = () => {
  const { user, tenant, scopeOf, directReportIds, hasCapability, accent, accentSoft } = usePermissions();
  const visitScope = scopeOf('visits');
  const attendanceScope = scopeOf('attendance');
  const hasMonitoringCap =
    hasCapability('viewAttendanceVisits') || hasCapability('monitorActivity');

  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allAttendance = useCrmStore((s) => s.attendance);
  const allVisits = useCrmStore((s) => s.visits);

  const activeTenantId = tenant?.id ?? null;
  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);
  const [selectedDate, setSelectedDate] = useState(today);
  const [empPickerOpen, setEmpPickerOpen] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const prevTenantIdRef = useRef<string | null>(activeTenantId);

  // Strictly scoped data pools (never expose out-of-scope tenant records)
  const scopedVisits = useMemo(
    () => filterByDataScope(allVisits, user, visitScope, directReportIds),
    [allVisits, user, visitScope, directReportIds]
  );

  const scopedAttendance = useMemo(
    () =>
      filterByDataScope(
        allAttendance,
        user,
        attendanceScope ?? visitScope,
        directReportIds
      ),
    [allAttendance, user, attendanceScope, visitScope, directReportIds]
  );

  const selectableEmployees = useMemo(
    () =>
      getSelectableRouteEmployees(
        employees,
        user,
        visitScope,
        directReportIds,
        hasMonitoringCap,
        tenant?.id ?? null
      ),
    [employees, user, visitScope, directReportIds, hasMonitoringCap, tenant?.id]
  );

  const [selectedEmpId, setSelectedEmpId] = useState<string>('');

  // Reset selected date, employee, and search cleanly when active tenant changes
  useEffect(() => {
    if (prevTenantIdRef.current !== activeTenantId) {
      prevTenantIdRef.current = activeTenantId;
      setSelectedDate(getTodayIsoDate(tenant?.timezone));
      setSelectedEmpId('');
      setEmpPickerOpen(false);
      setEmpSearch('');
    }
  }, [activeTenantId, tenant?.timezone]);

  // Stale employee guard & smart default selection (matches Web)
  useEffect(() => {
    if (selectableEmployees.length === 0) {
      if (selectedEmpId !== '') setSelectedEmpId('');
      return;
    }
    const stillValid = selectableEmployees.some((e) => e.id === selectedEmpId);
    if (!stillValid) {
      const nextDefault = pickDefaultRouteEmployeeId(
        selectableEmployees,
        scopedVisits,
        scopedAttendance,
        selectedDate
      );
      setSelectedEmpId(nextDefault);
    }
  }, [selectableEmployees, scopedVisits, scopedAttendance, selectedDate, selectedEmpId]);

  const activeEmployee = useMemo(() => {
    if (!activeTenantId) return null;
    const found = selectableEmployees.find((e) => e.id === selectedEmpId);
    return found && found.tenantId === activeTenantId ? found : null;
  }, [activeTenantId, selectableEmployees, selectedEmpId]);

  const timeline = useMemo(
    () =>
      activeEmployee
        ? buildRouteTimeline({
            attendance: scopedAttendance,
            visits: scopedVisits,
            employeeId: activeEmployee.id,
            selectedDate,
            referenceDate: today,
            timeZone: tenant?.timezone,
          })
        : [],
    [activeEmployee, scopedAttendance, scopedVisits, selectedDate, today, tenant?.timezone]
  );

  const metrics = useMemo(() => computeRouteMetrics(timeline), [timeline]);
  const counts = metrics;
  const routeUrl = useMemo(() => getRouteGoogleMapsUrl(timeline), [timeline]);

  const hasMissedStops = timeline.some((s) => s.kind === 'visit' && s.statusLabel === 'Missed');

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return selectableEmployees;
    return selectableEmployees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.roleLabel.toLowerCase().includes(q)
    );
  }, [selectableEmployees, empSearch]);

  const scopeLabel =
    visitScope === 'company'
      ? 'Company Scope'
      : visitScope === 'branch'
        ? 'Branch Scope'
        : visitScope === 'direct_reports' || hasMonitoringCap
          ? 'Direct Reports'
          : 'Own Route';

  const handleOpenExternal = async (url: string, label: string) => {
    const opened = await openExternalUrl(url);
    if (!opened) {
      addToast({
        title: `Unable to open ${label}`,
        description: 'No compatible maps app or browser was found on this device.',
        tone: 'warning',
      });
    }
  };

  // SVG canvas dimensions (logical viewBox 320 x 210)
  const SVG_W = 320;
  const SVG_H = 210;
  const polylinePoints = timeline
    .map((s) => `${(s.mapX / 100) * SVG_W},${(s.mapY / 100) * SVG_H}`)
    .join(' ');

  return (
    <View style={styles.root}>
      <AppHeader
        title="Route Map"
        subtitle={`Daily stops & Google Maps • ${scopeLabel}`}
        showBack
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Date Stepper + Direct DatePickerField */}
        <Card style={{ gap: 10 }}>
          <View style={styles.stepper}>
            <Pressable
              onPress={() => setSelectedDate((d) => shiftIsoDate(d, -1))}
              style={styles.stepBtn}
              accessibilityLabel="Previous day"
            >
              <ChevronLeft size={18} color={COLORS.textPrimary} />
            </Pressable>
            <Pressable onPress={() => setSelectedDate(today)}>
              <Text style={styles.dateLabel}>{selectedDate}</Text>
            </Pressable>
            <Pressable
              onPress={() => setSelectedDate((d) => shiftIsoDate(d, 1))}
              style={styles.stepBtn}
              accessibilityLabel="Next day"
            >
              <ChevronRight size={18} color={COLORS.textPrimary} />
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <DatePickerField
                value={selectedDate}
                onChange={setSelectedDate}
                accentColor={accent}
                timeZone={tenant?.timezone}
                allowClear={false}
                accessibilityLabel="Select route date"
              />
            </View>
            {selectedDate !== today ? (
              <Button
                label="Today"
                size="sm"
                variant="outline"
                onPress={() => setSelectedDate(today)}
              />
            ) : null}
          </View>
        </Card>

        {/* Employee Selector (Managers) or Read-Only Display (Sales Executives) */}
        {selectableEmployees.length > 1 ? (
          <Card style={{ gap: 6 }}>
            <Text style={styles.miniLabel}>Employee</Text>
            <Pressable
              onPress={() => {
                setEmpSearch('');
                setEmpPickerOpen(true);
              }}
              style={styles.selectorBtn}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.selectorTitle} numberOfLines={1}>
                  {activeEmployee?.name ?? 'Select Employee'}
                </Text>
                {activeEmployee ? (
                  <Text style={styles.meta}>{activeEmployee.roleLabel}</Text>
                ) : null}
              </View>
              <ChevronDown size={16} color={COLORS.textMuted} />
            </Pressable>
          </Card>
        ) : activeEmployee ? (
          <Card style={{ gap: 4 }}>
            <Text style={styles.miniLabel}>Employee</Text>
            <View style={[styles.selectorBtn, { opacity: 0.82 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.selectorTitle} numberOfLines={1}>
                  {activeEmployee.name}
                </Text>
                <Text style={styles.meta}>{activeEmployee.roleLabel} (Read-only)</Text>
              </View>
            </View>
          </Card>
        ) : null}

        {/* Route Summary Card */}
        <Card style={{ gap: 8 }}>
          <Text style={styles.miniLabel}>Route Summary</Text>
          <View style={styles.metricsRow}>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Estimated Point-to-Point Distance</Text>
              <Text style={styles.metricValue}>
                {metrics.totalDistanceKm !== null
                  ? `${metrics.totalDistanceKm.toFixed(2)} km`
                  : '—'}
              </Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Elapsed Route Span</Text>
              <Text style={styles.metricValue}>
                {formatElapsedDuration(metrics.elapsedMinutes)}
              </Text>
            </View>
          </View>
          <View style={styles.summaryRow}>
            <StatusPill
              label={`${counts.totalPoints} Movement Point${counts.totalPoints === 1 ? '' : 's'}`}
              tone="info"
              hideDot
            />
            <StatusPill
              label={`${counts.gpsPoints} GPS Point${counts.gpsPoints === 1 ? '' : 's'}`}
              tone={counts.gpsPoints > 0 ? 'success' : 'neutral'}
              hideDot
            />
          </View>
          <Text style={styles.disclaimerText}>
            Calculated from recorded GPS locations. This is not actual road-driving distance. Elapsed span is the time between first and last recorded location.
          </Text>
        </Card>

        {routeUrl ? (
          <Button
            label="Open Route in Google Maps"
            accentColor={accent}
            icon={<Navigation size={15} color={COLORS.white} />}
            onPress={() => handleOpenExternal(routeUrl, 'Google Maps')}
          />
        ) : null}

        {/* Schematic Daily Route Canvas (react-native-svg) */}
        <Card style={{ gap: 10 }}>
          <CardHeader
            title={
              activeEmployee
                ? `${activeEmployee.name} — Daily Route`
                : 'Territory Route'
            }
            subtitle="Chronological plot from shift check-in through visits to check-out"
          />

          {timeline.length === 0 ? (
            <EmptyState
              icon={<Route size={24} color={COLORS.textMuted} />}
              title="No recorded stops"
              description={`No attendance check-in or field visits recorded for ${activeEmployee?.name ?? 'this employee'} on ${selectedDate}.`}
            />
          ) : (
            <>
              <View style={styles.canvasWrap}>
                <Svg
                  width="100%"
                  height={SVG_H}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                >
                  {/* Grid lines */}
                  {[40, 80, 120, 160, 200, 240, 280].map((x) => (
                    <Line
                      key={`vx-${x}`}
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={SVG_H}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                  ))}
                  {[35, 70, 105, 140, 175].map((y) => (
                    <Line
                      key={`hy-${y}`}
                      x1={0}
                      y1={y}
                      x2={SVG_W}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth={1}
                    />
                  ))}

                  {/* Chronological dashed connecting polyline */}
                  {timeline.length > 1 ? (
                    <Polyline
                      points={polylinePoints}
                      fill="none"
                      stroke="#6366F1"
                      strokeWidth={2.2}
                      strokeDasharray="6 4"
                    />
                  ) : null}

                  {/* Stop pins & labels */}
                  {timeline.map((stop, idx) => {
                    const cx = (stop.mapX / 100) * SVG_W;
                    const cy = (stop.mapY / 100) * SVG_H;
                    const colors = getStopColor(stop, accent);
                    const pinLabel =
                      stop.kind === 'checkin'
                        ? 'IN'
                        : stop.kind === 'checkout'
                          ? 'OUT'
                          : String(idx + 1);
                    const caption = `${stop.time} • ${truncateLabel(stop.title, 12)}`;
                    const labelY = cy < 26 ? cy + 22 : cy > SVG_H - 36 ? cy - 16 : cy + 22;
                    const textAnchor: 'start' | 'middle' | 'end' =
                      cx < 62 ? 'start' : cx > SVG_W - 62 ? 'end' : 'middle';
                    const labelX =
                      textAnchor === 'start'
                        ? Math.max(6, cx - 12)
                        : textAnchor === 'end'
                          ? Math.min(SVG_W - 6, cx + 12)
                          : cx;

                    return (
                      <G key={stop.id}>
                        <Circle
                          cx={cx}
                          cy={cy}
                          r={12}
                          fill={colors.solid}
                          stroke="#FFFFFF"
                          strokeWidth={2}
                        />
                        <SvgText
                          x={cx}
                          y={cy + 3.5}
                          fill="#FFFFFF"
                          fontSize={pinLabel.length > 2 ? 7 : 9}
                          fontWeight="bold"
                          textAnchor="middle"
                        >
                          {pinLabel}
                        </SvgText>
                        <SvgText
                          x={labelX}
                          y={labelY}
                          fill="#0F172A"
                          fontSize={8.5}
                          fontWeight="600"
                          textAnchor={textAnchor}
                        >
                          {caption}
                        </SvgText>
                      </G>
                    );
                  })}
                </Svg>
              </View>

              {/* Legend */}
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#4F46E5' }]} />
                  <Text style={styles.legendText}>Check-In</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: COLORS.success }]} />
                  <Text style={styles.legendText}>Completed</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: accent }]} />
                  <Text style={styles.legendText}>Planned / In Progress</Text>
                </View>
                {hasMissedStops ? (
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: COLORS.danger }]} />
                    <Text style={styles.legendText}>Missed</Text>
                  </View>
                ) : null}
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#475569' }]} />
                  <Text style={styles.legendText}>Check-Out</Text>
                </View>
              </View>

              <Text style={styles.disclaimerText}>
                Schematic route view • Google Maps uses real GPS coordinates only
                {counts.gpsPoints === 0 ? ' (no real GPS route recorded for this date).' : '.'}
              </Text>
            </>
          )}
        </Card>

        {/* Rich Chronological Movement Timeline */}
        <Card>
          <CardHeader
            title={`Movement Timeline (${selectedDate})`}
            subtitle="Check-in, customer visits, GPS coordinates, and check-out"
          />

          {timeline.length === 0 ? (
            <EmptyState
              icon={<MapPin size={24} color={COLORS.textMuted} />}
              title="No Movement Recorded"
              description="Switch date or employee above, or record attendance/visits first."
            />
          ) : (
            <View style={{ gap: 12 }}>
              {timeline.map((stop, idx) => {
                const Icon =
                  stop.kind === 'checkin'
                    ? LogIn
                    : stop.kind === 'checkout'
                      ? LogOut
                      : MapPin;
                const colors = getStopColor(stop, accent);
                const validCoords = isValidCoordinate(stop.coords) ? stop.coords : null;
                return (
                  <View key={stop.id} style={styles.stopRow}>
                    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
                      <Icon size={15} color={colors.fg} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.stopHeader}>
                        <Text style={[styles.stopTitle, { flex: 1 }]}>
                          {idx + 1}. {stop.title}
                        </Text>
                        <StatusPill label={stop.statusLabel} tone={stop.statusTone} hideDot />
                      </View>
                      {stop.subtitle ? (
                        <Text style={styles.subtitleText}>{stop.subtitle}</Text>
                      ) : null}
                      <View style={styles.metaRow}>
                        <Clock size={11} color={COLORS.textMuted} />
                        <Text style={styles.meta}>
                          {stop.time}
                          {typeof stop.minutesFromPrevious === 'number'
                            ? ` (+${formatElapsedDuration(stop.minutesFromPrevious)})`
                            : ''}
                          {typeof stop.distanceFromPreviousKm === 'number'
                            ? ` • +${stop.distanceFromPreviousKm.toFixed(2)} km`
                            : ''}
                          {typeof stop.accuracyMeters === 'number'
                            ? ` • ±${Math.round(stop.accuracyMeters)}m`
                            : ''}
                          {stop.kind === 'visit' && stop.locationStatus
                            ? ` • GPS: ${stop.locationStatus}`
                            : ''}
                        </Text>
                      </View>
                      {validCoords ? (
                        <Pressable
                          onPress={() =>
                            handleOpenExternal(
                              getGoogleMapsPointUrl(validCoords),
                              'Google Maps'
                            )
                          }
                          style={styles.linkRow}
                        >
                          <Text style={[styles.link, { color: accent }]}>
                            {validCoords.lat.toFixed(4)}, {validCoords.lng.toFixed(4)}
                          </Text>
                          <ExternalLink size={11} color={accent} />
                        </Pressable>
                      ) : (
                        <Text style={styles.meta}>No GPS coordinates recorded</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </Card>
      </ScrollView>

      {/* Searchable Employee Selector BottomSheet */}
      <BottomSheet
        visible={empPickerOpen}
        title="Select Representative"
        onClose={() => setEmpPickerOpen(false)}
      >
        <Input
          placeholder="Search employee or role..."
          value={empSearch}
          onChangeText={setEmpSearch}
          leftIcon={<Search size={15} color={COLORS.textPlaceholder} />}
          containerStyle={{ marginBottom: 10 }}
        />
        <View style={{ gap: 6 }}>
          {filteredEmployees.length === 0 ? (
            <Text style={[styles.meta, { textAlign: 'center', paddingVertical: 12 }]}>
              No matching active employees.
            </Text>
          ) : (
            filteredEmployees.map((emp) => {
              const selected = emp.id === selectedEmpId;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => {
                    setSelectedEmpId(emp.id);
                    setEmpPickerOpen(false);
                  }}
                  style={[
                    styles.empOption,
                    selected && { borderColor: accent, backgroundColor: accentSoft },
                  ]}
                >
                  <Text style={styles.stopTitle}>{emp.name}</Text>
                  <Text style={styles.meta}>{emp.roleLabel}</Text>
                </Pressable>
              );
            })
          )}
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepBtn: { padding: 6 },
  dateLabel: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  miniLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  selectorTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  metricsRow: { flexDirection: 'row', gap: 8 },
  metricBox: {
    flex: 1,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 2,
  },
  metricLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  metricValue: { fontSize: FONT_SIZE.sm, fontWeight: '800', color: COLORS.textPrimary },
  canvasWrap: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 9, height: 9, borderRadius: RADIUS.full },
  legendText: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600' },
  disclaimerText: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic' },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  stopHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 },
  badge: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  stopTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  subtitleText: { fontSize: 11.5, color: COLORS.textSecondary },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  meta: { fontSize: 11, color: COLORS.textMuted },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  link: { fontSize: 11, fontWeight: '600' },
  empOption: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
});
