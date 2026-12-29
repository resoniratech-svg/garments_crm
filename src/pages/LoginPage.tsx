import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { getDefaultTenantRoute } from '@/config/navigation';
import { ResoniraLogoMark } from '@/components/branding/Logos';
import { Button, Modal, ModalCancelButton } from '@/components/ui/primitives';

export const LoginPage: React.FC = () => {
  const loginWithBackend = useAppStore((s) => s.loginWithBackend);
  const addToast = useAppStore((s) => s.addToast);
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [tenantChoices, setTenantChoices] = useState<
    Array<{ id: string; slug: string; displayName: string }>
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await loginWithBackend({
        identifier,
        password,
        tenantSlug: tenantSlug || undefined,
      });
      if (!res.ok) {
        if (res.requiresTenantSelection && res.tenants && res.tenants.length > 0) {
          setTenantChoices(res.tenants);
          if (!tenantSlug) setTenantSlug(res.tenants[0].slug);
        }
        setErrorMsg(res.error ?? 'Authentication failed.');
        return;
      }
      const state = useAppStore.getState();
      const targetRoute =
        state.environment === 'platform'
          ? '/platform/dashboard'
          : getDefaultTenantRoute(state.currentUser, state.tenants[state.activeTenantId]);
      navigate(targetRoute);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col">
      {/* Top Product Header */}
      <header className="px-6 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ResoniraLogoMark size={34} />
          <div>
            <span className="text-base font-bold text-slate-900 tracking-tight">Resonira ERP</span>
            <p className="text-[13px] text-slate-600">
              Multi-Tenant Enterprise Resource Platform by Resonira Technologies
            </p>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[13.5px] font-medium text-slate-600">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Strict Tenant Isolation & Role-Scoped Access</span>
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md">
          <section className="bg-white rounded-2xl border border-slate-200/90 shadow-card p-6 sm:p-8">
            <div className="mb-6">
              <h1 className="text-[24px] font-bold text-slate-900 tracking-tight leading-tight">
                Sign in to your account
              </h1>
              <p className="text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
                Enter your email or username and password to access your authorized workspace.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Email or Employee Code
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (tenantChoices.length > 0) {
                      setTenantChoices([]);
                      setTenantSlug('');
                    }
                  }}
                  placeholder="name@company.com"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                />
              </div>

              {tenantChoices.length > 0 && (
                <div>
                  <label
                    htmlFor="login-tenant-select"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Company Workspace
                  </label>
                  <select
                    id="login-tenant-select"
                    value={tenantSlug}
                    onChange={(e) => setTenantSlug(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                  >
                    {tenantChoices.map((t) => (
                      <option key={t.id} value={t.slug}>
                        {t.displayName} ({t.slug})
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                    placeholder="Enter your password"
                    className="w-full h-10 pl-9 pr-10 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[13px]">
                <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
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
                  className="font-medium text-indigo-600 hover:text-indigo-700"
                >
                  Forgot password?
                </button>
              </div>

              <Button type="submit" disabled={submitting} className="w-full h-10 text-sm">
                {submitting ? 'Signing in...' : 'Sign in'}
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>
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
        subtitle="Password recovery links are dispatched by your Company Super Admin or verified corporate email."
        size="confirm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const submittedEmail = resetEmail;
            setForgotOpen(false);
            setResetEmail('');
            addToast({
              title: 'Password reset requested',
              description: submittedEmail
                ? `Recovery instructions queued for ${submittedEmail}.`
                : 'Contact your Company Super Admin for password assistance.',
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
