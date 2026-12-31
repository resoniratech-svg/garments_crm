import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Edit3,
  Mail,
  MapPin,
  Phone,
  UserCheck,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendUserPayload,
  canScheduleCalendarEvents,
} from '@/services/rbacMapper';
import { getTodayIsoDate } from '@/utils/gps';
import { CrmActivityRecord, CrmActivityType, CustomerRecord } from '@/types/erp';
import { ScheduleEventDrawer } from '@/components/crm/ScheduleEventDrawer';
import {
  Button,
  Drawer,
  ModalActions,
  StatusPill,
} from '@/components/ui/primitives';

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

interface CustomerViewModalProps {
  customer: CustomerRecord | null;
  onClose: () => void;
  onEdit?: (customer: CustomerRecord) => void;
  onUpdated?: () => void;
}

interface BackendCustomerDetailModalPayload {
  noteEntries?: Array<{
    id: string;
    title: string;
    description: string;
    createdByName: string;
    createdAt: string;
  }>;
  meetings?: Array<{
    id: string;
    title: string;
    startAt: string;
    status: string;
    outcome: string | null;
    ownerName: string;
  }>;
  callLogs?: Array<{
    id: string;
    contactPerson: string;
    outcome: string;
    remarks: string | null;
    callDate: string;
    employeeName: string;
  }>;
  followUps?: Array<{
    id: string;
    title: string;
    description: string | null;
    dueDate: string;
    dueTime: string | null;
    status: string;
    completionNotes: string | null;
    assignedEmployeeName: string;
  }>;
  fieldVisits?: Array<{
    id: string;
    purpose: string;
    plannedDate: string;
    plannedTime: string;
    status: string;
    outcome: string | null;
    employeeName: string;
  }>;
}

