import type { Prisma } from "../../generated/prisma/client.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { prisma } from "../../lib/prisma.js";
import {
  buildScopedWhere,
  parseIsoDateOnly,
  resolveModuleScopeAccess,
  toIsoDateString,
} from "../crm/crmShared.js";

export interface ReportDateFilters {
  fromDate?: string;
  toDate?: string;
  branchId?: string;
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n");
}

function resolveDateRange(filters: ReportDateFilters) {
  const to = filters.toDate
    ? parseIsoDateOnly(filters.toDate, "toDate")
    : parseIsoDateOnly(new Date().toISOString().slice(0, 10), "toDate");
  const defaultFromDate = new Date(to.getTime() - 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const from = filters.fromDate
    ? parseIsoDateOnly(filters.fromDate, "fromDate")
    : parseIsoDateOnly(defaultFromDate, "fromDate");
  return { from, to };
}

export async function getReportsOverview(
  actor: TenantRequestContext,
  filters: ReportDateFilters
) {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "reports", ["sales", "crm"]);
  const { from, to } = resolveDateRange(filters);

  const branchConstraint: { branchId?: string | { in: string[] } } = filters.branchId
    ? { branchId: filters.branchId }
    : scope.level === "BRANCH" && scope.branchIds.length > 0
    ? { branchId: { in: scope.branchIds } }
    : {};

  const orderWhere: Prisma.SalesOrderWhereInput = {
    tenantId,
    orderDate: { gte: from, lte: to },
    status: { in: ["CONFIRMED", "PARTIALLY_FULFILLED", "FULFILLED"] },
    ...branchConstraint,
  };

  const quoteWhere: Prisma.QuotationWhereInput = {
    tenantId,
    quotationDate: { gte: from, lte: to },
    ...branchConstraint,
  };

  const invoiceWhere: Prisma.InvoiceWhereInput = {
    tenantId,
    issueDate: { gte: from, lte: to },
    status: { notIn: ["CANCELLED", "VOID"] },
    ...branchConstraint,
  };

  const leadWhere: Prisma.LeadWhereInput = {
    tenantId,
    createdAt: { gte: from, lte: new Date(to.getTime() + 86_400_000) },
    ...branchConstraint,
  };

  const visitWhere: Prisma.FieldVisitWhereInput = {
    tenantId,
    plannedDate: { gte: from, lte: to },
    ...branchConstraint,
  };

  const callWhere: Prisma.CallLogWhereInput = {
    tenantId,
    callDate: { gte: from, lte: to },
    ...branchConstraint,
  };

  const [
    ordersAgg,
    quotesAgg,
    convertedQuotesCount,
    totalQuotesCount,
    invoicesAgg,
    paymentsAgg,
    totalLeads,
    convertedLeads,
    visitsStats,
    callsCount,
    ordersByUser,
  ] = await Promise.all([
    prisma.salesOrder.aggregate({
      where: orderWhere,
      _count: { _all: true },
      _sum: { totalAmount: true },
    }),
    prisma.quotation.aggregate({
      where: { ...quoteWhere, status: { in: ["SENT", "ACCEPTED"] } },
      _count: { _all: true },
      _sum: { totalAmount: true },
    }),
    prisma.quotation.count({ where: { ...quoteWhere, status: "CONVERTED" } }),
    prisma.quotation.count({ where: quoteWhere }),
    prisma.invoice.aggregate({
      where: invoiceWhere,
      _count: { _all: true },
      _sum: { totalAmount: true, amountPaid: true, balanceAmount: true },
    }),
    prisma.payment.aggregate({
      where: {
        tenantId,
        paymentDate: { gte: from, lte: to },
        paymentStatus: "COMPLETED",
        ...branchConstraint,
      },
      _sum: { amount: true },
    }),
    prisma.lead.count({ where: leadWhere }),
    prisma.lead.count({ where: { ...leadWhere, status: "CONVERTED" } }),
    prisma.fieldVisit.findMany({
      where: visitWhere,
      select: { status: true, delayMinutes: true, actualDistanceKm: true },
    }),
    prisma.callLog.count({ where: callWhere }),
    prisma.salesOrder.groupBy({
      by: ["createdByUserId"],
      where: orderWhere,
      _count: { _all: true },
      _sum: { totalAmount: true },
    }),
  ]);

  const userIds = ordersByUser.map((o) => o.createdByUserId);
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { tenantId, id: { in: userIds } },
        select: { id: true, firstName: true, lastName: true, designation: true },
      })
    : [];
  const userMap = new Map(users.map((u) => [u.id, u]));

  const completedVisits = visitsStats.filter((v) => v.status === "COMPLETED").length;
  const delayedVisits = visitsStats.filter(
    (v) => v.delayMinutes !== null && v.delayMinutes > 0
  ).length;
  const totalDistanceKm = Number(
    visitsStats.reduce((sum, v) => sum + Number(v.actualDistanceKm ?? 0), 0).toFixed(2)
  );

  return {
    period: { fromDate: toIsoDateString(from), toDate: toIsoDateString(to) },
    kpis: {
      confirmedOrdersCount: ordersAgg._count._all,
      confirmedOrdersValue: Number(ordersAgg._sum.totalAmount ?? 0),
      openPipelineQuotesCount: quotesAgg._count._all,
      openPipelineQuotesValue: Number(quotesAgg._sum.totalAmount ?? 0),
      quoteConversionRatePct:
        totalQuotesCount > 0
          ? Number(((convertedQuotesCount / totalQuotesCount) * 100).toFixed(2))
          : 0,
      invoicedTotalValue: Number(invoicesAgg._sum.totalAmount ?? 0),
      collectedPaymentsValue: Number(paymentsAgg._sum.amount ?? 0),
      receivablesBalance: Number(invoicesAgg._sum.balanceAmount ?? 0),
      leadsTotal: totalLeads,
      leadsConverted: convertedLeads,
      leadConversionRatePct:
        totalLeads > 0 ? Number(((convertedLeads / totalLeads) * 100).toFixed(2)) : 0,
      totalVisits: visitsStats.length,
      completedVisits,
      delayedVisits,
      totalTravelDistanceKm: totalDistanceKm,
      callsLogged: callsCount,
    },
    leaderboard: ordersByUser
      .map((row) => {
        const u = userMap.get(row.createdByUserId);
        return {
          userId: row.createdByUserId,
          employeeName: u ? `${u.firstName} ${u.lastName}`.trim() : "Employee",
          designation: u?.designation ?? null,
          ordersCount: row._count._all,
          ordersValue: Number(row._sum.totalAmount ?? 0),
        };
      })
      .sort((a, b) => b.ordersValue - a.ordersValue),
  };
}

