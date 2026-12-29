// Parsing helpers for the daily Multipass feed. They live in their own module
// so the unit tests can exercise them without running the job: importing the
// script itself starts a scrape.

/**
 * Reads a money amount the way a person reading the statement would.
 *
 * A comma or a dot can each be a decimal separator or a thousands separator,
 * and the provider uses both conventions ("1,234.56" and "1.234,56"). Whichever
 * of the two comes last is the decimal one, and the other is grouping.
 */
export function parseAmount(value) {
  if (value == null) return 0;
  const text = String(value).replace(/[^\d.,-]/g, "");
  if (!text) return 0;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let normalized = text;
  if (lastComma !== -1 && lastDot !== -1) {
    normalized = lastComma > lastDot
      ? text.replace(/\./g, "").replace(",", ".")
      : text.replace(/,/g, "");
  } else if (lastComma !== -1) {
    // "1,234" and "1,234,567" are grouped thousands; "12,5" is a decimal comma.
    normalized = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, "") : text.replace(",", ".");
  }
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

// Israel is UTC+2 in winter and UTC+3 in summer, so a fixed offset puts every
// summer transaction an hour out. Work the offset out for the date itself.
function israelOffsetMs(utcMs) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const part = (type) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  const wallClock = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"), part("second"));
  return wallClock - utcMs;
}

/**
 * Turns the provider's transaction time into an ISO instant in UTC.
 *
 * Accepts "29-12-2026 14:35", "29/12/2026", "2026-12-29" and
 * "2026-12-29T14:35"; the time is Israel wall-clock. Anything else throws: a
 * transaction stored with a NULL date is a row the identity fallback cannot
 * dedupe, so a date we cannot read has to stop the run instead of being
 * written as NULL.
 */
export function parseDate(value) {
  const text = String(value ?? "").trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
  // The provider writes DD-MM-YYYY, so a dash is always day-first. A slash is
  // only read that way when the day cannot be a month: "05/01/2026" could be
  // 5 January or 1 May, and guessing would move a transaction by months.
  const dayFirst = text.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[T ](\d{1,2}):(\d{2}))?/);
  const slashed = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (!iso && slashed && Number(slashed[1]) <= 12) {
    throw new Error(`Ambiguous transaction date: ${JSON.stringify(value)}`);
  }
  let y;
  let m;
  let d;
  let hh;
  let mm;
  if (iso) {
    [, y, m, d, hh = "0", mm = "0"] = iso;
  } else if (dayFirst || slashed) {
    [, d, m, y, hh = "0", mm = "0"] = dayFirst || slashed;
  } else {
    throw new Error(`Unrecognised transaction date: ${JSON.stringify(value)}`);
  }
  const wallClockMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
  const firstPass = wallClockMs - israelOffsetMs(wallClockMs);
  return new Date(wallClockMs - israelOffsetMs(firstPass)).toISOString();
}
