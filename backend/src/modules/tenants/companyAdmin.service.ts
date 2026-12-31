import type { Prisma } from "../../generated/prisma/client.js";
import type { DataScopeType, DocumentType } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  deletePrivateObject,
  readPrivateObject,
  savePrivateTenantLogo,
} from "../../lib/privateStorage.js";
import { validateOptionalTenantFile } from "../crm/crmShared.js";

function assertCompanySuperAdmin(actor: TenantRequestContext, action: string) {
  if (!actor.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    throw new ForbiddenError(`Only the Company Super Admin can ${action}`);
  }
}

export async function getCompanySettings(actor: TenantRequestContext) {
  const { tenantId } = actor;

  const [tenant, profile, branding, settingsRow, targetSettings, sequences, defaultTax] =
    await Promise.all([
      prisma.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { id: true, slug: true, workspaceCode: true, region: true, status: true },
      }),
      prisma.tenantProfile.findUniqueOrThrow({ where: { tenantId } }),
      prisma.tenantBranding.findUnique({ where: { tenantId } }),
      prisma.tenantSetting.findUnique({ where: { tenantId } }),
      prisma.salesTargetSetting.findUnique({ where: { tenantId } }),
      prisma.documentSequence.findMany({
        where: {
          tenantId,
          branchId: null,
          documentType: { in: ["QUOTATION", "SALES_ORDER", "INVOICE", "PAYMENT"] },
        },
        select: { documentType: true, prefix: true, nextNumber: true },
      }),
      prisma.taxConfiguration.findFirst({
        where: { tenantId, status: "ACTIVE" },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true, name: true, taxCode: true, rate: true },
      }),
    ]);

  const effectiveSettings =
    settingsRow ??
    (await prisma.tenantSetting.create({
      data: { tenantId },
    }));

  const seqMap = new Map(sequences.map((s) => [s.documentType, s.prefix]));

  return {
    tenant,
    branding: {
      name: profile.displayName,
      legalName: profile.legalName,
      sectorDescriptor: profile.sectorDescriptor,
      logoFileId: branding?.logoFileId ?? null,
      logoVariant: branding?.logoVariant ?? "hex",
      primaryColor: branding?.primaryColor ?? null,
      secondaryColor: branding?.secondaryColor ?? null,
      accentColor: branding?.accentColor ?? null,
      theme: branding?.themeConfig ?? null,
    },
    locale: {
      currency: profile.currency,
      currencySymbol: profile.currencySymbol,
      timezone: profile.timezone,
      dateFormat: profile.dateFormat,
      locale: profile.locale,
      taxLabel: defaultTax?.name ?? "GST",
      defaultTaxRate: defaultTax ? Number(defaultTax.rate) : 5,
      workingHours: effectiveSettings.workingHours,
    },
    numbering: {
      quotePrefix: seqMap.get("QUOTATION") ?? "QT-",
      orderPrefix: seqMap.get("SALES_ORDER") ?? "SO-",
      invoicePrefix: seqMap.get("INVOICE") ?? "INV-",
      paymentPrefix: seqMap.get("PAYMENT") ?? "PAY-",
      invoiceFooterNote: effectiveSettings.invoiceFooterNote ?? "",
    },
    rules: {
      quoteApprovalDiscountThreshold: targetSettings
        ? Number(targetSettings.quoteApprovalDiscountThreshold)
        : 5,
      transferRequiresApproval: effectiveSettings.transferRequiresApproval,
      sessionTimeoutMinutes: effectiveSettings.sessionTimeoutMinutes,
      requireMfaForAdmins: effectiveSettings.requireMfaForAdmins,
      attendanceConsentNotice: effectiveSettings.attendanceConsentNotice,
    },
  };
}

