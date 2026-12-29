import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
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
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendAttendancePayload,
  type BackendCustomerPayload,
  type BackendFieldVisitPayload,
  backendAttendanceToFrontend,
  backendCustomerToFrontend,
  backendVisitToFrontend,
  userAccountToEmployeeFallback,
} from '@/services/crmMapper';
import {
  type BackendUserPayload,
  backendUserToEmployeeRecord,
} from '@/services/rbacMapper';
import {
  AttendanceRecord,
  CustomerRecord,
  EmployeeRecord,
  FieldVisitRecord,
  FieldVisitStop,
  RoleCategory,
} from '@/types/erp';
import {
  captureBrowserGps,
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

const SALES_ELIGIBLE_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'field_sales_manager',
  'sales_manager',
  'store_sales_executive',
  'store_manager',
];

function getEffectiveStatus(v: FieldVisitRecord): FieldVisitRecord['status'] {
  if (v.status === 'Planned' && v.plannedDate < getTodayIsoDate()) {
    return 'Missed';
  }
  return v.status;
}

function statusPillTone(st: FieldVisitRecord['status']) {
  if (st === 'Completed') return 'success';
  if (st === 'Cancelled' || st === 'Missed') return 'danger';
  if (st === 'In Progress') return 'warning';
  return 'info';
}

