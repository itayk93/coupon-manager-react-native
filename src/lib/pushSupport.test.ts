import { describe, expect, it, vi } from "vitest";
import { isIosDevice, pushSupportProblem } from "./pushNotifications";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

// Real user agent strings. Made-up ones agree with whatever the parser does.
const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  ipadMacAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  desktopMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
  android:
    "Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36",
};

const installed = {
  isSecureContext: true,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  isIos: false,
  isStandalone: true,
};

describe("isIosDevice", () => {
  it("recognises an iPhone", () => {
    expect(isIosDevice(UA.iphoneSafari, 5)).toBe(true);
  });

  it("recognises an iPad that reports a Mac user agent", () => {
    expect(isIosDevice(UA.ipadMacAgent, 5)).toBe(true);
  });

  it("does not mistake a Mac for an iPad", () => {
    expect(isIosDevice(UA.desktopMac, 0)).toBe(false);
  });
});

describe("pushSupportProblem", () => {
  it("tells an iPhone in a Safari tab to install the app first", () => {
    const problem = pushSupportProblem({
      ...installed,
      hasPushManager: false,
      isIos: true,
      isStandalone: false,
    });
    expect(problem?.reason).toContain("להתקין את האפליקציה");
  });

  it("blames the browser only when it really cannot push", () => {
    const problem = pushSupportProblem({ ...installed, hasPushManager: false, isIos: false });
    expect(problem?.reason).toContain("Web Push");
  });

  it("asks for a secure connection before anything else", () => {
    const problem = pushSupportProblem({
      ...installed,
      isSecureContext: false,
      hasPushManager: false,
      isIos: true,
      isStandalone: false,
    });
    expect(problem?.reason).toContain("HTTPS");
  });

  it("has nothing to report on an installed, capable browser", () => {
    expect(pushSupportProblem(installed)).toBeUndefined();
  });
});
