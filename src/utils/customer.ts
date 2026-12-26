import { TENANT_CONFIGS } from '@/data/tenants';

export const CUSTOMER_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CustomerCodeCandidate {
  id?: string;
  code?: string;
}

export function getCustomerCodePrefix(tenantCodeOrId?: string | null): string {
  const rawCode =
    (tenantCodeOrId && TENANT_CONFIGS[tenantCodeOrId]?.code) ||
    (tenantCodeOrId ?? '').trim() ||
    'RES';
  return rawCode.slice(0, 3).toUpperCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractMatchingSuffix(code: string | undefined, prefix: string): number | null {
  if (!code) return null;
  const trimmed = code.trim();
  const regex = new RegExp(`^CUST-${escapeRegExp(prefix)}-(\\d+)$`, 'i');
  const match = trimmed.match(regex);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Checks whether a customer code is already claimed (case-insensitively)
 * in `existingCustomers` (or optional `reservedCodes`).
 */
export function isCustomerCodeTaken(
  code: string | undefined,
  existingCustomers: ReadonlyArray<CustomerCodeCandidate>,
  options?: { excludeCustomerId?: string; reservedCodes?: Iterable<string> }
): boolean {
  const target = (code ?? '').trim().toUpperCase();
  if (!target) return false;
  if (
    existingCustomers.some(
      (c) =>
        (!options?.excludeCustomerId || c.id !== options.excludeCustomerId) &&
        (c.code ?? '').trim().toUpperCase() === target
    )
  ) {
    return true;
  }
  if (options?.reservedCodes) {
    for (const r of options.reservedCodes) {
      if (r.trim().toUpperCase() === target) return true;
    }
  }
  return false;
}

/**
 * Web ERP-equivalent sequential Customer Code generator:
 * `CUST-${PREFIX}-${nextSuffix}` (starts at `101` when no matching codes exist).
 * Scans all existing customers (Active & Inactive) plus optional `reservedCodes`,
 * ignoring malformed codes and codes belonging to other tenant prefixes.
 */
export function generateCustomerCode(
  tenantCodeOrId: string | null | undefined,
  existingCustomers: ReadonlyArray<CustomerCodeCandidate>,
  reservedCodes?: Iterable<string>
): string {
  const prefix = getCustomerCodePrefix(tenantCodeOrId);
  let maxSuffix = 0;

  for (const customer of existingCustomers) {
    const suffix = extractMatchingSuffix(customer.code, prefix);
    if (suffix !== null && suffix > maxSuffix) {
      maxSuffix = suffix;
    }
  }

  if (reservedCodes) {
    for (const reserved of reservedCodes) {
      const suffix = extractMatchingSuffix(reserved, prefix);
      if (suffix !== null && suffix > maxSuffix) {
        maxSuffix = suffix;
      }
    }
  }

  const nextSuffix = maxSuffix === 0 ? 101 : maxSuffix + 1;
  return `CUST-${prefix}-${nextSuffix}`;
}

/**
 * Ensures a candidate Customer Code is unique for a newly created customer
 * within the latest store state; if missing, malformed, or already claimed,
 * allocates the next unused sequential code.
 */
export function ensureUniqueCustomerCode(
  tenantCodeOrId: string | null | undefined,
  candidateCode: string | undefined,
  existingCustomers: ReadonlyArray<CustomerCodeCandidate>,
  reservedCodes?: Iterable<string>
): string {
  const prefix = getCustomerCodePrefix(tenantCodeOrId);
  const trimmed = (candidateCode ?? '').trim();
  const suffix = extractMatchingSuffix(trimmed, prefix);
  if (
    suffix !== null &&
    !isCustomerCodeTaken(trimmed, existingCustomers, { reservedCodes })
  ) {
    return `CUST-${prefix}-${suffix}`;
  }
  return generateCustomerCode(tenantCodeOrId, existingCustomers, reservedCodes);
}

/**
 * Merges standard options with unique non-empty values from existing records
 * using case-insensitive deduplication while preserving original casing.
 */
export function mergeUniqueOptions(
  defaults: ReadonlyArray<string>,
  existingValues: ReadonlyArray<string | undefined | null>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [...defaults, ...existingValues]) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

/**
 * Adds a custom category to `currentCustom` if non-empty and not already present
 * (case-insensitively) across predefined, existing tenant, or session custom options.
 */
export function addCustomCategoryOption(
  currentCustom: ReadonlyArray<string>,
  rawCategory: string,
  allExistingOptions: ReadonlyArray<string>
): { next: string[]; added: string | null } {
  const clean = rawCategory.trim();
  if (!clean) return { next: [...currentCustom], added: null };
  const exists = allExistingOptions.some(
    (opt) => opt.trim().toLowerCase() === clean.toLowerCase()
  );
  if (exists) return { next: [...currentCustom], added: null };
  return { next: [...currentCustom, clean], added: clean };
}

/**
 * Removes a session-added custom category (never removes predefined defaults)
 * and computes the updated selected category fallback.
 */
export function removeCustomCategoryOption(
  currentCustom: ReadonlyArray<string>,
  categoryToRemove: string,
  selectedCategory: string,
  fallbackCategory: string
): { next: string[]; nextSelected: string } {
  const target = categoryToRemove.trim().toLowerCase();
  const next = currentCustom.filter((c) => c.trim().toLowerCase() !== target);
  const nextSelected =
    selectedCategory.trim().toLowerCase() === target
      ? fallbackCategory
      : selectedCategory;
  return { next, nextSelected };
}

/**
 * Case-insensitive Customer search across businessName, contactPerson, code,
 * city, phone, email, and tags, with digit-normalized phone matching
 * (+91 98450 12345, 9845012345, 919845012345).
 */
export function matchesCustomerSearch(
  customer: {
    businessName: string;
    contactPerson: string;
    code: string;
    city: string;
    phone: string;
    email?: string;
    tags?: ReadonlyArray<string>;
  },
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const textMatch =
    customer.businessName.toLowerCase().includes(q) ||
    customer.contactPerson.toLowerCase().includes(q) ||
    customer.code.toLowerCase().includes(q) ||
    customer.city.toLowerCase().includes(q) ||
    customer.phone.toLowerCase().includes(q) ||
    (customer.email ?? '').toLowerCase().includes(q) ||
    (customer.tags ?? []).some((t) => t.toLowerCase().includes(q));
  if (textMatch) return true;

  const qDigits = q.replace(/\D/g, '');
  if (qDigits.length >= 3) {
    const pDigits = customer.phone.replace(/\D/g, '');
    if (pDigits.includes(qDigits)) return true;
    const last10Q = qDigits.length > 10 ? qDigits.slice(-10) : qDigits;
    if (last10Q.length >= 7 && pDigits.endsWith(last10Q)) return true;
  }
  return false;
}

/**
 * Role-aware customer owner resolution with zero hardcoded fallback identities.
 */
export function resolveCustomerOwner(params: {
  canAssign: boolean;
  selectedOwnerId?: string | null;
  assignableEmployees: ReadonlyArray<{ id: string; name: string }>;
  existing?: { assignedEmployeeId: string; assignedEmployeeName: string } | null;
  user?: { id: string; name: string } | null;
  tenantEmployees?: ReadonlyArray<{ id: string; name: string; tenantId?: string | null }>;
  tenantId?: string | null;
}): { id: string; name: string } | null {
  const {
    canAssign,
    selectedOwnerId,
    assignableEmployees,
    existing,
    user,
    tenantEmployees = [],
    tenantId,
  } = params;

  const findExisting = (): { id: string; name: string } | null => {
    if (!existing?.assignedEmployeeId) return null;
    const match = tenantEmployees.find(
      (e) =>
        e.id === existing.assignedEmployeeId &&
        (!tenantId || !e.tenantId || e.tenantId === tenantId)
    );
    if (match) return { id: match.id, name: match.name };
    const clean = existing.assignedEmployeeName?.trim();
    return clean
      ? { id: existing.assignedEmployeeId, name: clean }
      : { id: existing.assignedEmployeeId, name: 'Unresolved Owner' };
  };

  if (!canAssign) {
    if (existing?.assignedEmployeeId) return findExisting();
    return user ? { id: user.id, name: user.name } : null;
  }

  if (selectedOwnerId) {
    const allowed = assignableEmployees.find((e) => e.id === selectedOwnerId);
    if (allowed) return { id: allowed.id, name: allowed.name };
  }

  if (existing?.assignedEmployeeId) return findExisting();
  return user ? { id: user.id, name: user.name } : null;
}

/**
 * Safely resolves default city/state from the active tenant's branches.
 */
export function resolveBranchLocationDefaults(
  branches: ReadonlyArray<{ id: string; city?: string; state?: string }> | undefined | null,
  preferredBranchId?: string | null
): { city: string; state: string } {
  if (!Array.isArray(branches) || branches.length === 0) {
    return { city: '', state: '' };
  }
  const branch =
    (preferredBranchId ? branches.find((b) => b.id === preferredBranchId) : undefined) ??
    branches[0];
  return {
    city: branch?.city?.trim() ?? '',
    state: branch?.state?.trim() ?? '',
  };
}

/**
 * Safely resolves a customer's branch name from the active tenant's branches.
 */
export function resolveCustomerBranchName(
  branches: ReadonlyArray<{ id: string; name: string }> | undefined | null,
  branchId?: string | null
): string | null {
  if (!Array.isArray(branches) || !branchId) return null;
  return branches.find((b) => b.id === branchId)?.name?.trim() || null;
}

/**
 * Validates strict zero-padded 24-hour HH:MM time (00:00..23:59).
 * Rejects '25:00', '12:75', '9:30', etc.
 */
export function isStrictHHMMTime(raw: string | undefined | null): boolean {
  if (typeof raw !== 'string') return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim());
}

/**
 * Prevents scheduling duplicate open follow-ups on the same customer, date, time, and title.
 */
export function hasDuplicateCustomerFollowUp(
  activities: ReadonlyArray<{
    type: string;
    customerId?: string;
    status?: string;
    date: string;
    time?: string;
    title: string;
  }>,
  customerId: string,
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
      a.customerId === customerId &&
      a.status !== 'Completed' &&
      a.status !== 'Cancelled' &&
      a.date === normDate &&
      (a.time ?? '').trim() === normTime &&
      a.title.trim().toLowerCase() === normTitle
  );
}
