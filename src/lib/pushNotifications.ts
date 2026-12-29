import { supabase } from '@/integrations/supabase/client';
import { rtlText } from '@/lib/rtlText';

type MaybeStandaloneNavigator = Navigator & { standalone?: boolean };

export type PushState = {
  supported: boolean;
  reason?: string;
  isIos: boolean;
  isStandalone: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
};

const IOS_REGEX = /iphone|ipad|ipod/i;

/**
 * iPadOS 13 and later send a Mac user agent, so the user agent alone says "Mac" on
 * an iPad. A Mac has no touch points and an iPad reports several, which is the only
 * difference the browser exposes.
 */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (IOS_REGEX.test(userAgent)) return true;
  return /mac/i.test(userAgent) && maxTouchPoints > 1;
}

export type PushSupportInput = {
  isSecureContext: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  isIos: boolean;
  isStandalone: boolean;
};

/**
 * The order matters. An iPhone in a Safari tab has no PushManager at all, so checking
 * for it first told those users the browser does not support push and never mentioned
 * that installing the app is what turns it on.
 */
export function pushSupportProblem(input: PushSupportInput): { reason: string } | undefined {
  if (!input.isSecureContext) {
    return { reason: 'Push דורש חיבור מאובטח (HTTPS).' };
  }

  if (input.isIos && !input.isStandalone) {
    return { reason: 'באייפון צריך קודם להתקין את האפליקציה למסך הבית כדי לקבל Push.' };
  }

  if (!input.hasServiceWorker) {
    return { reason: 'הדפדפן לא תומך ב-Service Worker.' };
  }

  if (!input.hasPushManager) {
    return { reason: 'הדפדפן לא תומך ב-Web Push.' };
  }

  if (!input.hasNotification) {
    return { reason: 'הדפדפן לא תומך בהתראות מערכת.' };
  }

  return undefined;
}

function toPlatformLabel(): string {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('mac')) return 'Mac';
  if (ua.includes('windows')) return 'Windows';
  return 'Unknown';
}

function isStandaloneMode() {
  const mediaMatch = window.matchMedia('(display-mode: standalone)').matches;
  const legacyNavigator = navigator as MaybeStandaloneNavigator;
  return mediaMatch || legacyNavigator.standalone === true;
}

function assertPushSupport() {
  const isIos = isIosDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  const isStandalone = isStandaloneMode();

  const problem = pushSupportProblem({
    isSecureContext: window.isSecureContext,
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    isIos,
    isStandalone,
  });

  if (problem) {
    return { supported: false, reason: problem.reason, isIos, isStandalone };
  }

  return { supported: true, isIos, isStandalone };
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

async function invokePushFunction(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('push-notifications', { body });
  if (error) {
    throw new Error(error.message || 'שירות ה-Push לא זמין כרגע.');
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  return data;
}

async function getServiceWorkerScriptProblem(): Promise<string | undefined> {
  try {
    const response = await fetch('/sw.js', { cache: 'no-store' });
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';

    if (!response.ok || !contentType.includes('javascript')) {
      return 'התראות Push אינן זמינות כרגע בגרסת הפיתוח המקומית.';
    }
  } catch {
    return 'לא ניתן לטעון את שירות ההתראות כרגע.';
  }

  return undefined;
}

async function ensureRegistration() {
  const current = await navigator.serviceWorker.getRegistration();
  if (current) return current;

  const scriptProblem = await getServiceWorkerScriptProblem();
  if (scriptProblem) throw new Error(scriptProblem);

  return navigator.serviceWorker.register('/sw.js');
}

export async function getPushState(): Promise<PushState> {
  const support = assertPushSupport();
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';

  if (!support.supported) {
    return { ...support, permission, subscribed: false };
  }

  try {
    const scriptProblem = await getServiceWorkerScriptProblem();
    if (scriptProblem) {
      return { ...support, supported: false, reason: scriptProblem, permission, subscribed: false };
    }

    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    return { ...support, permission, subscribed: Boolean(subscription) };
  } catch {
    return {
      ...support,
      supported: false,
      reason: 'נכשלה בדיקת מצב ההתראות.',
      permission,
      subscribed: false,
    };
  }
}

export async function subscribeToPushNotifications(userEmail: string) {
  const support = assertPushSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Push לא נתמך בדפדפן זה.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    throw new Error('לא ניתנה הרשאה להתראות.');
  }

  await ensureRegistration();
  const readyRegistration = await navigator.serviceWorker.ready;
  let subscription = await readyRegistration.pushManager.getSubscription();

  let createdSubscription = false;
  if (!subscription) {
    const data = await invokePushFunction({ action: 'public-key' });
    if (!data?.publicKey) {
      throw new Error('לא התקבל מפתח Push מהשרת.');
    }

    subscription = await readyRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(data.publicKey),
    });
    createdSubscription = true;
  }

  try {
    await invokePushFunction({
      action: 'subscribe',
      subscription: subscription.toJSON(),
      platform: toPlatformLabel(),
      user_email: userEmail,
    });
  } catch (error) {
    // The browser is subscribed now but the server has no row for it, so the toggle
    // would read "on" while nothing is ever delivered and nothing retries. Undo only
    // what this call created; a subscription that was already there stays.
    if (createdSubscription) {
      try {
        await subscription.unsubscribe();
      } catch {
        // Leaving it is the old behaviour, not a worse one: the next enable retries.
      }
    }
    throw error;
  }
}

export async function unsubscribeFromPushNotifications() {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  const endpoint = subscription?.endpoint;

  if (subscription) {
    await subscription.unsubscribe();
  }

  if (endpoint) {
    await invokePushFunction({ action: 'unsubscribe', endpoint });
  }
}

export async function sendTestPushToUser(userEmail: string) {
  return invokePushFunction({
    action: 'test-user',
    user_email: userEmail,
    payload: {
      title: rtlText('חסכת 21.00 ש״ח 🎉'),
      body: rtlText('הקופון של Wolt נוצל עד הסוף. שילמת 79.00 ש״ח וקיבלת 100.00 ש״ח.'),
      dir: 'rtl',
      url: '/notifications',
      tag: 'coupon-master-test',
      requireInteraction: false,
      renotify: true,
    },
  });
}
