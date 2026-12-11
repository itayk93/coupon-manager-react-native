import AsyncStorage from "@react-native-async-storage/async-storage";

const DRAFT_KEY = "coupon_form_draft";
const ONBOARDING_DRAFTS_KEY = "onboarding_coupon_drafts";

export type OnboardingDraftStatus = "pending" | "saved" | "failed";

export type CouponDraft = {
  id?: string;
  company: string;
  code: string;
  value: string;
  cost: string;
  expiration: string;
  isOneTime?: boolean;
  purpose?: string;
  description: string;
  cvv: string;
  cardExp: string;
  redemptionUrl: string;
  includeCardInfo: boolean;
  origin?: "coupon_form" | "onboarding";
  createdAt?: string;
  status?: OnboardingDraftStatus;
  savedCouponId?: string;
  accountId?: string;
  errorMessage?: string;
};

export function createOnboardingDraftId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `onb_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveCouponDraft(draft: CouponDraft): Promise<void> {
  try {
    await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Best-effort: draft persistence must never break the form.
  }
}

export async function loadCouponDraft(): Promise<CouponDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CouponDraft;
  } catch {
    return null;
  }
}

export async function clearCouponDraft(): Promise<void> {
  try {
    await AsyncStorage.removeItem(DRAFT_KEY);
  } catch {
    // Best-effort.
  }
}

export async function saveOnboardingCouponDrafts(drafts: CouponDraft[]): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_DRAFTS_KEY, JSON.stringify(drafts));
}

export async function updateOnboardingCouponDraft(
  id: string,
  patch: Partial<CouponDraft>,
): Promise<CouponDraft[]> {
  const drafts = await loadOnboardingCouponDrafts();
  const next = drafts.map((d) => (d.id === id ? { ...d, ...patch } : d));
  await AsyncStorage.setItem(ONBOARDING_DRAFTS_KEY, JSON.stringify(next));
  return next;
}

export async function loadOnboardingCouponDrafts(): Promise<CouponDraft[]> {
  try {
    const raw = await AsyncStorage.getItem(ONBOARDING_DRAFTS_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export async function clearOnboardingCouponDraftsForAccount(accountId: string): Promise<void> {
  const drafts = await loadOnboardingCouponDrafts();
  const remaining = drafts.filter((d) => d.accountId && d.accountId !== accountId);
  if (remaining.length === 0) {
    await AsyncStorage.removeItem(ONBOARDING_DRAFTS_KEY);
  } else {
    await AsyncStorage.setItem(ONBOARDING_DRAFTS_KEY, JSON.stringify(remaining));
  }
}