export async function updateCompanyBranding(
  actor: TenantRequestContext,
  input: {
    name?: string;
    legalName?: string | null;
    sectorDescriptor?: string | null;
    logoFileId?: string | null;
    logoVariant?: string | null;
    theme?: {
      accent: string;
      accentHover?: string;
      accentSoft?: string;
      accentBorder?: string;
      accentFg?: string;
    } | null;
  }
) {
  assertCompanySuperAdmin(actor, "modify white-label company branding");
  const { tenantId } = actor;

  if (input.logoFileId) {
    await validateOptionalTenantFile(tenantId, input.logoFileId);
  }

  await prisma.$transaction(async (tx) => {
    if (
      input.name !== undefined ||
      input.legalName !== undefined ||
      input.sectorDescriptor !== undefined
    ) {
      await tx.tenantProfile.update({
        where: { tenantId },
        data: {
          ...(input.name !== undefined ? { displayName: input.name.trim() } : {}),
          ...(input.legalName !== undefined
            ? { legalName: input.legalName?.trim() || null }
            : {}),
          ...(input.sectorDescriptor !== undefined
            ? { sectorDescriptor: input.sectorDescriptor?.trim() || null }
            : {}),
        },
      });
    }

    await tx.tenantBranding.upsert({
      where: { tenantId },
      create: {
        tenantId,
        logoFileId: input.logoFileId ?? null,
        logoVariant: input.logoVariant?.trim() || "hex",
        primaryColor: input.theme?.accent ?? null,
        secondaryColor: input.theme?.accentHover ?? null,
        accentColor: input.theme?.accentFg ?? null,
        themeConfig: input.theme ? (input.theme as Prisma.InputJsonValue) : undefined,
      },
      update: {
        ...(input.logoFileId !== undefined ? { logoFileId: input.logoFileId } : {}),
        ...(input.logoVariant !== undefined
          ? { logoVariant: input.logoVariant?.trim() || "hex" }
          : {}),
        ...(input.theme !== undefined
          ? {
              primaryColor: input.theme?.accent ?? null,
              secondaryColor: input.theme?.accentHover ?? null,
              accentColor: input.theme?.accentFg ?? null,
              themeConfig:
                input.theme === null ? undefined : (input.theme as Prisma.InputJsonValue),
            }
          : {}),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "COMPANY_BRANDING_UPDATED",
        module: "Company Settings",
        entityType: "TenantBranding",
        recordRef: "BRANDING",
        changeSummary: "Updated white-label branding and theme tokens.",
        outcome: "Success",
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });
  });

  return getCompanySettings(actor);
}

export async function uploadCompanyLogo(
  actor: TenantRequestContext,
  input: { dataUrl: string; fileName?: string }
) {
  assertCompanySuperAdmin(actor, "upload or update the company logo");
  const { tenantId } = actor;

  const storedMeta = await savePrivateTenantLogo({
    tenantId,
    fileName: input.fileName,
    dataBase64: input.dataUrl,
  });

  const existingBranding = await prisma.tenantBranding.findUnique({
    where: { tenantId },
    select: { logoFileId: true },
  });

  const oldLogo = existingBranding?.logoFileId
    ? await prisma.tenantFile.findUnique({
        where: { tenantId_id: { tenantId, id: existingBranding.logoFileId } },
        select: { id: true, objectKey: true },
      })
    : null;

  await prisma.$transaction(async (tx) => {
    const file = await tx.tenantFile.create({
      data: {
        tenantId,
        uploadedByUserId: actor.userId,
        objectKey: storedMeta.objectKey,
        bucket: storedMeta.bucket,
        storageProvider: storedMeta.storageProvider,
        originalFileName: storedMeta.originalFileName,
        storedFileName: storedMeta.storedFileName,
        mimeType: storedMeta.mimeType,
        sizeBytes: storedMeta.sizeBytes,
        checksum: storedMeta.checksum,
        purpose: "LOGO",
      },
      select: { id: true },
    });

    await tx.tenantBranding.upsert({
      where: { tenantId },
      create: {
        tenantId,
        logoFileId: file.id,
        logoVariant: "hex",
      },
      update: {
        logoFileId: file.id,
      },
    });

    if (oldLogo) {
      await tx.tenantFile.delete({ where: { id: oldLogo.id } });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "COMPANY_LOGO_UPDATED",
        module: "Company Settings",
        entityType: "TenantFile",
        entityId: file.id,
        recordRef: storedMeta.originalFileName,
        changeSummary: `Uploaded company logo (${storedMeta.originalFileName}).`,
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });
  });

  if (oldLogo) {
    await deletePrivateObject(oldLogo.objectKey);
  }

  return getCompanySettings(actor);
}

