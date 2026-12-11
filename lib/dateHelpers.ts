/**
 * Dynamic Relative Date Helpers for Macroeconomic Calendars & Speed Wires.
 * Ensures calendar horizons ("Today", "This Week") and historical records always remain
 * anchored relative to the real runtime clock (never frozen to hardcoded Nov 2026 or future dates).
 */

export function getRelativeDateIso(offsetDays = 0, baseDate: Date = new Date()): string {
  const d = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function getRelativeTimestampIso(
  offsetDays = 0,
  utcTime = '13:30:00',
  baseDate: Date = new Date()
): string {
  return `${getRelativeDateIso(offsetDays, baseDate)}T${utcTime}Z`;
}

export function getCalendarHorizonLabels(baseDate: Date = new Date()): {
  todayIso: string;
  todayShort: string;
  weekIsos: string[];
  weekShortRange: string;
} {
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const todayUtc = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  const endUtc = new Date(todayUtc);
  endUtc.setUTCDate(endUtc.getUTCDate() + 6);

  const todayIso = todayUtc.toISOString().slice(0, 10);
  const todayShort = `${months[todayUtc.getUTCMonth()]} ${todayUtc.getUTCDate()}`;
  const endShort =
    endUtc.getUTCMonth() === todayUtc.getUTCMonth()
      ? `${endUtc.getUTCDate()}`
      : `${months[endUtc.getUTCMonth()]} ${endUtc.getUTCDate()}`;
  const weekIsos = Array.from({ length: 7 }, (_, i) => getRelativeDateIso(i, baseDate));

  return {
    todayIso,
    todayShort,
    weekIsos,
    weekShortRange: `${todayShort}-${endShort}`,
  };
}

const LEGACY_DATE_OFFSETS: Record<string, number> = {
  '2026-11-02': -14,
  '2026-11-04': -12,
  '2026-11-05': -11,
  '2026-11-06': -10,
  '2026-11-07': -9,
  '2026-11-09': -7,
  '2026-11-10': -6,
  '2026-11-11': -5,
  '2026-11-12': -4,
  '2026-11-14': -2,
  '2026-11-15': -1,
  '2026-11-16': 0,
  '2026-11-17': 1,
  '2026-11-18': 2,
  '2026-11-19': 3,
  '2026-11-20': 4,
  '2026-11-21': 5,
  '2026-11-22': 6,
  '2026-12-06': -3, // Historical MPC record strictly in the past relative to runtime clock
};

/**
 * Resolves any seeded ISO date string (e.g. "2026-11-16" or "2026-11-16T13:30:00Z")
 * to its corresponding live relative date anchored to runtime today.
 */
export function resolveDynamicMacroDate(seedDate: string, baseDate: Date = new Date()): string {
  const m = seedDate.match(/^(\d{4}-\d{2}-\d{2})(.*)$/);
  if (!m) return seedDate;
  const [, datePart, suffix] = m;
  const offset = LEGACY_DATE_OFFSETS[datePart];
  if (typeof offset === 'number') {
    return `${getRelativeDateIso(offset, baseDate)}${suffix}`;
  }
  return seedDate;
}
