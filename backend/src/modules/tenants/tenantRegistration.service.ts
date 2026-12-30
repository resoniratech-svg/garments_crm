import crypto from "node:crypto";
import { ConflictError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  getRefreshExpiryDate,
  hashPassword,
  hashToken,
  signTenantTokenPair,
} from "../../lib/security.js";
import { provisionTenantSystemRoles, resolveUserAuthorization } from "../rbac/rbac.service.js";
import type { ClientMeta } from "../platform/platformAuth.service.js";

export interface RegisterTenantInput {
  company: {
    slug: string;
    workspaceCode?: string;
    displayName: string;
    legalName?: string | null;
    sectorDescriptor?: string | null;
    region?: string | null;
    email?: string | null;
    phone?: string | null;
    website?: string | null;
    taxRegistrationNumber?: string | null;
    currency?: string;
    currencySymbol?: string;
    timezone?: string;
    dateFormat?: string;
    locale?: string;
  };
  superAdmin: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    password: string;
    employeeCode?: string | null;
    designation?: string | null;
  };
}

/**
 * Registers a new independent tenant company, provisions all 7 tenant system roles,
 * creates the initial Company Super Admin user, and returns an active session.
 */
export async function registerTenant(input: RegisterTenantInput, meta: ClientMeta) {
  const normalizedSlug = input.company.slug.trim().toLowerCase();
  const normalizedWorkspaceCode = (
    input.company.workspaceCode?.trim() || normalizedSlug
  ).toUpperCase();

  const existingTenant = await prisma.tenant.findFirst({
    where: {
      OR: [{ slug: normalizedSlug }, { workspaceCode: normalizedWorkspaceCode }],
    },
    select: { id: true, slug: true, workspaceCode: true },
  });
  if (existingTenant) {
    throw new ConflictError(
      existingTenant.slug === normalizedSlug
        ? "A company with this slug is already registered"
        : "A company with this workspace code is already registered"
    );
  }

  const passwordHash = await hashPassword(input.superAdmin.password);
  const now = new Date();
  const sessionId = crypto.randomUUID();
  const currency = input.company.currency ?? "USD";
  const currencySymbol =
    input.company.currencySymbol ??
    (currency === "INR" ? "₹" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : "$");

  const created = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        slug: normalizedSlug,
        workspaceCode: normalizedWorkspaceCode,
        region: input.company.region ?? null,
        status: "ACTIVE",
        registeredAt: now,
        activatedAt: now,
      },
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        region: true,
        status: true,
        registeredAt: true,
        activatedAt: true,
      },
    });

    const profile = await tx.tenantProfile.create({
      data: {
        tenantId: tenant.id,
        displayName: input.company.displayName,
        legalName: input.company.legalName ?? null,
        sectorDescriptor: input.company.sectorDescriptor ?? null,
        email: input.company.email ?? null,
        phone: input.company.phone ?? null,
        website: input.company.website ?? null,
        taxRegistrationNumber: input.company.taxRegistrationNumber ?? null,
        currency,
        currencySymbol,
        timezone: input.company.timezone ?? "UTC",
        dateFormat: input.company.dateFormat ?? "MMM DD, YYYY",
        locale: input.company.locale ?? "en-US",
      },
      select: {
        id: true,
        displayName: true,
        legalName: true,
        sectorDescriptor: true,
        email: true,
        phone: true,
        website: true,
        taxRegistrationNumber: true,
        currency: true,
        currencySymbol: true,
        timezone: true,
        dateFormat: true,
        locale: true,
      },
    });

    const branding = await tx.tenantBranding.create({
      data: {
        tenantId: tenant.id,
      },
      select: {
        id: true,
        logoVariant: true,
        primaryColor: true,
        secondaryColor: true,
        accentColor: true,
        themeConfig: true,
      },
    });

    await tx.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planName: "Starter",
        billingCycle: "MONTHLY",
        subscriptionPrice: 0,
        currency,
        seatsLimit: 25,
        storageLimitGb: 10,
        enabledModules: [
          "crm",
          "customers",
          "calendar",
          "tasks",
          "employees",
          "roles",
          "locations",
          "catalog",
          "inventory",
          "quotations",
          "orders",
          "invoices",
          "payments",
          "returns",
          "targets",
          "analytics",
          "branding",
        ],
        status: "ACTIVE",
      },
    });

    await tx.tenantSetting.create({
      data: { tenantId: tenant.id },
    });

    const rolesByCode = await provisionTenantSystemRoles(tx, tenant.id);
    const superAdminRole = rolesByCode.get("COMPANY_SUPER_ADMIN");
    if (!superAdminRole) {
      throw new Error("Failed to provision COMPANY_SUPER_ADMIN role");
    }

    const user = await tx.user.create({
      data: {
        tenantId: tenant.id,
        employeeCode: input.superAdmin.employeeCode ?? null,
        firstName: input.superAdmin.firstName,
        lastName: input.superAdmin.lastName,
        email: input.superAdmin.email,
        phone: input.superAdmin.phone ?? null,
        passwordHash,
        designation: input.superAdmin.designation ?? "Company Super Admin",
        status: "ACTIVE",
        lastLoginAt: now,
      },
      select: {
        id: true,
        tenantId: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        designation: true,
        status: true,
      },
    });

    await tx.userRole.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        roleId: superAdminRole.id,
        assignedByUserId: user.id,
      },
    });

    await tx.userDataScope.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        scopeType: "COMPANY",
        module: "*",
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        action: "TENANT_REGISTERED",
        module: "tenant",
        entityType: "Tenant",
        entityId: tenant.id,
        newValues: {
          slug: tenant.slug,
          displayName: profile.displayName,
          superAdminEmail: user.email,
        },
        ipAddress: meta.ipAddress,
      },
    });

    return { tenant, profile, branding, user };
  }, { timeout: 15000 });

  const tokens = await signTenantTokenPair(created.user.id, created.tenant.id, sessionId);
  await prisma.userSession.create({
    data: {
      id: sessionId,
      tenantId: created.tenant.id,
      userId: created.user.id,
      refreshTokenHash: hashToken(tokens.refreshToken),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt: getRefreshExpiryDate(),
    },
  });

  const authz = await resolveUserAuthorization(created.tenant.id, created.user.id);

  return {
    tokens,
    tenant: {
      ...created.tenant,
      profile: created.profile,
      branding: created.branding,
    },
    user: created.user,
    roles: authz.roleCodes,
    permissions: Array.from(authz.permissions),
    fieldPermissions: authz.fieldPermissions,
    dataScopes: authz.dataScopes,
  };
}
