import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/integrations/supabase/client";
import { loginErrorMessage } from "@/lib/authErrors";

export type LegacyUser = {
  id: number;
  /** Opaque external identity. Optional only for sessions cached before rollout. */
  public_id?: string;
  email: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  is_admin: boolean;
  is_confirmed: boolean;
};

const SESSION_KEY = "coupon_master_legacy_session";

export async function getStoredLegacyUser(): Promise<LegacyUser | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LegacyUser;
  } catch {
    await AsyncStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function storeLegacyUser(user: LegacyUser): Promise<void> {
  try {
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch (error) {
    console.error("Error saving user session:", error);
  }
}

export async function clearLegacyUser(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SESSION_KEY);
  } catch (error) {
    console.error("Error clearing user session:", error);
  }
}

const APP_USER_COLUMNS =
  "id,public_id,email,first_name,last_name,gender,is_admin,is_confirmed,is_deleted";

async function getAppUser(authUserId: string, email: string): Promise<LegacyUser> {
  const { data: linkedUser, error: linkedError } = await supabase
    .from("users")
    .select(`${APP_USER_COLUMNS},auth_user_id`)
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (linkedError) throw linkedError;
  let data = linkedUser;
  if (!data) {
    // A row that has no link yet can still be found by address. A row that
    // points at another login cannot: it belongs to somebody else, and a
    // matching address is not the same person.
    const { data: emailUser, error: emailError } = await supabase
      .from("users")
      .select(`${APP_USER_COLUMNS},auth_user_id`)
      .eq("email", email)
      .maybeSingle();
    if (emailError) throw emailError;
    if (emailUser && !emailUser.auth_user_id) data = emailUser;
  }
  // Two different failures, and saying "deleted or blocked" for both sent us
  // looking at an account that was neither: no row here also means the row is
  // there but RLS will not show it, which is what an unlinked auth_user_id
  // looks like from the client.
  if (data?.is_deleted) throw new Error("המשתמש הזה נמחק או נחסם.");
  if (!data) throw new Error("החשבון לא נמצא. פנו לתמיכה כדי לשחזר אותו.");

  return {
    id: data.id,
    public_id: data.public_id,
    email: data.email,
    first_name: data.first_name,
    last_name: data.last_name,
    gender: data.gender,
    is_admin: Boolean(data.is_admin),
    is_confirmed: Boolean(data.is_confirmed),
  };
}

/**
 * Verifies credentials on the server and establishes a real Supabase session.
 */
export async function signInLegacy(email: string, password: string): Promise<LegacyUser> {
  const normalizedEmail = email.trim().toLowerCase();

  // Current accounts use Supabase password auth. Older Werkzeug accounts fall
  // back to the server verifier, which then mints the same Supabase session.
  const { data: passwordData } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });
  if (passwordData.user) {
    let user: LegacyUser;
    try {
      user = await getAppUser(passwordData.user.id, normalizedEmail);
    } catch (error) {
      // The password was right but the account cannot use the app: deleted,
      // blocked, or no row the client may see. The Supabase session already
      // exists at this point, and leaving it behind gave a refused account a
      // live session underneath the error message.
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      throw error;
    }
    await storeLegacyUser(user);
    return user;
  }

  const { data, error } = await supabase.functions.invoke("legacy-login", {
    body: { email: normalizedEmail, password },
  });

  if (error) {
    const detail = (error as any).context?.json ? await (error as any).context.json().catch(() => null) : null;
    // A request that never completed is not a wrong password, and must not read
    // like one — see `loginErrorMessage`.
    throw new Error(loginErrorMessage(error, detail?.error));
  }
  if (data?.error) throw new Error(data.error);
  if (!data?.token_hash) throw new Error("ההתחברות נכשלה. נסה שוב.");

  const { error: otpError } = await supabase.auth.verifyOtp({
    type: "email",
    token_hash: data.token_hash,
  });
  if (otpError) throw new Error("ההתחברות נכשלה. נסה שוב.");

  await storeLegacyUser(data.user as LegacyUser);
  return data.user as LegacyUser;
}

