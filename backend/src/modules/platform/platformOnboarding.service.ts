import type { BillingCycle, TenantStatus } from "../../generated/prisma/client.js";
import { ConflictError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { hashPassword } from "../../lib/security.js";
import { provisionTenantSystemRoles } from "../rbac/rbac.service.js";

export interface PlatformOnboardTenantInput {
  // Step 1 — Company Details
  name: string;
  code: string;
  slug?: string;
  legalName?: string | null;
  sectorDescriptor?: string | null;
  region?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  taxRegistrationNumber?: string | null;
  currency: string;
  currencySymbol: string;
  timezone: string;
  dateFormat: string;
  locale?: string;
  hqBranchName?: string | null;
  hqCity?: string | null;

  // Step 2 — White-Label Branding
  logoVariant?: string | null;
  theme?: {
    accent: string;
    accentHover?: string;
    accentSoft?: string;
    accentBorder?: string;
    accentFg?: string;
  } | null;

  // Step 3 — Plan & Limits
  planName: string;
  billingCycle: "Monthly" | "Annual" | "MONTHLY" | "ANNUAL";
  subscriptionPrice: number;
  seatsLimit: number;
  storageLimitGb: number;
  enabledModules: string[];
  initialStatus?: "ACTIVE" | "TRIAL";
  renewalDate?: string | null;

  // Step 4 — Company Super Admin
  superAdminName?: string;
  superAdminFirstName?: string;
  superAdminLastName?: string;
  superAdminCode?: string | null;
  superAdminEmail: string;
  superAdminPhone?: string | null;
  superAdminPassword: string;
}

function deriveSlug(code: string, explicitSlug?: string): string {
  const base = (explicitSlug?.trim() || code.trim())
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.length >= 3 ? base.slice(0, 100) : `${base || "tenant"}-ws`.slice(0, 100);
}

function splitFullName(
  fullName?: string,
  firstName?: string,
  lastName?: string
): { firstName: string; lastName: string } {
  if (firstName?.trim()) {
    return {
      firstName: firstName.trim().slice(0, 100),
      lastName: (lastName?.trim() || "-").slice(0, 100),
    };
  }
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: "Admin", lastName: "User" };
  }
  if (parts.length === 1) {
    return { firstName: parts[0].slice(0, 100), lastName: "-" };
  }
  return {
    firstName: parts[0].slice(0, 100),
    lastName: parts.slice(1).join(" ").slice(0, 100),
  };
}

function normalizeBillingCycle(cycle: PlatformOnboardTenantInput["billingCycle"]): BillingCycle {
  return cycle.toUpperCase() === "ANNUAL" ? "ANNUAL" : "MONTHLY";
}

