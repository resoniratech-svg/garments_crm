import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Lock,
  Mail,
  MapPin,
  NotebookPen,
  Phone,
  PhoneCall,
  Plus,
  Receipt,
  ShoppingCart,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { CRM_TODAY_DATE, deriveFollowUpStatus } from '@/data/crmOpsData';
import {
  CrmActivityRecord,
  CrmActivityType,
  CustomerContactPerson,
  ScheduleEventType,
} from '@/types/erp';
import { CallLoggerDrawer } from '@/components/crm/CallLoggerDrawer';
import { CustomerEditorDrawer } from '@/components/crm/CustomerEditorDrawer';
import { ScheduleEventDrawer } from '@/components/crm/ScheduleEventDrawer';
import { CompleteFollowUpDrawer } from '@/components/crm/FollowUpDrawer';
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
  StatCard,
  StatusPill,
  TabBar,
} from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

type ProfileTabKey = 'timeline' | 'details' | 'notes' | 'follow_ups' | 'sales_history';

const ACTIVITY_TYPE_META: Record<
  CrmActivityType,
  { label: string; tone: 'accent' | 'info' | 'warning' | 'success' | 'neutral' }
> = {
  call: { label: 'Call', tone: 'accent' },
  follow_up: { label: 'Follow-up', tone: 'warning' },
  meeting: { label: 'Meeting', tone: 'info' },
  visit: { label: 'Visit', tone: 'success' },
  note: { label: 'Note', tone: 'neutral' },
};

interface CustomerProfilePageProps {
  customerId?: string;
  inModal?: boolean;
}

