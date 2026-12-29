import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Palette,
  Rocket,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { TenantConfig, TenantModuleKey, TenantTheme } from '@/types/erp';
import { ALL_TENANT_MODULES } from '@/data/tenants';
import { PERMISSION_MATRIX_MODULES } from '@/services/permissions';
import { TenantLogoMark, cn } from '@/components/branding/Logos';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

const ACCENT_PRESETS: Array<{ name: string; theme: TenantTheme }> = [
  {
    name: 'Enterprise Indigo',
    theme: { accent: '#4F46E5', accentHover: '#4338CA', accentSoft: '#EEF2FF', accentBorder: '#C7D2FE', accentFg: '#3730A3' },
  },
  {
    name: 'Executive Teal',
    theme: { accent: '#0D9488', accentHover: '#0F766E', accentSoft: '#F0FDFA', accentBorder: '#99F6E4', accentFg: '#115E59' },
  },
  {
    name: 'Royal Violet',
    theme: { accent: '#7C3AED', accentHover: '#6D28D9', accentSoft: '#F5F3FF', accentBorder: '#DDD6FE', accentFg: '#5B21B6' },
  },
  {
    name: 'Cobalt Blue',
    theme: { accent: '#2563EB', accentHover: '#1D4ED8', accentSoft: '#EFF6FF', accentBorder: '#BFDBFE', accentFg: '#1E40AF' },
  },
  {
    name: 'Emerald Slate',
    theme: { accent: '#059669', accentHover: '#047857', accentSoft: '#ECFDF5', accentBorder: '#A7F3D0', accentFg: '#065F46' },
  },
];

const CURRENCY_OPTIONS = [
  { code: 'USD', symbol: '$', label: 'USD ($) — US Dollar' },
  { code: 'INR', symbol: '₹', label: 'INR (₹) — Indian Rupee' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) — British Pound' },
];

const STEPS = [
  { num: 1, label: 'Company Details', icon: Building2 },
  { num: 2, label: 'White-Label Branding', icon: Palette },
  { num: 3, label: 'Plan & Limits', icon: CreditCard },
  { num: 4, label: 'Company Super Admin', icon: UserPlus },
  { num: 5, label: 'Review & Activate', icon: CheckCircle2 },
];

interface OnboardingPlanOption {
  id: string;
  name: string;
  seatLimit: number;
  storageLimitGb: number;
  monthlyFee: number;
  annualFee: number;
}

interface OnboardingApiResult {
  tenant: {
    id: string;
    workspaceCode: string;
    name: string;
  };
  companySuperAdmin: {
    id: string;
    name: string;
    email: string;
    employeeCode: string | null;
  };
}

