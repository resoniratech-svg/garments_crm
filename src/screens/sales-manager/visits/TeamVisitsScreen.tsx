import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  History,
  Lock,
  LogIn,
  Map,
  MapPin,
  Paperclip,
  Phone,
  Play,
  Plus,
  Search,
  ShoppingCart,
  UserCheck,
  XCircle,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import {
  buildPlannedVisitStops,
  MultiStopRouteFields,
  StopInputItem,
} from '@/components/visits/MultiStopRouteFields';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import {
  captureAttendanceGps,
  captureDeviceGps,
  getGoogleMapsPointUrl,
  getGoogleMapsRouteUrl,
  openExternalUrl,
} from '@/services/gps';
import { filterByDataScope, isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { TaskActionActor, useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { FieldVisitRecord } from '@/types/erp';
import { getCurrentTimeHHMM, getTodayIsoDate } from '@/utils/date';
import { formatCapturedTimeInTimeZone, resolveSafeTimeZone } from '@/utils/attendance';
import {
  buildVisitCsvContent,
  computeDailyJourneySummary,
  computeVisitKpis,
  filterActiveSameTenantEmployees,
  findActiveTravelForEmployee,
  findActiveVisitForEmployee,
  formatDialableVisitPhone,
  formatDurationBetweenTimestamps,
  formatDurationFromSeconds,
  formatDurationLabel,
  formatStraightLineDistanceKm,
  formatTimestampTime12Hour,
  formatVisitAuditTimestamp,
  getEffectiveVisitStatus,
  getLocationVerificationLabel,
  getVisitEntityAccess,
  isFieldStaffCheckInRole,
  isValidIsoDate,
  isValidVisitTime,
  SALES_ELIGIBLE_ROLES,
  VISIT_OUTCOME_OPTIONS,
  VISIT_PURPOSE_OPTIONS,
} from '@/utils/visits';

const STATUS_FILTERS = ['All', 'Planned', 'In Progress', 'Completed', 'Missed', 'Cancelled'] as const;

interface TeamVisitsScreenProps {
  showBack?: boolean;
  initialVisitId?: string;
}

/**
 * Dedicated Sales Manager Team Visits screen (independent of Sales Executive VisitsScreen).
 * Operates strictly within the manager's authorized team scope (direct_reports / branch / company).
 */
export const TeamVisitsScreen: React.FC<TeamVisitsScreenProps> = ({
  showBack = true,
  initialVisitId,
}) => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, can, hasCapability, accent, accentSoft } =
    usePermissions();
  const canCreate = can('visits', 'create');
  const canEdit = can('visits', 'edit');
  const canCreateQuote = can('quotations', 'create');
  const canCreateOrder = can('sales_orders', 'create');
  const visitScope = scopeOf('visits');
  const isOwnView = visitScope === 'own';

  const showManagerTerritoryView =
    hasCapability('viewAttendanceVisits') ||
    hasCapability('monitorActivity') ||
    (visitScope !== null && visitScope !== 'own');

  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const allVisits = useCrmStore((s) => s.visits);
  const allTravelSegments = useCrmStore((s) => s.travelSegments);
  const allAttendance = useCrmStore((s) => s.attendance);
  const allCustomers = useCrmStore((s) => s.customers);
  const allLeads = useCrmStore((s) => s.leads);
  const upsertVisit = useCrmStore((s) => s.upsertVisit);
  const startVisit = useCrmStore((s) => s.startVisit);
  const completeVisit = useCrmStore((s) => s.completeVisit);
  const cancelTravel = useCrmStore((s) => s.cancelTravel);
  const startVisitStopTravel = useCrmStore((s) => s.startVisitStopTravel);
  const markVisitStopArrived = useCrmStore((s) => s.markVisitStopArrived);
  const completeVisitStop = useCrmStore((s) => s.completeVisitStop);
  const startVisitBreak = useCrmStore((s) => s.startVisitBreak);
  const endVisitBreak = useCrmStore((s) => s.endVisitBreak);
  const reassignVisit = useCrmStore((s) => s.reassignVisit);
  const rescheduleVisit = useCrmStore((s) => s.rescheduleVisit);
  const cancelVisit = useCrmStore((s) => s.cancelVisit);

  const today = useMemo(() => getTodayIsoDate(tenant?.timezone), [tenant?.timezone]);

  // Shift Check-In Gate for mandatory field-sales roles (SE, SM, FSM)
  const requiresCheckIn = isFieldStaffCheckInRole(user?.roleCategory);
  const todayMyAttendance = useMemo(
    () => (user ? allAttendance.find((a) => a.employeeId === user.id && a.date === today) : undefined),
    [allAttendance, user, today]
  );
  const visitActionsGated =
    requiresCheckIn && (!todayMyAttendance || Boolean(todayMyAttendance.checkOutTime));

  const customers = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );
  const scopedAllLeads = useMemo(
    () => filterByDataScope(allLeads, user, scopeOf('leads'), directReportIds),
    [allLeads, user, scopeOf, directReportIds]
  );
  // Exclude Converted and Lost leads (matches Web)
  const eligibleLeads = useMemo(
    () => scopedAllLeads.filter((l) => l.status !== 'Converted' && l.status !== 'Lost'),
    [scopedAllLeads]
  );
  const allowedCustomerIds = useMemo(
    () => new Set(customers.map((c) => c.id)),
    [customers]
  );
  const allowedLeadIds = useMemo(
    () => new Set(scopedAllLeads.map((l) => l.id)),
    [scopedAllLeads]
  );

  // Strictly active same-tenant & permitted employees
  const assignableEmployees = useMemo(() => {
    if (!user) return [];
    const activeSameTenant = filterActiveSameTenantEmployees(employees, tenant?.id);
    const activeSales = activeSameTenant.filter(
      (e) => SALES_ELIGIBLE_ROLES.includes(e.roleCategory) || e.id === user.id
    );
    if (user.roleCategory === 'company_super_admin' || visitScope === 'company') {
      return activeSales;
    }
    if (visitScope === 'direct_reports') {
      return activeSales.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    if (visitScope === 'branch' && user.branchId) {
      return activeSales.filter((e) => e.id === user.id || e.branchId === user.branchId);
    }
    return activeSales.filter((e) => e.id === user.id);
  }, [employees, tenant?.id, user, visitScope, directReportIds]);

  const activeEmployeeIds = useMemo(
    () => assignableEmployees.map((e) => e.id),
    [assignableEmployees]
  );

  const actor: TaskActionActor = useMemo(
    () => ({
      user,
      directReportIds,
      tenant,
      activeEmployeeIds,
    }),
    [user, directReportIds, tenant, activeEmployeeIds]
  );

  // Filters
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('All');
  const [branchFilter, setBranchFilter] = useState('All');
  const [empPickerOpen, setEmpPickerOpen] = useState(false);
  const [empFilterSearch, setEmpFilterSearch] = useState('');
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [cancelTravelId, setCancelTravelId] = useState<string | null>(null);
  const [cancelTravelReason, setCancelTravelReason] = useState('');
  const [cancelTravelError, setCancelTravelError] = useState('');
  const [travelDetailsExpanded, setTravelDetailsExpanded] = useState(false);
  const [stayDetailsExpanded, setStayDetailsExpanded] = useState(false);
  const [stopBusyId, setStopBusyId] = useState<string | null>(null);
  const [breakBusy, setBreakBusy] = useState(false);
  const [selectedBreakLabel, setSelectedBreakLabel] = useState<'Lunch Break' | 'Tea / Short Break'>('Lunch Break');
  const [completingStop, setCompletingStop] = useState<{
    visitId: string;
    customerName: string;
    stopId: string;
    sequence: number;
    locationName: string;
  } | null>(null);
  const [stopOutcome, setStopOutcome] = useState<string>('Task Completed');
  const [stopRemarks, setStopRemarks] = useState('');
  const [stopCompleteError, setStopCompleteError] = useState('');

  // Reset local UI state when the active tenant switches
  const prevTenantIdRef = useRef<string | null>(tenant?.id ?? null);
  useEffect(() => {
    const nextTid = tenant?.id ?? null;
    if (prevTenantIdRef.current !== null && prevTenantIdRef.current !== nextTid) {
      setQuery('');
      setStatusFilter('All');
      setDateFrom('');
      setDateTo('');
      setEmployeeFilter('All');
      setBranchFilter('All');
      setTravelDetailsExpanded(false);
      setStayDetailsExpanded(false);
      setViewVisitId(null);
      setHistoryVisitId(null);
      setCompleteVisitId(null);
      setEditorOpen(false);
      setEditingVisit(null);
      setReassignVisitId(null);
      setReschedVisitId(null);
      setCancelVisitId(null);
      setCancelTravelId(null);
      setCancelTravelReason('');
      setCancelTravelError('');
      setCompletingStop(null);
      setStopOutcome('Task Completed');
      setStopRemarks('');
      setStopCompleteError('');
    }
    prevTenantIdRef.current = nextTid;
  }, [tenant?.id]);

  const hasDateRangeError = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  // Derive Missed status dynamically
  const scoped = useMemo(
    () =>
      filterByDataScope(allVisits, user, visitScope, directReportIds).map((v) => ({
        ...v,
        status: getEffectiveVisitStatus(v, today),
      })),
    [allVisits, user, visitScope, directReportIds, today]
  );

  const employeeFilterOptions = useMemo(() => {
    const q = empFilterSearch.trim().toLowerCase();
    return assignableEmployees.filter(
      (e) =>
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.roleLabel.toLowerCase().includes(q)
    );
  }, [assignableEmployees, empFilterSearch]);

  const filtered = useMemo(() => {
    if (hasDateRangeError) return [];
    const q = query.trim().toLowerCase();
    return scoped.filter((v) => {
      if (statusFilter !== 'All' && v.status !== statusFilter) return false;
      if (dateFrom && v.plannedDate < dateFrom) return false;
      if (dateTo && v.plannedDate > dateTo) return false;
      if (employeeFilter !== 'All' && v.employeeId !== employeeFilter) return false;
      if (branchFilter !== 'All' && v.branchId !== branchFilter) return false;
      if (!q) return true;
      return (
        v.customerName.toLowerCase().includes(q) ||
        v.purpose.toLowerCase().includes(q) ||
        v.employeeName.toLowerCase().includes(q) ||
        v.mapZone.label.toLowerCase().includes(q)
      );
    });
  }, [scoped, query, statusFilter, dateFrom, dateTo, employeeFilter, branchFilter, hasDateRangeError]);

  const kpis = useMemo(() => computeVisitKpis(filtered, today), [filtered, today]);

  const hasActiveFilters = Boolean(
    query.trim() ||
      statusFilter !== 'All' ||
      dateFrom ||
      dateTo ||
      employeeFilter !== 'All' ||
      branchFilter !== 'All'
  );

  const resetAllFilters = () => {
    setQuery('');
    setStatusFilter('All');
    setDateFrom('');
    setDateTo('');
    setEmployeeFilter('All');
    setBranchFilter('All');
  };

  // Sheets & action state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewVisitId, setViewVisitId] = useState<string | null>(null);
  const [handledInitialVisitId, setHandledInitialVisitId] = useState<string | null>(null);
  const [historyVisitId, setHistoryVisitId] = useState<string | null>(null);

  // Complete Visit sheet state
  const [completeVisitId, setCompleteVisitId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string>(VISIT_OUTCOME_OPTIONS[0]);
  const [remarks, setRemarks] = useState('');
  const [completeError, setCompleteError] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [nextFollowUpDate, setNextFollowUpDate] = useState(today);
  const [attachmentName, setAttachmentName] = useState('');

  // Create / Edit Visit sheet state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingVisit, setEditingVisit] = useState<FieldVisitRecord | null>(null);
  const [entityType, setEntityType] = useState<'customer' | 'lead'>('customer');
  const [targetId, setTargetId] = useState('');
  const [targetSearch, setTargetSearch] = useState('');
  const [purpose, setPurpose] = useState<string>(VISIT_PURPOSE_OPTIONS[0]);
  const [customPurpose, setCustomPurpose] = useState('');
  const [instructions, setInstructions] = useState('');
  const [plannedDate, setPlannedDate] = useState(today);
  const [plannedTime, setPlannedTime] = useState('14:30');
  const [plannedTimeError, setPlannedTimeError] = useState('');
  const [formRemarks, setFormRemarks] = useState('');
  const [startLocationName, setStartLocationName] = useState('');
  const [stopInputs, setStopInputs] = useState<StopInputItem[]>([]);
  const [assigneeId, setAssigneeId] = useState(user?.id ?? '');
  const [savingGps, setSavingGps] = useState(false);

  // Reassign sheet state
  const [reassignVisitId, setReassignVisitId] = useState<string | null>(null);
  const [reassignEmpId, setReassignEmpId] = useState('');
  const [reassignNote, setReassignNote] = useState('');

  // Reschedule sheet state
  const [reschedVisitId, setReschedVisitId] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState(today);
  const [reschedTime, setReschedTime] = useState('15:00');
  const [reschedReason, setReschedReason] = useState('');
  const [reschedError, setReschedError] = useState('');

  // Cancel sheet state
  const [cancelVisitId, setCancelVisitId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');

  // Safe scoped lookups (unauthorized or stale IDs never leak)
  const liveViewVisit = useMemo(
    () => (viewVisitId ? scoped.find((v) => v.id === viewVisitId) ?? null : null),
    [viewVisitId, scoped]
  );
  const liveHistoryVisit = useMemo(
    () => (historyVisitId ? scoped.find((v) => v.id === historyVisitId) ?? null : null),
    [historyVisitId, scoped]
  );
  const liveCompleteVisit = useMemo(
    () => (completeVisitId ? scoped.find((v) => v.id === completeVisitId) ?? null : null),
    [completeVisitId, scoped]
  );
  const liveReassignVisit = useMemo(
    () => (reassignVisitId ? scoped.find((v) => v.id === reassignVisitId) ?? null : null),
    [reassignVisitId, scoped]
  );
  const liveReschedVisit = useMemo(
    () => (reschedVisitId ? scoped.find((v) => v.id === reschedVisitId) ?? null : null),
    [reschedVisitId, scoped]
  );
  const liveCancelVisit = useMemo(
    () => (cancelVisitId ? scoped.find((v) => v.id === cancelVisitId) ?? null : null),
    [cancelVisitId, scoped]
  );

  // Deep-link ?visitId=... safely restricted to scoped records
  useEffect(() => {
    if (!initialVisitId || initialVisitId === handledInitialVisitId || scoped.length === 0) return;
    const match = scoped.find((v) => v.id === initialVisitId);
    setHandledInitialVisitId(initialVisitId);
    if (match) {
      setViewVisitId(match.id);
    } else {
      addToast({ title: 'Visit not accessible', description: 'Record not found in your scope.', tone: 'warning' });
    }
  }, [initialVisitId, handledInitialVisitId, scoped, addToast]);

  const canEditVisitRecord = (v: FieldVisitRecord): boolean =>
    Boolean(user && canEdit && isRecordInScope(v, user, visitScope, directReportIds) && (v.employeeId === user.id || !isOwnView));

  const canReassignRole = canEdit && showManagerTerritoryView && assignableEmployees.length > 1;

  const filteredCustomers = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        (c.city ?? '').toLowerCase().includes(q) ||
        (c.contactPerson ?? '').toLowerCase().includes(q)
    );
  }, [customers, targetSearch]);

  const filteredLeads = useMemo(() => {
    const q = targetSearch.trim().toLowerCase();
    if (!q) return eligibleLeads;
    return eligibleLeads.filter(
      (l) =>
        l.leadName.toLowerCase().includes(q) ||
        (l.companyName ?? '').toLowerCase().includes(q) ||
        (l.mobileNumber ?? '').toLowerCase().includes(q)
    );
  }, [eligibleLeads, targetSearch]);

  const selectedCustomerObj =
    entityType === 'customer' ? customers.find((c) => c.id === targetId) : undefined;
  const selectedLeadObj =
    entityType === 'lead' ? eligibleLeads.find((l) => l.id === targetId) : undefined;

  const selectedEmpFilterLabel =
    employeeFilter === 'All'
      ? 'All Employees'
      : assignableEmployees.find((e) => e.id === employeeFilter)?.name ?? 'Employee';

  const selectedBranchFilterLabel =
    branchFilter === 'All'
      ? 'All Branches'
      : tenant?.branches.find((b) => b.id === branchFilter)?.name ?? 'Branch';

  const openCreate = () => {
    if (visitActionsGated) {
      addToast({ title: 'Check-In Required', description: 'Check in for today before planning a visit.', tone: 'warning' });
      return;
    }
    setEditingVisit(null);
    setEntityType('customer');
    setTargetId(customers[0]?.id ?? '');
    setTargetSearch('');
    setPurpose(VISIT_PURPOSE_OPTIONS[0]);
    setCustomPurpose('');
    setInstructions('');
    setPlannedDate(today);
    setPlannedTime('14:30');
    setPlannedTimeError('');
    setFormRemarks('');
    setStartLocationName('');
    setStopInputs([]);
    const defaultRep = showManagerTerritoryView
      ? assignableEmployees.find((e) => e.roleCategory === 'field_sales_executive') ?? assignableEmployees[0] ?? user
      : user;
    setAssigneeId(defaultRep?.id ?? '');
    setEditorOpen(true);
  };

  const openEdit = (v: FieldVisitRecord) => {
    if (!canEditVisitRecord(v)) {
      addToast({ title: 'Permission denied', tone: 'error' });
      return;
    }
    // Always look up from raw allVisits so we spread untouched original properties
    const raw = allVisits.find((item) => item.id === v.id) ?? v;
    setEditingVisit(raw);
    const kind = raw.entityType ?? (raw.leadId ? 'lead' : 'customer');
    setEntityType(kind);
    setTargetId(kind === 'lead' ? (raw.leadId ?? '') : (raw.customerId ?? ''));
    setTargetSearch('');
    const isPreset = (VISIT_PURPOSE_OPTIONS as readonly string[]).includes(raw.purpose);
    setPurpose(isPreset ? raw.purpose : 'Other');
    setCustomPurpose(isPreset ? '' : raw.purpose);
    setInstructions(raw.instructions ?? '');
    setPlannedDate(raw.plannedDate);
    setPlannedTime(raw.plannedTime);
    setPlannedTimeError('');
    setFormRemarks(raw.remarks ?? '');
    setStartLocationName(raw.startLocationName ?? '');
    setStopInputs(
      (raw.stops ?? []).map((s) => ({
        locationName: s.locationName,
        taskTitle: s.taskTitle ?? '',
      }))
    );
    setAssigneeId(raw.employeeId);
    setEditorOpen(true);
  };

  const handleSaveVisit = async () => {
    if (!user || !tenant || savingGps) return;
    const finalPurpose = purpose === 'Other' ? customPurpose.trim() : purpose.trim();
    if (!finalPurpose) {
      addToast({ title: 'Visit purpose is required', tone: 'warning' });
      return;
    }
    if (!isValidIsoDate(plannedDate)) {
      addToast({ title: 'Select a valid visit date', tone: 'warning' });
      return;
    }
    if (!isValidVisitTime(plannedTime)) {
      setPlannedTimeError('Enter valid 24-hour time (HH:MM, e.g. 09:30 or 14:30).');
      return;
    }
    setPlannedTimeError('');
    if (!editingVisit && visitActionsGated) {
      addToast({ title: 'Check-In Required', tone: 'warning' });
      return;
    }

    const emp = assignableEmployees.find((e) => e.id === assigneeId);
    if (!editingVisit && !emp) {
      addToast({ title: 'Select an active employee within your scope', tone: 'warning' });
      return;
    }
    const resolvedEmp = emp ?? {
      id: editingVisit?.employeeId ?? user.id,
      name: editingVisit?.employeeName ?? user.name,
      branchId: editingVisit?.branchId ?? user.branchId,
    };

    const isLead = entityType === 'lead';
    const cust = !isLead ? customers.find((c) => c.id === targetId) : undefined;
    const lead = isLead ? eligibleLeads.find((l) => l.id === targetId) : undefined;
    const auditAt = formatVisitAuditTimestamp(today, getCurrentTimeHHMM());

    const cleanedStops = buildPlannedVisitStops(stopInputs);
    const cleanedOrigin = startLocationName.trim() || undefined;

    if (editingVisit) {
      setSavingGps(true);
      try {
        const targetName = isLead
          ? lead?.companyName || lead?.leadName || editingVisit.customerName
          : cust?.businessName ?? editingVisit.customerName;

        // Spread editingVisit first so NO existing property is ever dropped!
        const updated: FieldVisitRecord = {
          ...editingVisit,
          entityType: isLead ? 'lead' : 'customer',
          customerId: isLead ? '' : (cust?.id ?? editingVisit.customerId),
          leadId: isLead ? (lead?.id ?? editingVisit.leadId) : undefined,
          customerName: targetName,
          customerAddress: cust
            ? [cust.address, cust.city].filter(Boolean).join(', ')
            : editingVisit.customerAddress,
          customerPhone: cust?.phone ?? lead?.mobileNumber ?? editingVisit.customerPhone,
          employeeId: resolvedEmp.id,
          employeeName: resolvedEmp.name,
          branchId:
            cust?.branchId ??
            lead?.branchId ??
            resolvedEmp.branchId ??
            editingVisit.branchId ??
            tenant.branches[0]?.id ??
            '',
          purpose: finalPurpose,
          instructions: instructions.trim() || undefined,
          plannedDate: plannedDate.trim(),
          plannedTime: plannedTime.trim(),
          startLocationName: cleanedOrigin,
          stops: cleanedStops.length > 0 ? cleanedStops : undefined,
          remarks: formRemarks.trim(),
          status: editingVisit.status === 'Missed' ? 'Planned' : editingVisit.status,
          auditHistory: [
            ...(editingVisit.auditHistory ?? []),
            {
              at: auditAt,
              by: user.name,
              action: 'Edited',
              details: `${finalPurpose} • ${plannedDate.trim()} ${plannedTime.trim()}`,
            },
          ],
        };

        const res = upsertVisit(updated, false, actor);
        if (!res.ok) {
          addToast({ title: res.error ?? 'Could not update visit', tone: 'error' });
          return;
        }
        setEditorOpen(false);
        setEditingVisit(null);
        addToast({ title: 'Visit updated', description: targetName, tone: 'success' });
        return;
      } finally {
        setSavingGps(false);
      }
    }

    setSavingGps(true);
    try {
      const gps = await captureDeviceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      if (!gps.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: 'Visit scheduled without live GPS coordinates.',
          tone: 'warning',
        });
      }
      const targetName = isLead
        ? lead?.companyName || lead?.leadName || 'Prospect Lead'
        : cust?.businessName ?? 'Prospect Site';
      const zoneX = 25 + ((allVisits.length * 19) % 55);
      const zoneY = 25 + ((allVisits.length * 23) % 55);

      const newVisit: FieldVisitRecord = {
        id: `${tenant.id}-vis-${Date.now().toString(36)}`,
        entityType: isLead ? 'lead' : 'customer',
        customerId: isLead ? '' : (cust?.id ?? ''),
        leadId: isLead ? lead?.id : undefined,
        customerName: targetName,
        customerAddress: cust ? [cust.address, cust.city].filter(Boolean).join(', ') : undefined,
        customerPhone: cust?.phone ?? lead?.mobileNumber,
        employeeId: resolvedEmp.id,
        employeeName: resolvedEmp.name,
        branchId:
          cust?.branchId ??
          lead?.branchId ??
          resolvedEmp.branchId ??
          tenant.branches[0]?.id ??
          '',
        purpose: finalPurpose,
        instructions: instructions.trim() || undefined,
        plannedDate: plannedDate.trim(),
        plannedTime: plannedTime.trim(),
        startLocationName: cleanedOrigin,
        stops: cleanedStops.length > 0 ? cleanedStops : undefined,
        remarks: formRemarks.trim(),
        status: 'Planned',
        mapZone: {
          x: zoneX,
          y: zoneY,
          label: cust?.city ?? 'Territory Zone',
        },
        coordinates: gps.coordinates,
        locationStatus: locStatus,
        auditHistory: [
          {
            at: auditAt,
            by: user.name,
            action: 'Scheduled',
            details: `Assigned to ${resolvedEmp.name} for ${plannedDate.trim()} ${plannedTime.trim()}`,
          },
        ],
      };

      const res = upsertVisit(newVisit, true, actor);
      if (!res.ok) {
        addToast({ title: res.error ?? 'Could not schedule visit', tone: 'error' });
        return;
      }
      setEditorOpen(false);
      addToast({ title: 'Visit scheduled', description: targetName, tone: 'success' });
    } finally {
      setSavingGps(false);
    }
  };

  const safeTimeZone = useMemo(() => resolveSafeTimeZone(tenant?.timezone), [tenant?.timezone]);

  const scopedTravelSegments = useMemo(
    () => filterByDataScope(allTravelSegments, user, visitScope, directReportIds),
    [allTravelSegments, user, visitScope, directReportIds]
  );

  const journeySummary = useMemo(
    () =>
      computeDailyJourneySummary({
        visits: branchFilter === 'All' ? scoped : scoped.filter((v) => v.branchId === branchFilter),
        travelSegments:
          branchFilter === 'All'
            ? scopedTravelSegments
            : scopedTravelSegments.filter((seg) => seg.branchId === branchFilter),
        date: today,
        employeeId: isOwnView ? user?.id : employeeFilter !== 'All' ? employeeFilter : undefined,
      }),
    [scoped, scopedTravelSegments, today, isOwnView, user?.id, employeeFilter, branchFilter]
  );

  const myActiveTravel = useMemo(
    () => (user ? findActiveTravelForEmployee(allTravelSegments, user.id) : undefined),
    [allTravelSegments, user]
  );

  const myActiveVisit = useMemo(
    () => (user ? findActiveVisitForEmployee(allVisits, user.id) : undefined),
    [allVisits, user]
  );

  const todayTravelSegments = useMemo(
    () =>
      scopedTravelSegments.filter((seg) => {
        if (seg.date !== today) return false;
        if (isOwnView && user && seg.employeeId !== user.id) return false;
        if (employeeFilter !== 'All' && seg.employeeId !== employeeFilter) return false;
        if (branchFilter !== 'All' && seg.branchId !== branchFilter) return false;
        return true;
      }),
    [scopedTravelSegments, today, isOwnView, user, employeeFilter, branchFilter]
  );

  const todayCompletedTravelSegments = useMemo(
    () => todayTravelSegments.filter((seg) => seg.status === 'COMPLETED'),
    [todayTravelSegments]
  );

  const todayCompletedVisits = useMemo(
    () =>
      scoped.filter((v) => {
        if (v.plannedDate !== today || v.status !== 'Completed') return false;
        if (isOwnView && user && v.employeeId !== user.id) return false;
        if (employeeFilter !== 'All' && v.employeeId !== employeeFilter) return false;
        if (branchFilter !== 'All' && v.branchId !== branchFilter) return false;
        return true;
      }),
    [scoped, today, isOwnView, user, employeeFilter, branchFilter]
  );

  const formatTravelTime = (iso?: string): string => {
    if (!iso) return '—';
    return (
      formatTimestampTime12Hour(iso, safeTimeZone) ??
      formatCapturedTimeInTimeZone(iso, safeTimeZone) ??
      '—'
    );
  };

  const handleStart = async (v: FieldVisitRecord) => {
    if (!user) return;
    if (visitActionsGated) {
      addToast({ title: 'Check-In Required', description: 'Check in for today before starting a visit.', tone: 'warning' });
      return;
    }
    if (v.employeeId !== user.id) {
      addToast({ title: 'Permission denied', description: 'Only the assigned representative can start this visit.', tone: 'error' });
      return;
    }
    if (myActiveVisit && myActiveVisit.id !== v.id) {
      addToast({
        title: 'Active visit in progress',
        description: `Complete your visit with ${myActiveVisit.customerName} first.`,
        tone: 'warning',
      });
      return;
    }
    setBusyId(v.id);
    try {
      const gps = await captureAttendanceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      if (!gps.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: 'Visit started without live GPS coordinates.',
          tone: 'warning',
        });
      } else if (gps.isInaccurate) {
        addToast({
          title: 'Low GPS accuracy',
          description: `Accuracy ±${gps.accuracyMeters ?? '?'}m exceeds limit. Visit marked unverified.`,
          tone: 'warning',
        });
      }
      const res = startVisit(v.id, gps.coordinates, locStatus, actor, {
        accuracyMeters: gps.accuracyMeters,
        timestamp: gps.capturedAt,
      });
      if (!res.ok) {
        addToast({ title: res.error ?? 'Could not start visit', tone: 'error' });
        return;
      }
      addToast({
        title: 'Visit started',
        description: myActiveTravel
          ? `Travel from ${myActiveTravel.fromLabel} completed • GPS: ${locStatus}`
          : `GPS: ${locStatus}`,
        tone: 'info',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStartStop = async (v: FieldVisitRecord, stopId: string) => {
    if (!user || stopBusyId) return;
    setStopBusyId(stopId);
    try {
      const gps = await captureAttendanceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      const res = startVisitStopTravel(
        v.id,
        stopId,
        { coordinates: gps.coordinates, accuracyMeters: gps.accuracyMeters, locationStatus: locStatus, timestamp: gps.capturedAt },
        actor
      );
      if (!res.ok) addToast({ title: res.error ?? 'Could not start stop travel', tone: 'error' });
      else addToast({ title: 'Stop travel started', description: `GPS: ${locStatus}`, tone: 'info' });
    } finally {
      setStopBusyId(null);
    }
  };

  const handleArriveStop = async (v: FieldVisitRecord, stopId: string) => {
    if (!user || stopBusyId) return;
    setStopBusyId(stopId);
    try {
      const gps = await captureAttendanceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      const res = markVisitStopArrived(
        v.id,
        stopId,
        { coordinates: gps.coordinates, accuracyMeters: gps.accuracyMeters, locationStatus: locStatus, timestamp: gps.capturedAt },
        actor
      );
      if (!res.ok) addToast({ title: res.error ?? 'Could not mark arrived', tone: 'error' });
      else addToast({ title: 'Arrived at stop', description: `GPS: ${locStatus}`, tone: 'info' });
    } finally {
      setStopBusyId(null);
    }
  };

  const openCompleteStopSheet = (
    v: FieldVisitRecord,
    stop: { id: string; sequence: number; locationName: string }
  ) => {
    setCompletingStop({
      visitId: v.id,
      customerName: v.customerName,
      stopId: stop.id,
      sequence: stop.sequence,
      locationName: stop.locationName,
    });
    setStopOutcome('Task Completed');
    setStopRemarks('');
    setStopCompleteError('');
  };

  const handleConfirmCompleteStop = async () => {
    if (!user || !completingStop || stopBusyId) return;
    const outcomeClean = stopOutcome.trim();
    if (!outcomeClean) {
      setStopCompleteError('Select or enter a stop outcome.');
      return;
    }
    setStopCompleteError('');
    setStopBusyId(completingStop.stopId);
    try {
      const gps = await captureAttendanceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      const res = completeVisitStop(
        completingStop.visitId,
        completingStop.stopId,
        {
          outcome: outcomeClean,
          remarks: stopRemarks.trim() || undefined,
          coordinates: gps.coordinates,
          accuracyMeters: gps.accuracyMeters,
          locationStatus: locStatus,
          timestamp: gps.capturedAt,
        },
        actor
      );
      if (!res.ok) {
        setStopCompleteError(res.error ?? 'Could not complete stop.');
        return;
      }
      setCompletingStop(null);
      setStopRemarks('');
      addToast({ title: 'Stop completed', description: outcomeClean, tone: 'success' });
    } finally {
      setStopBusyId(null);
    }
  };

  const handleStartBreakPress = async (v: FieldVisitRecord) => {
    if (!user || breakBusy) return;
    setBreakBusy(true);
    try {
      const gps = await captureAttendanceGps();
      const res = startVisitBreak(
        v.id,
        { label: selectedBreakLabel, coordinates: gps.coordinates, timestamp: gps.capturedAt },
        actor
      );
      if (!res.ok) addToast({ title: res.error ?? 'Could not start break', tone: 'error' });
      else addToast({ title: `${selectedBreakLabel} started`, tone: 'info' });
    } finally {
      setBreakBusy(false);
    }
  };

  const handleEndBreakPress = (v: FieldVisitRecord, breakId: string) => {
    if (!user || breakBusy) return;
    const res = endVisitBreak(v.id, breakId, {}, actor);
    if (!res.ok) addToast({ title: res.error ?? 'Could not end break', tone: 'error' });
    else addToast({ title: 'Break ended', tone: 'success' });
  };

  const handleCancelTravelSubmit = () => {
    if (!cancelTravelId) return;
    if (!cancelTravelReason.trim()) {
      setCancelTravelError('Cancellation reason is required.');
      return;
    }
    const res = cancelTravel(cancelTravelId, cancelTravelReason.trim(), actor);
    if (!res.ok) {
      setCancelTravelError(res.error ?? 'Could not cancel travel.');
      return;
    }
    setCancelTravelId(null);
    setCancelTravelReason('');
    setCancelTravelError('');
    addToast({ title: 'Travel cancelled', tone: 'info' });
  };

  const openCompleteSheet = (v: FieldVisitRecord) => {
    if (!user) return;
    if (visitActionsGated) {
      addToast({ title: 'Check-In Required', description: 'Check in for today before completing a visit.', tone: 'warning' });
      return;
    }
    if (v.employeeId !== user.id) {
      addToast({ title: 'Permission denied', description: 'Only the assigned representative can complete this visit.', tone: 'error' });
      return;
    }
    setCompleteVisitId(v.id);
    setOutcome(VISIT_OUTCOME_OPTIONS[0]);
    setRemarks(v.remarks ?? '');
    setCompleteError('');
    setFollowUpRequired(false);
    setNextFollowUpDate(today);
    setAttachmentName(v.attachmentName ?? '');
  };

  const handleComplete = async () => {
    if (!liveCompleteVisit) return;
    if (!remarks.trim()) {
      setCompleteError('Outcome remarks are required.');
      return;
    }
    if (followUpRequired && !isValidIsoDate(nextFollowUpDate)) {
      setCompleteError('Select a valid next follow-up date.');
      return;
    }
    setCompleteError('');
    setBusyId(liveCompleteVisit.id);
    try {
      const gps = await captureAttendanceGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.coordinates
        ? 'Verified'
        : gps.permissionDenied
          ? 'Permission Denied'
          : 'GPS Unavailable';
      if (!gps.coordinates && !liveCompleteVisit.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable',
          description: 'Visit completed without live GPS coordinates.',
          tone: 'warning',
        });
      }
      const res = completeVisit(
        liveCompleteVisit.id,
        {
          outcome,
          remarks: remarks.trim(),
          coordinates: gps.coordinates,
          locationStatus: locStatus,
          followUpRequired,
          nextFollowUpDate: followUpRequired ? nextFollowUpDate : undefined,
          attachmentName: attachmentName.trim() || undefined,
          accuracyMeters: gps.accuracyMeters,
          timestamp: gps.capturedAt,
        },
        actor
      );
      if (!res.ok) {
        setCompleteError(res.error ?? 'Could not complete visit.');
        return;
      }
      setCompleteVisitId(null);
      setRemarks('');
      setAttachmentName('');
      setFollowUpRequired(false);
      addToast({
        title: 'Visit completed',
        description: followUpRequired ? `Follow-up scheduled for ${nextFollowUpDate}` : undefined,
        tone: 'success',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReassignSubmit = () => {
    if (!liveReassignVisit || busyId === liveReassignVisit.id) return;
    if (!reassignEmpId) {
      addToast({ title: 'Select a representative', tone: 'warning' });
      return;
    }
    const targetEmp = assignableEmployees.find((e) => e.id === reassignEmpId);
    if (!targetEmp) {
      addToast({ title: 'Selected employee is inactive or out of scope', tone: 'error' });
      return;
    }
    setBusyId(liveReassignVisit.id);
    try {
      const res = reassignVisit(
        liveReassignVisit.id,
        {
          employeeId: targetEmp.id,
          employeeName: targetEmp.name,
          branchId: targetEmp.branchId ?? liveReassignVisit.branchId,
          note: reassignNote.trim() || undefined,
        },
        actor
      );
      if (!res.ok) {
        addToast({ title: res.error ?? 'Could not reassign visit', tone: 'error' });
        return;
      }
      setReassignVisitId(null);
      setReassignNote('');
      addToast({ title: 'Visit reassigned', description: targetEmp.name, tone: 'success' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRescheduleSubmit = () => {
    if (!liveReschedVisit || busyId === liveReschedVisit.id) return;
    if (!isValidIsoDate(reschedDate)) {
      setReschedError('Select a valid new date.');
      return;
    }
    if (!isValidVisitTime(reschedTime)) {
      setReschedError('Enter a valid 24-hour time (HH:MM).');
      return;
    }
    setReschedError('');
    setBusyId(liveReschedVisit.id);
    try {
      const res = rescheduleVisit(
        liveReschedVisit.id,
        reschedDate,
        reschedTime,
        actor,
        reschedReason.trim() || undefined
      );
      if (!res.ok) {
        setReschedError(res.error ?? 'Could not reschedule visit.');
        return;
      }
      setReschedVisitId(null);
      addToast({ title: 'Visit rescheduled', description: `${reschedDate} ${reschedTime}`, tone: 'success' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSubmit = () => {
    if (!liveCancelVisit || busyId === liveCancelVisit.id) return;
    if (!cancelReason.trim()) {
      setCancelError('Cancellation reason is required.');
      return;
    }
    setCancelError('');
    setBusyId(liveCancelVisit.id);
    try {
      const res = cancelVisit(liveCancelVisit.id, cancelReason.trim(), actor);
      if (!res.ok) {
        setCancelError(res.error ?? 'Could not cancel visit.');
        return;
      }
      setCancelVisitId(null);
      addToast({ title: 'Visit cancelled', tone: 'warning' });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportReport = async () => {
    if (filtered.length === 0) {
      addToast({ title: 'No visits to export', description: 'Adjust filters to include records.', tone: 'warning' });
      return;
    }
    const csv = buildVisitCsvContent(filtered, today);
    try {
      await Share.share({
        title: `field-visits-report-${dateFrom || 'all'}.csv`,
        message: csv,
      });
    } catch {
      addToast({ title: 'Unable to share report', tone: 'warning' });
    }
  };

  const getBranchName = (branchId?: string) =>
    tenant?.branches.find((b) => b.id === branchId)?.name ?? branchId ?? '—';

  return (
    <View style={styles.root}>
      <AppHeader
        title="Team Visits"
        subtitle={`${filtered.length} visits • ${visitScope ?? 'direct_reports'} scope`}
        showBack={showBack}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button
              label="Export"
              size="sm"
              variant="outline"
              disabled={filtered.length === 0}
              icon={<Download size={13} color={COLORS.textPrimary} />}
              onPress={handleExportReport}
            />
            <Button
              label="Map"
              size="sm"
              variant="outline"
              icon={<Map size={13} color={COLORS.textPrimary} />}
              onPress={() => router.push('/(app)/route-map')}
            />
            {canCreate ? (
              <Button
                label="Add"
                size="sm"
                accentColor={accent}
                disabled={visitActionsGated}
                icon={<Plus size={13} color={COLORS.white} />}
                onPress={openCreate}
              />
            ) : null}
          </View>
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Field Staff Shift Check-In Gate */}
        {visitActionsGated ? (
          <View style={styles.gateBanner}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Lock size={15} color={COLORS.warningFg} />
              <Text style={styles.gateText}>
                Check in for today&apos;s shift before planning, starting, or completing field visits.
              </Text>
            </View>
            <Button
              label="Check In to Start Field Work"
              size="sm"
              accentColor={accent}
              icon={<LogIn size={13} color={COLORS.white} />}
              onPress={() => router.push('/(app)/attendance')}
            />
          </View>
        ) : null}

        {/* 3 Summary KPI Cards (matches Web VisitsPage.tsx) */}
        <View style={styles.kpiRow}>
          <StatCard
            label="Today's Visits"
            value={kpis.todayCount}
            subtitle={`${kpis.totalCount} in view (${visitScope ?? 'own'})`}
            icon={<MapPin size={15} color={accent} />}
            accentSoft={accentSoft}
          />
          <StatCard
            label="In Progress"
            value={kpis.inProgress}
            deltaTone="warning"
            icon={<Clock size={15} color={COLORS.warningFg} />}
            accentSoft={COLORS.warningSoft}
          />
        </View>
        <View style={styles.kpiRow}>
          <StatCard
            label="Completed"
            value={kpis.completed}
            subtitle={`${kpis.missed} missed • ${kpis.cancelled} cancelled`}
            deltaTone="positive"
            icon={<CheckCircle2 size={15} color={COLORS.successFg} />}
            accentSoft={COLORS.successSoft}
          />
        </View>

        {/* Compact Daily Journey Summary */}
        <Card style={styles.journeyCard}>
          <View style={styles.topRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.journeyTitle}>Daily Journey Summary • {today}</Text>
              <Text style={styles.meta}>
                Distance is estimated from captured GPS points and does not represent actual road distance.
              </Text>
            </View>
            {journeySummary.activeTravel ? (
              <StatusPill label="Pending Travel" tone="warning" />
            ) : (
              <StatusPill label={`${journeySummary.completedVisits} Done`} tone="success" hideDot />
            )}
          </View>
          <View style={styles.journeyMetricsRow}>
            <View style={styles.journeyMetric}>
              <Text style={styles.journeyMetricLabel}>Total Estimated Distance</Text>
              <Text style={styles.journeyMetricVal}>
                {formatStraightLineDistanceKm(journeySummary.totalStraightLineDistanceKm) ??
                  (journeySummary.completedSegments > 0 ? 'GPS N/A' : '—')}
              </Text>
              <Text style={styles.journeyMetricSub}>Straight-line GPS</Text>
            </View>
            <View style={styles.journeyMetric}>
              <Text style={styles.journeyMetricLabel}>Total Travel Elapsed Time</Text>
              <Text style={styles.journeyMetricVal}>
                {formatDurationFromSeconds(journeySummary.totalTravelElapsedSeconds) ?? '—'}
              </Text>
              <Text style={styles.journeyMetricSub}>
                {journeySummary.completedSegments} completed{' '}
                {journeySummary.completedSegments === 1 ? 'segment' : 'segments'}
              </Text>
            </View>
          </View>
          <View style={styles.journeyMetricsRow}>
            <View style={styles.journeyMetric}>
              <Text style={styles.journeyMetricLabel}>Customer Stay Time</Text>
              <Text style={styles.journeyMetricVal}>
                {formatDurationFromSeconds(journeySummary.totalCustomerStaySeconds) ?? '—'}
              </Text>
              <Text style={styles.journeyMetricSub}>Recorded visits only</Text>
            </View>
            <View style={styles.journeyMetric}>
              <Text style={styles.journeyMetricLabel}>Completed Visits / Travel</Text>
              <Text style={styles.journeyMetricVal}>
                {journeySummary.completedVisits} / {journeySummary.completedSegments}
              </Text>
              <Text style={styles.journeyMetricSub}>Selected date</Text>
            </View>
          </View>
          {myActiveTravel ? (
            <View style={styles.activeTravelBanner}>
              <Text style={styles.activeTravelText} numberOfLines={2}>
                Pending travel from {myActiveTravel.fromLabel} (left{' '}
                {formatTravelTime(myActiveTravel.startedAtTimestamp)}) — auto-completes on next Start (GPS)
              </Text>
              <Button
                label="Cancel"
                size="sm"
                variant="outline"
                onPress={() => {
                  setCancelTravelId(myActiveTravel.id);
                  setCancelTravelReason('');
                  setCancelTravelError('');
                }}
              />
            </View>
          ) : null}

          {/* Expandable Customer-to-Customer Travel Details */}
          <View style={styles.expandableSection}>
            <Pressable
              style={styles.expandableHeader}
              onPress={() => setTravelDetailsExpanded((prev) => !prev)}
            >
              <Text style={styles.expandableTitle}>
                Travel Details ({todayCompletedTravelSegments.length})
              </Text>
              <ChevronDown
                size={16}
                color={COLORS.textSecondary}
                style={{ transform: [{ rotate: travelDetailsExpanded ? '180deg' : '0deg' }] }}
              />
            </Pressable>
            {travelDetailsExpanded ? (
              <View style={{ gap: 8, marginTop: 8 }}>
                {todayTravelSegments.length === 0 ? (
                  <Text style={styles.meta}>No completed travel records yet.</Text>
                ) : (
                  todayTravelSegments.map((seg) => {
                    const distLabel = formatStraightLineDistanceKm(seg.straightLineDistanceKm);
                    const elapsedLabel =
                      formatDurationBetweenTimestamps(seg.startedAtTimestamp, seg.endedAtTimestamp) ??
                      formatDurationLabel(seg.elapsedDurationMinutes);
                    const routeUrl =
                      seg.startCoordinates && seg.endCoordinates
                        ? getGoogleMapsRouteUrl([seg.startCoordinates, seg.endCoordinates])
                        : null;
                    const accParts: string[] = [];
                    if (typeof seg.startAccuracyMeters === 'number') {
                      accParts.push(`Start ±${seg.startAccuracyMeters}m`);
                    }
                    if (typeof seg.endAccuracyMeters === 'number') {
                      accParts.push(`Arrival ±${seg.endAccuracyMeters}m`);
                    }
                    return (
                      <View key={seg.id} style={styles.travelSegInlineCard}>
                        <View style={styles.topRow}>
                          <Text style={[styles.travelSegTitle, { flex: 1 }]} numberOfLines={2}>
                            {seg.fromLabel} → {seg.toLabel ?? 'Next Customer'}
                          </Text>
                          <StatusPill
                            label={
                              seg.status === 'COMPLETED'
                                ? 'Completed'
                                : seg.status === 'CANCELLED'
                                  ? 'Cancelled'
                                  : 'In Progress'
                            }
                            tone={
                              seg.status === 'COMPLETED'
                                ? 'success'
                                : seg.status === 'CANCELLED'
                                  ? 'danger'
                                  : 'warning'
                            }
                            hideDot
                          />
                        </View>
                        <Text style={styles.detailRow}>
                          <Text style={styles.bold}>Distance: </Text>
                          {distLabel
                            ? `${distLabel} (estimated straight-line)`
                            : 'GPS unavailable'}
                        </Text>
                        <Text style={styles.detailRow}>
                          <Text style={styles.bold}>Recorded Elapsed Travel Time: </Text>
                          {elapsedLabel ?? '—'}
                        </Text>
                        <Text style={styles.detailRow}>
                          <Text style={styles.bold}>Start: </Text>
                          {formatTravelTime(seg.startedAtTimestamp)}
                          {'  •  '}
                          <Text style={styles.bold}>Arrival: </Text>
                          {seg.endedAtTimestamp ? formatTravelTime(seg.endedAtTimestamp) : 'In Progress'}
                        </Text>
                        <View style={styles.travelSegMetaRow}>
                          <Text style={[styles.meta, { flex: 1 }]}>
                            GPS: {seg.locationStatus ?? 'GPS Unavailable'}
                            {accParts.length > 0 ? ` (${accParts.join(', ')})` : ''}
                          </Text>
                          {routeUrl ? (
                            <Pressable onPress={() => openExternalUrl(routeUrl)}>
                              <Text style={[styles.mapLinkText, { color: accent }]}>Open Route</Text>
                            </Pressable>
                          ) : null}
                        </View>
                        {seg.status === 'CANCELLED' && seg.cancelReason ? (
                          <Text style={[styles.meta, { color: COLORS.dangerFg }]}>
                            Reason: {seg.cancelReason}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })
                )}
              </View>
            ) : null}
          </View>

          {/* Expandable Customer Visit Duration Details */}
          <View style={styles.expandableSection}>
            <Pressable
              style={styles.expandableHeader}
              onPress={() => setStayDetailsExpanded((prev) => !prev)}
            >
              <Text style={styles.expandableTitle}>
                Customer Visit Durations ({todayCompletedVisits.length})
              </Text>
              <ChevronDown
                size={16}
                color={COLORS.textSecondary}
                style={{ transform: [{ rotate: stayDetailsExpanded ? '180deg' : '0deg' }] }}
              />
            </Pressable>
            {stayDetailsExpanded ? (
              <View style={{ gap: 8, marginTop: 8 }}>
                {todayCompletedVisits.length === 0 ? (
                  <Text style={styles.meta}>No completed customer visits yet.</Text>
                ) : (
                  todayCompletedVisits.map((v) => {
                    const arrivalLabel =
                      formatTimestampTime12Hour(v.startTimestamp, safeTimeZone) ??
                      v.startedAt ??
                      'Not recorded';
                    const departureLabel =
                      formatTimestampTime12Hour(v.endTimestamp, safeTimeZone) ??
                      v.actualTime ??
                      'Not recorded';
                    const stayLabel =
                      formatDurationBetweenTimestamps(v.startTimestamp, v.endTimestamp) ??
                      formatDurationLabel(v.customerStayMinutes) ??
                      'Not recorded';
                    return (
                      <View key={v.id} style={styles.travelSegInlineCard}>
                        <View style={styles.topRow}>
                          <Text style={[styles.travelSegTitle, { flex: 1 }]} numberOfLines={1}>
                            {v.customerName}
                          </Text>
                          <StatusPill
                            label={getLocationVerificationLabel(v.locationVerificationStatus)}
                            tone={
                              v.locationVerificationStatus === 'VERIFIED'
                                ? 'success'
                                : v.locationVerificationStatus === 'LOCATION_MISMATCH'
                                  ? 'danger'
                                  : 'warning'
                            }
                            hideDot
                          />
                        </View>
                        <Text style={styles.detailRow}>
                          <Text style={styles.bold}>Arrival: </Text>
                          {arrivalLabel}
                          {'  •  '}
                          <Text style={styles.bold}>Departure: </Text>
                          {departureLabel}
                        </Text>
                        <Text style={styles.detailRow}>
                          <Text style={styles.bold}>Stay Time: </Text>
                          {stayLabel}
                          {typeof v.startAccuracyMeters === 'number'
                            ? `  •  GPS ±${v.startAccuracyMeters}m`
                            : ''}
                        </Text>
                      </View>
                    );
                  })
                )}
              </View>
            ) : null}
          </View>
        </Card>

        {/* Search */}
        <Input
          placeholder="Search account, employee, purpose, or zone..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Status Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <Pressable
                key={st}
                onPress={() => setStatusFilter(st)}
                style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]}>{st}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Date Range Filters (DatePickerField) */}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.miniLabel}>From Date</Text>
            <DatePickerField
              value={dateFrom}
              onChange={setDateFrom}
              placeholder="From"
              accentColor={accent}
              timeZone={tenant?.timezone}
              accessibilityLabel="Filter visits from date"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.miniLabel}>To Date</Text>
            <DatePickerField
              value={dateTo}
              onChange={setDateTo}
              placeholder="To"
              accentColor={accent}
              timeZone={tenant?.timezone}
              accessibilityLabel="Filter visits to date"
            />
          </View>
        </View>
        {hasDateRangeError ? (
          <Text style={styles.errorText}>
            From date must be on or before To date.
          </Text>
        ) : null}

        {/* Employee & Branch Selectors + Reset */}
        <View style={styles.filterBtnRow}>
          {showManagerTerritoryView && assignableEmployees.length > 1 ? (
            <Pressable
              onPress={() => {
                setEmpFilterSearch('');
                setEmpPickerOpen(true);
              }}
              style={styles.selectorBtn}
            >
              <Text style={styles.selectorText} numberOfLines={1}>
                {selectedEmpFilterLabel}
              </Text>
              <ChevronDown size={14} color={COLORS.textMuted} />
            </Pressable>
          ) : null}

          {(tenant?.branches?.length ?? 0) > 1 ? (
            <Pressable
              onPress={() => setBranchPickerOpen(true)}
              style={styles.selectorBtn}
            >
              <Text style={styles.selectorText} numberOfLines={1}>
                {selectedBranchFilterLabel}
              </Text>
              <ChevronDown size={14} color={COLORS.textMuted} />
            </Pressable>
          ) : null}

          {hasActiveFilters ? (
            <Button label="Reset" size="sm" variant="outline" onPress={resetAllFilters} />
          ) : null}
        </View>

        {/* Visit Cards */}
        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<MapPin size={24} color={COLORS.textMuted} />}
              title={scoped.length === 0 ? 'No visits scheduled' : 'No visits match filters'}
              description={
                scoped.length === 0
                  ? 'Schedule a lead or customer visit to track GPS check-ins.'
                  : 'Adjust search, employee, branch, date, or status filters.'
              }
            />
          </Card>
        ) : (
          filtered.map((v) => {
            const allowEdit = canEditVisitRecord(v);
            const isOwner = user?.id === v.employeeId;
            const coords = v.coordinates ?? v.startCoordinates;
            return (
              <Card key={v.id}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>
                      {v.customerName}
                      {v.entityType === 'lead' ? ' (Lead)' : ''}
                    </Text>
                    <Text style={styles.meta}>
                      {v.employeeName} • {v.plannedDate} at {v.plannedTime}
                    </Text>
                    <Text style={styles.meta}>
                      {v.customerAddress || v.mapZone.label}
                      {v.customerAddress && v.mapZone.label ? ` • ${v.mapZone.label}` : ''}
                    </Text>
                    {v.customerPhone ? (
                      <Text style={styles.meta}>Phone: {v.customerPhone}</Text>
                    ) : null}
                  </View>
                  <StatusPill label={v.status} tone={mapStatusToTone(v.status)} />
                </View>

                <Text style={styles.purpose}>{v.purpose}</Text>
                {v.instructions ? (
                  <Text style={styles.meta}>Instructions: {v.instructions}</Text>
                ) : null}

                {v.locationStatus || v.startedAt || v.actualTime ? (
                  <Text style={[styles.gps, { color: accent }]}>
                    GPS: {v.locationStatus ?? (coords ? 'Verified' : 'Pending')}
                    {v.startedAt ? ` • Started ${v.startedAt}` : ''}
                    {v.actualTime ? ` • Completed ${v.actualTime}` : ''}
                  </Text>
                ) : null}

                {coords ? (
                  <Pressable
                    onPress={() => openExternalUrl(getGoogleMapsPointUrl(coords))}
                    style={styles.mapLinkRow}
                  >
                    <MapPin size={12} color={accent} />
                    <Text style={[styles.mapLinkText, { color: accent }]}>
                      Open in Google Maps ({coords.lat.toFixed(4)}, {coords.lng.toFixed(4)})
                    </Text>
                    <ExternalLink size={11} color={accent} />
                  </Pressable>
                ) : null}

                {v.outcome ? (
                  <Text style={styles.outcomeText}>
                    Outcome: {v.outcome}
                    {v.remarks ? ` — ${v.remarks}` : ''}
                  </Text>
                ) : v.remarks ? (
                  <Text style={styles.meta}>Remarks: {v.remarks}</Text>
                ) : null}

                {v.followUpRequired ? (
                  <Text style={styles.meta}>
                    Follow-up required{v.nextFollowUpDate ? `: ${v.nextFollowUpDate}` : ''}
                  </Text>
                ) : null}
                {v.attachmentName ? (
                  <Text style={styles.meta}>Attachment: {v.attachmentName}</Text>
                ) : null}
                {v.status === 'Cancelled' && v.cancelReason ? (
                  <Text style={[styles.meta, { color: COLORS.dangerFg }]}>
                    Cancel reason: {v.cancelReason}
                  </Text>
                ) : null}

                <View style={styles.actionsRow}>
                  <Button
                    label="View"
                    size="sm"
                    variant="outline"
                    icon={<Eye size={12} color={COLORS.textPrimary} />}
                    onPress={() => setViewVisitId(v.id)}
                  />
                  {isOwner && v.status === 'Planned' ? (
                    <Button
                      label="Start (GPS)"
                      size="sm"
                      accentColor={accent}
                      disabled={visitActionsGated}
                      loading={busyId === v.id}
                      icon={<Play size={13} color={COLORS.white} />}
                      onPress={() => handleStart(v)}
                    />
                  ) : null}
                  {isOwner && (v.status === 'Planned' || v.status === 'In Progress') ? (
                    <Button
                      label="Complete"
                      size="sm"
                      variant="success"
                      disabled={visitActionsGated}
                      icon={<CheckCircle2 size={13} color={COLORS.white} />}
                      onPress={() => openCompleteSheet(v)}
                    />
                  ) : null}
                  {allowEdit && (v.status === 'Planned' || v.status === 'Missed') ? (
                    <>
                      <Button
                        label="Edit"
                        size="sm"
                        variant="outline"
                        icon={<Edit3 size={12} color={COLORS.textPrimary} />}
                        onPress={() => openEdit(v)}
                      />
                      {canReassignRole ? (
                        <Button
                          label="Reassign"
                          size="sm"
                          variant="outline"
                          icon={<UserCheck size={12} color={COLORS.textPrimary} />}
                          onPress={() => {
                            setReassignVisitId(v.id);
                            setReassignEmpId(v.employeeId);
                            setReassignNote('');
                          }}
                        />
                      ) : null}
                      <Button
                        label="Reschedule"
                        size="sm"
                        variant="outline"
                        onPress={() => {
                          setReschedVisitId(v.id);
                          setReschedDate(v.plannedDate);
                          setReschedTime(v.plannedTime);
                          setReschedReason('');
                          setReschedError('');
                        }}
                      />
                    </>
                  ) : null}
                  {allowEdit &&
                  (v.status === 'Planned' || v.status === 'In Progress' || v.status === 'Missed') ? (
                    <Button
                      label="Cancel"
                      size="sm"
                      variant="outline"
                      icon={<XCircle size={12} color={COLORS.dangerFg} />}
                      onPress={() => {
                        setCancelVisitId(v.id);
                        setCancelReason('');
                        setCancelError('');
                      }}
                    />
                  ) : null}
                  {v.auditHistory && v.auditHistory.length > 0 ? (
                    <Button
                      label="History"
                      size="sm"
                      variant="outline"
                      icon={<History size={12} color={COLORS.textPrimary} />}
                      onPress={() => setHistoryVisitId(v.id)}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Full View Visit Details Sheet */}
      <BottomSheet
        visible={Boolean(liveViewVisit)}
        title="Field Visit Details"
        onClose={() => setViewVisitId(null)}
      >
        {liveViewVisit ? (() => {
          const coords = liveViewVisit.coordinates ?? liveViewVisit.startCoordinates;
          const allowEdit = canEditVisitRecord(liveViewVisit);
          return (
            <View style={{ gap: 10 }}>
              <View style={styles.topRow}>
                <StatusPill label={liveViewVisit.status} tone={mapStatusToTone(liveViewVisit.status)} />
                {liveViewVisit.locationStatus ? (
                  <StatusPill
                    label={`GPS: ${liveViewVisit.locationStatus}`}
                    tone={liveViewVisit.locationStatus === 'Verified' ? 'success' : 'warning'}
                    hideDot
                  />
                ) : null}
                {liveViewVisit.locationVerificationStatus ? (
                  <StatusPill
                    label={getLocationVerificationLabel(liveViewVisit.locationVerificationStatus)}
                    tone={
                      liveViewVisit.locationVerificationStatus === 'VERIFIED'
                        ? 'success'
                        : liveViewVisit.locationVerificationStatus === 'LOCATION_MISMATCH'
                          ? 'danger'
                          : 'warning'
                    }
                    hideDot
                  />
                ) : null}
              </View>

              <View style={styles.detailBox}>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Account: </Text>
                  {liveViewVisit.customerName} ({liveViewVisit.entityType === 'lead' ? 'Lead' : 'Customer'})
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Representative: </Text>
                  {liveViewVisit.employeeName}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Branch: </Text>
                  {getBranchName(liveViewVisit.branchId)}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Address / Zone: </Text>
                  {liveViewVisit.customerAddress || liveViewVisit.mapZone.label}
                  {liveViewVisit.customerAddress ? ` (${liveViewVisit.mapZone.label})` : ''}
                </Text>
                {liveViewVisit.customerPhone ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Phone: </Text>
                    {liveViewVisit.customerPhone}
                  </Text>
                ) : null}
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Purpose: </Text>
                  {liveViewVisit.purpose}
                </Text>
                {liveViewVisit.instructions ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Instructions: </Text>
                    {liveViewVisit.instructions}
                  </Text>
                ) : null}
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Planned: </Text>
                  {liveViewVisit.plannedDate} at {liveViewVisit.plannedTime}
                </Text>
                {liveViewVisit.startLocationName ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Origin: </Text>
                    {liveViewVisit.startLocationName}
                  </Text>
                ) : null}
                {liveViewVisit.stops && liveViewVisit.stops.length > 0 ? (
                  <View style={{ gap: 6, marginTop: 6 }}>
                    <Text style={styles.bold}>Multi-Stop Route Execution:</Text>
                    <View
                      style={{
                        paddingHorizontal: SPACING.sm,
                        paddingVertical: SPACING.xs + 2,
                        borderRadius: RADIUS.sm,
                        backgroundColor: COLORS.infoSoft,
                        borderWidth: 1,
                        borderColor: COLORS.borderLight,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: COLORS.infoFg, lineHeight: 16 }}>
                        Complete the parent visit after finishing all stops to include it in the Daily Journey Summary and enable automatic travel tracking to the next customer.
                      </Text>
                    </View>
                    {liveViewVisit.stops.map((st, idx) => {
                      const stStatus = st.status ?? 'Pending';
                      const isOwner = user?.id === liveViewVisit.employeeId;
                      const prevDone =
                        idx === 0 ||
                        liveViewVisit.stops!.slice(0, idx).every((prev) => prev.status === 'Completed');
                      const distLabel = formatStraightLineDistanceKm(st.distanceKm);
                      const stopTravelLabel =
                        formatDurationBetweenTimestamps(st.departedAtTimestamp, st.arrivedAtTimestamp) ??
                        formatDurationLabel(st.travelMinutes);
                      const onSiteLabel =
                        formatDurationBetweenTimestamps(st.arrivedAtTimestamp, st.completedAtTimestamp) ??
                        formatDurationLabel(st.onSiteMinutes);
                      return (
                        <View key={st.id} style={styles.travelSegInlineCard}>
                          <View style={styles.topRow}>
                            <Text style={[styles.travelSegTitle, { flex: 1 }]}>
                              Stop {st.sequence}: {st.locationName}
                            </Text>
                            <StatusPill
                              label={stStatus}
                              tone={
                                stStatus === 'Completed'
                                  ? 'success'
                                  : stStatus === 'Arrived' || stStatus === 'In Transit'
                                    ? 'warning'
                                    : 'info'
                              }
                              hideDot
                            />
                          </View>
                          {st.departedAt || st.arrivedAt || st.completedAt ? (
                            <Text style={styles.meta}>
                              {st.departedAt
                                ? `Dep ${st.departedAt}${typeof st.departureAccuracyMeters === 'number' ? ` · GPS ±${st.departureAccuracyMeters}m` : ''}`
                                : ''}
                              {st.arrivedAt
                                ? ` • Arr ${st.arrivedAt}${typeof st.arrivalAccuracyMeters === 'number' ? ` · GPS ±${st.arrivalAccuracyMeters}m` : ''}`
                                : ''}
                              {st.completedAt ? ` • Done ${st.completedAt}` : ''}
                              {distLabel ? ` • ${distLabel}` : ''}
                              {stopTravelLabel ? ` • Travel ${stopTravelLabel}` : ''}
                              {onSiteLabel ? ` • On-site ${onSiteLabel}` : ''}
                            </Text>
                          ) : null}
                          {st.outcome ? (
                            <Text style={styles.meta}>
                              Outcome: {st.outcome}
                              {st.remarks ? ` — ${st.remarks}` : ''}
                            </Text>
                          ) : null}
                          {isOwner && !visitActionsGated && liveViewVisit.status !== 'Completed' && liveViewVisit.status !== 'Cancelled' ? (
                            <View style={[styles.btnWrap, { marginTop: 4 }]}>
                              {stStatus === 'Pending' && prevDone ? (
                                <Button
                                  label="Start Travel"
                                  size="sm"
                                  accentColor={accent}
                                  loading={stopBusyId === st.id}
                                  onPress={() => handleStartStop(liveViewVisit, st.id)}
                                />
                              ) : null}
                              {stStatus === 'In Transit' ? (
                                <Button
                                  label="Mark Arrived"
                                  size="sm"
                                  variant="outline"
                                  loading={stopBusyId === st.id}
                                  onPress={() => handleArriveStop(liveViewVisit, st.id)}
                                />
                              ) : null}
                              {stStatus === 'Arrived' ? (
                                <Button
                                  label="Complete Stop"
                                  size="sm"
                                  variant="success"
                                  loading={stopBusyId === st.id}
                                  onPress={() => openCompleteStopSheet(liveViewVisit, st)}
                                />
                              ) : null}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : null}
                {/* Visit Break Logging (Lunch Break / Tea / Short Break) */}
                {(() => {
                  const breaks = liveViewVisit.breaks ?? [];
                  const activeBreak = breaks.find((b) => !b.endedAt);
                  const isOwner = user?.id === liveViewVisit.employeeId;
                  if (breaks.length === 0 && (!isOwner || liveViewVisit.status === 'Completed' || liveViewVisit.status === 'Cancelled')) {
                    return null;
                  }
                  return (
                    <View style={{ gap: 6, marginTop: 8 }}>
                      <Text style={styles.bold}>Breaks ({breaks.length}):</Text>
                      {breaks.map((b) => {
                        const dur =
                          formatDurationBetweenTimestamps(b.startedAtTimestamp, b.endedAtTimestamp) ??
                          formatDurationLabel(b.durationMinutes);
                        return (
                          <View key={b.id} style={styles.travelSegInlineCard}>
                            <Text style={styles.detailRow}>
                              <Text style={styles.bold}>{b.label}: </Text>
                              {b.startedAt} → {b.endedAt ?? 'Active'}
                              {dur ? ` (${dur})` : ''}
                            </Text>
                          </View>
                        );
                      })}
                      {isOwner && !visitActionsGated && liveViewVisit.status !== 'Completed' && liveViewVisit.status !== 'Cancelled' ? (
                        activeBreak ? (
                          <Button
                            label={`End ${activeBreak.label}`}
                            size="sm"
                            variant="outline"
                            onPress={() => handleEndBreakPress(liveViewVisit, activeBreak.id)}
                          />
                        ) : (
                          <View style={{ gap: 6 }}>
                            <View style={styles.chips}>
                              {(['Lunch Break', 'Tea / Short Break'] as const).map((lbl) => (
                                <Pressable
                                  key={lbl}
                                  onPress={() => setSelectedBreakLabel(lbl)}
                                  style={[
                                    styles.smallChip,
                                    selectedBreakLabel === lbl && { backgroundColor: accent, borderColor: accent },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.smallChipText,
                                      selectedBreakLabel === lbl && { color: COLORS.white },
                                    ]}
                                  >
                                    {lbl}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                            <Button
                              label="Start Break"
                              size="sm"
                              variant="outline"
                              loading={breakBusy}
                              onPress={() => handleStartBreakPress(liveViewVisit)}
                            />
                          </View>
                        )
                      ) : null}
                    </View>
                  );
                })()}
                {liveViewVisit.startedAt ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Check-In (Arrival): </Text>
                    {liveViewVisit.startedAt}
                    {typeof liveViewVisit.startAccuracyMeters === 'number'
                      ? ` (±${liveViewVisit.startAccuracyMeters}m)`
                      : ''}
                  </Text>
                ) : null}
                {liveViewVisit.actualTime ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Check-Out (Departure): </Text>
                    {liveViewVisit.actualTime}
                    {typeof liveViewVisit.endAccuracyMeters === 'number'
                      ? ` (±${liveViewVisit.endAccuracyMeters}m)`
                      : ''}
                  </Text>
                ) : null}
                {(() => {
                  const visitDurLabel =
                    formatDurationBetweenTimestamps(
                      liveViewVisit.startTimestamp,
                      liveViewVisit.endTimestamp
                    ) ?? formatDurationLabel(liveViewVisit.customerStayMinutes);
                  return visitDurLabel ? (
                    <Text style={styles.detailRow}>
                      <Text style={styles.bold}>Visit Duration: </Text>
                      {visitDurLabel}
                    </Text>
                  ) : null;
                })()}
                {typeof liveViewVisit.distanceFromCustomerMeters === 'number' ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Distance from Customer Pin: </Text>
                    {liveViewVisit.distanceFromCustomerMeters}m
                  </Text>
                ) : null}
                {liveViewVisit.locationVerificationStatus === 'LOW_ACCURACY' ? (
                  <Text style={[styles.detailRow, { color: COLORS.warningFg }]}>
                    GPS accuracy was insufficient (&gt; 100m) to verify customer proximity. This reading is preserved for review and is not flagged as a location mismatch.
                  </Text>
                ) : null}
                {liveViewVisit.locationVerificationStatus === 'PENDING_VERIFICATION' ? (
                  <Text style={[styles.detailRow, { color: COLORS.warningFg }]}>
                    Pending local verification — customer pin not yet saved. Remote manager sync requires backend support.
                  </Text>
                ) : null}
                {liveViewVisit.quotationNumber ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Quotation: </Text>
                    {liveViewVisit.quotationNumber}
                  </Text>
                ) : null}
                {liveViewVisit.salesOrderNumber ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Sales Order: </Text>
                    {liveViewVisit.salesOrderNumber}
                  </Text>
                ) : null}
                {liveViewVisit.outcome ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Outcome: </Text>
                    {liveViewVisit.outcome}
                  </Text>
                ) : null}
                {liveViewVisit.remarks ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Remarks: </Text>
                    {liveViewVisit.remarks}
                  </Text>
                ) : null}
                {liveViewVisit.followUpRequired ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>Next Follow-Up: </Text>
                    {liveViewVisit.nextFollowUpDate ?? 'Scheduled'}
                  </Text>
                ) : null}
                {liveViewVisit.cancelReason ? (
                  <Text style={[styles.detailRow, { color: COLORS.dangerFg }]}>
                    <Text style={styles.bold}>Cancel Reason: </Text>
                    {liveViewVisit.cancelReason}
                  </Text>
                ) : null}
                {liveViewVisit.attachmentName ? (
                  <View style={styles.mapLinkRow}>
                    <Paperclip size={12} color={COLORS.textMuted} />
                    <Text style={styles.meta}>{liveViewVisit.attachmentName}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.btnWrap}>
                {(() => {
                  const { canOpenCustomer, canOpenLead } = getVisitEntityAccess(
                    liveViewVisit,
                    allowedCustomerIds,
                    allowedLeadIds
                  );
                  return (
                    <>
                      {canOpenCustomer ? (
                        <Button
                          label="Open Customer"
                          size="sm"
                          variant="outline"
                          onPress={() => {
                            const cid = liveViewVisit.customerId;
                            setViewVisitId(null);
                            router.push(`/(app)/customers/${cid}`);
                          }}
                        />
                      ) : null}
                      {canOpenLead ? (
                        <Button
                          label="Open Lead"
                          size="sm"
                          variant="outline"
                          onPress={() => {
                            const lid = liveViewVisit.leadId!;
                            setViewVisitId(null);
                            router.push(`/(app)/leads/${lid}`);
                          }}
                        />
                      ) : null}
                      {liveViewVisit.customerPhone ? (
                        <Button
                          label="Call"
                          size="sm"
                          variant="outline"
                          icon={<Phone size={13} color={COLORS.textPrimary} />}
                          onPress={() => {
                            const dialUrl = formatDialableVisitPhone(liveViewVisit.customerPhone);
                            if (!dialUrl) {
                              addToast({
                                title: 'Invalid phone number',
                                description: 'No dialable phone number is available for this visit.',
                                tone: 'error',
                              });
                              return;
                            }
                            openExternalUrl(dialUrl);
                          }}
                        />
                      ) : null}
                      {coords ? (
                        <Button
                          label="Google Maps"
                          size="sm"
                          variant="outline"
                          icon={<MapPin size={13} color={accent} />}
                          onPress={() => openExternalUrl(getGoogleMapsPointUrl(coords))}
                        />
                      ) : null}
                      {canCreateQuote && canOpenCustomer ? (
                        <Button
                          label="Create Quote"
                          size="sm"
                          variant="outline"
                          icon={<FileText size={13} color={COLORS.textPrimary} />}
                          onPress={() => {
                            const cid = liveViewVisit.customerId;
                            setViewVisitId(null);
                            router.push(`/(app)/quotations/create?customerId=${cid}` as any);
                          }}
                        />
                      ) : null}
                      {canCreateOrder && canOpenCustomer ? (
                        <Button
                          label="Create Order"
                          size="sm"
                          variant="outline"
                          icon={<ShoppingCart size={13} color={COLORS.textPrimary} />}
                          onPress={() => {
                            const cid = liveViewVisit.customerId;
                            setViewVisitId(null);
                            router.push(`/(app)/sales-orders/create?customerId=${cid}` as any);
                          }}
                        />
                      ) : null}
                    </>
                  );
                })()}
                {allowEdit &&
                (liveViewVisit.status === 'Planned' || liveViewVisit.status === 'Missed') ? (
                  <Button
                    label="Edit Visit"
                    size="sm"
                    accentColor={accent}
                    icon={<Edit3 size={13} color={COLORS.white} />}
                    onPress={() => {
                      const target = liveViewVisit;
                      setViewVisitId(null);
                      openEdit(target);
                    }}
                  />
                ) : null}
              </View>

              <Text style={styles.label}>Audit & Activity History</Text>
              {!liveViewVisit.auditHistory || liveViewVisit.auditHistory.length === 0 ? (
                <Text style={styles.meta}>
                  Initial schedule recorded ({liveViewVisit.plannedDate} {liveViewVisit.plannedTime}).
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {liveViewVisit.auditHistory.map((entry, idx) => (
                    <View key={`${entry.at}-${idx}`} style={styles.auditItem}>
                      <Text style={styles.auditTitle}>
                        {entry.action} • {entry.by}
                      </Text>
                      <Text style={styles.meta}>
                        {entry.at}
                        {entry.details ? ` — ${entry.details}` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })() : null}
      </BottomSheet>

      {/* Complete Visit Sheet */}
      <BottomSheet
        visible={Boolean(liveCompleteVisit)}
        title="Complete Field Visit"
        onClose={() => {
          if (liveCompleteVisit && busyId === liveCompleteVisit.id) return;
          setCompleteVisitId(null);
        }}
      >
        <Text style={styles.label}>Visit Outcome *</Text>
        <View style={styles.chips}>
          {VISIT_OUTCOME_OPTIONS.map((opt) => (
            <Pressable
              key={opt}
              onPress={() => setOutcome(opt)}
              style={[styles.smallChip, outcome === opt && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.smallChipText, outcome === opt && { color: COLORS.white }]}>
                {opt}
              </Text>
            </Pressable>
          ))}
        </View>
        <Input
          label="Outcome Remarks *"
          value={remarks}
          onChangeText={(val) => {
            setRemarks(val);
            if (completeError) setCompleteError('');
          }}
          multiline
          placeholder="Summarize key discussion points and next steps..."
          containerStyle={{ marginTop: 12 }}
        />
        <Input
          label="Attachment Reference (optional)"
          value={attachmentName}
          onChangeText={setAttachmentName}
          placeholder="e.g. store-display.jpg"
          containerStyle={{ marginTop: 12 }}
        />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Create Follow-Up Task & Calendar Reminder</Text>
          <Switch
            value={followUpRequired}
            onValueChange={setFollowUpRequired}
            trackColor={{ false: COLORS.border, true: accent }}
          />
        </View>
        {followUpRequired ? (
          <View style={{ marginTop: 6 }}>
            <Text style={[styles.label, { marginTop: 4 }]}>Next Follow-Up Date *</Text>
            <DatePickerField
              value={nextFollowUpDate}
              onChange={(d) => {
                setNextFollowUpDate(d);
                if (completeError) setCompleteError('');
              }}
              accentColor={accent}
              timeZone={tenant?.timezone}
              allowClear={false}
              accessibilityLabel="Next follow-up date"
            />
          </View>
        ) : null}
        {completeError ? <Text style={[styles.errorText, { marginTop: 8 }]}>{completeError}</Text> : null}
        <Button
          label="Mark Visit Completed"
          variant="success"
          fullWidth
          loading={busyId === liveCompleteVisit?.id}
          style={{ marginTop: 16 }}
          onPress={handleComplete}
        />
      </BottomSheet>

      {/* Create / Edit Visit Sheet */}
      <BottomSheet
        visible={editorOpen}
        title={editingVisit ? 'Edit Field Visit' : 'Schedule Field Visit'}
        onClose={() => {
          if (savingGps) return;
          setEditorOpen(false);
          setEditingVisit(null);
        }}
      >
        <Text style={styles.label}>Visit For</Text>
        <View style={styles.segmentRow}>
          {(['customer', 'lead'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => {
                setEntityType(t);
                setTargetSearch('');
                setTargetId(t === 'customer' ? (customers[0]?.id ?? '') : (eligibleLeads[0]?.id ?? ''));
              }}
              style={[
                styles.segmentBtn,
                entityType === t && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.segmentText, entityType === t && { color: COLORS.white }]}>
                {t === 'customer' ? 'Customer' : 'Qualified / Active Lead'}
              </Text>
            </Pressable>
          ))}
        </View>

        <Input
          placeholder={entityType === 'customer' ? 'Search customer name or city...' : 'Search lead name or company...'}
          value={targetSearch}
          onChangeText={setTargetSearch}
          leftIcon={<Search size={15} color={COLORS.textPlaceholder} />}
          containerStyle={{ marginTop: 10, marginBottom: 8 }}
        />
        <View style={styles.chips}>
          {entityType === 'customer'
            ? filteredCustomers.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setTargetId(c.id)}
                  style={[styles.smallChip, targetId === c.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, targetId === c.id && { color: COLORS.white }]}>
                    {c.businessName}
                  </Text>
                </Pressable>
              ))
            : filteredLeads.map((l) => (
                <Pressable
                  key={l.id}
                  onPress={() => setTargetId(l.id)}
                  style={[styles.smallChip, targetId === l.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, targetId === l.id && { color: COLORS.white }]}>
                    {l.companyName ? `${l.leadName} — ${l.companyName}` : l.leadName}
                  </Text>
                </Pressable>
              ))}
        </View>

        {(selectedCustomerObj || selectedLeadObj) ? (
          <View style={[styles.detailBox, { marginTop: 8 }]}>
            {selectedCustomerObj ? (
              <>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>Address: </Text>
                  {selectedCustomerObj.address || selectedCustomerObj.city}
                </Text>
                <Text style={styles.meta}>
                  Contact: {selectedCustomerObj.contactPerson} • {selectedCustomerObj.phone}
                </Text>
              </>
            ) : selectedLeadObj ? (
              <Text style={styles.detailRow}>
                <Text style={styles.bold}>Lead Contact: </Text>
                {selectedLeadObj.leadName} • {selectedLeadObj.mobileNumber} ({selectedLeadObj.status})
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.label}>Assigned Representative</Text>
        {showManagerTerritoryView && assignableEmployees.length > 1 ? (
          <View style={styles.chips}>
            {assignableEmployees.map((emp) => (
              <Pressable
                key={emp.id}
                onPress={() => setAssigneeId(emp.id)}
                style={[styles.smallChip, assigneeId === emp.id && { backgroundColor: accent, borderColor: accent }]}
              >
                <Text style={[styles.smallChipText, assigneeId === emp.id && { color: COLORS.white }]}>
                  {emp.name}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={styles.detailBox}>
            <Text style={styles.meta}>
              {assignableEmployees.find((e) => e.id === assigneeId)?.name ??
                editingVisit?.employeeName ??
                user?.name ??
                'Unassigned'}{' '}
              (Read-only)
            </Text>
          </View>
        )}

        <Text style={styles.label}>Visit Purpose *</Text>
        <View style={styles.chips}>
          {VISIT_PURPOSE_OPTIONS.map((opt) => (
            <Pressable
              key={opt}
              onPress={() => setPurpose(opt)}
              style={[styles.smallChip, purpose === opt && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.smallChipText, purpose === opt && { color: COLORS.white }]}>
                {opt}
              </Text>
            </Pressable>
          ))}
        </View>
        {purpose === 'Other' ? (
          <Input
            label="Specify Visit Purpose *"
            value={customPurpose}
            onChangeText={setCustomPurpose}
            placeholder="Describe visit purpose..."
            containerStyle={{ marginTop: 10 }}
          />
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { marginTop: 0 }]}>Planned Date *</Text>
            <DatePickerField
              value={plannedDate}
              onChange={setPlannedDate}
              accentColor={accent}
              timeZone={tenant?.timezone}
              allowClear={false}
              accessibilityLabel="Planned visit date"
            />
          </View>
          <Input
            label="Planned Time (HH:MM) *"
            value={plannedTime}
            onChangeText={(val) => {
              setPlannedTime(val);
              if (plannedTimeError) setPlannedTimeError('');
            }}
            placeholder="14:30"
            error={plannedTimeError || undefined}
            containerStyle={{ flex: 1 }}
          />
        </View>

        <Input
          label="Visit Instructions"
          value={instructions}
          onChangeText={setInstructions}
          multiline
          placeholder="Specific checklist, samples, or pricing sheets to carry..."
          containerStyle={{ marginTop: 10 }}
        />
        <MultiStopRouteFields
          startLocationName={startLocationName}
          onChangeStartLocation={setStartLocationName}
          stopInputs={stopInputs}
          onChangeStopInputs={setStopInputs}
          accentColor={accent}
        />
        <Input
          label="Remarks"
          value={formRemarks}
          onChangeText={setFormRemarks}
          multiline
          placeholder="Optional visit notes..."
          containerStyle={{ marginTop: 10 }}
        />

        <Button
          label={savingGps ? (editingVisit ? 'Saving...' : 'Capturing GPS...') : editingVisit ? 'Save Changes' : 'Schedule Visit'}
          fullWidth
          disabled={savingGps}
          loading={savingGps}
          accentColor={accent}
          style={{ marginTop: 16 }}
          onPress={handleSaveVisit}
        />
      </BottomSheet>

      {/* Reassign Visit Sheet */}
      <BottomSheet
        visible={Boolean(liveReassignVisit)}
        title="Reassign Field Visit"
        onClose={() => {
          if (liveReassignVisit && busyId === liveReassignVisit.id) return;
          setReassignVisitId(null);
        }}
      >
        {liveReassignVisit ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.meta}>
              Current Representative: <Text style={styles.bold}>{liveReassignVisit.employeeName}</Text>
            </Text>
            <Text style={styles.label}>New Representative *</Text>
            <View style={styles.chips}>
              {assignableEmployees.map((emp) => (
                <Pressable
                  key={emp.id}
                  onPress={() => setReassignEmpId(emp.id)}
                  style={[styles.smallChip, reassignEmpId === emp.id && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, reassignEmpId === emp.id && { color: COLORS.white }]}>
                    {emp.name} ({emp.roleLabel})
                  </Text>
                </Pressable>
              ))}
            </View>
            <Input
              label="Reassignment Note (optional)"
              value={reassignNote}
              onChangeText={setReassignNote}
              multiline
              placeholder="Optional reason for reassignment..."
            />
            <Button
              label="Confirm Reassignment"
              fullWidth
              disabled={busyId === liveReassignVisit.id}
              loading={busyId === liveReassignVisit.id}
              accentColor={accent}
              style={{ marginTop: 8 }}
              onPress={handleReassignSubmit}
            />
          </View>
        ) : null}
      </BottomSheet>

      {/* Reschedule Visit Sheet */}
      <BottomSheet
        visible={Boolean(liveReschedVisit)}
        title="Reschedule Field Visit"
        onClose={() => {
          if (liveReschedVisit && busyId === liveReschedVisit.id) return;
          setReschedVisitId(null);
        }}
      >
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { marginTop: 0 }]}>New Date *</Text>
            <DatePickerField
              value={reschedDate}
              onChange={(d) => {
                setReschedDate(d);
                if (reschedError) setReschedError('');
              }}
              accentColor={accent}
              timeZone={tenant?.timezone}
              allowClear={false}
              accessibilityLabel="Reschedule date"
            />
          </View>
          <Input
            label="New Time (HH:MM) *"
            value={reschedTime}
            onChangeText={(val) => {
              setReschedTime(val);
              if (reschedError) setReschedError('');
            }}
            placeholder="15:00"
            containerStyle={{ flex: 1 }}
          />
        </View>
        <Input
          label="Reschedule Note (optional)"
          value={reschedReason}
          onChangeText={setReschedReason}
          multiline
          placeholder="Reason or updated agenda..."
          containerStyle={{ marginTop: 12 }}
        />
        {reschedError ? <Text style={[styles.errorText, { marginTop: 8 }]}>{reschedError}</Text> : null}
        <Button
          label="Save New Schedule"
          fullWidth
          disabled={Boolean(liveReschedVisit && busyId === liveReschedVisit.id)}
          loading={Boolean(liveReschedVisit && busyId === liveReschedVisit.id)}
          accentColor={accent}
          style={{ marginTop: 16 }}
          onPress={handleRescheduleSubmit}
        />
      </BottomSheet>

      {/* Cancel Visit Sheet */}
      <BottomSheet
        visible={Boolean(liveCancelVisit)}
        title="Cancel Field Visit"
        onClose={() => {
          if (liveCancelVisit && busyId === liveCancelVisit.id) return;
          setCancelVisitId(null);
        }}
      >
        <Input
          label="Cancellation Reason *"
          value={cancelReason}
          onChangeText={(val) => {
            setCancelReason(val);
            if (cancelError) setCancelError('');
          }}
          multiline
          placeholder="e.g. Client unavailable, meeting moved to next week..."
        />
        {cancelError ? <Text style={[styles.errorText, { marginTop: 8 }]}>{cancelError}</Text> : null}
        <Button
          label="Confirm Cancel Visit"
          variant="danger"
          fullWidth
          disabled={Boolean(liveCancelVisit && busyId === liveCancelVisit.id)}
          loading={Boolean(liveCancelVisit && busyId === liveCancelVisit.id)}
          style={{ marginTop: 16 }}
          onPress={handleCancelSubmit}
        />
      </BottomSheet>

      {/* Complete Stop Outcome & Remarks Sheet */}
      <BottomSheet
        visible={Boolean(completingStop)}
        title="Complete Stop"
        onClose={() => {
          if (completingStop && stopBusyId === completingStop.stopId) return;
          setCompletingStop(null);
          setStopCompleteError('');
        }}
      >
        {completingStop ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.meta}>
              {completingStop.customerName} •{' '}
              <Text style={styles.bold}>
                Stop {completingStop.sequence}: {completingStop.locationName}
              </Text>
            </Text>
            <Text style={styles.label}>Stop Outcome *</Text>
            <View style={styles.chips}>
              {(['Task Completed', ...VISIT_OUTCOME_OPTIONS] as const).map((opt) => (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setStopOutcome(opt);
                    if (stopCompleteError) setStopCompleteError('');
                  }}
                  style={[
                    styles.smallChip,
                    stopOutcome === opt && { backgroundColor: accent, borderColor: accent },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallChipText,
                      stopOutcome === opt && { color: COLORS.white },
                    ]}
                  >
                    {opt}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Input
              label="Outcome"
              value={stopOutcome}
              onChangeText={(txt) => {
                setStopOutcome(txt);
                if (stopCompleteError) setStopCompleteError('');
              }}
              placeholder="Enter stop outcome..."
            />
            <Input
              label="Remarks (optional)"
              value={stopRemarks}
              onChangeText={setStopRemarks}
              multiline
              placeholder="Optional stop notes..."
            />
            {stopCompleteError ? <Text style={styles.errorText}>{stopCompleteError}</Text> : null}
            <View style={styles.btnWrap}>
              <Button
                label="Cancel"
                size="sm"
                variant="outline"
                disabled={stopBusyId === completingStop.stopId}
                onPress={() => {
                  setCompletingStop(null);
                  setStopCompleteError('');
                }}
              />
              <Button
                label="Complete Stop"
                size="sm"
                variant="success"
                disabled={stopBusyId === completingStop.stopId}
                loading={stopBusyId === completingStop.stopId}
                onPress={handleConfirmCompleteStop}
              />
            </View>
          </View>
        ) : null}
      </BottomSheet>

      {/* Cancel Travel Segment Sheet */}
      <BottomSheet
        visible={Boolean(cancelTravelId)}
        title="Cancel Travel Segment"
        onClose={() => {
          setCancelTravelId(null);
          setCancelTravelReason('');
          setCancelTravelError('');
        }}
      >
        <View style={{ gap: 10 }}>
          <Input
            label="Reason *"
            placeholder="Why are you cancelling this travel segment?"
            value={cancelTravelReason}
            onChangeText={(txt) => {
              setCancelTravelReason(txt);
              if (cancelTravelError) setCancelTravelError('');
            }}
          />
          {cancelTravelError ? <Text style={styles.errorText}>{cancelTravelError}</Text> : null}
          <Button
            label="Confirm Cancel Travel"
            variant="danger"
            onPress={handleCancelTravelSubmit}
          />
        </View>
      </BottomSheet>

      {/* Audit History Sheet */}
      <BottomSheet
        visible={Boolean(liveHistoryVisit)}
        title="Visit Audit History"
        onClose={() => setHistoryVisitId(null)}
      >
        <View style={{ gap: 8 }}>
          {(liveHistoryVisit?.auditHistory ?? []).map((entry, idx) => (
            <View key={`${entry.at}-${idx}`} style={styles.auditItem}>
              <Text style={styles.auditTitle}>
                {entry.action} • {entry.by}
              </Text>
              <Text style={styles.meta}>
                {entry.at}
                {entry.details ? ` • ${entry.details}` : ''}
              </Text>
            </View>
          ))}
        </View>
      </BottomSheet>

      {/* Employee Filter Selector Sheet */}
      <BottomSheet
        visible={empPickerOpen}
        title="Filter by Employee"
        onClose={() => setEmpPickerOpen(false)}
      >
        <Input
          placeholder="Search employee or role..."
          value={empFilterSearch}
          onChangeText={setEmpFilterSearch}
          leftIcon={<Search size={15} color={COLORS.textPlaceholder} />}
          containerStyle={{ marginBottom: 10 }}
        />
        <View style={{ gap: 6 }}>
          <Pressable
            onPress={() => {
              setEmployeeFilter('All');
              setEmpPickerOpen(false);
            }}
            style={[
              styles.optionRow,
              employeeFilter === 'All' && { borderColor: accent, backgroundColor: accentSoft },
            ]}
          >
            <Text style={styles.auditTitle}>All Employees</Text>
          </Pressable>
          {employeeFilterOptions.map((emp) => (
            <Pressable
              key={emp.id}
              onPress={() => {
                setEmployeeFilter(emp.id);
                setEmpPickerOpen(false);
              }}
              style={[
                styles.optionRow,
                employeeFilter === emp.id && { borderColor: accent, backgroundColor: accentSoft },
              ]}
            >
              <Text style={styles.auditTitle}>{emp.name}</Text>
              <Text style={styles.meta}>{emp.roleLabel}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      {/* Branch Filter Selector Sheet */}
      <BottomSheet
        visible={branchPickerOpen}
        title="Filter by Branch"
        onClose={() => setBranchPickerOpen(false)}
      >
        <View style={{ gap: 6 }}>
          <Pressable
            onPress={() => {
              setBranchFilter('All');
              setBranchPickerOpen(false);
            }}
            style={[
              styles.optionRow,
              branchFilter === 'All' && { borderColor: accent, backgroundColor: accentSoft },
            ]}
          >
            <Text style={styles.auditTitle}>All Branches</Text>
          </Pressable>
          {(tenant?.branches ?? []).map((br) => (
            <Pressable
              key={br.id}
              onPress={() => {
                setBranchFilter(br.id);
                setBranchPickerOpen(false);
              }}
              style={[
                styles.optionRow,
                branchFilter === br.id && { borderColor: accent, backgroundColor: accentSoft },
              ]}
            >
              <Text style={styles.auditTitle}>{br.name}</Text>
              <Text style={styles.meta}>{br.city}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  gateBanner: {
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.warningSoft,
    borderWidth: 1,
    borderColor: '#FCD34D',
    gap: 10,
  },
  gateText: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.warningFg, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  miniLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginBottom: 4 },
  filterBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    maxWidth: '48%',
  },
  selectorText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary, flexShrink: 1 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  purpose: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary, marginTop: 8, lineHeight: 18 },
  gps: { fontSize: 11, fontWeight: '600', marginTop: 6 },
  outcomeText: { fontSize: 11, fontWeight: '600', color: COLORS.successFg, marginTop: 4 },
  mapLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  mapLinkText: { fontSize: 11, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: SPACING.md },
  btnWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  detailBox: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 4,
  },
  detailRow: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, lineHeight: 17 },
  bold: { fontWeight: '700', color: COLORS.textPrimary },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  segmentText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 12 },
  switchLabel: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading },
  auditItem: { padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle },
  auditTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  optionRow: {
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  errorText: { fontSize: 11, fontWeight: '600', color: COLORS.dangerFg },
  journeyCard: { padding: SPACING.md, gap: SPACING.sm },
  journeyTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  journeyMetricsRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: 4 },
  journeyMetric: {
    flex: 1,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  journeyMetricLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  journeyMetricVal: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  journeyMetricSub: { fontSize: 9, color: COLORS.textPlaceholder, marginTop: 1 },
  expandableSection: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingTop: SPACING.xs + 2,
  },
  expandableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  expandableTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textHeading },
  travelSegInlineCard: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 3,
  },
  activeTravelBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  activeTravelText: { flex: 1, fontSize: 11, fontWeight: '600', color: COLORS.warningFg },
  sectionSubheading: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary, marginTop: 4 },
  travelSegCard: { padding: SPACING.sm + 2, gap: 4 },
  travelSegTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  travelSegMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