export async function getCompanyLogoBinary(tenantId: string) {
  const branding = await prisma.tenantBranding.findUnique({
    where: { tenantId },
    select: {
      logoFile: {
        select: { id: true, objectKey: true, mimeType: true, originalFileName: true },
      },
    },
  });

  if (!branding?.logoFile) {
    throw new NotFoundError("Company logo not configured");
  }

  const buffer = await readPrivateObject(branding.logoFile.objectKey);
  return {
    buffer,
    mimeType: branding.logoFile.mimeType,
    fileName: branding.logoFile.originalFileName,
  };
}

export async function deleteCompanyLogo(actor: TenantRequestContext) {
  assertCompanySuperAdmin(actor, "remove the company logo");
  const { tenantId } = actor;

  const existingBranding = await prisma.tenantBranding.findUnique({
    where: { tenantId },
    select: { logoFileId: true },
  });

  if (!existingBranding?.logoFileId) {
    return getCompanySettings(actor);
  }

  const oldLogo = await prisma.tenantFile.findUnique({
    where: { tenantId_id: { tenantId, id: existingBranding.logoFileId } },
    select: { id: true, objectKey: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.tenantBranding.update({
      where: { tenantId },
      data: { logoFileId: null },
    });
    if (oldLogo) {
      await tx.tenantFile.delete({ where: { id: oldLogo.id } });
    }
    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "COMPANY_LOGO_REMOVED",
        module: "Company Settings",
        entityType: "TenantBranding",
        recordRef: "LOGO",
        changeSummary: "Removed uploaded company logo.",
        outcome: "Success",
        ipAddress: actor.ipAddress,
      },
    });
  });

  if (oldLogo) {
    await deletePrivateObject(oldLogo.objectKey);
  }

  return getCompanySettings(actor);
}

