/**
 * What the app can tell you, as the settings screen presents it.
 *
 * The ids and the defaults mirror supabase/functions/_shared/notificationTypes.ts,
 * which is where the sending side reads them. An edge function cannot import
 * from src/, so the two files are kept in step by hand — if an id or a default
 * changes there, change it here in the same commit, or the switch a user sees
 * will describe something other than what they get.
 *
 * The descriptions are written as the thing the user will actually receive, not
 * as a category name: "נגיד לך כמה חסכת בחודש שעבר" tells someone what turning
 * this on means; "סיכום חודשי" does not.
 */

export type NotificationChannel = "email" | "push" | "in_app";

export type NotificationTypeId =
  | "expiry"
  | "monthly_summary"
  | "idle_money"
  | "share_received"
  | "balance_updated"
  | "purchase_recorded"
  | "usage_recorded"
  | "coupon_finished"
  | "coupon_milestone"
  | "expired_unused"
  | "weekly_pick"
  | "unrecorded_usage"
  | "usage_detected"
  | "multipass_summary"
  | "quest_completed"
  | "badge_unlocked"
  | "level_up"
  | "streak_extended"
  | "streak_at_risk"
  | "challenge_received"
  | "challenge_accepted"
  | "challenge_completed";

export type NotificationTypeMeta = {
  id: NotificationTypeId;
  label: string;
  description: string;
  /** One line of the real thing, so the choice is concrete. */
  sample: string;
  defaults: Record<NotificationChannel, boolean>;
  /** The full explanation shown from the question mark. */
  explanation: {
    what: string;
    when: string;
    where: string;
  };
};

