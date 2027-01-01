import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import { initialWindowMetrics, useSafeAreaInsets } from "react-native-safe-area-context";
import { storyInsets, type StoryInsets } from "@/lib/storyInsets";
import Animated, { cancelAnimation, Easing, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import {
  Banknote,
  CalendarDays,
  Coins,
  Flame,
  Gift,
  Hash,
  PartyPopper,
  PiggyBank,
  ShoppingCart,
  Sparkles,
  Star,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { Kuponi } from "@/components/ui/Kuponi";
import { IlsAmount } from "@/components/ui/IlsAmount";
import { useCountTo } from "@/hooks/useCountTo";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { fonts, palette } from "@/lib/theme";
import { formatIlsNumber } from "@/lib/formatIls";
import { israelMonthLabel, previousYearMonth } from "@/lib/israelTime";
import type { MonthlyRecap } from "@/lib/monthlyRecap";
import { pickPersonality } from "@/lib/recapStory";
import {
  dayPartOf,
  hourRanks,
  wrappedYearScenes,
  type WrappedData,
  type WrappedMilestone,
  type WrappedType,
} from "@/lib/wrappedRecap";
import { AppText as Text } from '@/components/AppText';

/**
 * The Wrapped-style recap, yearly and monthly. One light-and-dark story in the
 * app's own colors: big numbers with a small explanation under each, one brand
 * scene for the first place in the brand's colors, Lucide icons, and Kuponi.
 * No sentence ends with a period.
 */

const C = {
  red: palette.danger,
  cream: palette.lightBg,
  black: "#15202e",
  yellow: palette.warning,
  blue: palette.primary,
  blueDeep: palette.primaryDark,
  sky: palette.primaryTint,
  purple: palette.primaryDark,
  green: palette.success,
};
const MEDAL = [palette.warning, "#fb7d3a", "#fcd9a8"];
const MONTH_SHORT = ["ינו", "פבר", "מרץ", "אפר", "מאי", "יונ", "יול", "אוג", "ספט", "אוק", "נוב", "דצמ"];
const WEEKDAY = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const TYPE_TITLE: Record<WrappedType, string> = {
  dealHunter: "צייד הדילים",
  proUser: "משתמש מקצועי",
  collector: "אספן קופונים",
  starter: "מתחיל ברגל ימין",
};

/** The story never ends a sentence with a period. */
export const noDot = (s: string): string => s.replace(/\.+$/u, "").trimEnd();

/** Brand worlds for the first-place scene. Unknown brands keep the app blue. */
export function brandPalette(name: string): { bg: string; accent: string } {
  const n = name.toLowerCase();
  if (n.includes("גוד פארם") || n.includes("good pharm")) return { bg: C.blueDeep, accent: C.yellow };
  if (n.includes("קרפור") || n.includes("carrefour")) return { bg: "#0b4ea2", accent: "#ffffff" };
  return { bg: C.blueDeep, accent: C.yellow };
}

const dayLabel = (day: string) => `${Number(day.slice(8, 10))} ${MONTH_SHORT[Number(day.slice(5, 7)) - 1]}`;

type ShellScene = { id: string; bg: string; fg: string; ms: number; label?: string; render: () => React.ReactNode };

// ------------------------------------------------------------- primitives

function In({ d = 0, style, children }: { d?: number; style?: object; children: React.ReactNode }) {
  const reduceMotion = useReduceMotion();
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeInDown.delay(d * 1000).duration(450)} style={style}>
      {children}
    </Animated.View>
  );
}

function TypeMascot({ state, size, delay }: { state: React.ComponentProps<typeof Kuponi>["state"]; size: number; delay: number }) {
  const { width } = useWindowDimensions();
  const compact = width < 600;
  return (
    <View style={compact ? s.typeMascotCompact : s.typeMascot}>
      <In d={delay}><Kuponi state={state} size={compact ? 72 : size} /></In>
    </View>
  );
}

/**
 * One scale for every scene, so the story fits a 360x780 iPhone 12 mini and a
 * 440x956 Pro Max alike: big phones breathe, small phones still fit.
 */
function useStoryInsets(): StoryInsets {
  const insets = useSafeAreaInsets();
  const launch = initialWindowMetrics?.insets;
  return storyInsets({
    liveTop: insets.top,
    liveBottom: insets.bottom,
    launchTop: launch?.top,
    launchBottom: launch?.bottom,
    platform: Platform.OS,
    statusBarHeight: StatusBar.currentHeight ?? null,
  });
}

function useStoryScale(): number {
  const { width, height } = useWindowDimensions();
  const insets = useStoryInsets();
  const available = height - insets.top - insets.bottom - 88;
  return Math.max(0.85, Math.min(1.15, Math.min(width / 390, available / 680)));
}

/** Kuponi in the intro, sized to the screen: he holds the middle of a tall phone. */
function IntroMascot({ delay }: { delay: number }) {
  const k = useStoryScale();
  return (
    <In d={delay} style={s.introMascot}>
      <Kuponi state="gift" size={Math.round(96 * k)} />
    </In>
  );
}

/** The tickets sit as a floor above the hint, so the middle of the screen belongs to Kuponi. */
function IntroTickets({ n }: { n: number }) {
  const k = useStoryScale();
  return (
    <View style={{ height: Math.round(164 * k) }}>
      <Tickets n={n} icons={[Banknote, Star, ShoppingCart, Gift]} flow />
    </View>
  );
}

