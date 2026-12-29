/**
 * Display-side helpers for the notifications screen.
 *
 * Kept separate from the screen so the legacy-English translation and the
 * duplicate-merge can be unit tested without mounting the whole feed.
 */

export type NotificationFeedItem = {
  id: string;
  kind?: string | null;
  type?: "warning" | "system";
  title: string;
  message: string;
  urgent?: boolean;
};

/**
 * Bidi marks a sender put in for a banner. The screen lays text out with real
 * styles, so here they only ever leak — into a dedupe key, or a regex anchor.
 */
const BIDI_MARKS = /[\u200E\u200F\u2066-\u2069]/g;

/**
 * Translate English notification rows written before kinds were localised, and
 * drop any banner layout marks the row was stored with.
 */
export function legacyHebrew(value: string): string {
  return value
    .replace(BIDI_MARKS, "")
    .replace(/^You now have access to (.+) coupon$/i, "קיבלת גישה לקופון של $1")
    .replace(/^Access to (.+) coupon was revoked$/i, "הגישה לקופון של $1 בוטלה")
    .replace(/^You revoked access to (.+) coupon$/i, "ביטלת את הגישה לקופון של $1")
    .replace(/ accepted your shared coupon$/i, " אישר/ה את הקופון ששיתפת");
}

/**
 * Merge two feeds (live expiry warnings + stored rows) without repeating the
 * same event. Identity is kind/type + title + message, case-folded.
 *
 * The first copy wins: a live warning keeps its urgency and its place instead of
 * being replaced by the stored row behind it (a Map overwrote the value while
 * keeping the first position, which is how an urgent warning came out not
 * urgent). The key is compared after `legacyHebrew`, so a stored row that still
 * carries its old English wording or a banner's bidi marks matches the live one
 * instead of showing twice.
 *
 * Duplicates inside one feed are still collapsed, which is what the stored feed
 * needs: the same event written twice is one notification.
 */
export function mergeNotificationFeeds<T extends NotificationFeedItem>(feeds: T[][]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const feed of feeds) {
    for (const item of feed) {
      const key = `${item.kind || item.type || "system"}:${legacyHebrew(item.title)}:${legacyHebrew(item.message)}`
        .toLocaleLowerCase("he");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}
