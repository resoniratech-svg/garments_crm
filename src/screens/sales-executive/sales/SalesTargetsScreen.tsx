import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  History,
  Info,
  Lock,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  TrendingUp,
  UserCheck,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { TargetComparisonChart } from '@/components/charts/TargetComparisonChart';
import { TargetProgressBar } from '@/components/charts/TargetProgressBar';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { StatCard } from '@/components/ui/StatCard';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import {
  buildReportingMap,
  buildStoreMap,
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  deriveTargetEffectiveStatus,
  filterScopedSalesTargets,
  findDuplicateActiveTarget,
  formatTargetOwnerName,
  formatTargetPeriodLabel,
  isTargetCurrentlyEffective,
  syncPeriodDates,
} from '@/services/targets';
import { useAuthStore } from '@/store/useAuthStore';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { SalesTargetRecord, SalesTargetStatus, TargetBasis } from '@/types/erp';
import { formatTenantCurrency } from '@/utils/currency';
import { getTodayIsoDate } from '@/utils/date';

type TargetPeriod = SalesTargetRecord['periodType'];
type TabMode = 'my_target' | 'targets' | 'comparison';
type SupportedEntityType = 'employee' | 'direct_reports' | 'store';
type EntityFilterType = 'all' | SupportedEntityType;

const BASIS_OPTIONS: Array<{ key: TargetBasis; label: string; desc: string }> = [
  { key: 'confirmed_orders', label: 'Confirmed Order Value', desc: 'Counts approved & confirmed sales orders' },
  { key: 'invoiced_value', label: 'Invoiced Value', desc: 'Counts posted customer invoices' },
  { key: 'collected_payments', label: 'Collected Payment Value', desc: 'Counts actual settled payments' },
];

const STATUS_OPTIONS: Array<'All' | SalesTargetStatus> = [
  'All',
  'Approved',
  'Pending Approval',
  'Draft',
  'Rejected',
  'Closed',
];

function formatBasisLabel(basis: TargetBasis): string {
  if (basis === 'invoiced_value') return 'Invoiced Value';
  if (basis === 'collected_payments') return 'Collected Payment Value';
  return 'Confirmed Order Value';
}

