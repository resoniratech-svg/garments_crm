import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clock, ExternalLink, Lock, MapPin, Navigation, Route } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { getTenantTodayDate } from '@/utils/date';
import {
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
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    getTenantTodayDate(tenant?.timezone)
  );
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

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
      coords?: GeoCoordinates;
      accuracyMeters?: number;
      capturedAddress?: string;
      gpsStatusLabel?: string;
      isDelayed?: boolean;
      delayMinutes?: number;
      mapX: number;
      mapY: number;
    };
    const stops: TimelineStop[] = [];
    if (dayAttendance) {
      const checkInCoords = dayAttendance.coordinates;
      stops.push({
        id: `${dayAttendance.id}-in`,
        kind: 'checkin',
        time: dayAttendance.checkInTime,
        title: 'Shift Check-In',
        subtitle: `${dayAttendance.branchName} • ${dayAttendance.locationStatus}`,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Late Arrival' ? 'warning' : 'success',
        coords: checkInCoords,
        accuracyMeters: dayAttendance.accuracyMeters,
        capturedAddress: dayAttendance.capturedAddress,
        gpsStatusLabel: dayAttendance.locationStatus,
        mapX: 18,
        mapY: 28,
      });
    }
    routeVisits.forEach((v) => {
      if (v.stops && v.stops.length > 0) {
        if (v.startLocationName && v.startedAt) {
          const originCoords = v.startGps
            ? { lat: v.startGps.lat, lng: v.startGps.lng }
            : v.startCoordinates;
          stops.push({
            id: `${v.id}-origin`,
            kind: 'visit',
            time: v.startedAt,
            title: `Journey Started: ${v.startLocationName}`,
            subtitle: `${v.customerName} • Origin Departure`,
            statusLabel: v.startGpsStatus ?? 'Started',
            statusTone: 'info',
            coords: originCoords,
            accuracyMeters: v.startGps?.accuracyMeters,
            capturedAddress: v.startGps?.capturedAddress,
            gpsStatusLabel: v.startGpsStatus ?? (originCoords ? 'Verified' : 'GPS Unavailable'),
            mapX: 24,
            mapY: 36,
          });
        }
        v.stops.forEach((st, idx) => {
          const baseX = Math.min(82, 34 + idx * 16);
          const baseY = idx % 2 === 0 ? 48 : 62;
          const stGps = st.arrivalGps ?? st.departureGps ?? st.meetingCompletionGps;
          const stCoords = stGps
            ? { lat: stGps.lat, lng: stGps.lng }
            : st.arrivalCoordinates ?? st.departureCoordinates;
          const timeInfo =
            st.meetingEndedAt ??
            st.completedAt ??
            st.meetingStartedAt ??
            st.arrivedAt ??
            st.departedAt ??
            st.plannedArrivalTime ??
            v.plannedTime;
          const stopName = st.destinationName || st.locationName;
          const legParts = [
            st.purpose || st.taskTitle || null,
            st.departedAt ? `Dep: ${st.departedAt}` : null,
            st.arrivedAt ? `Arr: ${st.arrivedAt}` : null,
            st.meetingStartedAt ? `Mtg: ${st.meetingStartedAt}` : null,
            st.meetingEndedAt || st.completedAt ? `Done: ${st.meetingEndedAt ?? st.completedAt}` : null,
            st.travelMinutes !== undefined ? `Travel ${st.travelMinutes}m` : null,
            (st.meetingMinutes ?? st.onSiteMinutes) !== undefined
              ? `Meeting ${st.meetingMinutes ?? st.onSiteMinutes}m`
              : null,
            st.outcome ? st.outcome : null,
          ]
            .filter(Boolean)
            .join(' • ');
          stops.push({
            id: `${v.id}-${st.id}`,
            kind: 'visit',
            time: timeInfo,
            title: `Stop #${st.sequence}: ${stopName}`,
            subtitle: legParts || `${v.customerName} • ${v.purpose}`,
            statusLabel: st.status,
            statusTone:
              st.status === 'Meeting Completed' || st.status === 'Completed'
                ? 'success'
                : st.status === 'Arrived' || st.status === 'Meeting Started'
                  ? 'info'
                  : st.status === 'Travel Started' || st.status === 'In Transit'
                    ? 'warning'
                    : st.status === 'Skipped' ||
                        st.status === 'Unable to Complete' ||
                        st.status === 'Cancelled'
                      ? 'danger'
                      : 'neutral',
            coords: stCoords,
            accuracyMeters: stGps?.accuracyMeters,
            capturedAddress: stGps?.capturedAddress,
            gpsStatusLabel:
              st.arrivalGpsStatus ??
              st.departureGpsStatus ??
              (stCoords ? 'Verified' : st.status === 'Planned' ? 'Not Started' : 'GPS Unavailable'),
            isDelayed: st.isDelayed,
            delayMinutes: st.delayMinutes,
            mapX: baseX,
            mapY: baseY,
          });
        });
        (v.breaks ?? []).forEach((b) => {
          const bCoords = b.startGps
            ? { lat: b.startGps.lat, lng: b.startGps.lng }
            : b.coordinates;
          stops.push({
            id: `${v.id}-${b.id}`,
            kind: 'visit',
            time: b.startedAt,
            title: `Break: ${b.label}`,
            subtitle: `${b.startedAt} – ${b.endedAt ?? 'Active'}${b.durationMinutes !== undefined ? ` (${b.durationMinutes}m)` : ''}${b.reason ? ` • ${b.reason}` : ''}`,
            statusLabel: b.endedAt ? 'Completed' : 'Active',
            statusTone: b.endedAt ? 'neutral' : 'warning',
            coords: bCoords,
            accuracyMeters: b.startGps?.accuracyMeters,
            gpsStatusLabel: bCoords ? 'Captured' : 'GPS Unavailable',
            mapX: 50,
            mapY: 72,
          });
        });
        return;
      }

      const visitCoords = v.coordinates;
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
            : v.status === 'In Progress' || v.status === 'Started'
              ? 'warning'
              : 'info',
        coords: visitCoords,
        gpsStatusLabel: v.locationStatus ?? (visitCoords ? 'Verified' : 'GPS Unavailable'),
        mapX: v.mapZone.x,
        mapY: v.mapZone.y,
      });
    });
    if (dayAttendance?.checkOutTime) {
      const checkOutCoords = dayAttendance.checkOutCoordinates;
      stops.push({
        id: `${dayAttendance.id}-out`,
        kind: 'checkout',
        time: dayAttendance.checkOutTime,
        title: 'Shift Check-Out',
        subtitle: `${dayAttendance.branchName} • End of Day`,
        statusLabel: dayAttendance.status,
        statusTone: dayAttendance.status === 'Early Check-Out' ? 'warning' : 'success',
        coords: checkOutCoords,
        accuracyMeters: dayAttendance.checkOutAccuracyMeters,
        capturedAddress: dayAttendance.checkOutCapturedAddress,
        gpsStatusLabel: checkOutCoords ? 'Verified' : 'GPS Unavailable',
        mapX: 80,
        mapY: 74,
      });
    }
    return stops;
  }, [dayAttendance, routeVisits]);

  const gpsPoints = useMemo(
    () =>
      movementTimeline.filter(
        (s): s is typeof s & { coords: GeoCoordinates } => Boolean(s.coords)
      ),
    [movementTimeline]
  );

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    if (gpsPoints.length === 0) return;

    const first = gpsPoints[0].coords;
    const map = L.map(el, {
      center: [first.lat, first.lng],
      zoom: 13,
      scrollWheelZoom: false,
    });
    mapInstanceRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const latLngs: L.LatLngExpression[] = [];
    gpsPoints.forEach((pt, idx) => {
      const pos: L.LatLngExpression = [pt.coords.lat, pt.coords.lng];
      latLngs.push(pos);

      const color =
        pt.kind === 'checkin'
          ? '#4F46E5'
          : pt.kind === 'checkout'
            ? '#334155'
            : pt.statusTone === 'success'
              ? '#059669'
              : '#7C3AED';

      if (pt.accuracyMeters && pt.accuracyMeters > 0) {
        L.circle(pos, {
          radius: Math.min(pt.accuracyMeters, 1000),
          color,
          fillColor: color,
          fillOpacity: 0.08,
          weight: 1,
        }).addTo(map);
      }

      const marker = L.circleMarker(pos, {
        radius: 8,
        color: '#FFFFFF',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(map);

      const popupLines = [
        `<strong>#${idx + 1} ${pt.title}</strong>`,
        `<div>${pt.time} • ${pt.statusLabel}</div>`,
        pt.capturedAddress ? `<div>${pt.capturedAddress}</div>` : '',
        `<div style="font-family:monospace;font-size:11px;">${pt.coords.lat.toFixed(5)}, ${pt.coords.lng.toFixed(5)}${pt.accuracyMeters ? ` (±${pt.accuracyMeters}m)` : ''}</div>`,
      ]
        .filter(Boolean)
        .join('');
      marker.bindPopup(popupLines);
    });

    if (latLngs.length > 1) {
      L.polyline(latLngs, {
        color: '#6366F1',
        weight: 3,
        dashArray: '6, 6',
      }).addTo(map);
      map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 15 });
    } else {
      map.setView(latLngs[0], 14);
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [gpsPoints]);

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

  const activeEmployee = selectableEmployees.find((e) => e.id === selectedEmpId);
  const googleMapsRouteUrl = getGoogleMapsRouteUrl(
    gpsPoints.map((s) => s.coords)
  );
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
              {gpsPoints.length > 0 ? (
                <div ref={mapContainerRef} className="h-full w-full z-0" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <div className="text-center text-xs text-slate-500 bg-white/90 px-4 py-3 rounded-xl border border-slate-200 max-w-sm">
                    {movementTimeline.length === 0
                      ? `No attendance check-in or field visits recorded for this employee on ${selectedDate}.`
                      : 'GPS coordinates were unavailable or denied for these events — no synthetic pins plotted.'}
                  </div>
                </div>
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
                        {stop.coords ? (
                          <a
                            href={getGoogleMapsPointUrl(stop.coords)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-600 hover:underline"
                          >
                            ({stop.coords.lat.toFixed(5)}, {stop.coords.lng.toFixed(5)}
                            {stop.accuracyMeters ? ` ±${stop.accuracyMeters}m` : ''})
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            • {stop.gpsStatusLabel || 'GPS Unavailable'}
                          </span>
                        )}
                      </p>
                      {stop.capturedAddress && (
                        <p className="text-[11px] text-slate-500">
                          Captured: {stop.capturedAddress}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusPill tone={stop.statusTone} hideIcon>
                      {stop.statusLabel}
                    </StatusPill>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