function Head({ children, color, size = 50 }: { children: React.ReactNode; color: string; size?: number }) {
  const k = useStoryScale();
  const px = Math.round(size * k);
  return <Text style={[s.head, { color, fontSize: px, lineHeight: Math.round(px * 1.12) }]}>{children}</Text>;
}

function Note({ children, color }: { children: string; color: string }) {
  return <Text style={[s.note, { color }]}>{children}</Text>;
}

function CountNum({ to, color, size = 70, prefix }: { to: number; color: string; size?: number; prefix?: boolean }) {
  const v = useCountTo(to, true, true, 1600);
  return (
    <Text style={[s.bigNum, { color, fontSize: size, lineHeight: size * 1.05 }]}>
      {prefix ? "₪" : ""}
      {formatIlsNumber(v)}
    </Text>
  );
}

const TICKET_COLORS = [C.yellow, C.sky, C.red, "#5b9bd8", "#ffffff"];
const TICKET_SIZE = { md: { w: 24, h: 15, gap: 4 }, sm: { w: 18, h: 11, gap: 3 }, xs: { w: 14, h: 9, gap: 2 } } as const;

function Ticket({ w, h, color, delay, rot, faded, still, Icon }: { w: number; h: number; color: string; delay: number; rot: number; faded: boolean; still: boolean; Icon?: LucideIcon }) {
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    t.value = withDelay(delay, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [delay, still, t]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value * (faded ? 0.28 : 1),
    transform: [{ translateY: (1 - t.value) * -420 }, { rotate: `${(1 - t.value) * rot}deg` }],
  }));
  if (Icon) {
    return (
      <Animated.View style={[{ width: Math.max(w - 4, 12), height: Math.max(w - 4, 12), alignItems: "center", justifyContent: "center" }, style]}>
        <Icon size={Math.max(w - 6, 10)} color="#fff" />
      </Animated.View>
    );
  }
  return (
    <Animated.View style={[{ width: w, height: h, borderRadius: 3, backgroundColor: color, justifyContent: "center" }, style]}>
      <View style={{ position: "absolute", top: 2, bottom: 2, start: Math.round(w * 0.3), borderStartWidth: 1.5, borderStyle: "dashed", borderColor: "rgba(0,0,0,0.28)" }} />
    </Animated.View>
  );
}

/** Tickets raining into the lower part of a scene, one per coupon; `off` of them dimmed. Capped for performance. */
function Tickets({ n, size = "md", colors = TICKET_COLORS, off, icons, heightPct = 38, flow = false }: { n: number; size?: "md" | "sm" | "xs"; colors?: string[]; off?: number; icons?: LucideIcon[]; heightPct?: number; flow?: boolean }) {
  const k = useStoryScale();
  // A decorative grid, not the real count: cap it so rows stay complete on a small phone.
  const cap = Math.max(12, Math.round(36 * k));
  const count = Math.min(Math.max(n, 0), cap);
  const base = TICKET_SIZE[size];
  // Bigger tickets on a big phone: the same grid fills the same share of the screen.
  const sz = { w: Math.round(base.w * k), h: Math.round(base.h * k), gap: Math.max(2, Math.round(base.gap * k)) };
  const still = useReduceMotion();
  const limit = off === undefined ? count : Math.round((off / Math.max(n, 1)) * count);
  const boxStyle = flow
    ? s.ticketsFlow
    : { position: "absolute" as const, left: 0, right: 0, bottom: 0, height: `${heightPct}%` as `${number}%` };
  return (
    <View pointerEvents="none" style={[boxStyle, { flexDirection: "row", flexWrap: "wrap", alignContent: flow ? "center" : "flex-end", justifyContent: "center", gap: sz.gap, overflow: "hidden", paddingHorizontal: 12 }]}>
      {Array.from({ length: count }, (_, i) => (
        <Ticket
          key={i}
          w={sz.w}
          h={sz.h}
          color={colors[i % colors.length]}
          delay={300 + Math.min(i * 20, 2200)}
          rot={((i * 37) % 40) - 20}
          faded={i >= limit}
          still={still}
          Icon={icons && i % 8 === 7 ? icons[Math.floor(i / 8) % icons.length] : undefined}
        />
      ))}
    </View>
  );
}

function Bar({ h, color, delay, max }: { h: number; color: string; delay: number; max: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 750, easing: Easing.out(Easing.cubic) }));
  }, [delay, t]);
  const style = useAnimatedStyle(() => ({ height: Math.max(2, h * t.value) }));
  return <Animated.View style={[{ width: "100%", backgroundColor: color, borderRadius: 2, maxHeight: max }, style]} />;
}

function HBar({ pct, color, delay }: { pct: number; color: string; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [delay, t]);
  const style = useAnimatedStyle(() => ({ width: `${pct * t.value}%` }));
  return (
    <View style={s.hbarTrack}>
      <Animated.View style={[{ height: "100%", backgroundColor: color, alignSelf: "flex-end" }, style]} />
    </View>
  );
}

function BigBullet({ n, label, color, fg, delay }: { n: string; label: string; color: string; fg: string; delay: number }) {
  return (
    <In d={delay} style={s.bullet}>
      <Text style={[s.bulletNum, { color }]}>{n}</Text>
      <Text style={[s.bulletLabel, { color: fg }]}>{label}</Text>
    </In>
  );
}

// ------------------------------------------------------------ year scenes