export const NOTIFICATION_TYPES: NotificationTypeMeta[] = [
  {
    id: "quest_completed",
    label: "משימה שבועית הושלמה",
    description: "עדכון כשמשימה שבועית הושלמה ונצבר XP",
    sample: "השלמת משימה שבועית וצברת 50 XP",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "אישור על השלמת משימה שבועית.", when: "מיד עם השלמת המשימה.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "badge_unlocked",
    label: "באדג׳ חדש נפתח",
    description: "עדכון על באדג׳ חדש שנפתח בחשבון",
    sample: "פתחת באדג׳ חדש: חילוץ ראשון",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "הודעה על פתיחת באדג׳ חדש.", when: "מיד עם עמידה בתנאי הבאדג׳.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "level_up",
    label: "עליית רמה חודשית",
    description: "חגיגת עליית רמה חודשית (ברונזה / כסף / זהב)",
    sample: "הגעת לרמת כסף החודש!",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "עדכון על הגעה לרמת חיסכון חדשה החודש.", when: "ברגע שחוצים את סף הרמה.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "streak_extended",
    label: "הרצף השבועי גדל",
    description: "עדכון כשהרצף השבועי שלך מתארך",
    sample: "רצף של 4 שבועות ברצף!",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "ציון דרך של רצף שבועות פעילים.", when: "בשימוש הראשון בכל שבוע.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "streak_at_risk",
    label: "הרצף השבועי בסכנה",
    description: "תזכורת לפני סוף השבוע לשמור על הרצף",
    sample: "נשארו יומיים לשמור על הרצף השבועי",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "תזכורת כשהשבוע עומד להסתיים בלי שימוש.", when: "לקראת סוף השבוע.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "challenge_received",
    label: "אתגר חדש מחבר",
    description: "הזמנה לאתגר חיסכון שבועי מחבר",
    sample: "קיבלת הזמנה לאתגר חיסכון שבועי",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "הזמנה מחבר לאתגר שבועי.", when: "כשחבר שולח אליך אתגר.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "challenge_accepted",
    label: "האתגר אושר",
    description: "עדכון כשהחבר אישר את האתגר השבועי",
    sample: "החבר שלך אישר את האתגר השבועי",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "אישור שהאתגר התחיל.", when: "כשהצד השני מאשר.", where: "בפיד ההתראות באפליקציה." },
  },
  {
    id: "challenge_completed",
    label: "תוצאות אתגר שבועי",
    description: "סיכום וזוכה בסיום האתגר השבועי",
    sample: "האתגר השבועי הסתיים — בדוק את התוצאות",
    defaults: { email: false, push: false, in_app: true },
    explanation: { what: "תוצאות אתגר החיסכון השבועי.", when: "בסיום שבוע האתגר.", where: "בפיד ההתראות באפליקציה." },
  },
  {id:'purchase_recorded',label:'רכישה באמצעות קופונים',description:'התראה אחת לכל רכישה מפורשת',sample:'הרכישה עודכנה, פרטי כל הקופונים במקום אחד',defaults:{email:false,push:true,in_app:true},explanation:{what:'סיכום אחד עם כל הקופונים שמומשו ברכישה אחת.',when:'אחרי שמירת רכישה עם מזהה מפורש, לא לפי קרבה בזמן.',where:'קישור לפירוט הרכישה באפליקציה.'}},
  {
    id: "multipass_summary",
    label: "סיכום עדכון אוטומטי",
    description: "מייל על שימוש חדש שנמצא בבדיקה היומית",
    sample: "קופון אחד עודכן - נוספו 11.23 ₪ לשימוש",
    defaults: { email: true, push: false, in_app: false },
    explanation: {
      what: "סיכום שימוש חדש בקופונים בעדכון האוטומטי, כולל יתרה מעודכנת.",
      when: "אחרי הבדיקה היומית, רק אם נמצא שינוי או כשל.",
      where: "רשימת הקופונים.",
    },
  },
  {
    id: "expiry",
    label: "רגע לפני שקופון פג",
    description: "תזכורת בזמן, כדי שהיתרה לא תלך לאיבוד",
    sample: "VANS מחכה למימוש — נשארו 11 ימים",
    defaults: { email: true, push: true, in_app: true },
    explanation: {
      what: "תזכורת עם שם הקופון וכמה ימים נשארו עד שהוא פג.",
      when: "כל שעה, לפי החלונות 30 / 7 / 1 / 0 ימים, או כל יום בקירוב לפקיעה.",
      where: "מסך הקופונים.",
    },
  },
  {
    id: "share_received",
    label: "קופון חדש נחת בארנק",
    description: "כשמגיע אליך קופון ממישהו אחר",
    sample: "נועה שלחה לך קופון של Wolt",
    defaults: { email: true, push: true, in_app: true },
    explanation: {
      what: "מישהו הזמין אותך לקבל קופון. הקופון נפתח רק אחרי שתאשר.",
      when: "מיד כשמישהו שולח אליך הזמנה.",
      where: "מסך השיתוף.",
    },
  },
  {
    id: "weekly_pick",
    label: "עם איזה קופון להתחיל השבוע",
    description: "פעם בשבוע, הקופון שהכי כדאי לא לדחות",
    sample: "Wolt: נשארו 150.00 ש״ח והוא פג בעוד 15 ימים",
    defaults: { email: false, push: true, in_app: true },
    explanation: {
      what: "הקופון שמפסיד הכי הרבה מכל יום המתנה — היתרה שנשארה חלקי הימים עד שהוא פג.",
      when: "ביום ראשון בבוקר, אם יש קופון עם 20 ש״ח ומעלה שפג בעוד 8 עד 60 ימים.",
      where: "הקופון שנבחר.",
    },
  },
  {
    id: "usage_detected",
    label: "זוהה שימוש בקופון",
    description: "כשהבדיקה היומית מוצאת שהשתמשו בקופון",
    sample: "זוהה שימוש בקופון של Multipass: ירדו 60.56 ש״ח, נשארו 113.98 ש״ח",
    defaults: { email: false, push: true, in_app: true },
    explanation: {
      what: "הבדיקה היומית של Multipass מצאה שירד כסף מהקופון, עם הסכום שירד וכמה נשאר.",
      when: "מיד אחרי הבדיקה היומית, אם משהו התעדכן.",
      where: "הקופון שהתעדכן.",
    },
  },
  {
    id: "unrecorded_usage",
    label: "היתרה ירדה בלי שימוש רשום",
    description: "כשבדיקה אוטומטית מוצאת פחות כסף ממה שרשום אצלך",
    sample: "במולטיפס ירדו 80.00 ש״ח שלא נרשמו באפליקציה",
    defaults: { email: true, push: true, in_app: true },
    explanation: {
      what: "בדיקת היתרה האוטומטית מצאה שירד מהקופון יותר ממה שנרשם, כדי שתוכל לוודא שזה היה אתה.",
      when: "מיד אחרי בדיקת יתרה אוטומטית שמצאה ירידה.",
      where: "הקופון שהיתרה שלו ירדה.",
    },
  },
  {
    id: "idle_money",
    label: "יתרה שמחכה למימוש",
    description: "פעם בחודש, תזכורת על כסף שעוד מחכה בארנק",
    sample: "240.00 ש״ח עדיין מחכים בארנק",
    defaults: { email: true, push: true, in_app: true },
    explanation: {
      what: "תזכורת על יתרה שלא נגעת בה הרבה זמן.",
      when: "פעם בחודש, אם יש יתרה מעל 50 ש״ח שלא נצפתה 90 יום.",
      where: "הקופונים הרלוונטיים.",
    },
  },
  {
    id: "balance_updated",
    label: "יש יתרה חדשה",
    description: "כשהיתרה משתנה אחרי בדיקה שלנו",
    sample: "עדכון קטן: נשארו 120.00 ש״ח ב־Multipass",
    defaults: { email: false, push: true, in_app: true },
    explanation: {
      what: "האפליקציה בדקה יתרה אוטומטית והסכום השתנה.",
      when: "אחרי בדיקה אוטומטית של יתרת קופון.",
      where: "הקופון המעודכן, או רשימת הקופונים.",
    },
  },
  {
    id: "usage_recorded",
    label: "נרשם שימוש בקופון",
    description: "אישור אחרי רישום מימוש חלקי",
    sample: "נרשם שימוש של 15.80 ש״ח בקופון של גוד פארם.",
    defaults: { email: false, push: true, in_app: false },
    explanation: {
      what: "אישור על השימוש שנשמר, כולל הסכום והקופון.",
      when: "מיד אחרי רישום מימוש חלקי, פעם אחת לכל דיווח.",
      where: "הקופון שהתעדכן.",
    },
  },
  {
    id: "coupon_finished",
    label: "קופון נוצל עד הסוף",
    description: "רגע קטן של סיפוק כשהיתרה מגיעה לאפס",
    sample: "הקופון של גוד פארם נוצל עד הסוף — 60.00 ש״ח נחסכו",
    defaults: { email: false, push: true, in_app: true },
    explanation: {
      what: "קופון רגיל: סיכום כמה חסכת. קופון חד־פעמי: אישור שהוא סומן כנוצל, בלי סכום.",
      when: "כשהיתרה מגיעה לאפס, או כשחד־פעמי מסומן כנוצל.",
      where: "רגיל — סטטיסטיקות. חד־פעמי — הארנק.",
    },
  },
  {
    id: "monthly_summary",
    label: "החודש שלך במספרים",
    description: "בתחילת כל חודש, סיכום קצר של החיסכון",
    sample: "אוגוסט נסגר עם חיסכון של 869.80 ש״ח",
    defaults: { email: true, push: false, in_app: true },
    explanation: {
      what: "סיכום הסכום שנחסך בחודש שעבר.",
      when: "בשלושת הימים הראשונים של החודש, אם נחסך יותר מ־0.",
      where: "מסך הסטטיסטיקות.",
    },
  },
  {
    id: "coupon_milestone",
    label: "הארנק עולה שלב",
    description: "בקופון הראשון, העשירי ובהמשך הדרך",
    sample: "10 קופונים בארנק. יפה 👏",
    defaults: { email: false, push: false, in_app: true },
    explanation: {
      what: "עידוד כשהארנק מגיע למספר עגול של קופונים.",
      when: "בקופון הראשון, העשירי, החמישים והמאה.",
      where: "מסך הקופונים.",
    },
  },
  {
    id: "expired_unused",
    label: "יתרה שלא הספקנו לנצל",
    description: "עדכון חד־פעמי שיעזור לתזכר מוקדם יותר בפעם הבאה",
    sample: "הקופון בקסטרו פג עם יתרה של 80.00 ש״ח",
    defaults: { email: true, push: false, in_app: true },
    explanation: {
      what: "קופון פג עם יתרה שנשארה, כדי להזכיר מוקדם יותר בפעם הבאה.",
      when: "כשקופון פג בשלושת הימים האחרונים עם יתרה גדולה מ־0.",
      where: "הגדרות התזכורות.",
    },
  },
];

