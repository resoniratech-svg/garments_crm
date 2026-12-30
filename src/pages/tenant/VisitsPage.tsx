import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Lock,
  LogIn,
  MapPin,
  Paperclip,
  Phone,
  Play,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  FieldVisitAuditEntry,
  FieldVisitBreak,
  FieldVisitRecord,
  FieldVisitStop,
  GeoPoint,
  GpsCaptureStatus,
  JourneyEventLog,
  RoleCategory,
  StopDestinationType,
  StopExecutionStatus,
} from '@/types/erp';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, INITIAL_VISITS } from '@/data/crmOpsData';
import {
  calculateDelayMinutes,
  getTenantCurrentTimeHHMM,
  getTenantTodayDate,
  parseHHMMToMinutes,
} from '@/utils/date';
import {
  calculateDistanceKm,
  captureBrowserGps,
  diffMinutesHHMM,
  getGoogleMapsPointUrl,
  getTodayIsoDate,
  isFieldStaffCheckInRole,
} from '@/utils/gps';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  SearchableSelect,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

const VISIT_PURPOSE_OPTIONS = [
  'Product Demonstration',
  'New Business Discussion',
  'Order Follow-up',
  'Payment Collection',
  'Customer Relationship Visit',
  'Complaint Resolution',
  'Other',
] as const;

const MEETING_OUTCOME_OPTIONS = [
  'Order Booked',
  'Payment Collected',
  'Follow-up Required',
  'Product Demonstrated',
  'Customer Unavailable',
  'Meeting Rescheduled',
  'No Business / Not Interested',
  'Other',
] as const;

const RESOLVED_STOP_STATUSES: StopExecutionStatus[] = [
  'Meeting Completed',
  'Completed',
  'Skipped',
  'Unable to Complete',
  'Cancelled',
  'Rescheduled',
];

function isStopResolved(status: StopExecutionStatus): boolean {
  return RESOLVED_STOP_STATUSES.includes(status);
}

const SALES_ELIGIBLE_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'field_sales_manager',
  'sales_manager',
  'store_sales_executive',
  'store_manager',
];

function getEffectiveStatus(v: FieldVisitRecord, todayIso = CRM_TODAY_DATE): FieldVisitRecord['status'] {
  if (v.status === 'Planned' && v.plannedDate < todayIso) {
    return 'Missed';
  }
  return v.status;
}

function statusPillTone(st: FieldVisitRecord['status']) {
  if (st === 'Completed') return 'success';
  if (st === 'Cancelled' || st === 'Missed') return 'danger';
  if (st === 'In Progress' || st === 'Started') return 'warning';
  return 'info';
}

const STOP_DESTINATION_TYPES: StopDestinationType[] = [
  'Customer',
  'Lead',
  'Supplier',
  'Other Business Location',
];

interface StopDraft {
  id: string;
  destinationType: StopDestinationType;
  customerId: string;
  leadId: string;
  destinationName: string;
  address: string;
  alternateAddressUsed: boolean;
  contactPerson: string;
  phone: string;
  purposeCategory: string;
  customPurpose: string;
  plannedArrivalTime: string;
  estimatedMeetingMinutes: number;
  instructions: string;
  remarks: string;
}

const makeEmptyStopDraft = (idx = 0): StopDraft => ({
  id: `stop-${Date.now().toString(36)}-${idx + 1}`,
  destinationType: 'Customer',
  customerId: '',
  leadId: '',
  destinationName: '',
  address: '',
  alternateAddressUsed: false,
  contactPerson: '',
  phone: '',
  purposeCategory: 'Product Demonstration',
  customPurpose: '',
  plannedArrivalTime: idx === 0 ? '10:00' : idx === 1 ? '12:00' : '15:00',
  estimatedMeetingMinutes: 30,
  instructions: '',
  remarks: '',
});

