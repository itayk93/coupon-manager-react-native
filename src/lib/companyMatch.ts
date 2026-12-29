// Snap a company name detected by the AI to an existing company name, mirroring
// the mechanism used in the original Flask app (extract_coupon_detail_sms) and the
// iOS app (OpenAIClient.matchCompanyName): exact → case-insensitive → fuzzy
// (trim whitespace + punctuation). Returns the canonical existing name when a
// match is found, otherwise null so the caller can keep the detected name as-is.
import { companyKey } from "./companyName";
import { foldHebrew, foldHebrewCompact } from "./hebrewFold";

// ASCII punctuation, Hebrew punctuation marks and the quote marks a phone puts in
// place of an apostrophe. The fold in hebrewFold strips the rest.
const PUNCTUATION = /[!-/:-@[-`{-~׀-׏]+/g;

function clean(value: string) {
  return foldHebrew(value.replace(PUNCTUATION, ""));
}

export function matchCompanyName(detectedName: string, companyNames: string[]): string | null {
  const detected = detectedName.trim();
  if (!detected) return null;

  // 1. Direct exact match.
  const exact = companyNames.find((name) => name === detected);
  if (exact) return exact;

  // 2. Case-insensitive match (WOLT / wolt / Wolt all map to the stored name).
  const lowered = detected.toLowerCase();
  const caseMatch = companyNames.find((name) => name.toLowerCase() === lowered);
  if (caseMatch) return caseMatch;

  // 3. Known cross-language identity. Example: "גוד פארם" in a Hebrew
  // voucher is the existing "GoodPharm" company, not a second company.
  const identityMatch = companyNames.find((name) => companyKey(name) === companyKey(detected));
  if (identityMatch) return identityMatch;

  // 4. Fuzzy match: ignore whitespace and punctuation differences.
  const cleanedDetected = clean(detected);
  const fuzzy = companyNames.find((name) => clean(name) === cleanedDetected);
  if (fuzzy) return fuzzy;

  // 4b. Same name, different spacing: "Super Pharm" is "SuperPharm".
  const compactDetected = foldHebrewCompact(detected);
  const compact = companyNames.find((name) => foldHebrewCompact(name) === compactDetected);
  if (compact) return compact;

  // 5. Substring match: DB name is a leading word of the detected name, or vice versa.
  // e.g. "Xtra Giftcard" → matches DB entry "Xtra"
  //      "BuyMe Gift"    → matches DB entry "BuyMe"
  const detectedWords = cleanedDetected.split(" ");
  const nameWords = (name: string) => clean(name).split(" ");
  // The stored name is a leading or trailing part of what was detected: "Xtra"
  // inside "Xtra Giftcard". The longest such name wins, because the list order
  // used to decide it and "Golf Kids Home" was filed under "Golf".
  const contained = companyNames.filter((name) => {
    const words = nameWords(name);
    const cleanedName = words.join(" ");
    if (words.every((w, i) => detectedWords[i] === w)) return true;
    return cleanedDetected.startsWith(cleanedName + " ") || cleanedDetected.endsWith(" " + cleanedName);
  });
  if (contained.length > 0) {
    return contained.reduce((best, name) => (clean(name).length > clean(best).length ? name : best));
  }

  // The other direction: what was detected is a part of a stored name. That is a
  // guess, so it only counts when exactly one stored name fits.
  const containers = companyNames.filter((name) => {
    const words = nameWords(name);
    return detectedWords.every((w, i) => words[i] === w);
  });
  return containers.length === 1 ? containers[0] : null;
}
