/**
 * One way to fold Hebrew text before comparing it, for search and for company
 * matching.
 *
 * The same shop is written many ways: with a geresh or an apostrophe or the
 * iOS smart quote, with nikud copied out of a prayer book, with a maqaf or a
 * hyphen, with an invisible right-to-left mark from a WhatsApp message. Folding
 * only case and outer whitespace meant the coupon was in the wallet and the
 * search still found nothing.
 */
const MARKS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const QUOTES = /['"`’‘“”׳״]/g;
const DASHES = /[-\u2010-\u2015\u05BE]/g;

export function foldHebrew(value: string): string {
  return value
    .replace(MARKS, "")
    .replace(QUOTES, "")
    .replace(DASHES, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase();
}

/** The same fold with the spaces gone, for names that differ only in spacing. */
export function foldHebrewCompact(value: string): string {
  return foldHebrew(value).replace(/\s+/g, "");
}
