import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Globe,
  Lock,
  Palette,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, ApiError, fetchAuthorizedAssetBlobUrl } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { TenantConfig, TenantExtendedSettings, TenantTheme } from '@/types/erp';
import { TenantLogoMark, cn } from '@/components/branding/Logos';
import { BrandColorPicker } from '@/components/branding/BrandColorPicker';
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

function mixHex(hex: string, target: string, weight: number): string {
  const clean = hex.replace('#', '');
  const tgt = target.replace('#', '');
  const parse = (h: string) => [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
  const [r1, g1, b1] = parse(clean);
  const [r2, g2, b2] = parse(tgt);
  const ch = (a: number, b: number) =>
    Math.round(a * (1 - weight) + b * weight)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`.toUpperCase();
}

function buildThemeFromHex(hex: string): TenantTheme {
  const normalized = hex.toUpperCase();
  return {
    accent: normalized,
    accentHover: mixHex(normalized, '#000000', 0.16),
    accentSoft: mixHex(normalized, '#FFFFFF', 0.9),
    accentBorder: mixHex(normalized, '#FFFFFF', 0.72),
    accentFg: mixHex(normalized, '#000000', 0.32),
  };
}

interface BackendCompanySettingsResponse {
  branding: {
    name: string;
    legalName: string | null;
    sectorDescriptor: string | null;
    logoFileId: string | null;
    logoVariant: string | null;
    theme: Partial<TenantTheme> | null;
  };
  locale: {
    currency: string;
    currencySymbol: string;
    timezone: string;
    dateFormat: string;
    taxLabel: string;
    defaultTaxRate: number;
    workingHours: string;
  };
  numbering: {
    quotePrefix: string;
    orderPrefix: string;
    invoicePrefix: string;
    paymentPrefix: string;
    invoiceFooterNote: string;
  };
  rules: {
    quoteApprovalDiscountThreshold: number;
    transferRequiresApproval: boolean;
    sessionTimeoutMinutes: number;
    requireMfaForAdmins: boolean;
    attendanceConsentNotice: boolean;
  };
}

export const CompanySettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const extSettings = useAppStore((s) => s.tenantExtendedSettings[s.activeTenantId]);
  const syncTenantConfig = useAppStore((s) => s.syncTenantConfig);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can, user } = usePermissions();
  const canViewSettings = can('company_settings', 'view');

  const [activeTab, setActiveTab] = useState<'branding' | 'locale' | 'numbering' | 'rules'>('branding');
  const [loading, setLoading] = useState(true);
  const [savingBranding, setSavingBranding] = useState(false);
  const [savingPolicies, setSavingPolicies] = useState(false);

  const [name, setName] = useState(tenant?.name ?? '');
  const [legalName, setLegalName] = useState(tenant?.legalName ?? '');
  const [sectorDescriptor, setSectorDescriptor] = useState(tenant?.sectorDescriptor ?? '');
  const [logoVariant] = useState<TenantConfig['logoVariant']>(
    tenant?.logoVariant ?? 'hex'
  );
  const [logoUrl, setLogoUrl] = useState<string | undefined>(tenant?.logoUrl);
  const [pendingLogoDataUrl, setPendingLogoDataUrl] = useState<string | null>(null);
  const [pendingLogoName, setPendingLogoName] = useState<string | undefined>(undefined);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [hadServerLogo, setHadServerLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [theme, setTheme] = useState<TenantTheme>(tenant?.theme ?? BRAND_PALETTES[0].theme);

  const [currency, setCurrency] = useState(tenant?.currency ?? 'INR');
  const [timezone, setTimezone] = useState(tenant?.timezone ?? 'Asia/Kolkata (IST)');
  const [dateFormat, setDateFormat] = useState(tenant?.dateFormat ?? 'DD MMM YYYY');
  const [extDraft, setExtDraft] = useState<TenantExtendedSettings | null>(extSettings ?? null);

  useEffect(() => {
    if (!canViewSettings || !tenant) {
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<BackendCompanySettingsResponse>('/company-settings');
        if (!active) return;

        setName(res.branding.name);
        setLegalName(res.branding.legalName ?? '');
        setSectorDescriptor(res.branding.sectorDescriptor ?? '');
        if (res.branding.theme?.accent) {
          setTheme(buildThemeFromHex(res.branding.theme.accent));
        }
        setCurrency(res.locale.currency);
        setTimezone(res.locale.timezone);
        setDateFormat(res.locale.dateFormat);
        setExtDraft({
          taxLabel: res.locale.taxLabel,
          defaultTaxRate: res.locale.defaultTaxRate,
          workingHours: res.locale.workingHours,
          quotePrefix: res.numbering.quotePrefix,
          orderPrefix: res.numbering.orderPrefix,
          invoicePrefix: res.numbering.invoicePrefix,
          paymentPrefix: res.numbering.paymentPrefix,
          invoiceFooterNote: res.numbering.invoiceFooterNote ?? '',
          quoteApprovalDiscountThreshold: res.rules.quoteApprovalDiscountThreshold,
          transferRequiresApproval: res.rules.transferRequiresApproval,
          sessionTimeoutMinutes: res.rules.sessionTimeoutMinutes,
          requireMfaForAdmins: res.rules.requireMfaForAdmins,
          attendanceConsentNotice: res.rules.attendanceConsentNotice,
        });

        setHadServerLogo(Boolean(res.branding.logoFileId));
        setPendingLogoDataUrl(null);
        setLogoRemoved(false);
        if (res.branding.logoFileId) {
          const blobUrl = await fetchAuthorizedAssetBlobUrl('/company-settings/logo');
          if (active && blobUrl) {
            setLogoUrl(blobUrl);
            syncTenantConfig(activeTenantId, { logoUrl: blobUrl });
          }
        } else if (active) {
          setLogoUrl(undefined);
        }
      } catch (err) {
        if (active) {
          addToast({
            title: 'Failed to load company settings',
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
  }, [activeTenantId, canViewSettings]);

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

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
    if (!allowed.includes(file.type)) {
      setLogoError('Please upload a PNG, JPG, WEBP, or SVG image.');
      e.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLogoError('Logo image must be smaller than 2 MB.');
      e.target.value = '';
      return;
    }
    setLogoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
        setPendingLogoDataUrl(reader.result);
        setPendingLogoName(file.name);
        setLogoRemoved(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranding(true);
    try {
      if (pendingLogoDataUrl) {
        await apiRequest('/company-settings/logo', {
          method: 'POST',
          body: { dataUrl: pendingLogoDataUrl, fileName: pendingLogoName },
        });
        setPendingLogoDataUrl(null);
        setHadServerLogo(true);
        setLogoRemoved(false);
      } else if (logoRemoved && hadServerLogo) {
        await apiRequest('/company-settings/logo', { method: 'DELETE' });
        setHadServerLogo(false);
        setLogoRemoved(false);
      }

      const updated = await apiRequest<BackendCompanySettingsResponse>(
        '/company-settings/branding',
        {
          method: 'PUT',
          body: {
            name: name.trim() || tenant.name,
            legalName: legalName.trim() || null,
            sectorDescriptor: sectorDescriptor.trim() || null,
            logoVariant,
            theme,
          },
        }
      );

      let nextLogoUrl = logoUrl;
      if (updated.branding.logoFileId && !pendingLogoDataUrl) {
        const blobUrl = await fetchAuthorizedAssetBlobUrl('/company-settings/logo');
        if (blobUrl) nextLogoUrl = blobUrl;
      } else if (!updated.branding.logoFileId) {
        nextLogoUrl = undefined;
      }
      setLogoUrl(nextLogoUrl);

      syncTenantConfig(tenant.id, {
        name: updated.branding.name,
        legalName: updated.branding.legalName ?? updated.branding.name,
        sectorDescriptor: updated.branding.sectorDescriptor ?? '',
        logoVariant,
        logoUrl: nextLogoUrl,
        theme,
      });

      addToast({
        title: 'Company branding updated',
        description: `Applied ${updated.branding.name} identity and accent palette across workspace.`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Failed to save branding',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSavingBranding(false);
    }
  };

  const handleSaveExtended = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extDraft) return;
    setSavingPolicies(true);
    const symMap: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
    const nextSym = symMap[currency] ?? '$';
    try {
      const updated = await apiRequest<BackendCompanySettingsResponse>(
        '/company-settings/policies',
        {
          method: 'PUT',
          body: {
            currency,
            currencySymbol: nextSym,
            timezone,
            dateFormat,
            taxLabel: extDraft.taxLabel,
            defaultTaxRate: Number(extDraft.defaultTaxRate),
            workingHours: extDraft.workingHours,
            quotePrefix: extDraft.quotePrefix,
            orderPrefix: extDraft.orderPrefix,
            invoicePrefix: extDraft.invoicePrefix,
            paymentPrefix: extDraft.paymentPrefix,
            invoiceFooterNote: extDraft.invoiceFooterNote || null,
            quoteApprovalDiscountThreshold: Number(extDraft.quoteApprovalDiscountThreshold),
            transferRequiresApproval: extDraft.transferRequiresApproval,
            sessionTimeoutMinutes: Number(extDraft.sessionTimeoutMinutes),
            requireMfaForAdmins: extDraft.requireMfaForAdmins,
            attendanceConsentNotice: extDraft.attendanceConsentNotice,
          },
        }
      );
      syncTenantConfig(tenant.id, {
        currency: updated.locale.currency,
        currencySymbol: updated.locale.currencySymbol,
        timezone: updated.locale.timezone,
        dateFormat: updated.locale.dateFormat,
      });
      addToast({ title: 'Company policies saved', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to save company policies',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSavingPolicies(false);
    }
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
                    Company Logo
                  </label>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-navy-900 flex items-center justify-center border border-slate-200 shrink-0">
                          <TenantLogoMark tenant={{ name, logoVariant, logoUrl, theme }} size={34} />
                        </div>
                        <div className="text-xs">
                          <p className="font-semibold text-slate-800">
                            {logoUrl ? 'Custom Company Logo Uploaded' : 'Default Emblem Active'}
                          </p>
                          <p className="text-slate-500">
                            Shown at top-left of the navigation sidebar
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleLogoFileChange}
                          className="hidden"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => logoInputRef.current?.click()}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {logoUrl ? 'Change Logo' : 'Upload Logo'}
                        </Button>
                        {logoUrl && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setLogoUrl(undefined);
                              setPendingLogoDataUrl(null);
                              setLogoRemoved(true);
                              setLogoError(null);
                              if (logoInputRef.current) logoInputRef.current.value = '';
                            }}
                            className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                    </div>
                    {logoError && (
                      <p className="text-xs font-medium text-rose-600">{logoError}</p>
                    )}
                    <div className="pt-2 border-t border-slate-200/80 text-[12px] text-slate-600 space-y-0.5">
                      <p>
                        <strong>Recommended size:</strong> 128 × 128 px (1:1 square) — automatically fitted to the <strong>34 × 34 px</strong> top-left sidebar logo slot.
                      </p>
                      <p>
                        <strong>Accepted formats:</strong> PNG, SVG, JPG, or WEBP (transparent background recommended) • Max file size: 2 MB.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Brand Accent Colour
                  </label>
                  <BrandColorPicker
                    value={theme.accent}
                    onChange={(hex) => setTheme(buildThemeFromHex(hex))}
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <Button type="submit" disabled={loading || savingBranding}>
                    <Save className="w-3.5 h-3.5" />
                    {savingBranding ? 'Saving Branding...' : 'Save & Apply Branding'}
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
                    <TenantLogoMark tenant={{ name, logoVariant, logoUrl, theme }} size={34} />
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
                <Button type="submit" disabled={loading || savingPolicies}>
                  <Save className="w-3.5 h-3.5" /> {savingPolicies ? 'Saving...' : 'Save Localization & Tax'}
                </Button>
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
                <Button type="submit" disabled={loading || savingPolicies}>
                  <Save className="w-3.5 h-3.5" /> {savingPolicies ? 'Saving...' : 'Save Numbering & Templates'}
                </Button>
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
                <Button type="submit" disabled={loading || savingPolicies}>
                  <Save className="w-3.5 h-3.5" /> {savingPolicies ? 'Saving...' : 'Save Security & Approval Rules'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
