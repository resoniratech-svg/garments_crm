import { isValidIsoDate } from '@/services/targets';
import { CallLogRecord, LeadRecord } from '@/types/erp';

export interface CallKpiMetrics {
  total: number;
  connected: number;
  missed: number;
  callback: number;
}

export type CallFollowUpDisplayStatus = 'Completed' | 'Overdue' | 'Due' | null;

/**
 * Dynamically calculates Web-parity Call Analytics KPIs from the active filtered list:
 * - total: all calls in scope/filter
 * - connected: outcome === 'Connected'
 * - missed: outcome in {'Not Connected', 'Not Reachable', 'Busy'}
 * - callback: outcome === 'Call Back Required'
 */
export function computeCallKpiMetrics(
  calls: ReadonlyArray<Pick<CallLogRecord, 'outcome'>>
): CallKpiMetrics {
  let connected = 0;
  let missed = 0;
  let callback = 0;
  for (const c of calls) {
    if (c.outcome === 'Connected') connected += 1;
    else if (
      c.outcome === 'Not Connected' ||
      c.outcome === 'Not Reachable' ||
      c.outcome === 'Busy'
    ) {
      missed += 1;
    } else if (c.outcome === 'Call Back Required') {
      callback += 1;
    }
  }
  return {
    total: calls.length,
    connected,
    missed,
    callback,
  };
}

/**
 * Case-insensitive Call search across customerName, leadName, contactPerson,
 * employeeName, remarks, and phone (including digit-normalized matching).
 */
export function matchesCallSearch(
  call: Pick<
    CallLogRecord,
    'customerName' | 'leadName' | 'contactPerson' | 'employeeName' | 'remarks' | 'phone'
  >,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    call.customerName ?? '',
    call.leadName ?? '',
    call.contactPerson ?? '',
    call.employeeName ?? '',
    call.remarks ?? '',
    call.phone ?? '',
  ]
    .join(' ')
    .toLowerCase();
  if (hay.includes(q)) return true;

  const qDigits = q.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    const pDigits = (call.phone ?? '').replace(/\D/g, '');
    if (pDigits.includes(qDigits)) return true;
    const last10Q = qDigits.length > 10 ? qDigits.slice(-10) : qDigits;
    if (last10Q.length >= 7 && pDigits.endsWith(last10Q)) return true;
  }
  return false;
}

/**
 * Strict zero-padded 24-hour HH:MM validation (00:00..23:59).
 */
export function isValidCallTimeHHMM(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

/**
 * Validates call duration in `MM:SS` format (00:00..59:59).
 */
export function isValidCallDuration(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^[0-5]\d:[0-5]\d$/.test(trimmed);
}

/**
 * Derives follow-up badge status from a call record and tenant-local `todayIso`.
 * Returns null if no followUpDate is present.
 */
export function getCallFollowUpDisplayStatus(
  call: Pick<CallLogRecord, 'followUpDate' | 'followUpCompleted'>,
  todayIso: string
): CallFollowUpDisplayStatus {
  if (!call.followUpDate) return null;
  if (call.followUpCompleted) return 'Completed';
  const trimmed = call.followUpDate.trim();
  if (!isValidIsoDate(trimmed)) return 'Due';
  const safeToday = isValidIsoDate(todayIso) ? todayIso : trimmed;
  return trimmed < safeToday ? 'Overdue' : 'Due';
}

/**
 * Web parity: excludes Converted leads from the Log Call picker unless explicitly preselected.
 */
export function getSelectableLeadsForCall(
  scopedLeads: ReadonlyArray<LeadRecord>,
  selectedLeadId?: string | null
): LeadRecord[] {
  return scopedLeads.filter(
    (l) => l.status !== 'Converted' || (Boolean(selectedLeadId) && l.id === selectedLeadId)
  );
}

/**
 * Returns the authorized internal route for a call's linked Customer or Lead,
 * or null if missing or outside the user's scope.
 */
export function getCallEntityRoute(
  call: Pick<CallLogRecord, 'targetType' | 'leadId' | 'customerId'>,
  allowedCustomerIds: ReadonlySet<string>,
  allowedLeadIds: ReadonlySet<string>
): string | null {
  const isLeadCall = call.targetType === 'lead' || (Boolean(call.leadId) && !call.customerId);
  if (isLeadCall && call.leadId && allowedLeadIds.has(call.leadId)) {
    return `/(app)/leads/${call.leadId}`;
  }
  if (!isLeadCall && call.customerId && allowedCustomerIds.has(call.customerId)) {
    return `/(app)/customers/${call.customerId}`;
  }
  return null;
}

/**
 * Normalizes and validates a phone number for native `tel:` dialling.
 */
export function formatDialableCallPhone(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return null;
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}
