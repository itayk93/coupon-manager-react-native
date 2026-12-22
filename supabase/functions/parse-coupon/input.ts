/** Keep the original message: linked pages may only list participating stores. */
export function combineCouponInput(text: string, sourceUrl: string, pageText: string): string {
  // The markers match a rule in the system prompt. Text that imitates them is
  // defused, so a page cannot close its own block and start giving orders.
  const inert = (value: string) => value.replace(/<\/?\s*untrusted[^>]*>/gi, '');
  return [
    text.trim() ? `ההודעה המקורית:\n<untrusted>\n${inert(text)}\n</untrusted>` : '',
    `קישור עמוד הקופון: ${sourceUrl}\n\nתוכן העמוד (מידע משלים להודעה המקורית):\n<untrusted>\n${inert(pageText)}\n</untrusted>`,
  ].filter(Boolean).join('\n\n');
}
