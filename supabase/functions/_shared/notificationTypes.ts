// The catalogue of things the app can tell someone, and how it says them.
//
// Every string a user reads is written here rather than at the call site, so
// the voice stays one voice: short, warm, and specific about what happened and
// what it is worth. Hebrew throughout, with the amount always carrying its own
// shekel sign — bidi puts the sign on the correct side only when it is glued
// to the number.
//
// Mirrored by src/lib/notificationTypes.ts, which the settings screen reads for
// labels and defaults. An edge function cannot import from src/, so the two are
// kept in step by hand — ids and default channels especially.

export type NotificationChannel = 'email' | 'push' | 'in_app';

export type NotificationTypeId =
  | 'expiry'
  | 'monthly_summary'
  | 'idle_money'
  | 'share_received'
  | 'balance_updated'
  | 'purchase_recorded'
  | 'usage_recorded'
  | 'coupon_finished'
  | 'coupon_milestone'
  | 'expired_unused'
  | 'weekly_pick'
  | 'unrecorded_usage'
  | 'usage_detected'
  | 'multipass_summary'
  | 'quest_completed'
  | 'badge_unlocked'
  | 'level_up'
  | 'streak_extended'
  | 'streak_at_risk'
  | 'challenge_received'
  | 'challenge_accepted'
  | 'challenge_completed';

export type NotificationTypeMeta = {
  id: NotificationTypeId;
  /** Shown in the settings list. */
  label: string;
  /** Defaults per channel when the user has expressed no preference. */
  defaults: Record<NotificationChannel, boolean>;
};

/**
 * Defaults are chosen so that a fresh account is useful and never noisy.
 *
 * Push is on only where the message is worth a buzz in someone's pocket: money
 * about to be lost, something that just happened to them, or a win. The monthly
 * summary and the milestones are pleasant, not urgent — they arrive in the app
 * and by email. `expired_unused` is off by push on purpose: it is the one
 * message that carries bad news, and bad news should not vibrate.
 */
export const NOTIFICATION_TYPES: Record<NotificationTypeId, NotificationTypeMeta> = {
  multipass_summary: {
    id: 'multipass_summary',
    label: 'סיכום עדכון אוטומטי',
    defaults: { email: true, push: false, in_app: false },
  },
  quest_completed: {
    id: 'quest_completed',
    label: 'משימה שבועית הושלמה',
    defaults: { email: false, push: false, in_app: true },
  },
  badge_unlocked: {
    id: 'badge_unlocked',
    label: 'באדג׳ חדש נפתח',
    defaults: { email: false, push: false, in_app: true },
  },
  level_up: {
    id: 'level_up',
    label: 'עליית רמה חודשית',
    defaults: { email: false, push: false, in_app: true },
  },
  streak_extended: {
    id: 'streak_extended',
    label: 'הרצף השבועי גדל',
    defaults: { email: false, push: false, in_app: true },
  },
  streak_at_risk: {
    id: 'streak_at_risk',
    label: 'הרצף השבועי בסכנה',
    defaults: { email: false, push: false, in_app: true },
  },
  challenge_received: {
    id: 'challenge_received',
    label: 'אתגר חדש מחבר',
    defaults: { email: false, push: false, in_app: true },
  },
  challenge_accepted: {
    id: 'challenge_accepted',
    label: 'האתגר אושר',
    defaults: { email: false, push: false, in_app: true },
  },
  challenge_completed: {
    id: 'challenge_completed',
    label: 'תוצאות אתגר שבועי',
    defaults: { email: false, push: false, in_app: true },
  },
  expiry: {
    id: 'expiry',
    label: 'רגע לפני שקופון פג',
    defaults: { email: true, push: true, in_app: true },
  },
  monthly_summary: {
    id: 'monthly_summary',
    label: 'החודש שלך במספרים',
    defaults: { email: true, push: false, in_app: true },
  },
  idle_money: {
    id: 'idle_money',
    label: 'יתרה שמחכה למימוש',
    defaults: { email: true, push: true, in_app: true },
  },
  share_received: {
    id: 'share_received',
    label: 'קופון חדש נחת בארנק',
    defaults: { email: true, push: true, in_app: true },
  },
  balance_updated: {
    id: 'balance_updated',
    label: 'יש יתרה חדשה',
    defaults: { email: false, push: true, in_app: true },
  },
  purchase_recorded: {id:'purchase_recorded',label:'רכישה באמצעות קופונים',defaults:{email:false,push:true,in_app:true}},
  usage_recorded: {
    id: 'usage_recorded',
    label: 'נרשם שימוש בקופון',
    defaults: { email: false, push: true, in_app: false },
  },
  coupon_finished: {
    id: 'coupon_finished',
    label: 'קופון נוצל עד הסוף',
    defaults: { email: false, push: true, in_app: true },
  },
  coupon_milestone: {
    id: 'coupon_milestone',
    label: 'הארנק עולה שלב',
    defaults: { email: false, push: false, in_app: true },
  },
  expired_unused: {
    id: 'expired_unused',
    label: 'יתרה שלא הספקנו לנצל',
    defaults: { email: true, push: false, in_app: true },
  },
  // Weekly, and only when there is money with a deadline in the next two
  // months: planning, not an alarm, so it stays out of the inbox.
  weekly_pick: {
    id: 'weekly_pick',
    label: 'עם איזה קופון להתחיל השבוע',
    defaults: { email: false, push: true, in_app: true },
  },
  // Money that left a coupon without a record may not have been the user's
  // doing. Every channel, like the expiry reminder.
  // The daily Multipass run found that a coupon was used. A fact worth a buzz:
  // it is money that just left, and the user may want to check it.
  usage_detected: {
    id: 'usage_detected',
    label: 'זוהה שימוש בקופון',
    defaults: { email: false, push: true, in_app: true },
  },
  unrecorded_usage: {
    id: 'unrecorded_usage',
    label: 'היתרה ירדה בלי שימוש רשום',
    defaults: { email: true, push: true, in_app: true },
  },
};