function milestoneView(m: WrappedMilestone): { Icon: LucideIcon; color: string; title: string; sub: string } {
  const amt = (n?: number) => `₪${formatIlsNumber(Math.round(n ?? 0))}`;
  switch (m.kind) {
    case "firstUse":
      return { Icon: PartyPopper, color: C.green, title: "שימוש ראשון", sub: m.company ? `${m.company} פותח את השנה` : "הקופון הראשון בשנה" };
    case "bigSavingDay":
      return { Icon: PiggyBank, color: C.yellow, title: "יום החיסכון הגדול", sub: `${amt(m.amount)} חסכת ביום אחד` };
    case "peakWeek":
      return { Icon: CalendarDays, color: C.purple, title: "שבוע השיא", sub: `${m.count} שימושים, ${amt(m.amount)} חיסכון` };
    case "thousand":
      return { Icon: Coins, color: C.blue, title: "₪1,000 חסכת", sub: "האלף הראשון בכיס" };
    case "hundredth":
      return { Icon: Hash, color: C.red, title: "שימוש מספר 100", sub: "100 שימושים עד כאן" };
    case "streak":
      return { Icon: Flame, color: C.green, title: `${m.count} ימים ברצף`, sub: "שימוש בכל יום" };
  }
}

function yearScenes(d: WrappedData): ShellScene[] {
  const ids = wrappedYearScenes(d);
  const out: ShellScene[] = [];
  const hasRanks = hourRanks(d.hours);
  for (const id of ids) {
    switch (id) {
      case "intro":
        out.push({
          id, bg: C.blue, fg: "#fff", ms: 5200, label: "פוני קופוני",
          render: () => (
            <View style={s.intro}>
              <View>
                <In><Head color="#fff" size={48}>{`${d.year} שלך,\nמסוכמת`}</Head></In>
                <In d={0.4}><Text style={[s.sub, { color: "#fff" }]}>{`${d.couponsAdded} קופונים נכנסו לארנק השנה`}</Text></In>
              </View>
              <IntroMascot delay={0.7} />
              <IntroTickets n={d.couponsAdded} />
              <In d={1}><Text style={[s.hint, { color: "#ffffffb0" }]}>הקש כדי להמשיך</Text></In>
            </View>
          ),
        });
        break;
      case "first":
        out.push({
          id, bg: C.cream, fg: C.black, ms: 5200, label: d.firstUse ? dayLabel(d.firstUse.day) : undefined,
          render: () => (
            <>
              <In><Head color={C.black}>{d.firstUse?.company ? `הכל התחיל\nבקופון אחד\nשל ${d.firstUse.company}` : "הכל התחיל\nבשימוש אחד"}</Head></In>
              <In d={0.9} style={s.chips}>
                {["שימוש ראשון", `₪${formatIlsNumber(Math.round(d.firstUse?.amount ?? 0))}`, `ועוד ${Math.max(0, d.totalUses - 1)} עד סוף השנה`].map((t) => (
                  <Text key={t} style={[s.chip, { color: C.black, borderColor: C.black }]}>{t}</Text>
                ))}
              </In>
            </>
          ),
        });
        break;
      case "nums":
        out.push({
          id, bg: C.black, fg: "#fff", ms: 5600, label: "השנה במספרים",
          render: () => {
            const rows: [number, string][] = [
              [d.totalUses, "שימושים"],
              [d.couponsAdded, "קופונים חדשים"],
              [d.companies, "חברות"],
              [d.monthsActive, "חודשים פעילים"],
            ];
            // An item, not money: counted here so a one-time coupon still shows.
            if (d.oneTimeCount > 0) rows.push([d.oneTimeCount, "חד־פעמיים עד הסוף"]);
            // Five rows have to fit a 568pt phone: step the number and the gap down
            // together, so the last label never runs off the bottom of the scene.
            const compact = rows.length > 4;
            return (
              <View style={[s.numsCol, compact ? { gap: 12 } : null]}>
                {rows.map(([n, l], i) => (
                  <In key={l} d={0.2 + i * 0.5}>
                    <CountNum to={n} color={C.yellow} size={compact ? 50 : 74} />
                    <Text style={[s.numLabel, { color: "#fff" }]}>{l}</Text>
                  </In>
                ))}
              </View>
            );
          },
        });
        break;
      case "saved":
        out.push({
          id, bg: C.sky, fg: C.black, ms: 6000, label: "החיסכון",
          render: () => (
            <>
              <In><Text style={[s.sub, { color: C.black }]}>השנה חסכת</Text></In>
              <View style={s.centerBlock}>
                <CountNum to={Math.round(d.saved)} color={C.blue} size={74} prefix />
                <In d={0.8}><Kuponi state="snip" size={190} /></In>
              </View>
              {d.saved > d.previousSaved && d.previousSaved > 0 ? (
                <In d={1.8}><Text style={[s.sub, { color: C.black }]}>{`זה ₪${formatIlsNumber(Math.round(d.saved - d.previousSaved))} יותר משנה שעברה`}</Text></In>
              ) : null}
              <In d={2}><Note color={C.black}>חיסכון = שווי הקופון פחות מה ששילמת עליו, על החלק שהשתמשת בו</Note></In>
            </>
          ),
        });
        break;
      case "months": {
        const max = Math.max(...d.months, 1);
        const peak = (d.peakMonth ?? 1) - 1;
        out.push({
          id, bg: C.red, fg: C.black, ms: 6000, label: "חודש אחרי חודש",
          render: () => (
            <>
              <In><Head color={C.black}>{`${israelMonthLabel(`${d.year}-${String(peak + 1).padStart(2, "0")}`, false)}\nשבר הכל`}</Head></In>
              <View style={s.bars}>
                {d.months.map((m, i) => (
                  <View key={i} style={s.barCol}>
                    <View style={s.barArea}>
                      {i === peak ? (
                        <In d={1.6} style={s.peakTag}>
                          <IlsAmount value={Math.round(m)} style={[s.peakText, { color: "#fff" }]} />
                        </In>
                      ) : null}
                      <Bar h={(m / max) * 200} color={i === peak ? "#fff" : C.black} delay={300 + i * 80} max={200} />
                    </View>
                    <Text style={[s.barIdx, { color: C.black }]}>{i + 1}</Text>
                  </View>
                ))}
              </View>
              <In d={1.4}><Note color={C.black}>כל עמודה היא חודש, וגובהה הוא כמה חסכת בו</Note></In>
            </>
          ),
        });
        break;
      }
      case "brand": {
        const top = d.topCompany!;
        const pal = brandPalette(top.name);
        out.push({
          id, bg: pal.bg, fg: "#fff", ms: 5600, label: "מספר אחת שלך",
          render: () => (
            <>
              <In><Head color="#fff" size={58}>{top.name}</Head></In>
              <In d={0.5}><Text style={[s.big, { color: pal.accent }]}>{`${top.uses} `}<Text style={s.bigSmall}>שימושים</Text></Text></In>
              <In d={0.9}>
                <Text style={[s.big, { color: pal.accent }]}>
                  <IlsAmount value={Math.round(top.saved)} style={[s.big, { color: pal.accent }]} />
                  <Text style={s.bigSmall}>{"  נחסכו"}</Text>
                </Text>
              </In>
              <In d={1.2}><Note color="#fff">נחסכו = שווי הקופון פחות מה ששילמת עליו, על החלק שהשתמשת בו</Note></In>
              <Tickets n={top.uses} size="xs" colors={[pal.accent]} icons={[Coins, Star]} heightPct={30} />
              {d.runnersUp.length > 0 ? (
                <In d={1.4} style={s.chips}>
                  {d.runnersUp.map((n, i) => (
                    <Text key={n} style={[s.chip, { color: "#fff", borderColor: "#fff" }]}>{i === 0 ? `אחריה: ${n}` : `ואז ${n}`}</Text>
                  ))}
                </In>
              ) : null}
            </>
          ),
        });
        break;
      }
      case "places":
        out.push({
          id, bg: C.purple, fg: "#fff", ms: 6000, label: "המקומות שלך",
          render: () => (
            <>
              <In><Head color="#fff">הקבועים שלך</Head></In>
              <View style={s.rank}>
                {d.places.map((p, i) => (
                  <In key={p.name} d={0.5 + i * 0.35} style={[s.rankRow, { borderBottomColor: "#fff" }]}>
                    <Text style={[s.rankIdx, { color: "#fff" }]}>{i + 1}</Text>
                    <Text style={[s.rankName, { color: "#fff" }]}>{p.name}</Text>
                    <Text style={[s.rankCount, { color: "#fff" }]}>{p.uses}</Text>
                  </In>
                ))}
              </View>
            </>
          ),
        });
        break;
      case "used":
        out.push({
          id, bg: C.green, fg: "#fff", ms: 6000, label: "ניצול הקופונים",
          render: () => {
            const rows: [string, number, number, boolean][] = [
              // All three bars share one denominator (what you received), so they stay comparable;
              // the discount on what was bought is the type scene's line.
              ["שילמת", d.paid, d.face > 0 ? (d.paid / d.face) * 100 : 0, false],
              ["קיבלת", d.face, 100, false],
              ["נוצל", d.used, d.usedPct, true],
            ];
            return (
              <>
                <In><Head color="#fff">{`${d.usedPct}% מהקופונים\nכבר נוצלו`}</Head></In>
                <View style={s.hb}>
                  {rows.map(([label, v, pct, last], i) => (
                    <View key={label} style={s.hrow}>
                      <Text style={[s.hlabel, { color: "#fff" }]}>{label}</Text>
                      <HBar pct={pct} color={last ? "#fff" : C.black} delay={500 + i * 200} />
                      <IlsAmount value={Math.round(v)} style={[s.hval, { color: "#fff" }]} />
                    </View>
                  ))}
                </View>
                <In d={1.4}><Text style={[s.sub, { color: "#fff", fontSize: 17 }]}>{`${d.fullyUsed} מתוך ${d.couponsAdded} קופונים נוצלו עד הסוף`}</Text></In>
                <Tickets n={d.couponsAdded} size="sm" colors={["#ffffff"]} off={d.fullyUsed} icons={[Star]} heightPct={26} />
                <In d={1.6}><Note color="#fff">{`שילמת = מה ששילמת בפועל על ${d.couponsAdded} הקופונים שהוספת השנה. קיבלת = המחיר המקורי שלהם. נוצל = כמה מהשווי הזה כבר מימשת בפועל`}</Note></In>
              </>
            );
          },
        });
        break;
      case "hours": {
        const peakHour = d.peakHour ?? 12;
        const part = dayPartOf(peakHour);
        const title = { morning: "אדם של\nבוקר", noon: "אדם של\nצהריים", afternoon: "אדם של\nאחר הצהריים", evening: "אדם של\nערב", night: "אדם של\nלילה" }[part];
        const vmax = Math.max(...d.hours, 1);
        const legend = [...new Set(d.hours.filter((v, i) => hasRanks[i] > 0))].sort((a, b) => b - a);
        out.push({
          id, bg: C.blue, fg: "#fff", ms: 6000, label: "מתי אתה קונה",
          render: () => (
            <>
              <In><Head color="#fff">{title}</Head></In>
              <View style={s.hist}>
                {d.hours.map((v, i) => {
                  const r = hasRanks[i];
                  return (
                    <View key={i} style={s.histCol}>
                      <Bar h={(v / vmax) * 110} color={r ? MEDAL[r - 1] : "rgba(255,255,255,0.55)"} delay={400 + i * 50} max={110} />
                    </View>
                  );
                })}
              </View>
              <View style={s.axis}>
                {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
                  <Text key={h} style={[s.axisTick, { left: `${(h / 24) * 100}%`, color: "#fff" }]}>{h}</Text>
                ))}
              </View>
              <In d={1.2}><Note color="#fff">{`כל עמודה היא שעה ביום, וגובהה הוא כמה פעמים השתמשת בקופון באותה שעה ב-${d.year}`}</Note></In>
              <In d={1.5} style={{ gap: 4 }}>
                {legend.map((v) => {
                  const r = hasRanks[d.hours.indexOf(v)];
                  const hs = d.hours.map((x, i) => (x === v ? i : -1)).filter((i) => i >= 0).map((i) => `${i}:00`).join(", ");
                  return (
                    <View key={v} style={s.legendRow}>
                      <View style={[s.legendDot, { backgroundColor: MEDAL[r - 1] }]} />
                      <Text style={[s.legendText, { color: "#fff" }]}>{`מקום ${r}: ${hs} (${v} שימושים)`}</Text>
                    </View>
                  );
                })}
              </In>
              <In d={1.8} style={s.two}>
                <View>
                  <Text style={[s.twoNum, { color: C.yellow }]}>{`${peakHour}:00`}</Text>
                  <Text style={[s.twoLabel, { color: "#fff" }]}>שעת שיא</Text>
                </View>
                {d.peakWeekday !== null ? (
                  <View>
                    <Text style={[s.twoNum, { color: C.yellow }]}>{WEEKDAY[d.peakWeekday]}</Text>
                    <Text style={[s.twoLabel, { color: "#fff" }]}>יום שיא</Text>
                  </View>
                ) : null}
              </In>
            </>
          ),
        });
        break;
      }
      case "moments":
        out.push({
          id, bg: C.cream, fg: C.black, ms: 6400, label: "רגעים",
          render: () => (
            <>
              <In><Head color={C.black}>הרגעים</Head></In>
              <View style={s.tl}>
                {d.milestones.map((m, i) => {
                  const v = milestoneView(m);
                  return (
                    <In key={`${m.kind}-${m.day}`} d={0.5 + i * 0.5} style={s.tlItem}>
                      <View style={[s.tlDot, { backgroundColor: v.color }]}><v.Icon size={22} color="#fff" /></View>
                      <View style={[s.tlCard, { borderColor: v.color }]}>
                        <View style={s.tlTop}>
                          <Text style={[s.tlDate, { color: v.color }]}>{dayLabel(m.day)}</Text>
                          <Text style={[s.tlTitle, { color: C.black }]}>{v.title}</Text>
                        </View>
                        <Text style={[s.tlSub, { color: C.black }]}>{v.sub}</Text>
                      </View>
                    </In>
                  );
                })}
              </View>
            </>
          ),
        });
        break;
      case "type":
        out.push({
          id, bg: C.cream, fg: C.black, ms: 0, label: `הסוג שלך ב-${d.year}`,
          render: () => (
            <>
              <Tickets n={d.totalUses} size="xs" icons={[Coins, Star, Sparkles]} heightPct={11} />
              <In><Head color={C.blue} size={46}>{TYPE_TITLE[d.type]}</Head></In>
              <In d={0.9}>
                <Text style={[s.sub, { color: C.black, fontSize: 18 }]}>
                  שילמת <IlsAmount value={Math.round(d.paid)} style={[s.sub, { color: C.black, fontSize: 18 }]} />, קיבלת <IlsAmount value={Math.round(d.face)} style={[s.sub, { color: C.black, fontSize: 18 }]} />
                </Text>
              </In>
              <TypeMascot state="gift" size={96} delay={1.6} />
              <View style={{ gap: 8, marginVertical: 8 }}>
                <BigBullet n={`${Math.round((1 - d.discount) * 100)}%`} label="מהמחיר המקורי שילמת בממוצע" color={C.blue} fg={C.black} delay={1.2} />
                <BigBullet n={`${d.usedPct}%`} label="מהקופונים נוצלו" color={C.blue} fg={C.black} delay={1.5} />
                <BigBullet n={`₪${formatIlsNumber(Math.round(d.boughtFace - d.paid))}`} label="ההפרש: ההנחה שקנית" color={C.blue} fg={C.black} delay={1.8} />
              </View>
              <In d={2.1}><Note color={C.black}>שילמת = מה ששילמת בפועל על הקופונים שהוספת השנה. קיבלת = המחיר המקורי שלהם. ההנחה מחושבת על קופונים ששילמת עליהם בלבד. הסוג הוא תיאור הסגנון שלך לפי הנתונים האלה</Note></In>
              <In d={2.1}><Text style={[s.sub, { color: C.black, opacity: 0.6, fontSize: 15 }]}>{`נתראה ב-${d.year + 1}`}</Text></In>
            </>
          ),
        });
        break;
    }
  }
  return out;
}

