import type { Prisma } from "../../generated/prisma/client.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ForbiddenError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

/** Platform Super Admin dashboard telemetry (isolated from tenant business data). */
export async function getPlatformDashboard() {
  const [
    statusCounts,
    expiringSoonCount,
    totalActiveTenantUsers,
    activeSubscriptions,
    recentCompanies,
    recentAuditLogs,
    supportStats,
  ] = await Promise.all([
    prisma.tenant.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.tenantSubscription.count({
      where: {
        status: "EXPIRING_SOON",
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
    }),
    prisma.user.count({ where: { status: "ACTIVE" } }),
    prisma.tenantSubscription.findMany({
      where: {
        status: { in: ["ACTIVE", "EXPIRING_SOON"] },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
      select: {
        subscriptionPrice: true,
        billingCycle: true,
      },
    }),
    prisma.tenant.findMany({
      orderBy: { registeredAt: "desc" },
      take: 10,
      select: {
        id: true,
        slug: true,
        workspaceCode: true,
        region: true,
        renewalDate: true,
        status: true,
        registeredAt: true,
        activatedAt: true,
        profile: {
          select: {
            displayName: true,
            legalName: true,
            currency: true,
            currencySymbol: true,
          },
        },
        subscription: {
          select: {
            planName: true,
            billingCycle: true,
            subscriptionPrice: true,
            enabledModules: true,
            renewalDate: true,
            status: true,
          },
        },
        _count: { select: { users: { where: { status: "ACTIVE" } } } },
      },
    }),
    prisma.platformAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        category: true,
        outcome: true,
        action: true,
        entityType: true,
        entityId: true,
        reason: true,
        createdAt: true,
        platformAdmin: { select: { id: true, fullName: true, email: true } },
        targetTenant: {
          select: {
            id: true,
            workspaceCode: true,
            profile: { select: { displayName: true } },
          },
        },
      },
    }),
    prisma.supportAccessRequest.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);

  const countsMap = new Map(statusCounts.map((s) => [s.status, s._count._all]));
  const activeCompanies = countsMap.get("ACTIVE") ?? 0;
  const trialCompanies = countsMap.get("TRIAL") ?? 0;
  const pendingCompanies = countsMap.get("PENDING") ?? 0;
  const suspendedCompanies = countsMap.get("SUSPENDED") ?? 0;
  const closedCompanies = countsMap.get("CLOSED") ?? 0;

  const mrrTotal = Number(
    activeSubscriptions
      .reduce((sum, s) => {
        const price = Number(s.subscriptionPrice);
        return sum + (s.billingCycle === "ANNUAL" ? price / 12 : price);
      }, 0)
      .toFixed(2)
  );

  const supportMap = new Map(supportStats.map((s) => [s.status, s._count._all]));
  const pendingSupportCount = supportMap.get("PENDING_APPROVAL") ?? 0;
  const activeSupportCount = supportMap.get("ACTIVE") ?? 0;
  const supportAccessQueueCount = Array.from(supportMap.values()).reduce((a, b) => a + b, 0);

  return {
    environment: "platform" as const,
    dashboardView: "PLATFORM_SUPER_ADMIN" as const,
    kpis: {
      totalCompanies:
        activeCompanies + trialCompanies + pendingCompanies + suspendedCompanies + closedCompanies,
      activeCompanies,
      trialCompanies,
      expiringSoonCount,
      pendingCompanies,
      suspendedCompanies,
      closedCompanies,
      totalActiveTenantUsers,
      mrrTotal,
      supportAccessQueueCount,
      pendingSupportCount,
      activeSupportCount,
    },
    recentCompanies: recentCompanies.map((c) => {
      const enabledModules = Array.isArray(c.subscription?.enabledModules)
        ? (c.subscription.enabledModules as string[])
        : [];
      const displayStatus =
        c.status === "SUSPENDED"
          ? "Suspended"
          : c.status === "CLOSED"
          ? "Closed"
          : c.status === "PENDING"
          ? "Pending"
          : c.subscription?.status === "EXPIRING_SOON"
          ? "Expiring Soon"
          : c.status === "TRIAL" || c.subscription?.status === "TRIAL"
          ? "Trial"
          : "Active";

      return {
        id: c.id,
        slug: c.slug,
        code: c.workspaceCode,
        workspaceCode: c.workspaceCode,
        name: c.profile?.displayName ?? c.slug,
        displayName: c.profile?.displayName ?? c.slug,
        legalName: c.profile?.legalName ?? null,
        region: c.region,
        status: c.status,
        displayStatus,
        currency: c.profile?.currency ?? "USD",
        currencySymbol: c.profile?.currencySymbol ?? "$",
        planName: c.subscription?.planName ?? "Starter",
        mrr: c.subscription ? Number(c.subscription.subscriptionPrice) : 0,
        activeUsers: c._count.users,
        userCount: c._count.users,
        enabledModulesCount: enabledModules.length,
        renewalDate: c.subscription?.renewalDate ?? c.renewalDate,
        registeredAt: c.registeredAt,
        activatedAt: c.activatedAt,
      };
    }),
    recentAuditLogs,
  };
}