export async function getAnalyticsDashboard(
  actor: TenantRequestContext,
  filters: ReportDateFilters
) {
  const overview = await getReportsOverview(actor, filters);
  const { tenantId } = actor;
  const { from, to } = resolveDateRange(filters);

  const [quotationsByStatus, leadsByStatus, ordersTrendRows, targets] = await Promise.all([
    prisma.quotation.groupBy({
      by: ["status"],
      where: {
        tenantId,
        quotationDate: { gte: from, lte: to },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      _count: { _all: true },
      _sum: { totalAmount: true },
    }),
    prisma.lead.groupBy({
      by: ["status"],
      where: {
        tenantId,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      _count: { _all: true },
    }),
    prisma.salesOrder.findMany({
      where: {
        tenantId,
        orderDate: { gte: from, lte: to },
        status: { in: ["CONFIRMED", "PARTIALLY_FULFILLED", "FULFILLED"] },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: { orderDate: "asc" },
      select: { orderDate: true, totalAmount: true },
    }),
    prisma.salesTarget.findMany({
      where: { tenantId, status: { in: ["ACTIVE", "COMPLETED"] } },
      select: { id: true, name: true, periodType: true, targetAmount: true },
      take: 20,
    }),
  ]);

  const dailyRevenueMap = new Map<string, number>();
  for (const row of ordersTrendRows) {
    const key = toIsoDateString(row.orderDate);
    dailyRevenueMap.set(key, (dailyRevenueMap.get(key) ?? 0) + Number(row.totalAmount));
  }

  return {
    ...overview,
    charts: {
      dailyRevenueTrend: Array.from(dailyRevenueMap.entries()).map(([date, amount]) => ({
        date,
        amount: Number(amount.toFixed(2)),
      })),
      quotationsByStatus: quotationsByStatus.map((q) => ({
        status: q.status,
        count: q._count._all,
        amount: Number(q._sum.totalAmount ?? 0),
      })),
      leadsFunnel: leadsByStatus.map((l) => ({
        status: l.status,
        count: l._count._all,
      })),
      activeTargets: targets.map((t) => ({
        id: t.id,
        name: t.name,
        periodType: t.periodType,
        targetAmount: Number(t.targetAmount),
      })),
    },
  };
}

export async function exportReportCsv(
  actor: TenantRequestContext,
  dataset: "sales_orders" | "quotations" | "field_visits" | "leads",
  filters: ReportDateFilters
): Promise<{ filename: string; csv: string }> {
  const { tenantId } = actor;
  const scope = await resolveModuleScopeAccess(actor, "reports", ["sales", "crm"]);
  const scopeWhere = buildScopedWhere(scope, "createdByUserId", "branchId", actor);
  const { from, to } = resolveDateRange(filters);

  let csv = "";
  const filename = `${dataset}_${toIsoDateString(from)}_to_${toIsoDateString(to)}.csv`;

  if (dataset === "sales_orders") {
    const rows = await prisma.salesOrder.findMany({
      where: {
        tenantId,
        ...(scopeWhere as Prisma.SalesOrderWhereInput),
        orderDate: { gte: from, lte: to },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: { orderDate: "desc" },
      select: {
        orderNumber: true,
        orderDate: true,
        status: true,
        totalAmount: true,
        currency: true,
        customer: { select: { businessName: true } },
        createdByUser: { select: { firstName: true, lastName: true } },
      },
    });
    csv = toCsv(
      ["Order Number", "Order Date", "Customer", "Owner", "Status", "Currency", "Total Amount"],
      rows.map((r) => [
        r.orderNumber,
        toIsoDateString(r.orderDate),
        r.customer.businessName,
        `${r.createdByUser.firstName} ${r.createdByUser.lastName}`.trim(),
        r.status,
        r.currency,
        Number(r.totalAmount).toFixed(2),
      ])
    );
  } else if (dataset === "quotations") {
    const rows = await prisma.quotation.findMany({
      where: {
        tenantId,
        ...(scopeWhere as Prisma.QuotationWhereInput),
        quotationDate: { gte: from, lte: to },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: { quotationDate: "desc" },
      select: {
        quotationNumber: true,
        quotationDate: true,
        validUntil: true,
        status: true,
        totalAmount: true,
        customer: { select: { businessName: true } },
      },
    });
    csv = toCsv(
      ["Quotation Number", "Quote Date", "Valid Until", "Customer", "Status", "Total Amount"],
      rows.map((r) => [
        r.quotationNumber,
        toIsoDateString(r.quotationDate),
        toIsoDateString(r.validUntil),
        r.customer.businessName,
        r.status,
        Number(r.totalAmount).toFixed(2),
      ])
    );
  } else if (dataset === "field_visits") {
    const visitScope = buildScopedWhere(scope, "employeeId", "branchId", actor, "createdByUserId");
    const rows = await prisma.fieldVisit.findMany({
      where: {
        tenantId,
        ...(visitScope as Prisma.FieldVisitWhereInput),
        plannedDate: { gte: from, lte: to },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: [{ plannedDate: "desc" }, { sequenceOrder: "asc" }],
      select: {
        visitCode: true,
        plannedDate: true,
        status: true,
        expectedDistanceKm: true,
        actualDistanceKm: true,
        expectedTravelMinutes: true,
        actualTravelMinutes: true,
        delayMinutes: true,
        employee: { select: { firstName: true, lastName: true } },
        customer: { select: { businessName: true } },
      },
    });
    csv = toCsv(
      [
        "Visit Code",
        "Date",
        "Employee",
        "Customer",
        "Status",
        "Expected Km",
        "Actual Km",
        "Expected Travel Min",
        "Actual Travel Min",
        "Delay Min",
      ],
      rows.map((r) => [
        r.visitCode,
        toIsoDateString(r.plannedDate),
        `${r.employee.firstName} ${r.employee.lastName}`.trim(),
        r.customer?.businessName ?? "",
        r.status,
        r.expectedDistanceKm !== null ? Number(r.expectedDistanceKm) : "",
        r.actualDistanceKm !== null ? Number(r.actualDistanceKm) : "",
        r.expectedTravelMinutes ?? "",
        r.actualTravelMinutes ?? "",
        r.delayMinutes ?? "",
      ])
    );
  } else {
    const rows = await prisma.lead.findMany({
      where: {
        tenantId,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      orderBy: { createdAt: "desc" },
      select: {
        leadCode: true,
        leadName: true,
        companyName: true,
        phone: true,
        leadSource: true,
        status: true,
        assignedEmployee: { select: { firstName: true, lastName: true } },
      },
    });
    csv = toCsv(
      ["Lead Code", "Lead Name", "Company", "Phone", "Source", "Status", "Owner"],
      rows.map((r) => [
        r.leadCode,
        r.leadName,
        r.companyName ?? "",
        r.phone,
        r.leadSource,
        r.status,
        `${r.assignedEmployee.firstName} ${r.assignedEmployee.lastName}`.trim(),
      ])
    );
  }

  await prisma.tenantAuditLog.create({
    data: {
      tenantId,
      userId: actor.userId,
      action: "REPORT_EXPORTED",
      module: "reports",
      entityType: "ReportExport",
      newValues: { dataset, fromDate: toIsoDateString(from), toDate: toIsoDateString(to) } as Prisma.InputJsonValue,
      ipAddress: actor.ipAddress,
    },
  });

  return { filename, csv };
}
