import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Plus, Save, Search, UserCog } from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

interface BackendPlatformAdmin {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: 'PLATFORM_SUPER_ADMIN' | 'PLATFORM_OPERATIONS' | 'BILLING_OPERATOR';
  roleLabel: string;
  status: 'ACTIVE' | 'INACTIVE' | 'LOCKED';
  lastLoginAt: string | null;
  createdAt: string;
}

interface BackendSupportRequest {
  id: string;
  tenantId: string;
  tenantName: string;
  workspaceCode: string | null;
  requestedBy: string;
  requestedByEmail: string | null;
  approverName: string | null;
  reason: string;
  durationMinutes: number;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'REJECTED';
  expiresAt: string | null;
  grantedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface BackendAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorEmail: string | null;
  category: string;
  targetTenantId: string | null;
  targetTenant: string;
  action: string;
  entityType: string;
  entityId: string | null;
  outcome: string;
  reason: string | null;
}

interface BackendPlatformSettings {
  defaultTrialDays: number;
  maxSupportMinutes: number;
  defaultRegion: string;
  enforceMfa: boolean;
}

interface BackendCompanyOption {
  id: string;
  name: string;
  code: string;
}

const formatDateTime = (val?: string | null) => {
  if (!val) return 'Never';
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? val
    : d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
};

const formatSupportStatus = (status: BackendSupportRequest['status']) => {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Active', tone: 'success' as const };
    case 'PENDING_APPROVAL':
      return { label: 'Pending Approval', tone: 'warning' as const };
    case 'REVOKED':
      return { label: 'Revoked', tone: 'neutral' as const };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' as const };
    default:
      return { label: 'Expired', tone: 'neutral' as const };
  }
};

