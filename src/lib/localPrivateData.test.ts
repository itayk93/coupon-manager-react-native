import { beforeEach, describe, expect, it, vi } from "vitest";

const multiRemove = vi.hoisted(() => vi.fn(async (_keys: string[]) => undefined));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { multiRemove },
}));
vi.mock("@/lib/appleToken", () => ({ clearAppleToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/nearbyPreference", () => ({ forgetNearbyEnabled: vi.fn() }));

let clearLocalPrivateData: typeof import("./localPrivateData").clearLocalPrivateData;

beforeEach(async () => {
  multiRemove.mockClear();
  vi.resetModules();
  ({ clearLocalPrivateData } = await import("./localPrivateData"));
});

async function removedKeys(): Promise<string[]> {
  await clearLocalPrivateData("Someone@Example.com");
  return multiRemove.mock.calls[0][0];
}

describe("clearLocalPrivateData", () => {
  it("forgets both recap markers, so the next account sees its own recaps", async () => {
    const keys = await removedKeys();
    expect(keys).toContain("monthly_recap_last_seen:v1");
    expect(keys).toContain("yearly_recap_last_seen:v1");
  });

  it("clears the signed-in person's own keys and leaves the installation's referral id", async () => {
    const keys = await removedKeys();
    expect(keys).toContain("onboarding_prefs:someone@example.com");
    expect(keys).toContain("onboarding_prefs:guest");
    expect(keys).not.toContain("referral:install_id");
  });
});
