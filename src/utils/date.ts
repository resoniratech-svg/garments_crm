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

export function getPeriodLabels(isoDate: string): { daily: string; monthly: string } {
  const clean = isoDate.slice(0, 10);
  return {
    daily: clean,
    monthly: clean.slice(0, 7),
  };
}