export const PlatformAdminsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [admins, setAdmins] = useState<BackendPlatformAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [role, setRole] = useState<BackendPlatformAdmin['role']>('PLATFORM_OPERATIONS');

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<BackendPlatformAdmin[]>('/platform/admins');
      setAdmins(data ?? []);
    } catch (err) {
      addToast({
        title: 'Failed to load platform admins',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  const resetForm = () => {
    setName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setShowPass(false);
    setRole('PLATFORM_OPERATIONS');
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !password) return;
    setSaving(true);
    try {
      await apiRequest('/platform/admins', {
        method: 'POST',
        body: {
          fullName: name.trim(),
          email: email.trim(),
          password,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          role,
        },
      });
      addToast({ title: 'Platform operator created', tone: 'success' });
      setDrawerOpen(false);
      resetForm();
      await loadAdmins();
    } catch (err) {
      addToast({
        title: 'Failed to create operator',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (a: BackendPlatformAdmin) => {
    setBusyId(a.id);
    try {
      const nextStatus = a.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await apiRequest(`/platform/admins/${a.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      addToast({
        title: `${a.fullName} ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}`,
        tone: 'success',
      });
      await loadAdmins();
    } catch (err) {
      addToast({
        title: 'Failed to update operator status',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Platform Admins' }]}
        title="Platform Administrators"
        description="Internal Resonira Technologies operators managing tenants, plans, and platform security."
        onNavigate={(to) => navigate(to)}
        actions={
          <Button size="sm" onClick={() => setDrawerOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> Add Platform Admin
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Operator</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Loading platform administrators...
                  </td>
                </tr>
              ) : (
                admins.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{a.fullName}</p>
                      <p className="text-[13px] text-slate-600">
                        {a.email}
                        {a.phone ? ` • ${a.phone}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4"><StatusPill tone="accent" hideIcon>{a.roleLabel}</StatusPill></td>
                    <td className="py-3 px-4 text-slate-600">{formatDateTime(a.lastLoginAt)}</td>
                    <td className="py-3 px-4">
                      <StatusPill tone={a.status === 'ACTIVE' ? 'success' : 'danger'}>
                        {a.status === 'ACTIVE' ? 'Active' : a.status === 'LOCKED' ? 'Locked' : 'Inactive'}
                      </StatusPill>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => handleToggleStatus(a)}
                      >
                        {a.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={drawerOpen}
        onClose={() => !saving && setDrawerOpen(false)}
        onDiscard={resetForm}
        title="Add Platform Operator"
      >
        <form onSubmit={handleCreateAdmin} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
            <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Resonira Email *</label>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mobile Number (10 digits)</label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="Optional 10-digit mobile"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Password *</label>
            <div className="relative">
              <input
                required
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="8+ chars, upper, lower, number, symbol"
                className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Platform Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as BackendPlatformAdmin['role'])}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="PLATFORM_OPERATIONS">Platform Operations</option>
              <option value="BILLING_OPERATOR">Billing Operator</option>
              <option value="PLATFORM_SUPER_ADMIN">Platform Super Admin</option>
            </select>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={saving}>
              {saving ? 'Adding...' : 'Add Operator'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};

export const PlatformSupportAccessPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [requests, setRequests] = useState<BackendSupportRequest[]>([]);
  const [companies, setCompanies] = useState<BackendCompanyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState('');
  const [reason, setReason] = useState('');
  const [approverName, setApproverName] = useState('Tenant Company Super Admin');
  const [durationMinutes, setDurationMinutes] = useState(45);

  const loadSupportData = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, compRes] = await Promise.all([
        apiRequest<{ items: BackendSupportRequest[] }>('/platform/support-access?pageSize=50'),
        apiRequest<{ items: BackendCompanyOption[] }>('/platform/companies?pageSize=100'),
      ]);
      const nextCompanies = compRes.items ?? [];
      setRequests(reqRes.items ?? []);
      setCompanies(nextCompanies);
      setTenantId((prev) => prev || nextCompanies[0]?.id || '');
    } catch (err) {
      addToast({
        title: 'Failed to load support access requests',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadSupportData();
  }, [loadSupportData]);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId || !reason.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest('/platform/support-access', {
        method: 'POST',
        body: {
          tenantId,
          reason: reason.trim(),
          approverName: approverName.trim() || null,
          durationMinutes: Number(durationMinutes),
        },
      });
      addToast({ title: 'Support access request submitted', tone: 'success' });
      setDrawerOpen(false);
      setReason('');
      await loadSupportData();
    } catch (err) {
      addToast({
        title: 'Failed to submit request',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGrant = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await apiRequest(`/platform/support-access/${requestId}/grant`, { method: 'POST' });
      addToast({ title: 'Support access granted', tone: 'success' });
      await loadSupportData();
    } catch (err) {
      addToast({
        title: 'Failed to grant support access',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await apiRequest(`/platform/support-access/${requestId}/revoke`, { method: 'POST' });
      addToast({ title: 'Support access session closed', tone: 'warning' });
      await loadSupportData();
    } catch (err) {
      addToast({
        title: 'Failed to revoke support access',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Support Access' }]}
        title="Audited Support Access Requests"
        description="Time-boxed, reason-documented, tenant-approved support diagnostic sessions."
        onNavigate={(to) => navigate(to)}
        actions={
          <Button size="sm" onClick={() => setDrawerOpen(true)} disabled={companies.length === 0}>
            <KeyRound className="w-3.5 h-3.5" /> New Support Access Request
          </Button>
        }
      />

      {loading ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading support access queue...
          </CardContent>
        </Card>
      ) : requests.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            No support access requests recorded yet.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {requests.map((req) => {
            const st = formatSupportStatus(req.status);
            return (
              <Card key={req.id}>
                <CardHeader>
                  <div>
                    <CardTitle>{req.tenantName}</CardTitle>
                    <CardDescription>Requested by {req.requestedBy}</CardDescription>
                  </div>
                  <StatusPill tone={st.tone}>{st.label}</StatusPill>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-slate-700">{req.reason}</p>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] text-slate-600">
                    <p>Approver: <strong>{req.approverName ?? 'Tenant Company Super Admin'}</strong></p>
                    <p>
                      Time Limit: <strong>{req.durationMinutes} minutes</strong> •{' '}
                      {req.expiresAt ? `Expires ${formatDateTime(req.expiresAt)}` : 'Awaiting approval'}
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    {req.status === 'PENDING_APPROVAL' && (
                      <Button
                        size="sm"
                        disabled={busyId === req.id}
                        onClick={() => handleGrant(req.id)}
                      >
                        Approve & Grant Access
                      </Button>
                    )}
                    {req.status === 'ACTIVE' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === req.id}
                        onClick={() => handleRevoke(req.id)}
                      >
                        Revoke / Close Session
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => !submitting && setDrawerOpen(false)}
        onDiscard={() => {
          setReason('');
          setApproverName('Tenant Company Super Admin');
          setDurationMinutes(45);
        }}
        title="Request Audited Support Access"
      >
        <form onSubmit={handleCreateRequest} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Tenant</label>
            <select
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mandatory Diagnostic Reason *</label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Describe ticket ID and specific diagnostic scope..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Approver</label>
              <input
                type="text"
                value={approverName}
                onChange={(e) => setApproverName(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Time Limit (Mins)</label>
              <input
                type="number"
                min={15}
                max={480}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
              />
            </div>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Support Request'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};

export const PlatformAuditLogPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const [auditLog, setAuditLog] = useState<BackendAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{ items: BackendAuditEntry[] }>(
          '/platform/audit-logs?pageSize=100'
        );
        if (active) setAuditLog(res.items ?? []);
      } catch (err) {
        if (active) {
          addToast({
            title: 'Failed to load audit log',
            description: err instanceof ApiError ? err.message : 'Unexpected server error',
            tone: 'error',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [addToast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLog.filter(
      (a) =>
        !q ||
        `${a.actor} ${a.action} ${a.targetTenant} ${a.category}`.toLowerCase().includes(q)
    );
  }, [auditLog, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Audit Log' }]}
        title="Platform Governance Audit Log"
        description="Read-only record of tenant onboarding, subscription changes, support access, and security actions."
        badge={<StatusPill tone="neutral" hideIcon>{auditLog.length} Entries</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      <Card>
        <CardContent className="p-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, tenant, or action..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
            />
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Target Tenant</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading governance audit log...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No audit entries match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {formatDateTime(a.timestamp)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{a.actor}</td>
                    <td className="py-3 px-4"><StatusPill tone="neutral" hideIcon>{a.category}</StatusPill></td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{a.targetTenant}</td>
                    <td className="py-3 px-4 text-slate-600">{a.action}</td>
                    <td className="py-3 px-4">
                      <StatusPill
                        tone={
                          a.outcome === 'Flagged' || a.outcome === 'Failed'
                            ? 'warning'
                            : a.outcome === 'Approved'
                            ? 'info'
                            : 'success'
                        }
                      >
                        {a.outcome}
                      </StatusPill>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PlatformSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const [draft, setDraft] = useState<BackendPlatformSettings>({
    defaultTrialDays: 14,
    maxSupportMinutes: 60,
    defaultRegion: 'AP-South (Mumbai)',
    enforceMfa: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<BackendPlatformSettings>('/platform/settings');
        if (active && res) setDraft(res);
      } catch (err) {
        if (active) {
          addToast({
            title: 'Failed to load platform settings',
            description: err instanceof ApiError ? err.message : 'Unexpected server error',
            tone: 'error',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [addToast]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await apiRequest<BackendPlatformSettings>('/platform/settings', {
        method: 'PUT',
        body: draft,
      });
      setDraft(updated);
      addToast({ title: 'Platform settings saved', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to save settings',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Platform Settings' }]}
        title="Platform Settings"
        description="Global Resonira ERP defaults for tenant onboarding, trials, and support security."
        onNavigate={(to) => navigate(to)}
      />

      <Card className="max-w-2xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-accent" />
            <CardTitle>SaaS Control Plane Defaults</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-6 text-sm text-slate-500">Loading platform settings...</p>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Default Trial Length (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={draft.defaultTrialDays}
                    onChange={(e) => setDraft({ ...draft, defaultTrialDays: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Max Support Session (Minutes)</label>
                  <input
                    type="number"
                    min={15}
                    max={480}
                    value={draft.maxSupportMinutes}
                    onChange={(e) => setDraft({ ...draft, maxSupportMinutes: Number(e.target.value) })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Default Hosting Region</label>
                  <input
                    type="text"
                    value={draft.defaultRegion}
                    onChange={(e) => setDraft({ ...draft, defaultRegion: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              <label className="p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                <span className="font-medium text-slate-800">Enforce MFA for all Platform Operators</span>
                <input
                  type="checkbox"
                  checked={draft.enforceMfa}
                  onChange={(e) => setDraft({ ...draft, enforceMfa: e.target.checked })}
                  className="rounded border-slate-300 text-accent"
                />
              </label>

              <div className="flex justify-end">
                <Button type="submit" disabled={saving}>
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Platform Settings'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
