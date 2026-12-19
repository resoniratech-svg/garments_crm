import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Clock,
  Edit3,
  Eye,
  GitBranch,
  LayoutGrid,
  List,
  Lock,
  Mail,
  MapPin,
  Phone,
  Plus,
  Power,
  Search,
  Store,
  Users,
  Warehouse,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { OrgStore, OrgWarehouse, TenantBranch } from '@/types/erp';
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
  StatusPill,
} from '@/components/ui/primitives';

type LocationKind = 'branches' | 'stores' | 'warehouses';

const DEFAULT_BRANCH_TYPES = [
  'Head Office',
  'Regional Branch',
  'Distribution Hub',
];

const DEFAULT_STORE_TYPES = [
  'Flagship Store',
  'Retail Outlet',
  'Showroom',
  'Factory Outlet',
];

const DEFAULT_WAREHOUSE_TYPES = [
  'Central Warehouse',
  'Regional Depot',
  'Fulfillment Center',
];

export const LocationsPage: React.FC<{ kind: LocationKind }> = ({ kind }) => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const stores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const warehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const balances = useAppStore((s) => s.tenantStockBalances[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertBranch = useAppStore((s) => s.upsertBranch);
  const upsertStore = useAppStore((s) => s.upsertStore);
  const upsertWarehouse = useAppStore((s) => s.upsertWarehouse);
  const { tenant, can } = usePermissions();

  const [detailId, setDetailId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<TenantBranch | null>(null);
  const [editingStore, setEditingStore] = useState<OrgStore | null>(null);
  const [editingWarehouse, setEditingWarehouse] = useState<OrgWarehouse | null>(null);

  // Branch search, filter, and Card/Table view toggle
  const [branchSearch, setBranchSearch] = useState('');
  const [branchStatusFilter, setBranchStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [branchView, setBranchView] = useState<'cards' | 'table'>('cards');
  const [formError, setFormError] = useState<string | null>(null);

  // Store search, filter, and Card/Table view toggle
  const [storeSearch, setStoreSearch] = useState('');
  const [storeBranchFilter, setStoreBranchFilter] = useState('all');
  const [storeStatusFilter, setStoreStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [storeView, setStoreView] = useState<'cards' | 'table'>('cards');

  // Warehouse search, filter, and Card/Table view toggle
  const [whSearch, setWhSearch] = useState('');
  const [whBranchFilter, setWhBranchFilter] = useState('all');
  const [whStatusFilter, setWhStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [whView, setWhView] = useState<'cards' | 'table'>('cards');

  // Production Warehouse form state
  const [customWhTypesByTenant, setCustomWhTypesByTenant] = useState<Record<string, string[]>>({});
  const [addingCustomWhType, setAddingCustomWhType] = useState(false);
  const [customWhTypeInput, setCustomWhTypeInput] = useState('');
  const [whForm, setWhForm] = useState({
    name: '',
    code: '',
    warehouseType: 'Regional Depot',
    branchId: '',
    supervisorId: '',
    supervisorName: '',
    status: 'active' as 'active' | 'inactive',
    zonesCount: 6,
    utilizationPct: 25,
    address: '',
    city: '',
    state: '',
    postalCode: '',
    phone: '',
    email: '',
  });

  // Production Store form state
  const [customStoreTypesByTenant, setCustomStoreTypesByTenant] = useState<Record<string, string[]>>({});
  const [addingCustomStoreType, setAddingCustomStoreType] = useState(false);
  const [customStoreTypeInput, setCustomStoreTypeInput] = useState('');
  const [storeForm, setStoreForm] = useState({
    name: '',
    code: '',
    storeType: 'Retail Outlet',
    branchId: '',
    managerId: '',
    managerName: '',
    status: 'active' as 'active' | 'inactive',
    workingHours: '09:30 – 21:00',
    address: '',
    city: '',
    state: '',
    postalCode: '',
    phone: '',
    email: '',
  });

  // Production Branch form state
  const [customBranchTypesByTenant, setCustomBranchTypesByTenant] = useState<Record<string, string[]>>({});
  const [addingCustomBranchType, setAddingCustomBranchType] = useState(false);
  const [customBranchTypeInput, setCustomBranchTypeInput] = useState('');
  const [branchForm, setBranchForm] = useState({
    name: '',
    code: '',
    branchType: 'Regional Branch',
    managerId: '',
    managerName: '',
    status: 'active' as 'active' | 'inactive',
    address: '',
    city: '',
    state: '',
    postalCode: '',
    phone: '',
    email: '',
    gstin: '',
  });

  if (!tenant) return null;

  const moduleKey = kind;
  const labelMap: Record<LocationKind, string> = {
    branches: 'Branches',
    stores: 'Stores',
    warehouses: 'Warehouses',
  };

  if (!can(moduleKey, 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: labelMap[kind] }]}
          title={labelMap[kind]}
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title={`${labelMap[kind]} Restricted`}
              description="Your role does not allow viewing these operational locations."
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

  const canCreate = can(moduleKey, 'create');
  const canEdit = can(moduleKey, 'edit');
  const canCreateOrEdit = canEdit || canCreate;

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees]
  );

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    return tenant.branches.filter((b) => {
      if (branchStatusFilter === 'active' && b.status !== 'active') return false;
      if (branchStatusFilter === 'inactive' && b.status === 'active') return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        (b.state ?? '').toLowerCase().includes(q) ||
        b.managerName.toLowerCase().includes(q)
      );
    });
  }, [tenant.branches, branchSearch, branchStatusFilter]);

  const getBranchStaffCount = (branch: TenantBranch) => {
    const realCount = employees.filter((e) => e.branchId === branch.id).length;
    return realCount > 0 ? realCount : branch.employeeCount;
  };

  const availableBranchTypes = useMemo(() => {
    const set = new Set<string>(DEFAULT_BRANCH_TYPES);
    tenant.branches.forEach((b) => {
      if (b.branchType?.trim()) set.add(b.branchType.trim());
    });
    (customBranchTypesByTenant[activeTenantId] ?? []).forEach((t) => {
      if (t.trim()) set.add(t.trim());
    });
    return Array.from(set);
  }, [tenant.branches, customBranchTypesByTenant, activeTenantId]);

  const registerCustomBranchType = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return '';
    setCustomBranchTypesByTenant((prev) => {
      const existing = prev[activeTenantId] ?? [];
      if (existing.some((x) => x.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, [activeTenantId]: [...existing, clean] };
    });
    return clean;
  };

  const availableStoreTypes = useMemo(() => {
    const set = new Set<string>(DEFAULT_STORE_TYPES);
    stores.forEach((s) => {
      if (s.storeType?.trim()) set.add(s.storeType.trim());
    });
    (customStoreTypesByTenant[activeTenantId] ?? []).forEach((t) => {
      if (t.trim()) set.add(t.trim());
    });
    return Array.from(set);
  }, [stores, customStoreTypesByTenant, activeTenantId]);

  const registerCustomStoreType = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return '';
    setCustomStoreTypesByTenant((prev) => {
      const existing = prev[activeTenantId] ?? [];
      if (existing.some((x) => x.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, [activeTenantId]: [...existing, clean] };
    });
    return clean;
  };

  const removeCustomStoreType = (typeToRemove: string) => {
    setCustomStoreTypesByTenant((prev) => ({
      ...prev,
      [activeTenantId]: (prev[activeTenantId] ?? []).filter(
        (t) => t.toLowerCase() !== typeToRemove.toLowerCase()
      ),
    }));
    setStoreForm((prev) => ({ ...prev, storeType: 'Retail Outlet' }));
  };

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return stores.filter((s) => {
      if (storeBranchFilter !== 'all' && s.branchId !== storeBranchFilter) return false;
      if (storeStatusFilter === 'active' && s.status !== 'active') return false;
      if (storeStatusFilter === 'inactive' && s.status === 'active') return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.branchName.toLowerCase().includes(q) ||
        (s.city ?? '').toLowerCase().includes(q) ||
        s.managerName.toLowerCase().includes(q)
      );
    });
  }, [stores, storeSearch, storeBranchFilter, storeStatusFilter]);

  const getStoreStaffCount = (store: OrgStore) => {
    const realCount = employees.filter((e) => e.storeId === store.id).length;
    return realCount > 0 ? realCount : store.staffCount;
  };

  const availableWhTypes = useMemo(() => {
    const set = new Set<string>(DEFAULT_WAREHOUSE_TYPES);
    warehouses.forEach((w) => {
      if (w.warehouseType?.trim()) set.add(w.warehouseType.trim());
    });
    (customWhTypesByTenant[activeTenantId] ?? []).forEach((t) => {
      if (t.trim()) set.add(t.trim());
    });
    return Array.from(set);
  }, [warehouses, customWhTypesByTenant, activeTenantId]);

  const registerCustomWhType = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return '';
    setCustomWhTypesByTenant((prev) => {
      const existing = prev[activeTenantId] ?? [];
      if (existing.some((x) => x.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, [activeTenantId]: [...existing, clean] };
    });
    return clean;
  };

  const removeCustomWhType = (typeToRemove: string) => {
    setCustomWhTypesByTenant((prev) => ({
      ...prev,
      [activeTenantId]: (prev[activeTenantId] ?? []).filter(
        (t) => t.toLowerCase() !== typeToRemove.toLowerCase()
      ),
    }));
    setWhForm((prev) => ({ ...prev, warehouseType: 'Regional Depot' }));
  };

  const filteredWarehouses = useMemo(() => {
    const q = whSearch.trim().toLowerCase();
    return warehouses.filter((w) => {
      if (whBranchFilter !== 'all' && w.branchId !== whBranchFilter) return false;
      if (whStatusFilter === 'active' && w.status !== 'active') return false;
      if (whStatusFilter === 'inactive' && w.status === 'active') return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        w.branchName.toLowerCase().includes(q) ||
        (w.city ?? '').toLowerCase().includes(q) ||
        w.supervisorName.toLowerCase().includes(q)
      );
    });
  }, [warehouses, whSearch, whBranchFilter, whStatusFilter]);

  const getWarehouseStockSummary = (whId: string) => {
    const rows = balances.filter((b) => b.warehouseId === whId);
    const totalUnits = rows.reduce((sum, r) => sum + r.onHand, 0);
    return { skuCount: rows.length, totalUnits };
  };

  const openCreate = () => {
    setFormError(null);
    setAddingCustomBranchType(false);
    setCustomBranchTypeInput('');
    setAddingCustomStoreType(false);
    setCustomStoreTypeInput('');
    setAddingCustomWhType(false);
    setCustomWhTypeInput('');
    if (kind === 'branches') {
      const defaultMgr = activeEmployees[0] ?? employees[0];
      setEditingBranch(null);
      setBranchForm({
        name: '',
        code: '',
        branchType: 'Regional Branch',
        managerId: defaultMgr?.id ?? '',
        managerName: defaultMgr?.name ?? '',
        status: 'active',
        address: '',
        city: '',
        state: '',
        postalCode: '',
        phone: '',
        email: '',
        gstin: '',
      });
      setCreateOpen(true);
      return;
    }

    if (kind === 'stores') {
      const defaultMgr = activeEmployees[0] ?? employees[0];
      const defaultBr = tenant.branches.find((b) => b.status === 'active') ?? tenant.branches[0];
      setEditingStore(null);
      setStoreForm({
        name: '',
        code: '',
        storeType: 'Retail Outlet',
        branchId: defaultBr?.id ?? '',
        managerId: defaultMgr?.id ?? '',
        managerName: defaultMgr?.name ?? '',
        status: 'active',
        workingHours: '09:30 – 21:00',
        address: '',
        city: defaultBr?.city ?? '',
        state: defaultBr?.state ?? '',
        postalCode: '',
        phone: '',
        email: '',
      });
      setCreateOpen(true);
      return;
    }

    const defaultSup = activeEmployees[0] ?? employees[0];
    const defaultBr = tenant.branches.find((b) => b.status === 'active') ?? tenant.branches[0];
    setEditingWarehouse(null);
    setWhForm({
      name: '',
      code: '',
      warehouseType: 'Regional Depot',
      branchId: defaultBr?.id ?? '',
      supervisorId: defaultSup?.id ?? '',
      supervisorName: defaultSup?.name ?? '',
      status: 'active',
      zonesCount: 6,
      utilizationPct: 25,
      address: '',
      city: defaultBr?.city ?? '',
      state: defaultBr?.state ?? '',
      postalCode: '',
      phone: '',
      email: '',
    });
    setCreateOpen(true);
  };

  const openEditBranch = (branch: TenantBranch) => {
    setFormError(null);
    setAddingCustomBranchType(false);
    setCustomBranchTypeInput('');
    const matchedMgr = employees.find(
      (e) => e.id === branch.managerId || e.name === branch.managerName
    );
    setEditingBranch(branch);
    setBranchForm({
      name: branch.name,
      code: branch.code,
      branchType: branch.branchType ?? 'Regional Branch',
      managerId: matchedMgr?.id ?? branch.managerId ?? '',
      managerName: matchedMgr?.name ?? branch.managerName ?? '',
      status: branch.status === 'active' ? 'active' : 'inactive',
      address: branch.address ?? '',
      city: branch.city ?? '',
      state: branch.state ?? '',
      postalCode: branch.postalCode ?? '',
      phone: branch.phone ?? '',
      email: branch.email ?? '',
      gstin: branch.gstin ?? '',
    });
    setDetailId(null);
    setCreateOpen(true);
  };

  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = branchForm.name.trim();
    const cleanCode = branchForm.code.trim().toUpperCase();
    const cleanCity = branchForm.city.trim();
    const cleanAddress = branchForm.address.trim();
    const cleanState = branchForm.state.trim();

    const finalBranchType = addingCustomBranchType
      ? registerCustomBranchType(customBranchTypeInput)
      : branchForm.branchType.trim();

    if (!cleanName || !cleanCode || !finalBranchType || !cleanAddress || !cleanCity || !cleanState) {
      setFormError('Please fill in all required fields (Name, Code, Branch Type, Address, City, and State).');
      return;
    }

    const duplicate = tenant.branches.some(
      (b) => b.code.trim().toUpperCase() === cleanCode && b.id !== editingBranch?.id
    );
    if (duplicate) {
      setFormError(`Branch code "${cleanCode}" already exists in ${tenant.name}. Please use a unique code.`);
      return;
    }

    const mgr = employees.find((emp) => emp.id === branchForm.managerId);
    const branchPayload: TenantBranch = {
      id: editingBranch?.id ?? `${activeTenantId}-b-${Date.now().toString(36)}`,
      name: cleanName,
      code: cleanCode,
      branchType: finalBranchType,
      address: cleanAddress,
      city: cleanCity,
      state: cleanState,
      postalCode: branchForm.postalCode.trim() || undefined,
      phone: branchForm.phone.trim() || undefined,
      email: branchForm.email.trim() || undefined,
      gstin: branchForm.gstin.trim().toUpperCase() || undefined,
      managerId: mgr?.id ?? (editingBranch?.managerId || undefined),
      managerName: mgr?.name ?? (branchForm.managerName || 'Unassigned'),
      employeeCount: editingBranch?.employeeCount ?? 0,
      revenueMonthly: editingBranch?.revenueMonthly ?? 0,
      targetMonthly: editingBranch?.targetMonthly ?? 500000,
      status: branchForm.status,
    };

    upsertBranch(branchPayload, !editingBranch);
    setCreateOpen(false);
    setEditingBranch(null);
  };

  const handleToggleBranchStatus = (branch: TenantBranch) => {
    const nextStatus = branch.status === 'active' ? 'inactive' : 'active';
    upsertBranch({ ...branch, status: nextStatus }, false);
  };

  const openEditStore = (store: OrgStore) => {
    setFormError(null);
    setAddingCustomStoreType(false);
    setCustomStoreTypeInput('');
    const matchedMgr = employees.find(
      (e) => e.id === store.managerId || e.name === store.managerName
    );
    setEditingStore(store);
    setStoreForm({
      name: store.name,
      code: store.code,
      storeType: store.storeType ?? 'Retail Outlet',
      branchId: store.branchId,
      managerId: matchedMgr?.id ?? store.managerId ?? '',
      managerName: matchedMgr?.name ?? store.managerName ?? '',
      status: store.status === 'active' ? 'active' : 'inactive',
      workingHours: store.workingHours ?? '09:30 – 21:00',
      address: store.address ?? '',
      city: store.city ?? '',
      state: store.state ?? '',
      postalCode: store.postalCode ?? '',
      phone: store.phone ?? '',
      email: store.email ?? '',
    });
    setDetailId(null);
    setCreateOpen(true);
  };

  const handleSaveStore = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = storeForm.name.trim();
    const cleanCode = storeForm.code.trim().toUpperCase();
    const cleanAddress = storeForm.address.trim();
    const cleanCity = storeForm.city.trim();
    const cleanState = storeForm.state.trim();
    const cleanHours = storeForm.workingHours.trim();

    const finalStoreType = addingCustomStoreType
      ? registerCustomStoreType(customStoreTypeInput)
      : storeForm.storeType.trim();

    if (
      !cleanName ||
      !cleanCode ||
      !finalStoreType ||
      !storeForm.branchId ||
      !cleanAddress ||
      !cleanCity ||
      !cleanState ||
      !cleanHours
    ) {
      setFormError(
        'Please fill in all required fields (Name, Code, Store Type, Parent Branch, Working Hours, Address, City, and State).'
      );
      return;
    }

    const duplicate = stores.some(
      (s) => s.code.trim().toUpperCase() === cleanCode && s.id !== editingStore?.id
    );
    if (duplicate) {
      setFormError(`Store code "${cleanCode}" already exists in ${tenant.name}. Please use a unique code.`);
      return;
    }

    const br = tenant.branches.find((b) => b.id === storeForm.branchId) ?? tenant.branches[0];
    const mgr = employees.find((emp) => emp.id === storeForm.managerId);
    const storePayload: OrgStore = {
      id: editingStore?.id ?? `${activeTenantId}-st-${Date.now().toString(36)}`,
      name: cleanName,
      code: cleanCode,
      storeType: finalStoreType,
      branchId: br?.id ?? '',
      branchName: br?.name ?? 'HQ',
      managerId: mgr?.id ?? (editingStore?.managerId || undefined),
      managerName: mgr?.name ?? (storeForm.managerName || 'Unassigned'),
      address: cleanAddress,
      city: cleanCity,
      state: cleanState,
      postalCode: storeForm.postalCode.trim() || undefined,
      phone: storeForm.phone.trim() || undefined,
      email: storeForm.email.trim() || undefined,
      workingHours: cleanHours,
      staffCount: editingStore?.staffCount ?? 0,
      status: storeForm.status,
    };

    upsertStore(storePayload, !editingStore);
    setCreateOpen(false);
    setEditingStore(null);
  };

  const handleToggleStoreStatus = (store: OrgStore) => {
    const nextStatus = store.status === 'active' ? 'inactive' : 'active';
    upsertStore({ ...store, status: nextStatus }, false);
  };

  const openEditWarehouse = (wh: OrgWarehouse) => {
    setFormError(null);
    setAddingCustomWhType(false);
    setCustomWhTypeInput('');
    const matchedSup = employees.find(
      (e) => e.id === wh.supervisorId || e.name === wh.supervisorName
    );
    setEditingWarehouse(wh);
    setWhForm({
      name: wh.name,
      code: wh.code,
      warehouseType: wh.warehouseType ?? 'Regional Depot',
      branchId: wh.branchId,
      supervisorId: matchedSup?.id ?? wh.supervisorId ?? '',
      supervisorName: matchedSup?.name ?? wh.supervisorName ?? '',
      status: wh.status === 'active' ? 'active' : 'inactive',
      zonesCount: wh.zonesCount,
      utilizationPct: wh.utilizationPct,
      address: wh.address ?? '',
      city: wh.city ?? '',
      state: wh.state ?? '',
      postalCode: wh.postalCode ?? '',
      phone: wh.phone ?? '',
      email: wh.email ?? '',
    });
    setDetailId(null);
    setCreateOpen(true);
  };

  const handleSaveWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = whForm.name.trim();
    const cleanCode = whForm.code.trim().toUpperCase();
    const cleanAddress = whForm.address.trim();
    const cleanCity = whForm.city.trim();
    const cleanState = whForm.state.trim();

    const finalWhType = addingCustomWhType
      ? registerCustomWhType(customWhTypeInput)
      : whForm.warehouseType.trim();

    if (
      !cleanName ||
      !cleanCode ||
      !finalWhType ||
      !whForm.branchId ||
      !cleanAddress ||
      !cleanCity ||
      !cleanState
    ) {
      setFormError(
        'Please fill in all required fields (Name, Code, Warehouse Type, Parent Branch, Address, City, and State).'
      );
      return;
    }

    const duplicate = warehouses.some(
      (w) => w.code.trim().toUpperCase() === cleanCode && w.id !== editingWarehouse?.id
    );
    if (duplicate) {
      setFormError(`Warehouse code "${cleanCode}" already exists in ${tenant.name}. Please use a unique code.`);
      return;
    }

    const br = tenant.branches.find((b) => b.id === whForm.branchId) ?? tenant.branches[0];
    const sup = employees.find((emp) => emp.id === whForm.supervisorId);
    const whPayload: OrgWarehouse = {
      id: editingWarehouse?.id ?? `${activeTenantId}-wh-${Date.now().toString(36)}`,
      name: cleanName,
      code: cleanCode,
      warehouseType: finalWhType,
      branchId: br?.id ?? '',
      branchName: br?.name ?? 'HQ',
      supervisorId: sup?.id ?? (editingWarehouse?.supervisorId || undefined),
      supervisorName: sup?.name ?? (whForm.supervisorName || 'Unassigned'),
      address: cleanAddress,
      city: cleanCity,
      state: cleanState,
      postalCode: whForm.postalCode.trim() || undefined,
      phone: whForm.phone.trim() || undefined,
      email: whForm.email.trim() || undefined,
      zonesCount: Math.max(1, Number(whForm.zonesCount) || 1),
      utilizationPct: Math.min(100, Math.max(0, Number(whForm.utilizationPct) || 0)),
      status: whForm.status,
    };

    upsertWarehouse(whPayload, !editingWarehouse);
    setCreateOpen(false);
    setEditingWarehouse(null);
  };

  const handleToggleWarehouseStatus = (wh: OrgWarehouse) => {
    const nextStatus = wh.status === 'active' ? 'inactive' : 'active';
    upsertWarehouse({ ...wh, status: nextStatus }, false);
  };

  const selectedBranch = kind === 'branches' ? tenant.branches.find((b) => b.id === detailId) : undefined;
  const selectedStore = kind === 'stores' ? stores.find((s) => s.id === detailId) : undefined;
  const selectedWh = kind === 'warehouses' ? warehouses.find((w) => w.id === detailId) : undefined;

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumbs={[{ label: 'Organization' }, { label: labelMap[kind] }]}
        title={labelMap[kind]}
        description={`Operational ${labelMap[kind].toLowerCase()}, assigned managers, staffing, and stock locations for ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          canCreateOrEdit && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-3.5 h-3.5" />
              Add {kind === 'branches' ? 'Branch' : kind === 'stores' ? 'Store' : 'Warehouse'}
            </Button>
          )
        }
      />

      {kind === 'branches' && (
        <div className="space-y-4">
          {/* Search, Status Filter & View Switcher */}
          <Card>
            <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={branchSearch}
                    onChange={(e) => setBranchSearch(e.target.value)}
                    placeholder="Search branch name, code, city, or manager..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <select
                  value={branchStatusFilter}
                  onChange={(e) => setBranchStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setBranchView('cards')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    branchView === 'cards'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Cards
                </button>
                <button
                  type="button"
                  onClick={() => setBranchView('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    branchView === 'table'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" /> Table
                </button>
              </div>
            </CardContent>
          </Card>

          {filteredBranches.length === 0 ? (
            <Card>
              <CardContent className="p-8">
                <EmptyState
                  icon={<GitBranch className="w-6 h-6 text-slate-400" />}
                  title="No matching branches"
                  description="Try clearing your search or status filter, or add a new branch."
                />
              </CardContent>
            </Card>
          ) : branchView === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredBranches.map((b) => {
                const linkedStoresCount = stores.filter((s) => s.branchId === b.id).length;
                const linkedWhCount = warehouses.filter((w) => w.branchId === b.id).length;
                const staffCount = getBranchStaffCount(b);
                const isActive = b.status === 'active';

                return (
                  <Card
                    key={b.id}
                    className="cursor-pointer hover:border-accent-border transition-colors"
                    onClick={() => setDetailId(b.id)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-fg border border-accent-border flex items-center justify-center shrink-0">
                            <GitBranch className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="truncate">{b.name}</CardTitle>
                            <CardDescription className="font-mono truncate">
                              {b.code} • {b.city}
                              {b.state ? `, ${b.state}` : ''}
                            </CardDescription>
                          </div>
                        </div>
                        <StatusPill tone={isActive ? 'success' : 'neutral'}>
                          {isActive ? 'Active' : 'Inactive'}
                        </StatusPill>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2.5 text-[13px]">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Type</span>
                        <span className="font-medium text-slate-800">{b.branchType ?? 'Regional Branch'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Branch Manager</span>
                        <span className="font-semibold text-slate-900">{b.managerName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Staff Assigned</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{staffCount}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Linked Units</span>
                        <span className="text-slate-700 font-medium tabular-nums">
                          {linkedStoresCount} {linkedStoresCount === 1 ? 'Store' : 'Stores'} • {linkedWhCount}{' '}
                          {linkedWhCount === 1 ? 'Warehouse' : 'Warehouses'}
                        </span>
                      </div>

                      <div className="pt-2.5 mt-1 border-t border-slate-100 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailId(b.id);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </Button>
                        {canEdit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditBranch(b);
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700">
                      <th className="py-3 px-4">Branch & Code</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">Branch Manager</th>
                      <th className="py-3 px-4">Staff & Linked Units</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[13.5px]">
                    {filteredBranches.map((b) => {
                      const linkedStoresCount = stores.filter((s) => s.branchId === b.id).length;
                      const linkedWhCount = warehouses.filter((w) => w.branchId === b.id).length;
                      const staffCount = getBranchStaffCount(b);
                      const isActive = b.status === 'active';

                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{b.name}</div>
                            <div className="text-[12px] font-mono text-slate-500">{b.code}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{b.branchType ?? 'Regional Branch'}</td>
                          <td className="py-3 px-4">
                            <div className="text-slate-800 font-medium">
                              {b.city}
                              {b.state ? `, ${b.state}` : ''}
                            </div>
                            {b.address && (
                              <div className="text-[12px] text-slate-500 truncate max-w-[220px]">{b.address}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{b.managerName}</td>
                          <td className="py-3 px-4 text-[12.5px] text-slate-600 tabular-nums">
                            <div>{staffCount} Staff</div>
                            <div>
                              {linkedStoresCount} {linkedStoresCount === 1 ? 'Store' : 'Stores'} • {linkedWhCount}{' '}
                              {linkedWhCount === 1 ? 'Warehouse' : 'Warehouses'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <StatusPill tone={isActive ? 'success' : 'neutral'}>
                              {isActive ? 'Active' : 'Inactive'}
                            </StatusPill>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button variant="outline" size="sm" onClick={() => setDetailId(b.id)}>
                                <Eye className="w-3.5 h-3.5" /> View
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {kind === 'stores' && (
        <div className="space-y-4">
          {/* Search, Branch & Status Filters, and View Switcher */}
          <Card>
            <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={storeSearch}
                    onChange={(e) => setStoreSearch(e.target.value)}
                    placeholder="Search store name, code, branch, city, or manager..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <select
                  value={storeBranchFilter}
                  onChange={(e) => setStoreBranchFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-700"
                >
                  <option value="all">All Branches</option>
                  {tenant.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={storeStatusFilter}
                  onChange={(e) => setStoreStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setStoreView('cards')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    storeView === 'cards'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Cards
                </button>
                <button
                  type="button"
                  onClick={() => setStoreView('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    storeView === 'table'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" /> Table
                </button>
              </div>
            </CardContent>
          </Card>

          {filteredStores.length === 0 ? (
            <Card>
              <CardContent className="p-8">
                <EmptyState
                  icon={<Store className="w-6 h-6 text-slate-400" />}
                  title="No matching stores"
                  description="Try clearing your search or filters, or add a new store."
                />
              </CardContent>
            </Card>
          ) : storeView === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredStores.map((s) => {
                const isActive = s.status === 'active';
                const staffCount = getStoreStaffCount(s);

                return (
                  <Card
                    key={s.id}
                    className="cursor-pointer hover:border-accent-border transition-colors"
                    onClick={() => setDetailId(s.id)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-fg border border-accent-border flex items-center justify-center shrink-0">
                            <Store className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="truncate">{s.name}</CardTitle>
                            <CardDescription className="font-mono truncate">
                              {s.code} • {s.branchName}
                            </CardDescription>
                          </div>
                        </div>
                        <StatusPill tone={isActive ? 'success' : 'neutral'}>
                          {isActive ? 'Active' : 'Inactive'}
                        </StatusPill>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2.5 text-[13px]">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Type</span>
                        <span className="font-medium text-slate-800">{s.storeType ?? 'Retail Outlet'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Store Manager</span>
                        <span className="font-semibold text-slate-900">{s.managerName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Hours
                        </span>
                        <span className="text-slate-700 font-medium">{s.workingHours}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Staff Assigned</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{staffCount}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> Location
                        </span>
                        <span className="text-slate-700 truncate max-w-[185px]">
                          {s.city ? `${s.city}${s.state ? `, ${s.state}` : ''}` : s.address}
                        </span>
                      </div>

                      <div className="pt-2.5 mt-1 border-t border-slate-100 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailId(s.id);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </Button>
                        {canEdit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditStore(s);
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700">
                      <th className="py-3 px-4">Store & Code</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Parent Branch</th>
                      <th className="py-3 px-4">Store Manager</th>
                      <th className="py-3 px-4">Hours & Staff</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[13.5px]">
                    {filteredStores.map((s) => {
                      const isActive = s.status === 'active';
                      const staffCount = getStoreStaffCount(s);

                      return (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{s.name}</div>
                            <div className="text-[12px] font-mono text-slate-500">{s.code}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{s.storeType ?? 'Retail Outlet'}</td>
                          <td className="py-3 px-4">
                            <div className="text-slate-800 font-medium">{s.branchName}</div>
                            <div className="text-[12px] text-slate-500 truncate max-w-[200px]">
                              {s.city ? `${s.city}${s.state ? `, ${s.state}` : ''}` : s.address}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{s.managerName}</td>
                          <td className="py-3 px-4 text-[12.5px] text-slate-600 tabular-nums">
                            <div>{s.workingHours}</div>
                            <div>{staffCount} Staff</div>
                          </td>
                          <td className="py-3 px-4">
                            <StatusPill tone={isActive ? 'success' : 'neutral'}>
                              {isActive ? 'Active' : 'Inactive'}
                            </StatusPill>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button variant="outline" size="sm" onClick={() => setDetailId(s.id)}>
                                <Eye className="w-3.5 h-3.5" /> View
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {kind === 'warehouses' && (
        <div className="space-y-4">
          {/* Search, Branch & Status Filters, and View Switcher */}
          <Card>
            <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={whSearch}
                    onChange={(e) => setWhSearch(e.target.value)}
                    placeholder="Search warehouse name, code, branch, city, or supervisor..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
                <select
                  value={whBranchFilter}
                  onChange={(e) => setWhBranchFilter(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-700"
                >
                  <option value="all">All Branches</option>
                  {tenant.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={whStatusFilter}
                  onChange={(e) => setWhStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] font-medium text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setWhView('cards')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    whView === 'cards'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Cards
                </button>
                <button
                  type="button"
                  onClick={() => setWhView('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    whView === 'table'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" /> Table
                </button>
              </div>
            </CardContent>
          </Card>

          {filteredWarehouses.length === 0 ? (
            <Card>
              <CardContent className="p-8">
                <EmptyState
                  icon={<Warehouse className="w-6 h-6 text-slate-400" />}
                  title="No matching warehouses"
                  description="Try clearing your search or filters, or add a new warehouse."
                />
              </CardContent>
            </Card>
          ) : whView === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredWarehouses.map((w) => {
                const isActive = w.status === 'active';
                const stockInfo = getWarehouseStockSummary(w.id);

                return (
                  <Card
                    key={w.id}
                    className="cursor-pointer hover:border-accent-border transition-colors"
                    onClick={() => setDetailId(w.id)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-fg border border-accent-border flex items-center justify-center shrink-0">
                            <Warehouse className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <CardTitle className="truncate">{w.name}</CardTitle>
                            <CardDescription className="font-mono truncate">
                              {w.code} • {w.branchName}
                            </CardDescription>
                          </div>
                        </div>
                        <StatusPill tone={isActive ? 'success' : 'neutral'}>
                          {isActive ? 'Active' : 'Inactive'}
                        </StatusPill>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2.5 text-[13px]">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Type</span>
                        <span className="font-medium text-slate-800">{w.warehouseType ?? 'Regional Depot'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Supervisor</span>
                        <span className="font-semibold text-slate-900">{w.supervisorName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Zones / Stock</span>
                        <span className="text-slate-700 font-medium tabular-nums">
                          {w.zonesCount} Zones • {stockInfo.totalUnits.toLocaleString()} Units
                        </span>
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-500">Capacity Utilization</span>
                          <span className="font-semibold tabular-nums">{w.utilizationPct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-accent rounded-full" style={{ width: `${w.utilizationPct}%` }} />
                        </div>
                      </div>

                      <div className="pt-2.5 mt-1 border-t border-slate-100 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetailId(w.id);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" /> View
                        </Button>
                        {canEdit && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditWarehouse(w);
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Edit
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700">
                      <th className="py-3 px-4">Warehouse & Code</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Parent Branch</th>
                      <th className="py-3 px-4">Supervisor</th>
                      <th className="py-3 px-4">Zones & Utilization</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[13.5px]">
                    {filteredWarehouses.map((w) => {
                      const isActive = w.status === 'active';
                      const stockInfo = getWarehouseStockSummary(w.id);

                      return (
                        <tr key={w.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{w.name}</div>
                            <div className="text-[12px] font-mono text-slate-500">{w.code}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{w.warehouseType ?? 'Regional Depot'}</td>
                          <td className="py-3 px-4">
                            <div className="text-slate-800 font-medium">{w.branchName}</div>
                            <div className="text-[12px] text-slate-500 truncate max-w-[200px]">
                              {w.city ? `${w.city}${w.state ? `, ${w.state}` : ''}` : w.address}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{w.supervisorName}</td>
                          <td className="py-3 px-4 text-[12.5px] text-slate-600 tabular-nums">
                            <div>
                              {w.zonesCount} Zones • {w.utilizationPct}% used
                            </div>
                            <div>{stockInfo.totalUnits.toLocaleString()} Units ({stockInfo.skuCount} SKUs)</div>
                          </td>
                          <td className="py-3 px-4">
                            <StatusPill tone={isActive ? 'success' : 'neutral'}>
                              {isActive ? 'Active' : 'Inactive'}
                            </StatusPill>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button variant="outline" size="sm" onClick={() => setDetailId(w.id)}>
                                <Eye className="w-3.5 h-3.5" /> View
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Detail Modal */}
      <Drawer
        open={Boolean(selectedBranch || selectedStore || selectedWh)}
        onClose={() => setDetailId(null)}
        title={selectedBranch?.name ?? selectedStore?.name ?? selectedWh?.name ?? ''}
        subtitle={
          selectedBranch
            ? `${selectedBranch.code} • ${selectedBranch.branchType ?? 'Regional Branch'}`
            : selectedStore
              ? `${selectedStore.code} • ${selectedStore.storeType ?? 'Retail Outlet'}`
              : selectedWh
                ? `${selectedWh.code} • ${selectedWh.warehouseType ?? 'Regional Depot'}`
                : undefined
        }
        size="lg"
      >
        <div className="space-y-4 text-sm">
          {selectedBranch && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" /> Branch Identity
                  </p>
                  <p><span className="text-slate-500">Code:</span> <strong className="font-mono">{selectedBranch.code}</strong></p>
                  <p><span className="text-slate-500">Type:</span> <strong>{selectedBranch.branchType ?? 'Regional Branch'}</strong></p>
                  <p><span className="text-slate-500">Manager:</span> <strong>{selectedBranch.managerName}</strong></p>
                  <p className="flex items-center gap-2">
                    <span className="text-slate-500">Status:</span>
                    <StatusPill tone={selectedBranch.status === 'active' ? 'success' : 'neutral'}>
                      {selectedBranch.status === 'active' ? 'Active' : 'Inactive'}
                    </StatusPill>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" /> Location & Contact
                  </p>
                  <p className="text-slate-800 font-medium">
                    {[selectedBranch.address, selectedBranch.city, selectedBranch.state, selectedBranch.postalCode]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  {selectedBranch.phone && (
                    <p className="flex items-center gap-1.5 text-slate-700">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> {selectedBranch.phone}
                    </p>
                  )}
                  {selectedBranch.email && (
                    <p className="flex items-center gap-1.5 text-slate-700">
                      <Mail className="w-3.5 h-3.5 text-slate-400" /> {selectedBranch.email}
                    </p>
                  )}
                  {selectedBranch.gstin && (
                    <p className="text-[12.5px]">
                      <span className="text-slate-500">GSTIN / Tax ID:</span>{' '}
                      <strong className="font-mono">{selectedBranch.gstin}</strong>
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="font-semibold text-slate-800 mb-2 flex items-center gap-1.5 text-[13px]">
                    <Store className="w-3.5 h-3.5 text-accent" /> Linked Stores (
                    {stores.filter((s) => s.branchId === selectedBranch.id).length})
                  </p>
                  {stores.filter((s) => s.branchId === selectedBranch.id).length === 0 ? (
                    <p className="text-xs text-slate-500">No stores linked to this branch.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {stores
                        .filter((s) => s.branchId === selectedBranch.id)
                        .map((s) => (
                          <div key={s.id} className="text-xs flex justify-between py-1 border-b border-slate-100 last:border-0">
                            <span className="font-medium text-slate-800">{s.name}</span>
                            <span className="font-mono text-slate-500">{s.code}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl border border-slate-200">
                  <p className="font-semibold text-slate-800 mb-2 flex items-center gap-1.5 text-[13px]">
                    <Warehouse className="w-3.5 h-3.5 text-accent" /> Linked Warehouses (
                    {warehouses.filter((w) => w.branchId === selectedBranch.id).length})
                  </p>
                  {warehouses.filter((w) => w.branchId === selectedBranch.id).length === 0 ? (
                    <p className="text-xs text-slate-500">No warehouses linked to this branch.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {warehouses
                        .filter((w) => w.branchId === selectedBranch.id)
                        .map((w) => (
                          <div key={w.id} className="text-xs flex justify-between py-1 border-b border-slate-100 last:border-0">
                            <span className="font-medium text-slate-800">{w.name}</span>
                            <span className="font-mono text-slate-500">{w.code}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <p className="font-semibold text-slate-800 mb-2 flex items-center gap-1.5 text-[13px]">
                  <Users className="w-3.5 h-3.5 text-accent" /> Assigned Employees (
                  {employees.filter((e) => e.branchId === selectedBranch.id).length})
                </p>
                {employees.filter((e) => e.branchId === selectedBranch.id).length === 0 ? (
                  <p className="text-xs text-slate-500 p-2.5 rounded-lg border border-slate-200">
                    No employees assigned directly to this branch yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {employees
                      .filter((e) => e.branchId === selectedBranch.id)
                      .map((e) => (
                        <div key={e.id} className="p-2.5 rounded-lg border border-slate-200 flex justify-between text-xs">
                          <span className="font-medium text-slate-900">{e.name}</span>
                          <span className="text-slate-500">{e.roleLabel}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleToggleBranchStatus(selectedBranch)}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {selectedBranch.status === 'active' ? 'Deactivate Branch' : 'Activate Branch'}
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setDetailId(null)}>
                    Close
                  </Button>
                  {canEdit && (
                    <Button type="button" size="sm" onClick={() => openEditBranch(selectedBranch)}>
                      <Edit3 className="w-3.5 h-3.5" /> Edit Branch
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
          {selectedStore && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <Store className="w-3.5 h-3.5" /> Store Identity
                  </p>
                  <p><span className="text-slate-500">Code:</span> <strong className="font-mono">{selectedStore.code}</strong></p>
                  <p><span className="text-slate-500">Type:</span> <strong>{selectedStore.storeType ?? 'Retail Outlet'}</strong></p>
                  <p><span className="text-slate-500">Parent Branch:</span> <strong>{selectedStore.branchName}</strong></p>
                  <p><span className="text-slate-500">Store Manager:</span> <strong>{selectedStore.managerName}</strong></p>
                  <p className="flex items-center gap-2">
                    <span className="text-slate-500">Status:</span>
                    <StatusPill tone={selectedStore.status === 'active' ? 'success' : 'neutral'}>
                      {selectedStore.status === 'active' ? 'Active' : 'Inactive'}
                    </StatusPill>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" /> Location, Hours & Contact
                  </p>
                  <p className="text-slate-800 font-medium">
                    {[selectedStore.address, selectedStore.city, selectedStore.state, selectedStore.postalCode]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                  <p className="flex items-center gap-1.5 text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-slate-400" /> {selectedStore.workingHours}
                  </p>
                  {selectedStore.phone && (
                    <p className="flex items-center gap-1.5 text-slate-700">
                      <Phone className="w-3.5 h-3.5 text-slate-400" /> {selectedStore.phone}
                    </p>
                  )}
                  {selectedStore.email && (
                    <p className="flex items-center gap-1.5 text-slate-700">
                      <Mail className="w-3.5 h-3.5 text-slate-400" /> {selectedStore.email}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <p className="font-semibold text-slate-800 mb-2 flex items-center gap-1.5 text-[13px]">
                  <Users className="w-3.5 h-3.5 text-accent" /> Assigned Store Staff (
                  {employees.filter((e) => e.storeId === selectedStore.id).length})
                </p>
                {employees.filter((e) => e.storeId === selectedStore.id).length === 0 ? (
                  <p className="text-xs text-slate-500 p-2.5 rounded-lg border border-slate-200">
                    No employees assigned directly to this store yet (seeded staff count: {selectedStore.staffCount}).
                  </p>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {employees
                      .filter((e) => e.storeId === selectedStore.id)
                      .map((e) => (
                        <div key={e.id} className="p-2.5 rounded-lg border border-slate-200 flex justify-between text-xs">
                          <span className="font-medium text-slate-900">{e.name}</span>
                          <span className="text-slate-500">{e.roleLabel}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleToggleStoreStatus(selectedStore)}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {selectedStore.status === 'active' ? 'Deactivate Store' : 'Activate Store'}
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setDetailId(null)}>
                    Close
                  </Button>
                  {canEdit && (
                    <Button type="button" size="sm" onClick={() => openEditStore(selectedStore)}>
                      <Edit3 className="w-3.5 h-3.5" /> Edit Store
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
          {selectedWh && (() => {
            const stockInfo = getWarehouseStockSummary(selectedWh.id);
            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="space-y-1.5">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                      <Warehouse className="w-3.5 h-3.5" /> Warehouse Identity
                    </p>
                    <p><span className="text-slate-500">Code:</span> <strong className="font-mono">{selectedWh.code}</strong></p>
                    <p><span className="text-slate-500">Type:</span> <strong>{selectedWh.warehouseType ?? 'Regional Depot'}</strong></p>
                    <p><span className="text-slate-500">Parent Branch:</span> <strong>{selectedWh.branchName}</strong></p>
                    <p><span className="text-slate-500">Supervisor:</span> <strong>{selectedWh.supervisorName}</strong></p>
                    <p className="flex items-center gap-2">
                      <span className="text-slate-500">Status:</span>
                      <StatusPill tone={selectedWh.status === 'active' ? 'success' : 'neutral'}>
                        {selectedWh.status === 'active' ? 'Active' : 'Inactive'}
                      </StatusPill>
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> Location, Capacity & Contact
                    </p>
                    <p className="text-slate-800 font-medium">
                      {[selectedWh.address, selectedWh.city, selectedWh.state, selectedWh.postalCode]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    <p><span className="text-slate-500">Storage Zones:</span> <strong>{selectedWh.zonesCount} active zones</strong></p>
                    <p><span className="text-slate-500">Utilization:</span> <strong>{selectedWh.utilizationPct}%</strong></p>
                    <p>
                      <span className="text-slate-500">Current Stock:</span>{' '}
                      <strong>{stockInfo.totalUnits.toLocaleString()} units ({stockInfo.skuCount} SKUs)</strong>
                    </p>
                    {selectedWh.phone && (
                      <p className="flex items-center gap-1.5 text-slate-700">
                        <Phone className="w-3.5 h-3.5 text-slate-400" /> {selectedWh.phone}
                      </p>
                    )}
                    {selectedWh.email && (
                      <p className="flex items-center gap-1.5 text-slate-700">
                        <Mail className="w-3.5 h-3.5 text-slate-400" /> {selectedWh.email}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div>
                    {canEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleToggleWarehouseStatus(selectedWh)}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {selectedWh.status === 'active' ? 'Deactivate Warehouse' : 'Activate Warehouse'}
                      </Button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setDetailId(null)}>
                      Close
                    </Button>
                    {canEdit && (
                      <Button type="button" size="sm" onClick={() => openEditWarehouse(selectedWh)}>
                        <Edit3 className="w-3.5 h-3.5" /> Edit Warehouse
                      </Button>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </Drawer>

      {/* Add / Edit Modal */}
      <Drawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingBranch(null);
          setEditingStore(null);
          setEditingWarehouse(null);
          setFormError(null);
        }}
        title={
          kind === 'branches'
            ? editingBranch
              ? `Edit Branch — ${editingBranch.name}`
              : 'Add Branch'
            : kind === 'stores'
              ? editingStore
                ? `Edit Store — ${editingStore.name}`
                : 'Add Store'
              : editingWarehouse
                ? `Edit Warehouse — ${editingWarehouse.name}`
                : 'Add Warehouse'
        }
        subtitle={
          kind === 'branches'
            ? 'Configure branch identity, leadership, address, and contact details.'
            : kind === 'stores'
              ? 'Configure store identity, parent branch, operating hours, and contact details.'
              : 'Configure warehouse identity, parent branch, storage capacity, and contact details.'
        }
        size="lg"
      >
        {kind === 'branches' ? (
          <form onSubmit={handleSaveBranch} className="space-y-4 text-sm">
            {formError && (
              <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium">
                {formError}
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Branch Identity & Leadership
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Branch Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bengaluru HQ"
                    value={branchForm.name}
                    onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Branch Code *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. BLR-01"
                    value={branchForm.code}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Branch Type *</label>
                  {!addingCustomBranchType ? (
                    <select
                      value={branchForm.branchType}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setAddingCustomBranchType(true);
                          setCustomBranchTypeInput('');
                        } else {
                          setBranchForm({
                            ...branchForm,
                            branchType: e.target.value,
                          });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      {availableBranchTypes.map((bt) => (
                        <option key={bt} value={bt}>
                          {bt}
                        </option>
                      ))}
                      <option value="__custom__">+ Add new branch type...</option>
                    </select>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Enter branch type (e.g. Zonal Office)"
                        value={customBranchTypeInput}
                        onChange={(e) => setCustomBranchTypeInput(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const saved = registerCustomBranchType(customBranchTypeInput);
                          if (saved) {
                            setBranchForm({ ...branchForm, branchType: saved });
                            setAddingCustomBranchType(false);
                            setCustomBranchTypeInput('');
                          }
                        }}
                      >
                        Add
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setAddingCustomBranchType(false);
                          setCustomBranchTypeInput('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Branch Manager</label>
                  <select
                    value={branchForm.managerId}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.id === e.target.value);
                      setBranchForm({
                        ...branchForm,
                        managerId: e.target.value,
                        managerName: emp?.name ?? '',
                      });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Unassigned</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.roleLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status *</label>
                  <select
                    value={branchForm.status}
                    onChange={(e) =>
                      setBranchForm({
                        ...branchForm,
                        status: e.target.value as 'active' | 'inactive',
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">GSTIN / Tax ID (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 29AABCA1234F1Z5"
                    value={branchForm.gstin}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, gstin: e.target.value.toUpperCase() })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Location & Contact
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Address *</label>
                  <input
                    required
                    type="text"
                    placeholder="Street, building, area"
                    value={branchForm.address}
                    onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bengaluru"
                    value={branchForm.city}
                    onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State / Region *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Karnataka"
                    value={branchForm.state}
                    onChange={(e) => setBranchForm({ ...branchForm, state: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Postal / PIN Code</label>
                  <input
                    type="text"
                    placeholder="e.g. 560038"
                    value={branchForm.postalCode}
                    onChange={(e) => setBranchForm({ ...branchForm, postalCode: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    placeholder="e.g. +91 80 4120 8800"
                    value={branchForm.phone}
                    onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Branch Email</label>
                  <input
                    type="email"
                    placeholder="e.g. branch@company.com"
                    value={branchForm.email}
                    onChange={(e) => setBranchForm({ ...branchForm, email: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            <ModalActions>
              <ModalCancelButton />
              <Button type="submit">{editingBranch ? 'Save Changes' : 'Create Branch'}</Button>
            </ModalActions>
          </form>
        ) : kind === 'stores' ? (
          <form onSubmit={handleSaveStore} className="space-y-4 text-sm">
            {formError && (
              <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium">
                {formError}
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Store Identity & Leadership
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Store Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Indiranagar Flagship Counter"
                    value={storeForm.name}
                    onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Store Code *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. STR-BLR-01"
                    value={storeForm.code}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, code: e.target.value.toUpperCase() })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Store Type *</label>
                  {!addingCustomStoreType ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={storeForm.storeType}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setAddingCustomStoreType(true);
                            setCustomStoreTypeInput('');
                          } else {
                            setStoreForm({
                              ...storeForm,
                              storeType: e.target.value,
                            });
                          }
                        }}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {availableStoreTypes.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                        <option value="__custom__">+ Add new store type...</option>
                      </select>
                      {(customStoreTypesByTenant[activeTenantId] ?? []).some(
                        (t) => t.toLowerCase() === storeForm.storeType.toLowerCase()
                      ) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => removeCustomStoreType(storeForm.storeType)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Enter store type (e.g. Pop-up Store)"
                        value={customStoreTypeInput}
                        onChange={(e) => setCustomStoreTypeInput(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const saved = registerCustomStoreType(customStoreTypeInput);
                          if (saved) {
                            setStoreForm({ ...storeForm, storeType: saved });
                            setAddingCustomStoreType(false);
                            setCustomStoreTypeInput('');
                          }
                        }}
                      >
                        Add
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setAddingCustomStoreType(false);
                          setCustomStoreTypeInput('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parent Branch *</label>
                  <select
                    required
                    value={storeForm.branchId}
                    onChange={(e) => setStoreForm({ ...storeForm, branchId: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {tenant.branches
                      .filter((b) => b.status === 'active' || b.id === storeForm.branchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Store Manager</label>
                  <select
                    value={storeForm.managerId}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.id === e.target.value);
                      setStoreForm({
                        ...storeForm,
                        managerId: e.target.value,
                        managerName: emp?.name ?? '',
                      });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Unassigned</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.roleLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status *</label>
                  <select
                    value={storeForm.status}
                    onChange={(e) =>
                      setStoreForm({
                        ...storeForm,
                        status: e.target.value as 'active' | 'inactive',
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Location, Hours & Contact
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Working Hours *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. 09:30 – 21:00"
                    value={storeForm.workingHours}
                    onChange={(e) => setStoreForm({ ...storeForm, workingHours: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    placeholder="e.g. +91 80 4120 8811"
                    value={storeForm.phone}
                    onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Address *</label>
                  <input
                    required
                    type="text"
                    placeholder="Street, building, area"
                    value={storeForm.address}
                    onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bengaluru"
                    value={storeForm.city}
                    onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State / Region *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Karnataka"
                    value={storeForm.state}
                    onChange={(e) => setStoreForm({ ...storeForm, state: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Postal / PIN Code</label>
                  <input
                    type="text"
                    placeholder="e.g. 560038"
                    value={storeForm.postalCode}
                    onChange={(e) => setStoreForm({ ...storeForm, postalCode: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Store Email</label>
                  <input
                    type="email"
                    placeholder="e.g. store@company.com"
                    value={storeForm.email}
                    onChange={(e) => setStoreForm({ ...storeForm, email: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            <ModalActions>
              <ModalCancelButton />
              <Button type="submit">{editingStore ? 'Save Changes' : 'Create Store'}</Button>
            </ModalActions>
          </form>
        ) : (
          <form onSubmit={handleSaveWarehouse} className="space-y-4 text-sm">
            {formError && (
              <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium">
                {formError}
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Warehouse Identity & Leadership
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Warehouse Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bengaluru Central Warehouse"
                    value={whForm.name}
                    onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Warehouse Code *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. WH-BLR-01"
                    value={whForm.code}
                    onChange={(e) =>
                      setWhForm({ ...whForm, code: e.target.value.toUpperCase() })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Warehouse Type *</label>
                  {!addingCustomWhType ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={whForm.warehouseType}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setAddingCustomWhType(true);
                            setCustomWhTypeInput('');
                          } else {
                            setWhForm({
                              ...whForm,
                              warehouseType: e.target.value,
                            });
                          }
                        }}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                      >
                        {availableWhTypes.map((wt) => (
                          <option key={wt} value={wt}>
                            {wt}
                          </option>
                        ))}
                        <option value="__custom__">+ Add new warehouse type...</option>
                      </select>
                      {(customWhTypesByTenant[activeTenantId] ?? []).some(
                        (t) => t.toLowerCase() === whForm.warehouseType.toLowerCase()
                      ) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => removeCustomWhType(whForm.warehouseType)}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Enter warehouse type (e.g. Transit Hub)"
                        value={customWhTypeInput}
                        onChange={(e) => setCustomWhTypeInput(e.target.value)}
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const saved = registerCustomWhType(customWhTypeInput);
                          if (saved) {
                            setWhForm({ ...whForm, warehouseType: saved });
                            setAddingCustomWhType(false);
                            setCustomWhTypeInput('');
                          }
                        }}
                      >
                        Add
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setAddingCustomWhType(false);
                          setCustomWhTypeInput('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parent Branch *</label>
                  <select
                    required
                    value={whForm.branchId}
                    onChange={(e) => setWhForm({ ...whForm, branchId: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    {tenant.branches
                      .filter((b) => b.status === 'active' || b.id === whForm.branchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supervisor</label>
                  <select
                    value={whForm.supervisorId}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.id === e.target.value);
                      setWhForm({
                        ...whForm,
                        supervisorId: e.target.value,
                        supervisorName: emp?.name ?? '',
                      });
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">Unassigned</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.roleLabel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status *</label>
                  <select
                    value={whForm.status}
                    onChange={(e) =>
                      setWhForm({
                        ...whForm,
                        status: e.target.value as 'active' | 'inactive',
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Capacity, Location & Contact
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Storage Zones *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={200}
                    value={whForm.zonesCount}
                    onChange={(e) =>
                      setWhForm({ ...whForm, zonesCount: Number(e.target.value) || 1 })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Capacity Utilization (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={whForm.utilizationPct}
                    onChange={(e) =>
                      setWhForm({ ...whForm, utilizationPct: Number(e.target.value) || 0 })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Address *</label>
                  <input
                    required
                    type="text"
                    placeholder="Industrial park, street, area"
                    value={whForm.address}
                    onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Bengaluru"
                    value={whForm.city}
                    onChange={(e) => setWhForm({ ...whForm, city: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State / Region *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Karnataka"
                    value={whForm.state}
                    onChange={(e) => setWhForm({ ...whForm, state: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Postal / PIN Code</label>
                  <input
                    type="text"
                    placeholder="e.g. 560058"
                    value={whForm.postalCode}
                    onChange={(e) => setWhForm({ ...whForm, postalCode: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    placeholder="e.g. +91 80 2839 5500"
                    value={whForm.phone}
                    onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Warehouse Email</label>
                  <input
                    type="email"
                    placeholder="e.g. warehouse@company.com"
                    value={whForm.email}
                    onChange={(e) => setWhForm({ ...whForm, email: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>

            <ModalActions>
              <ModalCancelButton />
              <Button type="submit">{editingWarehouse ? 'Save Changes' : 'Create Warehouse'}</Button>
            </ModalActions>
          </form>
        )}
      </Drawer>
    </div>
  );
};