// ----------------------------------------------------------- month scenes

function monthScenes(r: MonthlyRecap): ShellScene[] {
  const out: ShellScene[] = [];
  const personality = pickPersonality(r);
  const prev = israelMonthLabel(previousYearMonth(r.key), false);
  const quiet = r.saved <= 0 && r.giftsUsed <= 0;

  out.push({
    id: "saved", bg: C.sky, fg: C.black, ms: 6000, label: r.label,
    render: () => (
      <>
        <In><Text style={[s.sub, { color: C.black }]}>{quiet ? `${r.shortLabel} היה שקט` : `ב${r.shortLabel} חסכת`}</Text></In>
        <View style={s.centerBlock}>
          {quiet ? null : <CountNum to={Math.round(r.saved)} color={C.blue} size={74} prefix />}
          <In d={0.8}><Kuponi state={quiet ? "snooze" : "snip"} size={190} /></In>
        </View>
        {r.delta > 0 && r.previousSaved > 0 ? (
          <In d={1.8}><Text style={[s.sub, { color: C.black }]}>{`זה ₪${formatIlsNumber(Math.round(r.delta))} יותר מ${prev}`}</Text></In>
        ) : null}
        <In d={2}><Note color={C.black}>חיסכון = שווי הקופון פחות מה ששילמת עליו, על החלק שהשתמשת בו</Note></In>
      </>
    ),
  });

  if (r.topCompany && r.topCompanySaved > 0) {
    const pal = brandPalette(r.topCompany);
    out.push({
      id: "brand", bg: pal.bg, fg: "#fff", ms: 5200, label: "מספר אחת שלך",
      render: () => (
        <>
          <In><Text style={[s.sub, { color: "#fff" }]}>{`השיאנית של ${r.shortLabel}`}</Text></In>
          <In d={0.3}><Head color="#fff" size={58}>{r.topCompany ?? ""}</Head></In>
          <In d={0.8}>
            <Text style={[s.big, { color: pal.accent }]}>
              <IlsAmount value={Math.round(r.topCompanySaved)} style={[s.big, { color: pal.accent }]} />
              <Text style={s.bigSmall}>{"  נחסכו"}</Text>
            </Text>
          </In>
          <In d={1.2}><Note color="#fff">נחסכו = שווי הקופון פחות מה ששילמת עליו, על החלק שהשתמשת בו</Note></In>
        </>
      ),
    });
  }

  const rows: [number, string][] = [];
  if (r.usageCount > 0) rows.push([r.usageCount, "שימושים"]);
  if (r.rescuedCount > 0) rows.push([r.rescuedCount, "קופונים חולצו ברגע האחרון"]);
  rows.push([r.lostCount, r.lostCount === 0 ? "קופונים פגו, כולם נוצלו" : "קופונים פגו לפני שנוצלו"]);
  out.push({
    id: "nums", bg: C.black, fg: "#fff", ms: 5200, label: "החודש במספרים",
    render: () => (
      <View style={s.numsCol}>
        {rows.map(([n, l], i) => (
          <In key={l} d={0.2 + i * 0.5}>
            <CountNum to={n} color={r.lostCount > 0 && i === rows.length - 1 ? C.red : C.yellow} size={74} />
            <Text style={[s.numLabel, { color: "#fff" }]}>{l}</Text>
          </In>
        ))}
      </View>
    ),
  });

  out.push({
    id: "close", bg: C.cream, fg: C.black, ms: 0, label: `הסוג שלך ב${r.shortLabel}`,
    render: () => (
      <>
        <In><Head color={C.blue} size={46}>{personality.title}</Head></In>
        <In d={0.6}><Text style={[s.sub, { color: C.black, fontSize: 17 }]}>{noDot(personality.line)}</Text></In>
        <TypeMascot state={personality.mascot} size={110} delay={0.6} />
        <View style={{ gap: 8, marginVertical: 8 }}>
          {r.saved > 0 ? <BigBullet n={`₪${formatIlsNumber(Math.round(r.saved))}`} label="נחסכו החודש" color={C.blue} fg={C.black} delay={1} /> : null}
          {r.usageCount > 0 ? <BigBullet n={String(r.usageCount)} label="שימושים החודש" color={C.blue} fg={C.black} delay={1.3} /> : null}
          {r.giftsUsed > 0 ? <BigBullet n={`₪${formatIlsNumber(Math.round(r.giftsUsed))}`} label="ממתנות והטבות" color={C.blue} fg={C.black} delay={1.6} /> : null}
        </View>
      </>
    ),
  });
  return out;
}

