import React, { useEffect, useState } from 'react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type UsersListResponse,
  filterSalesAssignableEmployees,
  isSalesAssignableRoleCategory,
  unwrapUsersList,
} from '@/services/rbacMapper';
import { LeadRecord } from '@/types/erp';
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

interface LeadEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  lead?: LeadRecord | null;
}

export const LeadEditorDrawer: React.FC<LeadEditorDrawerProps> = ({
  open,
  onClose,
  onSaved,
  lead,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant } = usePermissions();

  const isEdit = Boolean(lead);
  const [activeEmployees, setActiveEmployees] = useState<
    Array<{ id: string; name: string; roleLabel: string }>
  >([]);
  const [saving, setSaving] = useState(false);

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
    let active = true;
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
      setNotes(lead.notes);
    } else {
      setLeadName('');
      setCompanyName('');
      setMobileNumber('');
      setEmail('');
      setLeadSource('Walk-in');
      setCustomLeadSource('');
      setAssignedEmployeeId(
        user && isSalesAssignableRoleCategory(user.roleCategory) ? user.id : ''
      );
      setBranchId(user?.branchId || tenant?.branches[0]?.id || '');
      setNotes('');
    }

    apiRequest<UsersListResponse>('/users?pageSize=100')
      .then((res) => {
        if (!active) return;
        const emps = filterSalesAssignableEmployees(unwrapUsersList(res));
        if (
          lead?.assignedEmployeeId &&
          !emps.some((e) => e.id === lead.assignedEmployeeId)
        ) {
          emps.unshift({
            id: lead.assignedEmployeeId,
            name: lead.assignedEmployeeName || 'Current Owner',
            roleLabel: 'Assigned',
          });
        }
        setActiveEmployees(emps);
        if (!lead) {
          const selfSalesId =
            user && isSalesAssignableRoleCategory(user.roleCategory) && emps.some((e) => e.id === user.id)
              ? user.id
              : '';
          setAssignedEmployeeId((prev) => {
            if (prev && emps.some((e) => e.id === prev)) return prev;
            return selfSalesId || emps[0]?.id || '';
          });
        }
      })
      .catch(() => {
        if (!active) return;
        const fallback: Array<{ id: string; name: string; roleLabel: string }> = [];
        if (user && isSalesAssignableRoleCategory(user.roleCategory)) {
          fallback.push({ id: user.id, name: user.name, roleLabel: user.roleLabel });
        } else if (lead?.assignedEmployeeId) {
          fallback.push({
            id: lead.assignedEmployeeId,
            name: lead.assignedEmployeeName || 'Assigned',
            roleLabel: 'Assigned',
          });
        }
        setActiveEmployees(fallback);
        if (!lead) {
          setAssignedEmployeeId(fallback[0]?.id || '');
        }
      });

    return () => {
      active = false;
    };
  }, [open, lead, user, tenant]);

  const handleSubmit = async (e: React.FormEvent) => {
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

    setSaving(true);
    try {
      const basePayload = {
        leadName: leadName.trim(),
        companyName: companyName.trim() || null,
        mobileNumber,
        email: email.trim() || null,
        leadSource: leadSource === 'Other' ? 'OTHER' : leadSource,
        customLeadSource: leadSource === 'Other' ? customLeadSource.trim() : null,
        assignedEmployeeId: assignedEmployeeId || undefined,
        branchId: branchId || null,
        notes: notes.trim() || null,
      };

      if (isEdit && lead) {
        await apiRequest(`/leads/${lead.id}`, {
          method: 'PATCH',
          body: basePayload,
        });
        addToast({ title: 'Lead updated', tone: 'success' });
      } else {
        await apiRequest('/leads', {
          method: 'POST',
          body: {
            ...basePayload,
            status: 'NEW',
          },
        });
        addToast({ title: 'Lead created', tone: 'success' });
      }

      onSaved?.();
      onClose();
    } catch (err) {
      addToast({
        title: isEdit ? 'Failed to update lead' : 'Failed to create lead',
        description: err instanceof ApiError ? err.message : 'Unable to save lead.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Assigned Employee</label>
            <select
              value={assignedEmployeeId}
              onChange={(e) => setAssignedEmployeeId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {activeEmployees.length === 0 ? (
                <option value="">No Sales Manager / Field / Store Executive</option>
              ) : (
                activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.roleLabel})
                  </option>
                ))
              )}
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
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Lead'}
          </Button>
        </ModalActions>
      </form>
    </Drawer>
  );
};
