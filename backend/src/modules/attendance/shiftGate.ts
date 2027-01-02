import type { TenantRequestContext } from "../../context/requestContext.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { getTodayIsoDateUtc, parseIsoDateOnly } from "../crm/crmShared.js";

const SHIFT_GATED_EXECUTIVE_ROLES = new Set([
  "SALES_EXECUTIVE",
  "FIELD_EXECUTIVE",
  "FIELD_SALES_EXECUTIVE",
  "STORE_EXECUTIVE",
  "STORE_SALES_EXECUTIVE",
]);

const NON_GATED_BYPASS_ROLES = new Set([
  "COMPANY_SUPER_ADMIN",
  "COMPANY_ADMIN",
  "SALES_MANAGER",
  "INVENTORY_MANAGER",
  "ACCOUNTANT",
]);

/**
 * Field Executives (`SALES_EXECUTIVE`) and Store Executives (`STORE_EXECUTIVE`)
 * must check in before performing any mutating action and are locked back to
 * read-only once checked out for the shift.
 */
export function isShiftGatedExecutive(roleCodes: readonly string[]): boolean {
  if (roleCodes.some((code) => NON_GATED_BYPASS_ROLES.has(code))) {
    return false;
  }
  return roleCodes.some((code) => SHIFT_GATED_EXECUTIVE_ROLES.has(code));
}

export function resolveShiftTargetDate(clientDateHeader?: string | string[]): {
  dateIso: string;
  targetDate: Date;
  hasExplicitDate: boolean;
} {
  const raw = Array.isArray(clientDateHeader) ? clientDateHeader[0] : clientDateHeader;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return {
      dateIso: trimmed,
      targetDate: parseIsoDateOnly(trimmed, "date"),
      hasExplicitDate: true,
    };
  }
  const dateIso = getTodayIsoDateUtc();
  return {
    dateIso,
    targetDate: parseIsoDateOnly(dateIso, "date"),
    hasExplicitDate: false,
  };
}

function isShiftGateExemptPath(reqPath: string): boolean {
  const path = reqPath.split("?")[0] ?? "";
  if (path.startsWith("/api/v1/auth/")) return true;
  if (path === "/api/v1/attendance/check-in") return true;
  if (path === "/api/v1/attendance/check-out") return true;
  if (/^\/api\/v1\/attendance\/[^/]+\/correction$/.test(path)) return true;
  return false;
}

export async function findShiftRecordForDate(
  tenantId: string,
  userId: string,
  clientDateHeader?: string | string[]
) {
  const { targetDate, hasExplicitDate } = resolveShiftTargetDate(clientDateHeader);
  const exact = await prisma.attendanceRecord.findUnique({
    where: {
      tenantId_employeeId_attendanceDate: {
        tenantId,
        employeeId: userId,
        attendanceDate: targetDate,
      },
    },
    select: {
      id: true,
      attendanceDate: true,
      checkInAt: true,
      checkOutAt: true,
      status: true,
    },
  });
  if (exact || hasExplicitDate) {
    return exact;
  }

  // Fallback for UTC-midnight crossing when client date header wasn't sent:
  // allow an open (not yet checked out) shift started within the last 16 hours.
  const sixteenHoursAgo = new Date(Date.now() - 16 * 60 * 60 * 1000);
  return prisma.attendanceRecord.findFirst({
    where: {
      tenantId,
      employeeId: userId,
      checkOutAt: null,
      checkInAt: { gte: sixteenHoursAgo },
    },
    orderBy: { checkInAt: "desc" },
    select: {
      id: true,
      attendanceDate: true,
      checkInAt: true,
      checkOutAt: true,
      status: true,
    },
  });
}

export async function assertActiveShiftForRequest(
  ctx: TenantRequestContext,
  method: string,
  originalUrl: string,
  clientDateHeader?: string | string[]
): Promise<void> {
  if (!isShiftGatedExecutive(ctx.roleCodes)) return;
  const upperMethod = method.toUpperCase();
  if (upperMethod === "GET" || upperMethod === "HEAD" || upperMethod === "OPTIONS") {
    return;
  }
  if (isShiftGateExemptPath(originalUrl)) {
    return;
  }

  const record = await findShiftRecordForDate(ctx.tenantId, ctx.userId, clientDateHeader);
  if (!record) {
    throw new AppError(
      403,
      "CHECK_IN_REQUIRED",
      "Please check in first before adding, updating, or deleting any records."
    );
  }
  if (record.checkOutAt !== null) {
    throw new AppError(
      403,
      "SHIFT_CHECKED_OUT",
      "You have already checked out for today's shift. Actions are disabled after check-out."
    );
  }
}
