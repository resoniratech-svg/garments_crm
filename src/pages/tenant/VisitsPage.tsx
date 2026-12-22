import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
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
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { FieldVisitAuditEntry, FieldVisitRecord, RoleCategory } from '@/types/erp';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, INITIAL_VISITS } from '@/data/crmOpsData';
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
  if (v.status === 'Planned' && v.plannedDate < CRM_TODAY_DATE) {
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
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const allVisits = useAppStore((s) => s.tenantVisits[s.activeTenantId] ?? []);
  const allAttendance = useAppStore((s) => s.tenantAttendance[s.activeTenantId] ?? []);
  const checkInAttendance = useAppStore((s) => s.checkInAttendance);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertFieldVisit = useAppStore((s) => s.upsertFieldVisit);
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
    customerId: customers[0]?.id ?? '',
    employeeId: user?.id ?? '',
    purposeCategory: 'Product Demonstration' as string,
    customPurpose: '',
    instructions: '',
    plannedDate: CRM_TODAY_DATE,
    plannedTime: '14:30',
    remarks: '',
  });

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

  const currentTimeHHMM = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  };

  const makeAuditEntry = (action: string, details?: string): FieldVisitAuditEntry => ({
    at: `${CRM_TODAY_DATE} ${currentTimeHHMM()}`,
    by: user.name,
    action,
    details,
  });

  const getVisitCoordinates = (v: FieldVisitRecord) =>
    v.coordinates ??
    INITIAL_VISITS[activeTenantId]?.find((seed) => seed.id === v.id)?.coordinates;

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
      });
    } else {
      setEditingVisit(null);
      setNewForm({
        customerId: permittedCustomers[0]?.id ?? '',
        employeeId: defaultRepId,
        purposeCategory: 'Product Demonstration',
        customPurpose: '',
        instructions: '',
        plannedDate: CRM_TODAY_DATE,
        plannedTime: '14:30',
        remarks: '',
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

      if (editingVisit) {
        const updated: FieldVisitRecord = {
          ...editingVisit,
          entityType: 'customer',
          customerId: cust?.id ?? editingVisit.customerId,
          leadId: undefined,
          customerName: cust?.businessName ?? editingVisit.customerName,
          customerAddress: cust?.address || cust?.city || editingVisit.customerAddress,
          customerPhone: cust?.phone || editingVisit.customerPhone,
          employeeId: emp.id,
          employeeName: emp.name,
          branchId: emp.branchId ?? editingVisit.branchId,
          purpose: resolvedPurpose,
          instructions: newForm.instructions.trim() || undefined,
          plannedDate: newForm.plannedDate,
          plannedTime: newForm.plannedTime,
          remarks: newForm.remarks,
          status: 'Planned',
          auditHistory: [
            ...(editingVisit.auditHistory ?? []),
            makeAuditEntry('Edited', `${resolvedPurpose} • ${newForm.plannedDate} ${newForm.plannedTime}`),
          ],
        };
        upsertFieldVisit(updated, false);
        setDrawerOpen(false);
        setEditingVisit(null);
        return;
      }

      const zoneX = 25 + ((allVisits.length * 19) % 55);
      const zoneY = 25 + ((allVisits.length * 23) % 55);
      const gps = await captureBrowserGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.permissionDenied
        ? 'Permission Denied'
        : gps.coordinates
          ? 'Verified'
          : 'GPS Unavailable';

      const visit: FieldVisitRecord = {
        id: `${activeTenantId}-vis-${Date.now().toString(36)}`,
        entityType: 'customer',
        customerId: cust?.id ?? 'direct',
        customerName: cust?.businessName ?? 'Prospect Site',
        customerAddress: cust?.address || cust?.city,
        customerPhone: cust?.phone,
        employeeId: emp.id,
        employeeName: emp.name,
        branchId: emp.branchId ?? tenant.branches[0]?.id ?? '',
        purpose: resolvedPurpose,
        instructions: newForm.instructions.trim() || undefined,
        plannedDate: newForm.plannedDate,
        plannedTime: newForm.plannedTime,
        remarks: newForm.remarks,
        status: 'Planned',
        mapZone: {
          x: zoneX,
          y: zoneY,
          label: cust?.city ?? 'Territory Zone',
        },
        coordinates: gps.coordinates,
        locationStatus: locStatus,
        auditHistory: [
          makeAuditEntry('Scheduled', `Assigned to ${emp.name} for ${newForm.plannedDate} ${newForm.plannedTime}`),
        ],
      };
      upsertFieldVisit(visit, true);
      setDrawerOpen(false);
    } finally {
      setSavingGps(false);
    }
  };

  const handleStartVisit = async (visit: FieldVisitRecord) => {
    if (visitActionsGated) return;
    setSavingGps(true);
    try {
      const gps = await captureBrowserGps();
      const locStatus: FieldVisitRecord['locationStatus'] = gps.permissionDenied
        ? 'Permission Denied'
        : gps.coordinates
          ? 'Verified'
          : 'GPS Unavailable';
      if (!gps.coordinates) {
        addToast({
          title: gps.permissionDenied ? 'Location permission denied' : 'GPS unavailable on device',
          description: 'Visit started without live GPS coordinates.',
          tone: 'warning',
        });
      }
      const startedTime = currentTimeHHMM();
      upsertFieldVisit(
        {
          ...visit,
          status: 'In Progress',
          startedAt: startedTime,
          startCoordinates: gps.coordinates ?? visit.coordinates,
          coordinates: gps.coordinates ?? visit.coordinates,
          locationStatus: locStatus,
          auditHistory: [
            ...(visit.auditHistory ?? []),
            makeAuditEntry('Checked In / Started', `Arrival at ${startedTime} (${locStatus})`),
          ],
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
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Today's Visits"
          value={filteredVisits.filter((v) => v.plannedDate === CRM_TODAY_DATE).length}
          subtitle={`${filteredVisits.length} total in scope (${visitScope ?? 'own'})`}
          icon={<MapPin className="w-4 h-4" />}
        />
        <StatCard
          label="Planned"
          value={filteredVisits.filter((v) => getEffectiveStatus(v) === 'Planned').length}
          icon={<CalendarClock className="w-4 h-4" />}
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
          const effStatus = getEffectiveStatus(viewVisit);
          const coords = getVisitCoordinates(viewVisit);
          const allowEdit = canEditVisit(viewVisit);
          return (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <StatusPill tone={statusPillTone(effStatus)}>{effStatus}</StatusPill>
                {viewVisit.locationStatus && (
                  <StatusPill tone={viewVisit.locationStatus === 'Verified' ? 'success' : 'warning'} hideIcon>
                    GPS: {viewVisit.locationStatus}
                  </StatusPill>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <p><strong>Customer / Lead:</strong> {viewVisit.customerName} ({viewVisit.entityType === 'lead' ? 'Lead' : 'Customer'})</p>
                {viewVisit.customerAddress && <p><strong>Address:</strong> {viewVisit.customerAddress}</p>}
                {viewVisit.customerPhone && (
                  <p className="flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-500" /> {viewVisit.customerPhone}
                  </p>
                )}
                <p><strong>Purpose:</strong> {viewVisit.purpose}</p>
                {viewVisit.instructions && <p><strong>Instructions:</strong> {viewVisit.instructions}</p>}
                <p><strong>Planned:</strong> {viewVisit.plannedDate} at {viewVisit.plannedTime}</p>
                {viewVisit.startedAt && <p><strong>Check-In (Arrival):</strong> {viewVisit.startedAt}</p>}
                {viewVisit.actualTime && <p><strong>Check-Out (Completion):</strong> {viewVisit.actualTime}</p>}
                {viewVisit.outcome && <p><strong>Outcome:</strong> {viewVisit.outcome}</p>}
                {viewVisit.remarks && <p><strong>Remarks:</strong> {viewVisit.remarks}</p>}
                {viewVisit.cancelReason && <p className="text-rose-700"><strong>Cancel Reason:</strong> {viewVisit.cancelReason}</p>}
                {viewVisit.nextFollowUpDate && <p><strong>Next Follow-Up:</strong> {viewVisit.nextFollowUpDate}</p>}
                {viewVisit.attachmentName && (
                  <p className="flex items-center gap-1">
                    <Paperclip className="w-3 h-3" /> {viewVisit.attachmentName}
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

              {/* Visit Execution & Schedule Actions */}
              <div className="flex items-center gap-2 flex-wrap">
                {viewVisit.employeeId === user.id && effStatus === 'Planned' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={visitActionsGated || savingGps}
                    title={visitActionsGated ? 'Check in for today to start field visits' : undefined}
                    onClick={() => {
                      const target = viewVisit;
                      setViewVisit(null);
                      handleStartVisit(target);
                    }}
                  >
                    <Play className="w-3.5 h-3.5" /> Start Visit
                  </Button>
                )}
                {viewVisit.employeeId === user.id &&
                  (effStatus === 'Planned' || effStatus === 'In Progress') && (
                    <Button
                      size="sm"
                      disabled={visitActionsGated}
                      title={visitActionsGated ? 'Check in for today to complete field visits' : undefined}
                      onClick={() => {
                        const target = viewVisit;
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
    </div>
  );
};
