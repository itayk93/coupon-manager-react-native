// @ts-ignore Explicit extension required by the Edge runtime.
import { asUntrusted } from '../_shared/untrusted.ts';

/** Keep the original message: linked pages may only list participating stores. */
export function combineCouponInput(text: string, sourceUrl: string, pageText: string): string {
  return [
    text.trim() ? `ההודעה המקורית:\n${asUntrusted(text)}` : '',
    `קישור עמוד הקופון: ${sourceUrl}\n\nתוכן העמוד (מידע משלים להודעה המקורית):\n${asUntrusted(pageText)}`,
  ].filter(Boolean).join('\n\n');
}