export async function updateCompanyPolicies(
  actor: TenantRequestContext,
  input: {
    currency?: string;
    currencySymbol?: string;
    timezone?: string;
    dateFormat?: string;
    taxLabel?: string;
    defaultTaxRate?: number;
    workingHours?: string;
    quotePrefix?: string;
    orderPrefix?: string;
    invoicePrefix?: string;
    paymentPrefix?: string;
    invoiceFooterNote?: string | null;
    quoteApprovalDiscountThreshold?: number;
    transferRequiresApproval?: boolean;
    sessionTimeoutMinutes?: number;
    requireMfaForAdmins?: boolean;
    attendanceConsentNotice?: boolean;
  }
) {
  assertCompanySuperAdmin(actor, "modify company settings and security policies");
  const { tenantId } = actor;

  const symMap: Record<string, string> = {
    INR: "₹",
    USD: "$",
    EUR: "€",
    GBP: "£",
  };

  await prisma.$transaction(async (tx) => {
    if (
      input.currency !== undefined ||
      input.currencySymbol !== undefined ||
      input.timezone !== undefined ||
      input.dateFormat !== undefined
    ) {
      const nextCurr = input.currency?.trim().toUpperCase();
      await tx.tenantProfile.update({
        where: { tenantId },
        data: {
          ...(nextCurr ? { currency: nextCurr } : {}),
          ...(input.currencySymbol !== undefined
            ? { currencySymbol: input.currencySymbol.trim() }
            : nextCurr
            ? { currencySymbol: symMap[nextCurr] ?? "$" }
            : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone.trim() } : {}),
          ...(input.dateFormat !== undefined
            ? { dateFormat: input.dateFormat.trim() }
            : {}),
        },
      });
    }

    await tx.tenantSetting.upsert({
      where: { tenantId },
      create: {
        tenantId,
        workingHours: input.workingHours?.trim() || "09:30 - 18:30",
        invoiceFooterNote: input.invoiceFooterNote?.trim() || null,
        transferRequiresApproval: input.transferRequiresApproval ?? true,
        sessionTimeoutMinutes: input.sessionTimeoutMinutes ?? 60,
        requireMfaForAdmins: input.requireMfaForAdmins ?? false,
        attendanceConsentNotice: input.attendanceConsentNotice ?? true,
        updatedByUserId: actor.userId,
      },
      update: {
        ...(input.workingHours !== undefined
          ? { workingHours: input.workingHours.trim() }
          : {}),
        ...(input.invoiceFooterNote !== undefined
          ? { invoiceFooterNote: input.invoiceFooterNote?.trim() || null }
          : {}),
        ...(input.transferRequiresApproval !== undefined
          ? { transferRequiresApproval: input.transferRequiresApproval }
          : {}),
        ...(input.sessionTimeoutMinutes !== undefined
          ? { sessionTimeoutMinutes: input.sessionTimeoutMinutes }
          : {}),
        ...(input.requireMfaForAdmins !== undefined
          ? { requireMfaForAdmins: input.requireMfaForAdmins }
          : {}),
        ...(input.attendanceConsentNotice !== undefined
          ? { attendanceConsentNotice: input.attendanceConsentNotice }
          : {}),
        updatedByUserId: actor.userId,
      },
    });

    if (input.quoteApprovalDiscountThreshold !== undefined) {
      await tx.salesTargetSetting.upsert({
        where: { tenantId },
        create: {
          tenantId,
          quoteApprovalDiscountThreshold: input.quoteApprovalDiscountThreshold,
        },
        update: {
          quoteApprovalDiscountThreshold: input.quoteApprovalDiscountThreshold,
        },
      });
    }

    if (input.taxLabel !== undefined || input.defaultTaxRate !== undefined) {
      const existingTax = await tx.taxConfiguration.findFirst({
        where: { tenantId, status: "ACTIVE" },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      });
      if (existingTax) {
        await tx.taxConfiguration.update({
          where: { id: existingTax.id },
          data: {
            ...(input.taxLabel !== undefined ? { name: input.taxLabel.trim() } : {}),
            ...(input.defaultTaxRate !== undefined ? { rate: input.defaultTaxRate } : {}),
          },
        });
      } else {
        await tx.taxConfiguration.create({
          data: {
            tenantId,
            name: input.taxLabel?.trim() || "GST",
            taxCode: "DEFAULT_TAX",
            taxType: "GST",
            rate: input.defaultTaxRate ?? 5,
            isDefault: true,
            status: "ACTIVE",
            effectiveFrom: new Date(),
          },
        });
      }
    }

    const prefixUpdates: Array<[DocumentType, string | undefined]> = [
      ["QUOTATION", input.quotePrefix],
      ["SALES_ORDER", input.orderPrefix],
      ["INVOICE", input.invoicePrefix],
      ["PAYMENT", input.paymentPrefix],
    ];
    for (const [docType, prefix] of prefixUpdates) {
      if (!prefix) continue;
      const cleanPrefix = prefix.trim().toUpperCase();
      const existingSeq = await tx.documentSequence.findFirst({
        where: { tenantId, branchId: null, documentType: docType, financialYear: null },
        select: { id: true },
      });
      if (existingSeq) {
        await tx.documentSequence.update({
          where: { id: existingSeq.id },
          data: { prefix: cleanPrefix },
        });
      } else {
        await tx.documentSequence.create({
          data: {
            tenantId,
            branchId: null,
            documentType: docType,
            prefix: cleanPrefix,
            nextNumber: 1,
            numberPadding: 4,
          },
        });
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "COMPANY_POLICIES_UPDATED",
        module: "Company Settings",
        entityType: "TenantSetting",
        recordRef: "POLICIES",
        changeSummary: "Updated localization, numbering, and security policies.",
        outcome: "Success",
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });
  });

  return getCompanySettings(actor);
}

