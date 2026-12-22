/**
 * What a caller may be told about an unexpected failure. Our own codes
 * (`NOT_FOUND`, `INVALID_INPUT`) pass; anything else is a library, database or
 * provider message and stays in the server log.
 */
export function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message
    : typeof (error as { message?: unknown } | null)?.message === 'string' ? (error as { message: string }).message
    : '';
  return /^[A-Z][A-Z0-9_]{2,60}$/.test(message) ? message : 'INTERNAL_ERROR';
}
