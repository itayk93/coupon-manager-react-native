import type { ParsedCoupon } from "@/types/coupon";
import { formatDateShort } from "@/lib/formatDate";
import { formatIls, formatIlsCompact } from "@/lib/formatIls";

export type IslandCopy = { title: string; message?: string; mascotState?: "approve" };

/** Whole amounts read better without agorot; a 199.90 voucher keeps them. */
function amount(value: number): string {
  return Number.isInteger(value) ? formatIlsCompact(value) : formatIls(value);
}

/** "₪ 200 · בתוקף עד 12/03/2027", or whatever part of it the parser found. */
function details(coupon: ParsedCoupon): string | undefined {
  const parts: string[] = [];
  if (typeof coupon.value === "number" && Number.isFinite(coupon.value) && coupon.value > 0) {
    parts.push(amount(coupon.value));
  }
  const expiry = formatDateShort(coupon.expiration);
  if (expiry) parts.push(`בתוקף עד ${expiry}`);
  return parts.length ? parts.join(" · ") : undefined;
}

/**
 * What the island says when the smart parser hands a coupon to the add form.
 *
 * The form opens already filled in, and the island is the one line that tells
 * the user why: this is what was read off their text or photo, so check it
 * before saving. Only the first coupon is opened, so when the parser found
 * several (`found`) the island says so rather than letting the rest vanish
 * silently.
 */
export function parsedCouponIsland(first: ParsedCoupon, found = 1): IslandCopy {
  const company = first.company?.trim();

  if (found > 1) {
    const opened = [company, details(first)].filter(Boolean).join(" · ");
    return {
      title: `זיהינו ${found} קופונים`,
      message: opened ? `נעבור עליהם אחד אחד. הראשון: ${opened}` : "נעבור עליהם אחד אחד",
    };
  }

  return {
    title: company ? `זיהינו קופון של ${company}` : "זיהינו קופון",
    message: details(first) ?? "בדקו את הפרטים ושמרו",
  };
}

/**
 * What the island says once usages the smart parser read off a screenshot or
 * an SMS have been saved. The review happens in a modal, which covers the
 * island, so the island speaks after it closes: what was recorded, and what is
 * left on the coupon as the server now counts it.
 *
 * `amount` is the total of the saved usages, or null when the server skipped
 * some as duplicates and the total of the rest is not known here.
 */
export function recordedUsageIsland(usage: {
  company: string;
  count: number;
  amount: number | null;
  remaining: number;
  fullyUsed: boolean;
}): IslandCopy {
  const company = usage.company.trim();
  const where = company ? ` ב${company}` : "";
  const title = usage.count === 1 ? `עדכנו שימוש${where}` : `עדכנו ${usage.count} שימושים${where}`;
  const after = usage.fullyUsed || usage.remaining <= 0
    ? "הקופון נוצל עד הסוף"
    : `נשארו ${amount(usage.remaining)}`;
  return {
    title,
    message: usage.amount && usage.amount > 0 ? `${amount(usage.amount)} · ${after}` : after,
    // Partial usage is a confirmation: the balance dropped and stayed positive.
    // Full usage belongs to the celebration overlay, so the island stays copy-only.
    mascotState: usage.fullyUsed || usage.remaining <= 0 ? undefined : "approve",
  };
}
