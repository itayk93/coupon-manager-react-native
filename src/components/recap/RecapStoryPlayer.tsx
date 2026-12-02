import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type DimensionValue,
  AccessibilityInfo,
  Image,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEventListener } from "expo";
import * as Haptics from "expo-haptics";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  ZoomIn,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Award, Coins, Gift, Pause, Receipt, Share2, ShieldAlert, Sparkles, Star, TrendingUp, X } from "lucide-react-native";
import { Kuponi } from "@/components/ui/Kuponi";
import { IlsAmount } from "@/components/ui/IlsAmount";
import type { RecapStory, ScenePalette, StoryScene } from "@/lib/recapStory";
import { sceneDurationMs } from "@/lib/recapStory";
import { fonts } from "@/lib/theme";

/** AI-generated celebration art (ChatGPT, on-model from the approved reference):
 *  the hero scene's centerpiece. Quiet months keep the live mascot loop. */
const HERO_ART = require("../../../assets/recap/kuponi-coin-celebration.png");
/** Same session, same character: the trophy lift for winning beats. */
const TROPHY_ART = require("../../../assets/recap/kuponi-trophy.png");
/** And the confetti wave that closes the story. */
const CLOSING_ART = require("../../../assets/recap/kuponi-confetti-wave.png");
/** The hero centerpiece as a looping video: generated with Google's Omni
 *  (Flow) from the shipped hero art, mirrored into a seamless 8s boomerang,
 *  compressed to ~1MB. Live text stays on top; reduced motion keeps the
 *  still art below. */
const HERO_VIDEO = require("../../../assets/recap/hero-loop.mp4");

/** One ambient silk loop per scene world, generated with Google's Omni (Flow)
 *  from gradient art in each scene's palette, crossfaded into seamless
 *  forward-only loops. The video is the scene's backdrop; live text and art
 *  stay on top, and reduced motion keeps the flat gradient + still art. */
const SCENE_VIDEOS = {
  intro: require("../../../assets/recap/intro-loop.mp4"),
  gifts: require("../../../assets/recap/gifts-loop.mp4"),
  compare: require("../../../assets/recap/compare-loop.mp4"),
  topCompany: require("../../../assets/recap/topCompany-loop.mp4"),
  stats: require("../../../assets/recap/stats-loop.mp4"),
  personality: require("../../../assets/recap/personality-loop.mp4"),
  closing: require("../../../assets/recap/closing-loop.mp4"),
} as const;
const LOST_VIDEOS = {
  clean: require("../../../assets/recap/lost-gold-loop.mp4"),
  lost: require("../../../assets/recap/lost-crimson-loop.mp4"),
} as const;

/** The video backdrop for a scene, or null when the scene keeps its flat world. */
function sceneVideoSource(scene: StoryScene): number | null {
  if (scene.kind === "lost") return scene.clean ? LOST_VIDEOS.clean : LOST_VIDEOS.lost;
  if (scene.kind === "hero") return scene.amount > 0 ? HERO_VIDEO : null;
  if (scene.kind in SCENE_VIDEOS) return SCENE_VIDEOS[scene.kind as keyof typeof SCENE_VIDEOS];
  return null;
}

const TICK_MS = 50;

function hapticSelect() {
  if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
}
function hapticSuccess() {
  if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Slowly drifting shapes that keep every scene alive between beats. */
function Ambient({ palette, reducedMotion }: { palette: ScenePalette; reducedMotion: boolean }) {
  const drift1 = useSharedValue(0);
  const drift2 = useSharedValue(0);
  const spin = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    drift1.value = withRepeat(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.quad) }), -1, true);
    drift2.value = withRepeat(withTiming(1, { duration: 11000, easing: Easing.inOut(Easing.quad) }), -1, true);
    spin.value = withRepeat(withTiming(360, { duration: 40000, easing: Easing.linear }), -1, false);
  }, [drift1, drift2, reducedMotion, spin]);

  const s1 = useAnimatedStyle(() => ({
    transform: [{ translateY: drift1.value * -10 }, { translateX: drift1.value * 6 }],
  }));
  const s2 = useAnimatedStyle(() => ({
    transform: [{ translateY: drift2.value * 12 }, { translateX: drift2.value * -8 }],
  }));
  const s3 = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.blob, styles.blobTop, { backgroundColor: palette.accent, opacity: 0.08 }, s1]} />
      <Animated.View style={[styles.blob, styles.blobBottom, { backgroundColor: palette.accent, opacity: 0.06 }, s2]} />
      <Animated.View style={[styles.ring, { borderColor: palette.accent, opacity: 0.12 }, s3]} />
    </View>
  );
}

/**
 * Type as form: the hero amount repeated huge and faint behind the content,
 * the way Wrapped clones its numerals into patterns. Pure backdrop — the
 * readable number still arrives on a flat color below.
 */
