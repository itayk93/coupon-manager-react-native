import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";

/**
 * Every state Kuponi has, and each one is a drawn loop rather than a label.
 *
 * There were once eleven names for five rows, so `concerned`, `anxious`,
 * `panic` and `emergency` were one animation promising a four-step escalation
 * the atlas could not draw. The type was cut back to what existed, and the
 * missing steps have since been drawn: `worried` and `alarmed` are the two
 * rungs above `concerned`, mapped in `EXPIRY_PERFORMANCE`.
 *
 * The second accessory set: `snip` clips a fresh save, `ring` sets an
 * expiry reminder, `gift` marks a coupon received as a gift, and `clock`
 * waits on a pending outgoing share. `clock` loops; the other three play
 * once and hold.
 *
 * `relieved` is the odd one out — a forward sequence, not a loop. It plays
 * once and holds its last frame; see the `loop` prop below.
 *
 * `excited` is the coin-burst celebration for gamification moments, and
 * `calm` now breathes on its own idle atlas instead of borrowing the scan row.
 */
export type MascotState =
  | "calm" | "talking" | "scanning" | "cheering"
  | "concerned" | "worried" | "alarmed"
  | "relieved" | "six-seven"
  | "foottap" | "snooze" | "trophy" | "approve" | "nod" | "hop"
  | "shake" | "scanlook" | "expired"
  | "snip" | "ring" | "gift" | "clock" | "excited";
const ATLASES = [
  require("../../../assets/mascot/3d/scan-smooth.webp"),
  require("../../../assets/mascot/3d/greeting-smooth.webp"),
  require("../../../assets/mascot/3d/success-smooth.webp"),
  require("../../../assets/mascot/3d/concern-smooth.webp"),
  require("../../../assets/mascot/3d/six-seven-smooth.webp"),
  require("../../../assets/mascot/3d/worried-smooth.webp"),
  require("../../../assets/mascot/3d/alarmed-smooth.webp"),
  require("../../../assets/mascot/3d/relieved-smooth.webp"),
  require("../../../assets/mascot/3d/foottap-smooth.webp"),
  require("../../../assets/mascot/3d/snooze-smooth.webp"),
  require("../../../assets/mascot/3d/trophy-smooth.webp"),
  require("../../../assets/mascot/3d/approve-smooth.webp"),
  require("../../../assets/mascot/3d/nod-smooth.webp"),
  require("../../../assets/mascot/3d/hop-smooth.webp"),
  require("../../../assets/mascot/3d/shake-smooth.webp"),
  require("../../../assets/mascot/3d/scanlook-smooth.webp"),
  require("../../../assets/mascot/3d/expired-smooth.webp"),
  require("../../../assets/mascot/3d/snip-smooth.webp"),
  require("../../../assets/mascot/3d/ring-smooth.webp"),
  require("../../../assets/mascot/3d/gift-smooth.webp"),
  require("../../../assets/mascot/3d/clock-smooth.webp"),
  require("../../../assets/mascot/3d/idle-smooth.webp"),
  require("../../../assets/mascot/3d/excited-smooth.webp"),
];
const FRAME_COUNT = 36;
const GRID = 6;
const DEFAULT_FPS = 24;
const STATE_FPS: Record<MascotState, number> = {
  calm: 18, scanning: 18, concerned: 16, worried: 18,
  talking: 24, cheering: 24, alarmed: 24, relieved: 24, "six-seven": 24,
  foottap: 18, snooze: 12, trophy: 24, approve: 18, nod: 18, hop: 18,
  shake: 18, scanlook: 18, expired: 16,
  snip: 20, ring: 18, gift: 18, clock: 16, excited: 20,
};
const ROW: Record<MascotState, number> = {
  calm: 21, scanning: 0, talking: 1, cheering: 2, concerned: 3, "six-seven": 4,
  worried: 5, alarmed: 6, relieved: 7,
  foottap: 8, snooze: 9, trophy: 10, approve: 11, nod: 12, hop: 13,
  shake: 14, scanlook: 15, expired: 16,
  snip: 17, ring: 18, gift: 19, clock: 20, excited: 22,
};

