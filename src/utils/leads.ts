import { CrmActivityRecord, LeadRecord, LeadStatus, TenantBranch } from '@/types/erp';
import { isValidIsoDate } from '@/services/targets';
import { getCustomerCodePrefix } from '@/utils/customer';

export type FollowUpBucket = 'Overdue' | 'Due Today' | 'Upcoming';

export interface OpenLeadFollowUp extends CrmActivityRecord {
  bucket: FollowUpBucket;
}

export interface LeadStatusCounts {
  all: number;
  New: number;
  Interested: number;
  Qualified: number;
  Converted: number;
  Lost: number;
  followUpsDue: number;
  overdue: number;
  dueToday: number;
  upcoming: number;
}

/**
 * Classifies a valid ISO date (YYYY-MM-DD) relative to `todayIso`.
 * Returns null for missing or invalid dates.
 */
export function getFollowUpBucket(
  dateStr: string | undefined | null,
  todayIso: string
): FollowUpBucket | null {
  if (typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!isValidIsoDate(trimmed)) return null;
  const safeToday = isValidIsoDate(todayIso) ? todayIso : trimmed;
  if (trimmed < safeToday) return 'Overdue';
  if (trimmed === safeToday) return 'Due Today';
  return 'Upcoming';
}

/**
 * Returns deduplicated open follow-up ACTIVITIES linked strictly to `scopedLeads`.
 * Never leaks other employees' or other tenants' follow-ups.
 */
export function getScopedOpenLeadFollowUps(
  activities: ReadonlyArray<CrmActivityRecord>,
  scopedLeads: ReadonlyArray<LeadRecord>,
  todayIso: string
): OpenLeadFollowUp[] {
  if (!Array.isArray(activities) || !Array.isArray(scopedLeads) || scopedLeads.length === 0) {
    return [];
  }
  const allowedLeadIds = new Set(scopedLeads.map((l) => l.id));
  const seenIds = new Set<string>();
  const result: OpenLeadFollowUp[] = [];

  for (const a of activities) {
    if (!a || a.type !== 'follow_up' || !a.leadId) continue;
    if (!allowedLeadIds.has(a.leadId)) continue;
    if (a.status === 'Completed' || a.status === 'Cancelled') continue;
    if (seenIds.has(a.id)) continue;
    const bucket = getFollowUpBucket(a.date, todayIso);
    if (!bucket) continue;
    seenIds.add(a.id);
    result.push({ ...a, bucket });
  }

  result.sort((a, b) => {
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    return (a.time ?? '').localeCompare(b.time ?? '');
  });

  return result;
}

/**
 * Maps leadId -> earliest open follow-up activity.
 */
export function getNextFollowUpByLead(
  openFollowUps: ReadonlyArray<OpenLeadFollowUp>
): Map<string, OpenLeadFollowUp> {
  const map = new Map<string, OpenLeadFollowUp>();
  for (const fu of openFollowUps) {
    if (!fu.leadId) continue;
    const existing = map.get(fu.leadId);
    if (
      !existing ||
      fu.date < existing.date ||
      (fu.date === existing.date && (fu.time ?? '') < (existing.time ?? ''))
    ) {
      map.set(fu.leadId, fu);
    }
  }
  return map;
}

/**
 * Computes pipeline counts from authorized live leads and open follow-up activities.
 */
export function computeLeadStatusCounts(
  scopedLeads: ReadonlyArray<LeadRecord>,
  openFollowUps: ReadonlyArray<OpenLeadFollowUp>
): LeadStatusCounts {
  const counts: LeadStatusCounts = {
    all: scopedLeads.length,
    New: 0,
    Interested: 0,
    Qualified: 0,
    Converted: 0,
    Lost: 0,
    followUpsDue: openFollowUps.length,
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
  };
  for (const l of scopedLeads) {
    if (l.status === 'New') counts.New += 1;
    else if (l.status === 'Interested') counts.Interested += 1;
    else if (l.status === 'Qualified') counts.Qualified += 1;
    else if (l.status === 'Converted') counts.Converted += 1;
    else if (l.status === 'Lost') counts.Lost += 1;
  }
  for (const fu of openFollowUps) {
    if (fu.bucket === 'Overdue') counts.overdue += 1;
    else if (fu.bucket === 'Due Today') counts.dueToday += 1;
    else counts.upcoming += 1;
  }
  return counts;
}

/**
 * Web-parity case-insensitive partial search across 6 lead fields:
 * leadName, companyName, code, mobileNumber, leadSource, assignedEmployeeName.
 */
export function matchesLeadSearch(lead: LeadRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    lead.leadName,
    lead.companyName ?? '',
    lead.code,
    lead.mobileNumber,
    lead.leadSource,
    lead.assignedEmployeeName,
  ]
    .join(' ')
    .toLowerCase();
  if (hay.includes(q)) return true;
  const qDigits = q.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    return lead.mobileNumber.replace(/\D/g, '').includes(qDigits);
  }
  return false;
}

/**
 * Web parity: only Qualified leads can be converted to Customers.
 */
export function canConvertLeadStatus(status: LeadStatus | undefined): boolean {
  return status === 'Qualified';
}

/**
 * Validates a mandatory Lost Reason (trims whitespace).
 */
