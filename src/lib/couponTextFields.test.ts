// The process is deliberately not on Israel time, so "today" in Israel and "today" on the phone
// disagree: that disagreement is what the validity dates got wrong.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import {
  cardExpiryToExpiration,
  extractAllCardExpiries,
  extractAllVerificationCodes,
  extractAllVoucherCodes,
  extractCardExpiry,
  extractExpiration,
  extractRedemptionUrl,
  extractRelativeExpiration,
  extractSharedPageUrl,
  isActivationOffer,
  extractVerificationCode,
  extractVoucherCode,
} from "./couponTextFields";

describe("extractSharedPageUrl", () => {
  it("extracts a browser-shared URL and removes sentence punctuation", () => {
    expect(extractSharedPageUrl("מבצע באתר https://example.com/coupon?id=7."))
      .toBe("https://example.com/coupon?id=7");
  });

  it("returns null when the shared text has no web URL", () => {
    expect(extractSharedPageUrl("קוד קופון 12345678")).toBeNull();
  });
});

describe("coupon text card fields", () => {
  const directInsuranceMessage = `
    קוד: 9376-7601-8240-4794,
    קוד אימות: 643,
    תוקף: 09/31
  `;

  it("extracts prepaid-card details from a Direct Insurance message", () => {
    expect(extractVoucherCode(directInsuranceMessage)).toBe("9376-7601-8240-4794");
    expect(extractVerificationCode(directInsuranceMessage)).toBe("643");
    expect(extractCardExpiry(directInsuranceMessage)).toBe("09/31");
    expect(cardExpiryToExpiration("09/31")).toBe("2031-09-30");
  });

  it("leaves card details empty when labels are absent", () => {
    expect(extractVerificationCode("שובר בשווי 50 ₪")).toBeNull();
    expect(extractCardExpiry("בתוקף עד 25/06/2031")).toBeNull();
  });

  it("supports common English security-code labels", () => {
    expect(extractVerificationCode("CVV: 927")).toBe("927");
    expect(extractVerificationCode("CVC 1234")).toBe("1234");
  });

  it("ignores hidden RTL formatting characters in labels", () => {
    expect(extractVerificationCode("קוד\u200f \u200eאימות: 643")).toBe("643");
    expect(extractCardExpiry("תוקף\u200f: 09/31")).toBe("09/31");
  });

  it("uses the real last day of the expiry month", () => {
    expect(cardExpiryToExpiration("02/28")).toBe("2028-02-29");
    expect(cardExpiryToExpiration("02/29")).toBe("2029-02-28");
  });

  it("extracts the merchant-list URL instead of the balance URL", () => {
    const text = `לרשימת העסקים המכבדים את שובר FOOD.STYLE:\n[https://food.style.co.il/](https://food.style.co.il/)\nלבדיקת יתרת השובר: https://multipass.co.il/GetBalance`;
    expect(extractRedemptionUrl(text)).toBe("https://food.style.co.il/");
  });

  it("turns a relative validity period into an absolute expiration date", () => {
    expect(
      extractRelativeExpiration("תוקף השובר: 5 שנים.", new Date("2026-09-01T00:00:00Z"))
    ).toBe("2031-09-01");
    expect(extractRelativeExpiration("אין תוקף מצוין")).toBeNull();
  });

  it("counts the validity from the day it is in Israel, not from UTC or the device", () => {
    // 00:30 on 1 January in Israel: UTC is still 31 December, and a phone in New York is too.
    const justAfterMidnight = new Date("2027-01-01T00:30:00+02:00");
    expect(extractRelativeExpiration("תוקף השובר: 5 שנים.", justAfterMidnight)).toBe("2032-01-01");
    expect(
      extractRelativeExpiration(
        "מתנה תקף בחודש הקלנדרי של יום ההולדת",
        justAfterMidnight
      )
    ).toBe("2027-01-31");
  });

  it("ends a birthday month on its own last day", () => {
    expect(
      extractRelativeExpiration("מתנה תקף בחודש הקלנדרי של יום ההולדת", new Date("2027-02-10T12:00:00+02:00"))
    ).toBe("2027-02-28");
  });

  it("recognizes an activation-only birthday offer and expires it at month end", () => {
    const sms = `יום הולדת שמח מ-Babka. מתנה תקף בחודש הקלנדרי של יום ההולדת. להסרה יש לשלוח 508 למספר 0529990043`;
    expect(isActivationOffer(sms)).toBe(true);
    expect(extractRelativeExpiration(sms, new Date("2026-09-01T07:00:00+03:00"))).toBe("2026-09-30");
  });
});

describe("messages with several coupons", () => {
  const twoCoupons = `הקוד למימוש ההטבה תו קנייה בשווי 100 ₪ לרשת חנויות גוד פארם הינו:
קוד: 9376-7601-9795-4478,
קוד אימות: 523,
תוקף: 10/31

קוד: 9376-7601-9798-4475,
קוד אימות: 310,
תוקף: 10/31`;

  it("reads every code block in order", () => {
    expect(extractAllVoucherCodes(twoCoupons)).toEqual(["9376-7601-9795-4478", "9376-7601-9798-4475"]);
    expect(extractAllVerificationCodes(twoCoupons)).toEqual(["523", "310"]);
    expect(extractAllCardExpiries(twoCoupons)).toEqual(["10/31", "10/31"]);
  });
});

describe("labels people actually paste", () => {
  it("does not read a full date as a card expiry", () => {
    expect(extractCardExpiry("תוקף: 10/12/2027")).toBeNull();
    expect(extractExpiration("תוקף: 10/12/2027")).toBe("2027-12-10");
  });

  it("reads a card expiry written with עד or הכרטיס", () => {
    expect(extractCardExpiry("תוקף עד 08/29")).toBe("08/29");
    expect(extractCardExpiry("תוקף הכרטיס: 08/29")).toBe("08/29");
  });

  it("reads the common expiry wordings", () => {
    expect(extractExpiration("תקף עד 31/12/2027")).toBe("2027-12-31");
    expect(extractExpiration("תוקף: עד 31/12/2027")).toBe("2027-12-31");
    expect(extractExpiration("בתוקף עד ליום 31/12/2027")).toBe("2027-12-31");
  });

  it("refuses a date that does not exist", () => {
    expect(extractExpiration("תוקף עד 31/02/2027")).toBeNull();
    expect(extractExpiration("תוקף עד 31/12/2027")).toBe("2027-12-31");
  });

  it("does not call a message with a real code an activation offer", () => {
    const sms = "שובר 9376-1104-0711-1925 במתנה. להסרה יש לשלוח 508 למספר 0529990043";
    expect(isActivationOffer(sms)).toBe(false);
  });

  it("reads a CVV written with its name in brackets", () => {
    expect(extractVerificationCode("קוד אימות (CVV): 123")).toBe("123");
  });
});
