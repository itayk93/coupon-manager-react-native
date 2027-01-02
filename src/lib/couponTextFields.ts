import { israelParts } from "./israelTime";

/** Removes formatting characters commonly inserted into RTL messages. */
function searchableText(text: string): string {
  return text
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/&#x20;|&#32;|&nbsp;/gi, " ");
}

/** Deterministic fields that coupon messages usually label explicitly. */
export function extractCardExpiry(text: string): string | null {
  const match = searchableText(text).match(
    /(?:תוקף|תאריך\s+תוקף|expiry|exp(?:iration)?)(?:\s*(?:ה?כרטיס))?\s*(?:עד)?\s*[:：-]?\s*(0[1-9]|1[0-2])\s*\/\s*(\d{2})(?![\d/])(?!\.\d)/i
  );
  return match ? `${match[1]}/${match[2]}` : null;
}

export function extractVerificationCode(text: string): string | null {
  const match = searchableText(text).match(
    /(?:קוד\s*(?:אימות|בטחון|ביטחון)(?:\s*\((?:CVV|CVC)\))?|CVV|CVC)\s*[:：-]?\s*([A-Z0-9]{3,4})\b/i
  );
  return match?.[1] || null;
}

export function extractVoucherCode(text: string): string | null {
  return extractAllVoucherCodes(text)[0] ?? null;
}

/**
 * Every labeled field, in message order. Messages that carry several coupons
 * repeat the same block (code, CVV, expiry) per coupon, so the n-th match
 * belongs to the n-th coupon.
 */
export function extractAllVoucherCodes(text: string): string[] {
  return [...searchableText(text).matchAll(/\b(?:\d{7,12}-\d{4}|\d{4}(?:-\d{4}){3})\b/g)].map((m) => m[0]);
}

export function extractAllVerificationCodes(text: string): string[] {
  return [
    ...searchableText(text).matchAll(
      /(?:קוד\s*(?:אימות|בטחון|ביטחון)(?:\s*\((?:CVV|CVC)\))?|CVV|CVC)\s*[:：-]?\s*([A-Z0-9]{3,4})\b/gi
    ),
  ].map((m) => m[1]);
}

export function extractAllCardExpiries(text: string): string[] {
  return [
    ...searchableText(text).matchAll(
      /(?:תוקף|תאריך\s+תוקף|expiry|exp(?:iration)?)(?:\s*(?:ה?כרטיס))?\s*(?:עד)?\s*[:：-]?\s*(0[1-9]|1[0-2])\s*\/\s*(\d{2})(?![\d/])(?!\.\d)/gi
    ),
  ].map((m) => `${m[1]}/${m[2]}`);
}

/** Converts MM/YY card expiry to the coupon's last valid calendar day. */
export function cardExpiryToExpiration(cardExpiry: string): string | null {
  const match = cardExpiry.match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!match) return null;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${match[1]}-${String(lastDay).padStart(2, "0")}`;
}

/** Picks the merchant-list URL, never a later balance-check URL. */
export function extractRedemptionUrl(text: string): string | null {
  const normalized = searchableText(text);
  const labeled = normalized.match(
    /(?:לרשימת\s+(?:העסקים|בתי\s+העסק)|למימוש\s+(?:מקוון|אונליין))[^\n]*\n\s*(?:\[[^\]]*\]\()?\s*(https?:\/\/[^\s)\]]+)/i
  );
  return labeled?.[1]?.replace(/[.,]+$/, "") || null;
}

/** URL supplied by a browser share sheet. Unlike redemption URLs embedded in
 * coupon copy, this may be the only shared value and is also the page to read. */
export function extractSharedPageUrl(text: string): string | null {
  const match = searchableText(text).match(/https?:\/\/[^\s<>\])}]+/i);
  if (!match) return null;

  const candidate = match[0].replace(/[.,;:!?]+$/, "");
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Converts "תוקף השובר: 5 שנים" to an absolute date from import day. */
export function extractRelativeExpiration(text: string, now = new Date()): string | null {
  const normalized = searchableText(text);
  // Which day it is in the app's calendar (Asia/Jerusalem), not on the device and not in UTC:
  // both branches below turn "today" into a date the wallet will later judge the coupon by, and a
  // phone west of Israel would otherwise read yesterday's month for a message imported just after
  // midnight here, while UTC would already be on the previous day.
  const parts = israelParts(now) ?? { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
  if (
    /(?:תקף|בתוקף).*בחודש\s+הקלנדרי\s+של\s+יום\s+ההולדת/.test(normalized) ||
    /בחודש\s+יום\s+ההולדת/.test(normalized)
  ) {
    const year = parts.y;
    const month = parts.m;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  }

  const match = normalized.match(
    /תוקף\s+(?:ה?שובר|ה?קופון)\s*[:：-]?\s*(\d{1,2})\s*(?:שנים|שנה)(?:\s|[.,]|$)/
  );
  if (!match) return null;
  const years = Number(match[1]);
  if (years < 1 || years > 20) return null;

  const result = new Date(Date.UTC(parts.y + years, parts.m - 1, parts.d));
  return result.toISOString().slice(0, 10);
}

/** A promotion that requires sending an activation SMS before a redeemable code exists. */
export function isActivationOffer(text: string): boolean {
  // A message that already carries a redeemable voucher is a coupon, however it
  // ends: the removal footer ("להסרה יש לשלוח ... למספר ...") looks the same.
  if (extractVoucherCode(text)) return false;
  const normalized = searchableText(text);
  return /(?:להסרה\s+יש\s+לשלוח|יש\s+לשלוח)\s+\d{2,6}\s+למספר\s+\d{7,}/.test(normalized) &&
    /(?:מתנה|מבצע|הטבה|יום\s+הולדת)/.test(normalized);
}

/**
 * Reads an explicit full coupon-expiration date. MM/YY values belong to the
 * prepaid card and are handled by extractCardExpiry instead.
 */
export function extractExpiration(text: string): string | null {
  const match = searchableText(text).match(
    /(?:בתוקף|תקף|תוקף(?:\s+(?:ה?שובר|ה?קופון|ה?מתנה))?)\s*[:：-]?\s*(?:עד\s*)?(?:ל)?\s*(?:ליום\s*)?(?:לתאריך)?\s*(\d{1,2})[./](\d{1,2})[./](\d{2,4})/
  );
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const rawYear = Number(match[3]);
  const year = rawYear < 100 ? 2000 + rawYear : rawYear;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  // 31/02 parses as a number and then a date column refuses it at save time.
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year}-${`${month}`.padStart(2, "0")}-${`${day}`.padStart(2, "0")}`;
}
