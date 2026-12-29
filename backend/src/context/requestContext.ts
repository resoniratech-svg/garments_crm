import { AsyncLocalStorage } from "node:async_hooks";
import type { DataScopeType, PlatformAdminRole } from "../generated/prisma/enums.js";

export interface EffectiveDataScope {
  module: string;
  scopeType: DataScopeType;
  scopeReferenceId: string | null;
}

export interface EffectiveFieldPermission {
  module: string;
  fieldCode: string;
  canView: boolean;
  canEdit: boolean;
}

export interface PlatformRequestContext {
  actorType: "PLATFORM_ADMIN";
  platformAdminId: string;
  role: PlatformAdminRole;
  sessionId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface TenantRequestContext {
  actorType: "TENANT_USER";
  tenantId: string;
  userId: string;
  sessionId: string;
  roleCodes: string[];
  permissions: Set<string>;
  fieldPermissions: EffectiveFieldPermission[];
  dataScopes: EffectiveDataScope[];
  ipAddress: string | null;
  userAgent: string | null;
}

export type RequestContext = PlatformRequestContext | TenantRequestContext;

const contextStorage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return contextStorage.run(ctx, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return contextStorage.getStore();
}

export function getRequiredTenantContext(): TenantRequestContext {
  const ctx = contextStorage.getStore();
  if (!ctx || ctx.actorType !== "TENANT_USER") {
    throw new Error("Tenant request context is not initialized");
  }
  return ctx;
}
