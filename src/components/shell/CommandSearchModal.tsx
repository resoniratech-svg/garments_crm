import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Command, Search, Shield, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { PLATFORM_NAV_SECTIONS, TENANT_NAV_SECTIONS } from '@/config/navigation';
import { StatusPill, useTopEscape } from '@/components/ui/primitives';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';

interface SearchEntry {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  path: string;
  customerId?: string;
  icon: React.ReactNode;
}

export const CommandSearchModal: React.FC = () => {
  const open = useAppStore((s) => s.commandSearchOpen);
  const setOpen = useAppStore((s) => s.setCommandSearchOpen);
  const environment = useAppStore((s) => s.environment);
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const tenantDatasets = useAppStore((s) => s.tenantDatasets);
  const tenantCustomers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const tenantProducts = useAppStore((s) => s.tenantProducts[s.activeTenantId] ?? []);
  const tenantStores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const tenantWarehouses = useAppStore((s) => s.tenantWarehouses[s.activeTenantId] ?? []);
  const tenantTasks = useAppStore((s) => s.tenantTasks[s.activeTenantId] ?? []);
  const platformCompanies = useAppStore((s) => s.platformCompanies);
  const { user, can, scopeOf, tenant } = usePermissions();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);
  const pointerStartedInsideRef = useRef(false);

  useTopEscape(open, () => setOpen(false));

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const entries = useMemo<SearchEntry[]>(() => {
    const sections = environment === 'platform' ? PLATFORM_NAV_SECTIONS : TENANT_NAV_SECTIONS;
    const navResults: SearchEntry[] = sections.flatMap((section) =>
      section.items
        .filter(
          (item) => can(item.id, 'view') || Boolean(item.anyOfModules?.some((m) => can(m, 'view')))
        )
        .map((item) => {
          const Icon = item.icon;
          return {
            id: `nav-${item.id}`,
            title: item.label,
            subtitle: item.description,
            category: section.title,
            path: item.path,
            icon: <Icon className="w-4 h-4 text-slate-500" />,
          };
        })
    );

    if (environment === 'platform') {
      const companyResults: SearchEntry[] = platformCompanies.map((c) => ({
        id: `plat-co-${c.id}`,
        title: c.name,
        subtitle: `${c.code} • ${c.plan} Plan (${c.status})`,
        category: 'Registered Tenants',
        path: '/platform/companies',
        icon: <Building2 className="w-4 h-4 text-accent" />,
      }));
      return [...navResults, ...companyResults];
    }

    // Tenant-isolated searchable items filtered by module permissions & scope
    const tenantData = tenantDatasets[activeTenantId];
    const extra: SearchEntry[] = [];

    if (can('branches', 'view') && tenant) {
      tenant.branches.forEach((b) => {
        extra.push({
          id: `branch-${b.id}`,
          title: b.name,
          subtitle: `${b.code} • ${b.city} • Mgr: ${b.managerName}`,
          category: 'Locations',
          path: '/locations?tab=branches',
          icon: <Building2 className="w-4 h-4 text-accent" />,
        });
      });
    }

    if (can('stores', 'view')) {
      tenantStores.forEach((st) => {
        extra.push({
          id: `store-${st.id}`,
          title: st.name,
          subtitle: `${st.code} • ${st.branchName}`,
          category: 'Locations',
          path: '/locations?tab=stores',
          icon: <Building2 className="w-4 h-4 text-accent" />,
        });
      });
    }

    if (can('warehouses', 'view')) {
      tenantWarehouses.forEach((wh) => {
        extra.push({
          id: `wh-${wh.id}`,
          title: wh.name,
          subtitle: `${wh.code} • ${wh.branchName}`,
          category: 'Locations',
          path: '/locations?tab=warehouses',
          icon: <Building2 className="w-4 h-4 text-accent" />,
        });
      });
    }

    if (can('customers', 'view')) {
      const custScope = scopeOf('customers');
      tenantCustomers
        .filter((c) => custScope !== 'assigned' || c.assignedEmployeeId === user?.id)
        .forEach((c) => {
          extra.push({
            id: `cust-${c.id}`,
            title: c.businessName,
            subtitle: `${c.code} • ${c.contactPerson} • ${c.city}`,
            category: 'Customers',
            path: '/customers',
            customerId: c.id,
            icon: <Building2 className="w-4 h-4 text-accent" />,
          });
        });
    }

    if (can('product_catalogue', 'view')) {
      tenantProducts.forEach((p) => {
        extra.push({
          id: `prod-${p.id}`,
          title: p.name,
          subtitle: `${p.code} • ${p.categoryName} • ${p.variants.length} variant(s)`,
          category: 'Products',
          path: '/product-catalogue?tab=products',
          icon: <Shield className="w-4 h-4 text-slate-500" />,
        });
      });
    }

    if (can('tasks', 'view')) {
      const taskScope = scopeOf('tasks');
      tenantTasks
        .filter((t) => taskScope !== 'own' || t.assigneeId === user?.id)
        .forEach((t) => {
          extra.push({
            id: `task-${t.id}`,
            title: t.title,
            subtitle: `${t.assigneeName} • Due ${t.dueDate} (${t.status})`,
            category: 'Tasks',
            path: '/tasks',
            icon: <Shield className="w-4 h-4 text-slate-500" />,
          });
        });
    }

    if (can('inventory', 'view') && tenantData) {
      tenantData.lowStockItems.forEach((item) => {
        extra.push({
          id: `sku-${item.sku}`,
          title: `${item.productName} (${item.sku})`,
          subtitle: `${item.warehouse} • ${item.available} available`,
          category: 'Low Stock Alerts',
          path: '/inventory?tab=stock',
          icon: <Shield className="w-4 h-4 text-amber-600" />,
        });
      });
    }

    return [...navResults, ...extra];
  }, [
    environment,
    activeTenantId,
    tenantDatasets,
    tenantCustomers,
    tenantProducts,
    tenantStores,
    tenantWarehouses,
    tenantTasks,
    platformCompanies,
    can,
    scopeOf,
    user?.id,
    tenant,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 10);
    return entries
      .filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.subtitle.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [entries, query]);

  return (
    <>
      {open && (
        <div
          data-modal-backdrop="true"
          className="!m-0 fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/45 backdrop-blur-[1.5px]"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            pointerStartedInsideRef.current = e.target !== e.currentTarget;
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !pointerStartedInsideRef.current) {
              setOpen(false);
            }
            pointerStartedInsideRef.current = false;
          }}
        >
          <div
            data-modal-panel="true"
            onMouseDown={(e) => {
              pointerStartedInsideRef.current = true;
              e.stopPropagation();
            }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  environment === 'platform'
                    ? 'Search Platform Console modules or companies...'
                    : `Search authorized modules & records in ${tenant?.name ?? 'workspace'}...`
                }
                className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label="Close command search"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No authorized matches found for &ldquo;{query}&rdquo;.
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filtered.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.customerId) {
                          setViewingCustomerId(item.customerId);
                        } else {
                          navigate(item.path);
                        }
                        setOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-slate-50 transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-white border border-slate-200/80 flex items-center justify-center shrink-0">
                          {item.icon}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{item.title}</p>
                          <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusPill tone="neutral" hideIcon>
                          {item.category}
                        </StatusPill>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-accent transition-colors" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <Command className="w-3 h-3" /> Permission-filtered global index
              </span>
              <span>ESC to close</span>
            </div>
          </div>
        </div>
      )}

      <CustomerViewModal
        customer={tenantCustomers.find((c) => c.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
        onEdit={() => {
          setViewingCustomerId(null);
          navigate('/customers');
        }}
      />
    </>
  );
};