// ------------------------------------------------------------------ shell

function SegProgress({
  active,
  done,
  ms,
  paused,
  fg,
  bg,
}: {
  active: boolean;
  done: boolean;
  ms: number;
  paused: boolean;
  fg: string;
  bg: string;
}) {
  const segW = useSharedValue(0);
  const fill = useSharedValue(done || (active && ms === 0) ? 1 : 0);
  const remainingRef = useRef(ms);
  const startedAtRef = useRef<number | null>(null);
  const wasActiveRef = useRef(false);

  useEffect(() => {
    if (done) {
      cancelAnimation(fill);
      fill.value = 1;
      wasActiveRef.current = false;
      startedAtRef.current = null;
      return;
    }
    if (!active) {
      cancelAnimation(fill);
      fill.value = 0;
      wasActiveRef.current = false;
      remainingRef.current = ms;
      startedAtRef.current = null;
      return;
    }
    if (ms === 0) {
      cancelAnimation(fill);
      fill.value = 1;
      return;
    }
    if (!wasActiveRef.current) {
      wasActiveRef.current = true;
      remainingRef.current = ms;
      fill.value = 0;
    }
    if (paused) {
      if (startedAtRef.current !== null) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = null;
      }
      cancelAnimation(fill);
      return;
    }
    startedAtRef.current = Date.now();
    fill.value = withTiming(1, { duration: Math.max(16, remainingRef.current), easing: Easing.linear });
  }, [active, done, fill, ms, paused]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: ((1 - fill.value) * segW.value) / 2 },
      { scaleX: fill.value },
    ],
  }));

  return (
    <View
      onLayout={(e) => {
        segW.value = e.nativeEvent.layout.width;
      }}
      style={[s.seg, { backgroundColor: bg }]}
    >
      <Animated.View style={[{ width: "100%", height: "100%", backgroundColor: fg }, fillStyle]} />
    </View>
  );
}

