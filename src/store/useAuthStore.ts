import { create } from 'zustand';
import { DEFAULT_TENANT } from '@/data/tenants';
import { DEMO_USERS } from '@/data/users';
import { authenticateUser, resolveUserById } from '@/services/authService';
import {
  clearSession,
  loadRememberedEmail,
  loadSession,
  saveRememberedEmail,
  saveSession,
} from '@/services/storage';
import { useCrmStore } from '@/store/useCrmStore';
import { useSalesStore } from '@/store/useSalesStore';
import { EmployeeRecord, TenantConfig } from '@/types/erp';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

interface AuthState {
  currentUser: EmployeeRecord | null;
  activeTenant: TenantConfig | null;
  employees: EmployeeRecord[];
  rememberedEmail: string;
  isHydrated: boolean;
  isLoading: boolean;
  authError: string | null;
  toasts: ToastItem[];

  hydrateSession: () => Promise<void>;
  signIn: (params: {
    identifier: string;
    password: string;
    rememberMe: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  clearError: () => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  currentUser: null,
  activeTenant: null,
  employees: [...DEMO_USERS],
  rememberedEmail: '',
  isHydrated: false,
  isLoading: false,
  authError: null,
  toasts: [],

  hydrateSession: async () => {
    const rememberedEmail = await loadRememberedEmail();
    const saved = await loadSession();
    if (!saved) {
      set({ rememberedEmail, isHydrated: true });
      return;
    }
    await clearSession();
    useCrmStore.getState().clearInMemory();
    useSalesStore.getState().clearInMemory();
    const res = await resolveUserById(saved.userId, saved.tenantId);
    if (!res.ok || !res.user || !res.tenant) {
      set({ rememberedEmail, currentUser: null, activeTenant: null, isHydrated: true });
      return;
    }
    await saveSession(saved);
    await Promise.all([
      useCrmStore.getState().hydrateForTenant(res.tenant.id),
      useSalesStore.getState().hydrateForTenant(res.tenant.id),
    ]);
    set({
      rememberedEmail,
      currentUser: res.user,
      activeTenant: res.tenant,
      isHydrated: true,
    });
  },

  signIn: async ({ identifier, password, rememberMe }) => {
    set({ isLoading: true, authError: null });
    const res = await authenticateUser({ identifier, password });
    if (!res.ok || !res.user || !res.tenant) {
      set({ isLoading: false, authError: res.error ?? 'Authentication failed.' });
      return { ok: false, error: res.error };
    }

    if (rememberMe) {
      await saveSession({
        userId: res.user.id,
        tenantId: res.tenant.id,
        email: res.user.email,
        rememberMe: true,
        createdAt: new Date().toISOString(),
      });
      await saveRememberedEmail(res.user.email);
    } else {
      await clearSession();
      await saveRememberedEmail(null);
    }

    // Clear any previous tenant's in-memory data before hydrating the authenticated tenant
    useCrmStore.getState().clearInMemory();
    useSalesStore.getState().clearInMemory();
    await Promise.all([
      useCrmStore.getState().hydrateForTenant(res.tenant.id),
      useSalesStore.getState().hydrateForTenant(res.tenant.id),
    ]);

    set({
      currentUser: res.user,
      activeTenant: res.tenant,
      rememberedEmail: rememberMe ? res.user.email : '',
      isLoading: false,
      authError: null,
    });

    get().addToast({
      title: `Welcome, ${res.user.name.split(' ')[0]}`,
      description: `${res.user.roleLabel} • ${res.tenant.name}`,
      tone: 'success',
    });

    return { ok: true };
  },

  signOut: async () => {
    await clearSession();
    useCrmStore.getState().clearInMemory();
    useSalesStore.getState().clearInMemory();
    set({
      currentUser: null,
      activeTenant: null,
      authError: null,
    });
    get().addToast({
      title: 'Signed out cleanly',
      description: 'Session ended. Enter your credentials to continue.',
      tone: 'info',
    });
  },

  clearError: () => set({ authError: null }),

  addToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3400);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function getActiveTenantOrDefault(): TenantConfig {
  return useAuthStore.getState().activeTenant ?? DEFAULT_TENANT;
}
