import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  CustomerRecord,
  DEFAULT_CUSTOMER_CATEGORIES,
  DEFAULT_CUSTOMER_SOURCES,
} from '@/types/erp';
import { CRM_TODAY_DATE } from '@/data/crmOpsData';
import { Button, Drawer, ModalActions, ModalCancelButton } from '@/components/ui/primitives';
import { CustomerViewModal } from '@/components/crm/CustomerViewModal';
import { LeadViewModal } from '@/components/crm/LeadViewModal';

interface CustomerEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  editingCustomer?: CustomerRecord | null;
}

export const CustomerEditorDrawer: React.FC<CustomerEditorDrawerProps> = ({
  open,
  onClose,
  editingCustomer = null,
}) => {
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const allCustomers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const allLeads = useAppStore((s) => s.tenantLeads[s.activeTenantId] ?? []);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const upsertCustomer = useAppStore((s) => s.upsertCustomer);
  const { user, tenant } = usePermissions();

  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);
  const [viewingLeadId, setViewingLeadId] = useState<string | null>(null);

  const [draft, setDraft] = useState<CustomerRecord | null>(null);
  const [showAdditional, setShowAdditional] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [customCategoriesByTenant, setCustomCategoriesByTenant] = useState<Record<string, string[]>>({});
  const [addingCustomCategory, setAddingCustomCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [customSourceInput, setCustomSourceInput] = useState('');

  const isNew = !editingCustomer;

  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CUSTOMER_CATEGORIES);
    allCustomers.forEach((c) => {
      if (c.category?.trim()) set.add(c.category.trim());
    });
    (customCategoriesByTenant[activeTenantId] ?? []).forEach((cat) => {
      if (cat.trim()) set.add(cat.trim());
    });
    return Array.from(set);
  }, [allCustomers, customCategoriesByTenant, activeTenantId]);

  const registerCustomCategory = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return '';
    setCustomCategoriesByTenant((prev) => {
      const existing = prev[activeTenantId] ?? [];
      if (existing.some((x) => x.toLowerCase() === clean.toLowerCase())) return prev;
      return { ...prev, [activeTenantId]: [...existing, clean] };
    });
    return clean;
  };

  const removeCustomCategory = (catToRemove: string) => {
    setCustomCategoriesByTenant((prev) => ({
      ...prev,
      [activeTenantId]: (prev[activeTenantId] ?? []).filter(
        (c) => c.toLowerCase() !== catToRemove.toLowerCase()
      ),
    }));
    setDraft((prev) => (prev ? { ...prev, category: 'Enterprise' } : prev));
  };

  useEffect(() => {
    if (!open || !user || !tenant) return;
    setFormError(null);
    setAddingCustomCategory(false);
    setCustomCategoryInput('');
    setCustomSourceInput('');
    if (editingCustomer) {
      setShowAdditional(
        Boolean(
          editingCustomer.taxId ||
            editingCustomer.address ||
            editingCustomer.state ||
            editingCustomer.notes
        )
      );
      setDraft({ ...editingCustomer });
    } else {
      setShowAdditional(false);
      setDraft({
        id: `${activeTenantId}-c-${Date.now().toString(36)}`,
        code: `CUST-${tenant.code.slice(0, 3)}-${allCustomers.length + 105}`,
        businessName: '',
        contactPerson: '',
        category: 'Enterprise',
        phone: '',
        email: '',
        address: '',
        city: tenant.branches[0]?.city ?? '',
        state: tenant.branches[0]?.state ?? '',
        taxId: '',
        assignedEmployeeId: user.id,
        assignedEmployeeName: user.name,
        branchId: user.branchId ?? tenant.branches[0]?.id ?? '',
        status: 'Active',
        leadSource: 'Walk-in',
        tags: [],
        notes: '',
        createdAt: CRM_TODAY_DATE,
      });
    }
  }, [open, editingCustomer, activeTenantId, allCustomers.length, tenant, user]);

  const normalizeDigits = (val?: string) => (val ?? '').replace(/\D/g, '');

  const duplicateCheck = useMemo(() => {
    if (!draft) return null;
    const bName = draft.businessName.trim().toLowerCase();
    const phoneDigits = normalizeDigits(draft.phone);
    const email = draft.email.trim().toLowerCase();

    const matchedCustomerExact = allCustomers.find((c) => {
      if (c.id === draft.id) return false;
      const cDigits = normalizeDigits(c.phone);
      const phoneHit = phoneDigits.length >= 7 && cDigits === phoneDigits;
      const emailHit = email.length > 4 && c.email.trim().toLowerCase() === email;
      return phoneHit || emailHit;
    });

    const matchedLeadExact = allLeads.find((l) => {
      if (l.status === 'Converted') return false;
      const lDigits = normalizeDigits(l.mobileNumber);
      const phoneHit = phoneDigits.length >= 7 && lDigits === phoneDigits;
      const emailHit = email.length > 4 && (l.email ?? '').trim().toLowerCase() === email;
      return phoneHit || emailHit;
    });

    const exactCustomerFields: string[] = [];
    if (matchedCustomerExact) {
      if (phoneDigits.length >= 7 && normalizeDigits(matchedCustomerExact.phone) === phoneDigits) {
        exactCustomerFields.push('mobile number');
      }
      if (email.length > 4 && matchedCustomerExact.email.trim().toLowerCase() === email) {
        exactCustomerFields.push('email');
      }
    }

    const exactLeadFields: string[] = [];
    if (matchedLeadExact) {
      if (phoneDigits.length >= 7 && normalizeDigits(matchedLeadExact.mobileNumber) === phoneDigits) {
        exactLeadFields.push('mobile number');
      }
      if (email.length > 4 && (matchedLeadExact.email ?? '').trim().toLowerCase() === email) {
        exactLeadFields.push('email');
      }
    }

    const companyCustomerMatch =
      bName.length > 2
        ? allCustomers.find(
            (c) => c.id !== draft.id && c.businessName.trim().toLowerCase() === bName
          )
        : undefined;

    const companyLeadMatch =
      bName.length > 2
        ? allLeads.find(
            (l) =>
              l.status !== 'Converted' &&
              (l.companyName ?? '').trim().toLowerCase() === bName
          )
        : undefined;

    if (
      !matchedCustomerExact &&
      !matchedLeadExact &&
      !companyCustomerMatch &&
      !companyLeadMatch
    ) {
      return null;
    }

    return {
      matchedCustomerExact,
      exactCustomerFields,
      matchedLeadExact,
      exactLeadFields,
      companyCustomerMatch,
      companyLeadMatch,
    };
  }, [draft, allCustomers, allLeads]);

  const availableSources = useMemo(() => {
    const set = new Set<string>(DEFAULT_CUSTOMER_SOURCES);
    if (draft?.leadSource?.trim()) set.add(draft.leadSource.trim());
    return Array.from(set);
  }, [draft?.leadSource]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const cleanBiz = draft.businessName.trim();
    const cleanContact = draft.contactPerson.trim();
    const cleanPhone = draft.phone.trim();
    const cleanEmail = draft.email.trim();

    const finalCategory = addingCustomCategory
      ? registerCustomCategory(customCategoryInput)
      : draft.category.trim();
    const finalSource =
      draft.leadSource === 'Other'
        ? customSourceInput.trim()
        : (draft.leadSource ?? '').trim();

    if (!cleanBiz || !cleanContact || !cleanPhone || !finalCategory || !finalSource) {
      setFormError('Please fill in all required fields (Business Name, Category, Customer Source, Contact Person, and Mobile / Phone).');
      return;
    }

    if (cleanPhone.replace(/\D/g, '').length < 7) {
      setFormError('Please enter a valid mobile or phone number (at least 7 digits).');
      return;
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }

    if (isNew && duplicateCheck?.matchedCustomerExact) {
      setFormError(
        `A customer with the same ${duplicateCheck.exactCustomerFields.join(' and ')} already exists (${duplicateCheck.matchedCustomerExact.businessName}). Open the existing account instead of creating a duplicate.`
      );
      return;
    }

    if (isNew && duplicateCheck?.matchedLeadExact) {
      setFormError(
        `An unconverted Lead with the same ${duplicateCheck.exactLeadFields.join(' and ')} already exists (${duplicateCheck.matchedLeadExact.leadName}). Open the existing Lead to preserve its history and convert it.`
      );
      return;
    }

    setFormError(null);
    const emp = employees.find((x) => x.id === draft.assignedEmployeeId);
    upsertCustomer(
      {
        ...draft,
        businessName: cleanBiz,
        contactPerson: cleanContact,
        category: finalCategory,
        leadSource: finalSource,
        phone: cleanPhone,
        email: cleanEmail,
        state: draft.state?.trim() || undefined,
        assignedEmployeeName: emp?.name ?? draft.assignedEmployeeName,
      },
      isNew
    );
    onClose();
  };

  return (
    <>
      <Drawer
      open={open && Boolean(draft)}
      onClose={onClose}
      title={isNew ? 'Add Customer' : `Edit Customer: ${draft?.businessName ?? ''}`}
      subtitle="Core account fields with duplicate detection across Customers and unconverted Leads"
      size="lg"
    >
      {draft && (
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          {formError && (
            <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium">
              {formError}
            </div>
          )}

          {duplicateCheck?.matchedCustomerExact && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Exact Customer match ({duplicateCheck.exactCustomerFields.join(', ')})
                  </p>
                  <p className="mt-0.5 text-xs">
                    Matches existing customer <strong>{duplicateCheck.matchedCustomerExact.businessName}</strong> (
                    {duplicateCheck.matchedCustomerExact.code} • {duplicateCheck.matchedCustomerExact.phone}).
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 bg-white"
                onClick={() => {
                  const id = duplicateCheck.matchedCustomerExact!.id;
                  onClose();
                  setViewingCustomerId(id);
                }}
              >
                Open existing account
              </Button>
            </div>
          )}

          {duplicateCheck?.matchedLeadExact && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Matching unconverted Lead found ({duplicateCheck.exactLeadFields.join(', ')})
                  </p>
                  <p className="mt-0.5 text-xs">
                    Matches Lead <strong>{duplicateCheck.matchedLeadExact.leadName}</strong> (
                    {duplicateCheck.matchedLeadExact.code} • {duplicateCheck.matchedLeadExact.mobileNumber} • Status: {duplicateCheck.matchedLeadExact.status}).
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0 bg-white"
                onClick={() => {
                  const id = duplicateCheck.matchedLeadExact!.id;
                  onClose();
                  setViewingLeadId(id);
                }}
              >
                Open Existing Lead
              </Button>
            </div>
          )}

          {!duplicateCheck?.matchedCustomerExact &&
            !duplicateCheck?.matchedLeadExact &&
            (duplicateCheck?.companyCustomerMatch || duplicateCheck?.companyLeadMatch) && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Possible duplicate (company name)
                    </p>
                    <p className="mt-0.5 text-xs">
                      {duplicateCheck.companyCustomerMatch
                        ? `Same company name as Customer "${duplicateCheck.companyCustomerMatch.businessName}" (${duplicateCheck.companyCustomerMatch.code}). Multiple contacts for the same company are allowed.`
                        : `Same company name as Lead "${duplicateCheck.companyLeadMatch!.companyName || duplicateCheck.companyLeadMatch!.leadName}" (${duplicateCheck.companyLeadMatch!.code}).`}
                    </p>
                  </div>
                </div>
                {duplicateCheck.companyLeadMatch ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 bg-white"
                    onClick={() => {
                      const id = duplicateCheck.companyLeadMatch!.id;
                      onClose();
                      setViewingLeadId(id);
                    }}
                  >
                    Open Existing Lead
                  </Button>
                ) : (
                  duplicateCheck.companyCustomerMatch && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0 bg-white"
                      onClick={() => {
                        const id = duplicateCheck.companyCustomerMatch!.id;
                        onClose();
                        setViewingCustomerId(id);
                      }}
                    >
                      Open existing account
                    </Button>
                  )
                )}
              </div>
            )}

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Account & Ownership
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Business Name *</label>
                <input
                  required
                  type="text"
                  value={draft.businessName}
                  onChange={(e) => setDraft({ ...draft, businessName: e.target.value })}
                  placeholder="e.g. Horizon Retail Ventures"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Code</label>
                <input
                  type="text"
                  readOnly
                  value={draft.code}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                {!addingCustomCategory ? (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={draft.category}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setAddingCustomCategory(true);
                          setCustomCategoryInput('');
                        } else {
                          setDraft({ ...draft, category: e.target.value });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                    >
                      {availableCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="__custom__">+ Add new category...</option>
                    </select>
                    {(customCategoriesByTenant[activeTenantId] ?? []).some(
                      (c) => c.toLowerCase() === draft.category.toLowerCase()
                    ) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => removeCustomCategory(draft.category)}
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
                      placeholder="Enter category (e.g. Distributor)"
                      value={customCategoryInput}
                      onChange={(e) => setCustomCategoryInput(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-200"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const saved = registerCustomCategory(customCategoryInput);
                        if (saved) {
                          setDraft({ ...draft, category: saved });
                          setAddingCustomCategory(false);
                          setCustomCategoryInput('');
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
                        setAddingCustomCategory(false);
                        setCustomCategoryInput('');
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Source *</label>
                <select
                  value={draft.leadSource ?? 'Walk-in'}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setDraft({ ...draft, leadSource: nextVal });
                    if (nextVal !== 'Other') setCustomSourceInput('');
                  }}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  {availableSources.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
                {draft.leadSource === 'Other' && (
                  <input
                    type="text"
                    required
                    value={customSourceInput}
                    onChange={(e) => setCustomSourceInput(e.target.value)}
                    placeholder="Enter customer source manually"
                    className="mt-2 w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status *</label>
                <select
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as CustomerRecord['status'] })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assigned Owner *</label>
                <select
                  value={draft.assignedEmployeeId}
                  onChange={(e) => setDraft({ ...draft, assignedEmployeeId: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.roleLabel})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Primary Contact
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Contact Person *</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Rajesh Verma"
                  value={draft.contactPerson}
                  onChange={(e) => setDraft({ ...draft, contactPerson: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mobile / Phone *</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. +91 98451 22011"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  placeholder="e.g. contact@company.com"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            data-ignore-dirty="true"
            onClick={() => setShowAdditional((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            {showAdditional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Address & Tax Details (Optional)
          </button>

          {showAdditional && (
            <div className="space-y-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Street Address</label>
                  <input
                    type="text"
                    placeholder="Street, building, area"
                    value={draft.address}
                    onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    placeholder="e.g. Bengaluru"
                    value={draft.city}
                    onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State / Region</label>
                  <input
                    type="text"
                    placeholder="e.g. Karnataka"
                    value={draft.state ?? ''}
                    onChange={(e) => setDraft({ ...draft, state: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">GSTIN / Tax ID (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 29AABCA1234F1Z5"
                    value={draft.taxId}
                    onChange={(e) => setDraft({ ...draft, taxId: e.target.value.toUpperCase() })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  placeholder="Optional account notes or preferences"
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="w-full p-2.5 rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </div>
          )}

          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">{isNew ? 'Create Customer' : 'Save Customer'}</Button>
          </ModalActions>
        </form>
      )}
      </Drawer>

      <CustomerViewModal
        customer={allCustomers.find((c) => c.id === viewingCustomerId) ?? null}
        onClose={() => setViewingCustomerId(null)}
      />

      <LeadViewModal
        lead={allLeads.find((l) => l.id === viewingLeadId) ?? null}
        onClose={() => setViewingLeadId(null)}
        onEdit={() => setViewingLeadId(null)}
      />
    </>
  );
};
