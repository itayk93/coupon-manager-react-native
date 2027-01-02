import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  clearLegacyUser,
  getStoredLegacyUser,
  LegacyUser,
  storeLegacyUser,
} from "@/lib/legacyAuth";
import { supabase } from "@/integrations/supabase/client";
import { flushActivityLog, logActivity } from "@/lib/activityLog";
import { claimPendingReferral, resetReferralClaim } from "@/lib/referralClaim";
import { clearLocalPrivateData } from "@/lib/localPrivateData";
import { clearLocalExpiryAlerts } from "@/lib/localExpiryAlerts";
import { stopWidgetBackgroundRefresh } from "@/lib/widgetBackgroundTask";
import { clearOfflineCoupons } from "@/lib/offlineCoupons";
import { clearPendingOps } from "@/lib/pendingOps";
import { isNetworkFailure } from "@/lib/connection";
import { clearCouponListState } from "@/lib/couponListState";
import { removeDevicePushRegistration } from "@/lib/nativeNotifications";
import { resetQueryCacheForAccountChange } from "@/lib/queryCacheReset";

type AuthContextType = {
  session: LegacyUser | null;
  user: LegacyUser | null;
  isLoading: boolean;
  signOut: (options?: { forgetDeviceData?: boolean }) => Promise<void>;
  isAdmin: boolean;
  setLegacySession: (user: LegacyUser) => void;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<LegacyUser | null>(null);
  const [user, setUser] = useState<LegacyUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  // Every load marks the session it belongs to. A load that started before a
  // sign-out must not write the old user back when its query finally answers.
  const loadGeneration = useRef(0);
  const queryClient = useQueryClient();
  // The account the React Query cache currently belongs to. Kept in a ref so a
  // session that resolves later still compares against the account that was
  // signed in when the load started.
  const accountIdRef = useRef<number | undefined>(undefined);

  // Whoever was signed in owns what is cached. This is the single place the
  // cache is dropped, so sign-out, a deleted account and a switch to a
  // different account all take the previous account's coupons with them.
  const applyAccountChange = (nextAccountId: number | undefined) => {
    resetQueryCacheForAccountChange(queryClient, accountIdRef.current, nextAccountId);
    accountIdRef.current = nextAccountId;
  };

  const loadUser = async () => {
    const generation = loadGeneration.current + 1;
    loadGeneration.current = generation;
    try {
      const storedUser = await getStoredLegacyUser();
      if (generation !== loadGeneration.current) return;
      if (storedUser) {
        applyAccountChange(storedUser.id);
        setSession(storedUser);
        setUser(storedUser);
        setIsAdmin(Boolean(storedUser.is_admin));
        // Who is signed in is already known, so the wallet can open now. With
        // an expired token and no signal the check below takes about 25 s.
        setIsLoading(false);
      }

      const {
        data: { session: supabaseSession },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (generation !== loadGeneration.current) return;

      // A refresh that could not reach the server is not a sign-out: the
      // session is still in storage and renews itself once there is a network.
      if (!supabaseSession && storedUser && isNetworkFailure(sessionError)) return;

      if (!supabaseSession) {
        if (storedUser) {
          await clearLegacyUser();
        }
        applyAccountChange(undefined);
        setSession(null);
        setUser(null);
        setIsAdmin(false);
        setIsLoading(false);
        return;
      }

      if (supabaseSession.user?.email) {
        // Same order as the sign-in path: the linked identity wins, and the email
        // is only the fallback for rows not linked yet. Looking up by email alone
        // left a user with a changed email on the login screen holding a valid
        // session.
        const { data: linkedUser } = await supabase
          .from("users")
          .select("id,public_id,email,first_name,last_name,gender,is_admin,is_confirmed,is_deleted")
          .eq("auth_user_id", supabaseSession.user.id)
          .maybeSingle();
        if (generation !== loadGeneration.current) return;

        const emailUser = linkedUser
          ? null
          : (
              await supabase
                .from("users")
                .select("id,public_id,email,first_name,last_name,gender,is_admin,is_confirmed,is_deleted")
                .eq("email", supabaseSession.user.email.toLowerCase())
                .maybeSingle()
            ).data;
        if (generation !== loadGeneration.current) return;

        const legacyUser = linkedUser ?? emailUser;

        if (legacyUser?.is_deleted) {
          // A deleted or blocked account keeps neither the session nor the cached
          // user: before this it stayed signed in and opened the wallet.
          await supabase.auth.signOut({ scope: "local" }).catch(() => {});
          await clearLegacyUser();
          applyAccountChange(undefined);
          setSession(null);
          setUser(null);
          setIsAdmin(false);
          return;
        }

        if (legacyUser) {
          const normalizedUser: LegacyUser = {
            id: legacyUser.id,
            public_id: legacyUser.public_id,
            email: legacyUser.email,
            first_name: legacyUser.first_name,
            last_name: legacyUser.last_name,
            gender: legacyUser.gender,
            is_admin: Boolean(legacyUser.is_admin),
            is_confirmed: Boolean(legacyUser.is_confirmed),
          };
          await storeLegacyUser(normalizedUser);
          applyAccountChange(normalizedUser.id);
          setSession(normalizedUser);
          setUser(normalizedUser);
          setIsAdmin(normalizedUser.is_admin);

          // The first moment there is both a session and a row in `users` to
          // attach a referral to. Registration itself is too early: with email
          // verification the row does not exist yet, and Google sign-in never
          // passes through the registration screen at all. Not awaited — a
          // partner's attribution must not hold up the app opening.
          void claimPendingReferral();
        }
      }
    } catch (error) {
      console.error("Auth load error:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    loadUser();

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      // The mount call above already covers the session that is there at
      // start-up, and a token refresh does not change who is signed in —
      // reloading on those read the `users` row twice at every launch and
      // again every hour, re-rendering the whole app each time.
      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") return;
      if (isMounted) {
        loadUser();
      }
    });

    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const setLegacySession = (legacyUser: LegacyUser) => {
    applyAccountChange(legacyUser.id);
    setSession(legacyUser);
    setUser(legacyUser);
    setIsAdmin(Boolean(legacyUser.is_admin));
    storeLegacyUser(legacyUser).catch(() => {});
  };

  const signOut = async (options: { forgetDeviceData?: boolean } = {}) => {
    const identity = user?.email || session?.email;
    const userId = user?.id ?? session?.id;
    // Anything already loading belongs to the session being ended.
    loadGeneration.current += 1;
    await stopWidgetBackgroundRefresh().catch(() => {});

    try {
      // Logged and flushed before the session is torn down: the log endpoint
      // authenticates with the JWT, so anything still queued afterwards has
      // nowhere to go. Its own try, because a flush that fails offline used to
      // throw past the sign-out call and leave the session in place.
      logActivity("logout_success");
      await flushActivityLog();
    } catch (error) {
      console.error("Activity log flush before sign-out failed:", error);
    }

    // This device's push row belongs to the account that is leaving. Drop it
    // while the token is still valid, so a device that changes hands can
    // register for the next account instead of being refused as a takeover.
    await removeDevicePushRegistration().catch(() => {});

    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch (error) {
      console.error("SignOut error:", error);
    }

    // Remote logout can fail after account deletion or while offline. Local
    // coupon codes, drafts, location targets and profile identifiers must
    // still be removed.
    await Promise.allSettled([clearLocalExpiryAlerts()]);
    await Promise.allSettled([
      clearLegacyUser(),
      resetReferralClaim(),
      clearLocalPrivateData(identity, { forgetInstall: options.forgetDeviceData }),
      clearOfflineCoupons(),
      userId === undefined ? undefined : clearPendingOps(userId),
    ]);
    clearCouponListState();
    applyAccountChange(undefined);
    setSession(null);
    setUser(null);
    setIsAdmin(false);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        isLoading,
        signOut,
        isAdmin,
        setLegacySession,
        refreshUser: loadUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
      }
