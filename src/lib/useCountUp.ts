/**
 * The wallet balance renders the final amount immediately.
 *
 * It used to ease toward the target over ~700ms, which let a glance catch a
 * number that was never real (e.g. the figure part-way between an old and a
 * new balance) and ignored the reduce-motion preference. The number is the
 * mascot's one job, so it now shows the settled figure straight away; call
 * sites stay unchanged.
 */
export function useCountUp(target: number, _durationMs = 700): number {
  return target;
}
