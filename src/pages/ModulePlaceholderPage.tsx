import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Layers, Lock, ShieldCheck } from 'lucide-react';
import { NavItemConfig } from '@/config/navigation';
import { usePermissions } from '@/hooks/usePermissions';
import { useAppStore } from '@/store/useAppStore';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const ModulePlaceholderPage: React.FC<{ item: NavItemConfig }> = ({ item }) => {
  const navigate = useNavigate();
  const environment = useAppStore((s) => s.environment);
  const addToast = useAppStore((s) => s.addToast);
  const { user, tenant, can, scopeOf } = usePermissions();

  const Icon = item.icon;
  const hasAccess = can(item.id, 'view');
  const grantedActions = user?.permissions.modules[item.id]?.actions ?? [];
  const scope = scopeOf(item.id);

  const homePath = environment === 'platform' ? '/platform/dashboard' : '/dashboard';

  if (!hasAccess) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[
            { label: environment === 'platform' ? 'Resonira Platform Console' : tenant?.name ?? 'Workspace' },
            { label: item.label },
          ]}
          title="Access Restricted"
          description="Your current role and authority scope do not permit viewing this module."
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title={`"${item.label}" is locked for ${user?.roleLabel}`}
              description="Permissions are enforced centrally across navigation, routes, dashboards, search, and exports. Ask your Company Super Admin or authorized Company Admin if you require access."
              action={
                <Button size="sm" onClick={() => navigate(homePath)}>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Return to Authorized Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: environment === 'platform' ? 'Resonira Platform Console' : tenant?.name ?? 'Workspace', to: homePath },
          { label: item.label },
        ]}
        title={item.label}
        description={item.description}
        badge={<StatusPill tone="accent">Scheduled in Phase {item.phase}</StatusPill>}
        onNavigate={(to) => navigate(to)}
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate(homePath)}>
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-fg border border-accent-border flex items-center justify-center">
                <Icon className="w-4 h-4" />
              </div>
              <div>
                <CardTitle>{item.label} Workspace</CardTitle>
                <CardDescription>
                  Phase 1 foundation verified — route, theme, and permission guard are active.
                </CardDescription>
              </div>
            </div>
            <StatusPill tone="info" hideIcon>
              Phase {item.phase} Target
            </StatusPill>
          </CardHeader>
          <CardContent className="space-y-4">
            <EmptyState
              icon={<Layers className="w-6 h-6 text-accent" />}
              title={`${item.label} builds in Phase ${item.phase}`}
              description={`Per the incremental build plan, Phase 1 establishes the multi-tenant SaaS foundation, login, theming, and role-based dashboards. Full screens, forms, filters, and connected workflows for ${item.label} will be added in Phase ${item.phase}.`}
              action={
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      addToast({
                        title: `${item.label} scheduled for Phase ${item.phase}`,
                        description: 'Your role permissions and tenant isolation are already wired for this route.',
                        tone: 'info',
                      })
                    }
                  >
                    Inspect Phase {item.phase} Readiness
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => navigate(homePath)}>
                    Go to Dashboard
                  </Button>
                </div>
              }
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <div>
              <CardTitle>Effective Route Authority</CardTitle>
              <CardDescription>Evaluated by centralized permission engine</CardDescription>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-slate-500">Active Persona</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {user?.name} ({user?.roleLabel})
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-slate-500">Authorized Data Scope</p>
              <p className="font-semibold text-slate-900 mt-0.5 capitalize">{scope ?? 'company'}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <p className="text-slate-500 mb-1.5">Permitted Actions</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(user?.roleCategory === 'company_super_admin' ||
                user?.roleCategory === 'platform_super_admin'
                  ? ['manage']
                  : grantedActions
                ).map((act) => (
                  <StatusPill key={act} tone="success" hideIcon>
                    {act}
                  </StatusPill>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