function shiftMonthLabel(ym: string, deltaMonths: number): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  const baseYear = m ? Number(m[1]) : 2026;
  const baseMonth = m ? Number(m[2]) : 12;
  const total = baseYear * 12 + (baseMonth - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

export const SalesTargetsScreen: React.FC = () => {
  const { user, tenant, directReportIds, can, scopeOf, accent, accentSoft } = usePermissions();
  const activeTenantId = tenant?.id ?? '';
  const targetScope = scopeOf('sales_targets');
  const isAdminActor =
    user?.roleCategory === 'company_super_admin' ||
    user?.roleCategory === 'company_admin';
  const isSalesManagerScope = !isAdminActor && targetScope === 'direct_reports';
  const isOwnOnlyScope = !isAdminActor && targetScope === 'own';
  const showMyTargetTab = isOwnOnlyScope || isSalesManagerScope;
  const defaultTab: TabMode = showMyTargetTab ? 'my_target' : 'targets';
  const canConfigure = can('sales_targets', 'manage');
  const canCreate = can('sales_targets', 'create');
  const canEdit = can('sales_targets', 'edit');
  const hasTeamScope =
    targetScope === 'direct_reports' ||
    targetScope === 'branch' ||
    targetScope === 'company';

  const employees = useAuthStore((s) => s.employees);
  const addToast = useAuthStore((s) => s.addToast);
  const stores = useSalesStore((s) => s.stores);
  const targets = useSalesStore((s) => s.targets);
  const settings = useSalesStore((s) => s.targetSettings);
  const setBasis = useSalesStore((s) => s.setTargetBasis);
  const setIncludeQuotations = useSalesStore((s) => s.setIncludeQuotations);
  const upsertTarget = useSalesStore((s) => s.upsertTarget);

  const today = getTodayIsoDate(tenant?.timezone);
  const defaultSynced = useMemo(() => syncPeriodDates('Monthly', today.slice(0, 7), today), [today]);

  const [tab, setTab] = useState<TabMode>(defaultTab);
  const [query, setQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState<EntityFilterType>('all');
  const [periodFilter, setPeriodFilter] = useState<'Monthly' | 'Daily' | 'Yearly' | 'All'>('Monthly');
  const [statusFilter, setStatusFilter] = useState<'All' | SalesTargetStatus>('All');

  // Comparison tab filters
  const [compEntityFilter, setCompEntityFilter] = useState<EntityFilterType>('all');
  const [compPeriod, setCompPeriod] = useState<TargetPeriod>('Monthly');
  const [compBasis, setCompBasis] = useState<TargetBasis>(settings.basis);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<SalesTargetRecord | null>(null);
  const [entityType, setEntityType] = useState<SupportedEntityType>('employee');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [ownerSearch, setOwnerSearch] = useState('');
  const [periodType, setPeriodType] = useState<TargetPeriod>('Monthly');
  const [periodLabel, setPeriodLabel] = useState(defaultSynced.periodLabel);
  const [effectiveFrom, setEffectiveFrom] = useState(defaultSynced.effectiveFrom);
  const [effectiveTo, setEffectiveTo] = useState(defaultSynced.effectiveTo);
  const [amount, setAmount] = useState('500000');
  const [reason, setReason] = useState('');
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Details & Reassign sheets
  const [detailsTarget, setDetailsTarget] = useState<SalesTargetRecord | null>(null);
  const [reassignTarget, setReassignTarget] = useState<SalesTargetRecord | null>(null);
  const [reassignOwnerId, setReassignOwnerId] = useState('');
  const [reassignOwnerSearch, setReassignOwnerSearch] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reassignError, setReassignError] = useState<string | null>(null);

  // Reset tenant-specific local UI state ONLY when the active tenant identity actually changes
  const prevTenantIdRef = useRef<string>(activeTenantId);
  useEffect(() => {
    if (prevTenantIdRef.current === activeTenantId) return;
    prevTenantIdRef.current = activeTenantId;
    const synced = syncPeriodDates('Monthly', getTodayIsoDate(tenant?.timezone).slice(0, 7), getTodayIsoDate(tenant?.timezone));
    setTab(defaultTab);
    setQuery('');
    setEntityFilter('all');
    setPeriodFilter('Monthly');
    setStatusFilter('All');
    setCompEntityFilter('all');
    setCompPeriod('Monthly');
    setCompBasis(settings.basis);
    setEditorOpen(false);
    setEditingTarget(null);
    setEntityType('employee');
    setSelectedEmpId('');
    setOwnerSearch('');
    setPeriodType('Monthly');
    setPeriodLabel(synced.periodLabel);
    setEffectiveFrom(synced.effectiveFrom);
    setEffectiveTo(synced.effectiveTo);
    setAmount('500000');
    setReason('');
    setSaveAsDraft(false);
    setFormError(null);
    setDetailsTarget(null);
    setReassignTarget(null);
    setReassignOwnerId('');
    setReassignOwnerSearch('');
    setReassignReason('');
    setReassignError(null);
  }, [activeTenantId, defaultTab, settings.basis, tenant?.timezone]);

  const fmt = (a: number) => formatTenantCurrency(tenant, a);

  const branchNameOf = (branchId?: string) =>
    tenant?.branches.find((b) => b.id === branchId)?.name ?? '';

  const reportingMap = useMemo(() => buildReportingMap(employees), [employees]);
  const storeMap = useMemo(() => buildStoreMap(employees), [employees]);

  const scopedTargets = useMemo(
    () =>
      filterScopedSalesTargets({
        targets,
        user,
        scope: targetScope,
        directReportIds,
        userStoreId: user?.storeId,
      }),
    [targets, user, targetScope, directReportIds]
  );

  const eligibleStores = useMemo(() => {
    const active = stores.filter((st) => st.status === 'active' && (!tenant || !st.tenantId || st.tenantId === tenant.id));
    if (!user || !targetScope) return [];
    if (targetScope === 'company' || user.roleCategory === 'company_super_admin') return active;
    if (targetScope === 'store' && user.storeId) {
      return active.filter((st) => st.id === user.storeId);
    }
    if (user.branchId) {
      return active.filter((st) => st.branchId === user.branchId);
    }
    return active;
  }, [stores, tenant, user, targetScope]);

  const eligibleEmployees = useMemo(() => {
    const active = employees.filter((e) => e.status === 'active' && (!tenant || e.tenantId === tenant.id));
    if (!user || !targetScope) return [];
    if (targetScope === 'company') return active;
    if (targetScope === 'branch' && user.branchId) {
      return active.filter((e) => e.branchId === user.branchId);
    }
    if (targetScope === 'direct_reports') {
      return active.filter((e) => e.id === user.id || directReportIds.includes(e.id));
    }
    return active.filter((e) => e.id === user.id);
  }, [employees, tenant, user, targetScope, directReportIds]);

  const filteredOwnerOptions = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    return eligibleEmployees.filter((e) => {
      if (!q) return true;
      const bName = branchNameOf(e.branchId).toLowerCase();
      return (
        e.name.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        bName.includes(q)
      );
    });
  }, [eligibleEmployees, ownerSearch, tenant]);

  const filteredReassignOwners = useMemo(() => {
    const q = reassignOwnerSearch.trim().toLowerCase();
    return eligibleEmployees.filter((e) => {
      if (reassignTarget && e.id === reassignTarget.entityId) return false;
      if (!q) return true;
      const bName = branchNameOf(e.branchId).toLowerCase();
      return (
        e.name.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        bName.includes(q)
      );
    });
  }, [eligibleEmployees, reassignTarget, reassignOwnerSearch, tenant]);

  const filteredStoreOptions = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    return eligibleStores.filter((st) => {
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.code.toLowerCase().includes(q) ||
        st.branchName.toLowerCase().includes(q)
      );
    });
  }, [eligibleStores, ownerSearch]);

  const filteredReassignStores = useMemo(() => {
    const q = reassignOwnerSearch.trim().toLowerCase();
    return eligibleStores.filter((st) => {
      if (reassignTarget && st.id === reassignTarget.entityId) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.code.toLowerCase().includes(q) ||
        st.branchName.toLowerCase().includes(q)
      );
    });
  }, [eligibleStores, reassignTarget, reassignOwnerSearch]);

  const tabBaseTargets = useMemo(() => {
    if (tab === 'my_target') {
      if (isOwnOnlyScope) {
        return scopedTargets.filter((t) => !t.status || t.status === 'Approved' || t.status === 'Closed');
      }
      return scopedTargets.filter((t) => t.entityId === user?.id);
    }
    if (tab === 'targets' && isSalesManagerScope) {
      return scopedTargets.filter((t) => t.entityId !== user?.id);
    }
    return scopedTargets;
  }, [tab, isOwnOnlyScope, isSalesManagerScope, scopedTargets, user?.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tabBaseTargets.filter((t) => {
      if (tab === 'targets' && !isSalesManagerScope && entityFilter !== 'all' && t.entityType !== entityFilter) {
        return false;
      }
      if (periodFilter !== 'All' && t.periodType !== periodFilter) return false;
      const effStatus = deriveTargetEffectiveStatus(t, today);
      if (statusFilter !== 'All' && effStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        t.entityName.toLowerCase().includes(q) ||
        t.periodLabel.toLowerCase().includes(q)
      );
    });
  }, [tabBaseTargets, tab, isSalesManagerScope, entityFilter, periodFilter, statusFilter, query, today]);

  // Targets / My Target Tab non-overlapping KPI summary (separate Yearly vs Monthly vs Daily, matches Web)
  const kpiPeriod: TargetPeriod =
    periodFilter === 'Daily' ? 'Daily' : periodFilter === 'Yearly' ? 'Yearly' : 'Monthly';
  const myTargetChartRows = useMemo(
    () =>
      filtered
        .filter((t) => deriveTargetEffectiveStatus(t, today) === 'Approved')
        .map((t) => {
          const achieved = computeTargetAchieved(t, settings);
          const remaining = Math.max(0, t.targetAmount - achieved);
          const pct = t.targetAmount > 0 ? Math.round((achieved / t.targetAmount) * 100) : 0;
          return {
            id: t.id,
            owner: `${t.periodType} · ${formatTargetPeriodLabel(t.periodType, t.periodLabel)}`,
            target: t.targetAmount,
            achieved,
            remaining,
            pct,
          };
        }),
    [filtered, settings, today]
  );
  const summary = useMemo(() => {
    if (entityFilter === 'all') {
      return computeNonOverlappingTargetSummary(
        scopedTargets,
        settings,
        kpiPeriod,
        reportingMap,
        today,
        storeMap
      );
    }
    const matching = filtered.filter(
      (t) => t.periodType === kpiPeriod && isTargetCurrentlyEffective(t, today)
    );
    return {
      totalTarget: matching.reduce((acc, t) => acc + t.targetAmount, 0),
      totalAchieved: matching.reduce((acc, t) => acc + computeTargetAchieved(t, settings), 0),
      employeeTotalTarget: 0,
      directReportsTotalTarget: 0,
      storeTotalTarget: 0,
    };
  }, [entityFilter, scopedTargets, filtered, settings, kpiPeriod, reportingMap, today, storeMap]);

  const totalTarget = summary.totalTarget;
  const totalAchieved = summary.totalAchieved;
  const totalRemaining = Math.max(0, totalTarget - totalAchieved);
  const overallPct = totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0;

  // Comparison Tab calculations (matches Web SalesTargetsPage.tsx L774–826)
  const compSettings = useMemo(
    () => ({ ...settings, basis: compBasis }),
    [settings, compBasis]
  );

  const compMatching = useMemo(
    () =>
      scopedTargets.filter(
        (t) =>
          t.periodType === compPeriod &&
          isTargetCurrentlyEffective(t, today) &&
          (compEntityFilter === 'all' || t.entityType === compEntityFilter)
      ),
    [scopedTargets, compPeriod, compEntityFilter, today]
  );

  const compSummary = useMemo(() => {
    if (compEntityFilter === 'all') {
      return computeNonOverlappingTargetSummary(
        scopedTargets,
        compSettings,
        compPeriod,
        reportingMap,
        today,
        storeMap
      );
    }
    return {
      totalTarget: compMatching.reduce((acc, t) => acc + t.targetAmount, 0),
      totalAchieved: compMatching.reduce(
        (acc, t) => acc + computeTargetAchieved(t, compSettings),
        0
      ),
      employeeTotalTarget: 0,
      directReportsTotalTarget: 0,
      storeTotalTarget: 0,
    };
  }, [compEntityFilter, scopedTargets, compMatching, compSettings, compPeriod, reportingMap, today, storeMap]);

  const compOverallPct =
    compSummary.totalTarget > 0
      ? Math.round((compSummary.totalAchieved / compSummary.totalTarget) * 100)
      : 0;

  const comparisonRows = useMemo(
    () =>
      compMatching
        .map((t) => {
          const achieved = computeTargetAchieved(t, compSettings);
          const remaining = Math.max(0, t.targetAmount - achieved);
          const pct = t.targetAmount > 0 ? Math.round((achieved / t.targetAmount) * 100) : 0;
          return {
            id: t.id,
            owner: formatTargetOwnerName(t.entityName),
            entityType: t.entityType,
            periodLabel: formatTargetPeriodLabel(t.periodType, t.periodLabel),
            target: t.targetAmount,
            achieved,
            remaining,
            pct,
          };
        })
        .sort((a, b) => b.pct - a.pct || b.achieved - a.achieved),
    [compMatching, compSettings]
  );

  // Duplicate active-target detection for Create and Edit forms (excludes self on Edit)
  const duplicateTarget = useMemo(() => {
    if (!editorOpen || !selectedEmpId) return undefined;
    return findDuplicateActiveTarget(
      scopedTargets,
      {
        entityType: editingTarget ? editingTarget.entityType : entityType,
        entityId: editingTarget ? editingTarget.entityId : selectedEmpId,
        periodType,
        periodLabel,
      },
      editingTarget?.id,
      today
    );
  }, [editorOpen, editingTarget, scopedTargets, entityType, selectedEmpId, periodType, periodLabel, today]);

  const handleToggleBasis = (basis: TargetBasis) => {
    if (!canConfigure) return;
    const res = setBasis(basis, user, tenant);
    if (!res.ok) {
      addToast({ title: 'Read-only setting', description: res.error, tone: 'warning' });
    }
  };

  const handleToggleQuotations = () => {
    if (!canConfigure) return;
    const res = setIncludeQuotations(!settings.includeQuotations, user, tenant);
    if (!res.ok) {
      addToast({ title: 'Read-only setting', description: res.error, tone: 'warning' });
    }
  };

  const openCreate = () => {
    if (!canCreate) {
      addToast({ title: 'Permission denied', description: 'You cannot create sales targets.', tone: 'warning' });
      return;
    }
    const defaultEmp =
      eligibleEmployees.find((e) => e.roleCategory === 'field_sales_executive') ??
      eligibleEmployees[0];
    const synced = syncPeriodDates('Monthly', today.slice(0, 7), today);
    setEditingTarget(null);
    setEntityType('employee');
    setSelectedEmpId(defaultEmp?.id ?? '');
    setOwnerSearch('');
    setPeriodType('Monthly');
    setPeriodLabel(synced.periodLabel);
    setEffectiveFrom(synced.effectiveFrom);
    setEffectiveTo(synced.effectiveTo);
    setAmount('500000');
    setReason('');
    setSaveAsDraft(false);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEdit = (t: SalesTargetRecord) => {
    if (!canEdit) {
      addToast({ title: 'Permission denied', description: 'You cannot edit sales targets.', tone: 'warning' });
      return;
    }
    if (deriveTargetEffectiveStatus(t, today) === 'Closed') {
      addToast({ title: 'Closed target', description: 'Closed-period targets are read-only and cannot be modified.', tone: 'warning' });
      return;
    }
    const fallbackDates = syncPeriodDates(t.periodType, t.periodLabel, today);
    setEditingTarget(t);
    setEntityType(
      t.entityType === 'direct_reports'
        ? 'direct_reports'
        : t.entityType === 'store'
          ? 'store'
          : 'employee'
    );
    setSelectedEmpId(t.entityId);
    setOwnerSearch('');
    setPeriodType(t.periodType);
    setPeriodLabel(t.periodLabel);
    setEffectiveFrom(t.effectiveFrom ?? fallbackDates.effectiveFrom);
    setEffectiveTo(t.effectiveTo ?? fallbackDates.effectiveTo);
    setAmount(String(t.targetAmount));
    setReason('');
    setSaveAsDraft(t.status === 'Draft');
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSaveTarget = () => {
    if (!user || !tenant) {
      setFormError('Authentication required.');
      return;
    }
    setFormError(null);

    if (editingTarget && deriveTargetEffectiveStatus(editingTarget, today) === 'Closed') {
      setFormError('Closed-period targets are read-only and cannot be modified.');
      return;
    }

    const parsedAmount = Number(amount.trim());
    if (!amount.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Target amount must be a valid number greater than zero.');
      return;
    }

    const isStore = (editingTarget ? editingTarget.entityType : entityType) === 'store';
    const emp = !isStore ? eligibleEmployees.find((e) => e.id === selectedEmpId) : undefined;
    const storeRec = isStore ? eligibleStores.find((st) => st.id === selectedEmpId) : undefined;
    if (!editingTarget && !isStore && !emp) {
      setFormError('Please select a valid target owner within your scope.');
      return;
    }
    if (!editingTarget && isStore && !storeRec) {
      setFormError('Please select a valid active store within your scope.');
      return;
    }

    const fallbackBranch = tenant.branches[0]?.id ?? '';
    const resolvedBranchId = editingTarget
      ? editingTarget.branchId || storeRec?.branchId || emp?.branchId || fallbackBranch
      : isStore
        ? storeRec?.branchId || fallbackBranch
        : emp?.branchId || user.branchId || fallbackBranch;

    if (!resolvedBranchId) {
      setFormError('No valid branch is configured for the active tenant.');
      return;
    }

    if (editingTarget) {
      if (!reason.trim()) {
        setFormError('Revision reason is required when editing a target.');
        return;
      }
      const res = upsertTarget(
        {
          ...editingTarget,
          periodType,
          periodLabel,
          effectiveFrom,
          effectiveTo,
          targetAmount: parsedAmount,
          branchId: resolvedBranchId,
        },
        false,
        {
          actor: user,
          tenant,
          directReportIds,
          employees,
          stores,
          reason: reason.trim(),
          saveAsDraft,
        }
      );
      if (!res.ok) {
        setFormError(res.error ?? 'Could not update target.');
        return;
      }
      addToast({
        title: 'Target updated',
        description: `${res.data?.entityName ?? editingTarget.entityName} (${res.data?.status ?? 'Pending Approval'})`,
        tone: 'success',
      });
      setEditorOpen(false);
      setEditingTarget(null);
      return;
    }

    if (duplicateTarget) {
      setFormError(`An active target already exists for ${duplicateTarget.entityName} (${duplicateTarget.periodLabel}). Edit the existing target instead.`);
      return;
    }

    const targetEntityName = isStore
      ? storeRec!.name
      : entityType === 'direct_reports'
        ? `${emp!.name} — Direct Reports`
        : emp!.name;

    const record: SalesTargetRecord = {
      id: `${tenant.id}-tgt-${Date.now().toString(36)}`,
      entityType,
      entityId: isStore ? storeRec!.id : emp!.id,
      entityName: targetEntityName,
      periodType,
      periodLabel,
      effectiveFrom,
      effectiveTo,
      branchId: resolvedBranchId,
      storeId: isStore ? storeRec!.id : emp!.storeId,
      reportingManagerId: entityType === 'employee' ? emp!.reportingManagerId : undefined,
      targetAmount: parsedAmount,
      confirmedOrdersValue: 0,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [{ date: today, note: 'Target assigned', deltaAmount: 0 }],
    };

    const res = upsertTarget(record, true, {
      actor: user,
      tenant,
      directReportIds,
      employees,
      stores,
      reason: reason.trim() || 'Initial allocation',
      saveAsDraft,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Could not create target.');
      return;
    }
    addToast({
      title: saveAsDraft ? 'Target saved as Draft' : 'Target submitted for approval',
      description: `${res.data?.entityName ?? targetEntityName}: ${fmt(parsedAmount)}`,
      tone: 'success',
    });
    setEditorOpen(false);
  };

  const openReassign = (t: SalesTargetRecord) => {
    if (!canEdit) {
      addToast({ title: 'Permission denied', description: 'You cannot reassign sales targets.', tone: 'warning' });
      return;
    }
    if (deriveTargetEffectiveStatus(t, today) === 'Closed') {
      addToast({ title: 'Closed target', description: 'Closed-period targets cannot be reassigned.', tone: 'warning' });
      return;
    }
    setReassignTarget(t);
    setReassignOwnerId('');
    setReassignOwnerSearch('');
    setReassignReason('');
    setReassignError(null);
  };

  const handleConfirmReassign = () => {
    if (!user || !tenant || !reassignTarget) return;
    setReassignError(null);

    if (deriveTargetEffectiveStatus(reassignTarget, today) === 'Closed') {
      setReassignError('Closed-period targets cannot be reassigned.');
      return;
    }
    if (!reassignOwnerId) {
      setReassignError('Please select a new target owner.');
      return;
    }
    if (reassignOwnerId === reassignTarget.entityId) {
      setReassignError('Select a different owner from the current target owner.');
      return;
    }
    if (!reassignReason.trim()) {
      setReassignError('Reassignment reason is required.');
      return;
    }
    const isReassignStore = reassignTarget.entityType === 'store';
    const nextStore = isReassignStore ? eligibleStores.find((st) => st.id === reassignOwnerId) : undefined;
    const nextEmp = !isReassignStore ? eligibleEmployees.find((e) => e.id === reassignOwnerId) : undefined;
    if (isReassignStore && !nextStore) {
      setReassignError('Selected store is outside your permitted scope.');
      return;
    }
    if (!isReassignStore && !nextEmp) {
      setReassignError('Selected employee is outside your permitted scope.');
      return;
    }

    const nextBranchId =
      (isReassignStore ? nextStore?.branchId : nextEmp?.branchId) ||
      reassignTarget.branchId ||
      tenant.branches[0]?.id ||
      '';
    if (!nextBranchId) {
      setReassignError('No valid branch is configured for the selected owner.');
      return;
    }

    const nextEntityName = isReassignStore
      ? nextStore!.name
      : reassignTarget.entityType === 'direct_reports'
        ? `${nextEmp!.name} — Direct Reports`
        : nextEmp!.name;

    const res = upsertTarget(
      {
        ...reassignTarget,
        entityId: isReassignStore ? nextStore!.id : nextEmp!.id,
        entityName: nextEntityName,
        branchId: nextBranchId,
        storeId: isReassignStore ? nextStore!.id : nextEmp!.storeId,
        reportingManagerId:
          reassignTarget.entityType === 'employee'
            ? nextEmp!.reportingManagerId
            : undefined,
      },
      false,
      {
        actor: user,
        tenant,
        directReportIds,
        employees,
        stores,
        reason: reassignReason.trim(),
        saveAsDraft: false,
      }
    );
    if (!res.ok) {
      setReassignError(res.error ?? 'Reassignment failed.');
      return;
    }
    setReassignTarget(null);
    setReassignReason('');
    setReassignOwnerId('');
    addToast({
      title: 'Target reassigned',
      description: `${nextEntityName} (${res.data?.status ?? 'Pending Approval'})`,
      tone: 'success',
    });
  };

  const handlePeriodTypeChange = (nextPt: TargetPeriod) => {
    const baseLabel =
      nextPt === 'Daily' ? today : nextPt === 'Yearly' ? today.slice(0, 4) : today.slice(0, 7);
    const synced = syncPeriodDates(nextPt, baseLabel, today);
    setPeriodType(nextPt);
    setPeriodLabel(synced.periodLabel);
    setEffectiveFrom(synced.effectiveFrom);
    setEffectiveTo(synced.effectiveTo);
  };

  const parsedAmountPreview = Number(amount.trim());
  const showFormattedPreview = Number.isFinite(parsedAmountPreview) && parsedAmountPreview > 0;

  return (
    <View style={styles.root}>
      <AppHeader
        title="Sales Targets"
        subtitle={`${overallPct}% ${kpiPeriod} • ${settings.includeQuotations ? 'Quotations included' : 'Quotations excluded'}`}
        showBack
        rightAction={
          canCreate ? (
            <Button
              label="Set Target"
              size="sm"
              accentColor={accent}
              icon={<Plus size={14} color={COLORS.white} />}
              onPress={openCreate}
            />
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        {/* Sub-Tabs — Performance Comparison available to ALL authorized roles */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {showMyTargetTab ? (
            <Pressable
              onPress={() => setTab('my_target')}
              style={[styles.tabBtn, tab === 'my_target' && { backgroundColor: accent }]}
            >
              <UserCheck size={14} color={tab === 'my_target' ? COLORS.white : COLORS.textSecondary} />
              <Text style={[styles.tabText, tab === 'my_target' && { color: COLORS.white }]}>
                My Target
              </Text>
            </Pressable>
          ) : null}
          {!isOwnOnlyScope ? (
            <Pressable
              onPress={() => setTab('targets')}
              style={[styles.tabBtn, tab === 'targets' && { backgroundColor: accent }]}
            >
              <Target size={14} color={tab === 'targets' ? COLORS.white : COLORS.textSecondary} />
              <Text style={[styles.tabText, tab === 'targets' && { color: COLORS.white }]}>
                Targets & Allocation
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              setCompBasis(settings.basis);
              setTab('comparison');
            }}
            style={[styles.tabBtn, tab === 'comparison' && { backgroundColor: accent }]}
          >
            <BarChart3 size={14} color={tab === 'comparison' ? COLORS.white : COLORS.textSecondary} />
            <Text style={[styles.tabText, tab === 'comparison' && { color: COLORS.white }]}>
              Performance Comparison
            </Text>
          </Pressable>
        </ScrollView>

        {tab !== 'comparison' ? (
          <>
            {/* Achievement Basis Card — Shown on Targets & Allocation only (matches Web: not shown on My Target) */}
            {tab === 'targets' ? (
            <Card style={{ gap: 10 }}>
              <View style={styles.basisHeader}>
                <View style={styles.basisTitleWrap}>
                  <SlidersHorizontal size={16} color={accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.basisTitle}>Achievement Basis</Text>
                    <Text style={styles.basisDesc}>
                      Commercial milestone counted toward target achievement. Quotations are excluded by default.
                    </Text>
                  </View>
                </View>
                {!canConfigure ? (
                  <StatusPill label="Read-Only" tone="neutral" hideDot />
                ) : null}
              </View>

              <View style={styles.basisOptions}>
                {BASIS_OPTIONS.map((opt) => {
                  const selected = settings.basis === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      disabled={!canConfigure}
                      onPress={() => handleToggleBasis(opt.key)}
                      style={[
                        styles.basisOptionCard,
                        selected && { backgroundColor: accentSoft, borderColor: accent },
                        !canConfigure && styles.readOnlyDim,
                      ]}
                    >
                      <View style={styles.basisOptionTop}>
                        <Text style={[styles.basisOptionLabel, selected && { color: COLORS.textPrimary }]}>
                          {opt.label}
                        </Text>
                        {selected ? (
                          <CheckCircle2 size={15} color={accent} />
                        ) : !canConfigure ? (
                          <Lock size={13} color={COLORS.textMuted} />
                        ) : null}
                      </View>
                      <Text style={styles.basisOptionDesc}>{opt.desc}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.basisRuleRow}>
                <Info size={14} color={accent} />
                <Text style={styles.basisRuleText}>
                  Include accepted quotations: <Text style={styles.bold}>{settings.includeQuotations ? 'Yes' : 'No (Default)'}</Text>
                </Text>
                {canConfigure ? (
                  <Pressable onPress={handleToggleQuotations} style={styles.toggleBtn}>
                    <Text style={[styles.toggleBtnText, { color: accent }]}>
                      {settings.includeQuotations ? 'Disable' : 'Enable'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </Card>
            ) : null}

            {/* Non-Overlapping Summary KPIs */}
            <View style={styles.kpiRow}>
              <StatCard
                label={`${kpiPeriod} Target Value`}
                value={fmt(totalTarget)}
                subtitle={
                  entityFilter === 'all'
                    ? 'Non-overlapping approved rollup'
                    : `${filtered.filter((t) => t.periodType === kpiPeriod && isTargetCurrentlyEffective(t, today)).length} approved target(s)`
                }
                icon={<Target size={15} color={accent} />}
                accentSoft={accentSoft}
              />
              <StatCard
                label={`Achieved (${kpiPeriod})`}
                value={fmt(totalAchieved)}
                delta={`${overallPct}%`}
                deltaTone={overallPct >= 80 ? 'positive' : 'neutral'}
                subtitle={formatBasisLabel(settings.basis)}
                icon={<TrendingUp size={15} color={accent} />}
                accentSoft={accentSoft}
              />
            </View>
            <View style={styles.kpiSingleRow}>
              <StatCard
                label="Remaining to Goal"
                value={fmt(totalRemaining)}
                subtitle={settings.includeQuotations ? 'Includes accepted quotations' : 'Quotations excluded'}
                icon={<History size={15} color={accent} />}
                accentSoft={accentSoft}
              />
            </View>

            {/* My Target Achievement Graph (matches Web SalesTargetsPage.tsx L631-703) */}
            {tab === 'my_target' ? (
              <Card style={{ gap: 12 }}>
                <CardHeader
                  title={`Target vs Achieved (${kpiPeriod})`}
                  subtitle={`Your assigned target progress by ${formatBasisLabel(settings.basis)}`}
                />
                {myTargetChartRows.length === 0 ? (
                  <EmptyState
                    title="No active approved target"
                    description="No approved target is currently active for the selected period."
                  />
                ) : (
                  <TargetComparisonChart
                    rows={myTargetChartRows}
                    formatCurrency={fmt}
                    accentColor={accent}
                    showRemainingDetail
                  />
                )}
              </Card>
            ) : null}

            {/* Search & Filters */}
            <Input
              placeholder="Search owner or period..."
              value={query}
              onChangeText={setQuery}
              leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {(['Monthly', 'Daily', 'Yearly', 'All'] as const).map((p) => (
                <Pressable
                  key={p}
                  onPress={() => setPeriodFilter(p)}
                  style={[styles.smallChip, periodFilter === p && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
                >
                  <Text style={[styles.smallChipText, periodFilter === p && { color: COLORS.white }]}>
                    {p === 'All' ? 'All Periods' : p}
                  </Text>
                </Pressable>
              ))}
              {tab === 'targets' && !isSalesManagerScope && hasTeamScope
                ? (['all', 'employee', 'direct_reports', 'store'] as const).map((ent) => (
                    <Pressable
                      key={ent}
                      onPress={() => setEntityFilter(ent)}
                      style={[
                        styles.smallChip,
                        entityFilter === ent && { backgroundColor: accent, borderColor: accent },
                      ]}
                    >
                      <Text style={[styles.smallChipText, entityFilter === ent && { color: COLORS.white }]}>
                        {ent === 'all'
                          ? 'All Targets'
                          : ent === 'employee'
                            ? 'Employees'
                            : ent === 'direct_reports'
                              ? 'Direct Reports'
                              : 'Stores'}
                      </Text>
                    </Pressable>
                  ))
                : null}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {STATUS_OPTIONS.map((st) => (
                <Pressable
                  key={st}
                  onPress={() => setStatusFilter(st)}
                  style={[
                    styles.smallChip,
                    statusFilter === st && { backgroundColor: COLORS.info, borderColor: COLORS.info },
                  ]}
                >
                  <Text style={[styles.smallChipText, statusFilter === st && { color: COLORS.white }]}>
                    {st === 'All' ? 'All Statuses' : st}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* Target Cards */}
            {filtered.length === 0 ? (
              <Card>
                <EmptyState
                  title="No sales targets found"
                  description="Adjust filters or create a new target."
                />
              </Card>
            ) : (
              filtered.map((t) => {
                const achieved = computeTargetAchieved(t, settings);
                const remaining = Math.max(0, t.targetAmount - achieved);
                // Targets tab caps % at 100%, matching Web SalesTargetsPage.tsx L667
                const pct = t.targetAmount > 0 ? Math.min(100, Math.round((achieved / t.targetAmount) * 100)) : 0;
                const effStatus = deriveTargetEffectiveStatus(t, today);
                const canMutateTarget = canEdit && effStatus !== 'Closed';
                const canReassign =
                  canMutateTarget &&
                  (t.entityType === 'store' ? eligibleStores.length > 1 : eligibleEmployees.length > 1);
                return (
                  <Card key={t.id}>
                    <View style={styles.topRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entityName}>{formatTargetOwnerName(t.entityName)}</Text>
                        <Text style={styles.meta}>
                          {t.entityType === 'direct_reports'
                            ? 'Direct Reports'
                            : t.entityType === 'store'
                              ? 'Store'
                              : 'Employee'} • {t.periodType} • {formatTargetPeriodLabel(t.periodType, t.periodLabel)}
                          {t.effectiveFrom ? ` (${t.effectiveFrom}${t.effectiveTo ? ` → ${t.effectiveTo}` : ''})` : ''}
                        </Text>
                      </View>
                      <StatusPill
                        label={effStatus}
                        tone={mapStatusToTone(effStatus)}
                      />
                    </View>

                    <View style={{ marginTop: 12 }}>
                      <TargetProgressBar
                        label={`Goal: ${fmt(t.targetAmount)}`}
                        rightText={`${fmt(achieved)} (${pct}%)`}
                        percent={pct}
                        color={accent}
                      />
                    </View>

                    <View style={styles.summaryRow}>
                      <View style={styles.summaryBox}>
                        <Text style={styles.poolLabel}>Remaining</Text>
                        <Text style={styles.poolVal}>{fmt(remaining)}</Text>
                      </View>
                      <View style={styles.summaryBox}>
                        <Text style={styles.poolLabel}>Quotes (Open)</Text>
                        <Text style={styles.poolVal}>{fmt(t.quotationsValue)}</Text>
                      </View>
                    </View>

                    <View style={styles.poolRow}>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Orders</Text>
                        <Text style={styles.poolVal}>{fmt(t.confirmedOrdersValue)}</Text>
                      </View>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Invoiced</Text>
                        <Text style={styles.poolVal}>{fmt(t.invoicedValue)}</Text>
                      </View>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Collected</Text>
                        <Text style={styles.poolVal}>{fmt(t.collectedPaymentsValue)}</Text>
                      </View>
                    </View>

                    <View style={styles.btnRow}>
                      {canMutateTarget ? (
                        <Button
                          label="Edit"
                          size="sm"
                          variant="outline"
                          icon={<Edit3 size={13} color={COLORS.textPrimary} />}
                          onPress={() => openEdit(t)}
                        />
                      ) : null}
                      {canReassign ? (
                        <Button
                          label="Reassign"
                          size="sm"
                          variant="outline"
                          icon={<UserCheck size={13} color={COLORS.textPrimary} />}
                          onPress={() => openReassign(t)}
                        />
                      ) : null}
                      <Button
                        label="Details"
                        size="sm"
                        variant="outline"
                        icon={<History size={13} color={COLORS.textPrimary} />}
                        onPress={() => setDetailsTarget(t)}
                      />
                    </View>
                  </Card>
                );
              })
            )}
          </>
        ) : (
          /* Performance Comparison Tab */
          <>
            <Card style={{ gap: 10 }}>
              <CardHeader
                title="Comparison Filters"
                subtitle="Compares only Approved, currently effective targets in your scope."
              />
              {targetScope !== 'own' ? (
                <>
                  <Text style={styles.filterGroupLabel}>Entity Scope</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                    {(['all', 'employee', 'direct_reports', ...(targetScope !== 'direct_reports' ? ['store' as const] : [])] as EntityFilterType[]).map((et) => (
                      <Pressable
                        key={et}
                        onPress={() => setCompEntityFilter(et)}
                        style={[styles.smallChip, compEntityFilter === et && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.smallChipText, compEntityFilter === et && { color: COLORS.white }]}>
                          {et === 'all'
                            ? 'All Scoped'
                            : et === 'employee'
                              ? 'Employees'
                              : et === 'direct_reports'
                                ? 'Direct Reports / Managers'
                                : 'Stores'}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </>
              ) : null}

              <Text style={styles.filterGroupLabel}>Period</Text>
              <View style={styles.chips}>
                {(['Monthly', 'Daily', 'Yearly'] as TargetPeriod[]).map((pt) => (
                  <Pressable
                    key={pt}
                    onPress={() => setCompPeriod(pt)}
                    style={[styles.smallChip, compPeriod === pt && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary }]}
                  >
                    <Text style={[styles.smallChipText, compPeriod === pt && { color: COLORS.white }]}>{pt}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.filterGroupLabel}>Comparison Basis</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {BASIS_OPTIONS.map((opt) => (
                  <Pressable
                    key={opt.key}
                    onPress={() => setCompBasis(opt.key)}
                    style={[styles.smallChip, compBasis === opt.key && { backgroundColor: COLORS.info, borderColor: COLORS.info }]}
                  >
                    <Text style={[styles.smallChipText, compBasis === opt.key && { color: COLORS.white }]}>
                      {opt.key === 'confirmed_orders'
                        ? 'Confirmed Orders'
                        : opt.key === 'invoiced_value'
                          ? 'Invoiced Value'
                          : 'Collected Payments'}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </Card>

            {/* 4 Comparison KPIs */}
            <View style={styles.kpiRow}>
              <StatCard
                label={`${compPeriod} Target`}
                value={fmt(compSummary.totalTarget)}
                subtitle={`${comparisonRows.length} active approved target(s)`}
                icon={<Target size={15} color={accent} />}
                accentSoft={accentSoft}
              />
              <StatCard
                label="Achieved"
                value={fmt(compSummary.totalAchieved)}
                delta={`${compOverallPct}%`}
                deltaTone={compOverallPct >= 80 ? 'positive' : 'neutral'}
                subtitle={formatBasisLabel(compBasis)}
                icon={<TrendingUp size={15} color={accent} />}
                accentSoft={accentSoft}
              />
            </View>
            <View style={styles.kpiRow}>
              <StatCard
                label="Remaining"
                value={fmt(Math.max(0, compSummary.totalTarget - compSummary.totalAchieved))}
                subtitle="Gap to active goal"
                icon={<History size={15} color={accent} />}
                accentSoft={accentSoft}
              />
              <StatCard
                label="Achievement %"
                value={`${compOverallPct}%`}
                subtitle={compEntityFilter === 'all' ? 'Non-overlapping rollup' : `${compEntityFilter.replace('_', ' ')} scope`}
                icon={<BarChart3 size={15} color={accent} />}
                accentSoft={accentSoft}
              />
            </View>

            {/* Target vs Achieved Chart */}
            <Card style={{ gap: 12 }}>
              <CardHeader
                title={`Target vs Achieved (${compPeriod})`}
                subtitle={`Ranked by ${formatBasisLabel(compBasis)}`}
              />
              {comparisonRows.length === 0 ? (
                <EmptyState
                  title="No active approved targets"
                  description="Switch period or scope filter to view eligible targets."
                />
              ) : (
                <TargetComparisonChart
                  rows={comparisonRows}
                  formatCurrency={fmt}
                  accentColor={accent}
                />
              )}
            </Card>

            {/* Comparison Leaderboard */}
            <Card style={{ gap: 12 }}>
              <CardHeader title="Performance Ranking" subtitle="Uncapped achievement % with achieved-value tie-breaker" />
              {comparisonRows.length === 0 ? (
                <EmptyState
                  title="No ranking rows"
                  description="Only Approved, currently effective targets appear here."
                />
              ) : (
                comparisonRows.map((row, idx) => (
                  <View key={row.id} style={styles.rankCard}>
                    <View style={styles.topRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entityName}>
                          #{idx + 1} {row.owner}
                        </Text>
                        <Text style={styles.meta}>
                          {row.entityType === 'direct_reports'
                            ? 'Direct Reports'
                            : row.entityType === 'store'
                              ? 'Store'
                              : 'Employee'} • {row.periodLabel}
                        </Text>
                      </View>
                      <StatusPill
                        label={
                          row.entityType === 'direct_reports'
                            ? 'Direct Reports'
                            : row.entityType === 'store'
                              ? 'Store'
                              : 'Employee'
                        }
                        tone="neutral"
                        hideDot
                      />
                    </View>
                    <View style={styles.poolRow}>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Target</Text>
                        <Text style={styles.poolVal}>{fmt(row.target)}</Text>
                      </View>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Achieved</Text>
                        <Text style={styles.poolVal}>{fmt(row.achieved)}</Text>
                      </View>
                      <View style={styles.poolBox}>
                        <Text style={styles.poolLabel}>Remaining</Text>
                        <Text style={styles.poolVal}>{fmt(row.remaining)}</Text>
                      </View>
                    </View>
                    <View style={{ marginTop: 8 }}>
                      <TargetProgressBar
                        label="Achievement"
                        rightText={`${row.pct}%`}
                        percent={row.pct}
                        color={accent}
                      />
                    </View>
                  </View>
                ))
              )}
            </Card>
          </>
        )}
      </ScrollView>

      {/* Create / Edit Target BottomSheet */}
      <BottomSheet
        visible={editorOpen}
        title={editingTarget ? 'Edit Sales Target' : 'Set Sales Target'}
        onClose={() => {
          setEditorOpen(false);
          setEditingTarget(null);
          setFormError(null);
        }}
      >
        {formError ? (
          <View style={styles.errorBanner}>
            <AlertTriangle size={15} color={COLORS.dangerFg} />
            <Text style={styles.errorBannerText}>{formError}</Text>
          </View>
        ) : null}

        <Text style={styles.label}>Target Level</Text>
        <View style={styles.chips}>
          {(['employee', 'direct_reports', ...(eligibleStores.length > 0 || editingTarget?.entityType === 'store' ? ['store' as const] : [])] as SupportedEntityType[]).map((et) => (
            <Pressable
              key={et}
              disabled={Boolean(editingTarget)}
              onPress={() => {
                setEntityType(et);
                setOwnerSearch('');
                if (et === 'store') {
                  setSelectedEmpId(eligibleStores[0]?.id ?? '');
                } else {
                  const nextEmp =
                    et === 'direct_reports'
                      ? eligibleEmployees.find((e) => e.id === user?.id) ?? eligibleEmployees[0]
                      : eligibleEmployees.find((e) => e.roleCategory === 'field_sales_executive') ?? eligibleEmployees[0];
                  setSelectedEmpId(nextEmp?.id ?? '');
                }
              }}
              style={[
                styles.chip,
                entityType === et && { backgroundColor: accent, borderColor: accent },
                editingTarget && styles.readOnlyDim,
              ]}
            >
              <Text style={[styles.chipText, entityType === et && { color: COLORS.white }]}>
                {et === 'employee' ? 'Employee' : et === 'direct_reports' ? 'Direct Reports' : 'Store'}
              </Text>
            </Pressable>
          ))}
        </View>

        {!editingTarget ? (
          <>
            <Text style={styles.label}>{entityType === 'store' ? 'Select Store' : 'Select Owner'}</Text>
            <Input
              placeholder={
                entityType === 'store'
                  ? 'Search store name, code, or branch...'
                  : 'Search name, designation, or branch...'
              }
              value={ownerSearch}
              onChangeText={setOwnerSearch}
              leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
            />
            <View style={[styles.chips, { marginTop: 8 }]}>
              {entityType === 'store' ? (
                filteredStoreOptions.length === 0 ? (
                  <Text style={styles.meta}>No active stores in your branch scope.</Text>
                ) : (
                  filteredStoreOptions.map((st) => {
                    const active = st.id === selectedEmpId;
                    return (
                      <Pressable
                        key={st.id}
                        onPress={() => setSelectedEmpId(st.id)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                          {st.name} • {st.branchName}
                        </Text>
                      </Pressable>
                    );
                  })
                )
              ) : filteredOwnerOptions.length === 0 ? (
                <Text style={styles.meta}>No matching employees in your scope.</Text>
              ) : (
                filteredOwnerOptions.map((e) => {
                  const active = e.id === selectedEmpId;
                  const bName = branchNameOf(e.branchId);
                  return (
                    <Pressable
                      key={e.id}
                      onPress={() => setSelectedEmpId(e.id)}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                        {entityType === 'direct_reports' ? `${e.name} — Team` : e.name}
                        {bName ? ` • ${bName}` : ''}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          </>
        ) : (
          <View style={[styles.infoBox, { marginTop: 12 }]}>
            <Text style={styles.infoLabel}>Target Owner</Text>
            <Text style={styles.infoValue}>{editingTarget.entityName}</Text>
          </View>
        )}

        {duplicateTarget ? (
          <View style={styles.dupBanner}>
            <View style={styles.dupHeader}>
              <AlertTriangle size={16} color={COLORS.warningFg} />
              <Text style={styles.dupTitle}>
                Active target already exists for {duplicateTarget.entityName} ({duplicateTarget.periodLabel})
              </Text>
            </View>
            <Text style={styles.dupBody}>
              Current target: {fmt(duplicateTarget.targetAmount)} ({deriveTargetEffectiveStatus(duplicateTarget, today)}). Revise it instead of creating a duplicate.
            </Text>
            {canEdit && deriveTargetEffectiveStatus(duplicateTarget, today) !== 'Closed' ? (
              <Button
                label="Edit Existing Target"
                size="sm"
                variant="outline"
                icon={<Edit3 size={13} color={COLORS.textPrimary} />}
                onPress={() => openEdit(duplicateTarget)}
              />
            ) : null}
          </View>
        ) : null}

        <Text style={styles.label}>Period Type</Text>
        <View style={styles.chips}>
          {(['Monthly', 'Daily', 'Yearly'] as TargetPeriod[]).map((p) => (
            <Pressable
              key={p}
              onPress={() => handlePeriodTypeChange(p)}
              style={[styles.chip, periodType === p && { backgroundColor: accent, borderColor: accent }]}
            >
              <Text style={[styles.chipText, periodType === p && { color: COLORS.white }]}>{p}</Text>
            </Pressable>
          ))}
        </View>

        {periodType === 'Yearly' ? (
          <>
            <Text style={styles.label}>Target Year</Text>
            <View style={styles.monthStepper}>
              <Pressable
                style={styles.stepBtn}
                onPress={() => {
                  const baseYr = Number(periodLabel.slice(0, 4)) || Number(today.slice(0, 4));
                  const synced = syncPeriodDates('Yearly', String(baseYr - 1), today);
                  setPeriodLabel(synced.periodLabel);
                  setEffectiveFrom(synced.effectiveFrom);
                  setEffectiveTo(synced.effectiveTo);
                }}
              >
                <ChevronLeft size={18} color={COLORS.textPrimary} />
              </Pressable>
              <Text style={styles.monthStepperText}>{periodLabel}</Text>
              <Pressable
                style={styles.stepBtn}
                onPress={() => {
                  const baseYr = Number(periodLabel.slice(0, 4)) || Number(today.slice(0, 4));
                  const synced = syncPeriodDates('Yearly', String(baseYr + 1), today);
                  setPeriodLabel(synced.periodLabel);
                  setEffectiveFrom(synced.effectiveFrom);
                  setEffectiveTo(synced.effectiveTo);
                }}
              >
                <ChevronRight size={18} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          </>
        ) : periodType === 'Monthly' ? (
          <>
            <Text style={styles.label}>Target Month</Text>
            <View style={styles.monthStepper}>
              <Pressable
                style={styles.stepBtn}
                onPress={() => {
                  const synced = syncPeriodDates('Monthly', shiftMonthLabel(periodLabel, -1), today);
                  setPeriodLabel(synced.periodLabel);
                  setEffectiveFrom(synced.effectiveFrom);
                  setEffectiveTo(synced.effectiveTo);
                }}
              >
                <ChevronLeft size={18} color={COLORS.textPrimary} />
              </Pressable>
              <Text style={styles.monthStepperText}>{periodLabel}</Text>
              <Pressable
                style={styles.stepBtn}
                onPress={() => {
                  const synced = syncPeriodDates('Monthly', shiftMonthLabel(periodLabel, 1), today);
                  setPeriodLabel(synced.periodLabel);
                  setEffectiveFrom(synced.effectiveFrom);
                  setEffectiveTo(synced.effectiveTo);
                }}
              >
                <ChevronRight size={18} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          </>
        ) : (
          <View style={{ marginTop: 12 }}>
            <Text style={styles.fieldLabel}>Target Date</Text>
            <DatePickerField
              value={periodLabel}
              allowClear={false}
              accentColor={accent}
              accessibilityLabel="Select Target Date"
              onChange={(iso) => {
                const synced = syncPeriodDates('Daily', iso, today);
                setPeriodLabel(synced.periodLabel);
                setEffectiveFrom(synced.effectiveFrom);
                setEffectiveTo(synced.effectiveTo);
              }}
            />
          </View>
        )}

        <View style={styles.dateRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>Effective From</Text>
            <DatePickerField
              value={effectiveFrom}
              allowClear={false}
              accentColor={accent}
              accessibilityLabel="Select Effective From Date"
              onChange={setEffectiveFrom}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>Effective To</Text>
            <DatePickerField
              value={effectiveTo}
              allowClear={false}
              accentColor={accent}
              accessibilityLabel="Select Effective To Date"
              onChange={setEffectiveTo}
            />
          </View>
        </View>

        <Input
          label={`Target Amount (${tenant?.currency ?? 'INR'}) *`}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          containerStyle={{ marginTop: 12 }}
        />
        {showFormattedPreview ? (
          <Text style={styles.previewText}>
            Formatted: <Text style={styles.bold}>{fmt(parsedAmountPreview)}</Text>
          </Text>
        ) : null}

        <Input
          label={editingTarget ? 'Revision Reason *' : 'Notes / Instructions (Optional)'}
          value={reason}
          onChangeText={setReason}
          placeholder={
            editingTarget
              ? 'Explain why target amount or dates changed...'
              : 'Optional quota context or instructions...'
          }
          multiline
          containerStyle={{ marginTop: 12 }}
        />

        <Pressable
          onPress={() => setSaveAsDraft((prev) => !prev)}
          style={styles.checkboxRow}
        >
          <View style={[styles.checkboxBox, saveAsDraft && { backgroundColor: accent, borderColor: accent }]}>
            {saveAsDraft ? <Text style={styles.checkboxTick}>✓</Text> : null}
          </View>
          <Text style={styles.checkboxLabel}>Save as Draft (do not submit for approval yet)</Text>
        </Pressable>

        <Button
          label={saveAsDraft ? 'Save Draft' : 'Submit for Approval'}
          fullWidth
          accentColor={accent}
          style={{ marginTop: 16 }}
          onPress={handleSaveTarget}
        />
      </BottomSheet>

      {/* Details & Audit History BottomSheet */}
      <BottomSheet
        visible={!!detailsTarget}
        title={detailsTarget ? formatTargetOwnerName(detailsTarget.entityName) : 'Target Details'}
        subtitle={
          detailsTarget
            ? `${detailsTarget.periodType} Target (${formatTargetPeriodLabel(detailsTarget.periodType, detailsTarget.periodLabel)})`
            : undefined
        }
        onClose={() => setDetailsTarget(null)}
      >
        {detailsTarget ? (() => {
          const effStatus = deriveTargetEffectiveStatus(detailsTarget, today);
          return (
            <View style={{ gap: 14 }}>
              {/* Target & Approval Information */}
              <View style={styles.detailCard}>
                <View style={styles.topRow}>
                  <Text style={styles.detailSectionTitle}>Target & Approval Status</Text>
                  <StatusPill label={effStatus} tone={mapStatusToTone(effStatus)} />
                </View>
                <Text style={styles.detailLine}>
                  <Text style={styles.bold}>Target Level:</Text>{' '}
                  {detailsTarget.entityType === 'direct_reports'
                    ? 'Direct Reports'
                    : detailsTarget.entityType === 'store'
                      ? 'Store'
                      : 'Employee'}
                </Text>
                <Text style={styles.detailLine}>
                  <Text style={styles.bold}>Period:</Text> {detailsTarget.periodType} ({detailsTarget.periodLabel})
                </Text>
                <Text style={styles.detailLine}>
                  <Text style={styles.bold}>Target Amount:</Text> {fmt(detailsTarget.targetAmount)}
                </Text>
                <Text style={styles.detailLine}>
                  <Text style={styles.bold}>Effective:</Text>{' '}
                  {detailsTarget.effectiveFrom ?? '—'} → {detailsTarget.effectiveTo ?? '—'}
                </Text>
                {effStatus === 'Approved' && detailsTarget.approvedBy ? (
                  <Text style={styles.detailLine}>
                    <Text style={styles.bold}>Approved By:</Text> {detailsTarget.approvedBy}
                    {detailsTarget.approvedAt ? ` (${detailsTarget.approvedAt})` : ''}
                  </Text>
                ) : null}
                {effStatus !== 'Approved' && detailsTarget.approvedBy ? (
                  <Text style={[styles.detailLine, { color: COLORS.textMuted }]}>
                    <Text style={styles.bold}>Previous Approval (superseded):</Text> {detailsTarget.approvedBy}
                    {detailsTarget.approvedAt ? ` (${detailsTarget.approvedAt})` : ''}
                  </Text>
                ) : null}
                {effStatus === 'Pending Approval' ? (
                  <Text style={[styles.detailLine, { color: COLORS.warningFg }]}>
                    Awaiting admin approval for the current revision.
                  </Text>
                ) : effStatus === 'Draft' ? (
                  <Text style={[styles.detailLine, { color: COLORS.textMuted }]}>
                    Saved as draft — not yet submitted for approval.
                  </Text>
                ) : effStatus === 'Rejected' ? (
                  <Text style={[styles.detailLine, { color: COLORS.dangerFg }]}>
                    Rejected — revise and resubmit for approval.
                  </Text>
                ) : null}
                {detailsTarget.validationNote ? (
                  <Text style={[styles.detailLine, { color: COLORS.warningFg }]}>
                    {detailsTarget.validationNote}
                  </Text>
                ) : null}
              </View>

              {/* Achievement Breakdown */}
              <View style={styles.detailCard}>
                <Text style={styles.detailSectionTitle}>Achievement Breakdown by Basis</Text>
                <Text style={styles.meta}>
                  Active basis: {formatBasisLabel(settings.basis)} • Quotations {settings.includeQuotations ? 'included' : 'excluded'}
                </Text>
                <View style={styles.breakdownRow}>
                  <Text style={styles.breakdownLabel}>Confirmed Order Value</Text>
                  <Text style={styles.breakdownVal}>{fmt(detailsTarget.confirmedOrdersValue)}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <Text style={styles.breakdownLabel}>Invoiced Value</Text>
                  <Text style={styles.breakdownVal}>{fmt(detailsTarget.invoicedValue)}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <Text style={styles.breakdownLabel}>Collected Payment Value</Text>
                  <Text style={styles.breakdownVal}>{fmt(detailsTarget.collectedPaymentsValue)}</Text>
                </View>
                <View style={[styles.breakdownRow, styles.breakdownDivider]}>
                  <Text style={styles.breakdownLabel}>Open Quotations</Text>
                  <Text style={styles.breakdownVal}>{fmt(detailsTarget.quotationsValue)}</Text>
                </View>
              </View>

              {/* Revision & Approval Audit History */}
              <View style={{ gap: 8 }}>
                <Text style={styles.detailSectionTitle}>Revision & Approval Audit History</Text>
                {!detailsTarget.auditHistory || detailsTarget.auditHistory.length === 0 ? (
                  <Text style={styles.meta}>No revisions recorded since initial allocation.</Text>
                ) : (
                  detailsTarget.auditHistory.map((a, idx) => (
                    <View key={`${a.at}-${idx}`} style={styles.historyRow}>
                      <View style={styles.topRow}>
                        <Text style={styles.historyNote}>
                          {a.action}{a.status ? ` (${a.status})` : ''}
                        </Text>
                        <Text style={styles.meta}>{a.at}</Text>
                      </View>
                      <Text style={styles.meta}>Updated by: {a.by}</Text>
                      {a.previousAmount !== undefined && a.newAmount !== undefined ? (
                        <Text style={styles.meta}>
                          Amount: {fmt(a.previousAmount)} → {fmt(a.newAmount)}
                        </Text>
                      ) : null}
                      {a.effectiveFrom && a.effectiveTo ? (
                        <Text style={styles.meta}>
                          Effective: {a.effectiveFrom} → {a.effectiveTo}
                        </Text>
                      ) : null}
                      {a.reason ? <Text style={styles.meta}>Reason: {a.reason}</Text> : null}
                    </View>
                  ))
                )}
              </View>

              {/* Contribution History */}
              <View style={{ gap: 8 }}>
                <Text style={styles.detailSectionTitle}>Contribution History</Text>
                {detailsTarget.history.length === 0 ? (
                  <Text style={styles.meta}>No historical adjustments recorded yet.</Text>
                ) : (
                  detailsTarget.history.map((h, idx) => (
                    <View key={`${h.date}-${idx}`} style={[styles.historyRow, styles.contribRow]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.historyNote}>{h.note}</Text>
                        <Text style={styles.meta}>{h.date}</Text>
                      </View>
                      <Text
                        style={[
                          styles.contribDelta,
                          { color: h.deltaAmount < 0 ? COLORS.dangerFg : COLORS.successFg },
                        ]}
                      >
                        {h.deltaAmount >= 0 ? `+${fmt(h.deltaAmount)}` : fmt(h.deltaAmount)}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </View>
          );
        })() : null}
      </BottomSheet>

      {/* Reassign Target Owner BottomSheet */}
      <BottomSheet
        visible={!!reassignTarget}
        title="Reassign Sales Target"
        subtitle={reassignTarget ? `${reassignTarget.entityName} • Moves to Pending Approval` : undefined}
        onClose={() => {
          setReassignTarget(null);
          setReassignError(null);
        }}
      >
        {reassignError ? (
          <View style={styles.errorBanner}>
            <AlertTriangle size={15} color={COLORS.dangerFg} />
            <Text style={styles.errorBannerText}>{reassignError}</Text>
          </View>
        ) : null}

        <Text style={styles.label}>
          {reassignTarget?.entityType === 'store' ? 'New Store' : 'New Target Owner'}
        </Text>
        <Input
          placeholder={
            reassignTarget?.entityType === 'store'
              ? 'Search store name, code, or branch...'
              : 'Search owner, role, or branch...'
          }
          value={reassignOwnerSearch}
          onChangeText={setReassignOwnerSearch}
          leftIcon={<Search size={16} color={COLORS.textPlaceholder} />}
        />
        <View style={[styles.chips, { marginTop: 8 }]}>
          {reassignTarget?.entityType === 'store' ? (
            filteredReassignStores.length === 0 ? (
              <Text style={styles.meta}>No other active stores in your scope.</Text>
            ) : (
              filteredReassignStores.map((st) => {
                const active = reassignOwnerId === st.id;
                return (
                  <Pressable
                    key={st.id}
                    onPress={() => setReassignOwnerId(st.id)}
                    style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                      {st.name}
                    </Text>
                  </Pressable>
                );
              })
            )
          ) : filteredReassignOwners.length === 0 ? (
            <Text style={styles.meta}>No other eligible owners in your scope.</Text>
          ) : (
            filteredReassignOwners.map((emp) => {
              const active = reassignOwnerId === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setReassignOwnerId(emp.id)}
                  style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                    {emp.name}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
        <Input
          label="Reassignment Reason *"
          value={reassignReason}
          onChangeText={setReassignReason}
          placeholder="Territory handover or rep reassignment..."
          multiline
          containerStyle={{ marginTop: 12 }}
        />
        <Button
          label="Submit Reassignment"
          fullWidth
          accentColor={accent}
          style={{ marginTop: 16 }}
          onPress={handleConfirmReassign}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 36 },
  tabRow: { flexDirection: 'row', backgroundColor: COLORS.surfaceSubtle, borderRadius: RADIUS.lg, padding: 4, gap: 4 },
  tabBtn: { flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 9, borderRadius: RADIUS.md },
  tabText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  basisHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  basisTitleWrap: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  basisTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  basisDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  basisOptions: { gap: 8 },
  basisOptionCard: { padding: 11, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  basisOptionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  basisOptionLabel: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  basisOptionDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  basisRuleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  basisRuleText: { flex: 1, fontSize: 11, color: COLORS.textSecondary },
  toggleBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  toggleBtnText: { fontSize: 11, fontWeight: '700' },
  readOnlyDim: { opacity: 0.72 },
  kpiRow: { flexDirection: 'row', gap: 10 },
  kpiSingleRow: { flexDirection: 'row' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  filterGroupLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, marginTop: 2 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  entityName: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary },
  meta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  summaryRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  summaryBox: { flex: 1, padding: 8, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle },
  poolRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  poolBox: { flex: 1, padding: 8, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle },
  poolLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  poolVal: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2, fontVariant: ['tabular-nums'] },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  rankCard: { padding: 12, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginTop: 12, marginBottom: 6 },
  fieldLabel: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textHeading, marginBottom: 6 },
  dateRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  monthStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  stepBtn: { padding: 6, borderRadius: RADIUS.sm, backgroundColor: COLORS.surfaceSubtle },
  monthStepperText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  previewText: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  bold: { fontWeight: '700', color: COLORS.textPrimary },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  checkboxBox: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  checkboxTick: { color: COLORS.white, fontSize: 13, fontWeight: '800', lineHeight: 16 },
  checkboxLabel: { flex: 1, fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: RADIUS.md, backgroundColor: COLORS.dangerSoft, borderWidth: 1, borderColor: COLORS.dangerFg, marginBottom: 8 },
  errorBannerText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.dangerFg },
  dupBanner: { gap: 8, padding: 12, borderRadius: RADIUS.md, backgroundColor: COLORS.warningSoft, borderWidth: 1, borderColor: COLORS.warningFg, marginTop: 12 },
  dupHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dupTitle: { flex: 1, fontSize: 12, fontWeight: '700', color: COLORS.warningFg },
  dupBody: { fontSize: 11, color: COLORS.textPrimary },
  infoBox: { padding: 10, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, borderWidth: 1, borderColor: COLORS.border },
  infoLabel: { fontSize: 10, fontWeight: '600', color: COLORS.textMuted },
  infoValue: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  detailCard: { padding: 12, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSubtle, gap: 6 },
  detailSectionTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  detailLine: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  breakdownDivider: { paddingTop: 6, marginTop: 4, borderTopWidth: 1, borderTopColor: COLORS.border },
  breakdownLabel: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  breakdownVal: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  historyRow: { padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSubtle, gap: 2 },
  historyNote: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textPrimary },
  contribRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  contribDelta: { fontSize: FONT_SIZE.xs, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
