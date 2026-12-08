import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>,
  foreground: null as null | ((s: string) => void),
  received: null as null | (() => void),
  tapped: null as null | (() => void),
  silentPush: null as null | (() => void),
  user: { id: 7 } as { id: number } | null,
  last: null as object | null,
  refresh: vi.fn(async () => {}),
  stop: vi.fn(),
  remove: vi.fn(),
  unsubscribeSilent: vi.fn(),
}));
vi.mock("react", () => ({ useEffect: (f: () => void) => { state.effects.push(f); }, useMemo: (f: () => unknown) => f() }));
vi.mock("react-native", () => ({
  AppState: {
    currentState: "background",
    addEventListener: (_: string, f: (s: string) => void) => {
      state.foreground = f;
      return { remove: state.remove };
    },
  },
}));
vi.mock("expo-notifications", () => ({
  addNotificationReceivedListener: (f: () => void) => { state.received = f; return { remove: state.remove }; },
  addNotificationResponseReceivedListener: (f: () => void) => { state.tapped = f; return { remove: state.remove }; },
  getLastNotificationResponse: () => state.last,
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: state.user, isLoading: false }) }));
vi.mock("@/hooks/useCoupons", () => ({ useCoupons: () => ({}) }));
vi.mock("@/hooks/useCompanies", () => ({ useCompanies: () => ({}) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({}) }));
vi.mock("@/hooks/useCouponUsage", () => ({ useSavingsByMonth: () => ({}) }));
vi.mock("@/lib/widgetNotificationTask", () => ({
  registerWidgetNotificationTask: vi.fn(async () => {}),
  onWidgetNotificationRefresh: (f: () => void) => {
    state.silentPush = f;
    return state.unsubscribeSilent;
  },
}));
vi.mock("@/lib/widgetBackgroundTask", () => ({ startWidgetBackgroundRefresh: async () => {}, stopWidgetBackgroundRefresh: async () => {}, widgetWriteGuard: () => () => true }));
vi.mock("@/lib/widgetSync", () => ({ syncWidget: vi.fn() }));
vi.mock("../../modules/coupon-widget", () => ({ isWidgetSupported: true, clearWidgetData: vi.fn() }));
vi.mock("./widgetWalletRefresh", () => ({ createWidgetWalletRefresh: () => ({ refresh: state.refresh, stop: state.stop }) }));
import { useWidgetSync } from "../hooks/useWidgetSync";
beforeEach(() => {
  state.effects = [];
  state.user = { id: 7 };
  state.last = null;
  state.refresh.mockClear();
  state.stop.mockClear();
  state.remove.mockClear();
  state.unsubscribeSilent.mockClear();
  state.received = state.tapped = state.silentPush = null;
});
describe("widget notification lifecycle wiring", () => {
  it("refreshes on notification receipt, tap, silent push, and resume, and cleans up", () => {
    useWidgetSync();
    const cleanup = state.effects[1]() as () => void;
    state.received!();
    state.tapped!();
    state.silentPush!();
    state.foreground!("background");
    state.foreground!("active");
    expect(state.refresh).toHaveBeenCalledTimes(4);
    cleanup();
    expect(state.stop).toHaveBeenCalledOnce();
    expect(state.remove).toHaveBeenCalledTimes(3);
    expect(state.unsubscribeSilent).toHaveBeenCalledOnce();
  });
  it("refreshes a cold launch notification before listeners could observe the tap", () => {
    state.last = {}; useWidgetSync(); state.effects[1](); expect(state.refresh).toHaveBeenCalledOnce();
  });
  it("does not subscribe without an authenticated account", () => {
    state.user = null; useWidgetSync(); state.effects[1](); expect(state.received).toBeNull();
  });
});
