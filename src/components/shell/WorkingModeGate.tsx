import React, { useState } from 'react';
import { Briefcase, LogOut, MapPin, ShieldCheck, Store } from 'lucide-react';
import {
  getAuthorizedModesForUser,
  getAuthorizedStoreIdsForUser,
  useAppStore,
} from '@/store/useAppStore';
import { ResoniraLogoMark } from '@/components/branding/Logos';
import { Button, Card, CardContent, StatusPill } from '@/components/ui/primitives';

export const WorkingModeGate: React.FC = () => {
  const currentUser = useAppStore((s) => s.currentUser);
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const tenant = useAppStore((s) => s.tenants[s.activeTenantId]);
  const stores = useAppStore((s) => s.tenantStores[s.activeTenantId] ?? []);
  const activeWorkingMode = useAppStore((s) => s.activeWorkingMode);
  const setWorkingMode = useAppStore((s) => s.setWorkingMode);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const signOut = useAppStore((s) => s.signOut);

  const [error, setError] = useState<string | null>(null);

  if (!currentUser || !tenant) return null;

  const modes = getAuthorizedModesForUser(currentUser);
  const authStoreIds = getAuthorizedStoreIdsForUser(currentUser, stores);
  const authStores = stores.filter((s) => authStoreIds.includes(s.id));
  const needsStoreOnly = activeWorkingMode === 'IN_HOUSE';

  const handleChooseMode = (mode: 'IN_HOUSE' | 'FIELD') => {
    setError(null);
    const res = setWorkingMode(mode);
    if (!res.ok) {
      setError(res.error ?? 'Unable to switch working mode.');
    }
  };

  const handleChooseStore = (storeId: string) => {
    setError(null);
    const res = setActiveStore(storeId);
    if (!res.ok) {
      setError(res.error ?? 'Unable to select store.');
    }
  };

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col">
      <header className="px-6 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ResoniraLogoMark size={32} />
          <div>
            <span className="text-base font-bold text-slate-900 tracking-tight">
              {tenant.name}
            </span>
            <p className="text-xs text-slate-500">
              {currentUser.name} • {currentUser.roleLabel}
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => void signOut()}>
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <Card className="w-full max-w-xl">
          <CardContent className="p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold text-slate-900">
                  {needsStoreOnly ? 'Select Authorized Store' : 'Select Working Mode'}
                </h1>
                <p className="text-xs text-slate-600 mt-1">
                  {needsStoreOnly
                    ? 'Choose which authorized store counter you are operating in for In-House Sales.'
                    : 'Your Sales Executive profile is authorized for both channels. Choose how you are working now.'}
                </p>
              </div>
              <StatusPill tone="info" hideIcon>
                <ShieldCheck className="w-3 h-3 mr-1 inline" />
                {activeTenantId.toUpperCase()}
              </StatusPill>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            {!needsStoreOnly ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {modes.includes('IN_HOUSE') && (
                  <button
                    type="button"
                    onClick={() => handleChooseMode('IN_HOUSE')}
                    className="p-4 rounded-xl border border-slate-200 bg-white hover:border-accent hover:bg-accent/5 text-left space-y-2 transition-all"
                  >
                    <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                      <Store className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm text-slate-900">In-House Sales</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Store counter POS billing, store stock, returns &amp; showroom orders.
                      </p>
                    </div>
                    <p className="text-[11px] font-medium text-indigo-700">
                      {authStores.length} authorized store{authStores.length === 1 ? '' : 's'}
                    </p>
                  </button>
                )}

                {modes.includes('FIELD') && (
                  <button
                    type="button"
                    onClick={() => handleChooseMode('FIELD')}
                    className="p-4 rounded-xl border border-slate-200 bg-white hover:border-accent hover:bg-accent/5 text-left space-y-2 transition-all"
                  >
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Briefcase className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-bold text-sm text-slate-900">Field Sales</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Leads, customer visits, GPS journeys, quotations &amp; field orders.
                      </p>
                    </div>
                    <p className="text-[11px] font-medium text-emerald-700">
                      Territory &amp; B2B accounts
                    </p>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {authStores.length === 0 ? (
                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-2">
                    <p className="font-semibold">No authorized store assigned</p>
                    <p>
                      Your In-House Sales access does not have an active store assignment yet.
                      Ask your Company Admin to assign at least one store in Employees.
                    </p>
                    {modes.includes('FIELD') && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleChooseMode('FIELD')}
                      >
                        Switch to Field Sales
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {authStores.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleChooseStore(st.id)}
                        className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-accent hover:bg-accent/5 text-left transition-all"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900">{st.name}</span>
                          <span className="text-[11px] font-mono text-slate-500">{st.code}</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {st.city}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {modes.length > 1 && (
                  <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleChooseMode('FIELD')}
                    >
                      Switch to Field Sales instead
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
