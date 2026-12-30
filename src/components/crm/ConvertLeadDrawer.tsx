import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, UserCheck } from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCustomerPayload,
  backendCustomerToFrontend,
} from '@/services/crmMapper';
import {
  type BackendUserPayload,
  filterSalesAssignableEmployees,
  isSalesAssignableRoleCategory,
} from '@/services/rbacMapper';
import {
  CustomerRecord,
  DEFAULT_CUSTOMER_CATEGORIES,
  LeadRecord,
} from '@/types/erp';
import { Button, Drawer, ModalActions, ModalCancelButton, StatusPill } from '@/components/ui/primitives';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';

interface ConvertLeadDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onConverted?: () => void;
}

const normalizeDigits = (val?: string) => (val ?? '').replace(/\D/g, '');

export const ConvertLeadDrawer: React.FC<ConvertLeadDrawerProps> = ({
  lead,
  onClose,
  onConverted,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, user } = usePermissions();

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [activeEmployees, setActiveEmployees] = useState<
    Array<{ id: string; name: string; roleLabel: string }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);

  const [businessName, setBusinessName] = useState('');
  const [category, setCategory] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [address, setAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [notes, setNotes] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CUSTOMER_CATEGORIES);
    customers.forEach((c) => {
      if (c.category?.trim()) set.add(c.category.trim());
    });
    return Array.from(set);
  }, [customers]);

  useEffect(() => {
    if (!lead) return;
    let active = true;
    const branch = tenant?.branches.find((b) => b.id === lead.branchId);
    setBusinessName(lead.companyName?.trim() || lead.leadName);
    setCategory('');
    setAssignedEmployeeId(lead.assignedEmployeeId);
    setCity(branch?.city ?? '');
    setState(branch?.state ?? '');
    setAddress('');
    setTaxId('');
    setNotes(lead.notes ?? '');
    setShowOptional(false);
    setFormError(null);

    Promise.all([
      apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
        items: [],
      })),
    ]).then(([custRes, userRes]) => {
      if (!active) return;
      setCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
      const emps = filterSalesAssignableEmployees(userRes.items ?? []);
      if (
        lead.assignedEmployeeId &&
        !emps.some((e) => e.id === lead.assignedEmployeeId)
      ) {
        emps.unshift({
          id: lead.assignedEmployeeId,
          name: lead.assignedEmployeeName || 'Current Owner',
          roleLabel: 'Assigned',
        });
      }
      if (
        emps.length === 0 &&
        user &&
        isSalesAssignableRoleCategory(user.roleCategory)
      ) {
        emps.push({ id: user.id, name: user.name, roleLabel: user.roleLabel });
      }
      setActiveEmployees(emps);
      setAssignedEmployeeId((prev) => {
        if (prev && emps.some((e) => e.id === prev)) return prev;
        return emps[0]?.id || '';
      });
    });

    return () => {
      active = false;
    };
  }, [lead, tenant, user]);

  const existingCustomerMatch = useMemo(() => {
    if (!lead) return null;
    const leadDigits = normalizeDigits(lead.mobileNumber);
    const leadEmail = (lead.email ?? '').trim().toLowerCase();
    return (
      customers.find((c) => {
        const cDigits = normalizeDigits(c.phone);
        const phoneHit = leadDigits.length >= 7 && cDigits === leadDigits;
        const emailHit = leadEmail.length > 4 && c.email.trim().toLowerCase() === leadEmail;
        return phoneHit || emailHit;
      }) ?? null
    );
  }, [lead, customers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;

    if (!businessName.trim() || !category.trim()) {
      setFormError('Please enter a Business Name and select a Customer Category.');
      return;
    }

    if (existingCustomerMatch) {
      setFormError(
        `A customer with the same mobile or email already exists (${existingCustomerMatch.businessName}). Open the existing account instead of creating a duplicate.`
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const converted = await apiRequest<BackendCustomerPayload>(
        `/customers/convert-lead/${lead.id}`,
        {
          method: 'POST',
          body: {
            businessName: businessName.trim(),
            category: category.trim(),
            address: address.trim() || null,
            city: city.trim() || null,
            state: state.trim() || null,
            taxId: taxId.trim() || null,
            assignedEmployeeId: assignedEmployeeId || undefined,
          },
        }
      );
      const mapped = backendCustomerToFrontend(converted);
      setCustomers((prev) => [mapped, ...prev]);
      addToast({ title: 'Lead converted to customer', tone: 'success' });
      onConverted?.();
      onClose();
      setViewingCustomerId(mapped.id);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Unable to convert lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Drawer
      open={Boolean(lead)}
      onClose={onClose}
      title="Convert Lead to Customer"
      subtitle={
        lead
          ? `${lead.code} • ${lead.leadName} • Source: ${lead.leadSource}`
          : undefined
      }
      size="md"
    >
      {lead && (
        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {formError && (
            <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium">
              {formError}
            </div>
          )}

          {existingCustomerMatch && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Existing Customer Match Found</p>
                  <p className="mt-0.5 text-xs">
                    Matches <strong>{existingCustomerMatch.businessName}</strong> (
                    {existingCustomerMatch.code} • {existingCustomerMatch.phone}).
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 bg-white"
                onClick={() => {
                  onClose();
                  setViewingCustomerId(existingCustomerMatch.id);
                }}
              >
                Open existing account
              </Button>
            </div>
          )}

          <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-xs space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusPill tone="success" hideIcon>
                Qualified Lead
              </StatusPill>
              <span className="font-mono font-semibold text-slate-800">{lead.code}</span>
              <span className="text-slate-600">• Source: {lead.leadSource}</span>
            </div>
            <p className="text-slate-700">
              Primary Contact: <strong>{lead.leadName}</strong> ({lead.mobileNumber}
              {lead.email ? ` • ${lead.email}` : ''})
            </p>
            <p className="text-slate-600">
              All call logs, notes, and follow-up history will be preserved on the new Customer.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Business Name *</label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Nandi Fashion Mart"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Customer Category *
              </label>
              <select
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              >
                <option value="">Select category...</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Assigned Owner</label>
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
          </div>

          <button
            type="button"
            data-ignore-dirty="true"
            onClick={() => setShowOptional((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            {showOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Address & Tax Details (Optional)
          </button>

          {showOptional && (
            <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Street Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, building, area"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Bengaluru"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State / Region</label>
                  <input
                    type="text"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="e.g. Karnataka"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">GSTIN / Tax ID</label>
                  <input
                    type="text"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value.toUpperCase())}
                    placeholder="e.g. 29AABCA1234F1Z5"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Account Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </div>
          )}

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={saving}>
              <UserCheck className="w-3.5 h-3.5" />
              {saving ? 'Converting...' : 'Confirm Conversion'}
            </Button>
          </ModalActions>
        </form>
      )}
      </Drawer>

      <CustomerViewModal
        customer={customers.find((c) => c.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
      />
    </>
  );
};
