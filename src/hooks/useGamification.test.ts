import { describe, expect, it } from "vitest";
import {
  EMPTY_GAMIFICATION_STATE,
  fetchGamificationState,
  GAMIFICATION_BACKEND_ENABLED,
  isRpcMissingError,
} from "./useGamification";

describe("useGamification", () => {
  it("defaults GAMIFICATION_BACKEND_ENABLED to false", () => {
    expect(GAMIFICATION_BACKEND_ENABLED).toBe(false);
  });

  it("returns EMPTY_GAMIFICATION_STATE when feature flag is off", async () => {
    const state = await fetchGamificationState();
    expect(state).toEqual(EMPTY_GAMIFICATION_STATE);
  });

  it("detects missing RPC errors (42883, PGRST202, 404)", () => {
    expect(isRpcMissingError({ code: "42883" })).toBe(true);
    expect(isRpcMissingError({ code: "PGRST202" })).toBe(true);
    expect(isRpcMissingError({ status: 404 })).toBe(true);
    expect(isRpcMissingError({ code: "23505" })).toBe(false);
    expect(isRpcMissingError(null)).toBe(false);
  });
});
