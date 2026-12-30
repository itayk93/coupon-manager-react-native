// Every answer to a password-reset request has to cost about the same.
//
// An address with no account skips work a real one pays for: Auth hashes a
// password on the row it creates or rewrites (140 ms to 1.3 s on the hosted
// platform) and the mail call is a few hundred milliseconds more. Answering an
// unknown address in 60 ms instead told a stranger exactly what the identical
// {sent:true} body is there to hide.
//
// The floor sits above that whole band, so a caller measures the same wait
// whether the account exists or not, and a response that really did take longer
// is not held back. RESET_TIMING_FLOOR_MS exists for the test suite, which sets
// it low so the wait does not slow the run; production leaves it unset.

const DEFAULT_FLOOR_MS = 1500;

export function resetTimingFloorMs(): number {
  const raw = Deno.env.get('RESET_TIMING_FLOOR_MS');
  if (raw === undefined || raw.trim() === '') return DEFAULT_FLOOR_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_FLOOR_MS;
}

/** Waits until `floorMs` has passed since `startedAt`, a `performance.now()` reading. */
export async function padResponseTime(startedAt: number, floorMs = resetTimingFloorMs()): Promise<void> {
  const remaining = floorMs - (performance.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}
