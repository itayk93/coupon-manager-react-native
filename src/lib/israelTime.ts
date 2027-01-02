export const ISRAEL_TZ = "Asia/Jerusalem";

export type IsraelDateParts = {
  y: number;
  /** 1-based month (1..12). */
  m: number;
  d: number;
  hour: number;
  offsetMs: number;
};

/** Israel wall-clock date parts for an instant, or null when Intl cannot say. */
export function israelParts(now: Date = new Date()): IsraelDateParts | null {
  try {
    const parts: Record<string, string> = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: ISRAEL_TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(now)
      .forEach((part) => {
        parts[part.type] = part.value;
      });
    const y = Number(parts.year);
    const m = Number(parts.month);
    const d = Number(parts.day);
    const hour = Number(parts.hour) % 24;
    const wallAsUtc = Date.UTC(y, m - 1, d, hour, Number(parts.minute), Number(parts.second));
    if (!Number.isFinite(wallAsUtc)) return null;
    return { y, m, d, hour, offsetMs: wallAsUtc - Math.floor(now.getTime() / 1000) * 1000 };
  } catch {
    return null;
  }
}

/** Calendar date key ("YYYY-MM-DD") in Asia/Jerusalem for an instant. */
export function israelDateKey(value: Date): string {
  const parts = israelParts(value);
  if (parts) return `${parts.y}-${String(parts.m).padStart(2, "0")}-${String(parts.d).padStart(2, "0")}`;
  return value.toISOString().slice(0, 10);
}

export function formatYearMonth(year: number, month1Based: number): string {
  return `${year}-${String(month1Based).padStart(2, "0")}`;
}

/** Calendar month key ("YYYY-MM") in Asia/Jerusalem. */
export function israelYearMonth(now: Date = new Date()): string {
  const parts = israelParts(now);
  if (parts) return formatYearMonth(parts.y, parts.m);
  return formatYearMonth(now.getFullYear(), now.getMonth() + 1);
}

/** 1-based day of month in Asia/Jerusalem. */
export function israelDayOfMonth(now: Date = new Date()): number {
  const parts = israelParts(now);
  return parts ? parts.d : now.getDate();
}

export function parseYearMonth(ym: string): { year: number; month: number } | null {
  const match = ym.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  const d = new Date(Date.UTC(parsed.year, parsed.month - 1 + deltaMonths, 1));
  return formatYearMonth(d.getUTCFullYear(), d.getUTCMonth() + 1);
}

export function previousYearMonth(ym: string): string {
  return shiftYearMonth(ym, -1);
}

export function nextYearMonth(ym: string): string {
  return shiftYearMonth(ym, 1);
}

/**
 * Exact UTC instant for `YYYY-MM-DD 00:00:00` in Asia/Jerusalem.
 * Samples noon UTC of that date to get the active offset (DST transitions happen
 * at 02:00, so midnight's offset matches the previous afternoon's or can be
 * refined in one step).
 */
export function israelMidnightInstant(year: number, month1Based: number, day: number): Date {
  const probe = new Date(Date.UTC(year, month1Based - 1, day, 12, 0, 0));
  const parts = israelParts(probe);
  if (!parts) return new Date(year, month1Based - 1, day);
  // First estimate using noon's offset; refine once in case of 02:00 DST shift.
  const est = new Date(Date.UTC(year, month1Based - 1, day, 0, 0, 0) - parts.offsetMs);
  const check = israelParts(est);
  if (check && check.d === day && check.hour === 0) return est;
  const prevProbe = new Date(Date.UTC(year, month1Based - 1, day - 1, 18, 0, 0));
  const prevParts = israelParts(prevProbe);
  if (!prevParts) return est;
  return new Date(Date.UTC(year, month1Based - 1, day, 0, 0, 0) - prevParts.offsetMs);
}

/**
 * The instant of a wall-clock time in Israel, e.g. 09:00 on a given day.
 *
 * Reminders are set in Israel's clock, not the device's: a phone that travelled is still told
 * about a coupon at nine in the morning here. The offset is read at the target instant, so a
 * summer date and a winter date each get their own.
 */
export function israelWallClockInstant(
  year: number,
  month1Based: number,
  day: number,
  hour: number,
  minute = 0
): Date {
  const guess = Date.UTC(year, month1Based - 1, day, hour, minute);
  const parts = israelParts(new Date(guess));
  if (!parts) return new Date(guess);
  return new Date(guess - parts.offsetMs);
}

export function israelMonthBounds(ym: string): {
  startMs: number;
  endMs: number;
  startDate: Date;
  endDate: Date;
} {
  const parsed = parseYearMonth(ym);
  if (!parsed) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return { startMs: start.getTime(), endMs: end.getTime(), startDate: start, endDate: end };
  }
  const next = parseYearMonth(nextYearMonth(ym))!;
  const startDate = israelMidnightInstant(parsed.year, parsed.month, 1);
  const endDate = israelMidnightInstant(next.year, next.month, 1);
  return {
    startMs: startDate.getTime(),
    endMs: endDate.getTime(),
    startDate,
    endDate,
  };
}

/**
 * The next 00:00 in Israel.
 */
export function endOfIsraelDay(now: Date = new Date()): Date {
  const parts = israelParts(now);
  if (!parts) return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d + 1) - parts.offsetMs);
}

/** Whole days from today (Israel) to a yyyy-MM-dd expiry. Negative = already past. */
export function israelDaysUntil(expiration: string | null | undefined, now: Date = new Date()): number | null {
  const match = expiration?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const parts = israelParts(now);
  const today = parts
    ? Date.UTC(parts.y, parts.m - 1, parts.d)
    : Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const end = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Math.round((end - today) / 86_400_000);
}

const HEBREW_MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
];

export function israelMonthLabel(ym: string, withYear = true): string {
  const parsed = parseYearMonth(ym);
  if (!parsed) return ym;
  const name = HEBREW_MONTHS[parsed.month - 1] ?? ym;
  return withYear ? `${name} ${parsed.year}` : name;
}