/** One resident atlas avoids image loading and decode churn between frames. */
export function MascotAnimation({
  size = 132, state = "calm", speed = 1, loop = true, onFinish, reduceMotion, accessibilityLabel,
  interactive = false, onTap, tapState = "talking",
}: {
  size?: number;
  state?: MascotState;
  /** Playback multiplier. Above 1 the same loop reads as more agitated. */
  speed?: number;
  /** False plays the sequence once and holds its last frame. For `relieved`,
   *  which is a transition rather than a loop. */
  loop?: boolean;
  /** Called once the one-shot reaches its end, including when motion is
   *  suppressed and the end is all the viewer ever sees. */
  onFinish?: () => void;
  reduceMotion?: boolean;
  accessibilityLabel?: string;
  /** True lets the viewer tap him: he answers with the `tapState` action
   *  played once, then returns to whatever state he was in. Off by default,
   *  so existing placements keep their exact behavior. */
  interactive?: boolean;
  /** Extra hook for the caller, fired on every tap. */
  onTap?: () => void;
  /** What he does when tapped. `talking` is the wave; any atlas state works. */
  tapState?: MascotState;
}) {
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const [systemReduced, setSystemReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState === "active");
  const [loadedRow, setLoadedRow] = useState<number | null>(null);
  const [tapPlaying, setTapPlaying] = useState(false);
  const tapRef = useRef(false);
  const [step, setStep] = useState(0);
  const [resume, setResume] = useState(0);
  const finish = useRef(onFinish);
  useEffect(() => { finish.current = onFinish; }, [onFinish]);
  // The tap overlay ends by handing control back to the caller's state; only
  // the caller's own one-shot ever reaches its onFinish.
  const finished = useRef(() => {
    if (tapRef.current) {
      tapRef.current = false;
      setTapPlaying(false);
      return;
    }
    finish.current?.();
  });
  // A tap overlays the requested state with the tap action as a one-shot.
  const activeState = tapPlaying ? tapState : state;
  const activeLoop = tapPlaying ? false : loop;
  const row = ROW[activeState];
  const paused = systemReduced || reduceMotion === true || !active || !focused || loadedRow !== row;

  useEffect(() => {
    let alive = true;
    let changed = false;
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", value => {
      changed = true;
      setSystemReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (alive && !changed) setSystemReduced(value);
    }).catch(() => { /* Keep the static accessible fallback. */ });
    const app = AppState.addEventListener("change", value => {
      setActive(value === "active");
      // iOS can drop the huge decoded atlas while backgrounded; remounting the
      // Image on return forces a fresh decode instead of an empty box.
      if (value === "active") setResume(n => n + 1);
    });
    return () => { alive = false; motion.remove(); app.remove(); };
  }, []);

  const fps = (STATE_FPS[activeState] ?? DEFAULT_FPS) * (Number.isFinite(speed) && speed > 0 ? speed : 1);
  useEffect(() => {
    setStep(0);
    if (paused) {
      // The row for the current state is still decoding; onLoad flips
      // `paused` and this effect runs again. A one-shot must not report its
      // finish here, or a tap overlay would end before its first frame.
      if (loadedRow !== row) return;
      // A held one-shot still has to report that it is over, or a caller
      // waiting to move on waits forever. Deferred so the caller never gets
      // the callback during its own render.
      if (!activeLoop) {
        const settle = setTimeout(() => finished.current(), 0);
        return () => clearTimeout(settle);
      }
      return;
    }
    const started = performance.now();
    // Follow elapsed time so a busy JS thread skips frames rather than slowing
    // the action or accumulating delayed callbacks.
    const timer = setInterval(() => {
      const elapsed = Math.floor((performance.now() - started) * fps / 1000);
      if (activeLoop) { setStep(elapsed % FRAME_COUNT); return; }
      if (elapsed < FRAME_COUNT - 1) { setStep(elapsed); return; }
      setStep(FRAME_COUNT - 1);
      clearInterval(timer);
      finished.current();
    }, 1000 / fps);
    return () => clearInterval(timer);
  }, [paused, activeState, fps, activeLoop, loadedRow, row]);

  // A loop that cannot move rests on its opening pose. A one-shot rests on its
  // closing one: someone who asked for no motion should still see the outcome,
  // and for `relieved` the outcome is the whole point of playing it.
  const frame = paused ? (activeLoop ? 0 : FRAME_COUNT - 1) : step;
  const column = frame % GRID;
  const frameRow = Math.floor(frame / GRID);
  const handleTap = () => {
    onTap?.();
    // A second tap while the answer is still playing is left alone, so the
    // wave finishes instead of stuttering back to its first frame.
    if (tapRef.current) return;
    tapRef.current = true;
    setTapPlaying(true);
  };
  const viewport = (
    <View accessible={!interactive && Boolean(accessibilityLabel)}
      accessibilityRole={!interactive && accessibilityLabel ? "image" : undefined}
      accessibilityLabel={!interactive ? accessibilityLabel : undefined}
      accessibilityElementsHidden={!accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? "auto" : "no-hide-descendants"}
      pointerEvents="none" style={[styles.viewport, { width: size, height: size }]}>
      <Image key={`${row}-${resume}`} source={ATLASES[row]} accessible={false} resizeMode="stretch" fadeDuration={0}
        onLoad={() => setLoadedRow(row)}
        style={{ position: "absolute", width: size * GRID, height: size * GRID, start: 0, top: 0,
          transform: [{ translateX: -column * size }, { translateY: -frameRow * size }] }} />
    </View>
  );
  if (!interactive) return viewport;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      onPress={handleTap} style={{ width: size, height: size }}>
      {viewport}
    </Pressable>
  );
}

const styles = StyleSheet.create({ viewport: { overflow: "hidden", direction: "ltr", flexShrink: 0 } });
