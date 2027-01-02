import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  History,
  Info,
  Lock,
  Plus,
  Search,
  Store,
  Target,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import {
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  DEFAULT_TARGET_SETTINGS,
  filterScopedSalesTargets,
  formatTargetPeriodLabel,
  isTargetCurrentlyEffective,
} from '@/data/catalogueTargetsData';
import { apiRequest } from '@/services/apiClient';
import {
  BackendTargetPayload,
  BackendTargetSettingsPayload,
  backendTargetSettingsToFrontend,
  backendTargetToFrontend,
  frontendTargetBasisToBackend,
} from '@/services/salesBillingMapper';
import {
  BackendStorePayload,
  backendStoreToOrgStore,
  BackendUserPayload,
  backendUserToEmployeeRecord,
  unwrapUsersList,
  UsersListResponse,
} from '@/services/rbacMapper';
import { getTenantTodayDate } from '@/utils/date';
import {
  EmployeeRecord,
  OrgStore,
  SalesTargetRecord,
  SalesTargetStatus,
  TargetBasis,
  TenantTargetSettings,
} from '@/types/erp';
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
import { cn } from '@/components/branding/Logos';

function formatTargetOwnerName(name: string): string {
  return name
    .replace(/^Direct Reports\s*—\s*/i, '')
    .replace(/\s*—\s*Direct Reports$/i, '')
    .trim();
}

function targetStatusTone(status: SalesTargetStatus) {
  if (status === 'Approved' || status === 'Pending Approval') return 'success';
  if (status === 'Rejected') return 'danger';
  return 'neutral';
}

function formatTargetStatusLabel(status: SalesTargetStatus): string {
  if (status === 'Approved' || status === 'Pending Approval') return 'Active';
  return status;
}

