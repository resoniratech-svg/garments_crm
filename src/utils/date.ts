export function getTodayIsoDate(timeZone = 'Asia/Kolkata'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getCurrentTimeHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatShortTimestamp(): string {
  return `Today, ${getCurrentTimeHHMM()}`;
}

export function getCurrentMonthLabel(isoDate?: string): string {
  return (isoDate ?? getTodayIsoDate()).slice(0, 7);
}

export function calculateDaysBetween(fromDate: string, toDate: string, halfDay = false): number {
  if (halfDay) {
    return /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? 0.5 : 0;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return 0;
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const startDt = new Date(Date.UTC(fy, fm - 1, fd));
  const endDt = new Date(Date.UTC(ty, tm - 1, td));
  if (
    startDt.getUTCFullYear() !== fy ||
    startDt.getUTCMonth() !== fm - 1 ||
    startDt.getUTCDate() !== fd ||
    endDt.getUTCFullYear() !== ty ||
    endDt.getUTCMonth() !== tm - 1 ||
    endDt.getUTCDate() !== td
  ) {
    return 0;
  }
  const start = startDt.getTime();
  const end = endDt.getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

export function isDatePast(isoDate: string, today?: string): boolean {
  return isoDate < (today ?? getTodayIsoDate());
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function deriveTaskStatus<T extends { status: 'Pending' | 'In Progress' | 'Completed' | 'Overdue'; dueDate: string }>(
  task: T,
  referenceDate = getTodayIsoDate()
): T['status'] {
  if (task.status === 'Completed') return 'Completed';
  if (task.dueDate && task.dueDate < referenceDate) return 'Overdue';
  return task.status;
}

export function timeToMinutes(hhmm?: string): number {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) return 10 * 60;
  const [h, m] = hhmm.trim().split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function addMinutesToTime(hhmm: string, durationMinutes: number): string {
  const total = Math.min(23 * 60 + 59, Math.max(0, timeToMinutes(hhmm) + durationMinutes));
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Returns the 7 ISO dates (Monday..Sunday) for the week containing `isoDate`.
 */
export function getWeekDatesFor(isoDate: string): string[] {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const utcDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  dt.setUTCDate(dt.getUTCDate() + offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(dt.getTime() + i * 86400000);
    return cur.toISOString().slice(0, 10);
  });
}

/**
 * Shifts an ISO date by `deltaMonths` calendar months, clamping day to the
 * target month's last valid day (handles month-ends and leap years cleanly).
 */
export function shiftMonthIso(isoDate: string, deltaMonths: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetYearMonth = (y || 2026) * 12 + ((m || 1) - 1) + deltaMonths;
  const nextYear = Math.floor(targetYearMonth / 12);
  const nextMonthIndex = ((targetYearMonth % 12) + 12) % 12; // 0..11
  const maxDay = new Date(Date.UTC(nextYear, nextMonthIndex + 1, 0)).getUTCDate();
  const nextDay = Math.min(d || 1, maxDay);
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonthIndex + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`;
}

/**
 * Returns every ISO date in the month containing `isoDate` (28/29/30/31 days).
 */
export function getMonthDatesFor(isoDate: string): string[] {
  const [yStr, mStr] = isoDate.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 1;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from(
    { length: count },
    (_, i) => `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`
  );
}

/**
 * Returns Monday-first calendar grid padded with leading/trailing nulls.
 */
export function buildMondayFirstMonthGrid(isoDate: string): Array<string | null> {
  const dates = getMonthDatesFor(isoDate);
  if (dates.length === 0) return [];
  const [y, m, d] = dates[0].split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
  const leadingNulls = firstDay === 0 ? 6 : firstDay - 1;
  const cells: Array<string | null> = Array(leadingNulls).fill(null);
  dates.forEach((dt) => cells.push(dt));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/**
 * Formats an ISO date (`YYYY-MM-DD`) into a timezone-safe month heading
 * like `"December 2026"`.
 */
export function formatMonthHeading(isoDate: string): string {
  const [yStr, mStr] = isoDate.split('-');
  const year = Number(yStr) || 2026;
  const monthIdx = Math.min(11, Math.max(0, (Number(mStr) || 1) - 1));
  return `${FULL_MONTH_NAMES[monthIdx]} ${year}`;
}
