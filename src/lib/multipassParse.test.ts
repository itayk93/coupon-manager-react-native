import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  parseAmount,
  parseDate,
  parseTransactionRow,
  pickNewestUsage,
  runExitCode,
} from "../../scripts/multipass-parse.mjs";

/**
 * The daily Multipass feed writes coupon balances from the provider's
 * statements. A parse mistake here never shows an error in the app: it writes
 * a wrong used_value and the card looks more or less spent than it is.
 */
describe("parseAmount", () => {
  it("reads a grouped thousands amount with a dot decimal separator", () => {
    expect(parseAmount("1,234.56")).toBe(1234.56);
  });

  it("reads a grouped thousands amount with a comma decimal separator", () => {
    expect(parseAmount("1.234,56")).toBe(1234.56);
  });

  it("reads a comma as a thousands separator, not as a decimal one", () => {
    expect(parseAmount("1,234")).toBe(1234);
  });

  it("keeps plain decimals and currency signs", () => {
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount("₪1,234.56")).toBe(1234.56);
    expect(parseAmount("-50")).toBe(-50);
  });

  it("treats a missing or unreadable amount as zero", () => {
    expect(parseAmount(null)).toBe(0);
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("n/a")).toBe(0);
  });
});

describe("parseDate", () => {
  it("reads an ISO date at Israel midnight", () => {
    expect(parseDate("2026-12-29")).toBe("2026-12-28T22:00:00.000Z");
  });

  it("uses the summer offset instead of a fixed UTC+2", () => {
    expect(parseDate("1-7-2026 00:30")).toBe("2026-06-30T21:30:00.000Z");
  });

  it("reads the provider's day-first timestamp", () => {
    expect(parseDate("29-12-2026 14:35")).toBe("2026-12-29T12:35:00.000Z");
  });

  it("refuses a date it cannot understand instead of returning null", () => {
    expect(() => parseDate("next tuesday")).toThrow(/Unrecognised transaction date/);
    expect(() => parseDate("")).toThrow(/Unrecognised transaction date/);
  });

  it("refuses a slash date that could be either day-first or month-first", () => {
    expect(() => parseDate("05/01/2026")).toThrow(/Ambiguous transaction date/);
    expect(parseDate("15/01/2026")).toBe("2026-01-14T22:00:00.000Z");
  });
});

describe("parseTransactionRow", () => {
  it("keeps the good rows, reports the unreadable one and fails the run", () => {
    const rows = [
      { transaction_date: "29-12-2026 14:35", usage_amount: "12,50", reference_number: "R1", location: "תל אביב" },
      { transaction_date: "05/01/2026", usage_amount: "40", reference_number: "R2" },
      { transaction_date: "2026-12-30", usage_amount: "7" },
    ];
    const parsed = rows.map(parseTransactionRow);

    expect(parsed[0]).toMatchObject({ ok: true, usageAmount: 12.5, reference: "R1" });
    expect(parsed[1]).toMatchObject({ ok: false, rawDate: "05/01/2026", rawUsage: "40" });
    expect(parsed[1].reason).toMatch(/Ambiguous transaction date/);
    expect(parsed[2]).toMatchObject({ ok: true, transactionDate: "2026-12-29T22:00:00.000Z" });

    // The night still runs; it just exits non-zero so the rejection is not lost.
    expect(runExitCode({ rejectedCount: parsed.filter((row) => !row.ok).length })).toBe(1);
    expect(runExitCode({})).toBe(0);
    expect(runExitCode({ emailFailed: true })).toBe(1);
    expect(runExitCode({ aborted: true })).toBe(1);
  });
});

describe("pickNewestUsage", () => {
  it("picks the newest usage row and ignores a row with no usage", () => {
    const newest = pickNewestUsage([
      { usage_amount: "5", transaction_date: "29-12-2026 10:00" },
      { usage_amount: "9", transaction_date: "29-12-2026 18:00" },
      { usage_amount: "0", transaction_date: "29-12-2026 20:00" },
    ]);
    expect(newest).toMatchObject({ usage_amount: "9" });
  });

  it("does not throw on a row whose date cannot be read", () => {
    const newest = pickNewestUsage([
      { usage_amount: "5", transaction_date: "not a date" },
      { usage_amount: "9", transaction_date: "29-12-2026 18:00" },
    ]);
    expect(newest).toMatchObject({ usage_amount: "9" });
  });
});

describe("run-daily-multipass transaction insert", () => {
  const script = readFileSync(
    path.resolve(__dirname, "../../scripts/run-daily-multipass.mjs"),
    "utf8"
  );

  it("lets the database identity decide a repeat instead of throwing", () => {
    expect(script).toMatch(/on conflict do nothing/);
    expect(script).toMatch(/if \(!stored\.rowCount\) continue;/);
  });

  it("reports rejected rows in the summary instead of dropping them", () => {
    expect(script).toMatch(/rejected_count/);
    expect(script).toMatch(/rejected\.push\(/);
  });

  it("never reads a previous run's scraper output", () => {
    expect(script).toMatch(/fs\.unlinkSync\(stalePath\)/);
    expect(script).toMatch(/scraper produced no output/);
  });

  it("still writes a summary when the run throws", () => {
    expect(script).toMatch(/run aborted:/);
    expect(script).toMatch(/aborted,/);
  });

  it("refuses a MULTIPASS_COUPON_ID that is not a whole number", () => {
    expect(script).toMatch(/Invalid MULTIPASS_COUPON_ID/);
  });
});