export async function getTenantSubscriptionDetails(actor: TenantRequestContext) {
  assertCompanySuperAdmin(actor, "view workspace subscription and billing");
  const { tenantId } = actor;

  const [subscription, activeUsersCount, changeRequests] = await Promise.all([
    prisma.tenantSubscription.findUnique({ where: { tenantId } }),
    prisma.user.count({ where: { tenantId, status: "ACTIVE" } }),
    prisma.subscriptionChangeRequest.findMany({
      where: { tenantId },
      orderBy: [{ createdAt: "desc" }],
      take: 25,
      include: {
        requestedByUser: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    }),
  ]);

  if (!subscription) {
    throw new NotFoundError("Tenant subscription record not found");
  }

  return {
    subscription: {
      id: subscription.id,
      planName: subscription.planName,
      billingCycle: subscription.billingCycle,
      subscriptionPrice: Number(subscription.subscriptionPrice),
      currency: subscription.currency,
      seatsLimit: subscription.seatsLimit,
      seatsUsed: activeUsersCount,
      storageLimitGb: subscription.storageLimitGb,
      storageUsedGb: Number(subscription.storageUsedGb),
      enabledModules: Array.isArray(subscription.enabledModules)
        ? subscription.enabledModules
        : [],
      renewalDate: subscription.renewalDate,
      status: subscription.status,
    },
    changeRequests: changeRequests.map((r) => ({
      id: r.id,
      currentPlanName: r.currentPlanName,
      requestedPlanName: r.requestedPlanName,
      notes: r.notes,
      status: r.status,
      requestedByName: `${r.requestedByUser.firstName} ${r.requestedByUser.lastName}`.trim(),
      reviewedAt: r.reviewedAt,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt,
    })),
  };
}

export async function createSubscriptionChangeRequest(
  actor: TenantRequestContext,
  input: { requestedPlanName: string; notes?: string | null }
) {
  assertCompanySuperAdmin(actor, "submit subscription plan change requests");
  const { tenantId } = actor;

  const sub = await prisma.tenantSubscription.findUnique({
    where: { tenantId },
    select: { planName: true },
  });
  if (!sub) {
    throw new NotFoundError("Tenant subscription record not found");
  }

  const created = await prisma.$transaction(async (tx) => {
    const req = await tx.subscriptionChangeRequest.create({
      data: {
        tenantId,
        requestedByUserId: actor.userId,
        currentPlanName: sub.planName,
        requestedPlanName: input.requestedPlanName.trim(),
        notes: input.notes?.trim() || null,
        status: "PENDING",
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "SUBSCRIPTION_CHANGE_REQUESTED",
        module: "Subscription",
        entityType: "SubscriptionChangeRequest",
        entityId: req.id,
        recordRef: req.requestedPlanName,
        changeSummary: `Requested plan change from ${sub.planName} to ${req.requestedPlanName}.`,
        outcome: "Success",
        newValues: {
          currentPlanName: sub.planName,
          requestedPlanName: req.requestedPlanName,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return req;
  });

  return created;
}

export async function listAdminManagement(actor: TenantRequestContext) {
  assertCompanySuperAdmin(actor, "manage Company Admin delegation ceilings");
  const { tenantId } = actor;

  const admins = await prisma.user.findMany({
    where: {
      tenantId,
      userRoles: { some: { role: { code: "COMPANY_ADMIN" } } },
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      designation: true,
      status: true,
      branch: { select: { id: true, branchName: true } },
      adminDelegationCeiling: true,
    },
  });

  return admins.map((a) => ({
    id: a.id,
    employeeCode: a.employeeCode,
    fullName: `${a.firstName} ${a.lastName}`.trim(),
    email: a.email,
    phone: a.phone,
    designation: a.designation,
    status: a.status,
    branch: a.branch,
    delegationCeiling: a.adminDelegationCeiling
      ? {
          id: a.adminDelegationCeiling.id,
          maxScope: a.adminDelegationCeiling.maxScope,
          maxModules: a.adminDelegationCeiling.maxModules,
          manageableRoleCodes: a.adminDelegationCeiling.manageableRoleCodes,
          allowedBranchIds: a.adminDelegationCeiling.allowedBranchIds,
          delegatableSensitiveFields: a.adminDelegationCeiling.delegatableSensitiveFields,
          delegatableCapabilities: a.adminDelegationCeiling.delegatableCapabilities,
          note: a.adminDelegationCeiling.note,
          isActive: a.adminDelegationCeiling.isActive,
          updatedAt: a.adminDelegationCeiling.updatedAt,
        }
      : null,
  }));
}

export async function upsertAdminDelegationCeiling(
  actor: TenantRequestContext,
  adminUserId: string,
  input: {
    maxScope: DataScopeType;
    maxModules?: Prisma.InputJsonValue;
    manageableRoleCodes?: string[];
    allowedBranchIds?: string[];
    delegatableSensitiveFields?: Prisma.InputJsonValue;
    delegatableCapabilities?: Prisma.InputJsonValue;
    note?: string | null;
    isActive?: boolean;
  }
) {
  assertCompanySuperAdmin(actor, "configure Company Admin delegation ceilings");
  const { tenantId } = actor;

  const targetAdmin = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: adminUserId } },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      userRoles: { select: { role: { select: { code: true } } } },
    },
  });
  if (!targetAdmin) {
    throw new NotFoundError("Company Admin user not found");
  }
  const hasCompanyAdminRole = targetAdmin.userRoles.some(
    (ur) => ur.role.code === "COMPANY_ADMIN"
  );
  if (!hasCompanyAdminRole) {
    throw new BadRequestError("Delegation ceilings can only be assigned to COMPANY_ADMIN users");
  }

  const allowedBranchIds = Array.from(new Set(input.allowedBranchIds ?? []));
  if (allowedBranchIds.length > 0) {
    const validBranches = await prisma.branch.findMany({
      where: { tenantId, id: { in: allowedBranchIds } },
      select: { id: true },
    });
    if (validBranches.length !== allowedBranchIds.length) {
      throw new BadRequestError("One or more allowedBranchIds do not belong to this tenant");
    }
  }

  const manageableRoleCodes = Array.from(new Set(input.manageableRoleCodes ?? [])).filter(
    (code) => code !== "COMPANY_SUPER_ADMIN" && code !== "COMPANY_ADMIN"
  );

  const saved = await prisma.$transaction(async (tx) => {
    const ceiling = await tx.adminDelegationCeiling.upsert({
      where: { tenantId_adminUserId: { tenantId, adminUserId } },
      create: {
        tenantId,
        adminUserId,
        configuredByUserId: actor.userId,
        maxScope: input.maxScope,
        maxModules: (input.maxModules ?? {}) as Prisma.InputJsonValue,
        manageableRoleCodes,
        allowedBranchIds,
        delegatableSensitiveFields: (input.delegatableSensitiveFields ??
          {}) as Prisma.InputJsonValue,
        delegatableCapabilities: (input.delegatableCapabilities ??
          {}) as Prisma.InputJsonValue,
        note: input.note?.trim() || null,
        isActive: input.isActive ?? true,
      },
      update: {
        configuredByUserId: actor.userId,
        maxScope: input.maxScope,
        ...(input.maxModules !== undefined ? { maxModules: input.maxModules } : {}),
        ...(input.manageableRoleCodes !== undefined ? { manageableRoleCodes } : {}),
        ...(input.allowedBranchIds !== undefined ? { allowedBranchIds } : {}),
        ...(input.delegatableSensitiveFields !== undefined
          ? { delegatableSensitiveFields: input.delegatableSensitiveFields }
          : {}),
        ...(input.delegatableCapabilities !== undefined
          ? { delegatableCapabilities: input.delegatableCapabilities }
          : {}),
        ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "ADMIN_DELEGATION_CEILING_UPDATED",
        module: "Admin Management",
        entityType: "AdminDelegationCeiling",
        entityId: ceiling.id,
        recordRef: `${targetAdmin.firstName} ${targetAdmin.lastName}`.trim(),
        changeSummary: `Updated delegation ceiling (${input.maxScope}, ${manageableRoleCodes.length} roles).`,
        outcome: "Success",
        newValues: {
          adminUserId,
          maxScope: input.maxScope,
          manageableRoleCodes,
          allowedBranchIds,
        } as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return ceiling;
  });

  return saved;
}

export async function listTenantAuditLogs(
  actor: TenantRequestContext,
  filters: {
    q?: string;
    module?: string;
    outcome?: string;
    page?: number;
    pageSize?: number;
  }
) {
  const { tenantId } = actor;
  const q = filters.q?.trim();
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  const where: Prisma.TenantAuditLogWhereInput = {
    tenantId,
    ...(filters.module && filters.module !== "all" ? { module: filters.module } : {}),
    ...(filters.outcome && filters.outcome !== "all" ? { outcome: filters.outcome } : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { module: { contains: q, mode: "insensitive" } },
            { entityType: { contains: q, mode: "insensitive" } },
            { recordRef: { contains: q, mode: "insensitive" } },
            { changeSummary: { contains: q, mode: "insensitive" } },
            { user: { is: { firstName: { contains: q, mode: "insensitive" } } } },
            { user: { is: { lastName: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.tenantAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            userRoles: { select: { role: { select: { name: true, code: true } } } },
          },
        },
      },
    }),
    prisma.tenantAuditLog.count({ where }),
  ]);

  return {
    items: items.map((a) => ({
      id: a.id,
      timestamp: a.createdAt,
      userId: a.userId,
      userName: a.user ? `${a.user.firstName} ${a.user.lastName}`.trim() : "System",
      userRole: a.user?.userRoles[0]?.role.name ?? null,
      module: a.module,
      entityType: a.entityType,
      entityId: a.entityId,
      recordRef: a.recordRef ?? a.entityId ?? null,
      action: a.action,
      changeSummary: a.changeSummary ?? null,
      outcome: a.outcome,
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function listTenantSupportAccessRequests(actor: TenantRequestContext) {
  assertCompanySuperAdmin(actor, "review platform support access requests");

  const items = await prisma.supportAccessRequest.findMany({
    where: { tenantId: actor.tenantId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      requestedByPlatformAdmin: { select: { id: true, fullName: true, email: true } },
    },
  });

  return items.map((r) => ({
    id: r.id,
    requestedBy: r.requestedByPlatformAdmin.fullName,
    requestedByEmail: r.requestedByPlatformAdmin.email,
    reason: r.reason,
    durationMinutes: r.durationMinutes,
    status: r.status,
    grantedAt: r.grantedAt,
    expiresAt: r.expiresAt,
    revokedAt: r.revokedAt,
    createdAt: r.createdAt,
  }));
}

export async function reviewTenantSupportAccessRequest(
  actor: TenantRequestContext,
  requestId: string,
  decision: "APPROVE" | "REJECT" | "REVOKE"
) {
  assertCompanySuperAdmin(actor, "approve or revoke support access requests");
  const { tenantId } = actor;

  const existing = await prisma.supportAccessRequest.findFirst({
    where: { id: requestId, tenantId },
    select: { id: true, status: true, durationMinutes: true },
  });
  if (!existing) {
    throw new NotFoundError("Support access request not found for this tenant");
  }

  const now = new Date();
  if (decision === "APPROVE") {
    if (existing.status !== "PENDING_APPROVAL") {
      throw new BadRequestError("Only pending support requests can be approved");
    }
    const expiresAt = new Date(now.getTime() + existing.durationMinutes * 60_000);
    return prisma.$transaction(async (tx) => {
      const updated = await tx.supportAccessRequest.update({
        where: { id: requestId },
        data: {
          status: "ACTIVE",
          approvedByUserId: actor.userId,
          grantedAt: now,
          expiresAt,
        },
      });
      await tx.tenantAuditLog.create({
        data: {
          tenantId,
          userId: actor.userId,
          action: "SUPPORT_ACCESS_APPROVED",
          module: "Governance",
          entityType: "SupportAccessRequest",
          entityId: requestId,
          recordRef: "SUPPORT",
          changeSummary: `Granted time-boxed support access (${existing.durationMinutes} min).`,
          outcome: "Approved",
          ipAddress: actor.ipAddress,
        },
      });
      return updated;
    });
  }

  if (decision === "REJECT") {
    if (existing.status !== "PENDING_APPROVAL") {
      throw new BadRequestError("Only pending support requests can be rejected");
    }
    return prisma.supportAccessRequest.update({
      where: { id: requestId },
      data: { status: "REJECTED", approvedByUserId: actor.userId },
    });
  }

  if (existing.status !== "ACTIVE" && existing.status !== "PENDING_APPROVAL") {
    throw new BadRequestError("Support access request is already closed");
  }
  return prisma.supportAccessRequest.update({
    where: { id: requestId },
    data: { status: "REVOKED", revokedAt: now },
  });
}
