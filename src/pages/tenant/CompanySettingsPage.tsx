import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  FileText,
  Globe,
  Lock,
  Palette,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { TenantConfig, TenantExtendedSettings, TenantTheme } from '@/types/erp';
import { TenantLogoMark, cn } from '@/components/branding/Logos';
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

const BRAND_PALETTES: Array<{ label: string; theme: TenantTheme }> = [
  {
    label: 'Enterprise Indigo',
    theme: { accent: '#4F46E5', accentHover: '#4338CA', accentSoft: '#EEF2FF', accentBorder: '#C7D2FE', accentFg: '#3730A3' },
  },
  {
    label: 'Executive Teal',
    theme: { accent: '#0D9488', accentHover: '#0F766E', accentSoft: '#F0FDFA', accentBorder: '#99F6E4', accentFg: '#115E59' },
  },
  {
    label: 'Refined Violet',
    theme: { accent: '#7C3AED', accentHover: '#6D28D9', accentSoft: '#F5F3FF', accentBorder: '#DDD6FE', accentFg: '#5B21B6' },
  },
  {
    label: 'Cobalt Blue',
    theme: { accent: '#2563EB', accentHover: '#1D4ED8', accentSoft: '#EFF6FF', accentBorder: '#BFDBFE', accentFg: '#1E40AF' },
  },
  {
    label: 'Slate Emerald',
    theme: { accent: '#059669', accentHover: '#047857', accentSoft: '#ECFDF5', accentBorder: '#A7F3D0', accentFg: '#065F46' },
  },
];

