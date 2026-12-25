import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, ExternalLink, Lock, LogIn, LogOut, MapPin, Navigation, Route } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE } from '@/data/crmOpsData';
import {
  fallbackCoordsFromZone,
  GeoCoordinates,
  getGoogleMapsPointUrl,
  getGoogleMapsRouteUrl,
} from '@/utils/gps';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  SearchableSelect,
  StatusPill,
} from '@/components/ui/primitives';

export const FieldMapPanel: React.FC = () => {
  const navigate = useNavigate();
  const allVisits = useAppStore((s) => s.tenantVisits[s.activeTenantId] ?? []);
  const allAttendance = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const visitScope = scopeOf('visits');
  const isUnpermittedAdmin =
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  const scopedVisits = useMemo(
    () => (isUnpermittedAdmin ? [] : filterByDataScope(allVisits, user, visitScope, directReportIds)),
    [allVisits, user, visitScope, directReportIds, isUnpermittedAdmin]
  );

  const selectableEmployees = useMemo(() => {
    if (!user || isUnpermittedAdmin) return [];
    const active = employees.filter((e) => e.status === 'active');
    if (user.roleCategory === 'company_super_admin' || visitScope === 'company') return active;
    if (visitScope === 'branch' && user.branchId) {
      return active.filter((e) => e.branchId === user.branchId);
    }
    if (visitScope === 'direct_reports') {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    return active.filter((e) => e.id === user.id);
  }, [employees, user, visitScope, directReportIds, isUnpermittedAdmin]);

  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(CRM_TODAY_DATE);

  useEffect(() => {
    const withVisitsToday = selectableEmployees.find((e) =>
      scopedVisits.some((v) => v.employeeId === e.id && v.plannedDate === selectedDate)
    );
    const fallback = withVisitsToday ?? selectableEmployees[0];
    if (fallback && !selectableEmployees.some((e) => e.id === selectedEmpId)) {
      setSelectedEmpId(fallback.id);
    }
  }, [selectableEmployees, scopedVisits, selectedDate, selectedEmpId]);

  const routeVisits = useMemo(() => {
    return scopedVisits
      .filter(
        (v) =>
          v.employeeId === selectedEmpId &&
          v.plannedDate === selectedDate &&
          v.status !== 'Cancelled'
      )
      .sort((a, b) =>
        (a.actualTime ?? a.startedAt ?? a.plannedTime).localeCompare(
          b.actualTime ?? b.startedAt ?? b.plannedTime
        )
      );
  }, [scopedVisits, selectedEmpId, selectedDate]);

  const dayAttendance = useMemo(() => {
    return allAttendance.find(
      (a) => a.employeeId === selectedEmpId && a.date === selectedDate
    );
  }, [allAttendance, selectedEmpId, selectedDate]);

  const movementTimeline = useMemo(() => {
    type TimelineStop = {
      id: string;
      kind: 'checkin' | 'visit' | 'checkout';
      time: string;
      title: string;
      subtitle: string;
      statusLabel: string;
      statusTone: 'success' | 'info' | 'warning' | 'danger' | 'neutral';
      coords: GeoCoordinates;
      mapX: number;
      mapY: number;
    };
    const stops: TimelineStop[] = [];
    if (dayAttendance) {
      const checkInCoords =
        dayAttendance.coordinates ?? fallbackCoordsFromZone(18, 28);
      stops.push({
        id: `${dayAttendance.id}-in`,
        kind: 'checkin',
        time: dayAttendance.checkInTime,
        title: 'Shift Check-In',
        subtitle: `${dayAttendance.branchName} • ${dayAttendance.locationStatus}`,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Late Arrival' ? 'warning' : 'success',
        coords: checkInCoords,
        mapX: 18,
        mapY: 28,
      });
    }
    routeVisits.forEach((v) => {
      if (v.stops && v.stops.length > 0) {
        if (v.startLocationName && v.startedAt) {
          stops.push({
            id: `${v.id}-origin`,
            kind: 'visit',
            time: v.startedAt,
            title: `Departed: ${v.startLocationName}`,
            subtitle: `${v.customerName} • Route Origin`,
            statusLabel: 'Departed',
            statusTone: 'info',
            coords: v.startCoordinates ?? v.coordinates ?? fallbackCoordsFromZone(22, 34),
            mapX: 24,
            mapY: 36,
          });
        }
        v.stops.forEach((st, idx) => {
          const baseX = Math.min(82, 34 + idx * 16);
          const baseY = idx % 2 === 0 ? 48 : 62;
          const stCoords =
            st.arrivalCoordinates ??
            st.departureCoordinates ??
            v.coordinates ??
            fallbackCoordsFromZone(baseX, baseY);
          const timeInfo = st.completedAt ?? st.arrivedAt ?? st.departedAt ?? v.plannedTime;
          const legParts = [
            st.taskTitle ? `Task: ${st.taskTitle}` : null,
            st.departedAt ? `Dep: ${st.departedAt}` : null,
            st.arrivedAt ? `Arr: ${st.arrivedAt}` : null,
            st.completedAt ? `Done: ${st.completedAt}` : null,
            st.distanceKm !== undefined ? `${st.distanceKm} km` : null,
            st.travelMinutes !== undefined ? `Travel ${st.travelMinutes}m` : null,
            st.onSiteMinutes !== undefined ? `On-site ${st.onSiteMinutes}m` : null,
            st.outcome ? st.outcome : null,
          ]
            .filter(Boolean)
            .join(' • ');
          stops.push({
            id: `${v.id}-${st.id}`,
            kind: 'visit',
            time: timeInfo,
            title: `Stop ${st.sequence}: ${st.locationName}`,
            subtitle: legParts || `${v.customerName} • ${v.purpose}`,
            statusLabel: st.status,
            statusTone:
              st.status === 'Completed'
                ? 'success'
                : st.status === 'Arrived'
                  ? 'info'
                  : st.status === 'In Transit'
                    ? 'warning'
                    : 'neutral',
            coords: stCoords,
            mapX: baseX,
            mapY: baseY,
          });
        });
        (v.breaks ?? []).forEach((b) => {
          stops.push({
            id: `${v.id}-${b.id}`,
            kind: 'visit',
            time: b.startedAt,
            title: `Break: ${b.label}`,
            subtitle: `${b.startedAt} – ${b.endedAt ?? 'Active'}${b.durationMinutes !== undefined ? ` (${b.durationMinutes}m)` : ''}`,
            statusLabel: b.endedAt ? 'Completed' : 'Active',
            statusTone: b.endedAt ? 'neutral' : 'warning',
            coords: b.coordinates ?? v.coordinates ?? fallbackCoordsFromZone(50, 50),
            mapX: 50,
            mapY: 72,
          });
        });
        return;
      }

      const visitCoords =
        v.coordinates ?? fallbackCoordsFromZone(v.mapZone.x, v.mapZone.y);
      stops.push({
        id: v.id,
        kind: 'visit',
        time: v.actualTime ?? v.startedAt ?? v.plannedTime,
        title: v.customerName,
        subtitle: `${v.purpose}${v.outcome ? ` • ${v.outcome}` : ''}`,
        statusLabel: v.status,
        statusTone:
          v.status === 'Completed'
            ? 'success'
            : v.status === 'In Progress'
              ? 'warning'
              : 'info',
        coords: visitCoords,
        mapX: v.mapZone.x,
        mapY: v.mapZone.y,
      });
    });
    if (dayAttendance?.checkOutTime) {
      const checkOutCoords =
        dayAttendance.checkOutCoordinates ?? fallbackCoordsFromZone(80, 74);
      stops.push({
        id: `${dayAttendance.id}-out`,
        kind: 'checkout',
        time: dayAttendance.checkOutTime,
        title: 'Shift Check-Out',
        subtitle: `${dayAttendance.branchName} • End of Day`,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Early Check-Out' ? 'warning' : 'success',
        coords: checkOutCoords,
        mapX: 80,
        mapY: 74,
      });
    }
    return stops;
  }, [dayAttendance, routeVisits]);

  if (!tenant || !user) return null;

  if (!can('visits', 'view') || isUnpermittedAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Route Map' }]}
          title="Field Route Map"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Field Map Monitoring Restricted"
              description="Monitoring permissions are required to view employee field routes and GPS pins."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const polyPoints = movementTimeline.map((s) => `${s.mapX},${s.mapY}`).join(' ');
  const activeEmployee = selectableEmployees.find((e) => e.id === selectedEmpId);
  const googleMapsRouteUrl = getGoogleMapsRouteUrl(movementTimeline.map((s) => s.coords));
  const employeeOptions = selectableEmployees.map((emp) => ({
    value: emp.id,
    label: `${emp.name} (${emp.roleLabel})`,
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'CRM & Activities' },
          { label: 'Route Map' },
        ]}
        title="Territory Route Map"
        description={`Daily check-in, field visit stops, and movement timeline per employee (${visitScope === 'direct_reports' ? 'direct reports' : visitScope ?? 'own'} scope).`}
        onNavigate={(to) => navigate(to)}
      />

      {/* Filter Controls */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex items-end gap-2.5 flex-wrap text-xs">
            <div className="w-64">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Employee
              </label>
              <SearchableSelect
                value={selectedEmpId}
                onChange={(val) =>
                  setSelectedEmpId(val === 'all' ? (selectableEmployees[0]?.id ?? '') : val)
                }
                options={employeeOptions}
                allLabel="Default Employee"
                searchPlaceholder="Search employee..."
                ariaLabel="Select employee for route map"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Select route date"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-mono"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <StatusPill tone="info" hideIcon>
              {movementTimeline.length} Movement Point(s)
            </StatusPill>
            {googleMapsRouteUrl && (
              <a
                href={googleMapsRouteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                Open Route in Google Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Route Canvas with Chronological Polyline */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Route className="w-4 h-4 text-accent" />
                {activeEmployee ? `${activeEmployee.name} — Daily Route` : 'Territory Route'}
              </CardTitle>
              <CardDescription>
                Chronological plot from shift check-in through field visits to check-out
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="relative h-80 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
              <div
                className="absolute inset-0 opacity-45"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, #CBD5E1 1px, transparent 1px), linear-gradient(to bottom, #CBD5E1 1px, transparent 1px)',
                  backgroundSize: '36px 36px',
                }}
              />

              {/* Polyline connecting stops in chronological time order */}
              {movementTimeline.length > 1 && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <polyline
                    fill="none"
                    stroke="#6366F1"
                    strokeWidth="0.9"
                    strokeDasharray="2.5 2"
                    points={polyPoints}
                  />
                </svg>
              )}

              {movementTimeline.length === 0 ? (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <div className="text-center text-xs text-slate-500 bg-white/90 px-4 py-3 rounded-xl border border-slate-200">
                    No attendance check-in or field visits recorded for this employee on {selectedDate}.
                  </div>
                </div>
              ) : (
                movementTimeline.map((stop, idx) => (
                  <div
                    key={stop.id}
                    style={{ left: `${stop.mapX}%`, top: `${stop.mapY}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                  >
                    <div
                      className={`w-8 h-8 rounded-full border-2 border-white shadow-md flex items-center justify-center text-white text-xs font-bold ${
                        stop.kind === 'checkin'
                          ? 'bg-indigo-600'
                          : stop.kind === 'checkout'
                            ? 'bg-slate-700'
                            : stop.statusTone === 'success'
                              ? 'bg-emerald-600'
                              : 'bg-accent'
                      }`}
                    >
                      {stop.kind === 'checkin' ? (
                        <LogIn className="w-3.5 h-3.5" />
                      ) : stop.kind === 'checkout' ? (
                        <LogOut className="w-3.5 h-3.5" />
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <div className="mt-1 px-2 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-medium whitespace-nowrap shadow-sm">
                      {stop.time} • {stop.title}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between text-[13px] text-slate-600 flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" /> Check-In
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> Completed Visit
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-accent inline-block" /> Planned Visit
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-700 inline-block" /> Check-Out
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Chronological Movement Timeline */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <CardTitle>Movement Timeline ({selectedDate})</CardTitle>
              <CardDescription>Check-in, customer visits, GPS coordinates, and check-out</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {movementTimeline.length === 0 ? (
              <EmptyState
                icon={<MapPin className="w-6 h-6" />}
                title="No Movement Recorded"
                description="Switch date or employee above, or log attendance/visits in the other tabs."
              />
            ) : (
              movementTimeline.map((stop, idx) => (
                <div
                  key={stop.id}
                  className="p-3 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                        stop.kind === 'checkin'
                          ? 'bg-indigo-600'
                          : stop.kind === 'checkout'
                            ? 'bg-slate-700'
                            : stop.statusTone === 'success'
                              ? 'bg-emerald-600'
                              : 'bg-accent'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-900">{stop.title}</p>
                      <p className="text-slate-600">{stop.subtitle}</p>
                      <p className="text-[12.5px] text-slate-600 flex items-center gap-1.5 flex-wrap">
                        <Clock className="w-3 h-3" /> {stop.time}
                        <a
                          href={getGoogleMapsPointUrl(stop.coords)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline"
                        >
                          ({stop.coords.lat.toFixed(4)}, {stop.coords.lng.toFixed(4)})
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </p>
                    </div>
                  </div>
                  <StatusPill tone={stop.statusTone} hideIcon>
                    {stop.statusLabel}
                  </StatusPill>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