export const SalesTargetsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const activeStoreId = useAppStore((s) => s.activeStoreId);

  const { user, tenant, can, scopeOf, directReportIds } = usePermissions();
  const canViewTargets = can('sales_targets', 'view');

  const [settings, setSettings] = useState<TenantTargetSettings>(DEFAULT_TARGET_SETTINGS);
  const [allTargets, setAllTargets] = useState<SalesTargetRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [stores, setStores] = useState<OrgStore[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const targetScope = scopeOf('sales_targets');
  const isSalesManagerScope =
    user?.roleCategory !== 'company_super_admin' &&
    user?.roleCategory !== 'company_admin' &&
    (user?.roleCategory === 'sales_manager' || targetScope === 'direct_reports');
  const isOwnOnlyScope =
    user?.roleCategory !== 'company_super_admin' &&
    user?.roleCategory !== 'company_admin' &&
    !isSalesManagerScope &&
    targetScope === 'own';

  const isStoreExecUser = user?.roleCategory === 'store_sales_executive';

  const [activeTab, setActiveTab] = useState<'my_target' | 'targets' | 'comparison'>(
    isOwnOnlyScope || isSalesManagerScope || isStoreExecUser ? 'my_target' : 'targets'
  );
  const [entityFilter, setEntityFilter] = useState<'all' | 'employee' | 'direct_reports' | 'store'>('all');
  const [periodFilter, setPeriodFilter] = useState<'Monthly' | 'Daily' | 'Yearly' | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SalesTargetStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [compEntityFilter, setCompEntityFilter] = useState<'all' | 'employee' | 'direct_reports' | 'store'>('all');
  const [compPeriod, setCompPeriod] = useState<'Monthly' | 'Daily' | 'Yearly'>('Monthly');
  const [compBasis, setCompBasis] = useState<TargetBasis>(DEFAULT_TARGET_SETTINGS.basis);
  const [historyTarget, setHistoryTarget] = useState<SalesTargetRecord | null>(null);
  const [basisSettingsOpen, setBasisSettingsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<SalesTargetRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [reassignTarget, setReassignTarget] = useState<SalesTargetRecord | null>(null);
  const [reassignOwnerId, setReassignOwnerId] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const [form, setForm] = useState({
    entityType: 'employee' as 'employee' | 'direct_reports' | 'store',
    entityId: '',
    periodType: 'Monthly' as 'Daily' | 'Monthly' | 'Yearly',
    periodLabel: '2026-12',
    effectiveFrom: '2026-12-01',
    effectiveTo: '2026-12-31',
    targetAmount: 500000,
    saveAsDraft: false,
    reason: '',
  });

  const loadData = useCallback(async () => {
    if (!canViewTargets) return;
    try {
      const [tRes, sRes, uRes, stRes] = await Promise.allSettled([
        apiRequest<{ items: BackendTargetPayload[] }>('/targets?pageSize=100'),
        apiRequest<BackendTargetSettingsPayload>('/targets/settings'),
        apiRequest<UsersListResponse>('/users?pageSize=100'),
        apiRequest<BackendStorePayload[] | { items?: BackendStorePayload[] }>('/stores?pageSize=100'),
      ]);
      if (tRes.status === 'fulfilled') {
        setAllTargets((tRes.value.items ?? []).map(backendTargetToFrontend));
      }
      if (sRes.status === 'fulfilled') {
        const mappedSettings = backendTargetSettingsToFrontend(sRes.value);
        setSettings(mappedSettings);
        setCompBasis(mappedSettings.basis);
      }
      if (uRes.status === 'fulfilled') {
        setEmployees(unwrapUsersList(uRes.value).map((u: BackendUserPayload) => backendUserToEmployeeRecord(u)));
      }
      if (stRes.status === 'fulfilled') {
        const storeList = Array.isArray(stRes.value) ? stRes.value : (stRes.value.items ?? []);
        setStores(storeList.map(backendStoreToOrgStore));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load sales targets',
        description: err instanceof Error ? err.message : 'Unable to reach server',
        tone: 'error',
      });
    }
  }, [canViewTargets, addToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpdateTargetSettings = async (next: TenantTargetSettings) => {
    try {
      const updated = await apiRequest<BackendTargetSettingsPayload>('/targets/settings', {
        method: 'PUT',
        body: {
          basis: frontendTargetBasisToBackend(next.basis),
          includeQuotations: next.includeQuotations,
        },
      });
      const mapped = backendTargetSettingsToFrontend(updated);
      setSettings(mapped);
      setCompBasis(mapped.basis);
      addToast({ title: 'Target achievement settings updated', tone: 'success' });
      await loadData();
    } catch (err) {
      addToast({
        title: 'Failed to update settings',
        description: err instanceof Error ? err.message : 'Unable to save target basis',
        tone: 'error',
      });
    }
  };

  const userEmp = useMemo(
    () => employees.find((e) => e.id === user?.id),
    [employees, user]
  );

  const salesManagerIds = useMemo(
    () =>
      new Set(
        employees
          .filter((e) => e.roleCategory === 'sales_manager')
          .map((e) => e.id)
      ),
    [employees]
  );

  const isAdminUser =
    user?.roleCategory === 'company_super_admin' ||
    user?.roleCategory === 'company_admin';

  const userAssignedStoreIds = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...(user?.authorizedStoreIds ?? []),
            ...(user?.defaultStoreId ? [user.defaultStoreId] : []),
            ...(activeStoreId ? [activeStoreId] : []),
            ...(userEmp?.authorizedStoreIds ?? []),
            ...(userEmp?.storeId ? [userEmp.storeId] : []),
          ].filter(Boolean)
        )
      ),
    [user?.authorizedStoreIds, user?.defaultStoreId, activeStoreId, userEmp]
  );

  const effectiveDirectReportIds = useMemo(
    () =>
      Array.from(
        new Set([
          ...directReportIds,
          ...employees
            .filter((e) => e.reportingManagerId === user?.id)
            .map((e) => e.id),
        ])
      ),
    [directReportIds, employees, user?.id]
  );

  const managedStoreIds = useMemo(
    () =>
      Array.from(
        new Set(
          employees
            .filter((e) => effectiveDirectReportIds.includes(e.id))
            .flatMap((e) => [
              ...(e.authorizedStoreIds ?? []),
              ...(e.storeId ? [e.storeId] : []),
            ])
            .filter(Boolean)
        )
      ),
    [employees, effectiveDirectReportIds]
  );

  const scopedTargets = useMemo(() => {
    const base = filterScopedSalesTargets({
      targets: allTargets,
      user,
      scope: targetScope,
      directReportIds: effectiveDirectReportIds,
      userStoreId: userEmp?.storeId ?? user?.defaultStoreId,
      userStoreIds: userAssignedStoreIds,
      managedStoreIds,
    });
    if (isAdminUser) {
      return base.filter((t) => !t.createdById || !salesManagerIds.has(t.createdById));
    }
    return base;
  }, [
    allTargets,
    user,
    targetScope,
    effectiveDirectReportIds,
    userEmp,
    userAssignedStoreIds,
    managedStoreIds,
    isAdminUser,
    salesManagerIds,
  ]);

  const tenantTodayForFilter = getTenantTodayDate(tenant?.timezone);
  const tabBaseTargets = useMemo(() => {
    if (activeTab === 'my_target') {
      if (isOwnOnlyScope || isStoreExecUser) {
        return scopedTargets.filter((t) => !t.status || t.status === 'Approved' || t.status === 'Closed');
      }
      return scopedTargets.filter((t) => t.entityId === user?.id);
    }
    if (activeTab === 'targets' && isSalesManagerScope) {
      return scopedTargets.filter(
        (t) => t.entityId !== user?.id && t.entityType !== 'store'
      );
    }
    return scopedTargets;
  }, [activeTab, isOwnOnlyScope, isStoreExecUser, isSalesManagerScope, scopedTargets, user?.id]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabBaseTargets.filter((t) => {
      if (activeTab === 'targets' && !isSalesManagerScope && entityFilter !== 'all' && t.entityType !== entityFilter) {
        return false;
      }
      if (periodFilter !== 'all' && t.periodType !== periodFilter) return false;
      const closed = t.status === 'Closed' || Boolean(t.effectiveTo && t.effectiveTo < tenantTodayForFilter);
      const effStatus: SalesTargetStatus = closed ? 'Closed' : (t.status ?? 'Approved');
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (
        q &&
        !t.entityName.toLowerCase().includes(q) &&
        !t.periodLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tabBaseTargets, activeTab, isSalesManagerScope, entityFilter, periodFilter, statusFilter, searchQuery, tenantTodayForFilter]);

  const reportingMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.reportingManagerId;
    });
    return map;
  }, [employees]);

  const storeMap = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    employees.forEach((e) => {
      map[e.id] = e.storeId;
    });
    return map;
  }, [employees]);

  if (!tenant || !user) return null;

  if (!can('sales_targets', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Sales Targets' }]} title="Sales Targets" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Sales Targets Restricted" description="Your role does not allow viewing sales targets." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const tenantToday = getTenantTodayDate(tenant.timezone);
  const isAdminActor =
    user.roleCategory === 'company_super_admin' ||
    user.roleCategory === 'company_admin';
  const canConfigure = can('sales_targets', 'manage') || isAdminActor;
  const canCreate = can('sales_targets', 'create');
  const canDirectApprove = isAdminActor || (isSalesManagerScope && canCreate);
  const canEdit = can('sales_targets', 'edit') || can('sales_targets', 'manage');

  const isClosedTarget = (t: SalesTargetRecord) =>
    t.status === 'Closed' || Boolean(t.effectiveTo && t.effectiveTo < tenantToday);

  // Never combine Daily + Monthly + Yearly or Employee + Sales Manager + Store in summary KPIs
  const kpiPeriod: 'Monthly' | 'Daily' | 'Yearly' =
    periodFilter === 'Daily' ? 'Daily' : periodFilter === 'Yearly' ? 'Yearly' : 'Monthly';
  const summary = useMemo(() => {
    if (isStoreExecUser) {
      const ownEmpTargets = scopedTargets.filter(
        (t) =>
          t.entityType === 'employee' &&
          t.entityId === user.id &&
          t.periodType === kpiPeriod &&
          isTargetCurrentlyEffective(t, tenantToday)
      );
      const storeOnlyTargets = scopedTargets.filter(
        (t) =>
          t.entityType === 'store' &&
          t.periodType === kpiPeriod &&
          isTargetCurrentlyEffective(t, tenantToday)
      );
      const primaryList = ownEmpTargets.length > 0 ? ownEmpTargets : storeOnlyTargets;
      return {
        totalTarget: primaryList.reduce((acc, t) => acc + t.targetAmount, 0),
        totalAchieved: primaryList.reduce(
          (acc, t) => acc + computeTargetAchieved(t, settings),
          0
        ),
        employeeTotalTarget: ownEmpTargets.reduce((acc, t) => acc + t.targetAmount, 0),
        directReportsTotalTarget: 0,
        storeTotalTarget: storeOnlyTargets.reduce((acc, t) => acc + t.targetAmount, 0),
      };
    }
    if (entityFilter === 'all') {
      return computeNonOverlappingTargetSummary(
        scopedTargets,
        settings,
        kpiPeriod,
        reportingMap,
        storeMap,
        tenantToday
      );
    }
    const matching = filtered.filter(
      (t) =>
        t.periodType === kpiPeriod &&
        isTargetCurrentlyEffective(t, tenantToday)
    );
    return {
      totalTarget: matching.reduce((acc, t) => acc + t.targetAmount, 0),
      totalAchieved: matching.reduce((acc, t) => acc + computeTargetAchieved(t, settings), 0),
      employeeTotalTarget: 0,
      directReportsTotalTarget: 0,
      storeTotalTarget: 0,
    };
  }, [entityFilter, scopedTargets, filtered, settings, kpiPeriod, reportingMap, storeMap, tenantToday]);

  const totalTarget = summary.totalTarget;
  const totalAchieved = summary.totalAchieved;
  const overallPct = totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0;

  const eligibleEmployees = useMemo(() => {
    const active = employees.filter((e) => e.status === 'active');
    if (isAdminActor || targetScope === 'company') return active;
    if (isSalesManagerScope) {
      return active.filter((e) => effectiveDirectReportIds.includes(e.id));
    }
    if (targetScope === 'store' && userEmp?.storeId) {
      return active.filter((e) => e.storeId === userEmp.storeId);
    }
    return active.filter((e) => e.id === user.id);
  }, [
    employees,
    isAdminActor,
    isSalesManagerScope,
    targetScope,
    user.id,
    effectiveDirectReportIds,
    userEmp,
  ]);

  const eligibleStores = useMemo(() => {
    if (isAdminActor || targetScope === 'company') return stores;
    if (targetScope === 'store' && userEmp?.storeId) {
      return stores.filter((s) => s.id === userEmp.storeId);
    }
    if (user.branchId) return stores.filter((s) => s.branchId === user.branchId);
    return stores;
  }, [stores, isAdminActor, targetScope, userEmp, user.branchId]);

  const openCreate = () => {
    setFormError(null);
    const defaultEmp =
      eligibleEmployees.find((e) => e.roleCategory === 'field_sales_executive') ??
      eligibleEmployees[0];
    const synced = syncPeriodDates('Monthly', tenantToday.slice(0, 7));
    setEditingTarget(null);
    setForm({
      entityType: targetScope === 'store' ? 'store' : 'employee',
      entityId:
        targetScope === 'store'
          ? (eligibleStores[0]?.id ?? '')
          : (defaultEmp?.id ?? ''),
      periodType: 'Monthly',
      ...synced,
      targetAmount: 500000,
      saveAsDraft: false,
      reason: '',
    });
    setCreateOpen(true);
  };

  const openEdit = (t: SalesTargetRecord) => {
    if (isClosedTarget(t)) return;
    setFormError(null);
    setEditingTarget(t);
    setForm({
      entityType: t.entityType,
      entityId: t.entityId,
      periodType: t.periodType,
      periodLabel: t.periodLabel,
      effectiveFrom:
        t.effectiveFrom ??
        (t.periodType === 'Daily'
          ? t.periodLabel
          : t.periodType === 'Yearly'
          ? `${t.periodLabel}-01-01`
          : `${t.periodLabel}-01`),
      effectiveTo:
        t.effectiveTo ??
        (t.periodType === 'Daily'
          ? t.periodLabel
          : t.periodType === 'Yearly'
          ? `${t.periodLabel}-12-31`
          : `${t.periodLabel}-31`),
      targetAmount: t.targetAmount,
      saveAsDraft: t.status === 'Draft',
      reason: '',
    });
    setCreateOpen(true);
  };

  const resolveOwnerMeta = (
    entityType: 'employee' | 'direct_reports' | 'store',
    entityId: string
  ) => {
    let entityName = 'Target Entity';
    let branchId = tenant.branches[0]?.id ?? '';
    let reportingManagerId: string | undefined;
    let storeId: string | undefined;

    if (entityType === 'employee') {
      const emp = employees.find((x) => x.id === entityId);
      entityName = emp?.name ?? 'Employee';
      branchId = emp?.branchId ?? branchId;
      reportingManagerId = emp?.reportingManagerId;
      storeId = emp?.storeId ?? emp?.authorizedStoreIds?.[0];
    } else if (entityType === 'direct_reports') {
      const mgr = employees.find((x) => x.id === entityId);
      entityName = mgr?.name ?? 'Sales Manager';
      branchId = mgr?.branchId ?? branchId;
    } else {
      const st = stores.find((x) => x.id === entityId);
      entityName = st?.name ?? 'Store';
      branchId = st?.branchId ?? branchId;
      storeId = st?.id;
    }
    return { entityName, branchId, reportingManagerId, storeId };
  };

  const syncPeriodDates = (pt: 'Daily' | 'Monthly' | 'Yearly', label: string) => {
    if (pt === 'Daily') {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(label) ? label : tenantToday;
      return { periodLabel: day, effectiveFrom: day, effectiveTo: day };
    }
    if (pt === 'Yearly') {
      const yr = /^\d{4}$/.test(label) ? label : tenantToday.slice(0, 4);
      return {
        periodLabel: yr,
        effectiveFrom: `${yr}-01-01`,
        effectiveTo: `${yr}-12-31`,
      };
    }
    const ym = /^\d{4}-\d{2}$/.test(label) ? label : tenantToday.slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      periodLabel: ym,
      effectiveFrom: `${ym}-01`,
      effectiveTo: `${ym}-${String(lastDay).padStart(2, '0')}`,
    };
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.entityId) {
      setFormError('Please select a target owner.');
      return;
    }
    if (!Number.isFinite(form.targetAmount) || form.targetAmount <= 0) {
      setFormError('Target amount must be greater than zero.');
      return;
    }
    if (form.effectiveTo < form.effectiveFrom) {
      setFormError('Effective To date cannot be earlier than Effective From date.');
      return;
    }
    const meta = resolveOwnerMeta(form.entityType, form.entityId);
    const backendPeriod =
      form.periodType === 'Daily'
        ? 'DAILY'
        : form.periodType === 'Yearly'
          ? 'YEARLY'
          : 'MONTHLY';

    setSubmitting(true);
    try {
      if (editingTarget) {
        await apiRequest<BackendTargetPayload>(`/targets/${editingTarget.id}`, {
          method: 'PATCH',
          body: {
            name: `${meta.entityName} — ${formatTargetPeriodLabel(form.periodType, form.periodLabel)}`,
            targetAmount: Number(form.targetAmount),
            measurementBasis: frontendTargetBasisToBackend(settings.basis),
            periodLabel: form.periodLabel,
            startDate: form.effectiveFrom,
            endDate: form.effectiveTo,
            assignedUserId: form.entityType === 'employee' ? form.entityId : undefined,
            managerId: form.entityType === 'direct_reports' ? form.entityId : undefined,
            branchId: meta.branchId || undefined,
            storeId: form.entityType === 'store' ? form.entityId : meta.storeId || undefined,
            reason: form.reason.trim() || 'Target revised',
          },
        });
        addToast({ title: 'Target updated', tone: 'success' });
        if (periodFilter !== 'all' && periodFilter !== form.periodType) setPeriodFilter('all');
        setStatusFilter('all');
        setCreateOpen(false);
        setEditingTarget(null);
      } else {
        const backendStatus = form.saveAsDraft
          ? 'DRAFT'
          : canDirectApprove
            ? 'ACTIVE'
            : 'PENDING_APPROVAL';
        await apiRequest<BackendTargetPayload>('/targets', {
          method: 'POST',
          body: {
            name: `${meta.entityName} — ${formatTargetPeriodLabel(form.periodType, form.periodLabel)}`,
            description: form.reason.trim() || undefined,
            measurementBasis: frontendTargetBasisToBackend(settings.basis),
            targetAmount: Number(form.targetAmount),
            periodType: backendPeriod,
            periodLabel: form.periodLabel,
            startDate: form.effectiveFrom,
            endDate: form.effectiveTo,
            assignmentScopeType:
              form.entityType === 'store'
                ? 'STORE'
                : form.entityType === 'direct_reports'
                  ? 'DIRECT_REPORTS'
                  : 'EMPLOYEE',
            assignedUserId: form.entityType === 'employee' ? form.entityId : undefined,
            managerId: form.entityType === 'direct_reports' ? form.entityId : undefined,
            branchId: meta.branchId || undefined,
            storeId: form.entityType === 'store' ? form.entityId : meta.storeId || undefined,
            status: backendStatus,
          },
        });
        addToast({ title: 'Sales target saved', tone: 'success' });
        if (!isOwnOnlyScope) setActiveTab('targets');
        if (periodFilter !== 'all' && periodFilter !== form.periodType) setPeriodFilter('all');
        setStatusFilter('all');
        setCreateOpen(false);
      }
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save target.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignOwnerId || isClosedTarget(reassignTarget)) return;
    const meta = resolveOwnerMeta(reassignTarget.entityType, reassignOwnerId);
    setSubmitting(true);
    try {
      await apiRequest<BackendTargetPayload>(`/targets/${reassignTarget.id}`, {
        method: 'PATCH',
        body: {
          name: `${meta.entityName} — ${formatTargetPeriodLabel(reassignTarget.periodType, reassignTarget.periodLabel)}`,
          assignedUserId:
            reassignTarget.entityType === 'employee' ? reassignOwnerId : undefined,
          managerId:
            reassignTarget.entityType === 'direct_reports' ? reassignOwnerId : undefined,
          branchId: meta.branchId || undefined,
          storeId:
            reassignTarget.entityType === 'store' ? reassignOwnerId : meta.storeId || undefined,
          reason: reassignReason.trim() || `Reassigned to ${meta.entityName}`,
        },
      });
      addToast({ title: `Target reassigned to ${meta.entityName}`, tone: 'success' });
      setReassignTarget(null);
      setReassignReason('');
      await loadData();
    } catch (err) {
      addToast({
        title: 'Reassignment failed',
        description: err instanceof Error ? err.message : 'Unable to reassign target',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewTarget = async (targetId: string, decision: 'ACTIVE' | 'REJECTED') => {
    try {
      await apiRequest<BackendTargetPayload>(`/targets/${targetId}/review`, {
        method: 'POST',
        body: {
          decision,
          approvalNote: decision === 'ACTIVE' ? 'Approved in Sales Targets' : 'Rejected in Sales Targets',
        },
      });
      addToast({
        title: decision === 'ACTIVE' ? 'Target approved' : 'Target rejected',
        tone: decision === 'ACTIVE' ? 'success' : 'info',
      });
      setHistoryTarget(null);
      await loadData();
    } catch (err) {
      addToast({
        title: 'Target review failed',
        description: err instanceof Error ? err.message : 'Unable to review target',
        tone: 'error',
      });
    }
  };

  const basisOptions: Array<{ key: TargetBasis; label: string; desc: string }> = [
    { key: 'confirmed_orders', label: 'Confirmed Order Value', desc: 'Counts approved & confirmed sales orders' },
    { key: 'invoiced_value', label: 'Invoiced Value', desc: 'Counts posted customer invoices' },
    { key: 'collected_payments', label: 'Collected Payment Value', desc: 'Counts actual settled payments' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales Management' }, { label: 'Sales Targets' }]}
        title="Sales Targets"
        description="Track daily and monthly sales targets across employees, teams, and stores."
        badge={<StatusPill tone="accent">{overallPct}% {kpiPeriod}</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canCreate && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-3.5 h-3.5" />
                Set Target
              </Button>
            )}
          </div>
        }
      />

      {/* Sales Targets Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 flex-wrap">
        {(isSalesManagerScope || isOwnOnlyScope || isStoreExecUser) && (
          <button
            type="button"
            onClick={() => setActiveTab('my_target')}
            className={cn(
              'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors',
              activeTab === 'my_target'
                ? 'bg-accent text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            )}
          >
            <UserCheck className="w-3.5 h-3.5" />
            My Target
          </button>
        )}
        {!isOwnOnlyScope && (
          <button
            type="button"
            onClick={() => setActiveTab('targets')}
            className={cn(
              'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors',
              activeTab === 'targets'
                ? 'bg-accent text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            )}
          >
            <Target className="w-3.5 h-3.5" />
            Targets & Allocation
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setCompBasis(settings.basis);
            setActiveTab('comparison');
          }}
          className={cn(
            'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors',
            activeTab === 'comparison'
              ? 'bg-accent text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          )}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Performance Comparison
        </button>
      </div>

      {activeTab !== 'comparison' ? (
        <>
      {/* Non-Overlapping Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label={`${kpiPeriod} Target Value`}
          value={fmt(totalTarget)}
          subtitle={
            entityFilter === 'all'
              ? `Non-overlapping approved ${kpiPeriod.toLowerCase()} rollup (sub-targets not double-counted)`
              : `${filtered.filter((t) => t.periodType === kpiPeriod && (!t.status || t.status === 'Approved')).length} approved ${kpiPeriod.toLowerCase()} target(s)`
          }
          icon={<Target className="w-4 h-4" />}
        />
        <StatCard
          label={`Achieved (${kpiPeriod})`}
          value={fmt(totalAchieved)}
          delta={`${overallPct}%`}
          deltaTone={overallPct >= 80 ? 'positive' : 'neutral'}
          subtitle={
            settings.basis === 'confirmed_orders'
              ? 'Confirmed Orders'
              : settings.basis === 'invoiced_value'
              ? 'Invoiced Value'
              : 'Collected Payments'
          }
          icon={<TrendingUp className="w-4 h-4" />}
        />
        <StatCard
          label="Remaining to Goal"
          value={fmt(Math.max(0, totalTarget - totalAchieved))}
          subtitle={settings.includeQuotations ? 'Includes quotations' : 'Quotations excluded'}
          icon={<History className="w-4 h-4" />}
        />
      </div>

      {/* Store Target Overview (Store Sales Executive only) */}
      {isStoreExecUser &&
        (() => {
          const activeStoreTargets = scopedTargets.filter(
            (t) =>
              t.entityType === 'store' &&
              isTargetCurrentlyEffective(t, tenantToday) &&
              (periodFilter === 'all' || t.periodType === periodFilter)
          );
          const displayStoreTarget =
            (periodFilter !== 'all'
              ? activeStoreTargets.find(
                  (t) =>
                    t.periodType === periodFilter &&
                    (activeStoreId ? (t.storeId ?? t.entityId) === activeStoreId : true)
                )
              : undefined) ??
            activeStoreTargets.find((t) =>
              activeStoreId ? (t.storeId ?? t.entityId) === activeStoreId : true
            ) ??
            activeStoreTargets[0];

          const activeStoreObj = stores.find(
            (s) =>
              s.id ===
              (displayStoreTarget?.storeId ??
                displayStoreTarget?.entityId ??
                activeStoreId ??
                userAssignedStoreIds[0])
          );

          const ownActiveTarget = scopedTargets.find(
            (t) =>
              t.entityType === 'employee' &&
              t.entityId === user.id &&
              t.periodType === (displayStoreTarget?.periodType ?? kpiPeriod) &&
              isTargetCurrentlyEffective(t, tenantToday)
          );
          const myContribution = ownActiveTarget
            ? computeTargetAchieved(ownActiveTarget, settings)
            : 0;

          if (!displayStoreTarget) {
            return (
              <Card className="border-indigo-200/80 bg-indigo-50/40">
                <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Store Target • {activeStoreObj?.name ?? 'Assigned Store'}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        No active store-level target is allocated to your store for this period yet.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          }

          const storeGoal = displayStoreTarget.targetAmount;
          const storeAchieved = computeTargetAchieved(displayStoreTarget, settings);
          const storeRemaining = Math.max(0, storeGoal - storeAchieved);
          const storePct = storeGoal > 0 ? Math.round((storeAchieved / storeGoal) * 100) : 0;
          const storeBarWidth = Math.min(100, Math.max(0, storePct));
          const myShareOfStorePct =
            storeGoal > 0 ? Math.round((myContribution / storeGoal) * 100) : 0;

          return (
            <Card className="border-indigo-200 bg-gradient-to-br from-indigo-50/70 to-white">
              <CardContent className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900">
                          Store Target — {formatTargetOwnerName(displayStoreTarget.entityName)}
                        </h3>
                        <StatusPill tone={storePct >= 100 ? 'success' : 'accent'} hideIcon>
                          {displayStoreTarget.periodType} ·{' '}
                          {formatTargetPeriodLabel(
                            displayStoreTarget.periodType,
                            displayStoreTarget.periodLabel
                          )}
                        </StatusPill>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Combined store goal shared by all executives at{' '}
                        {activeStoreObj?.name ?? formatTargetOwnerName(displayStoreTarget.entityName)}{' '}
                        (kept separate from your individual allocation)
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold text-slate-900 tabular-nums">
                      {fmt(storeAchieved)}{' '}
                      <span className="text-xs font-semibold text-slate-500">
                        / {fmt(storeGoal)}
                      </span>
                    </p>
                    <p className="text-xs font-semibold text-indigo-700">
                      {storePct}% Store Goal Achieved
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all"
                      style={{ width: `${storeBarWidth}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Remaining to Store Goal:{' '}
                      <strong className="text-slate-900 tabular-nums">{fmt(storeRemaining)}</strong>
                    </span>
                    {ownActiveTarget && (
                      <span>
                        Your Contribution:{' '}
                        <strong className="text-slate-900 tabular-nums">{fmt(myContribution)}</strong>{' '}
                        ({myShareOfStorePct}% of Store Goal • Your Target:{' '}
                        <strong className="text-slate-900 tabular-nums">
                          {fmt(ownActiveTarget.targetAmount)}
                        </strong>
                        )
                      </span>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })()}

      {/* My Target Achievement Graph */}
      {activeTab === 'my_target' &&
        (() => {
          const allEffective = filtered.filter(
            (t) => !isClosedTarget(t) && (t.status ?? 'Approved') === 'Approved'
          );
          const myChartRows = allEffective.map((t) => ({
            label:
              t.entityType === 'store'
                ? `Store · ${t.periodType} · ${formatTargetPeriodLabel(t.periodType, t.periodLabel)}`
                : `${t.periodType} · ${formatTargetPeriodLabel(t.periodType, t.periodLabel)}`,
            target: t.targetAmount,
            achieved: computeTargetAchieved(t, settings),
          }));
          if (myChartRows.length === 0) return null;
          return (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Target vs Achieved ({kpiPeriod})</CardTitle>
                  <CardDescription>
                    Your assigned target progress by{' '}
                    {settings.basis === 'confirmed_orders'
                      ? 'Confirmed Order Value'
                      : settings.basis === 'invoiced_value'
                      ? 'Invoiced Value'
                      : 'Collected Payment Value'}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={myChartRows} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(val: number) => fmt(val)}
                      width={84}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                      formatter={(value) => fmt(Number(value ?? 0))}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="target"
                      name="Target"
                      fill="#CBD5E1"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                    <Bar
                      dataKey="achieved"
                      name="Achieved"
                      fill={tenant.theme.accent}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          );
        })()}

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search owner or period..."
              aria-label="Search sales targets"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {activeTab === 'targets' && !isSalesManagerScope && targetScope !== 'own' && (
              <select
                aria-label="Filter by Owner Type"
                value={entityFilter}
                onChange={(e) =>
                  setEntityFilter(e.target.value as 'all' | 'employee' | 'direct_reports' | 'store')
                }
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Types</option>
                <option value="employee">Employees</option>
                <option value="direct_reports">Sales Managers</option>
                <option value="store">Stores</option>
              </select>
            )}
            <select
              aria-label="Filter by Period"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as 'Monthly' | 'Daily' | 'Yearly' | 'all')}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Periods</option>
              <option value="Yearly">Yearly</option>
              <option value="Monthly">Monthly</option>
              <option value="Daily">Daily</option>
            </select>
            <select
              aria-label="Filter by Target Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SalesTargetStatus)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="Approved">Active</option>
              <option value="Draft">Draft</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Targets Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<Target className="w-6 h-6" />} title="No sales targets found" description="Adjust filters or create a new target." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Target Owner</th>
                  {((!isSalesManagerScope && !isOwnOnlyScope) || isStoreExecUser) && (
                    <th className="py-3 px-4">Type</th>
                  )}
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4 text-right">Target</th>
                  {isStoreExecUser && (
                    <>
                      <th className="py-3 px-4 text-right">Achieved</th>
                      <th className="py-3 px-4 text-right">Progress</th>
                    </>
                  )}
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((t) => {
                  const closed = isClosedTarget(t);
                  const effectiveStatus: SalesTargetStatus = closed
                    ? 'Closed'
                    : (t.status ?? 'Approved');
                  const typeLabel =
                    t.entityType === 'direct_reports'
                      ? 'Sales Manager'
                      : t.entityType === 'store'
                      ? 'Store'
                      : 'Employee';
                  const rowAchieved = computeTargetAchieved(t, settings);
                  const rowPct =
                    t.targetAmount > 0 ? Math.round((rowAchieved / t.targetAmount) * 100) : 0;

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {formatTargetOwnerName(t.entityName)}
                      </td>
                      {((!isSalesManagerScope && !isOwnOnlyScope) || isStoreExecUser) && (
                        <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                          {typeLabel}
                        </td>
                      )}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="text-[13px] font-medium text-slate-800">{t.periodType}</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-[13px] text-slate-600">
                          {formatTargetPeriodLabel(t.periodType, t.periodLabel)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {fmt(t.targetAmount)}
                      </td>
                      {isStoreExecUser && (
                        <>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {fmt(rowAchieved)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-[13px] font-semibold text-indigo-700 whitespace-nowrap">
                            {rowPct}%
                          </td>
                        </>
                      )}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusPill tone={targetStatusTone(effectiveStatus)} hideIcon>
                          {formatTargetStatusLabel(effectiveStatus)}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(t)}
                          title="View Target Details"
                          aria-label={`View target details for ${t.entityName}`}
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
        </>
      ) : (
        (() => {
          const compSettings = { ...settings, basis: compBasis };
          const compMatching = scopedTargets.filter(
            (t) =>
              t.periodType === compPeriod &&
              isTargetCurrentlyEffective(t, tenantToday) &&
              (compEntityFilter === 'all' || t.entityType === compEntityFilter)
          );
          const compSummary =
            compEntityFilter === 'all'
              ? computeNonOverlappingTargetSummary(
                  scopedTargets,
                  compSettings,
                  compPeriod,
                  reportingMap,
                  storeMap,
                  tenantToday
                )
              : {
                  totalTarget: compMatching.reduce((acc, t) => acc + t.targetAmount, 0),
                  totalAchieved: compMatching.reduce(
                    (acc, t) => acc + computeTargetAchieved(t, compSettings),
                    0
                  ),
                  employeeTotalTarget: 0,
                  directReportsTotalTarget: 0,
                  storeTotalTarget: 0,
                };
          const compOverallPct =
            compSummary.totalTarget > 0
              ? Math.round((compSummary.totalAchieved / compSummary.totalTarget) * 100)
              : 0;
          const compRows = compMatching
            .map((t) => {
              const achieved = computeTargetAchieved(t, compSettings);
              const remaining = Math.max(0, t.targetAmount - achieved);
              const pct =
                t.targetAmount > 0 ? Math.round((achieved / t.targetAmount) * 100) : 0;
              const ownerName = formatTargetOwnerName(t.entityName);
              return {
                id: t.id,
                owner: ownerName,
                shortName:
                  ownerName.length > 20
                    ? `${ownerName.slice(0, 18)}…`
                    : ownerName,
                entityType: t.entityType,
                periodLabel: formatTargetPeriodLabel(t.periodType, t.periodLabel),
                target: t.targetAmount,
                achieved,
                remaining,
                pct,
              };
            })
            .sort((a, b) => b.pct - a.pct || b.achieved - a.achieved);

          return (
            <div className="space-y-5">
              {/* Comparison Filters */}
              <Card>
                <CardContent className="p-4 flex flex-wrap items-center justify-end gap-2">
                  {targetScope !== 'own' && (
                    <select
                      aria-label="Comparison Owner Type"
                      value={compEntityFilter}
                      onChange={(e) =>
                        setCompEntityFilter(
                          e.target.value as 'all' | 'employee' | 'direct_reports' | 'store'
                        )
                      }
                      className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
                    >
                      <option value="all">All Types</option>
                      <option value="employee">Employees</option>
                      <option value="direct_reports">Sales Managers</option>
                      {targetScope !== 'direct_reports' && (
                        <option value="store">Stores</option>
                      )}
                    </select>
                  )}

                  <select
                    aria-label="Comparison Period"
                    value={compPeriod}
                    onChange={(e) => setCompPeriod(e.target.value as 'Monthly' | 'Daily' | 'Yearly')}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
                  >
                    <option value="Monthly">Monthly</option>
                    <option value="Daily">Daily</option>
                    <option value="Yearly">Yearly</option>
                  </select>

                  <select
                    aria-label="Comparison Achievement Basis"
                    value={compBasis}
                    onChange={(e) => setCompBasis(e.target.value as TargetBasis)}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
                  >
                    <option value="confirmed_orders">Confirmed Order Value</option>
                    <option value="invoiced_value">Invoiced Value</option>
                    <option value="collected_payments">Collected Payment Value</option>
                  </select>
                </CardContent>
              </Card>

              {/* Comparison Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard
                  label={`${compPeriod} Target`}
                  value={fmt(compSummary.totalTarget)}
                  subtitle={`${compRows.length} active approved target(s)`}
                  icon={<Target className="w-4 h-4" />}
                />
                <StatCard
                  label="Achieved"
                  value={fmt(compSummary.totalAchieved)}
                  delta={`${compOverallPct}%`}
                  deltaTone={compOverallPct >= 80 ? 'positive' : 'neutral'}
                  subtitle={
                    compBasis === 'confirmed_orders'
                      ? 'Confirmed Order Value'
                      : compBasis === 'invoiced_value'
                      ? 'Invoiced Value'
                      : 'Collected Payment Value'
                  }
                  icon={<TrendingUp className="w-4 h-4" />}
                />
                <StatCard
                  label="Remaining"
                  value={fmt(Math.max(0, compSummary.totalTarget - compSummary.totalAchieved))}
                  subtitle="Gap to active goal"
                  icon={<History className="w-4 h-4" />}
                />
              </div>

              {/* Comparison Leaderboard Table */}
              <Card className="overflow-hidden">
                {compRows.length === 0 ? (
                  <CardContent className="p-6">
                    <EmptyState
                      icon={<BarChart3 className="w-6 h-6" />}
                      title="No active approved targets in this view"
                      description="Switch period or entity filter, or approve pending targets."
                    />
                  </CardContent>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                          <th className="py-3 px-4">Rank</th>
                          <th className="py-3 px-4">Owner</th>
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Period</th>
                          <th className="py-3 px-4 text-right">Target</th>
                          <th className="py-3 px-4 text-right">Achieved</th>
                          <th className="py-3 px-4 text-right">Remaining</th>
                          <th className="py-3 px-4 min-w-[160px]">Progress</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {compRows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono text-xs font-bold text-slate-500 whitespace-nowrap">
                              #{idx + 1}
                            </td>
                            <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                              {row.owner}
                            </td>
                            <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                              {row.entityType === 'direct_reports'
                                ? 'Sales Manager'
                                : row.entityType === 'store'
                                ? 'Store'
                                : 'Employee'}
                            </td>
                            <td className="py-3 px-4 text-[13px] text-slate-600 whitespace-nowrap">
                              {row.periodLabel}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums text-slate-800 whitespace-nowrap">
                              {fmt(row.target)}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums font-bold text-accent-fg whitespace-nowrap">
                              {fmt(row.achieved)}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums text-slate-600 whitespace-nowrap">
                              {fmt(row.remaining)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-accent transition-all"
                                    style={{ width: `${Math.min(100, row.pct)}%` }}
                                  />
                                </div>
                                <span className="text-xs font-bold tabular-nums text-slate-900 w-10 text-right">
                                  {row.pct}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          );
        })()
      )}

      {/* Target Breakdown & Audit History Drawer */}
      <Drawer
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={historyTarget ? formatTargetOwnerName(historyTarget.entityName) : ''}
        subtitle={
          historyTarget
            ? `${historyTarget.periodType} Target · ${formatTargetPeriodLabel(
                historyTarget.periodType,
                historyTarget.periodLabel
              )}`
            : undefined
        }
      >
        {historyTarget && (
          <div className="space-y-4 text-sm">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Status</span>
                <StatusPill tone={targetStatusTone(isClosedTarget(historyTarget) ? 'Closed' : (historyTarget.status ?? 'Approved'))}>
                  {formatTargetStatusLabel(isClosedTarget(historyTarget) ? 'Closed' : (historyTarget.status ?? 'Approved'))}
                </StatusPill>
              </div>
              {historyTarget.effectiveFrom && historyTarget.effectiveTo && (
                <p className="text-slate-600">
                  <strong>Effective:</strong> {historyTarget.effectiveFrom} → {historyTarget.effectiveTo}
                </p>
              )}
              {historyTarget.approvedBy && (
                <p className="text-slate-600">
                  <strong>Approved By:</strong> {historyTarget.approvedBy} ({historyTarget.approvedAt})
                </p>
              )}
              {historyTarget.validationNote && (
                <p className="text-amber-700 font-medium">{historyTarget.validationNote}</p>
              )}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <p className="font-bold text-slate-900">Achievement Breakdown by Basis</p>
              <div className="flex justify-between">
                <span className="text-slate-600">Confirmed Order Value</span>
                <span className="font-semibold tabular-nums">{fmt(historyTarget.confirmedOrdersValue)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Invoiced Value</span>
                <span className="font-semibold tabular-nums">{fmt(historyTarget.invoicedValue)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Collected Payment Value</span>
                <span className="font-semibold tabular-nums">{fmt(historyTarget.collectedPaymentsValue)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="text-slate-500">Open Quotations (Excluded by default)</span>
                <span className="font-medium tabular-nums text-slate-600">{fmt(historyTarget.quotationsValue)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">Revision & Approval Audit History</p>
              {(!historyTarget.auditHistory || historyTarget.auditHistory.length === 0) ? (
                <p className="text-xs text-slate-500">No revisions recorded since initial allocation.</p>
              ) : (
                historyTarget.auditHistory.map((a, i) => (
                  <div key={i} className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{a.action}{a.status ? ` (${a.status})` : ''}</span>
                      <span className="font-mono text-slate-500">{a.at}</span>
                    </div>
                    <p className="text-slate-600">Updated by: {a.by}</p>
                    {a.previousAmount !== undefined && a.newAmount !== undefined && (
                      <p className="text-slate-700 font-mono">
                        Amount: {fmt(a.previousAmount)} → {fmt(a.newAmount)}
                      </p>
                    )}
                    {a.effectiveFrom && a.effectiveTo && (
                      <p className="text-slate-500">Effective: {a.effectiveFrom} → {a.effectiveTo}</p>
                    )}
                    {a.reason && <p className="text-slate-600">Reason: {a.reason}</p>}
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <p className="font-bold text-slate-900">Contribution History</p>
              {historyTarget.history.length === 0 ? (
                <p className="text-slate-500">No historical adjustments recorded yet.</p>
              ) : (
                historyTarget.history.map((h, i) => (
                  <div key={i} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{h.note}</p>
                      <p className="text-[13px] text-slate-600">{h.date}</p>
                    </div>
                    <span className={cn('font-bold tabular-nums', h.deltaAmount < 0 ? 'text-rose-700' : 'text-emerald-700')}>
                      {h.deltaAmount >= 0 ? `+${fmt(h.deltaAmount)}` : fmt(h.deltaAmount)}
                    </span>
                  </div>
                ))
              )}
            </div>

            {(() => {
              const closed = isClosedTarget(historyTarget);
              const isOwnManagerTarget =
                user.roleCategory === 'sales_manager' &&
                historyTarget.entityType === 'direct_reports' &&
                historyTarget.entityId === user.id;
              const canApproveRow =
                historyTarget.status === 'Pending Approval' &&
                (isAdminActor || can('sales_targets', 'approve')) &&
                (historyTarget.createdById !== user.id || user.roleCategory === 'company_super_admin');
              const canManageRow = canEdit && !closed && !isOwnManagerTarget;

              if (!canManageRow && !canApproveRow) return null;

              return (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 flex-wrap">
                  {canApproveRow && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleReviewTarget(historyTarget.id, 'REJECTED')}
                      >
                        <X className="w-3.5 h-3.5 text-rose-600" /> Reject
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void handleReviewTarget(historyTarget.id, 'ACTIVE')}
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </Button>
                    </>
                  )}
                  {canManageRow && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const target = historyTarget;
                          setHistoryTarget(null);
                          setReassignTarget(target);
                          setReassignOwnerId(target.entityId);
                          setReassignReason('');
                        }}
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Reassign
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          const target = historyTarget;
                          setHistoryTarget(null);
                          openEdit(target);
                        }}
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Target
                      </Button>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </Drawer>

      {/* Target Basis Settings Modal (Admin / Super Admin) */}
      <Drawer
        open={basisSettingsOpen && canConfigure}
        onClose={() => setBasisSettingsOpen(false)}
        title="Configurable Achievement Basis"
        subtitle="Choose which commercial milestone counts toward target achievement"
        size="md"
      >
        <div className="space-y-4 text-sm">
          <div className="space-y-2.5">
            {basisOptions.map((opt) => {
              const selected = settings.basis === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => void handleUpdateTargetSettings({ ...settings, basis: opt.key })}
                  className={cn(
                    'w-full p-3.5 rounded-xl border text-left transition-all',
                    selected
                      ? 'bg-accent-soft/60 border-accent-border ring-1 ring-accent'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                    {selected && <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />}
                  </div>
                  <p className="text-[13px] text-slate-600 mt-1">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Info className="w-4 h-4 text-accent shrink-0" />
              <span>
                <strong>Business Rule:</strong> Quotations do not count as achieved sales by default.
              </span>
            </div>
            <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.includeQuotations}
                onChange={(e) =>
                  void handleUpdateTargetSettings({ ...settings, includeQuotations: e.target.checked })
                }
                className="rounded border-slate-300 text-accent"
              />
              Include accepted quotations in achievement
            </label>
          </div>
        </div>
      </Drawer>

      {/* Set / Edit Sales Target Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingTarget(null);
          setFormError(null);
        }}
        title={editingTarget ? 'Edit Sales Target' : 'Set Sales Target'}
      >
        {(() => {
          const branchNameOf = (branchId?: string) =>
            tenant.branches.find((b) => b.id === branchId)?.name ?? '';
          const ownerOptions =
            form.entityType === 'store'
              ? eligibleStores.map((s) => ({
                  value: s.id,
                  label: s.name,
                  sublabel: branchNameOf(s.branchId) || 'Store Counter',
                }))
              : eligibleEmployees.map((e) => ({
                  value: e.id,
                  label: e.name,
                  sublabel: [e.designation, branchNameOf(e.branchId)].filter(Boolean).join(' • '),
                }));
          const duplicateTarget = !editingTarget
            ? allTargets.find(
                (t) =>
                  t.entityType === form.entityType &&
                  t.entityId === form.entityId &&
                  t.periodType === form.periodType &&
                  t.periodLabel === form.periodLabel &&
                  !isClosedTarget(t) &&
                  t.status !== 'Rejected'
              )
            : undefined;

          return (
            <form onSubmit={handleSaveTarget} className="space-y-4 text-sm">
              {formError && (
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium">
                  {formError}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Level</label>
                <select
                  disabled={Boolean(editingTarget)}
                  value={form.entityType}
                  onChange={(e) => {
                    const et = e.target.value as 'employee' | 'direct_reports' | 'store';
                    const nextId =
                      et === 'store'
                        ? eligibleStores[0]?.id ?? ''
                        : eligibleEmployees[0]?.id ?? '';
                    setForm({ ...form, entityType: et, entityId: nextId });
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-50"
                >
                  {targetScope !== 'store' && <option value="employee">Employee</option>}
                  {isAdminActor && (
                    <option value="direct_reports">Sales Manager</option>
                  )}
                  {(isAdminActor || targetScope === 'store') && (
                    <option value="store">Store</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select Owner</label>
                <SearchableSelect
                  value={form.entityId}
                  onChange={(val) => setForm({ ...form, entityId: val })}
                  options={ownerOptions}
                  allLabel="Select Owner"
                  searchPlaceholder="Search name, role, or branch..."
                  ariaLabel="Select Target Owner"
                  fullWidth
                />
                {isSalesManagerScope &&
                  form.entityType === 'employee' &&
                  eligibleEmployees.length === 0 && (
                    <p className="text-[11.5px] text-amber-700 mt-1">
                      No employees are allocated under you yet. Assign Field or Store Executives to this Sales Manager in Employees.
                    </p>
                  )}
              </div>

              {duplicateTarget && (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Active target already exists for {duplicateTarget.entityName} ({duplicateTarget.periodLabel})
                      </p>
                      <p className="text-amber-800 mt-0.5">
                        Current target: {fmt(duplicateTarget.targetAmount)} ({duplicateTarget.status ?? 'Approved'}). Revise it instead of creating a duplicate.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(duplicateTarget)}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Existing Target
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Period Type</label>
                  <select
                    value={form.periodType}
                    onChange={(e) => {
                      const pt = e.target.value as 'Daily' | 'Monthly' | 'Yearly';
                      const synced = syncPeriodDates(
                        pt,
                        pt === 'Daily'
                          ? tenantToday
                          : pt === 'Yearly'
                          ? tenantToday.slice(0, 4)
                          : tenantToday.slice(0, 7)
                      );
                      setForm({
                        ...form,
                        periodType: pt,
                        ...synced,
                      });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="Monthly">Monthly</option>
                    <option value="Daily">Daily</option>
                    <option value="Yearly">Yearly</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {form.periodType === 'Daily'
                      ? 'Target Date'
                      : form.periodType === 'Yearly'
                      ? 'Target Year'
                      : 'Target Month'}
                  </label>
                  <input
                    type={
                      form.periodType === 'Daily'
                        ? 'date'
                        : form.periodType === 'Yearly'
                        ? 'number'
                        : 'month'
                    }
                    min={form.periodType === 'Yearly' ? 2020 : undefined}
                    max={form.periodType === 'Yearly' ? 2099 : undefined}
                    required
                    value={form.periodLabel}
                    onChange={(e) => {
                      const synced = syncPeriodDates(form.periodType, e.target.value);
                      setForm({ ...form, ...synced });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Effective From</label>
                  <input
                    type="date"
                    required
                    value={form.effectiveFrom}
                    onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Effective To</label>
                  <input
                    type="date"
                    required
                    min={form.effectiveFrom}
                    value={form.effectiveTo}
                    onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Target Amount ({tenant.currency})
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.targetAmount}
                  onChange={(e) => setForm({ ...form, targetAmount: Number(e.target.value) })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Formatted: <span className="font-semibold text-slate-700">{fmt(Number(form.targetAmount) || 0)}</span>
                </p>
              </div>

              {form.entityType === 'employee' && (() => {
                const selectedOwner = employees.find((x) => x.id === form.entityId);
                if (selectedOwner?.roleCategory !== 'store_sales_executive') return null;

                const execStoreIds = Array.from(
                  new Set(
                    [
                      ...(selectedOwner.authorizedStoreIds ?? []),
                      ...(selectedOwner.storeId ? [selectedOwner.storeId] : []),
                    ].filter(Boolean)
                  )
                );
                if (execStoreIds.length === 0) return null;

                const primaryStoreId = execStoreIds[0];
                const storeObj = stores.find((s) => s.id === primaryStoreId);
                const storeTarget = allTargets.find(
                  (t) =>
                    t.entityType === 'store' &&
                    execStoreIds.includes(t.storeId ?? t.entityId) &&
                    t.periodType === form.periodType &&
                    t.periodLabel === form.periodLabel &&
                    !isClosedTarget(t) &&
                    t.status !== 'Rejected'
                );

                const storeExecIdsForStore = new Set(
                  employees
                    .filter((emp) => {
                      if (emp.roleCategory !== 'store_sales_executive') return false;
                      const empStores = [
                        ...(emp.authorizedStoreIds ?? []),
                        ...(emp.storeId ? [emp.storeId] : []),
                      ];
                      return empStores.some((sid) => execStoreIds.includes(sid));
                    })
                    .map((emp) => emp.id)
                );

                const existingAllocated = allTargets
                  .filter(
                    (t) =>
                      t.id !== editingTarget?.id &&
                      t.entityType === 'employee' &&
                      storeExecIdsForStore.has(t.entityId) &&
                      t.periodType === form.periodType &&
                      t.periodLabel === form.periodLabel &&
                      !isClosedTarget(t) &&
                      t.status !== 'Rejected'
                  )
                  .reduce((sum, t) => sum + t.targetAmount, 0);

                const currentInputAmt = Number(form.targetAmount) || 0;
                const projectedTotal = existingAllocated + currentInputAmt;
                const storeLabel = storeObj?.name || storeTarget?.entityName || 'Assigned Store';

                if (!storeTarget) {
                  return (
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-start gap-2">
                      <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <span>
                        No active Store Target is set for <strong>{storeLabel}</strong> ({form.periodLabel}).
                      </span>
                    </div>
                  );
                }

                const remaining = storeTarget.targetAmount - projectedTotal;
                const isExceeded = projectedTotal > storeTarget.targetAmount;
                const isReached = projectedTotal === storeTarget.targetAmount;

                return (
                  <div
                    className={cn(
                      'p-3 rounded-xl border text-xs space-y-1.5',
                      isExceeded
                        ? 'border-amber-200 bg-amber-50 text-amber-950'
                        : isReached
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                          : 'border-indigo-200 bg-indigo-50/70 text-slate-800'
                    )}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>Store Target ({storeLabel})</span>
                      <span className="tabular-nums">{fmt(storeTarget.targetAmount)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Allocated to Store Executives (incl. this)</span>
                      <span className="font-semibold tabular-nums">{fmt(projectedTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-black/10">
                      <span>{isExceeded ? 'Exceeded By' : 'Remaining Under Store Target'}</span>
                      <span className="font-bold tabular-nums">
                        {isExceeded ? fmt(Math.abs(remaining)) : fmt(Math.max(0, remaining))}
                      </span>
                    </div>
                    {isExceeded && (
                      <p className="pt-1 font-medium text-amber-800 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                        <span>
                          Allocated employee targets ({fmt(projectedTotal)}) exceed {storeLabel}&apos;s Store Target ({fmt(storeTarget.targetAmount)}) by {fmt(Math.abs(remaining))}.
                        </span>
                      </p>
                    )}
                    {isReached && (
                      <p className="pt-1 font-medium text-emerald-800 flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600" />
                        <span>
                          Store Executive allocations have reached 100% of {storeLabel}&apos;s Store Target.
                        </span>
                      </p>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {editingTarget ? 'Revision Reason *' : 'Notes / Instructions (Optional)'}
                </label>
                <input
                  type="text"
                  required={Boolean(editingTarget)}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder={
                    editingTarget
                      ? 'Explain why target amount or dates changed...'
                      : 'Optional quota context or instructions...'
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.saveAsDraft}
                  onChange={(e) => setForm({ ...form, saveAsDraft: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Save as Draft (do not activate yet)
              </label>

              <ModalActions>
                <ModalCancelButton />
                <Button type="submit" disabled={submitting}>
                  {submitting
                    ? 'Saving...'
                    : form.saveAsDraft
                      ? 'Save Draft'
                      : isAdminActor
                        ? 'Save & Approve'
                        : canDirectApprove
                          ? 'Save Target'
                          : 'Submit for Approval'}
                </Button>
              </ModalActions>
            </form>
          );
        })()}
      </Drawer>

      {/* Reassign Target Drawer */}
      <Drawer
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        title="Reassign Sales Target"
        subtitle={reassignTarget?.entityName}
      >
        <form onSubmit={handleConfirmReassign} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">New Target Owner</label>
            <SearchableSelect
              value={reassignOwnerId}
              onChange={setReassignOwnerId}
              options={
                reassignTarget?.entityType === 'store'
                  ? eligibleStores.map((s) => ({
                      value: s.id,
                      label: s.name,
                      sublabel: tenant.branches.find((b) => b.id === s.branchId)?.name ?? 'Store Counter',
                    }))
                  : eligibleEmployees.map((e) => ({
                      value: e.id,
                      label: e.name,
                      sublabel: [e.designation, tenant.branches.find((b) => b.id === e.branchId)?.name].filter(Boolean).join(' • '),
                    }))
              }
              allLabel="Select New Owner"
              searchPlaceholder="Search owner, role, or branch..."
              ariaLabel="Select New Target Owner"
              fullWidth
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Reassignment Reason *</label>
            <input
              type="text"
              required
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              placeholder="e.g. Territory handover or store transfer..."
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : isAdminActor ? 'Confirm Reassignment' : 'Submit Reassignment'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
