import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { parseTransactionRow, pickNewestUsage, runExitCode } from "./multipass-parse.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scraperDir = "/Users/itaykarkason/Python Projects/coupon_manager_project/scrape_multipass";
const startedAt = new Date();

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const equalsIndex = trimmed.indexOf("=");
    if (equalsIndex === -1) continue;
    const key = trimmed.slice(0, equalsIndex).trim();
    let value = trimmed.slice(equalsIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function decode(value) {
  return Buffer.from(String(value).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function keyBytes(rawKey) {
  const bytes = decode(rawKey);
  if (bytes.length !== 32) throw new Error("Invalid ENCRYPTION_KEY");
  return bytes;
}

function decrypt(value, rawKey) {
  if (!value?.startsWith("gAAAAA")) return value || "";
  const bytes = keyBytes(rawKey);
  const token = decode(value);
  const unsigned = token.subarray(0, -32);
  const signature = token.subarray(-32);
  const expected = crypto.createHmac("sha256", bytes.subarray(0, 16)).update(unsigned).digest();
  if (signature.length !== expected.length || !crypto.timingSafeEqual(signature, expected)) {
    throw new Error("Invalid encrypted coupon value");
  }
  const decipher = crypto.createDecipheriv("aes-128-cbc", bytes.subarray(16), token.subarray(9, 25));
  return Buffer.concat([decipher.update(token.subarray(25, -32)), decipher.final()]).toString("utf8");
}

function decryptWithAvailableKeys(value) {
  const keys = [process.env.ENCRYPTION_KEY, process.env.ENCRYPTION_KEY_PREVIOUS, process.env.OLD_ENCRYPTION_KEY].filter(Boolean);
  for (const rawKey of keys) {
    try {
      return decrypt(value, rawKey);
    } catch {
      // Try rollback key.
    }
  }
  throw new Error("Unable to decrypt coupon value");
}

async function fetchProductionDecryptedCodes(selected) {
  loadEnvFile(path.join(root, ".env.multipass.local"));
  if (!process.env.SUPABASE_URL) throw new Error("SUPABASE_URL missing");
  if (!process.env.MULTIPASS_DAILY_CODES_TOKEN) throw new Error("MULTIPASS_DAILY_CODES_TOKEN missing");

  const response = await fetch(`${process.env.SUPABASE_URL}/functions/v1/multipass-daily-codes`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.MULTIPASS_DAILY_CODES_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action: "codes", coupon_ids: selected.map((coupon) => coupon.id) }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Production decrypt failed: ${response.status} ${body.error || "unknown error"}`);
  }
  return body.coupons || [];
}

async function callProductionAction(action, payload) {
  loadEnvFile(path.join(root, ".env.multipass.local"));
  const response = await fetch(`${process.env.SUPABASE_URL}/functions/v1/multipass-daily-codes`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.MULTIPASS_DAILY_CODES_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${action} failed: ${response.status} ${body.error || "unknown error"}`);
  return body.result || null;
}

function shouldUpdateCoupon(coupon) {
  if (coupon.status !== "פעיל") return false;
  if (coupon.auto_download_details !== "Multipass") return false;
  if (!coupon.last_scraped) return true;
  const lastScraped = Date.parse(coupon.last_scraped);
  if (!Number.isFinite(lastScraped) || Date.now() - lastScraped >= 24 * 60 * 60 * 1000) return true;
  const views = [coupon.last_detail_view, coupon.last_company_view, coupon.last_code_view]
    .filter(Boolean)
    .map((value) => Date.parse(value))
    .filter(Number.isFinite);
  return views.length > 0 && Math.max(...views) > Date.parse(coupon.last_scraped);
}

function normalizeCard(value) {
  return String(value || "").replace(/\D/g, "");
}

function buildSummary(overrides) {
  const endedAt = new Date();
  return {
    subject: `סיכום עדכון Multipass יומי — ${endedAt.toLocaleDateString("he-IL")}`,
    run_date: endedAt.toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" }),
    started_at: startedAt.toISOString(),
    ended_at: endedAt.toISOString(),
    headless: process.env.HEADLESS !== "false",
    ...overrides,
  };
}

async function runNode(script, args, options = {}) {
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: options.cwd || root,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function runScraper(cardNumbers) {
  const inputPath = path.join(os.tmpdir(), `multipass-cards-${process.pid}-${Date.now()}.txt`);
  // Card numbers are live money: keep the hand-off file private to this user.
  fs.writeFileSync(inputPath, cardNumbers.join(","), { encoding: "utf8", mode: 0o600 });
  try {
    return await runNode("scrape.js", [], {
      cwd: scraperDir,
      env: {
        HEADLESS: "true",
        CARD_INPUT_FILE: inputPath,
        CARD_TIMEOUT_MS: process.env.CARD_TIMEOUT_MS || "90000",
        MAX_ATTEMPTS_PER_CARD: process.env.MAX_ATTEMPTS_PER_CARD || "2",
      },
    });
  } finally {
    fs.unlinkSync(inputPath);
  }
}

async function main() {
  loadEnvFile(path.join(root, ".env.supabase.local"));
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing");

  const databaseUrl = new URL(process.env.DATABASE_URL.replace("postgresql+psycopg2:", "postgresql:"));
  databaseUrl.searchParams.delete("sslmode");
  const db = new pg.Client({ connectionString: databaseUrl.toString(), ssl: { rejectUnauthorized: false } });
  await db.connect();

  let summary;
  try {
    const couponRows = (await db.query(`
      select id, user_id, company, code, value, used_value, status, auto_download_details,
             last_scraped, last_detail_view, last_company_view, last_code_view
      from public.coupon
      where status = 'פעיל' and auto_download_details = 'Multipass'
      order by id
    `)).rows;
    // A mistyped id used to mean "no filter", which quietly ran every coupon.
    const rawCouponId = process.env.MULTIPASS_COUPON_ID;
    const requestedCouponId = rawCouponId ? Number(rawCouponId) : null;
    if (rawCouponId && !Number.isInteger(requestedCouponId)) {
      throw new Error(`Invalid MULTIPASS_COUPON_ID: ${rawCouponId}`);
    }
    const selected = couponRows
      .filter(shouldUpdateCoupon)
      .filter((coupon) => requestedCouponId === null || coupon.id === requestedCouponId);

    // Rows the parser could not read are reported, not stored and not fatal for
    // the other coupons: the run exits non-zero at the end instead.
    const rejected = [];
    if (selected.length === 0) {
      summary = buildSummary({
        selected: 0,
        scanned: 0,
        updated: 0,
        failed: 0,
        skipped: couponRows.length,
        email_required: false,
        no_change: true,
        items: [],
        failures: [],
        rejected,
        rejected_count: rejected.length,
      });
      return summary;
    }

    let productionCodes = [];
    let decryptEndpointError = null;
    try {
      productionCodes = await fetchProductionDecryptedCodes(selected);
    } catch (error) {
      // The endpoint can be down or slow; the local keys can still decrypt, so
      // report it and carry on instead of losing the whole run.
      decryptEndpointError = error instanceof Error ? error.message : String(error);
    }
    const selectedById = new Map(selected.map((coupon) => [coupon.id, coupon]));
    const initialFailures = [];
    const decryptedByCard = new Map();
    for (const item of productionCodes) {
      const coupon = selectedById.get(Number(item.id));
      if (!coupon || typeof item.code !== "string" || !item.code.trim()) continue;
      decryptedByCard.set(normalizeCard(item.code), coupon);
    }
    for (const coupon of selected) {
      if ([...decryptedByCard.values()].some((selectedCoupon) => selectedCoupon.id === coupon.id)) continue;
      try {
        const code = decryptWithAvailableKeys(coupon.code);
        decryptedByCard.set(normalizeCard(code), coupon);
      } catch {
        initialFailures.push(`${coupon.company}: production decrypt missing`);
      }
    }

    if (decryptedByCard.size === 0) {
      return buildSummary({
        selected: selected.length,
        scanned: 0,
        updated: 0,
        failed: initialFailures.length,
        skipped: Math.max(0, couponRows.length - selected.length),
        no_change: true,
        items: [],
        failures: initialFailures,
        rejected,
        rejected_count: rejected.length,
      });
    }

    const txPath = path.join(scraperDir, "transactions.json");
    const failuresPath = path.join(scraperDir, "failures.json");
    // A crashed scrape must not be read as this run's result: drop last run's
    // files first, then require the scraper to produce its own.
    for (const stalePath of [txPath, failuresPath]) {
      try {
        fs.unlinkSync(stalePath);
      } catch {
        // nothing to remove
      }
    }
    const scraperResult = await runScraper([...decryptedByCard.keys()]);
    if (!fs.existsSync(txPath) && !fs.existsSync(failuresPath)) {
      throw new Error(`scraper produced no output (exit ${scraperResult.code})`);
    }
    const transactionsJson = fs.existsSync(txPath) ? JSON.parse(fs.readFileSync(txPath, "utf8")) : [];
    const failuresJson = fs.existsSync(failuresPath) ? JSON.parse(fs.readFileSync(failuresPath, "utf8")) : [];
    fs.writeFileSync(path.join(root, "multipass-transactions.json"), JSON.stringify(transactionsJson, null, 2), { encoding: "utf8", mode: 0o600 });
    fs.writeFileSync(path.join(root, "multipass-failures.json"), JSON.stringify(failuresJson, null, 2), { encoding: "utf8", mode: 0o600 });

    const failedCards = new Set((failuresJson || []).map((failure) => normalizeCard(failure.card_number)));
    const positiveItems = [];
    let updated = 0;
    const nowIso = new Date().toISOString();

    await db.query("begin");
    try {
      for (const cardResult of transactionsJson || []) {
        const coupon = decryptedByCard.get(normalizeCard(cardResult.card_number));
        if (!coupon || failedCards.has(normalizeCard(cardResult.card_number))) continue;

        const existingRefs = new Set((await db.query(
          "select reference_number from public.coupon_transaction where coupon_id = $1 and reference_number is not null",
          [coupon.id]
        )).rows.map((row) => row.reference_number));

        let inserted = 0;
        const newUsageTransactions = [];
        for (const tx of cardResult.transactions || []) {
          const parsed = parseTransactionRow(tx);
          if (!parsed.ok) {
            rejected.push({
              coupon_id: coupon.id,
              company: coupon.company,
              reason: parsed.reason,
              raw_date: parsed.rawDate,
              raw_usage: parsed.rawUsage,
              raw_recharge: parsed.rawRecharge,
              raw_reference: parsed.rawReference,
              raw_location: parsed.rawLocation,
            });
            continue;
          }
          const { transactionDate, usageAmount, rechargeAmount, reference, location } = parsed;
          if (reference && existingRefs.has(reference)) continue;
          // The migration owns transaction identity: the provider reference when
          // there is one, otherwise the scraped fields. Without ON CONFLICT a
          // repeated run re-inserted the reference-less rows, hit the unique
          // index and rolled back the whole nightly job.
          const stored = await db.query(`
            insert into public.coupon_transaction
              (coupon_id, transaction_date, location, recharge_amount, usage_amount, reference_number, source)
            values ($1, $2, $3, $4, $5, $6, 'Multipass')
            on conflict do nothing
            returning id
          `, [coupon.id, transactionDate, location, rechargeAmount || null, usageAmount || null, reference]);
          if (reference) existingRefs.add(reference);
          if (!stored.rowCount) continue;
          if (usageAmount > 0) newUsageTransactions.push(tx);
          inserted += 1;
        }

        const totals = (await db.query(`
          select
            coalesce(sum(usage_amount), 0)::float8 as used,
            coalesce(sum(recharge_amount), 0)::float8 as recharged
          from public.coupon_transaction
          where coupon_id = $1 and lower(source) = 'multipass'
        `, [coupon.id])).rows[0];
        const rechargeTotal = Number(totals.recharged || 0);
        // Round to agorot: float sums like 33+37.8+17.9+11.3 land on 99.99999999999999
        // and would never reach `>= value`, leaving a fully used card "פעיל".
        const roundMoney = (n) => Math.round(n * 100) / 100;
        const newValue = roundMoney(rechargeTotal > 0 ? rechargeTotal : Number(coupon.value || 0));
        const newUsed = Math.max(0, Math.min(newValue, roundMoney(Number(totals.used || 0))));
        const oldUsed = Number(coupon.used_value || 0);
        const delta = Math.max(0, newUsed - oldUsed);
        const status = newUsed >= newValue ? "נוצל" : "פעיל";

        await db.query(
          "update public.coupon set value = $1, used_value = $2, status = $3, last_scraped = $4 where id = $5",
          [newValue, newUsed, status, nowIso, coupon.id]
        );

        if (delta > 0) {
          const newestUsage = pickNewestUsage(newUsageTransactions);
          const locationText = String(newestUsage?.location || "").trim();
          let place = null;
          if (locationText) {
            place = await callProductionAction("geocode", { query: locationText }).catch(() => null);
          }
          await db.query(`
            insert into public.coupon_usage
              (coupon_id, used_amount, action, details, timestamp, place_name, place_address, latitude, longitude)
            values ($1, $2, 'Multipass', 'עדכון אוטומטי via Multipass daily flow', $3, $4, $5, $6, $7)
          `, [
            coupon.id,
            delta,
            nowIso,
            place?.place_name || locationText || null,
            place?.place_address || null,
            typeof place?.latitude === "number" ? place.latitude : null,
            typeof place?.longitude === "number" ? place.longitude : null,
          ]);
          positiveItems.push({
            coupon_id: coupon.id,
            company: coupon.company,
            old_usage: oldUsed,
            new_usage: newUsed,
            delta,
            value: newValue,
            remaining_value: Math.max(0, newValue - newUsed),
            place_name: place?.place_name || locationText || null,
            place_address: place?.place_address || null,
            latitude: typeof place?.latitude === "number" ? place.latitude : null,
            longitude: typeof place?.longitude === "number" ? place.longitude : null,
          });
        }

        if (inserted > 0 || delta > 0 || Number(coupon.value || 0) !== newValue) updated += 1;
      }
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }

    const failureMessages = [...initialFailures, ...(failuresJson || []).map((failure) => {
      const coupon = decryptedByCard.get(normalizeCard(failure.card_number));
      return `${coupon?.company || "קופון לא מזוהה"}: ${failure.error || "scraper failed"}`;
    })];
    if (scraperResult.code !== 0 && failureMessages.length === 0) {
      failureMessages.push("scraper exited with failure");
    }
    if (decryptEndpointError) failureMessages.push(`production decrypt unavailable: ${decryptEndpointError}`);

    summary = buildSummary({
      selected: selected.length,
      scanned: (transactionsJson || []).length,
      updated: positiveItems.length,
      failed: failureMessages.length,
      skipped: Math.max(0, couponRows.length - selected.length),
      email_required: positiveItems.length > 0 || failureMessages.length > 0,
      no_change: positiveItems.length === 0,
      items: positiveItems,
      failures: failureMessages,
      rejected,
      rejected_count: rejected.length,
      processed_coupons: updated,
    });
    return summary;
  } finally {
    await db.end();
  }
}

let summary;
let aborted = false;
try {
  summary = await main();
} catch (error) {
  // A thrown run still reports: without this the summary and the email were
  // skipped entirely and the failure was invisible.
  aborted = true;
  summary = buildSummary({
    selected: 0,
    scanned: 0,
    updated: 0,
    failed: 1,
    skipped: 0,
    email_required: true,
    no_change: true,
    items: [],
    failures: [`run aborted: ${error instanceof Error ? error.message : String(error)}`],
    rejected: [],
    rejected_count: 0,
  });
}
const summaryPath = path.join(root, "multipass-summary.json");
fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf8");

let emailStatus = "skipped";
loadEnvFile(path.join(root, ".env.brevo.local"));
const emailResult = await runNode(path.join(root, "scripts/send-multipass-summary.mjs"), [summaryPath], { cwd: root });
emailStatus = /^STATUS 201$/m.test(emailResult.stdout) ? "sent" : "failed";
console.log(JSON.stringify({
  selected: summary.selected,
  scanned: summary.scanned,
  updated: summary.updated,
  failed: summary.failed,
  skipped: summary.skipped,
  rejected: summary.rejected_count || 0,
  email_status: emailStatus,
}, null, 2));
process.exit(runExitCode({
  emailFailed: emailStatus === "failed",
  rejectedCount: summary.rejected_count || 0,
  aborted,
}));