/**
 * "869.80 ש״ח".
 *
 * Spelled out rather than the ₪ sign: a notification is a sentence someone
 * reads in a shade or an inbox, and the letters read as speech where the sign
 * reads as a form field. It also sidesteps every mail client and launcher that
 * lays the sign out on the wrong side of the digits.
 */
export function money(amount: number): string {
  return `${amount.toFixed(2)} ש״ח`;
}

const MONTHS = [
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
  'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
];

export function monthName(month: number): string {
  return MONTHS[month] || '';
}

/** "3 חודשים" / "חודש" / "חודשיים" — Hebrew counts the first two by name. */
export function monthsPhrase(count: number): string {
  if (count <= 1) return 'חודש';
  if (count === 2) return 'חודשיים';
  return `${count} חודשים`;
}

export type NotificationCopy = { title: string; body: string; link: string };

/**
 * The message for one event.
 *
 * Every body names the number, because the number is the reason to care, and
 * ends on something the reader can do or feel — never on a bare statistic.
 */
export function copyFor(type: NotificationTypeId, payload: Record<string, any>): NotificationCopy {
  switch (type) {
    case 'expiry': {
      const names: string[] = payload.names || [];
      return {
        title: names.length === 1 ? 'רגע לפני שהקופון פג' : 'כמה קופונים מחכים למימוש',
        body: `שווה לבדוק לפני שהם פגים ${payload.when}: ${names.join(', ')}`,
        link: '/coupons',
      };
    }
    case 'monthly_summary': {
      const label = `${monthName(payload.month)} ${payload.year}`;
      const best = payload.isBest
        ? ' זה החודש הכי טוב שלך עד עכשיו 🎉'
        : '';
      return {
        title: 'החודש שלך במספרים',
        body: `ב${label} נחסכו ${money(payload.amount)}.${best}`,
        // The recap page, not the all-time KPI grid the statistics tab shows:
        // this sentence is about one month and should land on that month.
        link: '/monthly-recap',
      };
    }
    case 'idle_money': {
      // The alert is about specific coupons, so it opens the list on exactly
      // those. Older rows carry no ids and still land on the full wallet.
      const ids = Array.isArray(payload.couponIds) ? payload.couponIds : [];
      return {
        title: 'יש יתרה שמחכה בארנק',
        body: `${money(payload.amount)} מחכים כבר ${monthsPhrase(payload.months)} למימוש. שווה להציץ.`,
        link: ids.length ? `/coupons?ids=${ids.join(',')}` : '/coupons',
      };
    }
    case 'share_received':
      return {
        title: 'מחכה לך הזמנה לשיתוף קופון',
        body: `${payload.fromName} הזמינו אותך לקבל קופון של ${payload.company}. הקופון ייפתח רק לאחר אישורך.`,
        link: '/sharing',
      };
    case 'balance_updated': {
      const extra = Number(payload.extra || 0);
      const alsoOthers = extra > 0
        ? ` ועוד ${extra === 1 ? 'קופון אחד' : `${extra} קופונים`} התעדכנו.`
        : '';
      return {
        title: 'יש יתרה חדשה',
        body: `עדכון קטן: נשארו ${money(payload.balance)} ב${payload.company}.${alsoOthers}`,
        link: extra > 0 || (!payload.couponPublicId && !payload.couponId)
          ? '/coupons'
          : `/coupons/${payload.couponPublicId || payload.couponId}`,
      };
    }
    case 'purchase_recorded': return {title:'הרכישה עודכנה',body:`מומשו ${money(Number(payload.total||0))} באמצעות ${Number(payload.count||0)} קופונים`,link:`/purchase/${payload.purchaseId}`};
    case 'usage_recorded':
      return {
        title: 'נרשם שימוש בקופון',
        body: `נרשם שימוש של ${money(payload.amount)} בקופון של ${payload.company}.`,
        link: payload.couponPublicId ? `/coupons/${payload.couponPublicId}` : '/coupons',
      };
    case 'coupon_finished': {
      if (payload.isOneTime) {
        return {
          title: 'הקופון נוצל 🙌',
          body: `${payload.company} סומן כנוצל וירד מהארנק.`,
          link: '/coupons',
        };
      }
      // Spell out the arithmetic: "saved 21" alone says nothing about what the
      // coupon was worth or what it cost. Older rows without the figures keep
      // the short sentence.
      const hasBreakdown = Number(payload.value) > 0 && Number(payload.paid) > 0
        && Number(payload.saved) > 0;
      return {
        title: hasBreakdown ? `חסכת ${money(payload.saved)} 🎉` : 'הקופון נוצל עד הסוף 💪',
        body: hasBreakdown
          ? `הקופון של ${payload.company} נוצל עד הסוף. שילמת ${money(payload.paid)} וקיבלת ${money(payload.value)}.`
          : `${payload.company} נסגר עם חיסכון של ${money(payload.saved)}.`,
        link: '/statistics',
      };
    }
    case 'coupon_milestone':
      return {
        title: payload.count === 1 ? 'הקופון הראשון בארנק' : 'הארנק מתמלא',
        body: payload.count === 1
          ? 'הכנסת את הקופון הראשון שלך. מכאן אנחנו שומרים עליו — נזכיר לך לפני שהוא פג.'
          : `${payload.count} קופונים בארנק. יפה 👏`,
        link: '/coupons',
      };
    case 'expired_unused':
      return {
        title: 'יתרה שלא הספקנו לנצל',
        body: `הקופון ב${payload.company} פג עם ${money(payload.remaining)}. בפעם הבאה נוכל להזכיר מוקדם יותר.`,
        link: '/notification-settings',
      };
    case 'weekly_pick': {
      const others = Number(payload.others || 0);
      const next = others > 0
        ? ` ${others === 1 ? 'עוד קופון אחד מחכה' : `עוד ${others} קופונים מחכים`} אחריו.`
        : '';
      return {
        title: 'עם איזה קופון להתחיל השבוע',
        body: `${payload.company}: נשארו ${money(payload.remaining)} והוא פג בעוד ${payload.daysLeft} ימים.${next}`,
        link: payload.couponPublicId ? `/coupons/${payload.couponPublicId}` : '/coupons',
      };
    }
    case 'usage_detected': {
      const drop = Number(payload.drop || 0);
      const others = Number(payload.extra || 0);
      const alsoOthers = others > 0
        ? ` ועוד ${others === 1 ? 'קופון אחד' : `${others} קופונים`} התעדכנו.`
        : '';
      return {
        title: payload.company ? `זוהה שימוש בקופון של ${payload.company}` : 'זוהה שימוש בקופון',
        body: drop > 0
          ? `ירדו ${money(drop)}, נשארו ${money(payload.balance)}.${alsoOthers}`
          : `נשארו ${money(payload.balance)}.${alsoOthers}`,
        link: others > 0 || (!payload.couponPublicId && !payload.couponId)
          ? '/coupons'
          : `/coupons/${payload.couponPublicId || payload.couponId}`,
      };
    }
    case 'unrecorded_usage':
      return {
        title: 'היתרה ירדה בלי שימוש רשום',
        body: `ב${payload.company} ירדו ${money(payload.drop)} שלא נרשמו באפליקציה, ונשארו ${money(payload.balance)}. אם זה לא היה שימוש שלך, כדאי לבדוק.`,
        link: payload.couponPublicId ? `/coupons/${payload.couponPublicId}` : '/coupons',
      };
    default:
      return { title: 'קופוני', body: 'יש עדכון חדש בארנק שלך.', link: '/notifications' };
  }
}
