import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { RoleCategory, TenantId } from '@/types/erp';
import { ResoniraLogoMark, TenantLogoMark, cn } from '@/components/branding/Logos';
import { Button, Modal, ModalCancelButton, StatusPill } from '@/components/ui/primitives';

const DEMO_TENANT_ROLES: Array<{
  role: RoleCategory;
  label: string;
  subtitle: string;
  specificMatch?: string;
}> = [
  { role: 'company_super_admin', label: 'Company Super Admin', subtitle: 'Full tenant owner control' },
  { role: 'company_admin', label: 'Company Admin', subtitle: 'Delegated operational admin', specificMatch: 'Company Admin' },
  { role: 'company_admin', label: 'Company Admin (No Sales/Finance)', subtitle: 'People & CRM only • no sales/finance', specificMatch: 'Company Admin (No Sales/Finance)' },
  { role: 'sales_manager', label: 'Sales Manager', subtitle: 'Direct reports pipeline & approvals' },
  { role: 'field_sales_executive', label: 'Sales Executive', subtitle: 'Own targets, CRM & quotes' },
  { role: 'inventory_manager', label: 'Inventory Manager', subtitle: 'Stock, transfers & alerts' },
  { role: 'billing_staff', label: 'Billing Staff', subtitle: 'Store POS, invoices & closing' },
];

