import React, { useMemo, useState } from 'react';
import { Lock, Search, ShieldAlert } from 'lucide-react';
import {
  DataScope,
  DelegationCeiling,
  ModuleKey,
  PermissionAction,
  PermissionProfile,
  SensitiveField,
  SpecialCapability,
} from '@/types/erp';
import {
  DATA_SCOPE_LABELS,
  DATA_SCOPE_ORDER,
  isCapabilityWithinCeiling,
  isScopeWithin,
  isSensitiveFieldWithinCeiling,
  isWithinDelegationCeiling,
  maxScopeForCeiling,
  PERMISSION_ACTIONS,
  PERMISSION_MATRIX_MODULES,
  SENSITIVE_FIELD_META,
  SPECIAL_CAPABILITY_META,
} from '@/services/permissions';
import { StatusPill } from '@/components/ui/primitives';
import { cn } from '@/components/branding/Logos';

interface PermissionMatrixEditorProps {
  profile: PermissionProfile;
  onChange: (next: PermissionProfile) => void;
  ceiling?: DelegationCeiling;
  actorProfile?: PermissionProfile;
  readOnly?: boolean;
  lockedMessage?: string;
  hideDataScope?: boolean;
  hideSecondarySections?: boolean;
}

export const PermissionMatrixEditor: React.FC<PermissionMatrixEditorProps> = ({
  profile,
  onChange,
  ceiling,
  actorProfile,
  readOnly = false,
  lockedMessage,
  hideDataScope = false,
  hideSecondarySections = false,
}) => {
  const [groupFilter, setGroupFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const groups = useMemo(
    () => ['All', ...Array.from(new Set(PERMISSION_MATRIX_MODULES.map((m) => m.group)))],
    []
  );

  const visibleModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PERMISSION_MATRIX_MODULES.filter((m) => {
      if (groupFilter !== 'All' && m.group !== groupFilter) return false;
      if (q && !m.label.toLowerCase().includes(q) && !m.group.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [groupFilter, search]);

  const isActionLocked = (modKey: ModuleKey, action: PermissionAction): boolean => {
    if (readOnly) return true;
    if (!ceiling) return false;
    const modMeta = PERMISSION_MATRIX_MODULES.find((m) => m.key === modKey);
    if (modMeta?.superAdminReserved) return true;
    const currentGrant = profile.modules[modKey];
    const currentScope = currentGrant?.scope ?? 'own';
    const inCeil = isWithinDelegationCeiling(ceiling, modKey, action, currentScope);
    if (!inCeil) return true;
    if (actorProfile) {
      const actorGrant = actorProfile.modules[modKey];
      if (!actorGrant) return true;
      return !(actorGrant.actions.includes('manage') || actorGrant.actions.includes(action));
    }
    return false;
  };

  const getEffectiveMaxScope = (modKey: ModuleKey): DataScope | null => {
    if (!ceiling) return 'company';
    const ceilScope = maxScopeForCeiling(ceiling, modKey);
    if (!ceilScope) return null;
    if (!actorProfile) return ceilScope;
    const actorScope = actorProfile.modules[modKey]?.scope;
    if (!actorScope) return null;
    return isScopeWithin(ceilScope, actorScope) ? ceilScope : actorScope;
  };

  const toggleAction = (modKey: ModuleKey, action: PermissionAction) => {
    if (isActionLocked(modKey, action)) return;
    const existing = profile.modules[modKey] ?? { actions: [], scope: 'own' as DataScope };
    const has = existing.actions.includes(action);
    const nextActions = has
      ? existing.actions.filter((a) => a !== action)
      : [...existing.actions, action];

    const nextModules = { ...profile.modules };
    if (nextActions.length === 0) {
      delete nextModules[modKey];
    } else {
      const maxS = getEffectiveMaxScope(modKey) ?? 'own';
      const safeScope = isScopeWithin(existing.scope, maxS) ? existing.scope : maxS;
      nextModules[modKey] = { actions: nextActions, scope: safeScope };
    }
    onChange({ ...profile, modules: nextModules });
  };

  const changeScope = (modKey: ModuleKey, scope: DataScope) => {
    if (readOnly) return;
    const maxS = getEffectiveMaxScope(modKey);
    if (maxS && !isScopeWithin(scope, maxS)) return;
    const existing = profile.modules[modKey] ?? { actions: ['view' as PermissionAction], scope };
    onChange({
      ...profile,
      modules: {
        ...profile.modules,
        [modKey]: { ...existing, scope },
      },
    });
  };

  const toggleSensitive = (field: SensitiveField) => {
    if (readOnly) return;
    const allowedByCeil = isSensitiveFieldWithinCeiling(ceiling, field);
    const allowedByActor = actorProfile ? Boolean(actorProfile.sensitiveFields[field]) : true;
    if (!allowedByCeil || !allowedByActor) return;
    onChange({
      ...profile,
      sensitiveFields: {
        ...profile.sensitiveFields,
        [field]: !profile.sensitiveFields[field],
      },
    });
  };

  const toggleCapability = (cap: SpecialCapability) => {
    if (readOnly) return;
    const allowedByCeil = isCapabilityWithinCeiling(ceiling, cap);
    const allowedByActor = actorProfile ? Boolean(actorProfile.specialCapabilities[cap]) : true;
    if (!allowedByCeil || !allowedByActor) return;
    onChange({
      ...profile,
      specialCapabilities: {
        ...profile.specialCapabilities,
        [cap]: !profile.specialCapabilities[cap],
      },
    });
  };

  return (
    <div className="space-y-6">
      {(lockedMessage || ceiling) && (
        <div
          className={cn(
            'rounded-xl border px-4 py-3 flex items-start gap-2.5 text-xs',
            lockedMessage
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-amber-50/80 border-amber-200 text-amber-950'
          )}
        >
          {lockedMessage ? (
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-semibold">
              {lockedMessage ?? 'Delegation Ceiling Active'}
            </p>
            <p className="mt-0.5 opacity-90">
              {lockedMessage
                ? 'Permission editing is disabled for your account.'
                : 'Options marked with a lock are outside your authority ("Above your limit") and cannot be granted.'}
            </p>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-ignore-dirty="true">
        <div className="flex items-center gap-1.5 flex-wrap">
          {groups.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setGroupFilter(grp)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors',
                groupFilter === grp
                  ? 'bg-accent text-white border-accent'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              )}
            >
              {grp}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter modules..."
            className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-accent/25"
          />
        </div>
      </div>

      {/* Modules x Actions Matrix */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                <th className="py-2.5 px-4 min-w-[190px]">Module</th>
                {PERMISSION_ACTIONS.map((act) => (
                  <th key={act} className="py-2.5 px-2 text-center capitalize">
                    {act}
                  </th>
                ))}
                {!hideDataScope && (
                  <th className="py-2.5 px-4 min-w-[175px]">Data Scope</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleModules.map((mod) => {
                const grant = profile.modules[mod.key];
                const maxScope = getEffectiveMaxScope(mod.key);
                const moduleCompletelyLocked = Boolean(ceiling && (!maxScope || mod.superAdminReserved));

                return (
                  <tr
                    key={mod.key}
                    className={cn(
                      'transition-colors',
                      moduleCompletelyLocked ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50/60'
                    )}
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{mod.label}</span>
                        {moduleCompletelyLocked && (
                          <span
                            title="Above your limit"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-600 text-[10px] font-medium"
                          >
                            <Lock className="w-2.5 h-2.5" />
                            Above your limit
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400">{mod.group}</p>
                    </td>

                    {PERMISSION_ACTIONS.map((act) => {
                      const checked = Boolean(grant?.actions.includes(act));
                      const locked = isActionLocked(mod.key, act);
                      return (
                        <td key={act} className="py-2.5 px-2 text-center">
                          <label
                            title={locked ? 'Above your limit' : `${mod.label}: ${act}`}
                            className={cn(
                              'inline-flex items-center justify-center w-6 h-6 rounded-md',
                              locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-slate-100'
                            )}
                          >
                            {locked && !checked ? (
                              <Lock className="w-3 h-3 text-slate-400" />
                            ) : (
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={locked}
                                onChange={() => toggleAction(mod.key, act)}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-accent focus:ring-accent disabled:opacity-50"
                              />
                            )}
                          </label>
                        </td>
                      );
                    })}

                    {!hideDataScope && (
                      <td className="py-2.5 px-4">
                        <select
                          value={grant?.scope ?? 'own'}
                          disabled={readOnly || moduleCompletelyLocked || !grant}
                          onChange={(e) => changeScope(mod.key, e.target.value as DataScope)}
                          title={
                            moduleCompletelyLocked
                              ? 'Above your limit'
                              : 'Select data visibility scope'
                          }
                          className="w-full h-7 px-2 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700 disabled:bg-slate-100 disabled:text-slate-400"
                        >
                          {DATA_SCOPE_ORDER.map((sc) => {
                            const scopeBlocked = Boolean(maxScope && !isScopeWithin(sc, maxScope));
                            return (
                              <option key={sc} value={sc} disabled={scopeBlocked}>
                                {DATA_SCOPE_LABELS[sc]}
                                {scopeBlocked ? ' (Above limit)' : ''}
                              </option>
                            );
                          })}
                        </select>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sensitive Fields & Special Capabilities */}
      {!hideSecondarySections && (
        <>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Sensitive Financial Fields (Separately Controlled)
              </h4>
              {ceiling && (
                <StatusPill tone="warning" hideIcon>
                  Ceiling Enforced
                </StatusPill>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {SENSITIVE_FIELD_META.map((item) => {
                const active = Boolean(profile.sensitiveFields[item.key]);
                const locked =
                  readOnly ||
                  !isSensitiveFieldWithinCeiling(ceiling, item.key) ||
                  (actorProfile ? !actorProfile.sensitiveFields[item.key] : false);

                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={locked}
                    onClick={() => toggleSensitive(item.key)}
                    className={cn(
                      'p-3 rounded-xl border text-left transition-all flex items-start justify-between gap-2',
                      locked
                        ? 'bg-slate-50 border-slate-200 opacity-65 cursor-not-allowed'
                        : active
                        ? 'bg-accent-soft/50 border-accent-border'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        {item.label}
                        {locked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                      </p>
                      <p className="text-[13px] text-slate-600 mt-0.5">
                        {locked ? 'Above your limit' : item.description}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={active}
                      readOnly
                      disabled={locked}
                      className="mt-0.5 rounded border-slate-300 text-accent"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Special Administrative & Operational Capabilities
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SPECIAL_CAPABILITY_META.map((cap) => {
                const active = Boolean(profile.specialCapabilities[cap.key]);
                const locked =
                  readOnly ||
                  !isCapabilityWithinCeiling(ceiling, cap.key) ||
                  (actorProfile ? !actorProfile.specialCapabilities[cap.key] : false);

                return (
                  <button
                    key={cap.key}
                    type="button"
                    disabled={locked}
                    onClick={() => toggleCapability(cap.key)}
                    className={cn(
                      'px-3 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2',
                      locked
                        ? 'bg-slate-50 border-slate-200 opacity-65 cursor-not-allowed'
                        : active
                        ? 'bg-accent-soft/50 border-accent-border'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 flex items-center gap-1.5 truncate">
                        {cap.label}
                        {locked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {locked ? 'Above your limit' : cap.group}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={active}
                      readOnly
                      disabled={locked}
                      className="rounded border-slate-300 text-accent"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