export const VisitsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, scopeOf, hasCapability, directReportIds } = usePermissions();

  const [scopedVisits, setScopedVisits] = useState<FieldVisitRecord[]>([]);
  const [allAttendance, setAllAttendance] = useState<AttendanceRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingVisit, setEditingVisit] = useState<FieldVisitRecord | null>(null);
  const [viewVisit, setViewVisit] = useState<FieldVisitRecord | null>(null);
  const [selectedVisit, setSelectedVisit] = useState<FieldVisitRecord | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<FieldVisitRecord | null>(null);
  const [reassignTarget, setReassignTarget] = useState<FieldVisitRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FieldVisitRecord | null>(null);

  const [rescheduleDate, setRescheduleDate] = useState(getTodayIsoDate);
  const [rescheduleTime, setRescheduleTime] = useState('15:00');
  const [rescheduleRemarks, setRescheduleRemarks] = useState('');
  const [reassignEmpId, setReassignEmpId] = useState('');
  const [reassignNote, setReassignNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  const [outcomeInput, setOutcomeInput] = useState('Order Discussed');
  const [remarksInput, setRemarksInput] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [nextFollowUpDate, setNextFollowUpDate] = useState(getTodayIsoDate);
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

  const canViewVisits = can('visits', 'view') && !isUnpermittedAdmin;
  const visitScope = scopeOf('visits');
  const isOwnView = visitScope === 'own';

  const loadVisitsData = useCallback(async () => {
    if (!canViewVisits) return;
    try {
      const todayIso = getTodayIsoDate();
      const [visRes, attRes, custRes, userRes] = await Promise.all([
        apiRequest<{ items: BackendFieldVisitPayload[] }>('/visits?pageSize=100'),
        apiRequest<{ items: BackendAttendancePayload[] }>(
          `/attendance?date=${todayIso}&pageSize=50`
        ).catch(() => ({ items: [] as BackendAttendancePayload[] })),
        apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
          items: [] as BackendCustomerPayload[],
        })),
        apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
          items: [] as BackendUserPayload[],
        })),
      ]);

      setScopedVisits((visRes.items ?? []).map(backendVisitToFrontend));
      setAllAttendance((attRes.items ?? []).map(backendAttendanceToFrontend));
      setCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
      const emps = (userRes.items ?? []).map((u) => backendUserToEmployeeRecord(u));
      if (emps.length === 0 && user) emps.push(userAccountToEmployeeFallback(user));
      setEmployees(emps);
    } catch (err) {
      addToast({
        title: 'Failed to load field visits',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  }, [canViewVisits, addToast, user]);

  useEffect(() => {
    loadVisitsData();
  }, [loadVisitsData]);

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
    customerId: '',
    employeeId: user?.id ?? '',
    purposeCategory: 'Product Demonstration' as string,
    customPurpose: '',
    instructions: '',
    plannedDate: getTodayIsoDate(),
    plannedTime: '14:30',
    remarks: '',
    startLocationName: '',
    stopInputs: [] as Array<{ locationName: string; taskTitle: string }>,
  });
  const [completingStop, setCompletingStop] = useState<{
    visit: FieldVisitRecord;
    stop: FieldVisitStop;
  } | null>(null);
  const [stopOutcome, setStopOutcome] = useState('Task Completed');
  const [stopRemarks, setStopRemarks] = useState('');
  const [breakLabel, setBreakLabel] = useState<'Lunch Break' | 'Tea / Short Break'>('Lunch Break');

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedVisits.filter((v) => {
      const effStatus = getEffectiveStatus(v);
      if (branchFilter !== 'all' && v.branchId !== branchFilter) return false;
      if (dateFilter && v.plannedDate !== dateFilter) return false;
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (q) {
        const match =
          v.customerName.toLowerCase().includes(q) ||
          v.employeeName.toLowerCase().includes(q) ||
          v.purpose.toLowerCase().includes(q) ||
          v.mapZone.label.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [scopedVisits, branchFilter, dateFilter, statusFilter, searchQuery]);

  const customerOptions = useMemo(
    () =>
      permittedCustomers.map((c) => ({
        value: c.id,
        label: c.businessName,
        sublabel: [c.city, c.address].filter(Boolean).join(' • '),
      })),
    [permittedCustomers]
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

  const getVisitCoordinates = (v: FieldVisitRecord) => v.coordinates;

  const selectedCustomerObj = customers.find((c) => c.id === newForm.customerId);

  const openPlanDrawer = (existing?: FieldVisitRecord) => {
    if (existing) {
      const matchedCat = VISIT_PURPOSE_OPTIONS.find((p) => p === existing.purpose);
      setEditingVisit(existing);
      setNewForm({
        customerId: existing.customerId || (permittedCustomers[0]?.id ?? ''),
        employeeId: existing.employeeId,
        purposeCategory: matchedCat ?? 'Other',
        customPurpose: matchedCat ? '' : existing.purpose,
        instructions: existing.instructions ?? '',
        plannedDate: existing.plannedDate,
        plannedTime: existing.plannedTime,
        remarks: existing.remarks,
        startLocationName: existing.startLocationName ?? '',
        stopInputs: (existing.stops ?? []).map((s) => ({
          locationName: s.locationName,
          taskTitle: s.taskTitle ?? '',
        })),
      });
    } else {
      setEditingVisit(null);
      setNewForm({
        customerId: permittedCustomers[0]?.id ?? '',
        employeeId: defaultRepId,
        purposeCategory: 'Product Demonstration',
        customPurpose: '',
        instructions: '',
        plannedDate: getTodayIsoDate(),
        plannedTime: '14:30',
        remarks: '',
        startLocationName: '',
        stopInputs: [],
      });
    }
    setDrawerOpen(true);
  };

  const handleQuickCheckIn = async () => {
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const locationStatus = gps.permissionDenied
        ? 'PERMISSION_DENIED'
        : gps.unavailable
        ? 'GPS_UNAVAILABLE'
        : 'VERIFIED';
      await apiRequest('/attendance/check-in', {
        method: 'POST',
        body: {
          date: getTodayIsoDate(),
          locationStatus,
          lat: gps.coordinates?.lat ?? null,
          lng: gps.coordinates?.lng ?? null,
        },
      });
      await loadVisitsData();
      addToast({ title: 'Checked in for shift', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Check-in failed',
        description: err instanceof ApiError ? err.message : 'Unable to check in.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleCreateOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedPurpose =
      newForm.purposeCategory === 'Other'
        ? newForm.customPurpose.trim()
        : newForm.purposeCategory;
    if (!resolvedPurpose) return;
    if (!editingVisit && visitActionsGated) return;

    setSavingGps(true);
    try {
      const cust = customers.find((c) => c.id === newForm.customerId);
      const emp =
        assignableEmployees.find((x) => x.id === newForm.employeeId) ??
        employees.find((x) => x.id === newForm.employeeId) ??
        user;

      const cleanedStops = newForm.stopInputs
        .map((s) => ({
          locationName: s.locationName.trim(),
          taskTitle: s.taskTitle.trim(),
        }))
        .filter((s) => Boolean(s.locationName))
        .map((s, idx) => ({
          sequenceOrder: idx + 1,
          locationName: s.locationName,
          taskTitle: s.taskTitle || s.locationName,
        }));

      if (editingVisit) {
        if (
          editingVisit.plannedDate !== newForm.plannedDate ||
          editingVisit.plannedTime !== newForm.plannedTime ||
          editingVisit.remarks !== newForm.remarks
        ) {
          await apiRequest(`/visits/${editingVisit.id}/reschedule`, {
            method: 'POST',
            body: {
              plannedDate: newForm.plannedDate,
              plannedTime: newForm.plannedTime,
              remarks: newForm.remarks.trim() || null,
            },
          });
        }
        if (emp.id !== editingVisit.employeeId) {
          await apiRequest(`/visits/${editingVisit.id}/reassign`, {
            method: 'POST',
            body: {
              employeeId: emp.id,
              note: `Updated via edit (${resolvedPurpose})`,
            },
          });
        }
        await loadVisitsData();
        setDrawerOpen(false);
        setEditingVisit(null);
        addToast({ title: 'Field visit updated', tone: 'success' });
        return;
      }

      const zoneX = 25 + ((scopedVisits.length * 19) % 55);
      const zoneY = 25 + ((scopedVisits.length * 23) % 55);
      await apiRequest('/visits', {
        method: 'POST',
        body: {
          entityType: 'CUSTOMER',
          customerId: cust?.id ?? null,
          employeeId: emp.id,
          branchId: emp.branchId || tenant.branches[0]?.id || null,
          purpose: resolvedPurpose,
          instructions: newForm.instructions.trim() || null,
          plannedDate: newForm.plannedDate,
          plannedTime: newForm.plannedTime,
          startLocationName: newForm.startLocationName.trim() || null,
          remarks: newForm.remarks.trim() || null,
          mapZone: {
            x: zoneX,
            y: zoneY,
            label: cust?.city ?? 'Territory Zone',
          },
          ...(cleanedStops.length > 0 ? { stops: cleanedStops } : {}),
        },
      });
      await loadVisitsData();
      setDrawerOpen(false);
      addToast({ title: 'Field visit scheduled', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to save visit',
        description: err instanceof ApiError ? err.message : 'Unable to save field visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartVisit = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const resolvedCoords =
        gps.coordinates ?? visit.coordinates ?? todayMyRecord?.coordinates;
      const locStatus = gps.permissionDenied
        ? 'PERMISSION_DENIED'
        : resolvedCoords
        ? 'VERIFIED'
        : 'GPS_UNAVAILABLE';
      if (!resolvedCoords) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: 'Visit started without live GPS coordinates.',
          tone: 'warning',
        });
      }
      await apiRequest(`/visits/${visit.id}/start`, {
        method: 'POST',
        body: {
          lat: resolvedCoords?.lat ?? null,
          lng: resolvedCoords?.lng ?? null,
          locationStatus: locStatus,
        },
      });
      await loadVisitsData();
      addToast({ title: 'Field visit started', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to start visit',
        description: err instanceof ApiError ? err.message : 'Unable to start visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartStopTravel = async (visit: FieldVisitRecord, stopId: string) => {
    if (visitActionsGpsCheck(visitActionsGated, visit.stops)) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const depCoords = gps.coordinates ?? visit.coordinates ?? todayMyRecord?.coordinates;
      await apiRequest(`/visits/${visit.id}/stops/${stopId}/depart`, {
        method: 'POST',
        body: {
          lat: depCoords?.lat ?? null,
          lng: depCoords?.lng ?? null,
        },
      });
      await loadVisitsData();
    } catch (err) {
      addToast({
        title: 'Failed to start stop travel',
        description: err instanceof ApiError ? err.message : 'Unable to update stop.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  function visitActionsGpsCheck(gated: boolean, stops?: FieldVisitStop[]): boolean {
    return gated || !stops;
  }

  const handleMarkStopArrived = async (visit: FieldVisitRecord, stopId: string) => {
    if (visitActionsGated || !visit.stops) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const arrivalCoords = gps.coordinates ?? visit.coordinates ?? todayMyRecord?.coordinates;
      await apiRequest(`/visits/${visit.id}/stops/${stopId}/arrive`, {
        method: 'POST',
        body: {
          lat: arrivalCoords?.lat ?? null,
          lng: arrivalCoords?.lng ?? null,
        },
      });
      await loadVisitsData();
    } catch (err) {
      addToast({
        title: 'Failed to mark arrival',
        description: err instanceof ApiError ? err.message : 'Unable to update stop.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const openCompleteStopModal = (visit: FieldVisitRecord, stop: FieldVisitStop) => {
    setCompletingStop({ visit, stop });
    setStopOutcome('Task Completed');
    setStopRemarks('');
  };

  const handleConfirmCompleteStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingStop || visitActionsGated || !completingStop.visit.stops) return;
    const { visit, stop } = completingStop;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const completionCoords =
        gps.coordinates ?? stop.arrivalCoordinates ?? visit.coordinates ?? todayMyRecord?.coordinates;
      await apiRequest(`/visits/${visit.id}/stops/${stop.id}/complete`, {
        method: 'POST',
        body: {
          lat: completionCoords?.lat ?? null,
          lng: completionCoords?.lng ?? null,
          outcome: stopOutcome,
          remarks: stopRemarks.trim() || null,
        },
      });
      await loadVisitsData();
      setCompletingStop(null);
      addToast({ title: `Stop ${stop.sequence} completed`, tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to complete stop',
        description: err instanceof ApiError ? err.message : 'Unable to complete stop.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartBreak = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      await apiRequest(`/visits/${visit.id}/breaks`, {
        method: 'POST',
        body: {
          label: breakLabel,
          lat: gps.coordinates?.lat ?? null,
          lng: gps.coordinates?.lng ?? null,
        },
      });
      await loadVisitsData();
    } catch (err) {
      addToast({
        title: 'Failed to start break',
        description: err instanceof ApiError ? err.message : 'Unable to start break.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleEndBreak = async (visit: FieldVisitRecord) => {
    if (visitActionsGated || !visit.breaks) return;
    const activeBreak = visit.breaks.find((b) => !b.endedAt);
    if (!activeBreak) return;
    setSavingGps(true);
    try {
      await apiRequest(`/visits/${visit.id}/breaks/${activeBreak.id}/end`, {
        method: 'POST',
      });
      await loadVisitsData();
    } catch (err) {
      addToast({
        title: 'Failed to end break',
        description: err instanceof ApiError ? err.message : 'Unable to end break.',
        tone: 'error',
      });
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
      const locStatus = gps.permissionDenied
        ? 'PERMISSION_DENIED'
        : gps.coordinates
        ? 'VERIFIED'
        : 'GPS_UNAVAILABLE';
      if (!gps.coordinates && !selectedVisit.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable',
          description: 'Visit completed without live GPS coordinates.',
          tone: 'warning',
        });
      }
      await apiRequest(`/visits/${selectedVisit.id}/complete`, {
        method: 'POST',
        body: {
          outcome: outcomeInput,
          remarks: remarksInput.trim(),
          lat: gps.coordinates?.lat ?? selectedVisit.coordinates?.lat ?? null,
          lng: gps.coordinates?.lng ?? selectedVisit.coordinates?.lng ?? null,
          locationStatus: locStatus,
          followUpRequired,
          nextFollowUpDate: followUpRequired ? nextFollowUpDate : null,
          attachmentName: attachmentName || null,
        },
      });
      await loadVisitsData();
      setSelectedVisit(null);
      setFollowUpRequired(false);
      setAttachmentName('');
      addToast({ title: 'Field visit completed', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to complete visit',
        description: err instanceof ApiError ? err.message : 'Unable to complete visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleRescheduleVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setSavingGps(true);
    try {
      await apiRequest(`/visits/${rescheduleTarget.id}/reschedule`, {
        method: 'POST',
        body: {
          plannedDate: rescheduleDate,
          plannedTime: rescheduleTime,
          remarks: rescheduleRemarks.trim() || null,
        },
      });
      await loadVisitsData();
      setRescheduleTarget(null);
      addToast({ title: 'Visit rescheduled', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Reschedule failed',
        description: err instanceof ApiError ? err.message : 'Unable to reschedule visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleReassignVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignEmpId) return;
    setSavingGps(true);
    try {
      await apiRequest(`/visits/${reassignTarget.id}/reassign`, {
        method: 'POST',
        body: {
          employeeId: reassignEmpId,
          note: reassignNote.trim() || null,
        },
      });
      await loadVisitsData();
      setReassignTarget(null);
      setReassignNote('');
      addToast({ title: 'Visit reassigned', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Reassign failed',
        description: err instanceof ApiError ? err.message : 'Unable to reassign visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleCancelVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    setSavingGps(true);
    try {
      await apiRequest(`/visits/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason.trim() },
      });
      await loadVisitsData();
      setCancelTarget(null);
      setCancelReason('');
      addToast({ title: 'Visit cancelled', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Cancel failed',
        description: err instanceof ApiError ? err.message : 'Unable to cancel visit.',
        tone: 'error',
      });
    } finally {
      setSavingGps(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Customer / Lead',
      'Type',
      'Address',
      'Rep',
      'Purpose',
      'Planned Time',
      'Started At',
      'Completed At',
      'Zone',
      'GPS Status',
      'Coordinates',
      'Status',
      'Outcome / Cancel Reason',
    ];
    const rows = filteredVisits.map((v) => {
      const coords = getVisitCoordinates(v);
      return [
        v.plannedDate,
        v.customerName,
        v.entityType === 'lead' ? 'Lead' : 'Customer',
        v.customerAddress ?? '',
        v.employeeName,
        v.purpose,
        v.plannedTime,
        v.startedAt ?? '',
        v.actualTime ?? '',
        v.mapZone.label,
        v.locationStatus ?? (coords ? 'Verified' : ''),
        coords ? `${coords.lat}, ${coords.lng}` : '',
        getEffectiveStatus(v),
        v.status === 'Cancelled'
          ? v.cancelReason ?? ''
          : v.outcome
            ? `${v.outcome}${v.remarks ? ` - ${v.remarks}` : ''}`
            : v.remarks,
      ];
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
    a.download = `field-visits-report-${dateFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const missedCount = filteredVisits.filter((v) => getEffectiveStatus(v) === 'Missed').length;
  const cancelledCount = filteredVisits.filter((v) => getEffectiveStatus(v) === 'Cancelled').length;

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
          label="Today's Visits"
          value={filteredVisits.filter((v) => v.plannedDate === getTodayIsoDate()).length}
          subtitle={`${filteredVisits.length} total in scope (${visitScope ?? 'own'})`}
          icon={<MapPin className="w-4 h-4" />}
        />
        <StatCard
          label="In Progress"
          value={filteredVisits.filter((v) => getEffectiveStatus(v) === 'In Progress').length}
          deltaTone="warning"
          icon={<Clock className="w-4 h-4" />}
        />
        <StatCard
          label="Completed"
          value={filteredVisits.filter((v) => getEffectiveStatus(v) === 'Completed').length}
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

      {/* Visit History Table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Scheduled & Completed Visits</CardTitle>
            <CardDescription>View visit details, start/complete on-site visits with GPS, or manage schedules</CardDescription>
          </div>
        </CardHeader>
        {filteredVisits.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<MapPin className="w-6 h-6" />}
              title={scopedVisits.length === 0 ? 'No visits scheduled' : 'No visits match filters'}
              description={scopedVisits.length === 0 ? 'Plan a field visit to start tracking outcomes.' : 'Adjust search, employee, branch, date, or status filters.'}
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Rep</th>
                  <th className="py-3 px-4">Schedule</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredVisits.map((v) => {
                  const effStatus = getEffectiveStatus(v);
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{v.customerName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{v.purpose}</p>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                        {v.employeeName}
                      </td>
                      <td className="py-3 px-4 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                        {v.plannedDate} {v.plannedTime}
                      </td>
                      <td className="py-3 px-4 text-[13px] text-slate-600 max-w-[200px] truncate">
                        {v.customerAddress || v.mapZone.label}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusPill tone={statusPillTone(effStatus)}>
                          {effStatus}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setViewVisit(v)}
                          title="View Visit Details"
                          aria-label={`View visit for ${v.customerName}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Plan / Edit Visit Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setEditingVisit(null);
        }}
        title={editingVisit ? 'Edit Field Visit' : 'Plan Field Visit'}
      >
        <form onSubmit={handleCreateOrUpdate} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Select Customer</label>
            <SearchableSelect
              fullWidth
              value={newForm.customerId}
              onChange={(val) =>
                setNewForm({
                  ...newForm,
                  customerId: val === 'all' ? (permittedCustomers[0]?.id ?? '') : val,
                })
              }
              options={customerOptions}
              allLabel="Select Customer"
              searchPlaceholder="Search customer name or city..."
              ariaLabel="Select customer for field visit"
            />
          </div>

          {/* Auto-populated Address & Contact */}
          {selectedCustomerObj && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-0.5">
              <p className="font-semibold text-slate-800">
                Address: {selectedCustomerObj.address || selectedCustomerObj.city}
              </p>
              <p className="text-slate-600">
                Contact: {selectedCustomerObj.contactPerson} • {selectedCustomerObj.phone}
              </p>
            </div>
          )}

          {showManagerTerritoryView && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Assign Representative</label>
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
                allLabel="Select Representative"
                searchPlaceholder="Search employee name or role..."
                ariaLabel="Assign representative for field visit"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Visit Purpose *</label>
            <select
              value={newForm.purposeCategory}
              onChange={(e) => setNewForm({ ...newForm, purposeCategory: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {VISIT_PURPOSE_OPTIONS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            {newForm.purposeCategory === 'Other' && (
              <input
                required
                type="text"
                value={newForm.customPurpose}
                onChange={(e) => setNewForm({ ...newForm, customPurpose: e.target.value })}
                placeholder="Specify visit purpose..."
                className="w-full h-9 px-3 rounded-lg border border-slate-200 mt-2"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Planned Date *</label>
              <input type="date" required value={newForm.plannedDate} onChange={(e) => setNewForm({ ...newForm, plannedDate: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Planned Time *</label>
              <input type="time" required value={newForm.plannedTime} onChange={(e) => setNewForm({ ...newForm, plannedTime: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Visit Instructions</label>
            <textarea
              rows={2}
              value={newForm.instructions}
              onChange={(e) => setNewForm({ ...newForm, instructions: e.target.value })}
              placeholder="Specific checklist, samples, or pricing sheets to carry..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>

          {/* Multi-Stop Route (Optional) */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-800 text-xs">Multi-Stop Route (Optional)</p>
                <p className="text-[11px] text-slate-500">
                  Add start location & ordered villages/stops to track departure and arrival GPS per leg
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setNewForm((f) => ({
                    ...f,
                    stopInputs: [...f.stopInputs, { locationName: '', taskTitle: '' }],
                  }))
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add Stop
              </Button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Start Location (Origin)
              </label>
              <input
                type="text"
                value={newForm.startLocationName}
                onChange={(e) =>
                  setNewForm({ ...newForm, startLocationName: e.target.value })
                }
                placeholder="e.g. Karimnagar"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
            {newForm.stopInputs.length > 0 && (
              <div className="space-y-2">
                {newForm.stopInputs.map((stopVal, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="text-[11px] font-mono font-semibold text-slate-500 w-14 shrink-0">
                      Stop {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={stopVal.locationName}
                      onChange={(e) => {
                        const next = [...newForm.stopInputs];
                        next[idx] = { ...next[idx], locationName: e.target.value };
                        setNewForm({ ...newForm, stopInputs: next });
                      }}
                      placeholder={`Location (e.g. ${idx === 0 ? 'Vemulavada' : idx === 1 ? 'Kondagattu' : 'Next Village'})`}
                      className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setNewForm((f) => ({
                          ...f,
                          stopInputs: f.stopInputs.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label={`Remove Stop ${idx + 1}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Remarks</label>
            <textarea rows={2} value={newForm.remarks} onChange={(e) => setNewForm({ ...newForm, remarks: e.target.value })} className="w-full p-2.5 rounded-lg border border-slate-200" />
          </div>

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={savingGps}>
              {savingGps ? 'Capturing GPS...' : editingVisit ? 'Save Changes' : 'Schedule Visit'}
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
                const totalOnSiteMins = stops.reduce((sum, s) => sum + (s.onSiteMinutes ?? 0), 0);
                const totalBreakMins = breaks.reduce((sum, b) => sum + (b.durationMinutes ?? 0), 0);
                const activeBreak = breaks.find((b) => !b.endedAt);
                const hasActiveStop = stops.some(
                  (s) => s.status === 'In Transit' || s.status === 'Arrived'
                );

                return (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <p className="font-semibold text-slate-800">
                        Route Stops ({stops.filter((s) => s.status === 'Completed').length}/{stops.length} Completed)
                      </p>
                      {liveVisit.startLocationName && (
                        <span className="text-slate-500">From: {liveVisit.startLocationName}</span>
                      )}
                    </div>

                    {/* Efficiency Summary Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Distance</p>
                        <p className="font-mono font-semibold text-slate-800">{totalDistKm.toFixed(2)} km</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Travel Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalTravelMins}m</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">On-Site Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalOnSiteMins}m</p>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/70">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400">Break Time</p>
                        <p className="font-mono font-semibold text-slate-800">{totalBreakMins}m</p>
                      </div>
                    </div>

                    {/* Optional Break Controls */}
                    {liveVisit.employeeId === user.id && effStatus === 'In Progress' && (
                      <div className="p-2.5 rounded-lg border border-amber-200/80 bg-amber-50/60 flex items-center justify-between gap-2 flex-wrap">
                        {activeBreak ? (
                          <>
                            <div className="flex items-center gap-2 text-amber-900">
                              <Coffee className="w-4 h-4 text-amber-700" />
                              <span>
                                On <strong>{activeBreak.label}</strong> since{' '}
                                <span className="font-mono">{activeBreak.startedAt}</span>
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
                              <div className="flex items-center gap-2">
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
                          stop.status === 'Completed'
                            ? 'success'
                            : stop.status === 'Arrived'
                              ? 'info'
                              : stop.status === 'In Transit'
                                ? 'warning'
                                : 'neutral';
                        return (
                          <div
                            key={stop.id}
                            className="p-2.5 rounded-lg border border-slate-200/80 bg-slate-50/70 flex items-start justify-between gap-2 flex-wrap"
                          >
                            <div className="space-y-1 flex-1 min-w-[200px]">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-semibold text-slate-500">
                                  #{stop.sequence}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {stop.locationName}
                                </span>
                                <StatusPill tone={stopTone} hideIcon>
                                  {stop.status}
                                </StatusPill>
                              </div>
                              {stop.taskTitle && (
                                <p className="text-[11px] font-medium text-slate-700">
                                  Task: {stop.taskTitle}
                                </p>
                              )}
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                {stop.departedAt && <span>Departed: {stop.departedAt}</span>}
                                {stop.arrivedAt && <span>• Reached: {stop.arrivedAt}</span>}
                                {stop.completedAt && <span>• Completed: {stop.completedAt}</span>}
                                {stop.distanceKm !== undefined && (
                                  <span className="font-mono text-slate-700">
                                    • {stop.distanceKm} km
                                  </span>
                                )}
                                {stop.travelMinutes !== undefined && (
                                  <span>• Travel: {stop.travelMinutes}m</span>
                                )}
                                {stop.onSiteMinutes !== undefined && (
                                  <span>• On-site: {stop.onSiteMinutes}m</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                {stop.departureCoordinates && (
                                  <a
                                    href={getGoogleMapsPointUrl(stop.departureCoordinates)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-600 font-mono hover:underline"
                                  >
                                    Dep GPS: Lat {stop.departureCoordinates.lat.toFixed(5)}, Lng{' '}
                                    {stop.departureCoordinates.lng.toFixed(5)}
                                  </a>
                                )}
                                {stop.arrivalCoordinates && (
                                  <a
                                    href={getGoogleMapsPointUrl(stop.arrivalCoordinates)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-600 font-mono hover:underline"
                                  >
                                    Arr GPS: Lat {stop.arrivalCoordinates.lat.toFixed(5)}, Lng{' '}
                                    {stop.arrivalCoordinates.lng.toFixed(5)}
                                  </a>
                                )}
                                {stop.completionCoordinates && (
                                  <a
                                    href={getGoogleMapsPointUrl(stop.completionCoordinates)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-indigo-600 font-mono hover:underline"
                                  >
                                    Done GPS: Lat {stop.completionCoordinates.lat.toFixed(5)}, Lng{' '}
                                    {stop.completionCoordinates.lng.toFixed(5)}
                                  </a>
                                )}
                              </div>
                              {(stop.outcome || stop.remarks) && (
                                <p className="text-[11px] text-emerald-700">
                                  {stop.outcome}
                                  {stop.remarks ? ` — ${stop.remarks}` : ''}
                                </p>
                              )}
                            </div>
                            {liveVisit.employeeId === user.id &&
                              effStatus === 'In Progress' &&
                              !activeBreak && (
                                <div className="flex items-center gap-1.5">
                                  {stop.status === 'Pending' && !hasActiveStop && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={visitActionsGated || savingGps}
                                      onClick={() => handleStartStopTravel(liveVisit, stop.id)}
                                    >
                                      <Play className="w-3.5 h-3.5" /> Start Travel
                                    </Button>
                                  )}
                                  {stop.status === 'In Transit' && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={visitActionsGated || savingGps}
                                      onClick={() => handleMarkStopArrived(liveVisit, stop.id)}
                                    >
                                      <MapPin className="w-3.5 h-3.5" /> Mark Reached
                                    </Button>
                                  )}
                                  {stop.status === 'Arrived' && (
                                    <Button
                                      size="sm"
                                      disabled={visitActionsGated || savingGps}
                                      onClick={() => openCompleteStopModal(liveVisit, stop)}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete Task
                                    </Button>
                                  )}
                                </div>
                              )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Recorded Breaks */}
                    {breaks.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <p className="text-[11px] font-semibold text-slate-600">Breaks</p>
                        {breaks.map((b) => (
                          <div
                            key={b.id}
                            className="text-[11px] text-slate-600 flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70"
                          >
                            <span>{b.label}</span>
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
                        setNextFollowUpDate(getTodayIsoDate());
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

              {/* Audit History Timeline */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Audit & Activity History
                </h4>
                {(!viewVisit.auditHistory || viewVisit.auditHistory.length === 0) ? (
                  <p className="text-xs text-slate-500">Initial schedule recorded ({viewVisit.plannedDate} {viewVisit.plannedTime}).</p>
                ) : (
                  <div className="space-y-2">
                    {viewVisit.auditHistory.map((h, i) => (
                      <div key={i} className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white">
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="font-semibold text-slate-800">{h.action}</span>
                          <span className="font-mono">{h.at}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5">By {h.by}{h.details ? ` — ${h.details}` : ''}</p>
                      </div>
                    ))}
                  </div>
                )}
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

      {/* Complete Stop Task Drawer */}
      <Drawer
        open={Boolean(completingStop)}
        onClose={() => setCompletingStop(null)}
        title={`Complete Stop #${completingStop?.stop.sequence ?? ''} — ${completingStop?.stop.locationName ?? ''}`}
        subtitle={completingStop?.stop.taskTitle || completingStop?.visit.customerName}
      >
        <form onSubmit={handleConfirmCompleteStop} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Task Outcome *</label>
            <select
              value={stopOutcome}
              onChange={(e) => setStopOutcome(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Task Completed">Task Completed</option>
              <option value="Order Booked">Order Booked</option>
              <option value="Payment Collected">Payment Collected</option>
              <option value="Sample Approved">Sample Approved</option>
              <option value="Follow-Up Needed">Follow-Up Needed</option>
              <option value="Customer Unavailable">Customer Unavailable</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Task Completion Details / Remarks *
            </label>
            <textarea
              rows={3}
              required
              value={stopRemarks}
              onChange={(e) => setStopRemarks(e.target.value)}
              placeholder="Enter details of work completed at this stop..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={savingGps}>
              Save & Complete Task
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
