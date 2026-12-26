import { FieldVisitRecord, RoleCategory } from '@/types/erp';
import { getTodayIsoDate } from '@/utils/date';
import { isValidDueTime } from '@/utils/tasks';

export const VISIT_PURPOSE_OPTIONS = [
  'Product Demonstration',
  'New Business Discussion',
  'Order Follow-up',
  'Payment Collection',
  'Customer Relationship Visit',
  'Complaint Resolution',
  'Other',
] as const;

export const VISIT_OUTCOME_OPTIONS = [
  'Order Discussed',
  'Product Demo',
  'Payment Follow-up',
  'Issue Resolved',
  'Rescheduled',
] as const;

export type VisitOutcomeOption = (typeof VISIT_OUTCOME_OPTIONS)[number];

export const SALES_ELIGIBLE_ROLES: RoleCategory[] = [
  'field_sales_executive',
  'field_sales_manager',
  'sales_manager',
  'store_sales_executive',
  'store_manager',
];

export const FIELD_STAFF_CHECKIN_ROLES: RoleCategory[] = ['field_sales_executive'];

export function isFieldStaffCheckInRole(roleCategory?: RoleCategory | null): boolean {
  return Boolean(roleCategory && FIELD_STAFF_CHECKIN_ROLES.includes(roleCategory));
}

export function isValidIsoDate(iso?: string): boolean {
  if (!iso) return false;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= maxDay;
}

export function isValidVisitTime(value: string): boolean {
  return isValidDueTime(value);
}

/**
 * Dynamically marks past-due Planned visits as Missed without mutating storage.
 */
export function getEffectiveVisitStatus(
  visit: Pick<FieldVisitRecord, 'status' | 'plannedDate'>,
  referenceDate = getTodayIsoDate()
): FieldVisitRecord['status'] {
  if (visit.status === 'Planned' && visit.plannedDate < referenceDate) {
    return 'Missed';
  }
  return visit.status;
}

export function formatVisitAuditTimestamp(dateIso: string, timeHHMM: string): string {
  return `${dateIso} ${timeHHMM}`;
}

export interface VisitKpiSummary {
  todayCount: number;
  totalCount: number;
  planned: number;
  inProgress: number;
  completed: number;
  missed: number;
  cancelled: number;
}

export function computeVisitKpis(
  visits: FieldVisitRecord[],
  referenceDate = getTodayIsoDate()
): VisitKpiSummary {
  let todayCount = 0;
  let planned = 0;
  let inProgress = 0;
  let completed = 0;
  let missed = 0;
  let cancelled = 0;

  for (const v of visits) {
    if (v.plannedDate === referenceDate) todayCount += 1;
    const eff = getEffectiveVisitStatus(v, referenceDate);
    if (eff === 'Planned') planned += 1;
    else if (eff === 'In Progress') inProgress += 1;
    else if (eff === 'Completed') completed += 1;
    else if (eff === 'Missed') missed += 1;
    else if (eff === 'Cancelled') cancelled += 1;
  }

  return {
    todayCount,
    totalCount: visits.length,
    planned,
    inProgress,
    completed,
    missed,
    cancelled,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Builds the exact 14-column CSV report matching Web VisitsPage.tsx.
 */
export function buildVisitCsvContent(
  visits: FieldVisitRecord[],
  referenceDate = getTodayIsoDate()
): string {
  const headers = [
    'Date',
    'Customer / Lead',
    'Type',
    'Address',
    'Rep',
    'Purpose',
    'Planned Time',
    'Started At',
    'Completed At',
    'Zone',
    'GPS Status',
    'Coordinates',
    'Status',
    'Outcome / Cancel Reason',
  ];

  const rows = visits.map((v) => {
    const coords = v.coordinates ?? v.startCoordinates;
    const effStatus = getEffectiveVisitStatus(v, referenceDate);
    const outcomeOrCancel =
      v.status === 'Cancelled'
        ? v.cancelReason ?? ''
        : v.outcome
          ? `${v.outcome}${v.remarks ? ` - ${v.remarks}` : ''}`
          : v.remarks;

    return [
      v.plannedDate,
      v.customerName,
      v.entityType === 'lead' ? 'Lead' : 'Customer',
      v.customerAddress ?? '',
      v.employeeName,
      v.purpose,
      v.plannedTime,
      v.startedAt ?? '',
      v.actualTime ?? '',
      v.mapZone.label,
      v.locationStatus ?? (coords ? 'Verified' : ''),
      coords ? `${coords.lat}, ${coords.lng}` : '',
      effStatus,
      outcomeOrCancel,
    ];
  });

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}

/**
 * Strictly filters active employees belonging to `tenantId`.
 * Rejects cross-tenant records, inactive records, and missing/null tenantIds.
 */
export function filterActiveSameTenantEmployees<
  T extends { status: string; tenantId?: string | null }
>(employees: ReadonlyArray<T>, tenantId: string | undefined | null): T[] {
  if (!tenantId) return [];
  return employees.filter((e) => e.status === 'active' && e.tenantId === tenantId);
}

/**
 * Normalizes and validates a visit phone number for safe `tel:` dialling.
 * Rejects empty values, unsupported characters, and digit counts outside 7..15.
 */
export function formatDialableVisitPhone(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?[\d\s\-().]+$/.test(trimmed)) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

/**
 * Resolves authorized navigation flags for a visit's linked Customer or Lead
 * strictly via stable IDs and scoped allow-lists.
 */
export function getVisitEntityAccess(
  visit: Pick<FieldVisitRecord, 'customerId' | 'leadId'>,
  allowedCustomerIds: ReadonlySet<string>,
  allowedLeadIds: ReadonlySet<string>
): { canOpenCustomer: boolean; canOpenLead: boolean } {
  return {
    canOpenCustomer: Boolean(visit.customerId && allowedCustomerIds.has(visit.customerId)),
    canOpenLead: Boolean(visit.leadId && allowedLeadIds.has(visit.leadId)),
  };
}