export const VisitsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const allVisits = useAppStore((s) => s.tenantVisits[s.activeTenantId] ?? []);
  const allAttendance = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const checkInAttendance = useAppStore((s) => s.checkInAttendance);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const leads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertFieldVisit = useAppStore((s) => s.upsertFieldVisit);
  const deleteFieldVisit = useAppStore((s) => s.deleteFieldVisit);
  const addFollowUpActivity = useAppStore((s) => s.addFollowUpActivity);
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingVisit, setEditingVisit] = useState<FieldVisitRecord | null>(null);
  const [viewVisit, setViewVisit] = useState<FieldVisitRecord | null>(null);
  const [selectedVisit, setSelectedVisit] = useState<FieldVisitRecord | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<FieldVisitRecord | null>(null);
  const [reassignTarget, setReassignTarget] = useState<FieldVisitRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FieldVisitRecord | null>(null);

  const [rescheduleDate, setRescheduleDate] = useState(CRM_TODAY_DATE);
  const [rescheduleTime, setRescheduleTime] = useState('15:00');
  const [rescheduleRemarks, setRescheduleRemarks] = useState('');
  const [reassignEmpId, setReassignEmpId] = useState('');
  const [reassignNote, setReassignNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  const [outcomeInput, setOutcomeInput] = useState('Order Discussed');
  const [remarksInput, setRemarksInput] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [nextFollowUpDate, setNextFollowUpDate] = useState(CRM_TODAY_DATE);
  const [attachmentName, setAttachmentName] = useState('');

  const [savingGps, setSavingGps] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const isUnpermittedAdmin =
    user?.roleCategory === 'company_admin' &&
    !hasCapability('monitorActivity') &&
    !hasCapability('viewAttendanceVisits');

  const visitScope = scopeOf('visits');
  const isOwnView = visitScope === 'own';

  const scopedVisits = useMemo(
    () => (isUnpermittedAdmin ? [] : filterByDataScope(allVisits, user, visitScope, directReportIds)),
    [allVisits, user, visitScope, directReportIds, isUnpermittedAdmin]
  );

  // Open View Details drawer if navigated with ?visitId=...
  useEffect(() => {
    const vid = searchParams.get('visitId');
    if (vid && scopedVisits.length > 0) {
      const match = scopedVisits.find((v) => v.id === vid);
      if (match) {
        setViewVisit(match);
        const next = new URLSearchParams(searchParams);
        next.delete('visitId');
        setSearchParams(next, { replace: true });
      }
    }
  }, [searchParams, scopedVisits, setSearchParams]);

  const permittedCustomers = useMemo(() => {
    if (!user) return customers;
    if (isOwnView) {
      const own = customers.filter((c) => c.assignedEmployeeId === user.id);
      return own.length > 0 ? own : customers;
    }
    return customers;
  }, [customers, user, isOwnView]);

  const assignableEmployees = useMemo(() => {
    if (!user) return [];
    const activeSales = employees.filter(
      (e) =>
        e.status === 'active' &&
        (SALES_ELIGIBLE_ROLES.includes(e.roleCategory) || e.id === user.id)
    );
    if (user.roleCategory === 'company_super_admin' || visitScope === 'company') {
      return activeSales;
    }
    if (visitScope === 'direct_reports') {
      return activeSales.filter(
        (e) => e.id === user.id || directReportIds.includes(e.id)
      );
    }
    if (visitScope === 'branch' && user.branchId) {
      return activeSales.filter(
        (e) => e.id === user.id || e.branchId === user.branchId
      );
    }
    return activeSales.filter((e) => e.id === user.id);
  }, [employees, user, visitScope, directReportIds]);

  const defaultRepId = useMemo(() => {
    if (!user) return '';
    if (
      user.roleCategory === 'company_super_admin' ||
      user.roleCategory === 'company_admin'
    ) {
      const fieldRep = assignableEmployees.find(
        (e) => e.roleCategory === 'field_sales_executive'
      );
      if (fieldRep) return fieldRep.id;
    }
    return user.id;
  }, [assignableEmployees, user]);

  const [newForm, setNewForm] = useState({
    employeeId: user?.id ?? '',
    plannedDate: getTenantTodayDate(tenant?.timezone),
    plannedDepartureTime: '09:30',
    startLocationName: '',
    remarks: '',
    stops: [makeEmptyStopDraft(0)] as StopDraft[],
  });
  const [expandedJourneyIds, setExpandedJourneyIds] = useState<string[]>([]);
  const [toggledStopIds, setToggledStopIds] = useState<string[]>([]);
  useEffect(() => {
    setToggledStopIds([]);
  }, [viewVisit?.id]);
  const [completingStop, setCompletingStop] = useState<{
    visit: FieldVisitRecord;
    stop: FieldVisitStop;
  } | null>(null);
  const [stopOutcome, setStopOutcome] = useState<string>('Order Booked');
  const [stopRemarks, setStopRemarks] = useState('');
  const [stopFollowUpRequired, setStopFollowUpRequired] = useState(false);
  const [stopNextFollowUpDate, setStopNextFollowUpDate] = useState(getTenantTodayDate(tenant?.timezone));
  const [exceptionStopTarget, setExceptionStopTarget] = useState<{
    visit: FieldVisitRecord;
    stop: FieldVisitStop;
  } | null>(null);
  const [exceptionStopStatus, setExceptionStopStatus] = useState<'Skipped' | 'Unable to Complete'>('Unable to Complete');
  const [exceptionStopReason, setExceptionStopReason] = useState('');
  const [breakLabel, setBreakLabel] = useState<'Lunch Break' | 'Tea / Short Break'>('Lunch Break');
  const [breakReason, setBreakReason] = useState('');

  const todayTenantIso = getTenantTodayDate(tenant?.timezone);

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedVisits.filter((v) => {
      const effStatus = getEffectiveStatus(v, todayTenantIso);
      if (branchFilter !== 'all' && v.branchId !== branchFilter) return false;
      if (dateFilter && v.plannedDate !== dateFilter) return false;
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (q) {
        const stopMatch = (v.stops ?? []).some(
          (st) =>
            (st.destinationName ?? st.locationName ?? '').toLowerCase().includes(q) ||
            (st.address ?? '').toLowerCase().includes(q) ||
            (st.purpose ?? '').toLowerCase().includes(q) ||
            (st.outcome ?? '').toLowerCase().includes(q)
        );
        const match =
          v.customerName.toLowerCase().includes(q) ||
          v.employeeName.toLowerCase().includes(q) ||
          v.purpose.toLowerCase().includes(q) ||
          (v.startLocationName ?? '').toLowerCase().includes(q) ||
          v.mapZone.label.toLowerCase().includes(q) ||
          stopMatch;
        if (!match) return false;
      }
      return true;
    });
  }, [scopedVisits, branchFilter, dateFilter, statusFilter, searchQuery, todayTenantIso]);

  const customerOptions = useMemo(
    () =>
      permittedCustomers.map((c) => ({
        value: c.id,
        label: c.businessName,
        sublabel: [c.city, c.address].filter(Boolean).join(' • '),
      })),
    [permittedCustomers]
  );

  const leadOptions = useMemo(
    () =>
      leads.map((l) => ({
        value: l.id,
        label: l.companyName ? `${l.leadName} (${l.companyName})` : l.leadName,
        sublabel: l.mobileNumber,
      })),
    [leads]
  );

  const assignableRepOptions = useMemo(
    () =>
      assignableEmployees.map((e) => ({
        value: e.id,
        label: e.name,
        sublabel: e.roleLabel,
      })),
    [assignableEmployees]
  );

  if (!tenant || !user) return null;

  if (!can('visits', 'view') || isUnpermittedAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Field Visits' }]}
          title="Field Visits"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Field Visits Restricted"
              description="Your role or monitoring permission does not permit viewing field visits."
              action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const showManagerTerritoryView =
    hasCapability('viewAttendanceVisits') || hasCapability('monitorActivity') || visitScope !== 'own';

  const requiresCheckIn = isFieldStaffCheckInRole(user.roleCategory);
  const todayMyRecord = allAttendance.find(
    (a) => a.employeeId === user.id && a.date === getTodayIsoDate()
  );
  const visitActionsGated = requiresCheckIn && !todayMyRecord;

  const canEditVisit = (v: FieldVisitRecord) =>
    can('visits', 'edit') && (v.employeeId === user.id || !isOwnView);

  const canReassignVisit = can('visits', 'edit') && showManagerTerritoryView && assignableEmployees.length > 1;

  const currentTimeHHMM = () => getTenantCurrentTimeHHMM(tenant.timezone);

  const makeAuditEntry = (action: string, details?: string): FieldVisitAuditEntry => ({
    at: `${todayTenantIso} ${currentTimeHHMM()}`,
    by: user.name,
    action,
    details,
  });

  const getVisitCoordinates = (v: FieldVisitRecord) =>
    v.coordinates ??
    INITIAL_VISITS[activeTenantId]?.find((seed) => seed.id === v.id)?.coordinates;

  const openPlanDrawer = (existing?: FieldVisitRecord) => {
    if (existing) {
      const existingStops: StopDraft[] =
        existing.stops && existing.stops.length > 0
          ? existing.stops.map((st) => {
              const stPurpose = st.purpose ?? st.taskTitle ?? existing.purpose;
              const matchedCat = VISIT_PURPOSE_OPTIONS.find((p) => p === stPurpose);
              return {
                id: st.id,
                destinationType: st.destinationType ?? (existing.entityType === 'lead' ? 'Lead' : 'Customer'),
                customerId: st.customerId ?? existing.customerId ?? '',
                leadId: st.leadId ?? existing.leadId ?? '',
                destinationName: st.destinationName ?? st.customerName ?? st.locationName ?? existing.customerName,
                address: st.address ?? st.locationName ?? existing.customerAddress ?? '',
                alternateAddressUsed: Boolean(st.alternateAddressUsed),
                contactPerson: st.contactPerson ?? '',
                phone: st.phone ?? existing.customerPhone ?? '',
                purposeCategory: matchedCat ?? 'Other',
                customPurpose: matchedCat ? '' : stPurpose,
                plannedArrivalTime: st.plannedArrivalTime ?? existing.plannedTime ?? '10:00',
                estimatedMeetingMinutes: st.estimatedMeetingMinutes ?? 30,
                instructions: st.instructions ?? '',
                remarks: st.remarks ?? '',
              };
            })
          : [
              {
                id: `stop-${Date.now().toString(36)}-1`,
                destinationType: existing.entityType === 'lead' ? 'Lead' : 'Customer',
                customerId: existing.customerId ?? '',
                leadId: existing.leadId ?? '',
                destinationName: existing.customerName,
                address: existing.customerAddress ?? existing.mapZone.label,
                alternateAddressUsed: false,
                contactPerson: '',
                phone: existing.customerPhone ?? '',
                purposeCategory: VISIT_PURPOSE_OPTIONS.find((p) => p === existing.purpose) ?? 'Other',
                customPurpose: VISIT_PURPOSE_OPTIONS.some((p) => p === existing.purpose) ? '' : existing.purpose,
                plannedArrivalTime: existing.plannedTime || '10:00',
                estimatedMeetingMinutes: 30,
                instructions: existing.instructions ?? '',
                remarks: '',
              },
            ];
      setEditingVisit(existing);
      setNewForm({
        employeeId: existing.employeeId,
        plannedDate: existing.plannedDate,
        plannedDepartureTime: existing.plannedDepartureTime ?? existing.plannedTime ?? '09:30',
        startLocationName: existing.startLocationName ?? '',
        remarks: existing.remarks ?? '',
        stops: existingStops,
      });
    } else {
      setEditingVisit(null);
      const firstCust = permittedCustomers[0];
      const firstStop: StopDraft = {
        ...makeEmptyStopDraft(0),
        customerId: firstCust?.id ?? '',
        destinationName: firstCust?.businessName ?? '',
        address: [firstCust?.address, firstCust?.city].filter(Boolean).join(', '),
        contactPerson: firstCust?.contactPerson ?? '',
        phone: firstCust?.phone ?? '',
      };
      setNewForm({
        employeeId: defaultRepId,
        plannedDate: todayTenantIso,
        plannedDepartureTime: '09:30',
        startLocationName: tenant.branches[0]?.city ?? tenant.branches[0]?.name ?? '',
        remarks: '',
        stops: [firstStop],
      });
    }
    setDrawerOpen(true);
  };

  const handleQuickCheckIn = async () => {
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      checkInAttendance(gps.permissionDenied, undefined, gps.coordinates, gps.unavailable);
    } finally {
      setSavingGps(false);
    }
  };

  const handleCreateOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVisit && visitActionsGated) return;
    if (newForm.stops.length === 0) {
      addToast({ title: 'Add at least one stop to plan the journey', tone: 'error' });
      return;
    }

    const emp =
      assignableEmployees.find((x) => x.id === newForm.employeeId) ??
      employees.find((x) => x.id === newForm.employeeId) ??
      user;

    const visitId = editingVisit?.id ?? `${activeTenantId}-vis-${Date.now().toString(36)}`;
    const builtStops: FieldVisitStop[] = newForm.stops
      .filter((s) => s.destinationName.trim() || s.address.trim())
      .map((s, idx) => {
        const stopPurpose =
          s.purposeCategory === 'Other' ? s.customPurpose.trim() || 'Field Visit' : s.purposeCategory;
        const existingStop = editingVisit?.stops?.find((es) => es.id === s.id);
        return {
          ...(existingStop ?? {}),
          id: s.id,
          journeyId: visitId,
          tenantId: activeTenantId,
          sequence: idx + 1,
          destinationType: s.destinationType,
          customerId: s.destinationType === 'Customer' ? s.customerId : undefined,
          leadId: s.destinationType === 'Lead' ? s.leadId : undefined,
          destinationName: s.destinationName.trim() || 'Destination',
          locationName: s.address.trim() || s.destinationName.trim(),
          address: s.address.trim(),
          alternateAddressUsed: s.alternateAddressUsed,
          contactPerson: s.contactPerson.trim() || undefined,
          phone: s.phone.trim() || undefined,
          purpose: stopPurpose,
          taskTitle: stopPurpose,
          plannedDate: newForm.plannedDate,
          plannedArrivalTime: s.plannedArrivalTime || '10:00',
          estimatedMeetingMinutes: s.estimatedMeetingMinutes || 30,
          instructions: s.instructions.trim() || undefined,
          remarks: s.remarks.trim() || undefined,
          status: existingStop?.status ?? 'Planned',
        };
      });

    if (builtStops.length === 0) {
      addToast({ title: 'Each stop requires a destination name or address', tone: 'error' });
      return;
    }

    const firstStop = builtStops[0];
    const summaryName =
      builtStops.length === 1
        ? firstStop.destinationName ?? firstStop.locationName
        : `${builtStops.length} Stops: ${builtStops.map((s) => s.destinationName ?? s.locationName).join(' → ')}`;
    const nowIso = new Date().toISOString();
    const nowHHMM = currentTimeHHMM();

    if (editingVisit) {
      const updated: FieldVisitRecord = {
        ...editingVisit,
        tenantId: activeTenantId,
        recordKind: 'journey',
        entityType: firstStop.destinationType === 'Lead' ? 'lead' : 'customer',
        customerId: firstStop.customerId ?? editingVisit.customerId ?? 'journey',
        leadId: firstStop.leadId,
        customerName: summaryName,
        customerAddress: firstStop.address || editingVisit.customerAddress,
        customerPhone: firstStop.phone || editingVisit.customerPhone,
        employeeId: emp.id,
        employeeName: emp.name,
        branchId: emp.branchId ?? editingVisit.branchId,
        purpose: builtStops.length === 1 ? (firstStop.purpose ?? editingVisit.purpose) : `${builtStops.length}-Stop Field Journey`,
        instructions: firstStop.instructions,
        plannedDate: newForm.plannedDate,
        plannedTime: newForm.plannedDepartureTime,
        plannedDepartureTime: newForm.plannedDepartureTime,
        startLocationName: newForm.startLocationName.trim() || undefined,
        stops: builtStops,
        remarks: newForm.remarks.trim(),
        auditHistory: [
          ...(editingVisit.auditHistory ?? []),
          makeAuditEntry('Journey Updated', `${builtStops.length} stop(s) • ${newForm.plannedDate} ${newForm.plannedDepartureTime}`),
        ],
      };
      upsertFieldVisit(updated, false);
      setDrawerOpen(false);
      setEditingVisit(null);
      return;
    }

    const zoneX = 25 + ((allVisits.length * 19) % 55);
    const zoneY = 25 + ((allVisits.length * 23) % 55);
    const planEvent: JourneyEventLog = {
      id: `evt-${Date.now().toString(36)}`,
      idempotencyKey: `${visitId}:journey_planned:${nowIso}`,
      tenantId: activeTenantId,
      journeyId: visitId,
      employeeId: emp.id,
      eventType: 'journey_planned',
      occurredAtIso: nowIso,
      occurredTimeLocal: nowHHMM,
      actorName: user.name,
      gpsStatus: 'Not Required',
      details: `Planned ${builtStops.length} stop(s) from ${newForm.startLocationName || 'Origin'}`,
    };

    const visit: FieldVisitRecord = {
      id: visitId,
      tenantId: activeTenantId,
      recordKind: 'journey',
      entityType: firstStop.destinationType === 'Lead' ? 'lead' : 'customer',
      customerId: firstStop.customerId ?? 'journey',
      leadId: firstStop.leadId,
      customerName: summaryName,
      customerAddress: firstStop.address,
      customerPhone: firstStop.phone,
      employeeId: emp.id,
      employeeName: emp.name,
      branchId: emp.branchId ?? tenant.branches[0]?.id ?? '',
      purpose: builtStops.length === 1 ? (firstStop.purpose ?? 'Field Visit') : `${builtStops.length}-Stop Field Journey`,
      instructions: firstStop.instructions,
      plannedDate: newForm.plannedDate,
      plannedTime: newForm.plannedDepartureTime,
      plannedDepartureTime: newForm.plannedDepartureTime,
      startLocationName: newForm.startLocationName.trim() || undefined,
      stops: builtStops,
      remarks: newForm.remarks.trim(),
      status: 'Planned',
      mapZone: {
        x: zoneX,
        y: zoneY,
        label: newForm.startLocationName.trim() || firstStop.address || 'Territory Zone',
      },
      auditHistory: [
        makeAuditEntry('Journey Planned', `Assigned to ${emp.name} (${builtStops.length} stop(s)) for ${newForm.plannedDate} ${newForm.plannedDepartureTime}`),
      ],
      eventLogs: [planEvent],
      processedEventKeys: [planEvent.idempotencyKey],
    };
    upsertFieldVisit(visit, true);
    setDrawerOpen(false);
  };

  const toGeoPoint = (gps: Awaited<ReturnType<typeof captureBrowserGps>>): GeoPoint | undefined => {
    if (!gps.coordinates) return undefined;
    return {
      lat: gps.coordinates.lat,
      lng: gps.coordinates.lng,
      accuracyMeters: gps.accuracyMeters,
      capturedAtIso: gps.capturedAtIso,
      captureStatus: gps.captureStatus,
      capturedAddress: gps.capturedAddress,
    };
  };

  const handleRetryJourneyStartGps = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const startGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      upsertFieldVisit(
        {
          ...visit,
          startCoordinates: startGps ? { lat: startGps.lat, lng: startGps.lng } : visit.startCoordinates,
          startGps: startGps ?? visit.startGps,
          startGpsStatus: locStatus,
          coordinates: startGps ? { lat: startGps.lat, lng: startGps.lng } : visit.coordinates,
          locationStatus: locStatus,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Journey Start GPS Retried',
              `GPS ${locStatus}${startGps ? ` (${startGps.lat.toFixed(5)}, ${startGps.lng.toFixed(5)} ±${startGps.accuracyMeters ?? '?'}m${startGps.capturedAddress ? ` • ${startGps.capturedAddress}` : ''})` : ''}`
            ),
          ],
        },
        false
      );
    } finally {
      setSavingGps(false);
    }
  };

  const handleRetryStopGps = async (
    visit: FieldVisitRecord,
    stopId: string,
    phase: 'departure' | 'arrival'
  ) => {
    if (visitActionsGated || !visit.stops) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const pt = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      const updatedStops: FieldVisitStop[] = visit.stops.map((s) => {
        if (s.id !== stopId) return s;
        if (phase === 'departure') {
          return {
            ...s,
            departureCoordinates: pt ? { lat: pt.lat, lng: pt.lng } : s.departureCoordinates,
            departureGps: pt ?? s.departureGps,
            departureGpsStatus: locStatus,
          };
        }
        return {
          ...s,
          arrivalCoordinates: pt ? { lat: pt.lat, lng: pt.lng } : s.arrivalCoordinates,
          arrivalGps: pt ?? s.arrivalGps,
          arrivalGpsStatus: locStatus,
        };
      });
      upsertFieldVisit(
        {
          ...visit,
          coordinates: pt ? { lat: pt.lat, lng: pt.lng } : visit.coordinates,
          locationStatus: locStatus,
          stops: updatedStops,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              `Stop ${phase === 'departure' ? 'Departure' : 'Arrival'} GPS Retried`,
              `GPS ${locStatus}${pt ? ` (${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)} ±${pt.accuracyMeters ?? '?'}m${pt.capturedAddress ? ` • ${pt.capturedAddress}` : ''})` : ''}`
            ),
          ],
        },
        false
      );
    } finally {
      setSavingGps(false);
    }
  };

  const makeJourneyEvent = (
    visit: FieldVisitRecord,
    eventType: JourneyEventLog['eventType'],
    idempotencyKey: string,
    occurredTimeLocal: string,
    gpsPoint: GeoPoint | undefined,
    gpsStatus: GpsCaptureStatus | 'Not Required',
    details: string,
    stopId?: string
  ): JourneyEventLog => ({
    id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    idempotencyKey,
    tenantId: activeTenantId,
    journeyId: visit.id,
    stopId,
    employeeId: visit.employeeId,
    eventType,
    occurredAtIso: new Date().toISOString(),
    occurredTimeLocal,
    actorName: user.name,
    gps: gpsPoint,
    gpsStatus,
    details,
  });

  const calcOverlapBreakMinutes = (
    breaks: FieldVisitBreak[] | undefined,
    startHHMM: string,
    endHHMM: string
  ): number => {
    if (!breaks || breaks.length === 0) return 0;
    const legStart = parseHHMMToMinutes(startHHMM);
    const legEnd = parseHHMMToMinutes(endHHMM);
    if (legStart === null || legEnd === null || legEnd <= legStart) return 0;
    return breaks.reduce((sum, b) => {
      const bStart = parseHHMMToMinutes(b.startedAt);
      const bEnd = b.endedAt ? parseHHMMToMinutes(b.endedAt) : legEnd;
      if (bStart === null || bEnd === null) return sum;
      const overlap = Math.max(0, Math.min(legEnd, bEnd) - Math.max(legStart, bStart));
      return sum + overlap;
    }, 0);
  };

  const handleStartVisit = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    const idemKey = `${visit.id}:journey_started`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const startGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      if (!startGps) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: `Journey started without live GPS (${locStatus}).`,
          tone: 'warning',
        });
      }
      const startedTime = currentTimeHHMM();
      const startedIso = new Date().toISOString();
      const hasStops = Boolean(visit.stops && visit.stops.length > 0);
      const evt = makeJourneyEvent(
        visit,
        'journey_started',
        idemKey,
        startedTime,
        startGps,
        locStatus,
        `${visit.startLocationName ? `Departed ${visit.startLocationName}` : 'Journey started'} at ${startedTime} (${locStatus}${startGps?.accuracyMeters ? ` ±${startGps.accuracyMeters}m` : ''})`
      );
      upsertFieldVisit(
        {
          ...visit,
          status: hasStops ? 'Started' : 'In Progress',
          startedAt: startedTime,
          startedAtIso: startedIso,
          startCoordinates: startGps ? { lat: startGps.lat, lng: startGps.lng } : undefined,
          startGps,
          startGpsStatus: locStatus,
          coordinates: startGps ? { lat: startGps.lat, lng: startGps.lng } : undefined,
          locationStatus: locStatus,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Journey Started',
              `${visit.startLocationName ? `Origin: ${visit.startLocationName} • ` : ''}Started at ${startedTime}${startGps ? ` (${startGps.lat.toFixed(4)}, ${startGps.lng.toFixed(4)} ±${startGps.accuracyMeters ?? '?'}m)` : ''} (${locStatus})`
            ),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
        },
        false
      );
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartStopTravel = async (visit: FieldVisitRecord, stopId: string) => {
    if (visitActionsGated || !visit.stops) return;
    const idemKey = `${visit.id}:travel_started:${stopId}`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const depGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      if (!depGps) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: `Travel started for stop without live GPS (${locStatus}).`,
          tone: 'warning',
        });
      }
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const targetStop = visit.stops.find((s) => s.id === stopId);
      const stopLabel = targetStop?.destinationName || targetStop?.locationName || '';
      const updatedStops: FieldVisitStop[] = visit.stops.map((s) =>
        s.id === stopId
          ? {
              ...s,
              status: 'Travel Started',
              departedAt: nowTime,
              departedAtIso: nowIso,
              departureCoordinates: depGps ? { lat: depGps.lat, lng: depGps.lng } : undefined,
              departureGps: depGps,
              departureGpsStatus: locStatus,
            }
          : s
      );
      const evt = makeJourneyEvent(
        visit,
        'travel_started',
        idemKey,
        nowTime,
        depGps,
        locStatus,
        `Started travel to Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime} (${locStatus})`,
        stopId
      );
      upsertFieldVisit(
        {
          ...visit,
          status: 'In Progress',
          locationStatus: locStatus,
          coordinates: depGps ? { lat: depGps.lat, lng: depGps.lng } : visit.coordinates,
          stops: updatedStops,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Stop Travel Started',
              `Started travel to Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime}${depGps ? ` (${depGps.lat.toFixed(4)}, ${depGps.lng.toFixed(4)} ±${depGps.accuracyMeters ?? '?'}m)` : ''} (${locStatus})`
            ),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
        },
        false
      );
      setToggledStopIds((prev) => prev.filter((id) => id !== stopId));
    } finally {
      setSavingGps(false);
    }
  };

  const handleMarkStopArrived = async (visit: FieldVisitRecord, stopId: string) => {
    if (visitActionsGated || !visit.stops) return;
    const idemKey = `${visit.id}:stop_arrived:${stopId}`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const arrGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      if (!arrGps) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: `Stop arrival recorded without live GPS (${locStatus}).`,
          tone: 'warning',
        });
      }
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const targetIdx = visit.stops.findIndex((s) => s.id === stopId);
      const targetStop = targetIdx >= 0 ? visit.stops[targetIdx] : undefined;
      const stopLabel = targetStop?.destinationName || targetStop?.locationName || '';
      const prevStop = targetIdx > 0 ? visit.stops[targetIdx - 1] : undefined;
      const prevCoords =
        targetStop?.departureCoordinates ??
        prevStop?.arrivalCoordinates ??
        visit.startCoordinates;
      const distanceKm =
        prevCoords && arrGps
          ? calculateDistanceKm(prevCoords, { lat: arrGps.lat, lng: arrGps.lng })
          : undefined;
      const rawTravelMinutes = targetStop?.departedAt
        ? diffMinutesHHMM(targetStop.departedAt, nowTime)
        : undefined;
      const overlapBreakMins =
        targetStop?.departedAt && rawTravelMinutes !== undefined
          ? calcOverlapBreakMinutes(visit.breaks, targetStop.departedAt, nowTime)
          : 0;
      const travelMinutes =
        rawTravelMinutes !== undefined
          ? Math.max(0, rawTravelMinutes - overlapBreakMins)
          : undefined;
      const delayMinutes = targetStop?.plannedArrivalTime
        ? calculateDelayMinutes(targetStop.plannedArrivalTime, nowTime)
        : 0;
      const isDelayed = delayMinutes > 0;
      const updatedStops: FieldVisitStop[] = visit.stops.map((s) =>
        s.id === stopId
          ? {
              ...s,
              status: 'Arrived',
              arrivedAt: nowTime,
              arrivedAtIso: nowIso,
              arrivalCoordinates: arrGps ? { lat: arrGps.lat, lng: arrGps.lng } : undefined,
              arrivalGps: arrGps,
              arrivalGpsStatus: locStatus,
              distanceKm,
              travelMinutes,
              isDelayed,
              delayMinutes: isDelayed ? delayMinutes : undefined,
            }
          : s
      );
      const evt = makeJourneyEvent(
        visit,
        'stop_arrived',
        idemKey,
        nowTime,
        arrGps,
        locStatus,
        `Arrived at Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime} (${locStatus})`,
        stopId
      );
      upsertFieldVisit(
        {
          ...visit,
          coordinates: arrGps ? { lat: arrGps.lat, lng: arrGps.lng } : visit.coordinates,
          locationStatus: locStatus,
          stops: updatedStops,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Stop Arrived',
              `Arrived at Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime}${arrGps ? ` (${arrGps.lat.toFixed(4)}, ${arrGps.lng.toFixed(4)} ±${arrGps.accuracyMeters ?? '?'}m)` : ''}${travelMinutes !== undefined ? ` • Travel ${travelMinutes}m` : ''} (${locStatus})`
            ),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
        },
        false
      );
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartStopMeeting = (visit: FieldVisitRecord, stopId: string) => {
    if (visitActionsGated || !visit.stops) return;
    const idemKey = `${visit.id}:meeting_started:${stopId}`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    const nowTime = currentTimeHHMM();
    const nowIso = new Date().toISOString();
    const targetStop = visit.stops.find((s) => s.id === stopId);
    const stopLabel = targetStop?.destinationName || targetStop?.locationName || '';
    const updatedStops: FieldVisitStop[] = visit.stops.map((s) =>
      s.id === stopId
        ? {
            ...s,
            status: 'Meeting Started',
            meetingStartedAt: nowTime,
            meetingStartedAtIso: nowIso,
          }
        : s
    );
    const evt = makeJourneyEvent(
      visit,
      'meeting_started',
      idemKey,
      nowTime,
      undefined,
      'Not Required',
      `Started meeting at Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime}`,
      stopId
    );
    upsertFieldVisit(
      {
        ...visit,
        stops: updatedStops,
        auditHistory: [
          ...(visit.auditHistory ?? []),
          makeAuditEntry('Meeting Started', `Started meeting at Stop #${targetStop?.sequence ?? ''}: ${stopLabel} at ${nowTime}`),
        ],
        eventLogs: [...(visit.eventLogs ?? []), evt],
        processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
      },
      false
    );
  };

  const openCompleteStopModal = (visit: FieldVisitRecord, stop: FieldVisitStop) => {
    setCompletingStop({ visit, stop });
    setStopOutcome('Order Booked');
    setStopRemarks('');
    setStopFollowUpRequired(false);
    setStopNextFollowUpDate(todayTenantIso);
  };

  const handleConfirmCompleteStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingStop || visitActionsGated || !completingStop.visit.stops) return;
    const { visit, stop } = completingStop;
    const idemKey = `${visit.id}:meeting_completed:${stop.id}`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    const trimmedRemarks = stopRemarks.trim();
    if (!trimmedRemarks) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const compGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const meetingStartRef = stop.meetingStartedAt ?? stop.arrivedAt;
      const meetingMinutes = meetingStartRef
        ? diffMinutesHHMM(meetingStartRef, nowTime)
        : undefined;
      const onSiteMinutes = stop.arrivedAt
        ? diffMinutesHHMM(stop.arrivedAt, nowTime)
        : meetingMinutes;
      const needFollowUp = stopFollowUpRequired || stopOutcome === 'Follow-up Required';
      const updatedStops: FieldVisitStop[] = (visit.stops ?? []).map((s) =>
        s.id === stop.id
          ? {
              ...s,
              status: 'Meeting Completed',
              meetingEndedAt: nowTime,
              meetingEndedAtIso: nowIso,
              completedAt: nowTime,
              completionCoordinates: compGps ? { lat: compGps.lat, lng: compGps.lng } : undefined,
              meetingCompletionGps: compGps,
              meetingCompletionGpsStatus: locStatus,
              outcome: stopOutcome,
              outcomeRemarks: trimmedRemarks,
              remarks: trimmedRemarks,
              meetingMinutes,
              onSiteMinutes,
              followUpRequired: needFollowUp,
              nextFollowUpDate: needFollowUp ? stopNextFollowUpDate : undefined,
            }
          : s
      );
      const stopLabel = stop.destinationName || stop.locationName;
      const evt = makeJourneyEvent(
        visit,
        'meeting_completed',
        idemKey,
        nowTime,
        compGps,
        locStatus,
        `Completed meeting at Stop #${stop.sequence}: ${stopLabel} (${stopOutcome}) at ${nowTime} (${locStatus})`,
        stop.id
      );
      upsertFieldVisit(
        {
          ...visit,
          stops: updatedStops,
          coordinates: compGps ? { lat: compGps.lat, lng: compGps.lng } : visit.coordinates,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Meeting Completed',
              `Completed Stop #${stop.sequence}: ${stopLabel} (${stopOutcome}) at ${nowTime}${meetingMinutes !== undefined ? ` • Meeting ${meetingMinutes}m` : ''} (${locStatus})`
            ),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
        },
        false
      );
      if (needFollowUp && stopNextFollowUpDate && (stop.customerId || stop.leadId)) {
        addFollowUpActivity({
          targetType: stop.destinationType === 'Lead' ? 'lead' : 'customer',
          leadId: stop.destinationType === 'Lead' ? stop.leadId : undefined,
          customerId: stop.destinationType === 'Lead' ? undefined : stop.customerId,
          employeeId: visit.employeeId,
          title: `Follow-up: ${stopLabel} (${stop.purpose || 'Field Visit'})`,
          description: `${stopOutcome} — ${trimmedRemarks}`,
          date: stopNextFollowUpDate,
          time: '11:00',
          reminderSet: true,
        });
      }
      setToggledStopIds((prev) => prev.filter((id) => id !== stop.id));
      setCompletingStop(null);
    } finally {
      setSavingGps(false);
    }
  };

  const handleConfirmStopException = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exceptionStopTarget || visitActionsGated || !exceptionStopTarget.visit.stops) return;
    const { visit, stop } = exceptionStopTarget;
    const reason = exceptionStopReason.trim();
    if (!reason) return;
    const nowTime = currentTimeHHMM();
    const idemKey = `${visit.id}:stop_exception:${stop.id}:${Date.now()}`;
    const stopLabel = stop.destinationName || stop.locationName;
    const updatedStops: FieldVisitStop[] = (visit.stops ?? []).map((s) =>
      s.id === stop.id
        ? {
            ...s,
            status: exceptionStopStatus,
            exceptionReason: reason,
            remarks: reason,
          }
        : s
    );
    const evt = makeJourneyEvent(
      visit,
      'stop_exception',
      idemKey,
      nowTime,
      undefined,
      'Not Required',
      `Stop #${stop.sequence} (${stopLabel}) marked ${exceptionStopStatus}: ${reason}`,
      stop.id
    );
    upsertFieldVisit(
      {
        ...visit,
        stops: updatedStops,
        auditHistory: [
          ...(visit.auditHistory ?? []),
          makeAuditEntry(
            `Stop ${exceptionStopStatus}`,
            `Stop #${stop.sequence}: ${stopLabel} marked ${exceptionStopStatus} — ${reason}`
          ),
        ],
        eventLogs: [...(visit.eventLogs ?? []), evt],
        processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
      },
      false
    );
    setExceptionStopTarget(null);
    setExceptionStopReason('');
  };

  const handleCompleteJourney = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    const idemKey = `${visit.id}:journey_completed`;
    if (visit.processedEventKeys?.includes(idemKey)) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const endGps = toGeoPoint(gps);
      const locStatus: GpsCaptureStatus = gps.captureStatus;
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const evt = makeJourneyEvent(
        visit,
        'journey_completed',
        idemKey,
        nowTime,
        endGps,
        locStatus,
        `Journey completed at ${nowTime} (${locStatus})`
      );
      upsertFieldVisit(
        {
          ...visit,
          status: 'Completed',
          actualTime: nowTime,
          completedAt: nowTime,
          completedAtIso: nowIso,
          endGps,
          endGpsStatus: locStatus,
          coordinates: endGps ? { lat: endGps.lat, lng: endGps.lng } : visit.coordinates,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry(
              'Journey Completed',
              `Journey marked completed at ${nowTime}${endGps ? ` (${endGps.lat.toFixed(4)}, ${endGps.lng.toFixed(4)} ±${endGps.accuracyMeters ?? '?'}m)` : ''} (${locStatus})`
            ),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), idemKey],
        },
        false
      );
      addToast({ title: 'Field Journey Completed', tone: 'success' });
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartBreak = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const bGps = toGeoPoint(gps);
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const breakId = `brk-${Date.now().toString(36)}`;
      const trimmedReason = breakReason.trim();
      const newBreak: FieldVisitBreak = {
        id: breakId,
        journeyId: visit.id,
        label: breakLabel,
        reason: trimmedReason || undefined,
        startedAt: nowTime,
        startedAtIso: nowIso,
        coordinates: bGps ? { lat: bGps.lat, lng: bGps.lng } : undefined,
        startGps: bGps,
      };
      const evt = makeJourneyEvent(
        visit,
        'break_started',
        `${visit.id}:break_started:${breakId}`,
        nowTime,
        bGps,
        gps.captureStatus,
        `${breakLabel} started at ${nowTime}${trimmedReason ? ` (${trimmedReason})` : ''}`
      );
      upsertFieldVisit(
        {
          ...visit,
          breaks: [...(visit.breaks ?? []), newBreak],
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry('Break Started', `${breakLabel} started at ${nowTime}${trimmedReason ? ` — ${trimmedReason}` : ''}`),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), evt.idempotencyKey],
        },
        false
      );
      setBreakReason('');
    } finally {
      setSavingGps(false);
    }
  };

  const handleEndBreak = async (visit: FieldVisitRecord) => {
    if (visitActionsGated || !visit.breaks) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const bGps = toGeoPoint(gps);
      const nowTime = currentTimeHHMM();
      const nowIso = new Date().toISOString();
      const activeBrk = visit.breaks.find((b) => !b.endedAt);
      const updatedBreaks: FieldVisitBreak[] = visit.breaks.map((b) =>
        !b.endedAt
          ? {
              ...b,
              endedAt: nowTime,
              endedAtIso: nowIso,
              durationMinutes: diffMinutesHHMM(b.startedAt, nowTime),
              endGps: bGps,
            }
          : b
      );
      const evt = makeJourneyEvent(
        visit,
        'break_ended',
        `${visit.id}:break_ended:${activeBrk?.id ?? nowTime}`,
        nowTime,
        bGps,
        gps.captureStatus,
        `Break ended at ${nowTime}`
      );
      upsertFieldVisit(
        {
          ...visit,
          breaks: updatedBreaks,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry('Break Ended', `Resumed duty at ${nowTime}`),
          ],
          eventLogs: [...(visit.eventLogs ?? []), evt],
          processedEventKeys: [...(visit.processedEventKeys ?? []), evt.idempotencyKey],
        },
        false
      );
    } finally {
      setSavingGps(false);
    }
  };

  const handleCompleteVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit || visitActionsGated || !remarksInput.trim()) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.permissionDenied
        ? 'Permission Denied'
        : gps.coordinates
          ? 'Verified'
          : selectedVisit.locationStatus ?? 'GPS Unavailable';
      if (!gps.coordinates && !selectedVisit.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable',
          description: 'Visit completed without live GPS coordinates.',
          tone: 'warning',
        });
      }
      const completedTime = currentTimeHHMM();
      upsertFieldVisit(
        {
          ...selectedVisit,
          status: 'Completed',
          actualTime: completedTime,
          outcome: outcomeInput,
          remarks: remarksInput.trim(),
          coordinates: gps.coordinates ?? selectedVisit.coordinates,
          locationStatus: locStatus,
          followUpRequired,
          nextFollowUpDate: followUpRequired ? nextFollowUpDate : undefined,
          attachmentName: attachmentName || undefined,
          auditHistory: [
            ...(selectedVisit.auditHistory ?? []),
            makeAuditEntry(
              'Completed',
              `${outcomeInput} at ${completedTime}${followUpRequired ? ` • Follow-up ${nextFollowUpDate}` : ''}`
            ),
          ],
        },
        false
      );

      if (followUpRequired && nextFollowUpDate) {
        addFollowUpActivity({
          targetType: selectedVisit.entityType === 'lead' ? 'lead' : 'customer',
          leadId: selectedVisit.entityType === 'lead' ? selectedVisit.leadId : undefined,
          customerId: selectedVisit.entityType === 'lead' ? undefined : selectedVisit.customerId,
          employeeId: selectedVisit.employeeId,
          title: `Follow-up after visit: ${selectedVisit.customerName}`,
          description: `${outcomeInput} — ${remarksInput.trim()}`,
          date: nextFollowUpDate,
          time: '11:00',
          reminderSet: true,
        });
      }

      setSelectedVisit(null);
      setFollowUpRequired(false);
      setAttachmentName('');
    } finally {
      setSavingGps(false);
    }
  };

  const handleRescheduleVisit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    const prevSchedule = `${rescheduleTarget.plannedDate} ${rescheduleTarget.plannedTime}`;
    upsertFieldVisit(
      {
        ...rescheduleTarget,
        plannedDate: rescheduleDate,
        plannedTime: rescheduleTime,
        remarks: rescheduleRemarks.trim() || rescheduleTarget.remarks,
        status: 'Planned',
        auditHistory: [
          ...(rescheduleTarget.auditHistory ?? []),
          makeAuditEntry('Rescheduled', `From ${prevSchedule} → ${rescheduleDate} ${rescheduleTime}`),
        ],
      },
      false
    );
    setRescheduleTarget(null);
  };

  const handleReassignVisit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignEmpId) return;
    const newEmp = assignableEmployees.find((x) => x.id === reassignEmpId);
    if (!newEmp) return;
    const prevName = reassignTarget.employeeName;
    upsertFieldVisit(
      {
        ...reassignTarget,
        employeeId: newEmp.id,
        employeeName: newEmp.name,
        branchId: newEmp.branchId ?? reassignTarget.branchId,
        auditHistory: [
          ...(reassignTarget.auditHistory ?? []),
          makeAuditEntry(
            'Reassigned',
            `From ${prevName} → ${newEmp.name}${reassignNote.trim() ? ` (${reassignNote.trim()})` : ''}`
          ),
        ],
      },
      false
    );
    setReassignTarget(null);
    setReassignNote('');
  };

  const handleCancelVisit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    upsertFieldVisit(
      {
        ...cancelTarget,
        status: 'Cancelled',
        cancelReason: cancelReason.trim(),
        auditHistory: [
          ...(cancelTarget.auditHistory ?? []),
          makeAuditEntry('Cancelled', cancelReason.trim()),
        ],
      },
      false
    );
    setCancelTarget(null);
    setCancelReason('');
  };

  const handleExportCsv = () => {
    const headers = [
      'Journey ID',
      'Journey Date',
      'Employee',
      'Starting Location',
      'Planned Departure',
      'Journey Status',
      'Stop #',
      'Destination Type',
      'Customer / Destination',
      'Address',
      'Purpose',
      'Planned Arrival',
      'Actual Arrival',
      'Delay (mins)',
      'Meeting Start',
      'Meeting End',
      'Travel (mins)',
      'Meeting (mins)',
      'Stop Status',
      'Outcome',
      'Remarks',
      'Arrival GPS',
      'Accuracy (m)',
    ];
    const rows: Array<Array<string | number>> = [];
    filteredVisits.forEach((v) => {
      const jStatus = getEffectiveStatus(v, todayTenantIso);
      if (v.stops && v.stops.length > 0) {
        v.stops.forEach((st) => {
          const arrCoords = st.arrivalGps ?? st.arrivalCoordinates;
          const acc = st.arrivalGps?.accuracyMeters;
          rows.push([
            v.id,
            st.plannedDate ?? v.plannedDate,
            v.employeeName,
            v.startLocationName ?? '',
            v.plannedDepartureTime ?? v.plannedTime,
            jStatus,
            st.sequence,
            st.destinationType ?? 'Customer',
            st.destinationName ?? st.customerName ?? st.locationName,
            st.address ?? st.locationName,
            st.purpose ?? st.taskTitle ?? v.purpose,
            st.plannedArrivalTime ?? v.plannedTime,
            st.arrivedAt ?? '',
            st.delayMinutes ?? 0,
            st.meetingStartedAt ?? '',
            st.meetingEndedAt ?? st.completedAt ?? '',
            st.travelMinutes ?? '',
            st.meetingMinutes ?? st.onSiteMinutes ?? '',
            st.status,
            st.outcome ?? '',
            st.outcomeRemarks ?? st.remarks ?? '',
            arrCoords ? `${arrCoords.lat}, ${arrCoords.lng}` : '',
            acc !== undefined ? acc : '',
          ]);
        });
      } else {
        const coords = getVisitCoordinates(v);
        rows.push([
          v.id,
          v.plannedDate,
          v.employeeName,
          v.startLocationName ?? '',
          v.plannedTime,
          jStatus,
          1,
          v.entityType === 'lead' ? 'Lead' : 'Customer',
          v.customerName,
          v.customerAddress ?? v.mapZone.label,
          v.purpose,
          v.plannedTime,
          v.startedAt ?? '',
          0,
          v.startedAt ?? '',
          v.actualTime ?? '',
          '',
          '',
          jStatus,
          v.status === 'Cancelled' ? v.cancelReason ?? '' : v.outcome ?? '',
          v.remarks,
          coords ? `${coords.lat}, ${coords.lng}` : '',
          v.startGps?.accuracyMeters ?? '',
        ]);
      }
    });
    const csv = [headers, ...rows]
      .map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `field-journeys-report-${dateFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const missedCount = filteredVisits.filter((v) => getEffectiveStatus(v, todayTenantIso) === 'Missed').length;
  const cancelledCount = filteredVisits.filter((v) => getEffectiveStatus(v, todayTenantIso) === 'Cancelled').length;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'CRM & Activities' }, { label: 'Field Visits' }]}
        title="Field Visits"
        description={`Plan customer or lead visits, track arrival & completion GPS, and export visit reports (${visitScope ?? 'own'} scope).`}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onClick={handleExportCsv}
              disabled={filteredVisits.length === 0}
            >
              <Download className="w-3.5 h-3.5" />
              Export Report
            </Button>
            {can('visits', 'create') && (
              <Button
                size="sm"
                disabled={visitActionsGated}
                title={visitActionsGated ? 'Check in for today to log or plan field visits' : undefined}
                onClick={() => openPlanDrawer()}
              >
                <Plus className="w-3.5 h-3.5" />
                Log / Plan Visit
              </Button>
            )}
          </div>
        }
      />

      {visitActionsGated && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-950">
            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong>Check-In Required:</strong> Please check in for today&apos;s shift before logging or completing field visits.
            </span>
          </div>
          <Button size="sm" onClick={handleQuickCheckIn} disabled={savingGps}>
            <LogIn className="w-3.5 h-3.5" />
            {savingGps ? 'Capturing GPS...' : 'Check In to Start Field Work'}
          </Button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Today's Journeys"
          value={filteredVisits.filter((v) => v.plannedDate === todayTenantIso).length}
          subtitle={`${filteredVisits.length} total in scope (${visitScope ?? 'own'})`}
          icon={<MapPin className="w-4 h-4" />}
        />
        <StatCard
          label="In Progress"
          value={
            filteredVisits.filter((v) => {
              const st = getEffectiveStatus(v, todayTenantIso);
              return st === 'In Progress' || st === 'Started';
            }).length
          }
          deltaTone="warning"
          icon={<Clock className="w-4 h-4" />}
        />
        <StatCard
          label="Completed"
          value={filteredVisits.filter((v) => getEffectiveStatus(v, todayTenantIso) === 'Completed').length}
          subtitle={`${missedCount} missed • ${cancelledCount} cancelled`}
          deltaTone="positive"
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, employee, or purpose..."
              aria-label="Search field visits"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {tenant.branches.length > 1 && (
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                aria-label="Filter visits by branch"
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Branches</option>
                {tenant.branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter visits by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="Planned">Planned</option>
              <option value="Started">Started</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
              <option value="Missed">Missed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter visits by date"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-mono"
            />
            {(searchQuery || branchFilter !== 'all' || dateFilter || statusFilter !== 'all') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSearchQuery('');
                  setBranchFilter('all');
                  setDateFilter('');
                  setStatusFilter('all');
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Parent-Child Field Journeys Table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Scheduled &amp; Completed Field Journeys</CardTitle>
            <CardDescription>
              Expand any journey row to inspect ordered customer stops, planned vs. actual arrival, and outcomes
            </CardDescription>
          </div>
        </CardHeader>
        {filteredVisits.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<MapPin className="w-6 h-6" />}
              title={scopedVisits.length === 0 ? 'No field journeys scheduled' : 'No journeys match filters'}
              description={scopedVisits.length === 0 ? 'Plan a field journey to start tracking stops and outcomes.' : 'Adjust search, employee, branch, date, or status filters.'}
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Journey Date</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Starting Location</th>
                  <th className="py-3 px-4">Stops &amp; Destinations</th>
                  <th className="py-3 px-4">Planned Start</th>
                  <th className="py-3 px-4">Journey Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredVisits.map((v) => {
                  const effStatus = getEffectiveStatus(v, todayTenantIso);
                  const stops = v.stops ?? [];
                  const hasStops = stops.length > 0;
                  const isExpanded = expandedJourneyIds.includes(v.id);
                  const stopCount = hasStops ? stops.length : 1;
                  const destSummary = hasStops
                    ? stops.map((s) => s.destinationName || s.locationName).join(' → ')
                    : v.customerName;

                  return (
                    <React.Fragment key={v.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-[13px] text-slate-800 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {hasStops && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedJourneyIds((prev) =>
                                    prev.includes(v.id)
                                      ? prev.filter((id) => id !== v.id)
                                      : [...prev, v.id]
                                  )
                                }
                                aria-label={isExpanded ? 'Collapse stops' : 'Expand stops'}
                                className="p-0.5 rounded hover:bg-slate-200/70 text-slate-500"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            <span>{v.plannedDate}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                          {v.employeeName}
                        </td>
                        <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                          {v.startLocationName || v.mapZone.label}
                        </td>
                        <td className="py-3 px-4 max-w-[280px]">
                          <div className="flex items-center gap-2">
                            <StatusPill tone="neutral" hideIcon>
                              {stopCount} {stopCount === 1 ? 'Stop' : 'Stops'}
                            </StatusPill>
                            <span className="text-[13px] font-medium text-slate-800 truncate" title={destSummary}>
                              {destSummary}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                          {v.plannedDepartureTime || v.plannedTime}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <StatusPill tone={statusPillTone(effStatus)}>
                            {effStatus}
                          </StatusPill>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewVisit(v)}
                              title="View Journey Details"
                              aria-label={`View journey for ${v.employeeName}`}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {(can('visits', 'delete') ||
                              can('visits', 'edit') ||
                              user?.roleCategory === 'company_super_admin') && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (viewVisit?.id === v.id) setViewVisit(null);
                                  deleteFieldVisit(v.id);
                                }}
                                title="Delete Journey"
                                aria-label={`Delete journey for ${v.employeeName}`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {hasStops && isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                    <th className="py-2 px-3">#</th>
                                    <th className="py-2 px-3">Customer / Destination</th>
                                    <th className="py-2 px-3">Address</th>
                                    <th className="py-2 px-3">Purpose</th>
                                    <th className="py-2 px-3">Planned</th>
                                    <th className="py-2 px-3">Actual Arrival</th>
                                    <th className="py-2 px-3">Status</th>
                                    <th className="py-2 px-3">Outcome</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {stops.map((st) => (
                                    <tr key={st.id} className="hover:bg-slate-50/60">
                                      <td className="py-2 px-3 font-mono font-semibold text-slate-500">
                                        {st.sequence}
                                      </td>
                                      <td className="py-2 px-3 font-semibold text-slate-900">
                                        {st.destinationName || st.customerName || st.locationName}
                                        {st.destinationType && st.destinationType !== 'Customer' && (
                                          <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                            {st.destinationType}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-slate-600 max-w-[180px] truncate" title={st.address || st.locationName}>
                                        {st.address || st.locationName}
                                      </td>
                                      <td className="py-2 px-3 text-slate-700">
                                        {st.purpose || st.taskTitle || v.purpose}
                                      </td>
                                      <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">
                                        {st.plannedArrivalTime || v.plannedTime}
                                      </td>
                                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                                        {st.arrivedAt || '—'}
                                      </td>
                                      <td className="py-2 px-3 whitespace-nowrap">
                                        <StatusPill
                                          tone={
                                            st.status === 'Meeting Completed' || st.status === 'Completed'
                                              ? 'success'
                                              : st.status === 'Arrived' || st.status === 'Meeting Started'
                                                ? 'info'
                                                : st.status === 'Travel Started' || st.status === 'In Transit'
                                                  ? 'warning'
                                                  : st.status === 'Unable to Complete' || st.status === 'Cancelled'
                                                    ? 'danger'
                                                    : 'neutral'
                                          }
                                          hideIcon
                                        >
                                          {st.status}
                                        </StatusPill>
                                      </td>
                                      <td className="py-2 px-3 text-slate-700">
                                        {st.outcome || '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Plan / Edit Field Journey Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setEditingVisit(null);
        }}
        title={editingVisit ? 'Edit Field Journey' : 'Plan Field Journey'}
        subtitle="One daily journey with ordered customer or destination stops"
        size="lg"
      >
        <form onSubmit={handleCreateOrUpdate} className="space-y-5 text-sm">
          {/* Section A: Journey Information */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Journey Information
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {showManagerTerritoryView && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assigned Employee *</label>
                  <SearchableSelect
                    fullWidth
                    value={newForm.employeeId}
                    onChange={(val) =>
                      setNewForm({
                        ...newForm,
                        employeeId: val === 'all' ? defaultRepId : val,
                      })
                    }
                    options={assignableRepOptions}
                    allLabel="Select Employee"
                    searchPlaceholder="Search employee name or role..."
                    ariaLabel="Assign representative for field journey"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Starting Location (Origin) *</label>
                <input
                  type="text"
                  required
                  value={newForm.startLocationName}
                  onChange={(e) => setNewForm({ ...newForm, startLocationName: e.target.value })}
                  placeholder="e.g. Karimnagar"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Journey Date *</label>
                <input
                  type="date"
                  required
                  value={newForm.plannedDate}
                  onChange={(e) => setNewForm({ ...newForm, plannedDate: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Planned Departure Time *</label>
                <input
                  type="time"
                  required
                  value={newForm.plannedDepartureTime}
                  onChange={(e) => setNewForm({ ...newForm, plannedDepartureTime: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">General Journey Remarks</label>
              <textarea
                rows={2}
                value={newForm.remarks}
                onChange={(e) => setNewForm({ ...newForm, remarks: e.target.value })}
                placeholder="Overall route notes or territory instructions..."
                className="w-full p-2.5 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>

          {/* Section B: Ordered Customer / Destination Stops */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  2. Ordered Customer &amp; Destination Stops ({newForm.stops.length})
                </p>
                <p className="text-xs text-slate-500">
                  Each stop has its own customer/destination, address, purpose, and planned arrival
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setNewForm((f) => ({
                    ...f,
                    stops: [...f.stops, makeEmptyStopDraft(f.stops.length)],
                  }))
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add Stop
              </Button>
            </div>

            <div className="space-y-3">
              {newForm.stops.map((stopDraft, idx) => {
                const updateStop = (patch: Partial<StopDraft>) => {
                  setNewForm((f) => ({
                    ...f,
                    stops: f.stops.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
                  }));
                };
                const moveStop = (dir: -1 | 1) => {
                  const targetIdx = idx + dir;
                  if (targetIdx < 0 || targetIdx >= newForm.stops.length) return;
                  setNewForm((f) => {
                    const next = [...f.stops];
                    const [item] = next.splice(idx, 1);
                    next.splice(targetIdx, 0, item);
                    return { ...f, stops: next };
                  });
                };

                return (
                  <div key={stopDraft.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                        Stop #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStop(-1)}
                          title="Move Up"
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === newForm.stops.length - 1}
                          onClick={() => moveStop(1)}
                          title="Move Down"
                          className="p-1 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {newForm.stops.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setNewForm((f) => ({
                                ...f,
                                stops: f.stops.filter((_, i) => i !== idx),
                              }))
                            }
                            aria-label={`Remove Stop ${idx + 1}`}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Destination Type *</label>
                        <select
                          value={stopDraft.destinationType}
                          onChange={(e) =>
                            updateStop({
                              destinationType: e.target.value as StopDestinationType,
                              customerId: '',
                              leadId: '',
                              destinationName: '',
                              address: '',
                              contactPerson: '',
                              phone: '',
                              alternateAddressUsed: false,
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white"
                        >
                          {STOP_DESTINATION_TYPES.map((dt) => (
                            <option key={dt} value={dt}>{dt}</option>
                          ))}
                        </select>
                      </div>

                      {stopDraft.destinationType === 'Customer' && (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Select Customer *</label>
                          <SearchableSelect
                            fullWidth
                            value={stopDraft.customerId}
                            onChange={(val) => {
                              const cust = customers.find((c) => c.id === val);
                              if (cust) {
                                updateStop({
                                  customerId: cust.id,
                                  destinationName: cust.businessName,
                                  address: [cust.address, cust.city, cust.state].filter(Boolean).join(', '),
                                  contactPerson: cust.contactPerson,
                                  phone: cust.phone,
                                  alternateAddressUsed: false,
                                });
                              }
                            }}
                            options={customerOptions}
                            allLabel="Select Customer"
                            searchPlaceholder="Search customer..."
                            ariaLabel={`Select customer for Stop ${idx + 1}`}
                          />
                        </div>
                      )}

                      {stopDraft.destinationType === 'Lead' && (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Select Lead *</label>
                          <SearchableSelect
                            fullWidth
                            value={stopDraft.leadId}
                            onChange={(val) => {
                              const lead = leads.find((l) => l.id === val);
                              if (lead) {
                                updateStop({
                                  leadId: lead.id,
                                  destinationName: lead.companyName || lead.leadName,
                                  contactPerson: lead.leadName,
                                  phone: lead.mobileNumber,
                                });
                              }
                            }}
                            options={leadOptions}
                            allLabel="Select Lead"
                            searchPlaceholder="Search lead..."
                            ariaLabel={`Select lead for Stop ${idx + 1}`}
                          />
                        </div>
                      )}

                      {(stopDraft.destinationType === 'Supplier' ||
                        stopDraft.destinationType === 'Other Business Location') && (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Destination Name *</label>
                          <input
                            type="text"
                            required
                            value={stopDraft.destinationName}
                            onChange={(e) => updateStop({ destinationName: e.target.value })}
                            placeholder="e.g. Sri Lakshmi Weaving Mill"
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                          />
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-semibold text-slate-700">Visit Address *</label>
                          {(stopDraft.destinationType === 'Customer' || stopDraft.destinationType === 'Lead') && (
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={stopDraft.alternateAddressUsed}
                                onChange={(e) => updateStop({ alternateAddressUsed: e.target.checked })}
                                className="rounded border-slate-300"
                              />
                              Use alternate visit address
                            </label>
                          )}
                        </div>
                        <input
                          type="text"
                          required
                          value={stopDraft.address}
                          readOnly={
                            (stopDraft.destinationType === 'Customer' && Boolean(stopDraft.customerId) && !stopDraft.alternateAddressUsed)
                          }
                          onChange={(e) => updateStop({ address: e.target.value })}
                          placeholder="e.g. Vemulawada, Telangana"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white read-only:bg-slate-50"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Contact Person</label>
                        <input
                          type="text"
                          value={stopDraft.contactPerson}
                          onChange={(e) => updateStop({ contactPerson: e.target.value })}
                          placeholder="Contact name"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                        <input
                          type="text"
                          value={stopDraft.phone}
                          onChange={(e) => updateStop({ phone: e.target.value })}
                          placeholder="+91..."
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Visit Purpose *</label>
                        <select
                          value={stopDraft.purposeCategory}
                          onChange={(e) => updateStop({ purposeCategory: e.target.value })}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white"
                        >
                          {VISIT_PURPOSE_OPTIONS.map((p) => (
                            <option key={p} value={p}>{p}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Planned Arrival *</label>
                        <input
                          type="time"
                          required
                          value={stopDraft.plannedArrivalTime}
                          onChange={(e) => updateStop({ plannedArrivalTime: e.target.value })}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Est. Duration (mins)</label>
                        <input
                          type="number"
                          min={5}
                          step={5}
                          value={stopDraft.estimatedMeetingMinutes}
                          onChange={(e) => updateStop({ estimatedMeetingMinutes: Number(e.target.value) })}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 tabular-nums"
                        />
                      </div>
                    </div>

                    {stopDraft.purposeCategory === 'Other' && (
                      <input
                        required
                        type="text"
                        value={stopDraft.customPurpose}
                        onChange={(e) => updateStop({ customPurpose: e.target.value })}
                        placeholder="Specify stop purpose..."
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Visit Instructions</label>
                        <input
                          type="text"
                          value={stopDraft.instructions}
                          onChange={(e) => updateStop({ instructions: e.target.value })}
                          placeholder="Samples, overdue invoice, quotation..."
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Stop Remarks</label>
                        <input
                          type="text"
                          value={stopDraft.remarks}
                          onChange={(e) => updateStop({ remarks: e.target.value })}
                          placeholder="Optional stop notes"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section C: Route Information Preview */}
          <div className="p-3.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-semibold text-indigo-950">3. Planned Route Preview</p>
              <span className="font-mono text-indigo-800">
                {newForm.stops.length} Stop(s) • Est. Meeting:{' '}
                {newForm.stops.reduce((sum, s) => sum + (s.estimatedMeetingMinutes || 0), 0)} mins
              </span>
            </div>
            <p className="text-slate-700 leading-relaxed">
              <span className="font-semibold">
                {newForm.startLocationName || 'Origin'} ({newForm.plannedDepartureTime})
              </span>
              {newForm.stops.map((s, i) => (
                <span key={s.id}>
                  {' → '}
                  <span className="font-medium">
                    Stop {i + 1}: {s.destinationName || 'Unselected'} ({s.plannedArrivalTime})
                  </span>
                </span>
              ))}
            </p>
            <p className="text-[11px] text-slate-500">
              Note: Road distance and traffic-adjusted travel ETAs require Maps Directions API integration.
            </p>
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">
              {editingVisit ? 'Save Journey Changes' : 'Schedule Field Journey'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* View Visit Details Drawer */}
      <Drawer
        open={Boolean(viewVisit)}
        onClose={() => setViewVisit(null)}
        title="Field Visit Details"
        subtitle={viewVisit ? `${viewVisit.customerName} • ${viewVisit.employeeName}` : undefined}
      >
        {viewVisit && (() => {
          const liveVisit = scopedVisits.find((v) => v.id === viewVisit.id) ?? viewVisit;
          const effStatus = getEffectiveStatus(liveVisit);
          const coords = getVisitCoordinates(liveVisit);
          const allowEdit = canEditVisit(liveVisit);
          return (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <StatusPill tone={statusPillTone(effStatus)}>{effStatus}</StatusPill>
                {liveVisit.locationStatus && (
                  <StatusPill tone={liveVisit.locationStatus === 'Verified' ? 'success' : 'warning'} hideIcon>
                    GPS: {liveVisit.locationStatus}
                  </StatusPill>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <p><strong>Customer / Lead:</strong> {liveVisit.customerName} ({liveVisit.entityType === 'lead' ? 'Lead' : 'Customer'})</p>
                {liveVisit.customerAddress && <p><strong>Address:</strong> {liveVisit.customerAddress}</p>}
                {liveVisit.customerPhone && (
                  <p className="flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-500" /> {liveVisit.customerPhone}
                  </p>
                )}
                <p><strong>Purpose:</strong> {liveVisit.purpose}</p>
                {liveVisit.instructions && <p><strong>Instructions:</strong> {liveVisit.instructions}</p>}
                <p><strong>Planned:</strong> {liveVisit.plannedDate} at {liveVisit.plannedTime}</p>
                {liveVisit.startLocationName && <p><strong>Origin:</strong> {liveVisit.startLocationName}</p>}
                {liveVisit.startedAt && (
                  <p>
                    <strong>Started / Departed:</strong> {liveVisit.startedAt}
                    {(liveVisit.startCoordinates ?? coords) ? (
                      <span className="font-mono text-slate-600 ml-1.5">
                        (Lat: {(liveVisit.startCoordinates ?? coords)!.lat.toFixed(5)}, Lng: {(liveVisit.startCoordinates ?? coords)!.lng.toFixed(5)})
                      </span>
                    ) : (
                      <span className="text-amber-700 ml-1.5">• GPS Unavailable</span>
                    )}
                  </p>
                )}
                {liveVisit.actualTime && (
                  <p>
                    <strong>Completed:</strong> {liveVisit.actualTime}
                    {coords ? (
                      <span className="font-mono text-slate-600 ml-1.5">
                        (Lat: {coords.lat.toFixed(5)}, Lng: {coords.lng.toFixed(5)})
                      </span>
                    ) : (
                      <span className="text-amber-700 ml-1.5">• GPS Unavailable</span>
                    )}
                  </p>
                )}
                {liveVisit.outcome && <p><strong>Outcome:</strong> {liveVisit.outcome}</p>}
                {liveVisit.remarks && <p><strong>Remarks:</strong> {liveVisit.remarks}</p>}
                {liveVisit.cancelReason && <p className="text-rose-700"><strong>Cancel Reason:</strong> {liveVisit.cancelReason}</p>}
                {liveVisit.nextFollowUpDate && <p><strong>Next Follow-Up:</strong> {liveVisit.nextFollowUpDate}</p>}
                {liveVisit.attachmentName && (
                  <p className="flex items-center gap-1">
                    <Paperclip className="w-3 h-3" /> {liveVisit.attachmentName}
                  </p>
                )}
                {coords && (
                  <a
                    href={getGoogleMapsPointUrl(coords)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-600 font-mono hover:underline pt-1"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Open in Google Maps ({coords.lat.toFixed(4)}, {coords.lng.toFixed(4)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {/* Multi-Stop Route, Efficiency & Live Leg Execution */}
              {((liveVisit.stops && liveVisit.stops.length > 0) ||
                (liveVisit.breaks && liveVisit.breaks.length > 0)) && (() => {
                const stops = liveVisit.stops ?? [];
                const breaks = liveVisit.breaks ?? [];
                const totalDistKm = stops.reduce((sum, s) => sum + (s.distanceKm ?? 0), 0);
                const totalTravelMins = stops.reduce((sum, s) => sum + (s.travelMinutes ?? 0), 0);
                const totalOnSiteMins = stops.reduce(
                  (sum, s) => sum + (s.meetingMinutes ?? s.onSiteMinutes ?? 0),
                  0
                );
                const totalBreakMins = breaks.reduce((sum, b) => sum + (b.durationMinutes ?? 0), 0);
                const activeBreak = breaks.find((b) => !b.endedAt);
                const hasActiveStop = stops.some(
                  (s) =>
                    s.status === 'Travel Started' ||
                    s.status === 'In Transit' ||
                    s.status === 'Arrived' ||
                    s.status === 'Meeting Started'
                );
                const resolvedStopsCount = stops.filter((s) => isStopResolved(s.status)).length;
                const allStopsResolved = stops.length > 0 && resolvedStopsCount === stops.length;
                const canExecuteJourney =
                  liveVisit.employeeId === user.id &&
                  (effStatus === 'Started' || effStatus === 'In Progress');

                return (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <p className="font-semibold text-slate-800">
                        Route Stops ({resolvedStopsCount}/{stops.length} Resolved)
                      </p>
                      <div className="flex items-center gap-2 flex-wrap">
                        {liveVisit.startLocationName && (
                          <span className="text-slate-500">From: {liveVisit.startLocationName}</span>
                        )}
                        {liveVisit.startGpsStatus && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <StatusPill
                              tone={
                                liveVisit.startGpsStatus === 'Verified'
                                  ? 'success'
                                  : liveVisit.startGpsStatus === 'Low Accuracy'
                                    ? 'warning'
                                    : 'danger'
                              }
                              hideIcon
                            >
                              Start GPS: {liveVisit.startGpsStatus}
                              {liveVisit.startGps?.accuracyMeters
                                ? ` (±${liveVisit.startGps.accuracyMeters}m)`
                                : ''}
                            </StatusPill>
                            {liveVisit.startGps?.capturedAddress && (
                              <span className="text-[11px] text-slate-600">
                                ({liveVisit.startGps.capturedAddress})
                              </span>
                            )}
                            {canExecuteJourney && liveVisit.startGpsStatus !== 'Verified' && (
                              <button
                                type="button"
                                disabled={savingGps}
                                onClick={() => handleRetryJourneyStartGps(liveVisit)}
                                className="text-[11px] font-medium text-indigo-600 hover:underline disabled:opacity-50"
                              >
                                Retry GPS
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Efficiency Summary Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Distance (Straight)</p>
                        <p className="font-mono font-semibold text-slate-800">{totalDistKm.toFixed(2)} km</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Net Travel Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalTravelMins}m</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Meeting Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalOnSiteMins}m</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Break Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalBreakMins}m</p>
                      </div>
                    </div>

                    {/* Optional Break Controls */}
                    {canExecuteJourney && (
                      <div className="p-2.5 rounded-lg border border-amber-200/80 bg-amber-50/60 flex items-center justify-between gap-2 flex-wrap">
                        {activeBreak ? (
                          <>
                            <div className="flex items-center gap-2 text-amber-900">
                              <Coffee className="w-4 h-4 text-amber-700" />
                              <span>
                                On <strong>{activeBreak.label}</strong> since{' '}
                                <span className="font-mono">{activeBreak.startedAt}</span>
                                {activeBreak.reason ? ` (${activeBreak.reason})` : ''}
                              </span>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={visitActionsGated || savingGps}
                              onClick={() => handleEndBreak(liveVisit)}
                            >
                              End Break
                            </Button>
                          </>
                        ) : (
                          !hasActiveStop && (
                            <>
                              <div className="flex items-center gap-2 flex-wrap flex-1">
                                <Coffee className="w-4 h-4 text-amber-700" />
                                <select
                                  value={breakLabel}
                                  onChange={(e) =>
                                    setBreakLabel(
                                      e.target.value as 'Lunch Break' | 'Tea / Short Break'
                                    )
                                  }
                                  className="h-8 px-2 rounded-lg border border-amber-200 bg-white text-xs text-slate-700"
                                >
                                  <option value="Lunch Break">Lunch Break</option>
                                  <option value="Tea / Short Break">Tea / Short Break</option>
                                </select>
                                <input
                                  type="text"
                                  value={breakReason}
                                  onChange={(e) => setBreakReason(e.target.value)}
                                  placeholder="Optional break remarks"
                                  className="h-8 px-2.5 rounded-lg border border-amber-200 bg-white text-xs text-slate-700 min-w-[160px]"
                                />
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={visitActionsGated || savingGps}
                                onClick={() => handleStartBreak(liveVisit)}
                              >
                                Start Break
                              </Button>
                            </>
                          )
                        )}
                      </div>
                    )}

                    {/* Stop List */}
                    <div className="space-y-2">
                      {stops.map((stop) => {
                        const stopTone =
                          stop.status === 'Meeting Completed' || stop.status === 'Completed'
                            ? 'success'
                            : stop.status === 'Arrived' || stop.status === 'Meeting Started'
                              ? 'info'
                              : stop.status === 'Travel Started' || stop.status === 'In Transit'
                                ? 'warning'
                                : stop.status === 'Skipped' ||
                                    stop.status === 'Unable to Complete' ||
                                    stop.status === 'Cancelled'
                                  ? 'danger'
                                  : 'neutral';
                        const stopLabel = stop.destinationName || stop.locationName;
                        const isPlanned = stop.status === 'Planned' || stop.status === 'Pending';
                        const isTraveling = stop.status === 'Travel Started' || stop.status === 'In Transit';
                        const isActiveExecution =
                          isTraveling || stop.status === 'Arrived' || stop.status === 'Meeting Started';
                        const isToggled = toggledStopIds.includes(stop.id);
                        const isStopExpanded = isActiveExecution ? !isToggled : isToggled;
                        const toggleStopExpand = () =>
                          setToggledStopIds((prev) =>
                            prev.includes(stop.id)
                              ? prev.filter((id) => id !== stop.id)
                              : [...prev, stop.id]
                          );
                        return (
                          <div
                            key={stop.id}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/70 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={toggleStopExpand}
                              aria-expanded={isStopExpanded}
                              className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors"
                            >
                              <div className="flex items-center gap-2 flex-wrap min-w-0">
                                <span className="font-mono font-semibold text-slate-500 shrink-0">
                                  #{stop.sequence}
                                </span>
                                <span className="font-semibold text-slate-900 truncate">
                                  {stopLabel}
                                </span>
                                {stop.destinationType && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-[10px] font-medium text-slate-700 shrink-0">
                                    {stop.destinationType}
                                  </span>
                                )}
                                <StatusPill tone={stopTone} hideIcon>
                                  {stop.status}
                                </StatusPill>
                              </div>
                              {isStopExpanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                            </button>
                            {isStopExpanded && (
                            <div className="px-3 pb-2.5 pt-1 border-t border-slate-200/70 flex items-start justify-between gap-2 flex-wrap">
                            <div className="space-y-1 flex-1 min-w-[220px]">
                              {(stop.address || stop.purpose) && (
                                <p className="text-[11px] text-slate-600">
                                  {stop.purpose ? <span className="font-medium text-slate-800">{stop.purpose}</span> : null}
                                  {stop.purpose && stop.address ? ' • ' : ''}
                                  {stop.address}
                                </p>
                              )}
                              {stop.instructions && (
                                <p className="text-[11px] text-slate-500 italic">
                                  Instructions: {stop.instructions}
                                </p>
                              )}
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                {stop.plannedArrivalTime && <span>Planned: {stop.plannedArrivalTime}</span>}
                                {stop.departedAt && <span>• Departed: {stop.departedAt}</span>}
                                {stop.arrivedAt && <span>• Arrived: {stop.arrivedAt}</span>}
                                {stop.meetingStartedAt && <span>• Meeting: {stop.meetingStartedAt}</span>}
                                {(stop.meetingEndedAt || stop.completedAt) && (
                                  <span>• Done: {stop.meetingEndedAt ?? stop.completedAt}</span>
                                )}
                                {stop.travelMinutes !== undefined && (
                                  <span>• Travel: {stop.travelMinutes}m</span>
                                )}
                                {(stop.meetingMinutes ?? stop.onSiteMinutes) !== undefined && (
                                  <span>• Meeting: {stop.meetingMinutes ?? stop.onSiteMinutes}m</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                {stop.departureGps ? (
                                  <span className="inline-flex items-center gap-1.5 flex-wrap">
                                    <a
                                      href={getGoogleMapsPointUrl(stop.departureGps)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-indigo-600 font-mono hover:underline"
                                    >
                                      Dep GPS: {stop.departureGps.lat.toFixed(5)}, {stop.departureGps.lng.toFixed(5)}
                                      {stop.departureGps.accuracyMeters ? ` (±${stop.departureGps.accuracyMeters}m)` : ''}
                                    </a>
                                    {stop.departureGps.capturedAddress && (
                                      <span className="text-slate-600">• {stop.departureGps.capturedAddress}</span>
                                    )}
                                  </span>
                                ) : stop.departureGpsStatus ? (
                                  <span className="text-rose-600">Dep: {stop.departureGpsStatus}</span>
                                ) : null}
                                {canExecuteJourney &&
                                  stop.departedAt &&
                                  stop.departureGpsStatus !== 'Verified' && (
                                    <button
                                      type="button"
                                      disabled={savingGps}
                                      onClick={() => handleRetryStopGps(liveVisit, stop.id, 'departure')}
                                      className="text-indigo-600 font-medium hover:underline disabled:opacity-50"
                                    >
                                      Retry Dep GPS
                                    </button>
                                  )}
                                {stop.arrivalGps ? (
                                  <span className="inline-flex items-center gap-1.5 flex-wrap">
                                    <a
                                      href={getGoogleMapsPointUrl(stop.arrivalGps)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-indigo-600 font-mono hover:underline"
                                    >
                                      Arr GPS: {stop.arrivalGps.lat.toFixed(5)}, {stop.arrivalGps.lng.toFixed(5)}
                                      {stop.arrivalGps.accuracyMeters ? ` (±${stop.arrivalGps.accuracyMeters}m)` : ''}
                                    </a>
                                    {stop.arrivalGps.capturedAddress && (
                                      <span className="text-slate-600">• {stop.arrivalGps.capturedAddress}</span>
                                    )}
                                  </span>
                                ) : stop.arrivalGpsStatus ? (
                                  <span className="text-rose-600">Arr: {stop.arrivalGpsStatus}</span>
                                ) : null}
                                {canExecuteJourney &&
                                  stop.arrivedAt &&
                                  stop.arrivalGpsStatus !== 'Verified' && (
                                    <button
                                      type="button"
                                      disabled={savingGps}
                                      onClick={() => handleRetryStopGps(liveVisit, stop.id, 'arrival')}
                                      className="text-indigo-600 font-medium hover:underline disabled:opacity-50"
                                    >
                                      Retry Arr GPS
                                    </button>
                                  )}
                              </div>
                              {(stop.outcome || stop.outcomeRemarks || stop.remarks || stop.exceptionReason) && (
                                <p
                                  className={`text-[11px] ${
                                    stop.exceptionReason ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {stop.outcome || stop.status}
                                  {stop.exceptionReason
                                    ? ` — ${stop.exceptionReason}`
                                    : stop.outcomeRemarks || stop.remarks
                                      ? ` — ${stop.outcomeRemarks ?? stop.remarks}`
                                      : ''}
                                </p>
                              )}
                            </div>
                            {canExecuteJourney && !activeBreak && !isStopResolved(stop.status) && (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isPlanned && !hasActiveStop && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={visitActionsGated || savingGps}
                                    onClick={() => handleStartStopTravel(liveVisit, stop.id)}
                                  >
                                    <Play className="w-3.5 h-3.5" /> Start Travel
                                  </Button>
                                )}
                                {isTraveling && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={visitActionsGated || savingGps}
                                    onClick={() => handleMarkStopArrived(liveVisit, stop.id)}
                                  >
                                    <MapPin className="w-3.5 h-3.5" /> Mark Arrived
                                  </Button>
                                )}
                                {stop.status === 'Arrived' && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={visitActionsGated || savingGps}
                                    onClick={() => handleStartStopMeeting(liveVisit, stop.id)}
                                  >
                                    <Play className="w-3.5 h-3.5" /> Start Meeting
                                  </Button>
                                )}
                                {stop.status === 'Meeting Started' && (
                                  <Button
                                    size="sm"
                                    disabled={visitActionsGated || savingGps}
                                    onClick={() => openCompleteStopModal(liveVisit, stop)}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Complete Meeting
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={visitActionsGated || savingGps}
                                  onClick={() => {
                                    setExceptionStopTarget({ visit: liveVisit, stop });
                                    setExceptionStopStatus('Unable to Complete');
                                    setExceptionStopReason('');
                                  }}
                                >
                                  Skip / Issue
                                </Button>
                              </div>
                            )}
                            </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Explicit Complete Journey Action once all stops are resolved */}
                    {canExecuteJourney && allStopsResolved && !activeBreak && (
                      <div className="pt-1 flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
                        <span className="text-emerald-800 font-medium">
                          All stops are resolved. Complete the journey to finalize end GPS and daily summary.
                        </span>
                        <Button
                          size="sm"
                          disabled={visitActionsGated || savingGps}
                          onClick={() => handleCompleteJourney(liveVisit)}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Complete Journey
                        </Button>
                      </div>
                    )}

                    {/* Recorded Breaks */}
                    {breaks.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <p className="text-[11px] font-semibold text-slate-600">Breaks</p>
                        {breaks.map((b) => (
                          <div
                            key={b.id}
                            className="text-[11px] text-slate-600 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70"
                          >
                            <span>
                              {b.label}
                              {b.reason ? ` — ${b.reason}` : ''}
                            </span>
                            <span className="font-mono">
                              {b.startedAt} – {b.endedAt ?? 'Active'}
                              {b.durationMinutes !== undefined ? ` (${b.durationMinutes}m)` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Visit Execution & Schedule Actions */}
              <div className="flex items-center gap-2 flex-wrap">
                {liveVisit.employeeId === user.id && effStatus === 'Planned' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={visitActionsGated || savingGps}
                    title={visitActionsGated ? 'Check in for today to start field visits' : undefined}
                    onClick={() => handleStartVisit(liveVisit)}
                  >
                    <Play className="w-3.5 h-3.5" />{' '}
                    {liveVisit.stops && liveVisit.stops.length > 0 ? 'Start Journey' : 'Start Visit'}
                  </Button>
                )}
                {liveVisit.employeeId === user.id &&
                  (!liveVisit.stops || liveVisit.stops.length === 0) &&
                  (effStatus === 'Planned' || effStatus === 'In Progress') && (
                    <Button
                      size="sm"
                      disabled={visitActionsGated}
                      title={visitActionsGated ? 'Check in for today to complete field visits' : undefined}
                      onClick={() => {
                        const target = liveVisit;
                        setViewVisit(null);
                        setSelectedVisit(target);
                        setRemarksInput(target.remarks);
                        setFollowUpRequired(false);
                        setNextFollowUpDate(CRM_TODAY_DATE);
                        setAttachmentName('');
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete
                    </Button>
                  )}
                {allowEdit && (effStatus === 'Planned' || effStatus === 'Missed') && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = viewVisit;
                        setViewVisit(null);
                        openPlanDrawer(target);
                      }}
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Visit
                    </Button>
                    {canReassignVisit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const target = viewVisit;
                          setViewVisit(null);
                          setReassignTarget(target);
                          setReassignEmpId(target.employeeId);
                          setReassignNote('');
                        }}
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Reassign
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = viewVisit;
                        setViewVisit(null);
                        setRescheduleTarget(target);
                        setRescheduleDate(target.plannedDate);
                        setRescheduleTime(target.plannedTime);
                        setRescheduleRemarks(target.remarks);
                      }}
                    >
                      <CalendarClock className="w-3.5 h-3.5" /> Reschedule
                    </Button>
                  </>
                )}
                {allowEdit &&
                  (effStatus === 'Planned' || effStatus === 'In Progress' || effStatus === 'Missed') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const target = viewVisit;
                        setViewVisit(null);
                        setCancelTarget(target);
                        setCancelReason('');
                      }}
                    >
                      <XCircle className="w-3.5 h-3.5 text-rose-600" /> Cancel
                    </Button>
                  )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setViewVisit(null);
                    navigate('/quotations');
                  }}
                >
                  <FileText className="w-3.5 h-3.5" /> Create Quotation
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setViewVisit(null);
                    navigate('/sales-orders');
                  }}
                >
                  <ShoppingCart className="w-3.5 h-3.5" /> Create Sales Order
                </Button>
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Complete Visit Drawer */}
      <Drawer
        open={Boolean(selectedVisit)}
        onClose={() => setSelectedVisit(null)}
        title="Complete Field Visit"
        subtitle={selectedVisit?.customerName}
      >
        <form onSubmit={handleCompleteVisit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Visit Outcome *</label>
            <select value={outcomeInput} onChange={(e) => setOutcomeInput(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
              <option value="Order Discussed">Order Discussed</option>
              <option value="Product Demo">Product Demo</option>
              <option value="Payment Follow-up">Payment Follow-up</option>
              <option value="Issue Resolved">Issue Resolved</option>
              <option value="Rescheduled">Rescheduled</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Outcome Remarks *</label>
            <textarea
              rows={3}
              required
              value={remarksInput}
              onChange={(e) => setRemarksInput(e.target.value)}
              placeholder="Summarize key discussion points and next steps..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={followUpRequired}
                onChange={(e) => setFollowUpRequired(e.target.checked)}
                className="rounded border-slate-300"
              />
              Create Follow-Up Task & Calendar Reminder
            </label>
            {followUpRequired && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Next Follow-Up Date *</label>
                <input
                  type="date"
                  required
                  value={nextFollowUpDate}
                  onChange={(e) => setNextFollowUpDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Optional Photo / Attachment</label>
            <input
              type="file"
              accept="image/*,.pdf"
              onChange={(e) => setAttachmentName(e.target.files?.[0]?.name ?? '')}
              className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:text-xs file:font-semibold"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={savingGps}>
              {savingGps ? 'Capturing GPS...' : 'Mark Visit Completed'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Reassign Visit Drawer */}
      <Drawer
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        title="Reassign Field Visit"
        subtitle={reassignTarget?.customerName}
      >
        <form onSubmit={handleReassignVisit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">New Representative *</label>
            <SearchableSelect
              fullWidth
              value={reassignEmpId}
              onChange={(val) => setReassignEmpId(val === 'all' ? (reassignTarget?.employeeId ?? '') : val)}
              options={assignableRepOptions}
              allLabel="Select Representative"
              searchPlaceholder="Search employee name or role..."
              ariaLabel="Select new representative"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reassignment Note</label>
            <textarea
              rows={2}
              value={reassignNote}
              onChange={(e) => setReassignNote(e.target.value)}
              placeholder="Optional reason for reassignment..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Confirm Reassignment</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Reschedule Visit Drawer */}
      <Drawer
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Reschedule Field Visit"
        subtitle={rescheduleTarget?.customerName}
      >
        <form onSubmit={handleRescheduleVisit} className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">New Date *</label>
              <input
                type="date"
                required
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">New Time *</label>
              <input
                type="time"
                required
                value={rescheduleTime}
                onChange={(e) => setRescheduleTime(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reschedule Note</label>
            <textarea
              rows={2}
              value={rescheduleRemarks}
              onChange={(e) => setRescheduleRemarks(e.target.value)}
              placeholder="Reason or updated agenda..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save New Schedule</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Cancel Visit Drawer */}
      <Drawer
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel Field Visit"
        subtitle={cancelTarget?.customerName}
      >
        <form onSubmit={handleCancelVisit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Cancellation Reason *</label>
            <textarea
              rows={3}
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Client unavailable, meeting moved to next week..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" variant="danger">Confirm Cancel Visit</Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Complete Stop Meeting Drawer */}
      <Drawer
        open={Boolean(completingStop)}
        onClose={() => setCompletingStop(null)}
        title={`Complete Meeting #${completingStop?.stop.sequence ?? ''} — ${completingStop?.stop.destinationName || completingStop?.stop.locationName || ''}`}
        subtitle={completingStop?.stop.purpose || completingStop?.visit.customerName}
      >
        <form onSubmit={handleConfirmCompleteStop} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Meeting Outcome *</label>
            <select
              value={stopOutcome}
              onChange={(e) => setStopOutcome(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {MEETING_OUTCOME_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Discussion &amp; Remarks *
            </label>
            <textarea
              rows={3}
              required
              value={stopRemarks}
              onChange={(e) => setStopRemarks(e.target.value)}
              placeholder="Enter meeting discussion, order/payment notes, or next steps..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={stopFollowUpRequired || stopOutcome === 'Follow-up Required'}
                onChange={(e) => setStopFollowUpRequired(e.target.checked)}
                className="rounded border-slate-300"
              />
              Schedule next follow-up in Calendar
            </label>
            {(stopFollowUpRequired || stopOutcome === 'Follow-up Required') && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Next Follow-up Date
                </label>
                <input
                  type="date"
                  value={stopNextFollowUpDate}
                  onChange={(e) => setStopNextFollowUpDate(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>
            )}
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={savingGps}>
              Save &amp; Complete Meeting
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Stop Exception Drawer */}
      <Drawer
        open={Boolean(exceptionStopTarget)}
        onClose={() => setExceptionStopTarget(null)}
        title={`Stop Exception #${exceptionStopTarget?.stop.sequence ?? ''} — ${exceptionStopTarget?.stop.destinationName || exceptionStopTarget?.stop.locationName || ''}`}
        subtitle="Record reason for skipping or being unable to complete this stop"
      >
        <form onSubmit={handleConfirmStopException} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Exception Type *</label>
            <select
              value={exceptionStopStatus}
              onChange={(e) =>
                setExceptionStopStatus(e.target.value as 'Skipped' | 'Unable to Complete')
              }
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Unable to Complete">Unable to Complete</option>
              <option value="Skipped">Skipped</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reason / Remarks *</label>
            <textarea
              rows={3}
              required
              value={exceptionStopReason}
              onChange={(e) => setExceptionStopReason(e.target.value)}
              placeholder="Explain why this stop could not be completed..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save Exception</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