export const TenantOnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);

  const [step, setStep] = useState(1);
  const [activating, setActivating] = useState(false);
  const [planOptions, setPlanOptions] = useState<OnboardingPlanOption[]>([]);
  const [activatedResult, setActivatedResult] = useState<{
    tenantId: string;
    workspaceCode: string;
    adminUsername: string;
  } | null>(null);

  const [form, setForm] = useState({
    name: 'Company Delta',
    legalName: 'Delta Commercial Enterprises Ltd.',
    code: 'DELTA-CORP',
    sectorDescriptor: 'Multi-Site Wholesale & Field Distribution',
    region: 'US-West',
    currency: 'USD',
    currencySymbol: '$',
    timezone: 'America/Los_Angeles (PST)',
    dateFormat: 'MMM DD, YYYY',
    hqBranchName: 'San Francisco HQ',
    hqCity: 'San Francisco',
    logoVariant: 'hex' as TenantConfig['logoVariant'],
    theme: ACCENT_PRESETS[3].theme,
    plan: 'Scale' as 'Enterprise' | 'Scale' | 'Growth' | 'Starter',
    seatsLimit: 100,
    storageLimitGb: 75,
    subscriptionPrice: 780,
    billingCycle: 'Monthly' as 'Monthly' | 'Annual',
    enabledModules: [...ALL_TENANT_MODULES] as TenantModuleKey[],
    superAdminName: 'Morgan Reid',
    superAdminEmail: 'morgan.reid@companydelta.com',
    superAdminUsername: 'morgan.r',
    superAdminCode: 'DLT-001',
    superAdminPassword: '',
  });
  const [confirmSuperAdminPassword, setConfirmSuperAdminPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [showAdminConfirmPass, setShowAdminConfirmPass] = useState(false);
  const [customCurrencyMode, setCustomCurrencyMode] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const plans = await apiRequest<OnboardingPlanOption[]>('/platform/plans');
        if (active && Array.isArray(plans)) {
          setPlanOptions(plans);
        }
      } catch {
        // Non-blocking: manual limits and price remain editable
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const validateStep = (s: number): boolean => {
    if (s === 1 && (!form.name.trim() || !form.code.trim())) {
      addToast({ title: 'Company name and workspace code are required', tone: 'error' });
      return false;
    }
    if (s === 1 && (!form.currency.trim() || !form.currencySymbol.trim())) {
      addToast({ title: 'Currency code and symbol are required', tone: 'error' });
      return false;
    }
    if (s === 3) {
      if (form.enabledModules.length === 0) {
        addToast({ title: 'Select at least one module for the company', tone: 'error' });
        return false;
      }
      if (!Number.isFinite(form.subscriptionPrice) || form.subscriptionPrice < 0) {
        addToast({ title: 'Enter a valid subscription price', tone: 'error' });
        return false;
      }
    }
    if (s === 4) {
      if (!form.superAdminName.trim() || !form.superAdminEmail.trim()) {
        addToast({ title: 'Complete initial Company Super Admin details', tone: 'error' });
        return false;
      }
      const pw = form.superAdminPassword ?? '';
      if (
        pw.length < 8 ||
        !/[A-Z]/.test(pw) ||
        !/[a-z]/.test(pw) ||
        !/[0-9]/.test(pw) ||
        !/[^A-Za-z0-9]/.test(pw)
      ) {
        addToast({
          title: 'Password must be 8+ chars with upper, lower, number, and special character',
          tone: 'error',
        });
        return false;
      }
      if (pw !== confirmSuperAdminPassword) {
        addToast({ title: 'Company Super Admin passwords do not match', tone: 'error' });
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(5, s + 1));
  };

  const handleActivate = async () => {
    setActivating(true);
    try {
      const res = await apiRequest<OnboardingApiResult>('/platform/onboarding', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          legalName: form.legalName.trim() || null,
          sectorDescriptor: form.sectorDescriptor.trim() || null,
          region: form.region.trim() || null,
          currency: form.currency.trim().toUpperCase(),
          currencySymbol: form.currencySymbol.trim(),
          timezone: form.timezone.trim(),
          dateFormat: form.dateFormat.trim(),
          hqBranchName: form.hqBranchName.trim() || null,
          hqCity: form.hqCity.trim() || null,
          logoVariant: form.logoVariant,
          theme: form.theme,
          planName: form.plan,
          billingCycle: form.billingCycle,
          subscriptionPrice: form.subscriptionPrice,
          seatsLimit: form.seatsLimit,
          storageLimitGb: form.storageLimitGb,
          enabledModules: form.enabledModules,
          superAdminName: form.superAdminName.trim(),
          superAdminCode: form.superAdminCode.trim() || null,
          superAdminEmail: form.superAdminEmail.trim(),
          superAdminPassword: form.superAdminPassword,
        },
      });
      setActivatedResult({
        tenantId: res.tenant.id,
        workspaceCode: res.tenant.workspaceCode,
        adminUsername: res.companySuperAdmin.email,
      });
      addToast({
        title: `${res.tenant.name} workspace activated`,
        description: `Code ${res.tenant.workspaceCode} provisioned in PostgreSQL.`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Tenant onboarding failed',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Resonira Platform Console', to: '/platform/dashboard' },
          { label: 'Tenant Onboarding' },
        ]}
        title="Guided Tenant Onboarding"
        description="Provision an isolated white-label company workspace, assign its subscription tier, and create its initial Company Super Admin."
        onNavigate={(to) => navigate(to)}
      />

      {activatedResult ? (
        <Card className="max-w-2xl mx-auto border-emerald-200">
          <CardContent className="p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto">
              <Rocket className="w-6 h-6" />
            </div>
            <div>
              <StatusPill tone="success">Workspace Active</StatusPill>
              <h2 className="text-xl font-bold text-slate-900 mt-3">{form.name} is ready</h2>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Workspace <strong className="text-slate-800">{form.code.toUpperCase()}</strong> has been provisioned with isolated state, branding, and initial Company Super Admin{' '}
                <strong className="text-slate-800">{form.superAdminName}</strong> ({activatedResult.adminUsername}).
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs grid grid-cols-2 gap-3 max-w-md mx-auto">
              <div>
                <p className="text-slate-500">Workspace Code</p>
                <p className="font-mono font-bold text-slate-900">{form.code.toUpperCase()}</p>
              </div>
              <div>
                <p className="text-slate-500">Plan & Seats</p>
                <p className="font-semibold text-slate-900">{form.plan} ({form.seatsLimit} seats)</p>
              </div>
              <div>
                <p className="text-slate-500">Super Admin Email</p>
                <p className="font-mono font-semibold text-slate-900 truncate">{form.superAdminEmail}</p>
              </div>
              <div>
                <p className="text-slate-500">Subscription & Modules</p>
                <p className="font-semibold text-slate-900">
                  {form.currencySymbol}{form.subscriptionPrice.toLocaleString()} / {form.billingCycle} • {form.enabledModules.length} modules
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              The Company Super Admin can now sign in on the login page using their Work Email and Password to access their subscribed modules.
            </p>
            <div className="pt-2 flex items-center justify-center gap-3 flex-wrap">
              <Button onClick={() => navigate('/platform/companies')}>
                View Companies
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button variant="outline" onClick={() => navigate('/platform/dashboard')}>
                Return to Platform Console
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Stepper Sidebar */}
          <Card className="lg:col-span-4">
            <CardHeader>
              <div>
                <CardTitle>Provisioning Steps</CardTitle>
                <CardDescription>Complete all 5 steps to activate tenant</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {STEPS.map((st) => {
                const Icon = st.icon;
                const done = step > st.num;
                const current = step === st.num;
                return (
                  <button
                    key={st.num}
                    type="button"
                    onClick={() => st.num < step && setStep(st.num)}
                    className={cn(
                      'w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-all',
                      current
                        ? 'bg-accent-soft border-accent-border text-accent-fg'
                        : done
                        ? 'bg-emerald-50/50 border-emerald-200/70 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-500'
                    )}
                  >
                    <div
                      className={cn(
                        'w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0',
                        current
                          ? 'bg-accent text-white'
                          : done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-500'
                      )}
                    >
                      {done ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider font-semibold opacity-75">
                        Step {st.num}
                      </p>
                      <p className="text-xs font-semibold truncate">{st.label}</p>
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Active Step Card */}
          <Card className="lg:col-span-8">
            <CardHeader>
              <div>
                <CardTitle>{STEPS[step - 1].label}</CardTitle>
                <CardDescription>Step {step} of 5 • Tenant workspace provisioning</CardDescription>
              </div>
              <StatusPill tone="info" hideIcon>
                Platform Isolated
              </StatusPill>
            </CardHeader>
            <CardContent className="space-y-5">
              {step === 1 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Company Display Name *
                    </label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Workspace Code *
                    </label>
                    <input
                      type="text"
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono uppercase"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Legal Entity Name
                    </label>
                    <input
                      type="text"
                      value={form.legalName}
                      onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Primary Currency
                    </label>
                    <select
                      value={customCurrencyMode ? '__custom__' : form.currency}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setCustomCurrencyMode(true);
                          setForm({ ...form, currency: '', currencySymbol: '' });
                          return;
                        }
                        setCustomCurrencyMode(false);
                        const c = CURRENCY_OPTIONS.find((x) => x.code === e.target.value);
                        setForm({
                          ...form,
                          currency: e.target.value,
                          currencySymbol: c?.symbol ?? '$',
                        });
                      }}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm bg-white"
                    >
                      {CURRENCY_OPTIONS.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                      <option value="__custom__">Other (Enter manually)</option>
                    </select>
                    {customCurrencyMode && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <input
                          type="text"
                          value={form.currency}
                          maxLength={6}
                          onChange={(e) =>
                            setForm({ ...form, currency: e.target.value.toUpperCase() })
                          }
                          placeholder="Code (e.g. AED)"
                          className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-mono uppercase"
                        />
                        <input
                          type="text"
                          value={form.currencySymbol}
                          maxLength={5}
                          onChange={(e) =>
                            setForm({ ...form, currencySymbol: e.target.value })
                          }
                          placeholder="Symbol (e.g. د.إ)"
                          className="h-9 px-3 rounded-xl border border-slate-200 text-xs"
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      HQ Branch & City
                    </label>
                    <input
                      type="text"
                      value={form.hqBranchName}
                      onChange={(e) => setForm({ ...form, hqBranchName: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(['hex', 'prism', 'orbit'] as const).map((variant) => (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => setForm({ ...form, logoVariant: variant })}
                        className={cn(
                          'p-4 rounded-xl border flex items-center gap-3 transition-all',
                          form.logoVariant === variant
                            ? 'border-accent bg-accent-soft/40 ring-1 ring-accent'
                            : 'border-slate-200 hover:bg-slate-50'
                        )}
                      >
                        <TenantLogoMark
                          tenant={{ name: form.name, logoVariant: variant, theme: form.theme }}
                          size={36}
                        />
                        <div className="text-left">
                          <p className="text-xs font-semibold text-slate-900 capitalize">{variant} Mark</p>
                          <p className="text-[13px] text-slate-600">Vector emblem</p>
                        </div>
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">
                      Workspace Accent Palette
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      {ACCENT_PRESETS.map((preset) => {
                        const selected = form.theme.accent === preset.theme.accent;
                        return (
                          <button
                            key={preset.name}
                            type="button"
                            onClick={() => setForm({ ...form, theme: preset.theme })}
                            className={cn(
                              'p-2.5 rounded-xl border text-left transition-all',
                              selected ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'
                            )}
                          >
                            <span
                              className="block w-full h-5 rounded-md mb-1.5"
                              style={{ backgroundColor: preset.theme.accent }}
                            />
                            <span className="text-[11px] font-medium text-slate-700 block truncate">
                              {preset.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live White-Label Shell Preview */}
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="bg-navy-900 px-4 py-3 flex items-center justify-between text-white">
                      <div className="flex items-center gap-2.5">
                        <TenantLogoMark
                          tenant={{ name: form.name, logoVariant: form.logoVariant, theme: form.theme }}
                          size={28}
                        />
                        <div>
                          <p className="text-xs font-bold">{form.name}</p>
                          <p className="text-[10px] text-slate-400">{form.code}</p>
                        </div>
                      </div>
                      <span
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-white"
                        style={{ backgroundColor: form.theme.accent }}
                      >
                        Active Nav State
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-5">
                  {planOptions.length > 0 && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Subscription Tier Preset
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {planOptions.map((tier) => {
                          const selected = form.plan === tier.name;
                          return (
                            <button
                              key={tier.id}
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  plan: tier.name as 'Enterprise' | 'Scale' | 'Growth' | 'Starter',
                                  seatsLimit: tier.seatLimit,
                                  storageLimitGb: tier.storageLimitGb,
                                  subscriptionPrice:
                                    form.billingCycle === 'Annual'
                                      ? tier.annualFee
                                      : tier.monthlyFee,
                                })
                              }
                              className={cn(
                                'p-3 rounded-xl border text-left transition-all',
                                selected
                                  ? 'border-accent bg-accent-soft/40 ring-1 ring-accent'
                                  : 'border-slate-200 hover:bg-slate-50'
                              )}
                            >
                              <p className="text-xs font-bold text-slate-900">{tier.name}</p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {tier.seatLimit} seats • {tier.storageLimitGb} GB
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Manual Price & Billing Cycle */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Subscription Price ({form.currencySymbol}) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.subscriptionPrice}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            subscriptionPrice: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Billing Cycle
                      </label>
                      <select
                        value={form.billingCycle}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            billingCycle: e.target.value as 'Monthly' | 'Annual',
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm bg-white"
                      >
                        <option value="Monthly">Monthly</option>
                        <option value="Annual">Annual</option>
                      </select>
                    </div>
                  </div>

                  {/* Module Selection */}
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          Subscribed Modules ({form.enabledModules.length} of {PERMISSION_MATRIX_MODULES.length} selected)
                        </p>
                        <p className="text-[11.5px] text-slate-500">
                          Only selected modules will be available to the Company Super Admin and their team.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setForm({ ...form, enabledModules: [...ALL_TENANT_MODULES] })
                          }
                          className="text-xs font-semibold text-accent hover:underline"
                        >
                          Select All
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, enabledModules: ['dashboard'] })}
                          className="text-xs font-semibold text-slate-600 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="max-h-[250px] overflow-y-auto pr-1 space-y-3">
                      {Array.from(new Set(PERMISSION_MATRIX_MODULES.map((m) => m.group))).map((group) => {
                        const groupMods = PERMISSION_MATRIX_MODULES.filter((m) => m.group === group);
                        return (
                          <div
                            key={group}
                            className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
                          >
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              {group}
                            </p>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {groupMods.map((mod) => {
                                const checked = form.enabledModules.includes(mod.key);
                                return (
                                  <label
                                    key={mod.key}
                                    className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? Array.from(new Set([...form.enabledModules, mod.key]))
                                          : form.enabledModules.filter((k) => k !== mod.key);
                                        setForm({ ...form, enabledModules: next });
                                      }}
                                      className="rounded border-slate-300 text-accent"
                                    />
                                    <span className="truncate">{mod.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>
                      The initial <strong>Company Super Admin</strong> receives owner-level authority inside {form.name} to configure branding, create Company Admins, and manage employees.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        value={form.superAdminName}
                        onChange={(e) => setForm({ ...form, superAdminName: e.target.value })}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Employee Code
                      </label>
                      <input
                        type="text"
                        value={form.superAdminCode}
                        onChange={(e) => setForm({ ...form, superAdminCode: e.target.value })}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Work Email *
                      </label>
                      <input
                        type="email"
                        value={form.superAdminEmail}
                        onChange={(e) => {
                          const email = e.target.value;
                          const derived = email.split('@')[0]?.toLowerCase() || 'admin';
                          setForm({ ...form, superAdminEmail: email, superAdminUsername: derived });
                        }}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Password *
                      </label>
                      <div className="relative">
                        <input
                          type={showAdminPass ? 'text' : 'password'}
                          value={form.superAdminPassword}
                          onChange={(e) => setForm({ ...form, superAdminPassword: e.target.value })}
                          placeholder="Create Super Admin password"
                          className="w-full h-10 pl-3 pr-9 rounded-xl border border-slate-200 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPass((v) => !v)}
                          aria-label={showAdminPass ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Confirm Password *
                      </label>
                      <div className="relative">
                        <input
                          type={showAdminConfirmPass ? 'text' : 'password'}
                          value={confirmSuperAdminPassword}
                          onChange={(e) => setConfirmSuperAdminPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full h-10 pl-3 pr-9 rounded-xl border border-slate-200 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminConfirmPass((v) => !v)}
                          aria-label={showAdminConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showAdminConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {[
                      { ok: form.superAdminPassword.length >= 8, label: 'At least 8 characters' },
                      { ok: /[A-Z]/.test(form.superAdminPassword), label: '1 uppercase letter' },
                      { ok: /[a-z]/.test(form.superAdminPassword), label: '1 lowercase letter' },
                      { ok: /[0-9]/.test(form.superAdminPassword), label: '1 number' },
                      { ok: /[^A-Za-z0-9]/.test(form.superAdminPassword), label: '1 special character' },
                      {
                        ok:
                          form.superAdminPassword.length > 0 &&
                          form.superAdminPassword === confirmSuperAdminPassword,
                        label: 'Passwords match',
                      },
                    ].map((rule) => (
                      <span
                        key={rule.label}
                        className={`inline-flex items-center gap-1.5 ${
                          rule.ok ? 'text-emerald-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        <Check
                          className={`w-3.5 h-3.5 shrink-0 ${
                            rule.ok ? 'text-emerald-600' : 'text-slate-300'
                          }`}
                        />
                        {rule.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-4 text-sm">
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center gap-3.5">
                    <TenantLogoMark
                      tenant={{ name: form.name, logoVariant: form.logoVariant, theme: form.theme }}
                      size={44}
                    />
                    <div>
                      <p className="text-base font-bold text-slate-900">{form.name}</p>
                      <p className="text-slate-500">
                        {form.legalName} • {form.code}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500">Plan Tier</p>
                      <p className="font-bold text-slate-900 mt-0.5">{form.plan}</p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500">Seat / Storage</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {form.seatsLimit} seats • {form.storageLimitGb} GB
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200">
                      <p className="text-slate-500">Currency & HQ</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {form.currency} • {form.hqBranchName}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-200 col-span-2 sm:col-span-3">
                      <p className="text-slate-500">Initial Company Super Admin</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {form.superAdminName} ({form.superAdminUsername} • {form.superAdminEmail})
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <Button
                  variant="outline"
                  disabled={step === 1}
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Previous
                </Button>

                {step < 5 ? (
                  <Button onClick={handleNext}>
                    Continue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                ) : (
                  <Button onClick={handleActivate} disabled={activating}>
                    <Rocket className="w-3.5 h-3.5" />
                    {activating ? 'Activating Workspace...' : 'Activate Tenant Workspace'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