export function validateLostReason(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Validates a phone number for native dialling and returns safe `tel:` URL or null.
 */
export function formatDialablePhone(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return null;
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}

/**
 * Validates 24-hour HH:MM time string (00:00..23:59).
 */
export function isValidFollowUpTime(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

/**
 * Prevents accidental duplicate open follow-up scheduling on the same lead, date, time, and title.
 */
export function hasDuplicateOpenFollowUp(
  activities: ReadonlyArray<CrmActivityRecord>,
  leadId: string,
  date: string,
  time: string,
  title: string
): boolean {
  const normDate = date.trim();
  const normTime = time.trim();
  const normTitle = title.trim().toLowerCase();
  return activities.some(
    (a) =>
      a.type === 'follow_up' &&
      a.leadId === leadId &&
      a.status !== 'Completed' &&
      a.status !== 'Cancelled' &&
      a.date === normDate &&
      (a.time ?? '').trim() === normTime &&
      a.title.trim().toLowerCase() === normTitle
  );
}

/**
 * Generates a tenant-prefixed sequential Lead Code matching Web's format:
 * `LD-${PREFIX}-${nextSuffix}` (starts at `101` when no matching codes exist).
 * Scans existing tenant leads to prevent collisions with existing codes.
 */
export function generateLeadCode(
  tenantCodeOrId: string | null | undefined,
  existingLeads: ReadonlyArray<Pick<LeadRecord, 'code'>>
): string {
  const prefix = getCustomerCodePrefix(tenantCodeOrId);
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^LD-${escaped}-(\\d+)$`, 'i');
  let maxSuffix = 0;

  for (const lead of existingLeads) {
    const match = (lead?.code ?? '').trim().match(regex);
    if (!match) continue;
    const num = Number.parseInt(match[1], 10);
    if (Number.isFinite(num) && num > maxSuffix) {
      maxSuffix = num;
    }
  }

  const nextSuffix = maxSuffix === 0 ? 101 : maxSuffix + 1;
  return `LD-${prefix}-${nextSuffix}`;
}

/**
 * Extracts up to 10 Indian mobile digits, stripping any leading `91` country code
 * when more than 10 digits are present (matches Web LeadEditorDrawer).
 */
export function extractLeadMobileTenDigits(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(2, 12);
  }
  return digits.slice(0, 10);
}

/**
 * Formats an exact 10-digit Indian mobile number as `+91 XXXXX XXXXX`.
 * Returns null if the input does not contain exactly 10 numeric digits.
 */
export function formatLeadMobileNumber(rawDigits: string | undefined | null): string | null {
  if (typeof rawDigits !== 'string') return null;
  const trimmed = rawDigits.trim();
  if (!/^\d{10}$/.test(trimmed)) return null;
  return `+91 ${trimmed.slice(0, 5)} ${trimmed.slice(5)}`;
}

/**
 * Safely resolves a lead's branch name from the active tenant's branches.
 */
export function resolveLeadBranchName(
  branches: ReadonlyArray<Pick<TenantBranch, 'id' | 'name'>> | undefined | null,
  branchId: string | undefined | null
): string | null {
  if (!Array.isArray(branches) || !branchId) return null;
  const found = branches.find((b) => b.id === branchId);
  return found?.name?.trim() || null;
}

/**
 * Resolves the trusted assigned employee for lead creation/editing without
 * hardcoded fallback identities.
 * - When `!canAssign` (e.g. Sales Executive): preserves existing assignee on edit,
 *   otherwise always assigns the authenticated `user`.
 * - When `canAssign` (Manager / Admin): allows only employees in `assignableEmployees`;
 *   falls back safely to existing assignee (if editing) or `user`.
 */
export function resolveLeadAssignee(params: {
  canAssign: boolean;
  selectedAssigneeId?: string | null;
  assignableEmployees: ReadonlyArray<{ id: string; name: string }>;
  existing?: Pick<LeadRecord, 'assignedEmployeeId' | 'assignedEmployeeName'> | null;
  user?: { id: string; name: string } | null;
  tenantEmployees?: ReadonlyArray<{ id: string; name: string; tenantId?: string | null }>;
  tenantId?: string | null;
}): { id: string; name: string } | null {
  const {
    canAssign,
    selectedAssigneeId,
    assignableEmployees,
    existing,
    user,
    tenantEmployees = [],
    tenantId,
  } = params;

  const findTrustedExisting = (): { id: string; name: string } | null => {
    if (!existing?.assignedEmployeeId) return null;
    const match = tenantEmployees.find(
      (e) =>
        e.id === existing.assignedEmployeeId &&
        (!tenantId || !e.tenantId || e.tenantId === tenantId)
    );
    if (match) return { id: match.id, name: match.name };
    const cleanName = existing.assignedEmployeeName?.trim();
    return cleanName
      ? { id: existing.assignedEmployeeId, name: cleanName }
      : { id: existing.assignedEmployeeId, name: 'Unresolved Employee' };
  };

  if (!canAssign) {
    if (existing?.assignedEmployeeId) {
      return findTrustedExisting();
    }
    return user ? { id: user.id, name: user.name } : null;
  }

  if (selectedAssigneeId) {
    const allowedMatch = assignableEmployees.find((e) => e.id === selectedAssigneeId);
    if (allowedMatch) return { id: allowedMatch.id, name: allowedMatch.name };
  }

  if (existing?.assignedEmployeeId) {
    return findTrustedExisting();
  }

  return user ? { id: user.id, name: user.name } : null;
}
