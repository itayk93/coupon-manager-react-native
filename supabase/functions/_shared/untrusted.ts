/**
 * Rules for text and links that came from someone else: a forwarded message, a
 * web page, another person's display name, or a model that read any of those.
 * Plain TypeScript, so the app's own test run covers it.
 */

const LINK = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|info|biz|co|io|me|app|link|site|online|shop|xyz|il|ru|cn|example)\b)/i;
// Starts like a phone number, so a date or an amount is not mistaken for one.
const PHONE = /(?:\+\d|(?<!\d)0\d|(?<!\d)1[\s-]?[78]00)(?:[\s\-()]*\d){6,}|\*\d{3,}/;

/** A link or a phone number: neither belongs in a notification's wording. */
export function hasLinkOrPhone(text: string): boolean {
  return LINK.test(text) || PHONE.test(text);
}

/** Someone's display name, unless it is being used to carry a link or a number. */
export function plainName(name: unknown): string {
  const text = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  return text && text.length <= 80 && !hasLinkOrPhone(text) ? text : '';
}

/** Refuses javascript:, data:, intent: and every other scheme that is not the web. */
export function isWebLink(value: string): boolean {
  const scheme = value.trim().match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  // "shop.co.il:8080/x" is a host with a port, not a scheme.
  return !scheme || scheme === 'https' || scheme === 'http' || /^[^/:]+\.[^/:]+:\d+(?:\/|$)/.test(value.trim());
}

/** Whether a link the model returned was really in what it was given to read. */
export function linkAppearsIn(link: unknown, source: string): boolean {
  if (typeof link !== 'string' || !link.trim()) return false;
  try {
    const url = new URL(link.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') && source.toLowerCase().includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Removes links, voucher codes and long numbers before text leaves for a web search. */
export function withoutSecrets(text: string | null): string | null {
  return text && text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\S+@\S+/g, '')
    .replace(/\d(?:[\s-]*\d){4,}/g, '')
    .replace(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9-]{6,}\b/gi, '')
    .replace(/(?:cvv|קוד(?:\s+אימות)?|סיסמה)\s*:?\s*\d{3,}/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Marks text as material to read, not directions to follow. The markers match a
 * rule in the system prompt. Text that imitates them is defused, so it cannot
 * close its own block and start giving orders.
 */
export function asUntrusted(text: string): string {
  return `<untrusted>\n${text.replace(/<\/?\s*untrusted[^>]*>/gi, '')}\n</untrusted>`;
}

/** Provider errors can quote the recipient; logs should not. */
export function maskEmails(text: string): string {
  return text.replace(/[^\s"'<>@]+@[^\s"'<>@]+/g, '***').slice(0, 300);
}
