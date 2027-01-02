import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { type BackendTenantAuthPayload } from '@/services/authHydration';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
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

type MeResponsePayload = BackendTenantAuthPayload & {
  user: BackendTenantAuthPayload['user'] & {
    lastLoginAt?: string | null;
    createdAt?: string | null;
  };
};

function formatDateTimeDisplay(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMobileDisplay(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `+91 ${digits}` : phone;
}

export const ProfileSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const addToast = useAppStore((s) => s.addToast);
  const updateCurrentUserProfile = useAppStore((s) => s.updateCurrentUserProfile);
  const { user, tenant } = usePermissions();

  const [loading, setLoading] = useState(true);
  const [meData, setMeData] = useState<MeResponsePayload | null>(null);

  const [fullName, setFullName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const loadMe = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<MeResponsePayload>('/auth/me');
      setMeData(res);
      const name =
        res.user.fullName || `${res.user.firstName} ${res.user.lastName}`.trim();
      setFullName(name);
      setPhoneInput(res.user.phone ? formatMobileDisplay(res.user.phone) : '');
    } catch (err) {
      addToast({
        title: 'Unable to load profile',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  if (!user || !tenant) return null;

  const isSuperAdmin =
    Boolean(meData?.roles?.includes('COMPANY_SUPER_ADMIN')) ||
    user.roleCategory === 'company_super_admin';

  const displayName =
    meData?.user.fullName ||
    (meData ? `${meData.user.firstName} ${meData.user.lastName}`.trim() : user.name);
  const displayEmail = meData?.user.email ?? user.email;
  const displayCode = meData?.user.employeeCode || user.employeeCode || '';
  const displayBranch =
    meData?.user.branchName || user.branchName || tenant.branches[0]?.name || 'HQ';
  const displayBranchCity = meData?.user.branchCity;
  const assignedStores = meData?.user.assignedStores ?? [];
  const displayStore =
    assignedStores.length > 0
      ? assignedStores.map((s) => s.storeName).join(', ')
      : meData?.user.storeName || user.storeName || '';
  const displayManager = meData?.user.reportingManagerName || 'Company Owner / Unassigned';
  const displayDesignation = meData?.user.designation || user.designation || user.roleLabel;
  const statusLabel =
    (meData?.user.status ?? user.status).toUpperCase() === 'ACTIVE' ? 'Active' : 'Inactive';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = fullName.trim();
    if (!trimmedName) {
      addToast({ title: 'Full Name is required', tone: 'error' });
      return;
    }

    let phonePayload: string | undefined;
    if (!isSuperAdmin) {
      const digits = phoneInput.replace(/\D/g, '');
      const cleanDigits = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
      if (cleanDigits.length > 0 && cleanDigits.length !== 10) {
        addToast({
          title: 'Invalid Mobile Number',
          description: 'Mobile number must be exactly 10 digits.',
          tone: 'error',
        });
        return;
      }
      if (cleanDigits.length === 10) {
        phonePayload = cleanDigits;
      }
    }

    setSavingProfile(true);
    try {
      const updated = await apiRequest<MeResponsePayload>('/auth/me', {
        method: 'PATCH',
        body: {
          fullName: trimmedName,
          ...(phonePayload !== undefined ? { phone: phonePayload } : {}),
        },
      });
      setMeData(updated);
      const updatedName =
        updated.user.fullName ||
        `${updated.user.firstName} ${updated.user.lastName}`.trim();
      setFullName(updatedName);
      setPhoneInput(updated.user.phone ? formatMobileDisplay(updated.user.phone) : '');
      updateCurrentUserProfile({ name: updatedName });
      addToast({ title: 'Profile updated successfully', tone: 'success' });
    } catch (err) {
      addToast({
        title: 'Failed to update profile',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const passwordRules = [
    { ok: newPassword.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Z]/.test(newPassword), label: '1 uppercase letter' },
    { ok: /[a-z]/.test(newPassword), label: '1 lowercase letter' },
    { ok: /[0-9]/.test(newPassword), label: '1 number' },
    { ok: newPassword.length > 0 && newPassword === confirmPassword, label: 'Passwords match' },
  ];

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      addToast({ title: 'Enter your current password', tone: 'error' });
      return;
    }
    if (passwordRules.some((r) => !r.ok)) {
      addToast({
        title: 'Password requirements not met',
        description: 'Check all password rules and make sure passwords match.',
        tone: 'error',
      });
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast({
        title: 'Password updated',
        description: 'Your account password has been changed successfully.',
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Password update failed',
        description: err instanceof ApiError ? err.message : 'Unable to change password',
        tone: 'error',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: tenant.name, to: '/dashboard' },
          { label: 'Account' },
          { label: 'Profile Settings' },
        ]}
        title="Profile Settings"
        description="View your entered account details and manage your login password."
        badge={<StatusPill tone="accent">{user.roleLabel}</StatusPill>}
        onNavigate={(to) => navigate(to)}
      />

      {/* Profile Header Summary */}
      <Card>
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-accent text-white text-lg font-bold flex items-center justify-center shrink-0">
              {user.avatarInitials}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-900 truncate">{displayName}</h2>
                <StatusPill tone={statusLabel === 'Active' ? 'success' : 'danger'}>
                  {statusLabel}
                </StatusPill>
              </div>
              <p className="text-xs text-slate-500 truncate mt-0.5">{displayEmail}</p>
              <div className="flex items-center gap-2 flex-wrap mt-2">
                <StatusPill tone="accent" hideIcon>
                  {user.roleLabel}
                </StatusPill>
                {displayCode && (
                  <StatusPill tone="neutral" hideIcon>
                    <span className="font-mono">{displayCode}</span>
                  </StatusPill>
                )}
                <StatusPill tone="neutral" hideIcon>
                  {tenant.name} ({tenant.code})
                </StatusPill>
              </div>
            </div>
          </div>

          {isSuperAdmin && (
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate('/company-settings')}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Company Settings
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {loading ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            Loading profile details...
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Entered Account Details */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <UserCog className="w-4 h-4 text-accent" />
                  {isSuperAdmin ? 'Entered Onboarding Details' : 'Entered Employee Details'}
                </CardTitle>
                <CardDescription>
                  {isSuperAdmin
                    ? 'Details entered while setting up your Company Super Admin account.'
                    : 'Details entered when your employee login was created.'}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 text-sm">
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {isSuperAdmin ? 'Employee Code' : 'Employee ID'}
                    </label>
                    <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-700 font-mono flex items-center">
                      {displayCode || 'Not assigned'}
                    </div>
                  </div>
                  <div className={isSuperAdmin ? 'sm:col-span-2' : ''}>
                    <label className="block font-semibold text-slate-700 mb-1">Work Email</label>
                    <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-700 flex items-center break-all">
                      {displayEmail}
                    </div>
                  </div>
                  {!isSuperAdmin && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Mobile Number
                      </label>
                      <input
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const digits = raw.startsWith('+91')
                            ? raw.slice(3).replace(/\D/g, '').slice(0, 10)
                            : raw.replace(/\D/g, '').replace(/^91/, '').slice(0, 10);
                          setPhoneInput(digits ? `+91 ${digits}` : '');
                        }}
                        placeholder="+91 9876543210"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-900"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <h3 className="text-[12.5px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    Workspace & Role Assignment
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">Company Name</span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                        {tenant.name}
                      </div>
                    </div>
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">
                        Workspace Code
                      </span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 font-mono flex items-center">
                        {tenant.code}
                      </div>
                    </div>
                    {isSuperAdmin && tenant.legalName && tenant.legalName !== tenant.name && (
                      <div className="sm:col-span-2">
                        <span className="block font-semibold text-slate-700 mb-1">Legal Name</span>
                        <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                          {tenant.legalName}
                        </div>
                      </div>
                    )}
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">
                        {isSuperAdmin ? 'HQ Branch' : 'Branch / Location'}
                      </span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                        {displayBranch}
                        {displayBranchCity ? `, ${displayBranchCity}` : ''}
                      </div>
                    </div>
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">Access Role</span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                        {user.roleLabel}
                      </div>
                    </div>
                    {!isSuperAdmin && (
                      <>
                        <div>
                          <span className="block font-semibold text-slate-700 mb-1">
                            Designation
                          </span>
                          <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                            {displayDesignation}
                          </div>
                        </div>
                        <div>
                          <span className="block font-semibold text-slate-700 mb-1">
                            Reporting Manager
                          </span>
                          <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                            {displayManager}
                          </div>
                        </div>
                        {displayStore && (
                          <div className="sm:col-span-2">
                            <span className="block font-semibold text-slate-700 mb-1">
                              Assigned Store
                            </span>
                            <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-800 flex items-center">
                              {displayStore}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">Last Login</span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-700 text-xs flex items-center">
                        {formatDateTimeDisplay(meData?.user.lastLoginAt)}
                      </div>
                    </div>
                    <div>
                      <span className="block font-semibold text-slate-700 mb-1">
                        Account Created
                      </span>
                      <div className="min-h-9 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-slate-700 text-xs flex items-center">
                        {formatDateTimeDisplay(meData?.user.createdAt)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button type="submit" disabled={savingProfile}>
                    <Check className="w-3.5 h-3.5" />
                    {savingProfile ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Right: Security / Change Password */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-accent" />
                  Account Security
                </CardTitle>
                <CardDescription>
                  Update your login password. Changing your password signs out other active sessions.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleChangePassword} className="space-y-4 text-sm">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Current Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      placeholder="Enter current password"
                      className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">New Password *</label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      placeholder="Enter new password"
                      className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Confirm New Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPw ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="Re-enter new password"
                      className="w-full h-9 pl-3 pr-9 rounded-lg border border-slate-200 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {passwordRules.map((rule) => (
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

                <div className="pt-1 flex justify-end">
                  <Button type="submit" disabled={savingPassword}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {savingPassword ? 'Updating...' : 'Update Password'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
