export type CouponListState = {
  search: string;
  selectedTag: string | null;
  statusFilter: string;
  selectedCompany: string | null;
};

const EMPTY: CouponListState = {
  search: "",
  selectedTag: null,
  statusFilter: "all",
  selectedCompany: null,
};

/**
 * The coupons list is a tab route that unmounts when a detail route is pushed
 * on the web export, so a browser Back would otherwise reset the search and
 * filters. Keeping them in a module-level store lets a remount restore exactly
 * what was on screen, matching the in-app Back button that never unmounts.
 */
let current: CouponListState = { ...EMPTY };

export function getCouponListState(): CouponListState {
  return { ...current };
}

export function setCouponListState(next: Partial<CouponListState>): void {
  current = { ...current, ...next };
}

export function clearCouponListState(): void {
  current = { ...EMPTY };
}