export const CompanySettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const extSettings = useAppStore((s) => s.tenantExtendedSettings[s.activeTenantId]);
  const updateTenantBranding = useAppStore((s) => s.updateTenantBranding);
  const updateTenantExtendedSettings = useAppStore((s) => s.updateTenantExtendedSettings);
  const { tenant, can, user } = usePermissions();

  const [activeTab, setActiveTab] = useState<'branding' | 'locale' | 'numbering' | 'rules'>('branding');
  const [name, setName] = useState(tenant?.name ?? '');
  const [legalName, setLegalName] = useState(tenant?.legalName ?? '');
  const [sectorDescriptor, setSectorDescriptor] = useState(tenant?.sectorDescriptor ?? '');
  const [logoVariant, setLogoVariant] = useState<TenantConfig['logoVariant']>(
    tenant?.logoVariant ?? 'hex'
  );
  const [theme, setTheme] = useState<TenantTheme>(tenant?.theme ?? BRAND_PALETTES[0].theme);

  const [currency, setCurrency] = useState(tenant?.currency ?? 'INR');
  const [timezone, setTimezone] = useState(tenant?.timezone ?? 'Asia/Kolkata (IST)');
  const [dateFormat, setDateFormat] = useState(tenant?.dateFormat ?? 'DD MMM YYYY');
  const [extDraft, setExtDraft] = useState<TenantExtendedSettings | null>(extSettings ?? null);

  useEffect(() => {
    if (!tenant) return;
    setName(tenant.name);
    setLegalName(tenant.legalName);
    setSectorDescriptor(tenant.sectorDescriptor);
    setLogoVariant(tenant.logoVariant);
    setTheme(tenant.theme);
    setCurrency(tenant.currency);
    setTimezone(tenant.timezone);
    setDateFormat(tenant.dateFormat);
  }, [tenant]);

  useEffect(() => {
    if (extSettings) setExtDraft(extSettings);
  }, [extSettings, activeTenantId]);

  if (!tenant) return null;

  if (!can('company_settings', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: tenant.name }, { label: 'Company Settings' }]}
          title="Company Settings"
          badge={<StatusPill tone="locked">Reserved</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Company Settings Reserved"
              description={`Only the Company Super Admin can modify white-label branding and workspace policies. Current role: ${user?.roleLabel}.`}
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Return to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleSaveBranding = (e: React.FormEvent) => {
    e.preventDefault();
    updateTenantBranding(tenant.id, {
      name: name.trim() || tenant.name,
      legalName: legalName.trim() || tenant.legalName,
      sectorDescriptor: sectorDescriptor.trim() || tenant.sectorDescriptor,
      logoVariant,
      theme,
    });
  };

  const handleSaveExtended = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extDraft) return;
    const symMap: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
    updateTenantExtendedSettings(extDraft, {
      currency,
      currencySymbol: symMap[currency] ?? '$',
      timezone,
      dateFormat,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Administration' },
          { label: 'Company Settings' },
        ]}
        title="Company Settings & White-Label Configuration"
        description="Configure branding, localization, tax defaults, document numbering, approval thresholds, and security policies."
        badge={<StatusPill tone="accent">{tenant.code}</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-px overflow-x-auto">
        {[
          { id: 'branding' as const, label: 'Branding & Identity', icon: Palette },
          { id: 'locale' as const, label: 'Localization & Tax', icon: Globe },
          { id: 'numbering' as const, label: 'Document Numbering & Templates', icon: FileText },
          { id: 'rules' as const, label: 'Approvals & Security', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap',
                activeTab === tab.id
                  ? 'border-accent text-accent-fg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7">
            <CardHeader>
              <div>
                <CardTitle>Tenant Identity & Theme Tokens</CardTitle>
                <CardDescription>
                  Updates CSS variables, active highlights, and tenant emblems across this workspace.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveBranding} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Company Display Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Sector Descriptor
                    </label>
                    <input
                      type="text"
                      value={sectorDescriptor}
                      onChange={(e) => setSectorDescriptor(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Registered Legal Name
                    </label>
                    <input
                      type="text"
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Tenant Logo Mark
                  </label>
                  <div className="grid grid-cols-3 gap-3">
                    {(['hex', 'prism', 'orbit'] as const).map((variant) => (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => setLogoVariant(variant)}
                        className={cn(
                          'p-3 rounded-xl border flex items-center gap-2.5 transition-all',
                          logoVariant === variant
                            ? 'border-accent bg-accent-soft/45 ring-1 ring-accent'
                            : 'border-slate-200 hover:bg-slate-50'
                        )}
                      >
                        <TenantLogoMark tenant={{ name, logoVariant: variant, theme }} size={30} />
                        <span className="text-xs font-semibold capitalize">{variant}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Brand Accent Colour
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {BRAND_PALETTES.map((pal) => {
                      const active = theme.accent === pal.theme.accent;
                      return (
                        <button
                          key={pal.label}
                          type="button"
                          onClick={() => setTheme(pal.theme)}
                          className={cn(
                            'p-2.5 rounded-xl border text-left transition-all',
                            active ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'
                          )}
                        >
                          <div
                            className="h-5 rounded-md mb-1.5 flex items-center justify-end pr-1"
                            style={{ backgroundColor: pal.theme.accent }}
                          >
                            {active && <Check className="w-3 h-3 text-white" />}
                          </div>
                          <span className="text-[11px] font-medium text-slate-700 block truncate">
                            {pal.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button type="submit">
                    <Save className="w-3.5 h-3.5" />
                    Save & Apply Branding
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <div>
                <CardTitle>Live Workspace Preview</CardTitle>
                <CardDescription>How {name || tenant.name} appears inside Resonira ERP</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="bg-navy-900 p-4 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <TenantLogoMark tenant={{ name, logoVariant, theme }} size={34} />
                    <div>
                      <p className="text-sm font-bold">{name}</p>
                      <p className="text-[13px] text-slate-600">{tenant.code} • {tenant.plan}</p>
                    </div>
                  </div>
                </div>
                <div className="bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
                      style={{
                        backgroundColor: theme.accentSoft,
                        color: theme.accentFg,
                        borderColor: theme.accentBorder,
                      }}
                    >
                      Accent Status Pill
                    </span>
                    <span
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
                      style={{ backgroundColor: theme.accent }}
                    >
                      Primary Action
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    The Resonira Technologies footer and navy shell stay consistent while your logo and accent colour skin interactive states.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'locale' && extDraft && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Regional Localization & Tax Settings</CardTitle>
              <CardDescription>Per-company currency, time zone, working hours, and tax defaults</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveExtended} className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Currency</label>
                <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Time Zone</label>
                <input type="text" value={timezone} onChange={(e) => setTimezone(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date Format</label>
                <select value={dateFormat} onChange={(e) => setDateFormat(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white">
                  <option value="DD MMM YYYY">DD MMM YYYY</option>
                  <option value="MMM DD, YYYY">MMM DD, YYYY</option>
                  <option value="DD.MM.YYYY">DD.MM.YYYY</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tax Regime Label</label>
                <input type="text" value={extDraft.taxLabel} onChange={(e) => setExtDraft({ ...extDraft, taxLabel: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Tax Rate (%)</label>
                <input type="number" step="0.1" value={extDraft.defaultTaxRate} onChange={(e) => setExtDraft({ ...extDraft, defaultTaxRate: Number(e.target.value) })} className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Standard Working Hours</label>
                <input type="text" value={extDraft.workingHours} onChange={(e) => setExtDraft({ ...extDraft, workingHours: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200" />
              </div>
              <div className="sm:col-span-3 flex justify-end pt-2">
                <Button type="submit"><Save className="w-3.5 h-3.5" /> Save Localization & Tax</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {activeTab === 'numbering' && extDraft && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Document Numbering & Print Templates</CardTitle>
              <CardDescription>Auto-numbering prefixes and customer-facing document footers</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveExtended} className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quotation Prefix</label>
                  <input type="text" value={extDraft.quotePrefix} onChange={(e) => setExtDraft({ ...extDraft, quotePrefix: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Sales Order Prefix</label>
                  <input type="text" value={extDraft.orderPrefix} onChange={(e) => setExtDraft({ ...extDraft, orderPrefix: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Invoice Prefix</label>
                  <input type="text" value={extDraft.invoicePrefix} onChange={(e) => setExtDraft({ ...extDraft, invoicePrefix: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Prefix</label>
                  <input type="text" value={extDraft.paymentPrefix} onChange={(e) => setExtDraft({ ...extDraft, paymentPrefix: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Invoice & Quotation Footer Terms</label>
                <textarea rows={2} value={extDraft.invoiceFooterNote} onChange={(e) => setExtDraft({ ...extDraft, invoiceFooterNote: e.target.value })} className="w-full p-2.5 rounded-lg border border-slate-200" />
              </div>
              <div className="flex justify-end">
                <Button type="submit"><Save className="w-3.5 h-3.5" /> Save Numbering & Templates</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {activeTab === 'rules' && extDraft && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Approval Thresholds & Security Policies</CardTitle>
              <CardDescription>Control workflow approvals, session limits, and workforce monitoring notices</CardDescription>
            </div>
            <SlidersHorizontal className="w-4 h-4 text-accent" />
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveExtended} className="space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quotation Discount Approval Threshold (%)</label>
                  <input type="number" min={0} max={50} value={extDraft.quoteApprovalDiscountThreshold} onChange={(e) => setExtDraft({ ...extDraft, quoteApprovalDiscountThreshold: Number(e.target.value) })} className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Idle Session Timeout (Minutes)</label>
                  <input type="number" min={15} max={240} value={extDraft.sessionTimeoutMinutes} onChange={(e) => setExtDraft({ ...extDraft, sessionTimeoutMinutes: Number(e.target.value) })} className="w-full h-9 px-3 rounded-lg border border-slate-200 tabular-nums" />
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-slate-800">Require manager approval on inter-warehouse transfers by default</span>
                  <input type="checkbox" checked={extDraft.transferRequiresApproval} onChange={(e) => setExtDraft({ ...extDraft, transferRequiresApproval: e.target.checked })} className="rounded border-slate-300 text-accent" />
                </label>
                <label className="p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-slate-800">Enforce MFA for Company Super Admin & Company Admins</span>
                  <input type="checkbox" checked={extDraft.requireMfaForAdmins} onChange={(e) => setExtDraft({ ...extDraft, requireMfaForAdmins: e.target.checked })} className="rounded border-slate-300 text-accent" />
                </label>
                <label className="p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-slate-800">Display attendance location consent banner to field & store staff</span>
                  <input type="checkbox" checked={extDraft.attendanceConsentNotice} onChange={(e) => setExtDraft({ ...extDraft, attendanceConsentNotice: e.target.checked })} className="rounded border-slate-300 text-accent" />
                </label>
              </div>

              <div className="flex justify-end">
                <Button type="submit"><Save className="w-3.5 h-3.5" /> Save Security & Approval Rules</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
