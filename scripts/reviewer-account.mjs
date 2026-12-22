// The demo account App Store and Google Play reviewers sign in with.
//
//   node --env-file=.env --env-file=.env.supabase.local scripts/reviewer-account.mjs [create|remove]
//
// "create" is safe to repeat: run it right before every submission, so the
// demo coupons are active and one is close to expiry again. The password lives
// in this Mac's Keychain and is never printed or written to a file. To read it:
//   security find-generic-password -s coupon-master-app-review -w
// "remove" deletes only this account, the same way the app does.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import pg from "pg";

const EMAIL = "appstore.reviewer@itaykarkason.com";
const KEYCHAIN = "coupon-master-app-review";
const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!process.env.DATABASE_URL || !url || !anonKey) throw new Error("Missing DATABASE_URL or the Supabase settings");

const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
// Invented stores: a demo should not show other companies' names or logos.
const COUPONS = [
  { company: "קפה הדגמה", code: "DEMO-1001", description: "ארוחת בוקר זוגית", value: 120, cost: 90, used_value: 0, expiration: inDays(180) },
  { company: "ספרים לדוגמה", code: "DEMO-1002", description: "שובר מתנה לספרים", value: 200, cost: 160, used_value: 75, expiration: inDays(120) },
  { company: "פיצה לדוגמה", code: "DEMO-1003", description: "מגש משפחתי", value: 80, cost: 55, used_value: 0, expiration: inDays(5) },
];

async function call(path, body, token) {
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { apikey: anonKey, authorization: `Bearer ${token ?? anonKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || json?.error) throw new Error(`${path} ${body.action ?? ""}: HTTP ${response.status} ${JSON.stringify(json?.error ?? json?.msg ?? "")}`);
  return json;
}

const savedPassword = () => {
  try {
    return execFileSync("security", ["find-generic-password", "-s", KEYCHAIN, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};
const signIn = async (password) => (await call("/auth/v1/token?grant_type=password", { email: EMAIL, password })).access_token;

async function createLogin(password) {
  const address = new URL(process.env.DATABASE_URL.replace("postgresql+psycopg2:", "postgresql:"));
  address.searchParams.delete("sslmode");
  const db = new pg.Client({ connectionString: address.toString(), ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    await db.query("begin");
    const id = crypto.randomUUID();
    const inserted = await db.query(
      `insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,confirmation_token,recovery_token,email_change_token_new,email_change,email_change_token_current,phone_change,phone_change_token,reauthentication_token,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
       select (select instance_id from auth.users limit 1),$1,'authenticated','authenticated',$2::text,extensions.crypt($3,extensions.gen_salt('bf')),now(),'','','','','','','','','{"provider":"email","providers":["email"]}','{"first_name":"App Store","last_name":"Reviewer"}',now(),now(),false,false
       where not exists (select 1 from auth.users where email=$2::text)`,
      [id, EMAIL, password],
    );
    if (!inserted.rowCount) throw new Error("The account exists but its password is not in this Keychain");
    await db.query(
      `insert into auth.identities(provider_id,user_id,identity_data,provider,last_sign_in_at,created_at,updated_at,id)
       values ($1::text,$1::uuid,jsonb_build_object('sub',$1::text,'email',$2::text),'email',now(),now(),now(),gen_random_uuid())`,
      [id, EMAIL],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    await db.end();
  }
}

const vault = async (token, body) => (await call("/functions/v1/coupon-vault", body, token)).data;

if (process.argv[2] === "remove") {
  await vault(await signIn(savedPassword()), { action: "delete_account" });
  execFileSync("security", ["delete-generic-password", "-s", KEYCHAIN], { stdio: "ignore" });
  console.log("Reviewer account removed");
} else {
  let password = savedPassword();
  if (!password) {
    password = `Review-${crypto.randomBytes(9).toString("base64url")}7`;
    // Saved first, so an account never exists with a password nobody has.
    execFileSync("security", ["add-generic-password", "-U", "-a", EMAIL, "-s", KEYCHAIN, "-w", password], { stdio: "ignore" });
    try {
      await createLogin(password);
    } catch (error) {
      execFileSync("security", ["delete-generic-password", "-s", KEYCHAIN], { stdio: "ignore" });
      throw error;
    }
  }
  const token = await signIn(password);
  const old = (await vault(token, { action: "list" })).filter((coupon) => coupon.code?.startsWith("DEMO-")).map((coupon) => coupon.id);
  if (old.length) {
    await vault(token, { action: "soft_delete", ids: old });
    await vault(token, { action: "hard_delete", ids: old });
  }
  for (const coupon of COUPONS) {
    await vault(token, { action: "create", coupon: { ...coupon, auto_update: false, status: "פעיל", date_added: new Date().toISOString() } });
  }
  const now = await vault(token, { action: "list" });
  console.log(`Reviewer account ready: ${EMAIL}, ${now.length} coupons (${now.map((coupon) => coupon.code).join(", ")})`);
}
