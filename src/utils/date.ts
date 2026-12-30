/**
 * Formats a Date or ISO timestamp into YYYY-MM-DD in the given IANA timezone.
 * Plain YYYY-MM-DD strings are returned as-is to preserve explicit business dates.
 */
export function formatIsoDateInTimezone(
  input: Date | string,
  timeZone = 'Asia/Kolkata'
): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return input;
  }
  const dateObj = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(dateObj.getTime())) {
    return '2026-12-10';
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dateObj);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dateObj);
  }
}

export function getTenantTodayDate(timeZone = 'Asia/Kolkata'): string {
  return formatIsoDateInTimezone(new Date(), timeZone);
}

/** Returns current HH:MM (24-hour) in the given IANA tenant timezone. */
export function getTenantCurrentTimeHHMM(timeZone = 'Asia/Kolkata'): string {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hh === '24' ? '00' : hh}:${mm}`;
  } catch {
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
}

export function parseHHMMToMinutes(hhmm?: string): number | null {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) return null;
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/** Positive delay in minutes when actual arrival exceeds planned arrival; 0 otherwise. */
export function calculateDelayMinutes(plannedHHMM?: string, actualHHMM?: string): number {
  const planned = parseHHMMToMinutes(plannedHHMM);
  const actual = parseHHMMToMinutes(actualHHMM);
  if (planned === null || actual === null) return 0;
  return Math.max(0, actual - planned);
}

export function getPeriodLabels(isoDate: string): { daily: string; monthly: string } {
  const clean = isoDate.slice(0, 10);
  return {
    daily: clean,
    monthly: clean.slice(0, 7),
  };
}
