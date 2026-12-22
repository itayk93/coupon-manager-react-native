/**
 * The password chosen on the register screen, held until the address is
 * confirmed.
 *
 * It is never sent with the sign-up request: Auth keeps the first password an
 * unconfirmed address was registered with, so whoever got there first would
 * own the account the real person later confirms.
 *
 * Memory only, never disk or route params. If the app restarts in between, the
 * verify screen sends the person to choose a password instead.
 */
let pending: { email: string; password: string } | null = null;

export function rememberPendingPassword(email: string, password: string): void {
  pending = { email: email.trim().toLowerCase(), password };
}

/** Returns the password once and forgets it. */
export function takePendingPassword(email: string): string | null {
  const match = pending?.email === email.trim().toLowerCase() ? pending.password : null;
  pending = null;
  return match;
}
