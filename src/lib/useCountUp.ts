import { useEffect, useRef, useState } from "react";

/**
 * Eases a displayed number toward its latest target instead of snapping to
 * it: the wallet balance counts up (or down) over ~700ms whenever the real
 * figure changes. Ease-out cubic, so the last shekels land softly.
 *
 * A plain interval drives it — the figure is text, so there is nothing to
 * hand to the native driver, and 30fps of setState is cheap for one number.
 */
export function useCountUp(target: number, durationMs = 700): number {
  const [display, setDisplay] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    const start = Date.now();
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const value = from + (target - from) * eased;
      setDisplay(value);
      if (p >= 1) {
        fromRef.current = target;
        clearInterval(id);
      }
    }, 33);
    return () => clearInterval(id);
  }, [target, durationMs]);

  return display;
}
