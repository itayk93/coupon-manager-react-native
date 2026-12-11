import { useEffect, useRef } from "react";
import { useRouter, usePathname } from "expo-router";
import { useAuth } from "@/contexts/AuthContext";
import { useAddCoupon } from "@/hooks/useCoupons";
import {
  clearCouponDraft,
  clearOnboardingCouponDraftsForAccount,
  createOnboardingDraftId,
  loadCouponDraft,
  loadOnboardingCouponDrafts,
  saveOnboardingCouponDrafts,
  updateOnboardingCouponDraft,
  type CouponDraft,
} from "@/lib/couponDraft";
import { notify } from "@/lib/notify";

export type ClaimResult = {
  total: number;
  savedCount: number;
  newlySavedCount: number;
  failedCount: number;
  singleSavedCouponId?: string;
};

export async function claimPendingOnboardingCoupons(
  userId: string,
  addCoupon: (payload: Record<string, unknown>) => Promise<{ public_id?: string; id?: number | string } | unknown>,
): Promise<ClaimResult | null> {
  const legacyDraft = await loadCouponDraft();
  const onboardingDrafts = await loadOnboardingCouponDrafts();

  let drafts: CouponDraft[] = onboardingDrafts.length
    ? onboardingDrafts
    : legacyDraft?.origin === "onboarding"
      ? [{ ...legacyDraft, id: legacyDraft.id ?? createOnboardingDraftId(), status: legacyDraft.status ?? "pending" }]
      : [];

  if (!drafts.length) return null;

  // Ensure every item has a stable id and status persisted before claiming.
  let needsInitSave = false;
  drafts = drafts.map((d) => {
    if (!d.id || !d.status) {
      needsInitSave = true;
      return { ...d, id: d.id ?? createOnboardingDraftId(), status: d.status ?? "pending" };
    }
    return d;
  });
  if (needsInitSave || !onboardingDrafts.length) {
    await saveOnboardingCouponDrafts(drafts);
  }

  let newlySavedCount = 0;

  for (const draft of drafts) {
    if (draft.status === "saved") continue;
    if (draft.accountId && draft.accountId !== userId) continue;

    try {
      const created = (await addCoupon({
        company: draft.company.trim(),
        code: draft.code.trim(),
        value: Number(draft.value) || 0,
        cost: Number(draft.cost) || 0,
        expiration: draft.expiration.trim() || null,
        description: draft.description.trim() || null,
        cvv: draft.includeCardInfo ? draft.cvv.trim() || null : null,
        card_exp: draft.includeCardInfo ? draft.cardExp.trim() || null : null,
        buyme_coupon_url: draft.redemptionUrl.trim() || null,
        used_value: 0,
        status: "פעיל",
      })) as { public_id?: string; id?: number | string } | undefined;

      const savedCouponId = created?.public_id ?? (created?.id != null ? String(created.id) : undefined);
      drafts = await updateOnboardingCouponDraft(draft.id!, {
        status: "saved",
        savedCouponId,
        accountId: userId,
        errorMessage: undefined,
      });
      newlySavedCount += 1;
    } catch (err: any) {
      drafts = await updateOnboardingCouponDraft(draft.id!, {
        status: "failed",
        accountId: userId,
        errorMessage: err?.message ? String(err.message) : "Unknown error",
      });
    }
  }

  const accountDrafts = drafts.filter((d) => !d.accountId || d.accountId === userId);
  const savedItems = accountDrafts.filter((d) => d.status === "saved");
  const failedItems = accountDrafts.filter((d) => d.status !== "saved");

  if (failedItems.length === 0 && accountDrafts.length > 0) {
    if (legacyDraft?.origin === "onboarding") {
      await clearCouponDraft();
    }
    await clearOnboardingCouponDraftsForAccount(userId);
  }

  return {
    total: accountDrafts.length,
    savedCount: savedItems.length,
    newlySavedCount,
    failedCount: failedItems.length,
    singleSavedCouponId: savedItems.length === 1 ? savedItems[0].savedCouponId : undefined,
  };
}

export function usePendingOnboardingCoupon() {
  const { user } = useAuth();
  const { mutateAsync: addCoupon } = useAddCoupon();
  const router = useRouter();
  const pathname = usePathname();
  const claimingRef = useRef(false);

  useEffect(() => {
    if (!user || claimingRef.current) return;
    claimingRef.current = true;

    void claimPendingOnboardingCoupons(String(user.id), addCoupon)
      .then((result) => {
        if (!result || result.total === 0) return;

        if (result.failedCount === 0) {
          notify.success(
            result.savedCount > 1
              ? `${result.savedCount} קופונים נשמרו בארנק`
              : "הקופון הראשון נשמר בארנק",
          );
          router.replace(
            result.singleSavedCouponId ? `/coupons/${result.singleSavedCouponId}` : "/(tabs)",
          );
          return;
        }

        if (result.newlySavedCount > 0) {
          notify.error(
            `נשמרו ${result.newlySavedCount} קופונים, ${result.failedCount} נכשלו`,
            "הקופונים שנשמרו לא יישלחו שוב. ננסה להשלים את השאר בכניסה הבאה.",
          );
        } else {
          notify.error(
            "לא הצלחנו לשמור את הקופונים",
            "הפרטים נשמרו במכשיר. ננסה שוב בכניסה הבאה.",
          );
        }
      })
      .catch((error) => {
        console.error("Pending onboarding coupon claim failed:", error);
        notify.error("לא הצלחנו לשמור את הקופון", "הטיוטה נשמרה. ננסה שוב בכניסה הבאה.");
      })
      .finally(() => {
        claimingRef.current = false;
      });
  }, [addCoupon, pathname, router, user]);
}
