import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarPlus,
  Download,
  Eye,
  Lock,
  PhoneCall,
  Plus,
  Search,
  Smartphone,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { CustomerRecord, DEFAULT_CUSTOMER_CATEGORIES } from '@/types/erp';
import { filterByDataScope } from '@/services/permissions';
import { deriveFollowUpStatus } from '@/data/crmOpsData';
import { CallLoggerDrawer } from '@/components/crm/CallLoggerDrawer';
import { ContactImportModal } from '@/components/crm/ContactImportModal';
import { CustomerEditorDrawer } from '@/components/crm/CustomerEditorDrawer';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';
import { ScheduleFollowUpDrawer } from '@/components/crm/FollowUpDrawer';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const CustomersPage: React.FC = () => {
  const navigate = useNavigate();
  const allCustomers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const logTenantAudit = useAppStore((s) => s.logTenantAudit);
  const addToast = useAppStore((s) => s.addToast);

  const { user, tenant, can, scopeOf, directReportIds } = usePermissions();

  const [search, setSearch] = useState('');
  const [followUpFilter, setFollowUpFilter] = useState<'all' | 'due' | 'overdue'>('all');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [callCustomerId, setCallCustomerId] = useState<string | null>(null);
  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);
  const [scheduleCustomer, setScheduleCustomer] = useState<CustomerRecord | null>(null);

  const custScope = scopeOf('customers');
  const scopedCustomers = useMemo(
    () => filterByDataScope(allCustomers, user, custScope, directReportIds),
    [allCustomers, user, custScope, directReportIds]
  );

  const followUpCountsByCustomer = useMemo(() => {
    const map: Record<string, { pending: number; overdue: number; nextDate?: string }> = {};
    activities
      .filter((a) => a.type === 'follow_up' && a.customerId)
      .forEach((a) => {
        const derived = deriveFollowUpStatus(a);
        if (derived === 'Completed') return;
        if (!map[a.customerId]) map[a.customerId] = { pending: 0, overdue: 0 };
        if (derived === 'Overdue') map[a.customerId].overdue += 1;
        else map[a.customerId].pending += 1;
        if (!map[a.customerId].nextDate || a.date < map[a.customerId].nextDate!) {
          map[a.customerId].nextDate = a.date;
        }
      });
    return map;
  }, [activities]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedCustomers.filter((c) => {
      if (followUpFilter === 'due' && !followUpCountsByCustomer[c.id]) return false;
      if (followUpFilter === 'overdue' && !(followUpCountsByCustomer[c.id]?.overdue > 0)) {
        return false;
      }
      if (catFilter !== 'all' && c.category !== catFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (q) {
        const hay = `${c.businessName} ${c.contactPerson} ${c.code} ${c.phone} ${c.email} ${c.city}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedCustomers, followUpFilter, followUpCountsByCustomer, catFilter, statusFilter, search]);

  const followUpFilterCounts = useMemo(() => {
    let due = 0;
    let overdue = 0;
    scopedCustomers.forEach((c) => {
      const counts = followUpCountsByCustomer[c.id];
      if (counts) due += 1;
      if (counts && counts.overdue > 0) overdue += 1;
    });
    return { all: scopedCustomers.length, due, overdue };
  }, [scopedCustomers, followUpCountsByCustomer]);

  if (!tenant || !user) return null;

  if (!can('customers', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Customers' }]}
          title="Customers"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Customer CRM Restricted"
              description="Your role does not allow viewing customer accounts."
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

  const openCreate = () => {
    setEditingCustomer(null);
    setEditorOpen(true);
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleExportCsv = () => {
    const header = ['Code', 'Business Name', 'Contact Person', 'Phone', 'Email', 'Category', 'City', 'State', 'Assigned Owner', 'Status'];
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((c) =>
      [c.code, c.businessName, c.contactPerson, c.phone, c.email, c.category, c.city, c.state ?? '', c.assignedEmployeeName, c.status]
        .map(esc)
        .join(',')
    );
    const csv = [header.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers-${tenant.id}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    logTenantAudit({
      action: 'Export Customers CSV',
      module: 'Customers',
      recordRef: `CUST-${tenant.code}`,
      outcome: 'Exported',
      changeSummary: `Exported ${filtered.length} customer accounts as CSV`,
    });
    addToast({
      title: 'Customers exported',
      description: `Downloaded ${filtered.length} customer records as CSV.`,
      tone: 'success',
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'CRM & Activities' },
          { label: 'Customers' },
        ]}
        title="Customers & Accounts"
        description="Manage customer accounts, contacts, ownership, and follow-ups."
        badge={<StatusPill tone="accent">{scopedCustomers.length} Accounts</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {can('customers', 'export') && (
              <Button size="sm" variant="outline" onClick={handleExportCsv}>
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </Button>
            )}
            {can('customers', 'create') && (
              <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
                <Smartphone className="w-3.5 h-3.5" />
                Import Contacts
              </Button>
            )}
            {can('customers', 'create') && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-3.5 h-3.5" />
                Add Customer
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search business, contact, code, phone, email, city..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={followUpFilter}
              onChange={(e) => {
                setFollowUpFilter(e.target.value as 'all' | 'due' | 'overdue');
                setPage(1);
              }}
              aria-label="Filter by follow-up status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All ({followUpFilterCounts.all})</option>
              <option value="due">Follow-up Due ({followUpFilterCounts.due})</option>
              <option value="overdue">Overdue ({followUpFilterCounts.overdue})</option>
            </select>
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Categories</option>
              {Array.from(
                new Set<string>([
                  ...DEFAULT_CUSTOMER_CATEGORIES,
                  ...scopedCustomers.map((c) => c.category).filter(Boolean),
                ])
              ).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState
              icon={<Building2 className="w-6 h-6" />}
              title="No customers found"
              description="Add a customer account, import contacts, or adjust your search filters."
            />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Business Name</th>
                  <th className="py-3 px-4">Primary Contact</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Assigned Owner</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginated.map((c) => {
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setViewingCustomerId(c.id)}
                          className="text-left group"
                        >
                          <p className="font-semibold text-slate-900 group-hover:text-accent">
                            {c.businessName}
                          </p>
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-medium text-slate-800 leading-snug">{c.contactPerson}</p>
                        <p className="text-xs font-mono text-slate-500 mt-0.5">{c.phone}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-700 text-xs whitespace-nowrap">
                        {c.category}
                      </td>
                      <td className="py-3 px-4 text-slate-700 text-xs font-medium whitespace-nowrap">
                        {c.assignedEmployeeName}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusPill tone={c.status === 'Active' ? 'success' : 'danger'}>
                          {c.status}
                        </StatusPill>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            title={`View ${c.businessName}`}
                            aria-label={`View ${c.businessName}`}
                            className="h-7 w-7 p-0 border-slate-200 bg-white text-slate-600 hover:text-accent hover:border-accent/40 hover:bg-accent/5"
                            onClick={() => setViewingCustomerId(c.id)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {can('calls', 'create') && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11.5px] font-semibold whitespace-nowrap border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/80 hover:border-emerald-300"
                              title="Call customer"
                              onClick={() => setCallCustomerId(c.id)}
                            >
                              <PhoneCall className="w-3 h-3" /> Call
                            </Button>
                          )}
                          {can('customers', 'edit') && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11.5px] font-semibold whitespace-nowrap border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80 hover:border-indigo-300"
                              title="Schedule follow-up"
                              onClick={() => setScheduleCustomer(c)}
                            >
                              <CalendarPlus className="w-3 h-3" /> Follow-up
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > pageSize && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of{' '}
              {filtered.length} customers
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="px-2 font-medium text-slate-800">
                Page {safePage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <CustomerViewModal
        customer={scopedCustomers.find((c) => c.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
        onEdit={(cust) => {
          setEditingCustomer(cust);
          setEditorOpen(true);
        }}
      />

      <CustomerEditorDrawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        editingCustomer={editingCustomer}
      />

      <ContactImportModal open={importOpen} onClose={() => setImportOpen(false)} />

      <CallLoggerDrawer
        open={Boolean(callCustomerId)}
        onClose={() => setCallCustomerId(null)}
        initialCustomerId={callCustomerId ?? undefined}
        lockCustomer
      />

      <ScheduleFollowUpDrawer
        open={Boolean(scheduleCustomer)}
        onClose={() => setScheduleCustomer(null)}
        targetType="customer"
        customerId={scheduleCustomer?.id}
        entityName={scheduleCustomer?.businessName}
        defaultEmployeeId={scheduleCustomer?.assignedEmployeeId}
      />
    </div>
  );
};
