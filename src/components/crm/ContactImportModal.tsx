import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Smartphone,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  type BackendCustomerPayload,
  type BackendLeadPayload,
  backendCustomerToFrontend,
  backendLeadToFrontend,
} from '@/services/crmMapper';
import { type BackendUserPayload, to10DigitPhone } from '@/services/rbacMapper';
import {
  CustomerCategory,
  CustomerRecord,
  DEFAULT_CUSTOMER_CATEGORIES,
  LeadRecord,
} from '@/types/erp';
import { Button, Modal, ModalCancelButton, StatusPill } from '@/components/ui/primitives';

interface ContactImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported?: () => void;
}

interface PreviewRow {
  id: string;
  contactPerson: string;
  businessName: string;
  phone: string;
  email: string;
  city: string;
  state?: string;
  address?: string;
  taxId?: string;
  category: CustomerCategory;
  selected: boolean;
  error?: string;
}

const VALID_CATEGORIES: CustomerCategory[] = [...DEFAULT_CUSTOMER_CATEGORIES];

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeCategory(raw: string): CustomerCategory {
  const hit = VALID_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  return hit ?? 'Retail Partner';
}

export const ContactImportModal: React.FC<ContactImportModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const addToast = useAppStore((s) => s.addToast);
  const { user } = usePermissions();

  const [existingCustomers, setExistingCustomers] = useState<CustomerRecord[]>([]);
  const [existingLeads, setExistingLeads] = useState<LeadRecord[]>([]);
  const [activeEmployees, setActiveEmployees] = useState<
    Array<{ id: string; name: string; roleLabel: string }>
  >([]);
  const [importing, setImporting] = useState(false);

  const [tab, setTab] = useState<'csv' | 'mobile'>('csv');
  const [mobileRows, setMobileRows] = useState<PreviewRow[]>([]);
  const [csvRows, setCsvRows] = useState<PreviewRow[]>([]);
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [defaultStatus, setDefaultStatus] = useState<CustomerRecord['status']>('Active');
  const [defaultOwnerId, setDefaultOwnerId] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setTab('csv');
    setCsvRows([]);
    setCsvFileName('');
    setCsvError(null);
    setDefaultStatus('Active');
    setDefaultOwnerId(user?.id ?? '');
    setMobileRows([]);

    Promise.all([
      apiRequest<{ items: BackendCustomerPayload[] }>('/customers?pageSize=100').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: BackendLeadPayload[] }>('/leads?pageSize=100').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: BackendUserPayload[] }>('/users?pageSize=100').catch(() => ({
        items: [],
      })),
    ]).then(([custRes, leadRes, userRes]) => {
      if (!active) return;
      setExistingCustomers((custRes.items ?? []).map(backendCustomerToFrontend));
      setExistingLeads((leadRes.items ?? []).map(backendLeadToFrontend));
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
      setActiveEmployees(emps);
      setDefaultOwnerId((prev) => prev || user?.id || emps[0]?.id || '');
    });

    return () => {
      active = false;
    };
  }, [open, user]);

  const activeRows = tab === 'csv' ? csvRows : mobileRows;

  const duplicateLookup = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    activeRows.forEach((r) => {
      const rDigits = (r.phone ?? '').replace(/\D/g, '');
      const custHit = existingCustomers.find(
        (c) =>
          (rDigits.length >= 7 && c.phone.replace(/\D/g, '') === rDigits) ||
          (r.email && c.email.toLowerCase() === r.email.toLowerCase()) ||
          (r.businessName && c.businessName.toLowerCase() === r.businessName.toLowerCase())
      );
      if (custHit) {
        map[r.id] = `${custHit.businessName} (${custHit.code})`;
        return;
      }
      const leadHit = existingLeads.find(
        (l) =>
          l.status !== 'Converted' &&
          ((rDigits.length >= 7 && l.mobileNumber.replace(/\D/g, '') === rDigits) ||
            (r.email && (l.email ?? '').toLowerCase() === r.email.toLowerCase()))
      );
      if (leadHit) {
        map[r.id] = `Lead: ${leadHit.leadName} (${leadHit.code})`;
      }
    });
    return map;
  }, [activeRows, existingCustomers, existingLeads]);

  const csvSummary = useMemo(() => {
    let ready = 0;
    let duplicates = 0;
    let invalid = 0;
    csvRows.forEach((r) => {
      if (r.error) invalid += 1;
      else if (duplicateLookup[r.id]) duplicates += 1;
      else ready += 1;
    });
    return { ready, duplicates, invalid };
  }, [csvRows, duplicateLookup]);

  const selectedCount = activeRows.filter((r) => r.selected && !r.error).length;

  const handleDownloadTemplate = () => {
    const headers = [
      'Business Name',
      'Contact Person',
      'Phone',
      'Email',
      'Category',
      'City',
      'State',
      'Street Address',
      'GSTIN',
    ];
    const sampleRow = [
      'Loom & Thread Apparels',
      'Ramesh Nair',
      '9845022334',
      'ramesh@loomthread.in',
      'Wholesale',
      'Bengaluru',
      'Karnataka',
      '42 Commercial Street',
      '29AABCL1234F1Z1',
    ];
    const csv = `${headers.join(',')}\n${sampleRow.map((v) => `"${v}"`).join(',')}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'customers-import-template.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    setCsvError(null);

    if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
      setCsvError(
        'Excel binary (.xlsx / .xls) detected. Please save/export the sheet as CSV (.csv) and upload it here.'
      );
      setCsvRows([]);
      setCsvFileName('');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length < 2) {
        setCsvError('The uploaded CSV file must include a header row and at least one data row.');
        setCsvRows([]);
        return;
      }

      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[*]/g, '').trim());
      const findCol = (candidates: string[], excludeIdx = -1) => {
        for (const cand of candidates) {
          const idx = headers.findIndex((h, i) => i !== excludeIdx && h.includes(cand));
          if (idx >= 0) return idx;
        }
        return -1;
      };

      const idxBiz = findCol(['business', 'company', 'account']);
      const idxContact = findCol(['contact', 'person', 'name'], idxBiz);
      const idxPhone = findCol(['phone', 'mobile', 'tel']);
      const idxEmail = findCol(['email', 'mail']);
      const idxCat = findCol(['category', 'type']);
      const idxCity = findCol(['city', 'town']);
      const idxState = findCol(['state', 'region']);
      const idxAddr = findCol(['address', 'street']);
      const idxGst = findCol(['gst', 'tax']);

      const parsed: PreviewRow[] = lines.slice(1).map((line, i) => {
        const cols = parseCsvLine(line);
        const businessName = (idxBiz >= 0 ? cols[idxBiz] : cols[0])?.trim() ?? '';
        const contactPerson = (idxContact >= 0 ? cols[idxContact] : cols[1])?.trim() ?? '';
        const phone = (idxPhone >= 0 ? cols[idxPhone] : cols[2])?.trim() ?? '';
        const email = (idxEmail >= 0 ? cols[idxEmail] : cols[3])?.trim() ?? '';
        const category = normalizeCategory((idxCat >= 0 ? cols[idxCat] : cols[4]) ?? '');
        const city = (idxCity >= 0 ? cols[idxCity] : cols[5])?.trim() ?? '';
        const state = (idxState >= 0 ? cols[idxState] : cols[6])?.trim() ?? '';
        const address = (idxAddr >= 0 ? cols[idxAddr] : cols[7])?.trim() ?? '';
        const taxId = (idxGst >= 0 ? cols[idxGst] : cols[8])?.trim().toUpperCase() ?? '';

        const errors: string[] = [];
        if (!businessName) errors.push('Missing Business Name');
        if (!contactPerson) errors.push('Missing Contact Person');
        if (!/^[0-9]{10}$/.test(phone)) errors.push('Phone must be 10 digits');
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Invalid Email');

        const isDup = existingCustomers.some(
          (c) =>
            (phone && to10DigitPhone(c.phone) === phone) ||
            (email && c.email.toLowerCase() === email.toLowerCase()) ||
            (businessName && c.businessName.toLowerCase() === businessName.toLowerCase())
        );

        return {
          id: `csv-${i}-${Date.now()}`,
          businessName,
          contactPerson,
          phone,
          email,
          city,
          state,
          address,
          taxId,
          category,
          error: errors.length > 0 ? errors.join(', ') : undefined,
          selected: errors.length === 0 && !isDup,
        };
      });

      setCsvFileName(file.name);
      setCsvRows(parsed);
    };
    reader.readAsText(file);
  };

  const updateRow = (id: string, patch: Partial<PreviewRow>) => {
    if (tab === 'csv') {
      setCsvRows((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    } else {
      setMobileRows((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    }
  };

  const handleConfirmImport = async () => {
    const chosen = activeRows.filter((r) => r.selected && !r.error);
    if (chosen.length === 0) return;

    setImporting(true);
    setCsvError(null);
    try {
      const res = await apiRequest<{
        importedCount: number;
        errorCount?: number;
        errors?: Array<{ rowNumber: number; error: string }>;
      }>('/customers/import', {
        method: 'POST',
        body: {
          rows: chosen.map((r) => ({
            businessName: r.businessName,
            contactPerson: r.contactPerson,
            phone: r.phone,
            email: r.email || null,
            city: r.city || null,
            state: r.state || null,
            address: r.address || null,
            taxId: r.taxId || null,
            category: r.category,
          })),
          defaults: {
            status: tab === 'csv' && defaultStatus === 'Inactive' ? 'INACTIVE' : 'ACTIVE',
            assignedEmployeeId: defaultOwnerId || undefined,
            customerSource:
              tab === 'csv' ? 'CSV / Spreadsheet Upload' : 'Mobile App Contact Preview',
          },
        },
      });
      if ((res.errorCount ?? 0) > 0 && res.errors?.length) {
        addToast({
          title: `Imported ${res.importedCount} customer(s) (${res.errorCount} skipped)`,
          description: res.errors.map((e) => `Row ${e.rowNumber}: ${e.error}`).join('; '),
          tone: res.importedCount > 0 ? 'warning' : 'error',
        });
      } else {
        addToast({
          title: 'Customers imported',
          description: `Successfully imported ${res.importedCount} account(s).`,
          tone: 'success',
        });
      }
      onImported?.();
      onClose();
    } catch (err) {
      setCsvError(err instanceof ApiError ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import Contacts"
      subtitle="Bulk upload customers via CSV spreadsheet or sync contacts from the mobile app."
      size="lg"
      warnOnUnsavedChanges={false}
      footer={
        <div className="w-full flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[13px] text-slate-600 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            {selectedCount} of {activeRows.length} selected for import
          </span>
          <div className="flex items-center gap-2">
            <ModalCancelButton size="sm" />
            <Button
              type="button"
              size="sm"
              disabled={selectedCount === 0 || importing}
              onClick={handleConfirmImport}
            >
              {importing ? 'Importing...' : `Save Selected Contacts (${selectedCount})`}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {/* Mode Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
          <button
            type="button"
            onClick={() => setTab('csv')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
              tab === 'csv'
                ? 'bg-accent text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Upload CSV / Spreadsheet
          </button>
          <button
            type="button"
            onClick={() => setTab('mobile')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
              tab === 'mobile'
                ? 'bg-accent text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Mobile Phone Book Sync
          </button>
        </div>

        {tab === 'csv' ? (
          <div className="space-y-4">
            {/* Template + Upload Bar */}
            <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="font-semibold text-slate-900">Upload Customer CSV File</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Required columns: Business Name, Contact Person, Phone. Optional: Email, Category, City, State, Address, GSTIN.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={handleDownloadTemplate}>
                    <Download className="w-3.5 h-3.5" /> Sample Template
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" /> Choose CSV File
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.txt,.xlsx,.xls"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>

              {csvFileName && (
                <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-200 text-xs">
                  <span className="font-medium text-slate-700">
                    Loaded file: <strong className="font-mono text-slate-900">{csvFileName}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <StatusPill tone="success" hideIcon>{csvSummary.ready} Ready</StatusPill>
                    <StatusPill tone="warning" hideIcon>{csvSummary.duplicates} Duplicates</StatusPill>
                    <StatusPill tone="danger" hideIcon>{csvSummary.invalid} Invalid</StatusPill>
                  </div>
                </div>
              )}
            </div>

            {csvError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{csvError}</span>
              </div>
            )}

            {/* Batch Defaults */}
            {csvRows.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-slate-200 bg-white">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Default Status for Imported Accounts
                  </label>
                  <select
                    value={defaultStatus}
                    onChange={(e) => setDefaultStatus(e.target.value as CustomerRecord['status'])}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px]"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Assign Owner
                  </label>
                  <select
                    value={defaultOwnerId}
                    onChange={(e) => setDefaultOwnerId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px]"
                  >
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.roleLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Parsed Rows */}
            {csvRows.map((row) => {
              const dup = duplicateLookup[row.id];
              return (
                <div
                  key={row.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    row.error
                      ? 'border-rose-200 bg-rose-50/40'
                      : row.selected
                        ? 'border-accent-border bg-accent-soft/20'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[220px]">
                      <input
                        type="checkbox"
                        disabled={Boolean(row.error)}
                        checked={row.selected}
                        onChange={(e) => updateRow(row.id, { selected: e.target.checked })}
                        className="mt-1 rounded border-slate-300 text-accent"
                      />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {row.businessName || <span className="text-rose-600 italic">Missing Business Name</span>}
                        </p>
                        <p className="text-slate-600 mt-0.5">
                          {row.contactPerson || '—'}
                          {row.city ? ` • ${row.city}` : ''}
                          {row.state ? `, ${row.state}` : ''}
                        </p>
                        <p className="text-[13px] text-slate-600 font-mono mt-0.5">
                          {row.phone || '—'}
                          {row.email ? ` • ${row.email}` : ''}
                        </p>
                      </div>
                    </label>

                    <select
                      disabled={Boolean(row.error)}
                      value={row.category}
                      onChange={(e) =>
                        updateRow(row.id, { category: e.target.value as CustomerCategory })
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
                    >
                      {VALID_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  {row.error && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-1.5 text-[12.5px]">
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Invalid row: {row.error}</span>
                    </div>
                  )}

                  {!row.error && dup && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-1.5 text-[12.5px]">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        Possible duplicate of existing account <strong>{dup}</strong> (unchecked by default).
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-fg flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-900">Mobile Device Address Book Sync</span>
                <StatusPill tone="info" hideIcon>Mobile app feature</StatusPill>
              </div>
            </div>
            {mobileRows.map((row) => {
              const dup = duplicateLookup[row.id];
              return (
                <div
                  key={row.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    row.selected ? 'border-accent-border bg-accent-soft/20' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[220px]">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateRow(row.id, { selected: e.target.checked })}
                        className="mt-1 rounded border-slate-300 text-accent"
                      />
                      <div>
                        <p className="font-semibold text-slate-900">{row.businessName}</p>
                        <p className="text-slate-600 mt-0.5">
                          {row.contactPerson} • {row.city}
                        </p>
                        <p className="text-[13px] text-slate-600 font-mono mt-0.5">
                          {row.phone} • {row.email}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-2">
                      <select
                        value={row.category}
                        onChange={(e) =>
                          updateRow(row.id, { category: e.target.value as CustomerCategory })
                        }
                        className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800"
                      >
                        {VALID_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {dup && (
                    <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-1.5 text-[12.5px]">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        Possible duplicate of existing account <strong>{dup}</strong> (unchecked by default).
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