export const LoginPage: React.FC = () => {
  const tenants = useAppStore((s) => s.tenants);
  const tenantEmployees = useAppStore((s) => s.tenantEmployees);
  const tenantList = Object.values(tenants);
  const loginAsDemoRole = useAppStore((s) => s.loginAsDemoRole);
  const loginWithCredentials = useAppStore((s) => s.loginWithCredentials);
  const addToast = useAppStore((s) => s.addToast);
  const navigate = useNavigate();

  const [selectedDemoTenant, setSelectedDemoTenant] = useState<TenantId>(tenantList[0]?.id ?? 'alpha');
  const [workspaceCode, setWorkspaceCode] = useState(tenantList[0]?.code ?? 'ALPHA-ENT');
  const [identifier, setIdentifier] = useState(tenantEmployees[tenantList[0]?.id ?? 'alpha']?.[0]?.username ?? 'rohan.k');
  const [password, setPassword] = useState('demo-password');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  const handleSelectTenantForForm = (tid: TenantId) => {
    setSelectedDemoTenant(tid);
    const t = tenantList.find((x) => x.id === tid);
    if (t) setWorkspaceCode(t.code);
    const defaultUser = (tenantEmployees[tid] ?? [])[0];
    if (defaultUser) setIdentifier(defaultUser.username);
    setErrorMsg(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = loginWithCredentials({
      tenantCodeOrId: workspaceCode,
      identifier,
      password,
    });
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Authentication failed.');
      return;
    }
    const env = useAppStore.getState().environment;
    navigate(env === 'platform' ? '/platform/dashboard' : '/dashboard');
  };

  const handleOneClickDemo = (role: RoleCategory, specificUserId?: string) => {
    loginAsDemoRole(
      role,
      role === 'platform_super_admin' ? undefined : selectedDemoTenant,
      specificUserId
    );
    navigate(role === 'platform_super_admin' ? '/platform/dashboard' : '/dashboard');
  };

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col">
      {/* Top Product Header */}
      <header className="px-6 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ResoniraLogoMark size={34} />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold text-slate-900 tracking-tight">Resonira ERP</span>
              <StatusPill tone="accent" hideIcon>
                SaaS Prototype • Phase 1
              </StatusPill>
            </div>
            <p className="text-[13px] text-slate-600">
              Multi-Tenant White-Label Enterprise Resource Platform by Resonira Technologies
            </p>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[13.5px] font-medium text-slate-600">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Strict Tenant Isolation & Role-Scoped Access</span>
        </div>
      </header>

      {/* Main Auth Grid */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Standard Login Card */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/90 shadow-card p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="mb-6">
                <h1 className="text-[24px] font-bold text-slate-900 tracking-tight leading-tight">
                  Sign in to your workspace
                </h1>
                <p className="text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
                  Enter your company workspace code and account credentials, or use the Demo Access Panel.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="workspace-code"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Company / Workspace Code
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="workspace-code"
                      type="text"
                      value={workspaceCode}
                      onChange={(e) => setWorkspaceCode(e.target.value)}
                      placeholder="e.g. ALPHA-ENT, BETA-RET, GAMMA-GRP, or PLATFORM"
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Username, Email, or Employee ID
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. rohan.k or ALPHA-001"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full h-10 pl-9 pr-10 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => setForgotOpen(true)}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                  >
                    Forgot password?
                  </button>
                </div>

                <Button type="submit" size="lg" className="w-full bg-indigo-600 hover:bg-indigo-700">
                  Sign in
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </form>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 text-[13px] text-slate-600 flex items-center justify-between">
              <span>Frontend Interactive Prototype</span>
              <span>No external backend required</span>
            </div>
          </section>

          {/* Right: Clearly Labelled Demo Access Panel */}
          <section className="lg:col-span-7 bg-navy-900 text-slate-100 rounded-2xl border border-slate-800 shadow-elevated p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 mb-2">
                    <Sparkles className="w-3.5 h-3.5" /> Demo Access Panel
                  </span>
                  <h2 className="text-[18px] font-bold text-white tracking-tight">
                    One-Click Persona & Tenant Launcher
                  </h2>
                  <p className="text-[13.5px] text-slate-300 mt-0.5">
                    Inspect isolated environments, white-label theming, and role-scoped permissions instantly.
                  </p>
                </div>
              </div>

              {/* Platform Environment Card */}
              <div className="mb-5 p-3.5 rounded-xl bg-white/[0.06] border border-white/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ResoniraLogoMark size={36} />
                    <div>
                      <p className="text-sm font-semibold text-white">
                        Resonira Platform Console (SaaS Owner)
                      </p>
                      <p className="text-[12.5px] text-slate-300">
                        Separate layout & navigation • Tenant business records isolated by default
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleOneClickDemo('platform_super_admin')}
                    className="bg-indigo-500 hover:bg-indigo-400 text-white shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Platform Super Admin
                  </Button>
                </div>
              </div>

              {/* Tenant Picker */}
              <div className="mb-4">
                <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  1. Pick Demo Company Workspace
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {tenantList.map((t) => {
                    const active = selectedDemoTenant === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectTenantForForm(t.id)}
                        className={cn(
                          'p-3 rounded-xl border text-left transition-all flex items-center gap-2.5',
                          active
                            ? 'bg-white/15 border-white/40 ring-1 ring-white/30'
                            : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                        )}
                      >
                        <TenantLogoMark tenant={t} size={28} />
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-white truncate">{t.name}</p>
                          <p className="text-xs text-slate-300 truncate">
                            {t.code} • {t.currency}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tenant Role Buttons */}
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-300 mb-2">
                  2. Launch Role in{' '}
                  <span className="text-white">
                    {tenantList.find((t) => t.id === selectedDemoTenant)?.name}
                  </span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {DEMO_TENANT_ROLES.map((item) => {
                    const empList = tenantEmployees[selectedDemoTenant] ?? [];
                    const demoUser = item.specificMatch
                      ? empList.find((u) => u.roleLabel === item.specificMatch)
                      : empList.find((u) => u.roleCategory === item.role);
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => handleOneClickDemo(item.role, demoUser?.id)}
                        className="group p-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 hover:border-white/25 text-left transition-all flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                            <p className="text-[13.5px] font-semibold text-white truncate">
                              {item.label}
                            </p>
                          </div>
                          <p className="text-xs text-slate-300 truncate mt-0.5">
                            {demoUser ? `${demoUser.name} • ` : ''}
                            {item.subtitle}
                          </p>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-slate-300">
              <span>Authority: Platform Super Admin → Company Super Admin → Company Admin → Staff</span>
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> 3 Isolated Tenants Ready
              </span>
            </div>
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="py-3 px-6 text-center text-xs text-slate-500 border-t border-slate-200/80 bg-white">
        Resonira ERP • Developed by Resonira Technologies
      </footer>

      {/* Forgot Password Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => {
          setForgotOpen(false);
          setResetEmail('');
        }}
        title="Reset workspace password"
        subtitle="In production, password recovery links are dispatched per-tenant by your Company Super Admin or verified corporate email."
        size="confirm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const submittedEmail = resetEmail;
            setForgotOpen(false);
            setResetEmail('');
            addToast({
              title: 'Password reset simulated',
              description: submittedEmail
                ? `Recovery instructions queued for ${submittedEmail}.`
                : 'Contact your Company Super Admin or use the Demo Access Panel.',
              tone: 'info',
            });
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">
              Work Email or Employee ID
            </label>
            <input
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <ModalCancelButton size="sm" />
            <Button type="submit" size="sm" className="bg-indigo-600 hover:bg-indigo-700">
              Send reset request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