function computeDefaultRenewalDate(now: Date, cycle: BillingCycle, explicit?: string | null): Date {
  if (explicit) {
    const parsed = new Date(explicit);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  const next = new Date(now);
  if (cycle === "ANNUAL") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  } else {
    next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

/**
 * Provisions a new isolated tenant workspace from the Platform Super Admin guided onboarding flow
 * (Steps 1–5): company profile, white-label branding, subscription plan & module entitlements,
 * initial HQ branch, all 7 RBAC system roles, and the Company Super Admin user.
 */
export async function onboardTenantByPlatform(
  platformAdminId: string,
  input: PlatformOnboardTenantInput,
  ipAddress: string | null
) {
  const workspaceCode = input.code.trim().toUpperCase();
  const slug = deriveSlug(workspaceCode, input.slug);
  const displayName = input.name.trim();
  const superAdminEmail = input.superAdminEmail.trim().toLowerCase();
  const { firstName, lastName } = splitFullName(
    input.superAdminName,
    input.superAdminFirstName,
    input.superAdminLastName
  );
  const billingCycle = normalizeBillingCycle(input.billingCycle);
  const tenantStatus: TenantStatus = input.initialStatus === "TRIAL" ? "TRIAL" : "ACTIVE";
  const now = new Date();
  const renewalDate = computeDefaultRenewalDate(now, billingCycle, input.renewalDate);
  const trialEndsAt =
    tenantStatus === "TRIAL" ? new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000) : null;

  const existing = await prisma.tenant.findFirst({
    where: {
      OR: [{ workspaceCode }, { slug }],
    },
    select: { id: true, workspaceCode: true, slug: true },
  });

  if (existing) {
    throw new ConflictError(
      existing.workspaceCode === workspaceCode
        ? "A company with this workspace code is already registered"
        : "A company with this slug is already registered"
    );
  }

  const passwordHash = await hashPassword(input.superAdminPassword);
  const primaryColor = input.theme?.accent ?? null;
  const secondaryColor = input.theme?.accentHover ?? null;
  const accentColor = input.theme?.accentFg ?? null;

  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        slug,
        workspaceCode,
        region: input.region?.trim() || null,
        renewalDate,
        status: tenantStatus,
        registeredAt: now,
        activatedAt: tenantStatus === "ACTIVE" ? now : null,
        trialEndsAt,
      },
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        region: true,
        renewalDate: true,
        status: true,
        registeredAt: true,
        activatedAt: true,
        trialEndsAt: true,
      },
    });

    const profile = await tx.tenantProfile.create({
      data: {
        tenantId: tenant.id,
        displayName,
        legalName: input.legalName?.trim() || null,
        sectorDescriptor: input.sectorDescriptor?.trim() || null,
        email: input.email?.trim().toLowerCase() || null,
        phone: input.phone ?? null,
        website: input.website?.trim() || null,
        taxRegistrationNumber: input.taxRegistrationNumber?.trim() || null,
        currency: input.currency.trim().toUpperCase(),
        currencySymbol: input.currencySymbol.trim(),
        timezone: input.timezone.trim(),
        dateFormat: input.dateFormat.trim(),
        locale: input.locale?.trim() || "en-US",
      },
      select: {
        id: true,
        displayName: true,
        legalName: true,
        sectorDescriptor: true,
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
        logoVariant: input.logoVariant?.trim() || "hex",
        primaryColor,
        secondaryColor,
        accentColor,
        themeConfig: input.theme ? (input.theme as object) : undefined,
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

    const subscription = await tx.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planName: input.planName.trim(),
        billingCycle,
        subscriptionPrice: input.subscriptionPrice,
        currency: profile.currency,
        seatsLimit: input.seatsLimit,
        storageLimitGb: input.storageLimitGb,
        enabledModules: input.enabledModules,
        renewalDate,
        status: tenantStatus === "TRIAL" ? "TRIAL" : "ACTIVE",
      },
      select: {
        id: true,
        planName: true,
        billingCycle: true,
        subscriptionPrice: true,
        currency: true,
        seatsLimit: true,
        storageLimitGb: true,
        enabledModules: true,
        renewalDate: true,
        status: true,
      },
    });

    await tx.tenantSetting.create({
      data: { tenantId: tenant.id },
    });

    const hqBranch = await tx.branch.create({
      data: {
        tenantId: tenant.id,
        branchCode: "HQ-001",
        branchName: input.hqBranchName?.trim() || `${displayName} HQ`,
        branchType: "Headquarters",
        city: input.hqCity?.trim() || null,
        isHeadOffice: true,
        status: "ACTIVE",
      },
      select: {
        id: true,
        branchCode: true,
        branchName: true,
        city: true,
        isHeadOffice: true,
      },
    });

    const rolesByCode = await provisionTenantSystemRoles(tx, tenant.id);
    const superAdminRole = rolesByCode.get("COMPANY_SUPER_ADMIN");
    if (!superAdminRole) {
      throw new Error("Failed to provision COMPANY_SUPER_ADMIN role");
    }

    const superAdmin = await tx.user.create({
      data: {
        tenantId: tenant.id,
        branchId: hqBranch.id,
        employeeCode: input.superAdminCode?.trim() || null,
        firstName,
        lastName,
        email: superAdminEmail,
        phone: input.superAdminPhone ?? null,
        passwordHash,
        designation: "Company Super Admin",
        employmentType: "FULL_TIME",
        status: "ACTIVE",
      },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        designation: true,
        branchId: true,
        status: true,
      },
    });

    await tx.userRole.create({
      data: {
        tenantId: tenant.id,
        userId: superAdmin.id,
        roleId: superAdminRole.id,
        assignedByUserId: superAdmin.id,
      },
    });

    await tx.userDataScope.create({
      data: {
        tenantId: tenant.id,
        userId: superAdmin.id,
        scopeType: "COMPANY",
        module: "*",
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: tenant.id,
        userId: superAdmin.id,
        action: "TENANT_ONBOARDED_BY_PLATFORM",
        module: "tenant",
        entityType: "Tenant",
        entityId: tenant.id,
        newValues: {
          slug: tenant.slug,
          workspaceCode: tenant.workspaceCode,
          planName: subscription.planName,
          superAdminEmail: superAdmin.email,
        },
        ipAddress,
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId,
        targetTenantId: tenant.id,
        category: "Onboarding",
        outcome: "Success",
        action: "PLATFORM_TENANT_ONBOARDED",
        entityType: "Tenant",
        entityId: tenant.id,
        newValues: {
          slug: tenant.slug,
          workspaceCode: tenant.workspaceCode,
          displayName: profile.displayName,
          planName: subscription.planName,
          billingCycle: subscription.billingCycle,
          seatsLimit: subscription.seatsLimit,
          status: tenant.status,
        },
        ipAddress,
      },
    });

    return {
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        code: tenant.workspaceCode,
        workspaceCode: tenant.workspaceCode,
        name: profile.displayName,
        legalName: profile.legalName,
        sectorDescriptor: profile.sectorDescriptor,
        region: tenant.region,
        status: tenant.status,
        registeredAt: tenant.registeredAt,
        activatedAt: tenant.activatedAt,
        renewalDate: tenant.renewalDate,
      },
      profile,
      branding,
      subscription: {
        ...subscription,
        subscriptionPrice: Number(subscription.subscriptionPrice),
      },
      hqBranch,
      companySuperAdmin: {
        id: superAdmin.id,
        name: `${superAdmin.firstName} ${superAdmin.lastName}`.trim(),
        firstName: superAdmin.firstName,
        lastName: superAdmin.lastName,
        email: superAdmin.email,
        employeeCode: superAdmin.employeeCode,
        phone: superAdmin.phone,
        designation: superAdmin.designation,
      },
    };
  });
}
