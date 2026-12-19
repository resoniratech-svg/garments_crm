import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { LeadRecord, LeadStatus } from '@/types/erp';
import { CRM_TODAY_DATE } from '@/data/crmOpsData';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';

export const LEAD_SOURCES = [
  'Walk-in',
  'Website',
  'Referral',
  'Trade Show',
  'Cold Call',
  'Social Media',
  'Partner',
];

export const LEAD_STATUSES: LeadStatus[] = [
  'New',
  'Interested',
  'Qualified',
  'Converted',
  'Lost',
];

interface LeadEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  lead?: LeadRecord | null;
}

export const LeadEditorDrawer: React.FC<LeadEditorDrawerProps> = ({
  open,
  onClose,
  lead,
}) => {
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const leads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertLead = useAppStore((s) => s.upsertLead);
  const { user, tenant } = usePermissions();

  const isEdit = Boolean(lead);
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === 'active'),
    [employees]
  );

  const [leadName, setLeadName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [leadSource, setLeadSource] = useState('Walk-in');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState<LeadStatus>('New');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    if (lead) {
      setLeadName(lead.leadName);
      setCompanyName(lead.companyName ?? '');
      setMobileNumber(lead.mobileNumber);
      setEmail(lead.email ?? '');
      setLeadSource(lead.leadSource || 'Walk-in');
      setAssignedEmployeeId(lead.assignedEmployeeId);
      setBranchId(lead.branchId);
      setStatus(lead.status);
      setNotes(lead.notes);
    } else {
      setLeadName('');
      setCompanyName('');
      setMobileNumber('');
      setEmail('');
      setLeadSource('Walk-in');
      setAssignedEmployeeId(user?.id || activeEmployees[0]?.id || '');
      setBranchId(user?.branchId || tenant?.branches[0]?.id || `${activeTenantId}-b1`);
      setStatus('New');
      setNotes('');
    }
  }, [open, lead, user, activeEmployees, tenant, activeTenantId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim() || !mobileNumber.trim()) return;

    const assignedEmp =
      activeEmployees.find((emp) => emp.id === assignedEmployeeId) ??
      (user?.id === assignedEmployeeId ? user : undefined);

    const nextCode =
      lead?.code ??
      `LD-${(tenant?.code ?? activeTenantId).slice(0, 3).toUpperCase()}-${101 + leads.length}`;

    const record: LeadRecord = {
      id: lead?.id ?? `${activeTenantId}-ld-${Date.now().toString(36)}`,
      code: nextCode,
      leadName: leadName.trim(),
      companyName: companyName.trim() || undefined,
      mobileNumber: mobileNumber.trim(),
      email: email.trim() || undefined,
      leadSource,
      assignedEmployeeId: assignedEmp?.id ?? user?.id ?? '',
      assignedEmployeeName: assignedEmp?.name ?? user?.name ?? 'Assigned Rep',
      branchId: branchId || `${activeTenantId}-b1`,
      status,
      notes: notes.trim(),
      createdAt: lead?.createdAt ?? CRM_TODAY_DATE,
      convertedCustomerId: lead?.convertedCustomerId,
      convertedAt: lead?.convertedAt,
      lostReason: lead?.lostReason,
    };

    upsertLead(record, !isEdit);
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit Lead — ${lead?.leadName}` : 'Create New Lead'}
      subtitle={
        isEdit
          ? 'Update lead contact details, qualification status, and owner'
          : 'Capture a new prospect in the CRM pipeline'
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Lead Name *</label>
            <input
              type="text"
              required
              value={leadName}
              onChange={(e) => setLeadName(e.target.value)}
              placeholder="e.g. Karthik Sharma"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Company / Store</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Metro Apparel Hub"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mobile Number *</label>
            <input
              type="text"
              required
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="+91 98450 00000"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="contact@company.in"
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Lead Source</label>
            <select
              value={leadSource}
              onChange={(e) => setLeadSource(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {LEAD_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Lead Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LeadStatus)}
              disabled={lead?.status === 'Converted'}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-100"
            >
              {LEAD_STATUSES.filter((s) => s !== 'Converted' || lead?.status === 'Converted').map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Assigned Employee</label>
            <select
              value={assignedEmployeeId}
              onChange={(e) => setAssignedEmployeeId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Branch</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {(tenant?.branches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Requirements, garment categories, estimated volume, or context..."
            className="w-full p-2.5 rounded-lg border border-slate-200"
          />
        </div>

        <ModalActions>
          <ModalCancelButton />
          <Button type="submit">{isEdit ? 'Save Changes' : 'Create Lead'}</Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};
