import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, CreditCard, HardDrive, Lock, Users } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { TenantConfig } from '@/types/erp';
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
} from '@/components/ui/primitives';

export const SubscriptionPage: React.FC = () => {
  const navigate = useNavigate();
  const requestSubscriptionChange = useAppStore((s) => s.requestSubscriptionChange);
  const employees = useAppStore((s) => s.tenantEmployees[s.activeTenantId] ?? []);
  const { tenant, can } = usePermissions();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState<TenantConfig['plan']>('Enterprise');
  const [note, setNote] = useState('');

  if (!tenant) return null;

  if (!can('subscription', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Subscription' }]} title="Subscription" badge={<StatusPill tone="locked">Reserved</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Subscription Restricted" description="Only the Company Super Admin can view subscription and seat allocations." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const seatsPct = Math.min(100, Math.round((employees.length / tenant.seatsLimit) * 100));
  const storagePct = Math.min(100, Math.round((tenant.storageUsedGb / tenant.storageLimitGb) * 100));

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    requestSubscriptionChange(requestedPlan, note);
    setDrawerOpen(false);
    setNote('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Administration' }, { label: 'Subscription' }]}
        title="Workspace Subscription & Entitlements"
        description={`Plan status, seat utilization, enabled modules, and renewal details for ${tenant.name} (placeholder billing data).`}
        badge={
          <StatusPill tone={tenant.subscriptionStatus === 'Active' ? 'success' : 'warning'}>
            {tenant.subscriptionStatus}
          </StatusPill>
        }
        onNavigate={(to) => navigate(to)}
        actions={
          <Button size="sm" onClick={() => setDrawerOpen(true)}>
            <ArrowUpRight className="w-3.5 h-3.5" /> Request Plan Change / Support
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Active Plan"
          value={tenant.plan}
          delta={tenant.subscriptionStatus}
          deltaTone={tenant.subscriptionStatus === 'Active' ? 'positive' : 'warning'}
          subtitle={`Renews: ${tenant.renewalDate}`}
          icon={<CreditCard className="w-4 h-4" />}
        />
        <StatCard
          label="Seat Allocation"
          value={`${employees.length} / ${tenant.seatsLimit}`}
          delta={`${seatsPct}% Used`}
          deltaTone="neutral"
          subtitle="Active user accounts"
          icon={<Users className="w-4 h-4" />}
        />
        <StatCard
          label="Workspace Storage"
          value={`${tenant.storageUsedGb} GB`}
          delta={`${storagePct}% of ${tenant.storageLimitGb} GB`}
          deltaTone="neutral"
          subtitle="Documents, attachments & logs"
          icon={<HardDrive className="w-4 h-4" />}
        />
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Enabled ERP Modules ({tenant.enabledModules.length})</CardTitle>
            <CardDescription>Modules provisioned under your current Resonira ERP subscription</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 text-xs">
          {tenant.enabledModules.map((mod) => (
            <div key={mod} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-medium text-slate-800 capitalize truncate">
                {mod.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onDiscard={() => {
          setNote('');
          setRequestedPlan('Enterprise');
        }}
        title="Request Subscription Change or Support"
        subtitle="Submits a placeholder request to Resonira Platform Operations"
      >
        <form onSubmit={handleRequestSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Plan Tier</label>
            <select
              value={requestedPlan}
              onChange={(e) => setRequestedPlan(e.target.value as TenantConfig['plan'])}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Growth">Growth (50 seats)</option>
              <option value="Scale">Scale (100 seats)</option>
              <option value="Enterprise">Enterprise (250 seats)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Notes for Resonira Support</label>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Seat expansion, branch additions, or billing inquiry..."
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit">Submit Request</Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
