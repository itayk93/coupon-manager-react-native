/**
 * A coupon's link can come from a forwarded message, so it is never opened
 * blind: only web links, always over https, and with the site's name to show.
 */
export function couponLink(raw: string | null | undefined): { url: string; host: string } | null {
  const text = raw?.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) return null;
    return { url: url.toString(), host: url.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
}