/** Written for the weekly game, which no screen offers yet. */
const NOT_OFFERED: ReadonlySet<NotificationTypeId> = new Set([
  "quest_completed", "badge_unlocked", "level_up", "streak_extended", "streak_at_risk",
  "challenge_received", "challenge_accepted", "challenge_completed",
]);

/** What the settings screen lists: a switch for something that does not exist only confuses. */
export const OFFERED_NOTIFICATION_TYPES = NOTIFICATION_TYPES.filter((type) => !NOT_OFFERED.has(type.id));

export type TypeChannels = Partial<Record<NotificationTypeId, Partial<Record<NotificationChannel, boolean>>>>;

/** Whether a kind is on for a channel: the user's choice, else the default. */
export function isTypeChannelOn(
  typeChannels: TypeChannels | null | undefined,
  type: NotificationTypeId,
  channel: NotificationChannel,
): boolean {
  const override = typeChannels?.[type]?.[channel];
  if (override !== undefined) return override;
  return NOTIFICATION_TYPES.find((item) => item.id === type)?.defaults[channel] ?? false;
}

/** The stored object with one kind's one channel changed. */
export function withTypeChannel(
  typeChannels: TypeChannels | null | undefined,
  type: NotificationTypeId,
  channel: NotificationChannel,
  value: boolean,
): TypeChannels {
  return {
    ...(typeChannels || {}),
    [type]: { ...(typeChannels?.[type] || {}), [channel]: value },
  };
}
