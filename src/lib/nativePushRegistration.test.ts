import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => new Map<string, string>());
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-constants", () => ({ default: { expoConfig: null } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  getExpoPushTokenAsync: vi.fn(async () => ({ data: "ExponentPushToken[test]" })),
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => { store.set(key, value); },
    removeItem: async (key: string) => { store.delete(key); },
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

let sync: typeof import("./nativeNotifications").syncNativePushRegistration;
beforeEach(async () => {
  store.clear();
  invoke.mockReset().mockResolvedValue({ data: { status: "subscribed" }, error: null });
  vi.resetModules();
  ({ syncNativePushRegistration: sync } = await import("./nativeNotifications"));
});

describe("launch-time push registration", () => {
  it("wakes the function once, however many components ask", async () => {
    await Promise.all([sync(1), sync(1)]);
    await sync(1);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("registers again when another account signs in, and when the first returns", async () => {
    await sync(1);
    await sync(2);
    await sync(1);
    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it("tries again after a failure", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    await sync(1);
    await sync(1);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("does not register a device whose owner switched push off", async () => {
    store.set("native-push:disabled:v1", "true");
    await sync(1);
    expect(invoke).not.toHaveBeenCalled();
  });
});