function hasAnyPermission(ctx: TenantRequestContext, codes: readonly string[]): boolean {
  return codes.some((c) => ctx.permissions.has(c));
}

function canViewField(ctx: TenantRequestContext, module: string, fieldCode: string): boolean {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) return true;
  return ctx.fieldPermissions.some(
    (fp) => fp.module === module && fp.fieldCode === fieldCode && fp.canView
  );
}

function hasCompanyScope(ctx: TenantRequestContext, modules: readonly string[]): boolean {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) return true;
  return ctx.dataScopes.some(
    (s) => s.scopeType === "COMPANY" && (s.module === "*" || modules.includes(s.module))
  );
}

function getScopedBranchIds(ctx: TenantRequestContext, modules: readonly string[]): string[] {
  return Array.from(
    new Set(
      ctx.dataScopes
        .filter(
          (s) =>
            s.scopeType === "BRANCH" &&
            s.scopeReferenceId &&
            (s.module === "*" || modules.includes(s.module))
        )
        .map((s) => s.scopeReferenceId!)
    )
  );
}

/**
 * Role- and scope-filtered dashboard for Tenant Users (#2–#8).
 * Returns only the KPI sections authorized by the authenticated user's RBAC profile.
 */
export async function getTenantDashboard(ctx: TenantRequestContext, requestedBranchId?: string) {
  const { tenantId, userId } = ctx;

  const [tenant, currentUser, allActiveBranches] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        id: true,
        slug: true,
        status: true,
        profile: {
          select: {
            displayName: true,
            legalName: true,
            currency: true,
            timezone: true,
            locale: true,
          },
        },
        branding: {
          select: {
            primaryColor: true,
            secondaryColor: true,
            accentColor: true,
            logoFileId: true,
            faviconFileId: true,
          },
        },
      },
    }),
    prisma.user.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: userId } },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        designation: true,
        branchId: true,
        storeId: true,
        status: true,
      },
    }),
    prisma.branch.findMany({
      where: { tenantId, status: "ACTIVE" },
      orderBy: [{ isHeadOffice: "desc" }, { branchCode: "asc" }],
      select: {
        id: true,
        branchCode: true,
        branchName: true,
        isHeadOffice: true,
      },
    }),
  ]);

  const companyWideDashboard = hasCompanyScope(ctx, ["dashboard", "org", "users"]);
  const scopedBranchIds = getScopedBranchIds(ctx, ["dashboard", "org", "users", "leads", "sales"]);

  const accessibleBranches = companyWideDashboard
    ? allActiveBranches
    : scopedBranchIds.length > 0
      ? allActiveBranches.filter((b) => scopedBranchIds.includes(b.id))
      : currentUser.branchId
        ? allActiveBranches.filter((b) => b.id === currentUser.branchId)
        : [];

  if (requestedBranchId) {
    const existsInTenant = allActiveBranches.some((b) => b.id === requestedBranchId);
    if (!existsInTenant) {
      throw new BadRequestError("Referenced branch does not belong to this tenant");
    }
    const allowed = accessibleBranches.some((b) => b.id === requestedBranchId);
    if (!allowed) {
      throw new ForbiddenError("Requested branch is outside your authorized scope");
    }
  }

  const activeBranchFilter = requestedBranchId ?? undefined;

  // 1. Organization & Employees section
  let organizationSection: {
    branchesCount: number | null;
    storesCount: number | null;
    warehousesCount: number | null;
    activeEmployeesCount: number | null;
  } | null = null;

  if (hasAnyPermission(ctx, ["org:read", "users:read"])) {
    const canReadOrg = ctx.permissions.has("org:read");
    const canReadUsers = ctx.permissions.has("users:read");
    const branchIdFilter =
      activeBranchFilter ??
      (companyWideDashboard
        ? undefined
        : scopedBranchIds.length > 0
          ? { in: scopedBranchIds }
          : currentUser.branchId ?? undefined);

    const [branchesCount, storesCount, warehousesCount, activeEmployeesCount] = await Promise.all([
      canReadOrg
        ? prisma.branch.count({
            where: {
              tenantId,
              status: "ACTIVE",
              ...(branchIdFilter ? { id: branchIdFilter } : {}),
            },
          })
        : Promise.resolve(null),
      canReadOrg
        ? prisma.store.count({
            where: {
              tenantId,
              status: "ACTIVE",
              ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
            },
          })
        : Promise.resolve(null),
      canReadOrg
        ? prisma.warehouse.count({
            where: {
              tenantId,
              status: "ACTIVE",
              ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
            },
          })
        : Promise.resolve(null),
      canReadUsers
        ? prisma.user.count({
            where: {
              tenantId,
              status: "ACTIVE",
              ...(branchIdFilter ? { branchId: branchIdFilter } : {}),
            },
          })
        : Promise.resolve(null),
    ]);

    organizationSection = {
      branchesCount,
      storesCount,
      warehousesCount,
      activeEmployeesCount,
    };
  }

  // 2. CRM Leads section
  let leadsSection: {
    totalLeads: number;
    byStatus: Record<string, number>;
    recentLeads: Array<{
      id: string;
      leadCode: string;
      leadName: string;
      companyName: string | null;
      status: string;
      createdAt: Date;
    }>;
  } | null = null;

  if (ctx.permissions.has("leads:read")) {
    const leadCompany = hasCompanyScope(ctx, ["leads", "sales"]);
    const leadBranches = getScopedBranchIds(ctx, ["leads", "sales"]);
    const leadWhere: Prisma.LeadWhereInput = {
      tenantId,
      ...(activeBranchFilter ? { branchId: activeBranchFilter } : {}),
      ...(!leadCompany && !activeBranchFilter
        ? leadBranches.length > 0
          ? { OR: [{ branchId: { in: leadBranches } }, { assignedEmployeeId: userId }] }
          : { OR: [{ assignedEmployeeId: userId }, { createdByUserId: userId }] }
        : {}),
    };

    const [grouped, recentLeads] = await Promise.all([
      prisma.lead.groupBy({
        by: ["status"],
        where: leadWhere,
        _count: { _all: true },
      }),
      prisma.lead.findMany({
        where: leadWhere,
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          leadCode: true,
          leadName: true,
          companyName: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    const byStatus: Record<string, number> = {
      NEW: 0,
      INTERESTED: 0,
      QUALIFIED: 0,
      CONVERTED: 0,
      LOST: 0,
    };
    let totalLeads = 0;
    for (const row of grouped) {
      byStatus[row.status] = row._count._all;
      totalLeads += row._count._all;
    }

    leadsSection = { totalLeads, byStatus, recentLeads };
  }

  // 3. Calendar & Targets section
  let calendarAndTargetsSection: {
    upcomingMeetingsCount: number | null;
    upcomingEventsCount: number | null;
    pendingRemindersCount: number | null;
    activeTargetsCount: number | null;
  } | null = null;

  if (hasAnyPermission(ctx, ["calendar:read", "targets:read"])) {
    const now = new Date();
    const canCal = ctx.permissions.has("calendar:read");
    const canTargets = ctx.permissions.has("targets:read");
    const calCompany = hasCompanyScope(ctx, ["calendar"]);
    const targetCompany = hasCompanyScope(ctx, ["targets", "sales"]);

    const [upcomingMeetingsCount, upcomingEventsCount, pendingRemindersCount, activeTargetsCount] =
      await Promise.all([
        canCal
          ? prisma.meeting.count({
              where: {
                tenantId,
                status: "SCHEDULED",
                startAt: { gte: now },
                ...(!calCompany
                  ? { OR: [{ ownerUserId: userId }, { attendees: { some: { userId } } }] }
                  : {}),
              },
            })
          : Promise.resolve(null),
        canCal
          ? prisma.calendarEvent.count({
              where: {
                tenantId,
                status: "SCHEDULED",
                startAt: { gte: now },
                ...(!calCompany
                  ? {
                      OR: [
                        { visibility: "COMPANY" },
                        { ownerUserId: userId },
                        { attendees: { some: { userId } } },
                      ],
                    }
                  : {}),
              },
            })
          : Promise.resolve(null),
        canCal
          ? prisma.reminder.count({
              where: { tenantId, userId, status: "PENDING" },
            })
          : Promise.resolve(null),
        canTargets
          ? prisma.salesTarget.count({
              where: {
                tenantId,
                status: "ACTIVE",
                ...(!targetCompany
                  ? {
                      assignments: {
                        some: {
                          OR: [
                            { assignedUserId: userId },
                            ...(currentUser.branchId ? [{ branchId: currentUser.branchId }] : []),
                            ...(currentUser.storeId ? [{ storeId: currentUser.storeId }] : []),
                          ],
                        },
                      },
                    }
                  : {}),
              },
            })
          : Promise.resolve(null),
      ]);

    calendarAndTargetsSection = {
      upcomingMeetingsCount,
      upcomingEventsCount,
      pendingRemindersCount,
      activeTargetsCount,
    };
  }

  // 4. Catalog & Inventory section
  let catalogAndInventorySection: {
    productsCount: number | null;
    variantsCount: number | null;
    stockUnitsOnHand: string | null;
    stockValuation: string | null;
  } | null = null;

  if (hasAnyPermission(ctx, ["catalog:read", "inventory:read"])) {
    const canCatalog = ctx.permissions.has("catalog:read");
    const canInventory = ctx.permissions.has("inventory:read");
    const canSeeCost = canViewField(ctx, "inventory", "unitCost");

    const [productsCount, variantsCount, stockRows] = await Promise.all([
      canCatalog ? prisma.product.count({ where: { tenantId, status: "ACTIVE" } }) : Promise.resolve(null),
      canCatalog
        ? prisma.productVariant.count({ where: { tenantId, status: "ACTIVE" } })
        : Promise.resolve(null),
      canInventory
        ? prisma.stockBalance.findMany({
            where: {
              tenantId,
              ...(activeBranchFilter
                ? {
                    OR: [
                      { warehouse: { branchId: activeBranchFilter } },
                      { store: { branchId: activeBranchFilter } },
                    ],
                  }
                : {}),
            },
            select: {
              onHandQuantity: true,
              ...(canSeeCost
                ? { productVariant: { select: { purchasePrice: true } } }
                : {}),
            },
          })
        : Promise.resolve(null),
    ]);

    let stockUnitsOnHand: string | null = null;
    let stockValuation: string | null = null;
    if (stockRows) {
      let units = 0;
      let valuation = 0;
      for (const row of stockRows) {
        const qty = Number(row.onHandQuantity);
        units += qty;
        if (canSeeCost && "productVariant" in row && row.productVariant) {
          valuation += qty * Number((row.productVariant as { purchasePrice: Prisma.Decimal }).purchasePrice);
        }
      }
      stockUnitsOnHand = units.toFixed(3);
      stockValuation = canSeeCost ? valuation.toFixed(2) : null;
    }

    catalogAndInventorySection = {
      productsCount,
      variantsCount,
      stockUnitsOnHand,
      stockValuation,
    };
  }

  // 5. Sales, Billing & POS section
  let salesAndBillingSection: {
    quotationsCount: number | null;
    salesOrdersCount: number | null;
    unpaidInvoicesCount: number | null;
    receivablesOutstanding: string | null;
    todayPosSalesTotal: string | null;
    todayPosTransactionsCount: number | null;
  } | null = null;

  if (hasAnyPermission(ctx, ["sales:read", "billing:read", "pos:read"])) {
    const canSales = ctx.permissions.has("sales:read");
    const canBilling = ctx.permissions.has("billing:read");
    const canPos = ctx.permissions.has("pos:read");
    const salesCompany = hasCompanyScope(ctx, ["sales"]);
    const billingCompany = hasCompanyScope(ctx, ["billing"]);
    const posCompany = hasCompanyScope(ctx, ["pos"]);

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);

    const [quotationsCount, salesOrdersCount, unpaidInvoicesAgg, posAgg] = await Promise.all([
      canSales
        ? prisma.quotation.count({
            where: {
              tenantId,
              ...(activeBranchFilter ? { branchId: activeBranchFilter } : {}),
              ...(!salesCompany && !activeBranchFilter ? { createdByUserId: userId } : {}),
            },
          })
        : Promise.resolve(null),
      canSales
        ? prisma.salesOrder.count({
            where: {
              tenantId,
              ...(activeBranchFilter ? { branchId: activeBranchFilter } : {}),
              ...(!salesCompany && !activeBranchFilter ? { createdByUserId: userId } : {}),
            },
          })
        : Promise.resolve(null),
      canBilling
        ? prisma.invoice.aggregate({
            where: {
              tenantId,
              status: { in: ["UNPAID", "PARTIALLY_PAID", "OVERDUE"] },
              ...(activeBranchFilter ? { branchId: activeBranchFilter } : {}),
              ...(!billingCompany && !activeBranchFilter ? { createdByUserId: userId } : {}),
            },
            _count: { _all: true },
            _sum: { balanceAmount: true },
          })
        : Promise.resolve(null),
      canPos
        ? prisma.storeSale.aggregate({
            where: {
              tenantId,
              status: "COMPLETED",
              saleDate: { gte: startOfToday },
              ...(activeBranchFilter ? { branchId: activeBranchFilter } : {}),
              ...(!posCompany && !activeBranchFilter ? { employeeId: userId } : {}),
            },
            _count: { _all: true },
            _sum: { totalAmount: true },
          })
        : Promise.resolve(null),
    ]);

    salesAndBillingSection = {
      quotationsCount,
      salesOrdersCount,
      unpaidInvoicesCount: unpaidInvoicesAgg ? unpaidInvoicesAgg._count._all : null,
      receivablesOutstanding: unpaidInvoicesAgg
        ? (unpaidInvoicesAgg._sum.balanceAmount ?? 0).toString()
        : null,
      todayPosSalesTotal: posAgg ? (posAgg._sum.totalAmount ?? 0).toString() : null,
      todayPosTransactionsCount: posAgg ? posAgg._count._all : null,
    };
  }

  // 6. Recent Audit Logs section
  let recentAuditLogs: Array<{
    id: string;
    action: string;
    module: string;
    entityType: string;
    entityId: string | null;
    createdAt: Date;
    user: { id: string; firstName: string; lastName: string; email: string } | null;
  }> | null = null;

  if (ctx.permissions.has("audit:read") || ctx.roleCodes.includes("ACCOUNTANT")) {
    recentAuditLogs = await prisma.tenantAuditLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        action: true,
        module: true,
        entityType: true,
        entityId: true,
        createdAt: true,
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });
  }

  const unreadNotificationsCount = ctx.permissions.has("notifications:read")
    ? await prisma.notification.count({
        where: { tenantId, userId, isRead: false },
      })
    : 0;

  return {
    environment: "tenant" as const,
    dashboardView: ctx.roleCodes[0] ?? "EMPLOYEE",
    tenant,
    user: {
      ...currentUser,
      fullName: `${currentUser.firstName} ${currentUser.lastName}`.trim(),
    },
    roles: ctx.roleCodes,
    permissions: Array.from(ctx.permissions),
    fieldPermissions: ctx.fieldPermissions,
    dataScopes: ctx.dataScopes,
    accessibleBranches,
    selectedBranchId: requestedBranchId ?? null,
    sections: {
      organization: organizationSection,
      leads: leadsSection,
      calendarAndTargets: calendarAndTargetsSection,
      catalogAndInventory: catalogAndInventorySection,
      salesAndBilling: salesAndBillingSection,
      recentAuditLogs,
      notifications: { unreadCount: unreadNotificationsCount },
    },
  };
}