function Shell({ scenes, onClose, onDone, cta }: { scenes: ShellScene[]; onClose: () => void; onDone?: () => void; cta?: { label: string; onPress: () => void } }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduceMotion = useReduceMotion();
  // Per device, never one constant: the Dynamic Island, a notch and an Android
  // punch-hole each need their own top.
  const { top: topInset, bottom: bottomInset } = useStoryInsets();
  const total = scenes.length;
  const scene = scenes[Math.min(i, total - 1)];
  const done = useRef(false);
  const prevIdxRef = useRef(-1);
  const remainingRef = useRef(scene.ms);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevIdxRef.current !== i) {
      prevIdxRef.current = i;
      remainingRef.current = scene.ms;
      startedAtRef.current = null;
    }
    if (scene.ms <= 0) return;
    if (paused) {
      if (startedAtRef.current !== null) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = null;
      }
      return;
    }
    startedAtRef.current = Date.now();
    const timer = setTimeout(() => {
      startedAtRef.current = null;
      setI((n) => Math.min(n + 1, total - 1));
    }, Math.max(16, remainingRef.current));
    return () => clearTimeout(timer);
  }, [paused, i, scene.ms, total]);

  useEffect(() => {
    if (i === total - 1 && !done.current) {
      done.current = true;
      onDone?.();
    }
  }, [i, total, onDone]);

  const go = useCallback(
    (n: number) => {
      void Haptics.selectionAsync().catch(() => {});
      prevIdxRef.current = -1;
      setI(Math.max(0, Math.min(n, total - 1)));
    },
    [total]
  );

  return (
    <View style={[s.stage, { backgroundColor: scene.bg }]}>
      <View style={[s.safe, { paddingTop: topInset, paddingBottom: bottomInset }]}>
        <View style={s.progress}>
          {scenes.map((x, n) => (
            <SegProgress
              key={x.id}
              done={n < i}
              active={n === i}
              ms={scene.ms}
              paused={paused}
              fg={scene.fg}
              bg={`${scene.fg}38`}
            />
          ))}
        </View>
        <View style={s.topRow}>
          <Text style={[s.topLabel, { color: scene.fg }]}>{scene.label ?? ""}</Text>
          <Pressable onPress={onClose} hitSlop={12} style={s.closeHit} accessibilityRole="button" accessibilityLabel="סגירה">
            <X size={24} color={scene.fg} />
          </Pressable>
        </View>
        <View style={s.scene} key={`${i}-${reduceMotion ? "r" : "m"}`}>
          {scene.render()}
        </View>
        {cta && i === total - 1 ? (
          <Pressable style={s.cta} onPress={cta.onPress} accessibilityRole="button" accessibilityLabel={cta.label}>
            <Text style={[s.ctaText, { color: scene.fg, borderColor: scene.fg }]}>{cta.label}</Text>
          </Pressable>
        ) : null}
        <View style={s.taps} pointerEvents="box-none">
          <Pressable style={s.tap} onPress={() => go(i + 1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} accessibilityLabel="הבא" />
          <View style={{ flex: 1 }} pointerEvents="none" />
          <Pressable style={s.tap} onPress={() => go(i - 1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} accessibilityLabel="הקודם" />
        </View>
      </View>
    </View>
  );
}

export function WrappedYearStory({ data, onClose, onDone }: { data: WrappedData; onClose: () => void; onDone?: () => void }) {
  const scenes = useMemo(() => yearScenes(data), [data]);
  if (scenes.length === 0) return null;
  // An obvious way out at the end, not only the X at the top.
  return <Shell scenes={scenes} onClose={onClose} onDone={onDone} cta={{ label: "סיום", onPress: onClose }} />;
}

export function WrappedMonthStory({ recap, onClose, onDone, onShowAtRisk }: { recap: MonthlyRecap; onClose: () => void; onDone?: () => void; onShowAtRisk?: () => void }) {
  const scenes = useMemo(() => monthScenes(recap), [recap]);
  const cta = onShowAtRisk ? { label: "מה עוד אפשר להציל", onPress: onShowAtRisk } : undefined;
  return <Shell scenes={scenes} onClose={onClose} onDone={onDone} cta={cta} />;
}

const s = StyleSheet.create({
  stage: { flex: 1 },
  safe: { flex: 1 },
  progress: { flexDirection: "row-reverse", gap: 4, paddingHorizontal: 14, paddingTop: 8 },
  seg: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  topRow: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 22, paddingTop: 12, zIndex: 5 },
  topLabel: { fontFamily: fonts.bodyBold, fontSize: 13, opacity: 0.75 },
  scene: { flex: 1, paddingHorizontal: 26, paddingTop: 28, paddingBottom: 24, gap: 18 },
  taps: { ...StyleSheet.absoluteFill, top: 110, bottom: 84, flexDirection: "row", zIndex: 1 },
  closeHit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  ticketsFlow: { flex: 1, width: "100%" },
  intro: { flex: 1 },
  introMascot: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 10 },
  hint: { fontFamily: fonts.bodyBold, fontSize: 12, textAlign: "center", writingDirection: "rtl", paddingBottom: 2 },
  cta: { position: "absolute", bottom: 28, alignSelf: "center", zIndex: 4 },
  ctaText: { fontFamily: fonts.displaySemi, fontSize: 15, borderWidth: 2, borderRadius: 99, paddingHorizontal: 18, paddingVertical: 8, overflow: "hidden" },
  tap: { width: "40%", height: "100%" },
  head: { fontFamily: fonts.display, textAlign: "right", writingDirection: "rtl", letterSpacing: -1 },
  sub: { fontFamily: fonts.displaySemi, fontSize: 20, lineHeight: 26, textAlign: "right", writingDirection: "rtl" },
  note: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18, opacity: 0.75, textAlign: "right", writingDirection: "rtl", maxWidth: 320 },
  bigNum: { fontFamily: fonts.display, textAlign: "right", writingDirection: "ltr", fontVariant: ["tabular-nums"] },
  big: { fontFamily: fonts.display, fontSize: 52, lineHeight: 56, textAlign: "right", fontVariant: ["tabular-nums"] },
  bigSmall: { fontFamily: fonts.displaySemi, fontSize: 18, color: "#fff" },
  chips: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  chip: { fontFamily: fonts.displaySemi, fontSize: 14, borderWidth: 2, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 6, overflow: "hidden" },
  numsCol: { flex: 1, justifyContent: "center", gap: 20 },
  numLabel: { fontFamily: fonts.displaySemi, fontSize: 17, textAlign: "right", writingDirection: "rtl", opacity: 0.9 },
  centerBlock: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  bars: { flexDirection: "row-reverse", gap: 5, marginTop: 8, paddingTop: 26 },
  barCol: { flex: 1, gap: 6 },
  barArea: { height: 200, justifyContent: "flex-end", alignItems: "center" },
  barIdx: { fontFamily: fonts.displaySemi, fontSize: 12, textAlign: "center" },
  peakTag: { position: "absolute", top: -26, left: -20, right: -20, alignItems: "center" },
  peakText: { fontFamily: fonts.display, fontSize: 15, textAlign: "center" },
  rank: { gap: 14, marginTop: 10 },
  rankRow: { flexDirection: "row-reverse", alignItems: "baseline", gap: 14, borderBottomWidth: 2, paddingBottom: 8 },
  rankIdx: { fontFamily: fonts.displaySemi, fontSize: 16, width: 18 },
  rankName: { fontFamily: fonts.display, fontSize: 28, flex: 1, textAlign: "right", writingDirection: "rtl" },
  rankCount: { fontFamily: fonts.displaySemi, fontSize: 18 },
  hb: { gap: 14, marginTop: 12 },
  hrow: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  hlabel: { fontFamily: fonts.bodyBold, fontSize: 14, width: 50, textAlign: "right" },
  hval: { fontFamily: fonts.bodyBold, fontSize: 14, width: 78 },
  hbarTrack: { flex: 1, height: 22, backgroundColor: "rgba(0,0,0,0.14)" },
  hist: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: 110, marginTop: 16 },
  histCol: { flex: 1, justifyContent: "flex-end" },
  axis: { height: 16, marginTop: 4 },
  axisTick: { position: "absolute", fontFamily: fonts.bodyBold, fontSize: 11, opacity: 0.85, width: 24, textAlign: "center", marginLeft: -12 },
  legendRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontFamily: fonts.bodyBold, fontSize: 13, writingDirection: "rtl" },
  two: { flexDirection: "row-reverse", gap: 24, marginTop: "auto" },
  twoNum: { fontFamily: fonts.display, fontSize: 44, textAlign: "right" },
  twoLabel: { fontFamily: fonts.displaySemi, fontSize: 14, textAlign: "right" },
  tl: { gap: 9, marginTop: 10 },
  tlItem: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  tlDot: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", borderWidth: 4, borderColor: "#faf9f6" },
  tlCard: { flex: 1, backgroundColor: "#fff", borderWidth: 2, borderRadius: 16, paddingVertical: 7, paddingHorizontal: 14 },
  tlTop: { flexDirection: "row-reverse", alignItems: "baseline", gap: 12 },
  tlDate: { fontFamily: fonts.display, fontSize: 19 },
  tlTitle: { fontFamily: fonts.displaySemi, fontSize: 16, flex: 1, textAlign: "right", writingDirection: "rtl" },
  tlSub: { fontFamily: fonts.bodyMedium, fontSize: 13, opacity: 0.65, textAlign: "right", writingDirection: "rtl" },
  typeMascot: { position: "absolute", top: 20, left: 40 },
  typeMascotCompact: { alignSelf: "center" },
  bullet: { flexDirection: "row-reverse", alignItems: "baseline", gap: 12 },
  bulletNum: { fontFamily: fonts.display, fontSize: 40, minWidth: 118, textAlign: "right", fontVariant: ["tabular-nums"] },
  bulletLabel: { fontFamily: fonts.displaySemi, fontSize: 15, flex: 1, textAlign: "right", writingDirection: "rtl" },
});
