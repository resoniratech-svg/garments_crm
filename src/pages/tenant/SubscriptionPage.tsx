import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  HardDrive,
  KeyRound,
  Lock,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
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

interface BackendSubscriptionResponse {
  subscription: {
    id: string;
    planName: string;
    billingCycle: string;
    subscriptionPrice: number;
    currency: string;
    seatsLimit: number;
    seatsUsed: number;
    storageLimitGb: number;
    storageUsedGb: number;
    enabledModules: string[];
    renewalDate: string | null;
    status: string;
  };
  changeRequests: Array<{
    id: string;
    currentPlanName: string;
    requestedPlanName: string;
    notes: string | null;
    status: string;
    requestedByName: string;
    createdAt: string;
  }>;
}

interface TenantSupportAccessItem {
  id: string;
  requestedBy: string;
  requestedByEmail: string;
  reason: string;
  durationMinutes: number;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'REJECTED';
  grantedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

const formatDate = (val?: string | null) => {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? val
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export const SubscriptionPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();
  const canView = can('subscription', 'view');

  const [subData, setSubData] = useState<BackendSubscriptionResponse | null>(null);
  const [supportRequests, setSupportRequests] = useState<TenantSupportAccessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [requestedPlan, setRequestedPlan] = useState<TenantConfig['plan']>('Enterprise');
  const [note, setNote] = useState('');

  const loadSubscriptionData = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [subRes, supRes] = await Promise.all([
        apiRequest<BackendSubscriptionResponse>('/subscription'),
        apiRequest<TenantSupportAccessItem[]>('/support-access/requests').catch(() => []),
      ]);
      setSubData(subRes);
      setSupportRequests(supRes ?? []);
    } catch (err) {
      addToast({
        title: 'Failed to load subscription',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canView, addToast]);

  useEffect(() => {
    loadSubscriptionData();
  }, [loadSubscriptionData]);

  if (!tenant) return null;

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Subscription' }]} title="Subscription" badge={<StatusPill tone="locked">Reserved</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Subscription Restricted" description="Only the Company Super Admin can view subscription and seat allocations." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const sub = subData?.subscription;
  const planName = sub?.planName ?? tenant.plan;
  const seatsUsed = sub?.seatsUsed ?? 1;
  const seatsLimit = sub?.seatsLimit ?? tenant.seatsLimit;
  const storageUsedGb = sub?.storageUsedGb ?? tenant.storageUsedGb;
  const storageLimitGb = sub?.storageLimitGb ?? tenant.storageLimitGb;
  const enabledModules = sub?.enabledModules ?? tenant.enabledModules;
  const renewalDate = formatDate(sub?.renewalDate ?? tenant.renewalDate);
  const subStatusLabel =
    sub?.status === 'EXPIRING_SOON'
      ? 'Expiring Soon'
      : sub?.status === 'TRIAL'
      ? 'Trial'
      : tenant.subscriptionStatus;

  const seatsPct = Math.min(100, Math.round((seatsUsed / Math.max(1, seatsLimit)) * 100));
  const storagePct = Math.min(100, Math.round((storageUsedGb / Math.max(1, storageLimitGb)) * 100));

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/subscription/change-requests', {
        method: 'POST',
        body: { requestedPlanName: requestedPlan, notes: note.trim() || null },
      });
      addToast({
        title: 'Plan change request submitted',
        description: `Requested upgrade/change to ${requestedPlan}.`,
        tone: 'success',
      });
      setDrawerOpen(false);
      setNote('');
      await loadSubscriptionData();
    } catch (err) {
      addToast({
        title: 'Failed to submit plan change request',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewSupport = async (
    requestId: string,
    decision: 'APPROVE' | 'REJECT' | 'REVOKE'
  ) => {
    setReviewingId(requestId);
    try {
      await apiRequest(`/support-access/requests/${requestId}/review`, {
        method: 'POST',
        body: { decision },
      });
      addToast({
        title:
          decision === 'APPROVE'
            ? 'Support access granted'
            : decision === 'REJECT'
            ? 'Support access request rejected'
            : 'Support session revoked',
        tone: decision === 'APPROVE' ? 'success' : 'warning',
      });
      await loadSubscriptionData();
    } catch (err) {
      addToast({
        title: 'Failed to update support access',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Administration' }, { label: 'Subscription' }]}
        title="Workspace Subscription & Entitlements"
        description={`Plan status, seat utilization, enabled modules, and support access controls for ${tenant.name}.`}
        badge={
          <StatusPill tone={subStatusLabel === 'Active' ? 'success' : 'warning'}>
            {subStatusLabel}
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
          value={loading ? '—' : planName}
          delta={subStatusLabel}
          deltaTone={subStatusLabel === 'Active' ? 'positive' : 'warning'}
          subtitle={`Renews: ${renewalDate}`}
          icon={<CreditCard className="w-4 h-4" />}
        />
        <StatCard
          label="Seat Allocation"
          value={loading ? '—' : `${seatsUsed} / ${seatsLimit}`}
          delta={`${seatsPct}% Used`}
          deltaTone="neutral"
          subtitle="Active user accounts"
          icon={<Users className="w-4 h-4" />}
        />
        <StatCard
          label="Workspace Storage"
          value={loading ? '—' : `${storageUsedGb} GB`}
          delta={`${storagePct}% of ${storageLimitGb} GB`}
          deltaTone="neutral"
          subtitle="Documents, attachments & logs"
          icon={<HardDrive className="w-4 h-4" />}
        />
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Enabled ERP Modules ({enabledModules.length})</CardTitle>
            <CardDescription>Modules provisioned under your current Resonira ERP subscription</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 text-xs">
          {enabledModules.map((mod) => (
            <div key={mod} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-medium text-slate-800 capitalize truncate">
                {mod.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      {subData?.changeRequests && subData.changeRequests.length > 0 && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Plan Change Requests</CardTitle>
              <CardDescription>Submitted subscription tier upgrades & billing inquiries</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {subData.changeRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {req.currentPlanName} → {req.requestedPlanName}
                  </p>
                  {req.notes && <p className="text-slate-600 mt-0.5">{req.notes}</p>}
                  <p className="text-slate-500 mt-0.5">
                    Requested by {req.requestedByName} • {formatDate(req.createdAt)}
                  </p>
                </div>
                <StatusPill
                  tone={
                    req.status === 'APPROVED'
                      ? 'success'
                      : req.status === 'REJECTED'
                      ? 'danger'
                      : 'warning'
                  }
                >
                  {req.status}
                </StatusPill>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {supportRequests.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent" />
              <div>
                <CardTitle>Resonira Platform Support Access Requests</CardTitle>
                <CardDescription>Approve or revoke time-boxed diagnostic access to your tenant workspace</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {supportRequests.map((req) => (
              <div
                key={req.id}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-900">{req.requestedBy}</span>
                    <span className="text-slate-500">({req.requestedByEmail})</span>
                    <StatusPill
                      tone={
                        req.status === 'ACTIVE'
                          ? 'success'
                          : req.status === 'PENDING_APPROVAL'
                          ? 'warning'
                          : 'neutral'
                      }
                    >
                      {req.status.replace(/_/g, ' ')}
                    </StatusPill>
                  </div>
                  <p className="text-slate-700">{req.reason}</p>
                  <p className="text-slate-500">
                    Duration: {req.durationMinutes} min • Requested {formatDate(req.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'PENDING_APPROVAL' && (
                    <>
                      <Button
                        size="sm"
                        disabled={reviewingId === req.id}
                        onClick={() => handleReviewSupport(req.id, 'APPROVE')}
                      >
                        Approve Access
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reviewingId === req.id}
                        onClick={() => handleReviewSupport(req.id, 'REJECT')}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  {req.status === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reviewingId === req.id}
                      onClick={() => handleReviewSupport(req.id, 'REVOKE')}
                    >
                      Revoke Session
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => !submitting && setDrawerOpen(false)}
        onDiscard={() => {
          setNote('');
          setRequestedPlan('Enterprise');
        }}
        title="Request Subscription Change or Support"
        subtitle="Submits a request to Resonira Platform Operations"
      >
        <form onSubmit={handleRequestSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Plan Tier</label>
            <select
              value={requestedPlan}
              onChange={(e) => setRequestedPlan(e.target.value as TenantConfig['plan'])}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Starter">Starter (15 seats)</option>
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
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Request'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>
    </div>
  );
};