function NumeralBackdrop({ text, color }: { text: string; color: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {([
        { top: "-4%", start: -30, rotate: "-8deg" },
        { top: "34%", start: 60, rotate: "7deg" },
        { top: "72%", start: -10, rotate: "-6deg" },
      ] as { top: DimensionValue; start: number; rotate: string }[]).map((row, i) => (
        <Text
          key={i}
          style={[
            styles.backdropNumeral,
            { top: row.top, start: row.start, color, transform: [{ rotate: row.rotate }] },
          ]}
        >
          {text}
        </Text>
      ))}
    </View>
  );
}

/** One coin in the eruption above Kuponi's head on the hero scene. */
function BurstCoin({ leftPct, delay, durationMs, size, drift }: { leftPct: number; delay: number; durationMs: number; size: number; drift: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: durationMs, easing: Easing.out(Easing.quad) }), -1, false));
  }, [delay, durationMs, t]);
  const style = useAnimatedStyle(() => ({
    left: `${leftPct}%`,
    opacity: interpolate(t.value, [0, 0.1, 0.72, 1], [0, 1, 1, 0]),
    transform: [
      { translateY: interpolate(t.value, [0, 1], [8, -84]) },
      { translateX: interpolate(t.value, [0, 1], [0, drift]) },
      { rotate: `${interpolate(t.value, [0, 1], [0, drift * 4])}deg` },
      { scale: interpolate(t.value, [0, 0.18, 1], [0.6, 1, 0.95]) },
    ],
  }));
  return (
    <Animated.View style={[styles.burstCoin, style]}>
      <Coins size={size} color="#fde047" />
    </Animated.View>
  );
}

/** Soft sunburst rays, drawn once as a white asset and tinted per scene. */
const RAYS_ART = require("../../../assets/recap/rays.png");

/** Edge positions for backdrop ornaments, kept clear of the centered content. */
const ORNAMENT_SPOTS = [
  { top: "11%", left: "7%" },
  { top: "19%", left: "83%" },
  { top: "68%", left: "5%" },
  { top: "76%", left: "86%" },
  { top: "44%", left: "88%" },
  { top: "58%", left: "4%" },
] as const;

type Spot = (typeof ORNAMENT_SPOTS)[number];

/** One twinkling ornament: opacity and scale breathe on a staggered loop. */
function Twinkle({ spot, delay, children }: { spot: Spot; delay: number; children: React.ReactNode }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 2800 + (delay % 900), easing: Easing.inOut(Easing.quad) }), -1, true),
    );
  }, [delay, t]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 1], [0.05, 0.2]),
    transform: [{ scale: interpolate(t.value, [0, 1], [0.85, 1.08]) }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", top: spot.top, left: spot.left }, style]}>
      {children}
    </Animated.View>
  );
}

/** One slow-floating ornament: drifts on a long lazy loop. */
function Floater({
  spot,
  delay,
  durationMs,
  sink,
  children,
}: {
  spot: Spot;
  delay: number;
  durationMs: number;
  sink?: boolean;
  children: React.ReactNode;
}) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: durationMs, easing: Easing.inOut(Easing.sin) }), -1, true),
    );
  }, [delay, durationMs, t]);
  const style = useAnimatedStyle(() => ({
    opacity: sink ? 0.06 : 0.1,
    transform: [
      { translateY: interpolate(t.value, [0, 1], [0, sink ? 12 : -12]) },
      { rotate: `${interpolate(t.value, [0, 1], [-3, 3])}deg` },
    ],
  }));
  return (
    <Animated.View style={[{ position: "absolute", top: spot.top, left: spot.left }, style]}>
      {children}
    </Animated.View>
  );
}

/** A field of small sparkles that twinkle across the scene's edges. */
function SparkleField({ color }: { color: string }) {
  const sizes = [14, 18, 12, 20, 13, 16];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {ORNAMENT_SPOTS.map((spot, i) => (
        <Twinkle key={i} spot={spot} delay={i * 430}>
          {i % 2 === 0 ? <Sparkles size={sizes[i]} color={color} /> : <Star size={sizes[i]} color={color} />}
        </Twinkle>
      ))}
    </View>
  );
}

/** A few large icons drifting slowly at the edges, themed per scene. */
function IconDriftField({
  color,
  icons,
  sink,
}: {
  color: string;
  icons: { Icon: typeof Coins; size: number }[];
  sink?: boolean;
}) {
  const spots = [ORNAMENT_SPOTS[1], ORNAMENT_SPOTS[2], ORNAMENT_SPOTS[4]];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {icons.slice(0, 3).map(({ Icon, size }, i) => (
        <Floater key={i} spot={spots[i]} delay={i * 1600} durationMs={9000 + i * 1500} sink={sink}>
          <Icon size={size} color={color} />
        </Floater>
      ))}
    </View>
  );
}

/** The sunburst rays, spinning so slowly it reads as light rather than motion. */
function RaysOverlay({ color }: { color: string }) {
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.value = withRepeat(withTiming(360, { duration: 60000, easing: Easing.linear }), -1, false);
  }, [spin]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.raysWrap, style]}>
        <Image source={RAYS_ART} style={[styles.raysArt, { tintColor: color }]} resizeMode="cover" />
      </Animated.View>
    </View>
  );
}

