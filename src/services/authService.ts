import { DEMO_DEFAULT_PASSWORD, DEMO_USERS } from '@/data/users';
import { DEFAULT_TENANT, TENANT_CONFIGS } from '@/data/tenants';
import { isSalesExecutiveRole, isSalesManagerRole } from '@/services/permissions';
import { EmployeeRecord, TenantConfig } from '@/types/erp';

export interface AuthResult {
  ok: boolean;
  error?: string;
  user?: EmployeeRecord;
  tenant?: TenantConfig;
}

/**
 * Auth adapter boundary. Currently authenticates against local Garments CRM mock accounts.
 * When the backend API is ready, swap this implementation with REST calls without changing screens.
 */
export async function authenticateUser(params: {
  identifier: string;
  password: string;
}): Promise<AuthResult> {
  const cleanId = params.identifier.trim().toLowerCase();
  const password = params.password;

  if (!cleanId || !password) {
    return { ok: false, error: 'Please enter your email or username and password.' };
  }

  const matched = DEMO_USERS.find(
    (u) =>
      u.email.toLowerCase() === cleanId ||
      u.username.toLowerCase() === cleanId ||
      u.employeeCode.toLowerCase() === cleanId
  );

  if (!matched) {
    return {
      ok: false,
      error: 'No mobile account found for that email or username. Use Vikram or Siddharth credentials.',
    };
  }

  if (matched.status !== 'active') {
    return {
      ok: false,
      error: `Account "${matched.name}" is inactive. Contact your administrator.`,
    };
  }

  if (!isSalesManagerRole(matched.roleCategory) && !isSalesExecutiveRole(matched.roleCategory)) {
    return {
      ok: false,
      error: 'This role is planned for a future mobile phase (Admin / Super Admin).',
    };
  }

  const validPwd = matched.password ? password === matched.password : password === DEMO_DEFAULT_PASSWORD;
  if (!validPwd) {
    return { ok: false, error: 'Invalid credentials. Please check your email and password.' };
  }

  const tenant = (matched.tenantId && TENANT_CONFIGS[matched.tenantId]) || DEFAULT_TENANT;
  return { ok: true, user: matched, tenant };
}

export async function resolveUserById(userId: string, tenantId: string): Promise<AuthResult> {
  const matched = DEMO_USERS.find((u) => u.id === userId && u.tenantId === tenantId);
  const tenant = TENANT_CONFIGS[tenantId];
  if (!matched || !tenant || matched.status !== 'active') {
    return { ok: false, error: 'Session expired.' };
  }
  return { ok: true, user: matched, tenant };
}