export const CustomerViewModal: React.FC<CustomerViewModalProps> = ({
  customer,
  onClose,
  onEdit,
  onUpdated,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can, user } = usePermissions();

  const [timelineItems, setTimelineItems] = useState<CrmActivityRecord[]>([]);
  const [employees, setEmployees] = useState<
    Array<{ id: string; name: string; roleLabel: string }>
  >([]);
  const [savingReassign, setSavingReassign] = useState(false);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [reassignMode, setReassignMode] = useState(false);
  const [nextOwnerId, setNextOwnerId] = useState('');

  const loadCustomerDetails = useCallback(async (cust: CustomerRecord) => {
    const [detail, userRes] = await Promise.all([
      apiRequest<BackendCustomerDetailModalPayload>(`/customers/${cust.id}`).catch(() => null),
      apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
        items: [],
      })),
    ]);

    const emps = (userRes.items ?? [])
      .filter((u) => u.status === 'ACTIVE')
      .map((u) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        roleLabel: u.roleLabel || u.designation || 'Staff',
      }));
    if (emps.length === 0 && user) {
      emps.push({ id: user.id, name: user.name, roleLabel: user.roleLabel || 'Staff' });
    }
    setEmployees(emps);

    if (!detail) {
      setTimelineItems([]);
      return;
    }

    const items: CrmActivityRecord[] = [
      ...(detail.callLogs ?? []).map((c) => ({
        id: `call-${c.id}`,
        type: 'call' as const,
        customerId: cust.id,
        customerName: cust.businessName,
        employeeId: '',
        employeeName: c.employeeName,
        title: `Call (${c.outcome}) — ${c.contactPerson}`,
        description: c.remarks ?? '',
        date: c.callDate,
        timestamp: c.callDate,
      })),
      ...(detail.followUps ?? []).map((f) => ({
        id: `fu-${f.id}`,
        type: 'follow_up' as const,
        customerId: cust.id,
        customerName: cust.businessName,
        employeeId: '',
        employeeName: f.assignedEmployeeName,
        title: f.title,
        description: f.description ?? '',
        date: f.dueDate,
        time: f.dueTime ?? undefined,
        timestamp: f.dueDate,
        status: (f.status === 'COMPLETED' ? 'Completed' : 'Pending') as CrmActivityRecord['status'],
        completionNotes: f.completionNotes ?? undefined,
      })),
      ...(detail.meetings ?? []).map((m) => ({
        id: `mtg-${m.id}`,
        type: 'meeting' as const,
        customerId: cust.id,
        customerName: cust.businessName,
        employeeId: '',
        employeeName: m.ownerName,
        title: m.title,
        description: m.outcome ?? '',
        date: m.startAt.slice(0, 10),
        time: m.startAt.slice(11, 16),
        timestamp: m.startAt.slice(0, 10),
      })),
      ...(detail.fieldVisits ?? []).map((v) => ({
        id: `vis-${v.id}`,
        type: 'visit' as const,
        customerId: cust.id,
        customerName: cust.businessName,
        employeeId: '',
        employeeName: v.employeeName,
        title: v.purpose,
        description: v.outcome ?? v.status,
        date: v.plannedDate,
        time: v.plannedTime,
        timestamp: v.plannedDate,
      })),
      ...(detail.noteEntries ?? []).map((n) => ({
        id: `note-${n.id}`,
        type: 'note' as const,
        customerId: cust.id,
        customerName: cust.businessName,
        employeeId: '',
        employeeName: n.createdByName,
        title: n.title,
        description: n.description,
        date: n.createdAt.slice(0, 10),
        timestamp: n.createdAt.slice(0, 10),
      })),
    ].sort((a, b) => (a.date < b.date ? 1 : -1));

    setTimelineItems(items);
  }, [user]);

  useEffect(() => {
    if (!customer) return;
    loadCustomerDetails(customer);
  }, [customer, loadCustomerDetails]);

  const branchName = useMemo(() => {
    if (!customer || !tenant) return 'Main Branch';
    return tenant.branches.find((b) => b.id === customer.branchId)?.name ?? customer.branchId;
  }, [customer, tenant]);

  const handleClose = () => {
    setReassignMode(false);
    setScheduleOpen(false);
    onClose();
  };

  const handleConfirmReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || !nextOwnerId) return;
    setSavingReassign(true);
    try {
      await apiRequest(`/customers/${customer.id}/reassign`, {
        method: 'PATCH',
        body: { assignedEmployeeId: nextOwnerId },
      });
      addToast({ title: 'Customer owner reassigned', tone: 'success' });
      setReassignMode(false);
      onUpdated?.();
    } catch (err) {
      addToast({
        title: 'Reassignment failed',
        description: err instanceof ApiError ? err.message : 'Unable to reassign owner.',
        tone: 'error',
      });
    } finally {
      setSavingReassign(false);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(customer)}
        onClose={handleClose}
        title={customer ? customer.businessName : 'Customer Details'}
        subtitle={
          customer
            ? `${customer.code} • ${customer.category}${customer.city ? ` • ${customer.city}` : ''}`
            : undefined
        }
        size="lg"
      >
        {customer && (
          <div className="space-y-4 text-sm">
            {/* Top Summary & Actions Card */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusPill tone={customer.status === 'Active' ? 'success' : 'danger'}>
                    {customer.status}
                  </StatusPill>
                  {customer.convertedFromLeadCode && (
                    <StatusPill tone="accent" hideIcon>
                      Converted from {customer.convertedFromLeadCode}
                    </StatusPill>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {canScheduleCalendarEvents(user?.roleCategory, can('calendar', 'create')) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setScheduleOpen(true)}
                      className="h-7 px-2.5 text-[11.5px] font-semibold border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100/80 hover:border-indigo-300"
                    >
                      <Calendar className="w-3 h-3" />
                      Schedule meeting
                    </Button>
                  )}
                  {can('customers', 'edit') && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setNextOwnerId(customer.assignedEmployeeId);
                        setReassignMode((v) => !v);
                      }}
                      className="h-7 px-2.5 text-[11.5px] font-semibold border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/80 hover:border-amber-300"
                    >
                      <UserCheck className="w-3 h-3" />
                      Reassign
                    </Button>
                  )}
                  {can('customers', 'edit') && onEdit && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        handleClose();
                        onEdit(customer);
                      }}
                      className="h-7 px-2.5 text-[11.5px] font-semibold border-slate-200 bg-white text-slate-700 hover:text-accent hover:border-accent/40 hover:bg-accent/5"
                    >
                      <Edit3 className="w-3 h-3" />
                      Edit
                    </Button>
                  )}
                </div>
              </div>

              {reassignMode && (
                <form
                  onSubmit={handleConfirmReassign}
                  className="p-3 rounded-lg border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <select
                    value={nextOwnerId}
                    onChange={(e) => setNextOwnerId(e.target.value)}
                    aria-label="Select new owner"
                    className="flex-1 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.roleLabel})
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setReassignMode(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={savingReassign}>
                      {savingReassign ? 'Saving...' : 'Save Owner'}
                    </Button>
                  </div>
                </form>
              )}

              {/* Necessary Customer Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-200/80">
                <div>
                  <p className="text-slate-500">Customer Code</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {customer.code}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Primary Contact</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {customer.contactPerson}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Mobile / Phone</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5 inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-400" />
                    {customer.phone}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Email</p>
                  <p className="font-medium text-slate-900 mt-0.5 inline-flex items-center gap-1 truncate max-w-full">
                    <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{customer.email || '—'}</span>
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Category</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{customer.category}</p>
                </div>
                <div>
                  <p className="text-slate-500">Assigned Owner</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {customer.assignedEmployeeName}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Customer Source</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {customer.leadSource || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Branch & City</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {branchName}
                    {customer.city ? ` • ${customer.city}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Tax ID / GSTIN</p>
                  <p className="font-mono font-medium text-slate-900 mt-0.5">
                    {customer.taxId || '—'}
                  </p>
                </div>
              </div>

              {(customer.address || customer.state) && (
                <div className="pt-2 border-t border-slate-200/80 text-xs flex items-start gap-1.5 text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    {[customer.address, customer.city, customer.state]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                </div>
              )}
            </div>

            {/* Clean Tab-Free Timeline */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-accent" />
                  Timeline ({timelineItems.length})
                </h4>
              </div>

              {timelineItems.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No activity recorded for this account yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {timelineItems.map((act) => {
                    const meta = ACTIVITY_TYPE_META[act.type];
                    const fuStatus =
                      act.type === 'follow_up'
                        ? act.status === 'Completed'
                          ? 'Completed'
                          : act.date < getTodayIsoDate()
                          ? 'Overdue'
                          : 'Pending'
                        : null;
                    return (
                      <div
                        key={act.id}
                        className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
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
                                hideIcon
                              >
                                {fuStatus}
                              </StatusPill>
                            )}
                          </div>
                          <span className="text-slate-400">
                            {act.date}
                            {act.time ? ` ${act.time}` : ''} • {act.employeeName}
                          </span>
                        </div>
                        <p className="font-semibold text-slate-900">{act.title}</p>
                        {act.description && (
                          <p className="text-slate-600">{act.description}</p>
                        )}
                        {act.completionNotes && (
                          <p className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                            Completion: {act.completionNotes}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <ModalActions>
              <Button type="button" size="sm" variant="outline" onClick={handleClose}>
                Close
              </Button>
            </ModalActions>
          </div>
        )}
      </Drawer>

      {customer && (
        <ScheduleEventDrawer
          open={scheduleOpen}
          onClose={() => setScheduleOpen(false)}
          defaultEventType="Customer meeting"
          defaultCustomerId={customer.id}
          lockCustomer
          defaultEmployeeId={customer.assignedEmployeeId}
        />
      )}
    </>
  );
};
