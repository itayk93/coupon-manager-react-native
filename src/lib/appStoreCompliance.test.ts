import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, secure, platform } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  secure: new Map<string, string>(),
  platform: { OS: "ios" },
}));

vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => void store.set(key, value),
    multiRemove: async (keys: string[]) => keys.forEach((key) => store.delete(key)),
  },
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void secure.set(key, value),
  deleteItemAsync: async (key: string) => void secure.delete(key),
}));

import { appleClientSecret, revokeAppleToken } from "../../supabase/functions/_shared/appleRevoke";
import { readAppleToken, saveAppleToken, usesApple } from "./appleToken";
import { clearLocalPrivateData } from "./localPrivateData";
import { readNearbyEnabled, setNearbyEnabled } from "./nearbyPreference";
import { NOTIFICATION_TYPES, OFFERED_NOTIFICATION_TYPES } from "./notificationTypes";

const read = (path: string) => fs.readFileSync(path, "utf8");

beforeEach(() => {
  store.clear();
  secure.clear();
});

describe("location", () => {
  it("keeps the nearby reminder off until it is turned on, and forgets it on sign-out", async () => {
    expect(await readNearbyEnabled()).toBe(false);
    await setNearbyEnabled(true);
    expect(await readNearbyEnabled()).toBe(true);
    await clearLocalPrivateData();
    expect(await readNearbyEnabled()).toBe(false);
  });

  it("shows one permission text everywhere, naming both uses", () => {
    const expo = JSON.parse(read("app.json")).expo;
    const text: string = expo.ios.infoPlist.NSLocationWhenInUseUsageDescription;
    const plugin = expo.plugins.find((entry: unknown) => Array.isArray(entry) && entry[0] === "expo-location");
    expect(plugin[1].locationWhenInUsePermission).toBe(text);
    expect(read("ios/CouponMaster/Info.plist")).toContain(`<string>${text}</string>`);
    expect(text).toContain("המיקום שלי");
    expect(text).toContain("תזכורת כשאני ליד חנות");
  });
});

describe("privacy manifest", () => {
  it("declares what the app sends to the server, without tracking", () => {
    const manifest = read("ios/CouponMaster/PrivacyInfo.xcprivacy");
    for (const type of [
      "Name", "EmailAddress", "PhoneNumber", "PreciseLocation", "CoarseLocation", "PhotosorVideos",
      "CustomerSupport", "OtherUserContent", "UserID", "DeviceID", "ProductInteraction",
    ]) expect(manifest).toContain(`<string>NSPrivacyCollectedDataType${type}</string>`);
    expect(manifest).not.toMatch(/Tracking<\/key>\s*<true\/>/);
  });
});

describe("backups", () => {
  it("are kept no longer than the policy says", () => {
    expect(read("scripts/backup-database.sh")).toContain('prune "$dir/monthly" 3');
    expect(read("src/screens/content/PrivacyScreen.tsx")).toContain("עד כשלושה חודשים");
  });
});

describe("weekly game notifications", () => {
  it("never push by default and are not listed in settings", () => {
    for (const id of ["streak_at_risk", "level_up", "challenge_received"]) {
      expect(NOTIFICATION_TYPES.find((type) => type.id === id)?.defaults.push).toBe(false);
      expect(OFFERED_NOTIFICATION_TYPES.some((type) => type.id === id)).toBe(false);
    }
    expect(OFFERED_NOTIFICATION_TYPES.some((type) => type.id === "expiry")).toBe(true);
  });
});

describe("partner program", () => {
  it.each([["ios", false], ["android", true], ["web", true]])("on %s: %s", async (os, available) => {
    platform.OS = os as string;
    vi.resetModules();
    expect((await import("./referralAvailability")).REFERRAL_PROGRAM_AVAILABLE).toBe(available);
    const { buildNavItems } = await import("./navigation");
    for (const roomy of [false, true]) {
      expect(buildNavItems({ isAdmin: false, roomy }).some((item) => item.path === "/invite")).toBe(available);
    }
    platform.OS = "ios";
  });

  it("guards every route", () => {
    for (const route of ["invite", "referral-program", "referral-terms"]) {
      expect(read(`app/${route}.tsx`)).toContain("REFERRAL_PROGRAM_AVAILABLE ?");
    }
  });
});

describe("Sign in with Apple", () => {
  afterEach(() => vi.unstubAllGlobals());

  const makeKey = async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
    return { pem: `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----`, publicKey: pair.publicKey };
  };

  it("keeps the token in the Keychain until sign-out", async () => {
    await saveAppleToken("refresh");
    expect(await readAppleToken()).toBe("refresh");
    await clearLocalPrivateData();
    expect(await readAppleToken()).toBeNull();
  });

  it("knows an Apple account even where the token was never stored, as on the web", () => {
    expect(usesApple({ app_metadata: { provider: "email", providers: ["email", "apple"] } })).toBe(true);
    expect(usesApple({ app_metadata: { provider: "google", providers: ["google"] } })).toBe(false);
    expect(usesApple(null)).toBe(false);
  });

  it("signs a client secret that verifies", async () => {
    const { pem, publicKey } = await makeKey();
    const token = await appleClientSecret({ teamId: "TEAM", clientId: "client", keyId: "KEY", privateKey: pem }, 1000);
    const [header, claims, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY" });
    expect(JSON.parse(Buffer.from(claims, "base64url").toString()))
      .toEqual({ iss: "TEAM", iat: 1000, exp: 1300, aud: "https://appleid.apple.com", sub: "client" });
    expect(await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, publicKey,
      Buffer.from(signature, "base64url"), Buffer.from(`${header}.${claims}`),
    )).toBe(true);
  });

  it("asks Apple to revoke, and reports a refusal, an outage or a missing key as not revoked", async () => {
    const { pem } = await makeKey();
    const env: Record<string, string> = { APPLE_KEY_ID: "KEY", APPLE_PRIVATE_KEY: pem };
    let afterwards: object = { error: "invalid_grant" };
    const request = vi.fn(async (url: string, _init: RequestInit) =>
      url.endsWith("/token") ? Response.json(afterwards, { status: 400 }) : new Response(null, { status: 200 }));
    vi.stubGlobal("Deno", { env: { get: (name: string) => env[name] } });
    vi.stubGlobal("fetch", request);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await revokeAppleToken("refresh")).toBe(true);
    expect(request.mock.calls[0][0]).toBe("https://appleid.apple.com/auth/revoke");
    const sent = new URLSearchParams(String(request.mock.calls[0][1].body));
    expect(sent.get("token")).toBe("refresh");
    expect(sent.get("token_type_hint")).toBe("refresh_token");
    expect(sent.get("client_id")).toBe("com.itaykarkason.couponmaster.login");

    // Apple answers 200 to a wrong key too; only the follow-up check tells.
    afterwards = { error: "invalid_client" };
    expect(await revokeAppleToken("refresh")).toBe(false);
    afterwards = { access_token: "still works" };
    expect(await revokeAppleToken("refresh")).toBe(false);

    request.mockResolvedValueOnce(new Response(null, { status: 400 }));
    expect(await revokeAppleToken("refresh")).toBe(false);
    request.mockRejectedValueOnce(new Error("offline"));
    expect(await revokeAppleToken("refresh")).toBe(false);

    request.mockClear();
    expect(await revokeAppleToken(undefined)).toBe(false);
    delete env.APPLE_KEY_ID;
    expect(await revokeAppleToken("refresh")).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
