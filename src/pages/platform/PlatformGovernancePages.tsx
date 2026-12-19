import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Plus, Save, Search, UserCog } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { PlatformAdminUser } from '@/types/erp';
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

export const PlatformAdminsPage: React.FC = () => {
  const navigate = useNavigate();
  const admins = useAppStore((s) => s.platformAdmins);
  const addPlatformAdmin = useAppStore((s) => s.addPlatformAdmin);
  const togglePlatformAdminStatus = useAppStore((s) => s.togglePlatformAdminStatus);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PlatformAdminUser['role']>('Platform Operations');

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
              {admins.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{a.name}</p>
                    <p className="text-[13px] text-slate-600">{a.email}</p>
                  </td>
                  <td className="py-3 px-4"><StatusPill tone="accent" hideIcon>{a.role}</StatusPill></td>
                  <td className="py-3 px-4 text-slate-600">{a.lastLogin}</td>
                  <td className="py-3 px-4">
                    <StatusPill tone={a.status === 'Active' ? 'success' : 'danger'}>{a.status}</StatusPill>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Button variant="outline" size="sm" onClick={() => togglePlatformAdminStatus(a.id)}>
                      {a.status === 'Active' ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onDiscard={() => {
          setName('');
          setEmail('');
          setRole('Platform Operations');
        }}
        title="Add Platform Operator"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !email.trim()) return;
            addPlatformAdmin({ name: name.trim(), email: email.trim(), role, status: 'Active' });
            setDrawerOpen(false);
            setName('');
            setEmail('');
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
            <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Resonira Email *</label>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Platform Role</label>
            <select value={role} onChange={(e) => setRole(e.target.value as PlatformAdminUser['role'])} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
              <option value="Platform Operations">Platform Operations</option>
              <option value="Billing Operator">Billing Operator</option>
              <option value="Platform Super Admin">Platform Super Admin</option>
            </select>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Add Operator</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};

export const PlatformSupportAccessPage: React.FC = () => {
  const navigate = useNavigate();
  const requests = useAppStore((s) => s.platformSupportRequests);
  const companies = useAppStore((s) => s.platformCompanies);
  const createSupportAccessRequest = useAppStore((s) => s.createSupportAccessRequest);
  const updateSupportAccessStatus = useAppStore((s) => s.updateSupportAccessStatus);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tenantName, setTenantName] = useState(companies[0]?.name ?? 'Company Alpha');
  const [reason, setReason] = useState('');
  const [approver, setApprover] = useState('Tenant Company Super Admin');
  const [durationMinutes, setDurationMinutes] = useState(45);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Resonira Platform Console', to: '/platform/dashboard' }, { label: 'Support Access' }]}
        title="Audited Support Access Requests"
        description="Time-boxed, reason-documented, tenant-approved support diagnostic sessions."
        onNavigate={(to) => navigate(to)}
        actions={
          <Button size="sm" onClick={() => setDrawerOpen(true)}>
            <KeyRound className="w-3.5 h-3.5" /> New Support Access Request
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {requests.map((req) => (
          <Card key={req.id}>
            <CardHeader>
              <div>
                <CardTitle>{req.tenantName}</CardTitle>
                <CardDescription>Requested by {req.requestedBy}</CardDescription>
              </div>
              <StatusPill tone={req.status === 'Active' ? 'success' : req.status === 'Pending Approval' ? 'warning' : 'neutral'}>
                {req.status}
              </StatusPill>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="text-slate-700">{req.reason}</p>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] text-slate-600">
                <p>Approver: <strong>{req.approver}</strong></p>
                <p>Time Limit: <strong>{req.durationMinutes} minutes</strong> • {req.expiresAt}</p>
              </div>
              <div className="flex items-center justify-end gap-2">
                {req.status === 'Pending Approval' && (
                  <Button size="sm" onClick={() => updateSupportAccessStatus(req.id, 'Active')}>
                    Simulate Tenant Grant
                  </Button>
                )}
                {req.status === 'Active' && (
                  <Button size="sm" variant="outline" onClick={() => updateSupportAccessStatus(req.id, 'Expired')}>
                    Revoke / Close Session
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onDiscard={() => {
          setReason('');
          setApprover('Aarav Menon');
          setDurationMinutes(45);
        }}
        title="Request Audited Support Access"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            createSupportAccessRequest({
              tenantName,
              requestedBy: 'Aarav Menon (Platform Support)',
              reason: reason.trim(),
              approver,
              durationMinutes: Number(durationMinutes),
            });
            setDrawerOpen(false);
            setReason('');
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Tenant</label>
            <select value={tenantName} onChange={(e) => setTenantName(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
              {companies.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Mandatory Diagnostic Reason *</label>
            <textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Describe ticket ID and specific diagnostic scope..." className="w-full p-2.5 rounded-lg border border-slate-200" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Approver</label>
              <input type="text" value={approver} onChange={(e) => setApprover(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Time Limit (Mins)</label>
              <input type="number" min={15} max={120} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums" />
            </div>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Submit Support Request</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};

export const PlatformAuditLogPage: React.FC = () => {
  const navigate = useNavigate();
  const auditLog = useAppStore((s) => s.platformAuditLog);
  const [search, setSearch] = useState('');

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
              {filtered.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{a.timestamp}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{a.actor}</td>
                  <td className="py-3 px-4"><StatusPill tone="neutral" hideIcon>{a.category}</StatusPill></td>
                  <td className="py-3 px-4 font-semibold text-slate-800">{a.targetTenant}</td>
                  <td className="py-3 px-4 text-slate-600">{a.action}</td>
                  <td className="py-3 px-4">
                    <StatusPill tone={a.outcome === 'Flagged' ? 'warning' : 'success'}>{a.outcome}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PlatformSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const settings = useAppStore((s) => s.platformSettings);
  const updatePlatformSettings = useAppStore((s) => s.updatePlatformSettings);
  const [draft, setDraft] = useState(settings);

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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updatePlatformSettings(draft);
            }}
            className="space-y-4 text-sm"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Trial Length (Days)</label>
                <input
                  type="number"
                  value={draft.defaultTrialDays}
                  onChange={(e) => setDraft({ ...draft, defaultTrialDays: Number(e.target.value) })}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Max Support Session (Minutes)</label>
                <input
                  type="number"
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
              <Button type="submit"><Save className="w-3.5 h-3.5" /> Save Platform Settings</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};
