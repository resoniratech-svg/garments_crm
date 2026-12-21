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
  const [mobileError, setMobileError] = useState('');
  const [email, setEmail] = useState('');
  const [leadSource, setLeadSource] = useState('Walk-in');
  const [customLeadSource, setCustomLeadSource] = useState('');
  const [leadSourceError, setLeadSourceError] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState<LeadStatus>('New');
  const [notes, setNotes] = useState('');

  const extractTenDigits = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) {
      return digits.slice(2, 12);
    }
    return digits.slice(0, 10);
  };

  useEffect(() => {
    if (!open) return;
    setMobileError('');
    setLeadSourceError('');
    if (lead) {
      setLeadName(lead.leadName);
      setCompanyName(lead.companyName ?? '');
      setMobileNumber(extractTenDigits(lead.mobileNumber));
      setEmail(lead.email ?? '');
      const existingSource = lead.leadSource || 'Walk-in';
      if (LEAD_SOURCES.includes(existingSource)) {
        setLeadSource(existingSource);
        setCustomLeadSource('');
      } else {
        setLeadSource('Other');
        setCustomLeadSource(existingSource);
      }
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
      setCustomLeadSource('');
      setAssignedEmployeeId(user?.id || activeEmployees[0]?.id || '');
      setBranchId(user?.branchId || tenant?.branches[0]?.id || `${activeTenantId}-b1`);
      setStatus('New');
      setNotes('');
    }
  }, [open, lead, user, activeEmployees, tenant, activeTenantId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim()) return;

    if (!/^\d{10}$/.test(mobileNumber)) {
      setMobileError('Enter a valid 10-digit mobile number');
      return;
    }

    const resolvedLeadSource =
      leadSource === 'Other' ? customLeadSource.trim() : leadSource;
    if (!resolvedLeadSource) {
      setLeadSourceError('Please enter a lead source');
      return;
    }

    const assignedEmp =
      activeEmployees.find((emp) => emp.id === assignedEmployeeId) ??
      (user?.id === assignedEmployeeId ? user : undefined);

    const nextCode =
      lead?.code ??
      `LD-${(tenant?.code ?? activeTenantId).slice(0, 3).toUpperCase()}-${101 + leads.length}`;

    const formattedMobile = `+91 ${mobileNumber.slice(0, 5)} ${mobileNumber.slice(5)}`;

    const record: LeadRecord = {
      id: lead?.id ?? `${activeTenantId}-ld-${Date.now().toString(36)}`,
      code: nextCode,
      leadName: leadName.trim(),
      companyName: companyName.trim() || undefined,
      mobileNumber: formattedMobile,
      email: email.trim() || undefined,
      leadSource: resolvedLeadSource,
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
            <div className="flex items-center">
              <span className="inline-flex items-center h-9 px-2.5 rounded-l-lg border border-r-0 border-slate-200 bg-slate-50 text-slate-600 font-semibold text-xs shrink-0">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                required
                maxLength={10}
                value={mobileNumber}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                  setMobileNumber(digits);
                  if (mobileError && digits.length === 10) setMobileError('');
                }}
                placeholder="9845000000"
                className="w-full h-9 px-3 rounded-r-lg border border-slate-200 bg-white"
              />
            </div>
            {mobileError && (
              <p className="text-xs text-rose-600 mt-1">{mobileError}</p>
            )}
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
              onChange={(e) => {
                setLeadSource(e.target.value);
                if (e.target.value !== 'Other') {
                  setCustomLeadSource('');
                  setLeadSourceError('');
                }
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {LEAD_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
              <option value="Other">Other</option>
            </select>
            {leadSource === 'Other' && (
              <div className="mt-2">
                <input
                  type="text"
                  required
                  value={customLeadSource}
                  onChange={(e) => {
                    setCustomLeadSource(e.target.value);
                    if (leadSourceError && e.target.value.trim()) setLeadSourceError('');
                  }}
                  placeholder="Enter lead source manually"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                />
                {leadSourceError && (
                  <p className="text-xs text-rose-600 mt-1">{leadSourceError}</p>
                )}
              </div>
            )}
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