/** Small confetti squares drifting down behind the closing card. */
function ConfettiDrift() {
  const colors = ["#fde047", "#f472b6", "#34d399", "#60a5fa"];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {ORNAMENT_SPOTS.slice(0, 4).map((spot, i) => (
        <Floater key={i} spot={spot} delay={i * 1400} durationMs={9000 + i * 1200}>
          <View style={{ width: 10, height: 14, borderRadius: 3, backgroundColor: colors[i] }} />
        </Floater>
      ))}
    </View>
  );
}

/** The hero's video centerpiece: Kuponi's celebration as a full-bleed
 *  muted loop behind the live text. Replaces the static art, rays and coin
 *  burst on the money hero scene. */
function SceneVideo({ source }: { source: number }) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  // The first play() can land before the source is ready, so start again
  // once the player reports it can actually render frames.
  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "readyToPlay") player.play();
  });
  return <VideoView player={player} style={styles.heroVideoFill} contentFit="cover" nativeControls={false} pointerEvents="none" />;
}

/**
 * The themed motion layer behind each scene: sparkles, drifting icons,
 * type as pattern and slow light rays, matched to the scene's mood. All
 * loops are transform/opacity only, and everything rests under reduced
 * motion.
 */
function SceneBackdrop({ scene, reducedMotion, hasVideo }: { scene: StoryScene; reducedMotion: boolean; hasVideo: boolean }) {
  // A video backdrop already carries the motion, so the code-made layer rests.
  if (reducedMotion || hasVideo) return null;
  const c = scene.palette.onBackground;
  switch (scene.kind) {
    case "intro":
      return (
        <>
          <RaysOverlay color={c} />
          <SparkleField color={c} />
        </>
      );
    case "hero":
      // The money hero plays its video centerpiece instead of a backdrop.
      return scene.amount > 0 ? null : <SparkleField color={c} />
    case "gifts":
      return (
        <>
          <IconDriftField color={c} icons={[{ Icon: Gift, size: 34 }, { Icon: Gift, size: 26 }, { Icon: Gift, size: 30 }]} />
          <SparkleField color={c} />
        </>
      );
    case "compare":
      return (
        <>
          <NumeralBackdrop text="%" color={c} />
          <IconDriftField color={c} icons={[{ Icon: TrendingUp, size: 34 }, { Icon: TrendingUp, size: 26 }, { Icon: TrendingUp, size: 30 }]} />
        </>
      );
    case "topCompany":
      return (
        <>
          <NumeralBackdrop text="1" color={c} />
          <SparkleField color={c} />
        </>
      );
    case "stats":
      return <SparkleField color={c} />;
    case "personality":
      return (
        <>
          <RaysOverlay color={c} />
          <SparkleField color={c} />
        </>
      );
    case "lost":
      return scene.clean ? (
        <>
          <RaysOverlay color="#fde047" />
          <SparkleField color="#fde047" />
        </>
      ) : (
        <IconDriftField color={c} sink icons={[{ Icon: Receipt, size: 32 }, { Icon: Receipt, size: 26 }, { Icon: Receipt, size: 28 }]} />
      );
    case "yearChart":
      return <SparkleField color={c} />;
    case "closing":
      return (
        <>
          <RaysOverlay color={c} />
          <SparkleField color={c} />
          <ConfettiDrift />
        </>
      );
  }
}

/** A fountain of coins that keeps erupting over the hero mascot's head. */
function CoinBurst({ reducedMotion }: { reducedMotion: boolean }) {
  const coins = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => ({
        leftPct: 28 + ((i * 41) % 44),
        delay: i * 520,
        durationMs: 2300 + (i % 3) * 450,
        size: 15 + (i % 3) * 5,
        drift: (i % 2 === 0 ? 1 : -1) * (6 + (i % 4) * 4),
      })),
    [],
  );
  if (reducedMotion) return null;
  return (
    <View style={styles.burst} pointerEvents="none">
      {coins.map((c, i) => (
        <BurstCoin key={i} {...c} />
      ))}
    </View>
  );
}

function CoinRain({ active, reducedMotion }: { active: boolean; reducedMotion: boolean }) {
  const drops = useMemo(() => Array.from({ length: 9 }, (_, i) => 8 + ((i * 19) % 84)), []);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {drops.map((leftPct, i) => {
        if (reducedMotion || !active) return null;
        return (
          <Animated.View
            key={i}
            entering={FadeInDown.delay(350 + i * 160).duration(900).withInitialValues({
              transform: [{ translateY: -60 }],
              opacity: 0,
            })}
            style={[styles.coinDrop, { left: `${leftPct}%` }]}
          >
            <Coins size={16 + (i % 3) * 4} color="#fde047" />
          </Animated.View>
        );
      })}
    </View>
  );
}