export const CustomerProfilePage: React.FC<CustomerProfilePageProps> = ({
  customerId: propCustomerId,
  inModal = false,
}) => {
  const { customerId: routeCustomerId } = useParams<{ customerId: string }>();
  const customerId = propCustomerId ?? routeCustomerId;
  const navigate = useNavigate();

  const allCustomers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const allLeads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const activities = useAppStore((s) => s.activities[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const quotations = useAppStore((s) => s.tenantQuotations[s.activeTenantId] ?? []);
  const salesOrders = useAppStore((s) => s.tenantSalesOrders[s.activeTenantId] ?? []);
  const invoices = useAppStore((s) => s.tenantInvoices[s.activeTenantId] ?? []);
  const payments = useAppStore((s) => s.tenantPayments[s.activeTenantId] ?? []);

  const addCustomerNote = useAppStore((s) => s.addCustomerNote);
  const reassignCustomerOwner = useAppStore((s) => s.reassignCustomerOwner);
  const upsertCustomer = useAppStore((s) => s.upsertCustomer);

  const { user, tenant, can, canSeeSensitive, hasCapability, scopeOf, directReportIds } =
    usePermissions();

  const [activeTab, setActiveTab] = useState<ProfileTabKey>('timeline');
  const [timelineTypeFilter, setTimelineTypeFilter] = useState<'all' | CrmActivityType>('all');
  const [followUpStatusFilter, setFollowUpStatusFilter] = useState<
    'all' | 'Pending' | 'Overdue' | 'Completed'
  >('all');

  const [callDrawerOpen, setCallDrawerOpen] = useState(false);
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);

  const [noteDrawerOpen, setNoteDrawerOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const [scheduleDrawerOpen, setScheduleDrawerOpen] = useState(false);
  const [scheduleDefaultType, setScheduleDefaultType] = useState<ScheduleEventType>('Customer meeting');

  const [reassignOpen, setReassignOpen] = useState(false);
  const [nextOwnerId, setNextOwnerId] = useState('');

  const [completingTarget, setCompletingTarget] = useState<CrmActivityRecord | null>(null);

  const [contactDrawerOpen, setContactDrawerOpen] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactForm, setContactForm] = useState({
    name: '',
    designation: '',
    phone: '',
    email: '',
    isPrimary: false,
  });

  const custScope = scopeOf('customers');
  const scopedCustomers = useMemo(
    () => filterByDataScope(allCustomers, user, custScope, directReportIds),
    [allCustomers, user, custScope, directReportIds]
  );

  const customer = useMemo(
    () => scopedCustomers.find((c) => c.id === customerId) ?? null,
    [scopedCustomers, customerId]
  );

  const sourceLead = useMemo(() => {
    if (!customer?.convertedFromLeadId) return null;
    return allLeads.find((l) => l.id === customer.convertedFromLeadId) ?? null;
  }, [allLeads, customer]);

  const canSeeFinancialHistory =
    hasCapability('viewFinancialInfo') ||
    canSeeSensitive('revenue') ||
    canSeeSensitive('paymentReports') ||
    can('invoices', 'view') ||
    can('payments', 'view');

  const canShowAmounts =
    hasCapability('viewFinancialInfo') ||
    canSeeSensitive('revenue') ||
    canSeeSensitive('paymentReports');

  const authorizedActivities = useMemo(() => {
    if (!customer) return [];
    return activities.filter((a) => {
      if (a.customerId !== customer.id) return false;
      if (a.type === 'call' && !can('calls', 'view')) return false;
      if (a.type === 'visit' && !can('visits', 'view')) return false;
      if (a.type === 'meeting' && !can('calendar', 'view')) return false;
      return true;
    });
  }, [activities, customer, can]);

  const timelineActivities = useMemo(() => {
    if (timelineTypeFilter === 'all') return authorizedActivities;
    return authorizedActivities.filter((a) => a.type === timelineTypeFilter);
  }, [authorizedActivities, timelineTypeFilter]);

  const customerNotes = useMemo(
    () => authorizedActivities.filter((a) => a.type === 'note'),
    [authorizedActivities]
  );

  const customerFollowUps = useMemo(
    () =>
      authorizedActivities
        .filter((a) => a.type === 'follow_up')
        .map((a) => ({
          ...a,
          derivedStatus: deriveFollowUpStatus(a, CRM_TODAY_DATE),
        })),
    [authorizedActivities]
  );

  const filteredFollowUps = useMemo(() => {
    if (followUpStatusFilter === 'all') return customerFollowUps;
    return customerFollowUps.filter((f) => f.derivedStatus === followUpStatusFilter);
  }, [customerFollowUps, followUpStatusFilter]);

  const followUpCounts = useMemo(
    () => ({
      pending: customerFollowUps.filter((f) => f.derivedStatus === 'Pending').length,
      overdue: customerFollowUps.filter((f) => f.derivedStatus === 'Overdue').length,
      completed: customerFollowUps.filter((f) => f.derivedStatus === 'Completed').length,
    }),
    [customerFollowUps]
  );

  const customerSales = useMemo(() => {
    if (!customer || !canSeeFinancialHistory) {
      return { quotes: [], orders: [], invs: [], pays: [] };
    }
    return {
      quotes: can('quotations', 'view') ? quotations.filter((q) => q.customerId === customer.id) : [],
      orders: can('sales_orders', 'view') ? salesOrders.filter((o) => o.customerId === customer.id) : [],
      invs: can('invoices', 'view') ? invoices.filter((i) => i.customerId === customer.id) : [],
      pays: can('payments', 'view') ? payments.filter((p) => p.customerId === customer.id) : [],
    };
  }, [customer, canSeeFinancialHistory, can, quotations, salesOrders, invoices, payments]);

  if (!tenant || !user) return null;

  if (!can('customers', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Customers', to: '/customers' }, { label: 'Profile' }]}
          title="Customer Profile"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Customer CRM Restricted"
              description="Your role does not permit viewing customer profiles."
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

  if (!customer) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Customers', to: '/customers' }, { label: 'Not Found' }]}
          title="Customer Not Available"
          onNavigate={(to) => navigate(to)}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Building2 className="w-6 h-6" />}
              title="Account not found in your scope"
              description="This customer does not exist in the current tenant or falls outside your data scope."
              action={
                <Button size="sm" onClick={() => navigate('/customers')}>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Customers
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const fmtMoney = (n: number) => `${tenant.currencySymbol}${n.toLocaleString('en-IN')}`;
  const canCreateFollowUp = can('calls', 'create') || can('tasks', 'create') || can('customers', 'edit');
  const canAddNote = can('customers', 'edit') || can('calls', 'create');
  const branch = tenant.branches.find((b) => b.id === customer.branchId);

  const contactsList =
    customer.additionalContacts && customer.additionalContacts.length > 0
      ? customer.additionalContacts
      : [
          {
            id: `${customer.id}-primary`,
            name: customer.contactPerson,
            designation: 'Primary Contact',
            phone: customer.phone,
            email: customer.email,
            isPrimary: true,
          },
        ];

  const handleCreateNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    addCustomerNote({
      customerId: customer.id,
      title: noteTitle || 'Account Note',
      description: noteBody,
    });
    setNoteTitle('');
    setNoteBody('');
    setNoteDrawerOpen(false);
  };

  const openScheduleForm = (type: ScheduleEventType) => {
    setScheduleDefaultType(type);
    setScheduleDrawerOpen(true);
  };

  const handleReassignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextOwnerId) return;
    reassignCustomerOwner(customer.id, nextOwnerId);
    setReassignOpen(false);
  };

  const openAddContact = () => {
    setEditingContactId(null);
    setContactForm({
      name: '',
      designation: '',
      phone: '',
      email: '',
      isPrimary: false,
    });
    setContactDrawerOpen(true);
  };

  const openEditContact = (ct: CustomerContactPerson) => {
    setEditingContactId(ct.id);
    setContactForm({
      name: ct.name,
      designation: ct.designation,
      phone: ct.phone,
      email: ct.email,
      isPrimary: Boolean(ct.isPrimary),
    });
    setContactDrawerOpen(true);
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm.name.trim() || !contactForm.phone.trim()) return;

    const baseList: CustomerContactPerson[] = [...contactsList];
    const newId = editingContactId ?? `${customer.id}-ct-${Date.now().toString(36)}`;
    const nextItem: CustomerContactPerson = {
      id: newId,
      name: contactForm.name.trim(),
      designation: contactForm.designation.trim() || 'Contact',
      phone: contactForm.phone.trim(),
      email: contactForm.email.trim(),
      isPrimary: contactForm.isPrimary,
    };

    let updated = editingContactId
      ? baseList.map((c) => (c.id === editingContactId ? nextItem : c))
      : [...baseList, nextItem];

    if (nextItem.isPrimary) {
      updated = updated.map((c) => ({ ...c, isPrimary: c.id === newId }));
    }

    const primary = updated.find((c) => c.isPrimary) ?? updated[0];
    upsertCustomer(
      {
        ...customer,
        contactPerson: primary?.name ?? customer.contactPerson,
        phone: primary?.phone ?? customer.phone,
        email: primary?.email ?? customer.email,
        additionalContacts: updated,
      },
      false
    );
    setContactDrawerOpen(false);
  };

  const handleRemoveContact = (contactId: string) => {
    const updated = contactsList.filter((c) => c.id !== contactId);
    if (updated.length === 0) return;
    const primary = updated.find((c) => c.isPrimary) ?? { ...updated[0], isPrimary: true };
    const normalized = updated.map((c) =>
      c.id === primary.id ? { ...c, isPrimary: true } : c
    );
    upsertCustomer(
      {
        ...customer,
        contactPerson: primary.name,
        phone: primary.phone,
        email: primary.email,
        additionalContacts: normalized,
      },
      false
    );
  };

  const tabItems: Array<{ key: ProfileTabKey; label: string; count?: number }> = [
    { key: 'timeline', label: 'Timeline', count: authorizedActivities.length },
    { key: 'details', label: 'Details & Contacts', count: contactsList.length },
    { key: 'notes', label: 'Notes', count: customerNotes.length },
    {
      key: 'follow_ups',
      label: 'Follow-ups',
      count: followUpCounts.pending + followUpCounts.overdue,
    },
    ...(canSeeFinancialHistory
      ? [
          {
            key: 'sales_history' as const,
            label: 'Sales History',
            count:
              customerSales.quotes.length +
              customerSales.orders.length +
              customerSales.invs.length +
              customerSales.pays.length,
          },
        ]
      : []),
  ];

  return (
    <div className={inModal ? 'space-y-4' : 'space-y-6'}>
      {inModal ? (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <StatusPill tone={customer.status === 'Active' ? 'success' : 'danger'}>
              {customer.status}
            </StatusPill>
            <span className="text-xs text-slate-600">
              Owner: <strong className="text-slate-900">{customer.assignedEmployeeName}</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {can('calendar', 'create') && (
              <Button size="sm" variant="outline" onClick={() => openScheduleForm('Customer meeting')}>
                <Calendar className="w-3.5 h-3.5" />
                Schedule meeting
              </Button>
            )}
            {canAddNote && (
              <Button size="sm" variant="outline" onClick={() => setNoteDrawerOpen(true)}>
                <NotebookPen className="w-3.5 h-3.5" />
                Add Note
              </Button>
            )}
            {can('customers', 'edit') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setNextOwnerId(customer.assignedEmployeeId);
                  setReassignOpen(true);
                }}
              >
                <UserCheck className="w-3.5 h-3.5" />
                Reassign
              </Button>
            )}
            {can('customers', 'edit') && (
              <Button size="sm" variant="ghost" onClick={() => setEditDrawerOpen(true)}>
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </Button>
            )}
          </div>
        </div>
      ) : (
        <PageHeader
          breadcrumbs={[
            { label: tenant.name, to: '/dashboard' },
            { label: 'Customers', to: '/customers' },
            { label: customer.businessName },
          ]}
          title={customer.businessName}
          description={`${customer.code} • ${customer.category} • ${customer.city} • Owner: ${customer.assignedEmployeeName}`}
          badge={
            <StatusPill tone={customer.status === 'Active' ? 'success' : 'danger'}>
              {customer.status}
            </StatusPill>
          }
          onNavigate={(to) => navigate(to)}
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="sm" variant="outline" onClick={() => navigate('/customers')}>
                <ArrowLeft className="w-3.5 h-3.5" />
                All Customers
              </Button>
              {can('calls', 'create') && (
                <Button size="sm" onClick={() => setCallDrawerOpen(true)}>
                  <PhoneCall className="w-3.5 h-3.5" />
                  Call
                </Button>
              )}
              {can('calendar', 'create') && (
                <Button size="sm" variant="outline" onClick={() => openScheduleForm('Customer meeting')}>
                  <Calendar className="w-3.5 h-3.5" />
                  Schedule meeting
                </Button>
              )}
              {canCreateFollowUp && (
                <Button size="sm" variant="outline" onClick={() => openScheduleForm('Follow-up')}>
                  <Clock className="w-3.5 h-3.5" />
                  Schedule follow-up
                </Button>
              )}
              {canAddNote && (
                <Button size="sm" variant="outline" onClick={() => setNoteDrawerOpen(true)}>
                  <NotebookPen className="w-3.5 h-3.5" />
                  Add Note
                </Button>
              )}
              {can('customers', 'edit') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setNextOwnerId(customer.assignedEmployeeId);
                    setReassignOpen(true);
                  }}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Reassign
                </Button>
              )}
              {can('customers', 'edit') && (
                <Button size="sm" variant="ghost" onClick={() => setEditDrawerOpen(true)}>
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </Button>
              )}
            </div>
          }
        />
      )}

      {/* Previous Lead Information (if converted) */}
      {customer.convertedFromLeadId && (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusPill tone="success" hideIcon>
                  Converted from Lead
                </StatusPill>
                {customer.convertedFromLeadCode && (
                  <span className="font-mono font-semibold text-slate-800">
                    {customer.convertedFromLeadCode}
                  </span>
                )}
                {customer.leadSource && (
                  <span className="text-slate-600">• Source: {customer.leadSource}</span>
                )}
                {customer.leadConvertedAt && (
                  <span className="text-slate-600">• Converted on {customer.leadConvertedAt}</span>
                )}
              </div>
              {sourceLead && (
                <p className="text-slate-700">
                  Original Lead: <strong>{sourceLead.leadName}</strong> ({sourceLead.mobileNumber})
                  {sourceLead.notes ? ` — ${sourceLead.notes}` : ''}
                </p>
              )}
            </div>
            {can('leads', 'view') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate(`/leads/${customer.convertedFromLeadId}`)}
              >
                View Lead Record
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Profile Tabs */}
      <TabBar
        tabs={tabItems.map((t) => ({ id: t.key, label: t.label, badge: t.count }))}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as ProfileTabKey)}
      />

      {/* ================================================================== */}
      {/* TAB 1: TIMELINE                                                    */}
      {/* ================================================================== */}
      {activeTab === 'timeline' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { key: 'all', label: 'All Activity' },
                  { key: 'call', label: 'Calls' },
                  { key: 'follow_up', label: 'Follow-ups' },
                  { key: 'meeting', label: 'Meetings' },
                  { key: 'visit', label: 'Visits' },
                  { key: 'note', label: 'Notes' },
                ] as const
              ).map((chip) => {
                const count =
                  chip.key === 'all'
                    ? authorizedActivities.length
                    : authorizedActivities.filter((a) => a.type === chip.key).length;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setTimelineTypeFilter(chip.key)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                      timelineTypeFilter === chip.key
                        ? 'bg-accent text-white border-accent'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {chip.label} ({count})
                  </button>
                );
              })}
            </div>
            <p className="text-[13px] text-slate-600">
              Powered by shared tenant <span className="font-mono">activities</span> store
            </p>
          </div>

          {timelineActivities.length === 0 ? (
            <Card>
              <CardContent className="p-6">
                <EmptyState
                  icon={<Calendar className="w-6 h-6" />}
                  title="No timeline entries yet"
                  description="Log a call, schedule a follow-up, or add a note using the quick actions above."
                />
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {timelineActivities.map((act) => {
                const meta = ACTIVITY_TYPE_META[act.type];
                const fuStatus =
                  act.type === 'follow_up' ? deriveFollowUpStatus(act, CRM_TODAY_DATE) : null;
                return (
                  <Card key={act.id}>
                    <CardContent className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusPill tone={meta.tone} hideIcon>
                            {meta.label}
                          </StatusPill>
                          {fuStatus && (
                            <StatusPill
                              tone={
                                fuStatus === 'Completed'
                                  ? 'success'
                                  : fuStatus === 'Overdue'
                                  ? 'danger'
                                  : 'warning'
                              }
                            >
                              {fuStatus}
                            </StatusPill>
                          )}
                          {act.userEntered && (
                            <StatusPill tone="info" hideIcon>
                              User-entered
                            </StatusPill>
                          )}
                          {act.reminderSet && fuStatus !== 'Completed' && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                              <Bell className="w-3 h-3" /> Reminder set
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{act.title}</p>
                        <p className="text-xs text-slate-600">{act.description}</p>
                        {act.completionNotes && (
                          <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200/70 rounded-lg px-2.5 py-1.5 mt-1">
                            <strong>Completion:</strong> {act.completionNotes}
                          </p>
                        )}
                        <p className="text-[13px] text-slate-600">
                          Owner: <span className="text-slate-600 font-medium">{act.employeeName}</span> •{' '}
                          {act.timestamp}
                        </p>
                      </div>

                      {act.type === 'follow_up' && fuStatus !== 'Completed' && canCreateFollowUp && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setCompletingTarget(act);
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Complete
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: DETAILS & CONTACTS                                          */}
      {/* ================================================================== */}
      {activeTab === 'details' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card className="lg:col-span-6">
            <CardHeader>
              <div>
                <CardTitle>Account Profile & Ownership</CardTitle>
                <CardDescription>Core tenant-isolated business details</CardDescription>
              </div>
              {can('customers', 'edit') && (
                <Button size="sm" variant="outline" onClick={() => setEditDrawerOpen(true)}>
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Details
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Customer Code</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">{customer.code}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Category</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{customer.category}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Assigned Owner</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{customer.assignedEmployeeName}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Branch</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{branch?.name ?? 'Main Branch'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Tax ID</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {customer.taxId || 'Not provided'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Customer Source</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {customer.leadSource || (customer.convertedFromLeadId ? 'Converted from Lead' : 'Direct')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="text-slate-500">Created On</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{customer.createdAt}</p>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                <p className="text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> Billing / Site Address
                </p>
                <p className="font-medium text-slate-900 mt-0.5">
                  {[customer.address, customer.city, customer.state].filter(Boolean).join(', ') || '—'}
                </p>
              </div>
              {customer.tags.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {customer.tags.map((tag) => (
                    <StatusPill key={tag} tone="accent" hideIcon>
                      {tag}
                    </StatusPill>
                  ))}
                </div>
              )}
              {customer.notes && (
                <div className="p-3 rounded-xl border border-slate-200 bg-white">
                  <p className="text-slate-500 font-semibold mb-0.5">Account Summary Note</p>
                  <p className="text-slate-700">{customer.notes}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader>
              <div>
                <CardTitle>Contacts Directory</CardTitle>
                <CardDescription>Authorized points of contact at {customer.businessName}</CardDescription>
              </div>
              {can('customers', 'edit') && (
                <Button size="sm" variant="outline" onClick={openAddContact}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Contact
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {contactsList.map((ct) => (
                <div
                  key={ct.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-slate-900 text-sm">{ct.name}</p>
                      {ct.isPrimary && (
                        <StatusPill tone="accent" hideIcon>
                          Primary
                        </StatusPill>
                      )}
                    </div>
                    <p className="text-slate-500 mt-0.5">{ct.designation}</p>
                    <div className="flex items-center gap-3 mt-1.5 text-slate-600 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="w-3 h-3 text-slate-400" /> {ct.phone || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3 h-3 text-slate-400" /> {ct.email || '—'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {can('calls', 'create') && (
                      <Button size="sm" variant="outline" onClick={() => setCallDrawerOpen(true)}>
                        <PhoneCall className="w-3.5 h-3.5" />
                        Call
                      </Button>
                    )}
                    {can('customers', 'edit') && (
                      <Button size="sm" variant="ghost" onClick={() => openEditContact(ct)}>
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </Button>
                    )}
                    {can('customers', 'edit') && contactsList.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-rose-600 hover:text-rose-700"
                        onClick={() => handleRemoveContact(ct.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3: NOTES                                                       */}
      {/* ================================================================== */}
      {activeTab === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canAddNote && (
            <Card className="lg:col-span-4 h-fit">
              <CardHeader>
                <div>
                  <CardTitle>Add Account Note</CardTitle>
                  <CardDescription>Synced immediately to the customer timeline</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateNote} className="space-y-3 text-sm">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Note Title</label>
                    <input
                      type="text"
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="e.g. Pricing / Delivery preference"
                      className="w-full h-9 px-3 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Details *</label>
                    <textarea
                      required
                      rows={4}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder="Write user-entered account note..."
                      className="w-full p-2.5 rounded-lg border border-slate-200"
                    />
                  </div>
                  <Button type="submit" size="sm" className="w-full justify-center">
                    <Plus className="w-3.5 h-3.5" />
                    Save Note
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className={cn('space-y-3', canAddNote ? 'lg:col-span-8' : 'lg:col-span-12')}>
            {customerNotes.length === 0 ? (
              <Card>
                <CardContent className="p-6">
                  <EmptyState
                    icon={<NotebookPen className="w-6 h-6" />}
                    title="No notes recorded"
                    description="Add an account note to capture pricing context, requirements, or preferences."
                  />
                </CardContent>
              </Card>
            ) : (
              customerNotes.map((n) => (
                <Card key={n.id}>
                  <CardContent className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                      <StatusPill tone="info" hideIcon>
                        User-entered
                      </StatusPill>
                    </div>
                    <p className="text-slate-600">{n.description}</p>
                    <p className="text-[13px] text-slate-600">
                      By {n.employeeName} • {n.timestamp}
                    </p>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 4: FOLLOW-UPS                                                  */}
      {/* ================================================================== */}
      {activeTab === 'follow_ups' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Pending Follow-ups"
              value={followUpCounts.pending}
              subtitle="Scheduled & upcoming"
              icon={<Clock className="w-4 h-4" />}
            />
            <StatCard
              label="Overdue Follow-ups"
              value={followUpCounts.overdue}
              subtitle={`Derived from due date < ${CRM_TODAY_DATE}`}
              delta={followUpCounts.overdue > 0 ? 'Action needed' : 'Clear'}
              deltaTone={followUpCounts.overdue > 0 ? 'negative' : 'positive'}
              icon={<Bell className="w-4 h-4" />}
            />
            <StatCard
              label="Completed Follow-ups"
              value={followUpCounts.completed}
              subtitle="Closed and synced to timeline"
              icon={<CheckCircle2 className="w-4 h-4" />}
            />
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['all', 'Pending', 'Overdue', 'Completed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFollowUpStatusFilter(st)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                    followUpStatusFilter === st
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  {st === 'all' ? 'All Follow-ups' : st}
                </button>
              ))}
            </div>
            {canCreateFollowUp && (
              <Button size="sm" onClick={() => openScheduleForm('Follow-up')}>
                <Plus className="w-3.5 h-3.5" />
                Schedule follow-up
              </Button>
            )}
          </div>

          {filteredFollowUps.length === 0 ? (
            <Card>
              <CardContent className="p-6">
                <EmptyState
                  icon={<Clock className="w-6 h-6" />}
                  title="No follow-ups in this view"
                  description="Schedule a call-back from the Call Sheet or click Schedule Follow-up."
                />
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredFollowUps.map((fu) => (
                <Card key={fu.id}>
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusPill
                          tone={
                            fu.derivedStatus === 'Completed'
                              ? 'success'
                              : fu.derivedStatus === 'Overdue'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {fu.derivedStatus}
                        </StatusPill>
                        {fu.linkedCallId && (
                          <StatusPill tone="accent" hideIcon>
                            From Call
                          </StatusPill>
                        )}
                        {fu.reminderSet && fu.derivedStatus !== 'Completed' && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-medium">
                            <Bell className="w-3 h-3" /> Reminder Active
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{fu.title}</p>
                      <p className="text-slate-600">{fu.description}</p>
                      {fu.completionNotes && (
                        <p className="text-emerald-700 mt-1">
                          <strong>Completed:</strong> {fu.completionNotes} ({fu.completedAt})
                        </p>
                      )}
                      <p className="text-[13px] text-slate-600">
                        Due: <span className="font-mono text-slate-600">{fu.date}</span>
                        {fu.time ? ` ${fu.time}` : ''} • Owner: {fu.employeeName}
                      </p>
                    </div>

                    {fu.derivedStatus !== 'Completed' && canCreateFollowUp && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setCompletingTarget(fu);
                        }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Complete
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 5: SALES HISTORY (Strictly Financial Permission Gated)         */}
      {/* ================================================================== */}
      {activeTab === 'sales_history' && canSeeFinancialHistory && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <StatCard
              label="Quotations"
              value={customerSales.quotes.length}
              subtitle="Customer proposals"
              icon={<FileText className="w-4 h-4" />}
            />
            <StatCard
              label="Sales Orders"
              value={customerSales.orders.length}
              subtitle="Confirmed & in progress"
              icon={<ShoppingCart className="w-4 h-4" />}
            />
            <StatCard
              label="Invoices"
              value={customerSales.invs.length}
              subtitle="Billed documents"
              icon={<Receipt className="w-4 h-4" />}
            />
            <StatCard
              label="Payments"
              value={customerSales.pays.length}
              subtitle="Settled collections"
              icon={<Wallet className="w-4 h-4" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
            {can('quotations', 'view') && (
              <Card>
                <CardHeader>
                  <CardTitle>Quotations</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {customerSales.quotes.length === 0 ? (
                    <p className="text-slate-500">No quotations found for this customer.</p>
                  ) : (
                    customerSales.quotes.map((q) => (
                      <div key={q.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{q.quoteNumber}</p>
                          <p className="text-[13px] text-slate-600">Valid until {q.validUntil}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums text-slate-900">
                            {canShowAmounts ? fmtMoney(q.grandTotal) : 'Restricted'}
                          </p>
                          <StatusPill tone={q.status === 'Accepted' ? 'success' : 'neutral'} hideIcon>
                            {q.status}
                          </StatusPill>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            )}

            {can('sales_orders', 'view') && (
              <Card>
                <CardHeader>
                  <CardTitle>Sales Orders</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {customerSales.orders.length === 0 ? (
                    <p className="text-slate-500">No sales orders found for this customer.</p>
                  ) : (
                    customerSales.orders.map((o) => (
                      <div key={o.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
                          <p className="text-[13px] text-slate-600">Delivery: {o.deliveryDate}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums text-slate-900">
                            {canShowAmounts ? fmtMoney(o.grandTotal) : 'Restricted'}
                          </p>
                          <StatusPill tone={o.status === 'Confirmed' || o.status === 'Completed' ? 'success' : 'warning'} hideIcon>
                            {o.status}
                          </StatusPill>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            )}

            {can('invoices', 'view') && (
              <Card>
                <CardHeader>
                  <CardTitle>Invoices</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {customerSales.invs.length === 0 ? (
                    <p className="text-slate-500">No invoices found for this customer.</p>
                  ) : (
                    customerSales.invs.map((inv) => (
                      <div key={inv.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</p>
                          <p className="text-[13px] text-slate-600">
                            Due {inv.dueDate} • Outstanding: {canShowAmounts ? fmtMoney(inv.outstandingAmount) : 'Restricted'}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums text-slate-900">
                            {canShowAmounts ? fmtMoney(inv.grandTotal) : 'Restricted'}
                          </p>
                          <StatusPill
                            tone={inv.status === 'Paid' ? 'success' : inv.status === 'Overdue' ? 'danger' : 'warning'}
                            hideIcon
                          >
                            {inv.status}
                          </StatusPill>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            )}

            {can('payments', 'view') && (
              <Card>
                <CardHeader>
                  <CardTitle>Payments</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {customerSales.pays.length === 0 ? (
                    <p className="text-slate-500">No payments recorded for this customer.</p>
                  ) : (
                    customerSales.pays.map((pay) => (
                      <div key={pay.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{pay.paymentNumber}</p>
                          <p className="text-[13px] text-slate-600">
                            {pay.date} • {pay.method} ({pay.reference})
                          </p>
                        </div>
                        <p className="font-semibold tabular-nums text-emerald-700">
                          {canShowAmounts ? fmtMoney(pay.amount) : 'Restricted'}
                        </p>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Drawers */}
      <CallLoggerDrawer
        open={callDrawerOpen}
        onClose={() => setCallDrawerOpen(false)}
        initialCustomerId={customer.id}
        lockCustomer
      />

      <CustomerEditorDrawer
        open={editDrawerOpen}
        onClose={() => setEditDrawerOpen(false)}
        editingCustomer={customer}
      />

      <Drawer
        open={noteDrawerOpen}
        onClose={() => setNoteDrawerOpen(false)}
        title="Add Customer Note"
        subtitle={`Logged to shared activity timeline for ${customer.businessName}`}
      >
        <form onSubmit={handleCreateNote} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Subject / Title</label>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="e.g. Commercial preference note"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Note *</label>
            <textarea
              required
              rows={4}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Enter observation, requirement, or decision summary..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save Note</Button>
          </ModalActions>
        </form>
      </Drawer>

      <ScheduleEventDrawer
        open={scheduleDrawerOpen}
        onClose={() => setScheduleDrawerOpen(false)}
        defaultEventType={scheduleDefaultType}
        defaultCustomerId={customer.id}
        lockCustomer
        defaultEmployeeId={customer.assignedEmployeeId}
      />

      <CompleteFollowUpDrawer
        activity={completingTarget}
        onClose={() => setCompletingTarget(null)}
        onScheduleNext={() => openScheduleForm('Follow-up')}
      />

      <Drawer
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title="Reassign Customer Owner"
        subtitle={customer.businessName}
      >
        <form onSubmit={handleReassignSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Select New Owner</label>
            <select
              value={nextOwnerId}
              onChange={(e) => setNextOwnerId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.roleLabel})
                </option>
              ))}
            </select>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Save Owner</Button>
          </ModalActions>
        </form>
      </Drawer>

      <Drawer
        open={contactDrawerOpen}
        onClose={() => setContactDrawerOpen(false)}
        title={editingContactId ? 'Edit Contact' : 'Add Contact'}
        subtitle={`Contact person at ${customer.businessName}`}
        size="sm"
      >
        <form onSubmit={handleSaveContact} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={contactForm.name}
              onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
              placeholder="e.g. Neha Deshpande"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Designation / Role</label>
            <input
              type="text"
              value={contactForm.designation}
              onChange={(e) => setContactForm({ ...contactForm, designation: e.target.value })}
              placeholder="e.g. Purchase Manager"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mobile / Phone *</label>
            <input
              type="text"
              required
              value={contactForm.phone}
              onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
              placeholder="+91 98451 22099"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={contactForm.email}
              onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
              placeholder="contact@company.in"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={contactForm.isPrimary}
              onChange={(e) => setContactForm({ ...contactForm, isPrimary: e.target.checked })}
              className="rounded border-slate-300 text-accent"
            />
            <span>Set as primary contact</span>
          </label>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">{editingContactId ? 'Save Contact' : 'Add Contact'}</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