function CompareBars({ scene, active, reducedMotion }: { scene: Extract<StoryScene, { kind: "compare" }>; active: boolean; reducedMotion: boolean }) {
  const max = Math.max(1, scene.current, scene.previous);
  const curH = Math.max(10, Math.round((scene.current / max) * 150));
  const prevH = Math.max(10, Math.round((scene.previous / max) * 150));
  const cur = useSharedValue(reducedMotion ? curH : 8);
  const prev = useSharedValue(reducedMotion ? prevH : 8);

  useEffect(() => {
    if (!active) return;
    prev.value = reducedMotion ? prevH : withTiming(prevH, { duration: 700, easing: Easing.out(Easing.cubic) });
    cur.value = reducedMotion ? curH : withDelay(350, withTiming(curH, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [active, cur, curH, prev, prevH, reducedMotion]);

  const curStyle = useAnimatedStyle(() => ({ height: cur.value }));
  const prevStyle = useAnimatedStyle(() => ({ height: prev.value }));

  return (
    <View style={styles.barsRow}>
      <View style={styles.barCol}>
        <Text style={[styles.barAmount, { color: scene.palette.muted }]}>₪{scene.previous}</Text>
        <View style={styles.barTrack}>
          <Animated.View style={[styles.barFill, { backgroundColor: "rgba(255,255,255,0.28)" }, prevStyle]} />
        </View>
        <Text style={[styles.barLabel, { color: scene.palette.muted }]}>{scene.previousLabel}</Text>
      </View>
      <View style={styles.barCol}>
        <Text style={[styles.barAmount, { color: scene.palette.onBackground }]}>₪{scene.current}</Text>
        <View style={styles.barTrack}>
          <Animated.View style={[styles.barFill, { backgroundColor: scene.palette.accent }, curStyle]} />
        </View>
        <Text style={[styles.barLabel, { color: scene.palette.onBackground }]}>{scene.currentLabel}</Text>
      </View>
    </View>
  );
}

function YearBars({ scene, active, reducedMotion }: { scene: Extract<StoryScene, { kind: "yearChart" }>; active: boolean; reducedMotion: boolean }) {
  const max = Math.max(1, ...scene.months.map((m) => m.saved));
  return (
    <View style={styles.yearBarsRow}>
      {scene.months.map((m, i) => {
        const pct = Math.max(4, Math.round((m.saved / max) * 100));
        const fill = (
          <View
            style={[
              styles.yearBarFill,
              {
                height: `${pct}%`,
                backgroundColor: m.isBest ? scene.palette.accent : "rgba(255,255,255,0.32)",
                opacity: m.saved > 0 ? 1 : 0.25,
              },
            ]}
          />
        );
        return (
          <View key={m.shortLabel + i} style={styles.yearBarCol}>
            <View style={styles.yearBarTrack}>
              {reducedMotion || !active ? (
                fill
              ) : (
                <Animated.View entering={FadeInUp.delay(150 + i * 90).duration(450)} style={styles.yearBarGrow}>
                  {fill}
                </Animated.View>
              )}
            </View>
            <Text style={[styles.yearBarLabel, { color: scene.palette.muted }]}>{m.shortLabel}</Text>
          </View>
        );
      })}
    </View>
  );
}

function SceneContent({
  scene,
  reducedMotion,
  onShare,
  onShowHistory,
  onShowAtRisk,
}: {
  scene: StoryScene;
  reducedMotion: boolean;
  onShare: () => void;
  onShowHistory?: () => void;
  onShowAtRisk?: () => void;
}) {
  // Two motion motifs, the Wrapped recipe: everything either fades & moves
  // (FadeInUp) or fades & grows (ZoomIn), on one stagger. Smooth timing only —
  // no springs, so nothing bounces.
  const enter = (delay = 0) =>
    reducedMotion ? undefined : FadeInUp.delay(delay).duration(400);
  const grow = (delay = 0) =>
    reducedMotion ? undefined : ZoomIn.delay(delay).duration(400);

  switch (scene.kind) {
    case "intro":
      return (
        <View style={styles.center}>
          <Animated.View entering={grow(0)}>
            <Kuponi state={scene.mascot} size={208} />
          </Animated.View>
          <Animated.Text entering={enter(250)} style={[styles.megaTitle, { color: scene.palette.onBackground }]}>
            {scene.title}
          </Animated.Text>
          <Animated.Text entering={enter(450)} style={[styles.introSub, { color: scene.palette.muted }]}>
            {scene.subtitle}
          </Animated.Text>
        </View>
      );

    case "hero": {
      // The video centerpiece carries the mascot, rays and coins, so the
      // text stack anchors to the empty lower half of the frame.
      const video = scene.amount > 0 && !reducedMotion;
      return (
        <View style={[styles.center, video && styles.heroVideoCenter]}>
          {!video && scene.amount > 0 && <NumeralBackdrop text={String(scene.amount)} color={scene.palette.onBackground} />}
          {!video && (
            <Animated.View entering={grow(0)} style={styles.heroMascotWrap}>
              {scene.amount > 0 && <CoinBurst reducedMotion={reducedMotion} />}
              {scene.amount > 0 ? (
                <Image source={HERO_ART} style={styles.heroArt} resizeMode="contain" accessibilityLabel="קופוני חוגג עם מטבעות" />
              ) : (
                <Kuponi state={scene.mascot} size={196} />
              )}
            </Animated.View>
          )}
          {scene.best && (
            <Animated.View entering={enter(200)} style={styles.bestBadge}>
              <Sparkles size={15} color="#422006" />
              <Text style={styles.bestBadgeText}>שיא אישי!</Text>
            </Animated.View>
          )}
          <Animated.Text entering={enter(300)} style={[styles.kicker, { color: scene.palette.accent }]}>
            {scene.kicker}
          </Animated.Text>
          <Animated.View entering={enter(450)} style={styles.amountWrap}>
            {scene.amount > 0 ? (
              <IlsAmount
                value={scene.amount}
                animate={!reducedMotion}
                countFromZero={!reducedMotion}
                countDurationMs={2200}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                style={[styles.giant, { color: scene.palette.onBackground }]}
                currencyStyle={{ ...styles.giantCurrency, color: scene.palette.accent }}
              />
            ) : null}
          </Animated.View>
          {scene.subline && (
            <Animated.Text entering={enter(700)} style={[styles.introSub, { color: scene.palette.muted }]}>
              {scene.subline}
            </Animated.Text>
          )}
        </View>
      );
    }

    case "gifts":
      return (
        <View style={styles.center}>
          <Animated.View entering={grow(0)}>
            <Kuponi state={scene.mascot} size={184} />
          </Animated.View>
          <Animated.View entering={enter(250)} style={styles.giftChip}>
            <Gift size={16} color="#3b0764" />
            <Text style={styles.giftChipText}>{scene.line}</Text>
          </Animated.View>
          <Animated.View entering={enter(400)} style={styles.amountWrap}>
            <IlsAmount
              value={scene.amount}
              animate={!reducedMotion}
              countFromZero={!reducedMotion}
              countDurationMs={1800}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}
              style={[styles.giant, { color: scene.palette.onBackground }]}
              currencyStyle={{ ...styles.giantCurrency, color: scene.palette.accent }}
            />
          </Animated.View>
        </View>
      );

    case "compare":
      return (
        <View style={styles.center}>
          <Animated.View entering={enter(0)}>
            <TrendingUp size={34} color={scene.palette.accent} />
          </Animated.View>
          <CompareBars scene={scene} active reducedMotion={reducedMotion} />
          <Animated.Text entering={enter(750)} style={[styles.compareLine, { color: scene.palette.onBackground }]}>
            {scene.line}
          </Animated.Text>
        </View>
      );

    case "topCompany":
      return (
        <View style={styles.center}>
          <Animated.Text entering={enter(0)} style={[styles.kicker, { color: scene.palette.accent }]}>
            {scene.line}
          </Animated.Text>
          <Animated.View entering={grow(200)} style={[styles.rankCircle, { borderColor: scene.palette.accent }]}>
            <Text style={[styles.rankOne, { color: scene.palette.accent }]}>1</Text>
          </Animated.View>
          <Animated.Text entering={enter(400)} style={[styles.companyName, { color: scene.palette.onBackground }]}>
            {scene.company}
          </Animated.Text>
          {scene.amount > 0 && (
            <Animated.View entering={enter(550)} style={styles.amountWrap}>
              <IlsAmount
                value={scene.amount}
                animate={!reducedMotion}
                countFromZero={!reducedMotion}
                countDurationMs={1600}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                style={[styles.companyAmount, { color: scene.palette.accent }]}
                currencyStyle={{ color: scene.palette.accent }}
              />
            </Animated.View>
          )}
        </View>
      );

    case "stats":
      return (
        <View style={styles.centerWide}>
          {scene.rows.map((row, i) => (
            <Animated.View key={row.label} entering={enter(i * 260)} style={styles.statRow}>
              <Text style={[styles.statValue, { color: scene.palette.accent }]}>{row.value}</Text>
              <Text style={[styles.statLabel, { color: scene.palette.onBackground }]}>{row.label}</Text>
            </Animated.View>
          ))}
        </View>
      );

    case "personality":
      return (
        <View style={styles.center}>
          <Animated.Text entering={enter(0)} style={[styles.kicker, { color: scene.palette.accent }]}>
            התואר שלך
          </Animated.Text>
          <Animated.View entering={grow(200)}>
            {scene.mascot === "trophy" || scene.mascot === "cheering" ? (
              <Image source={TROPHY_ART} style={styles.trophyArt} resizeMode="contain" accessibilityLabel="קופוני מרים גביע" />
            ) : (
              <Kuponi state={scene.mascot} size={200} />
            )}
          </Animated.View>
          <Animated.Text entering={enter(400)} style={[styles.personaTitle, { color: scene.palette.onBackground, transform: [{ rotate: "-1.5deg" }] }]}>
            {scene.title}
          </Animated.Text>
          <Animated.Text entering={enter(600)} style={[styles.introSub, { color: scene.palette.muted }]}>
            {scene.line}
          </Animated.Text>
        </View>
      );

    case "lost":
      return (
        <View style={styles.center}>
          {scene.clean ? (
            <>
              <Animated.View entering={grow(0)}>
                <Image source={TROPHY_ART} style={styles.trophyArtClean} resizeMode="contain" accessibilityLabel="קופוני מרים גביע" />
              </Animated.View>
              <Animated.Text entering={enter(250)} style={[styles.megaTitle, { color: scene.palette.onBackground }]}>
                חודש נקי!
              </Animated.Text>
              <Animated.Text entering={enter(450)} style={[styles.introSub, { color: scene.palette.muted }]}>
                {scene.line}
              </Animated.Text>
            </>
          ) : (
            <>
              <Animated.View entering={grow(0)}>
                <Kuponi state={scene.mascot} size={176} />
              </Animated.View>
              <Animated.View entering={enter(200)} style={styles.lostPill}>
                <ShieldAlert size={18} color="#fecaca" />
                <Text style={styles.lostTitle}>{scene.lostValue} שקל פגו בלי שנוצלו</Text>
              </Animated.View>
              <Animated.Text entering={enter(400)} style={[styles.introSub, { color: scene.palette.muted }]}>
                {scene.line}
              </Animated.Text>
              {onShowAtRisk && (
                <Animated.View entering={enter(600)}>
                  <Pressable onPress={onShowAtRisk} style={styles.ghostBtn} accessibilityRole="button">
                    <Text style={styles.ghostBtnText}>מה בסכנה עכשיו</Text>
                  </Pressable>
                </Animated.View>
              )}
            </>
          )}
        </View>
      );

    case "yearChart":
      return (
        <View style={styles.centerWide}>
          <Animated.View entering={enter(0)} style={styles.crownRow}>
            <Award size={22} color={scene.palette.accent} />
            <Text style={[styles.kicker, { color: scene.palette.accent }]}>השנה בחודשים</Text>
          </Animated.View>
          <YearBars scene={scene} active reducedMotion={reducedMotion} />
          <Animated.Text entering={enter(300 + scene.months.length * 90)} style={[styles.compareLine, { color: scene.palette.onBackground }]}>
            {scene.line}
          </Animated.Text>
        </View>
      );

    case "closing":
      return (
        <View style={styles.center}>
          <Animated.View entering={grow(0)}>
            <Image source={CLOSING_ART} style={styles.closingArt} resizeMode="contain" accessibilityLabel="קופוני נפרד בקונפטי" />
          </Animated.View>
          <Animated.Text entering={enter(150)} style={[styles.megaTitle, { color: scene.palette.onBackground }]}>
            {scene.title}
          </Animated.Text>
          <Animated.View entering={grow(250)} style={[styles.summaryCard, { borderColor: scene.palette.accent }]}>
            {scene.lines.map((line) => (
              <Text key={line} style={[styles.summaryLine, { color: scene.palette.onBackground }]}>
                {line}
              </Text>
            ))}
          </Animated.View>
          <Animated.View entering={enter(500)} style={styles.closingActions}>
            <Pressable onPress={onShare} style={[styles.shareBtn, { backgroundColor: scene.palette.accent }]} accessibilityRole="button" accessibilityLabel="שיתוף הסיכום">
              <Share2 size={17} color="#042f2e" />
              <Text style={styles.shareBtnText}>שתף את הסיכום</Text>
            </Pressable>
            {onShowHistory && (
              <Pressable onPress={onShowHistory} style={styles.ghostBtn} accessibilityRole="button">
                <Text style={styles.ghostBtnText}>לסיכומים הקודמים</Text>
              </Pressable>
            )}
          </Animated.View>
        </View>
      );
  }
}

export function RecapStoryPlayer({
  story,
  onClose,
  onShowHistory,
  onShowAtRisk,
}: {
  story: RecapStory;
  onClose: () => void;
  onShowHistory?: () => void;
  onShowAtRisk?: () => void;
}) {
  const [stage, setStage] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const total = story.scenes.length;
  const scene = story.scenes[Math.min(stage, total - 1)];
  const videoSource = reducedMotion ? null : sceneVideoSource(scene);
  const sceneMs = sceneDurationMs(scene.kind);
  const heroDone = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion).catch(() => {});
  }, []);

  useEffect(() => {
    setStage(0);
    setElapsed(0);
    heroDone.current = false;
  }, [story]);

  // Story clock: fills the active bar, then advances. Each scene keeps its
  // own beat — the number scenes linger, the connective ones move on.
  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => {
      setElapsed((prev) => {
        if (prev + TICK_MS >= sceneMs) {
          setStage((s) => Math.min(s + 1, total - 1));
          return 0;
        }
        return prev + TICK_MS;
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [paused, stage, total, sceneMs]);

  useEffect(() => {
    if (!heroDone.current && scene.kind === "hero" && !reducedMotion) {
      heroDone.current = true;
      hapticSuccess();
    }
  }, [scene.kind, reducedMotion]);

  const goNext = useCallback(() => {
    hapticSelect();
    setElapsed(0);
    setStage((s) => Math.min(s + 1, total - 1));
  }, [total]);

  const goPrev = useCallback(() => {
    hapticSelect();
    setElapsed(0);
    setStage((s) => Math.max(s - 1, 0));
  }, []);

  const share = useCallback(() => {
    hapticSelect();
    void Share.share({ message: story.shareText }).catch(() => {});
  }, [story.shareText]);

  const fillFor = (idx: number): DimensionValue => {
    if (idx < stage) return "100%";
    if (idx > stage) return "0%";
    return `${Math.min(100, Math.round((elapsed / sceneMs) * 100))}%`;
  };

  return (
    <View style={styles.root}>
      {/* Scenes crossfade their color worlds instead of snapping between them. */}
      <Animated.View
        key={`bg-${story.key}-${stage}`}
        entering={reducedMotion ? undefined : FadeIn.duration(480)}
        style={StyleSheet.absoluteFill}
      >
        <LinearGradient colors={scene.palette.background} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Ambient palette={scene.palette} reducedMotion={reducedMotion} />
      <SceneBackdrop scene={scene} reducedMotion={reducedMotion} hasVideo={videoSource != null} />
      {videoSource != null && <SceneVideo key={`video-${story.key}-${stage}`} source={videoSource} />}
      <SafeAreaView style={styles.safe}>
        <View style={styles.progressRow}>
          {story.scenes.map((s, idx) => (
            <View key={`${s.kind}-${idx}`} style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: fillFor(idx), backgroundColor: scene.palette.onBackground }]} />
            </View>
          ))}
        </View>

        <View style={styles.topBar}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="סגור" style={styles.iconBtn}>
            <X size={20} color={scene.palette.muted} />
          </Pressable>
          {paused && <Pause size={14} color={scene.palette.muted} />}
          <Text style={[styles.pill, { color: scene.palette.accent, borderColor: scene.palette.accent }]}>{story.pill}</Text>
        </View>

        <View style={styles.stageWrap}>
          {/* RTL: a tap on the left moves forward, on the right goes back */}
          <Pressable style={styles.tapRight} onPress={goPrev} accessibilityLabel="קלף קודם" />
          <Pressable
            style={styles.tapLeft}
            onPress={stage < total - 1 ? goNext : undefined}
            onLongPress={() => setPaused(true)}
            onPressOut={() => setPaused(false)}
            accessibilityLabel="קלף הבא"
          />
          <Animated.View
            style={styles.sceneHolder}
            pointerEvents="box-none"
            key={`${story.key}-${stage}`}
            entering={reducedMotion ? undefined : FadeIn.duration(260)}
          >
            <SceneContent
              scene={scene}
              reducedMotion={reducedMotion}
              onShare={share}
              onShowHistory={onShowHistory}
              onShowAtRisk={onShowAtRisk}
            />
          </Animated.View>
        </View>

        <Text style={[styles.hint, { color: scene.palette.muted }]}>
          הקש בצד שמאל להמשך · לחיצה ארוכה להשהיה
        </Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b1035" },
  safe: { flex: 1, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 16 },
  progressRow: { flexDirection: "row-reverse", gap: 5, marginBottom: 10 },
  progressTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.22)", overflow: "hidden" },
  progressFill: { height: "100%" },
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginBottom: 6, zIndex: 10 },
  iconBtn: { padding: 8 },
  pill: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    overflow: "hidden",
  },
  stageWrap: { flex: 1, position: "relative" },
  tapRight: { position: "absolute", top: 0, bottom: 70, right: 0, width: "32%", zIndex: 5 },
  tapLeft: { position: "absolute", top: 0, bottom: 70, left: 0, width: "68%", zIndex: 5 },
  sceneHolder: { flex: 1, zIndex: 6, pointerEvents: "box-none" },
  hint: { fontFamily: fonts.body, fontSize: 11, textAlign: "center", opacity: 0.75, marginTop: 4 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18, paddingHorizontal: 8 },
  heroVideoCenter: { justifyContent: "flex-end", paddingBottom: 52 },
  // Explicit fill: on web the bare absoluteFill lets the video element keep
  // its intrinsic 720x1280 size, which crops the mascot off-center.
  heroVideoFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
  centerWide: { flex: 1, justifyContent: "center", gap: 22, paddingHorizontal: 6 },
  megaTitle: { fontFamily: fonts.display, fontSize: 40, fontWeight: "800", textAlign: "center", writingDirection: "rtl" },
  kicker: { fontFamily: fonts.bodyBold, fontSize: 19, textAlign: "center", writingDirection: "rtl" },
  introSub: { fontFamily: fonts.body, fontSize: 16, textAlign: "center", writingDirection: "rtl", maxWidth: 310 },
  giant: { fontFamily: fonts.display, fontSize: 96, fontWeight: "800", textAlign: "center" },
  giantCurrency: { fontSize: 48 },
  heroMascotWrap: { position: "relative", alignItems: "center", justifyContent: "center" },
  amountWrap: { alignSelf: "stretch", alignItems: "center", paddingHorizontal: 8 },
  heroArt: { width: 252, height: 252 },
  trophyArt: { width: 224, height: 224 },
  trophyArtClean: { width: 200, height: 200 },
  closingArt: { width: 168, height: 168 },
  burst: { position: "absolute", top: -8, left: -40, right: -40, height: 140, zIndex: 3 },
  burstCoin: { position: "absolute", bottom: 0 },
  backdropNumeral: {
    position: "absolute",
    fontFamily: fonts.display,
    fontSize: 170,
    fontWeight: "800",
    opacity: 0.055,
    writingDirection: "ltr",
  },
  raysWrap: {
    position: "absolute",
    top: "-32%",
    left: "-32%",
    width: "164%",
    height: "164%",
    opacity: 0.1,
  },
  raysArt: {
    width: "100%",
    height: "100%",
  },
  bestBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fde047",
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    transform: [{ rotate: "-4deg" }],
  },
  bestBadgeText: { fontFamily: fonts.bodyBold, fontSize: 13, color: "#422006" },
  giftChip: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#f0abfc",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    maxWidth: 320,
  },
  giftChipText: { fontFamily: fonts.bodyBold, fontSize: 14, color: "#3b0764", textAlign: "center", flexShrink: 1 },
  compareLine: { fontFamily: fonts.bodyBold, fontSize: 18, textAlign: "center", writingDirection: "rtl", maxWidth: 310 },
  barsRow: { flexDirection: "row-reverse", gap: 44, alignItems: "flex-end" },
  barCol: { alignItems: "center", gap: 8 },
  barAmount: { fontFamily: fonts.bodyBold, fontSize: 14 },
  barTrack: { width: 56, height: 158, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: 46, borderRadius: 14 },
  barLabel: { fontFamily: fonts.body, fontSize: 13 },
  rankCircle: { width: 112, height: 112, borderRadius: 56, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  rankOne: { fontFamily: fonts.display, fontSize: 54, fontWeight: "800" },
  companyName: { fontFamily: fonts.display, fontSize: 38, fontWeight: "800", textAlign: "center", writingDirection: "rtl" },
  companyAmount: { fontFamily: fonts.display, fontSize: 32, fontWeight: "700", textAlign: "center" },
  statRow: { flexDirection: "row-reverse", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 12 },
  statValue: { fontFamily: fonts.display, fontSize: 62, fontWeight: "800" },
  statLabel: { fontFamily: fonts.bodyBold, fontSize: 18, writingDirection: "rtl" },
  personaTitle: { fontFamily: fonts.display, fontSize: 36, fontWeight: "800", textAlign: "center", writingDirection: "rtl" },
  medalCircle: { width: 104, height: 104, borderRadius: 52, backgroundColor: "rgba(253, 224, 71, 0.18)", alignItems: "center", justifyContent: "center" },
  lostPill: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: "rgba(239, 68, 68, 0.2)", paddingHorizontal: 16, paddingVertical: 9, borderRadius: 14 },
  lostTitle: { fontFamily: fonts.bodyBold, fontSize: 17, color: "#fecaca" },
  crownRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, justifyContent: "center" },
  yearBarsRow: { flexDirection: "row-reverse", alignItems: "flex-end", justifyContent: "space-between", height: 190, paddingHorizontal: 4 },
  yearBarCol: { alignItems: "center", gap: 5, flex: 1 },
  yearBarTrack: { height: 150, width: "70%", justifyContent: "flex-end" },
  yearBarGrow: { width: "100%", justifyContent: "flex-end" },
  yearBarFill: { width: "100%", borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  yearBarLabel: { fontFamily: fonts.body, fontSize: 10 },
  summaryCard: { borderWidth: 1.5, borderRadius: 18, paddingVertical: 16, paddingHorizontal: 22, gap: 8, alignItems: "center", backgroundColor: "rgba(255,255,255,0.07)" },
  summaryLine: { fontFamily: fonts.bodyBold, fontSize: 15, textAlign: "center", writingDirection: "rtl" },
  closingActions: { gap: 10, alignItems: "center" },
  shareBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 14 },
  shareBtnText: { fontFamily: fonts.bodyBold, fontSize: 15, color: "#042f2e" },
  ghostBtn: { backgroundColor: "rgba(255,255,255,0.14)", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14 },
  ghostBtnText: { fontFamily: fonts.bodyBold, fontSize: 14, color: "#ffffff" },
  blob: { position: "absolute", width: 210, height: 210, borderRadius: 105 },
  blobTop: { top: -60, left: -50 },
  blobBottom: { bottom: -70, right: -60 },
  ring: { position: "absolute", top: "12%", right: "8%", width: 130, height: 130, borderRadius: 65, borderWidth: 2, borderStyle: "dashed" },
  coinDrop: { position: "absolute", top: "16%" },
});
