import { CATEGORIES, INCOME_CATEGORIES } from "./mock-data";
import type { Category } from "./storage";

export type UpiAppId =
  | "google_pay"
  | "phonepe"
  | "paytm"
  | "bhim"
  | "cred"
  | "amazon_pay"
  | "navi"
  | "super_money"
  | "mobikwik"
  | "jupiter"
  | "fi_money"
  | "slice"
  | "fampay";

export interface UpiAppMeta {
  id: UpiAppId;
  label: string;
  shortLabel: string;
  packageName: string;
  brandColor: string;
}

export const AMAZON_PACKAGE = "in.amazon.mShop.android.shopping";

export const UPI_APPS: UpiAppMeta[] = [
  { id: "google_pay", label: "Google Pay", shortLabel: "GPay", packageName: "com.google.android.apps.nbu.paisa.user", brandColor: "#4285F4" },
  { id: "phonepe", label: "PhonePe", shortLabel: "PhonePe", packageName: "com.phonepe.app", brandColor: "#5F259F" },
  { id: "paytm", label: "Paytm", shortLabel: "Paytm", packageName: "net.one97.paytm", brandColor: "#00BAF2" },
  { id: "bhim", label: "BHIM", shortLabel: "BHIM", packageName: "in.org.npci.upiapp", brandColor: "#008B8B" },
  { id: "cred", label: "CRED", shortLabel: "CRED", packageName: "com.dreamplug.androidapp", brandColor: "#111827" },
  { id: "amazon_pay", label: "Amazon Pay", shortLabel: "APay", packageName: AMAZON_PACKAGE, brandColor: "#FF9900" },
  { id: "navi", label: "Navi", shortLabel: "Navi", packageName: "com.naviapp", brandColor: "#00B386" },
  { id: "super_money", label: "Super.money", shortLabel: "Super", packageName: "money.super.payments", brandColor: "#0F172A" },
  { id: "mobikwik", label: "MobiKwik", shortLabel: "Mobi", packageName: "com.mobikwik_new", brandColor: "#0069D9" },
  { id: "jupiter", label: "Jupiter", shortLabel: "Jup", packageName: "money.jupiter", brandColor: "#F97316" },
  { id: "fi_money", label: "Fi Money", shortLabel: "Fi", packageName: "com.epifi.paisa", brandColor: "#00A896" },
  { id: "slice", label: "Slice", shortLabel: "Slice", packageName: "indwin.c3.shareapp", brandColor: "#EA580C" },
  { id: "fampay", label: "FamApp", shortLabel: "Fam", packageName: "com.fampay.in", brandColor: "#F59E0B" },
];

export const UPI_APP_BY_ID: Record<UpiAppId, UpiAppMeta> = UPI_APPS.reduce(
  (acc, app) => {
    acc[app.id] = app;
    return acc;
  },
  {} as Record<UpiAppId, UpiAppMeta>,
);

export const UPI_APP_BY_PACKAGE: Record<string, UpiAppMeta> = UPI_APPS.reduce(
  (acc, app) => {
    acc[app.packageName] = app;
    return acc;
  },
  {} as Record<string, UpiAppMeta>,
);

export interface ParsedUpiEvent {
  amount: number;
  type: "expense" | "income";
  merchant: string;
  partyType: "merchant" | "person";
  upiAppId: UpiAppId;
  upiAppLabel: string;
  upiPackage: string;
  timestamp: number;
  fingerprint: string;
}

const MAX_AMOUNT = 10_000_000;
const DEDUPE_BUCKET_MS = 120_000;

const OTP_SECURITY_REGEX =
  /\b(otp|one[\s-]?time[\s-]?pass(word|code)?|verification\s*code|passcode|mpin|upi\s*pin|cvv|pin\s*reset|login\s*alert|sign[\s-]?in|security\s*code|do\s*not\s*share)\b/i;

const NON_TRANSACTION_REGEX =
  /\b(failed|declined|unsuccessful|rejected|expired|cancelled|canceled|requested|requesting|collect\s*request|pay\s*request|cashback\s*offer|scratch\s*card|win\s*up\s*to|get\s*up\s*to|earn\s*cashback|win\s*cashback|offer|voucher|coupon|reminder|due\s*soon|autopay\s*setup|mandate\s*created|pending\s*approval)\b/i;

const AMAZON_SHIPPING_REGEX =
  /\b(shipped|delivered|out\s*for\s*delivery|arriving|dispatched|order\s*confirmed|package|tracking|expected\s*by)\b/i;

const AMAZON_PAYMENT_KEYWORD_REGEX =
  /\b(amazon\s*pay|upi|paid|debited|received|credited|refund|refunded)\b/i;

const BALANCE_CLAUSE_REGEX =
  /(?:avl\.?\s*bal(?:ance)?|available\s*bal(?:ance)?|a\/c\s*bal(?:ance)?|bal(?:ance)?\s*(?:is|:)).*$/i;

const AMOUNT_REGEX = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;

// Income MUST be tested before expense so P2P "Rahul paid you ₹500" classifies as income.
const INCOME_REGEX =
  /\b(paid\s+you|sent\s+you|transferred\s+you|received|credited|refund|refunded|cashback\s+credited|cashback\s+received|got\s+(?:₹|rs\.?|inr))\b/i;

const EXPENSE_REGEX =
  /\b(paid|sent|debited|spent|transferred|charged|bill\s+paid|recharge\s+successful|payment\s+of|you\s+paid|you\s+sent|money\s+sent|auto[\s-]?paid)\b/i;

const INCOME_PARTY_REGEXES = [
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+(?:paid|sent|transferred)\s+you\b/i,
  /\b(?:from|by)\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|to|for|at|ref|utr|upi|in|with|\.|,|!|-)|$)/i,
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+refunded\b/i,
];

const EXPENSE_PARTY_REGEXES = [
  /\b(?:to|at)\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|from|for|ref|utr|upi|in|with|is|was|successful|completed|\.|,|!|-)|$)/i,
  /\bfor\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|ref|utr|upi|\.|,|!)|$)/i,
];

const VPA_REGEX = /[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+/g;
const ACCOUNT_REGEX = /\b(?:a\/c|acct|account)\s*(?:no\.?|number)?\s*[:#-]?\s*[x*\d]+\b/gi;
const UTR_REF_REGEX = /\b(?:utr|ref(?:erence)?|txn\s*id|upi\s*ref)\s*[:#-]?\s*[a-z0-9]+\b/gi;
const LONG_DIGITS_REGEX = /\b\d{10,}\b/g;

const NON_MEANINGFUL_PARTY_REGEX =
  /^(?:you|your|account|bank|upi|google\s*pay|phonepe|paytm|bhim|cred|amazon\s*pay|money|payment|rs|inr|₹|successful|completed|wallet)$/i;

const MERCHANT_HINT_REGEX =
  /\b(pvt|ltd|llp|inc|corp|store|mart|supermarket|grocery|groceries|foods?|restaurant|cafe|coffee|bakery|kitchen|biryani|pizza|burger|hotel|resorts?|pharmacy|medical|chemist|hospital|clinic|diagnostics|labs?|services?|solutions?|technologies|tech|traders|enterprises|motors|fuels?|petrol|diesel|telecom|broadband|electricity|power|gas|water|airlines?|railways?|metro|cabs?|travels?|cinema|cinemas|movies?|theater|theatre|subscription|studios?|swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|dominos|kfc|mcdonalds|starbucks|chai\s*point|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance|tata|jio|airtel|vodafone|bsnl|bescom|netflix|spotify|hotstar|prime|bookmyshow|apollo|pharmeasy|1mg|medplus|cult\.?fit|cred|bill|recharge)\b/i;

export function sanitizePartyName(raw: string): string {
  return raw
    .replace(VPA_REGEX, " ")
    .replace(ACCOUNT_REGEX, " ")
    .replace(UTR_REF_REGEX, " ")
    .replace(LONG_DIGITS_REGEX, " ")
    .replace(/[^A-Za-z0-9 .&'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.,\-\s]+|[.,\-\s]+$/g, "")
    .slice(0, 48)
    .trim();
}

function isValidPartyName(candidate: string): boolean {
  if (!candidate || candidate.length < 2) return false;
  if (NON_MEANINGFUL_PARTY_REGEX.test(candidate)) return false;
  return !/^[\d\s]+$/.test(candidate);
}

function computeSimpleStableHash(input: string): string {
  // Deterministic 64-bit-ish hex hash for synchronous browser/Node deduplication
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

function extractCounterparty(
  scrubbed: string,
  title: string,
  bodyScrubbed: string,
  type: "expense" | "income",
): string {
  const titleClean = title.replace(BALANCE_CLAUSE_REGEX, "").trim();
  const patterns = type === "income" ? INCOME_PARTY_REGEXES : EXPENSE_PARTY_REGEXES;
  const sources = bodyScrubbed ? [bodyScrubbed, titleClean, scrubbed] : [scrubbed];

  for (const source of sources) {
    if (!source) continue;
    for (const pattern of patterns) {
      const m = pattern.exec(source);
      if (m && m[1]) {
        const candidate = sanitizePartyName(m[1]);
        if (isValidPartyName(candidate)) return candidate;
      }
    }
  }

  if (
    titleClean &&
    !AMOUNT_REGEX.test(titleClean) &&
    titleClean.length <= 40
  ) {
    const candidate = sanitizePartyName(titleClean);
    if (
      isValidPartyName(candidate) &&
      !/payment|money/i.test(candidate)
    ) {
      return candidate;
    }
  }

  return "";
}

function classifyPartyType(merchant: string, scrubbed: string): "merchant" | "person" {
  if (merchant === "UPI Transfer Received" || merchant === "UPI Payment") {
    return "person";
  }
  if (MERCHANT_HINT_REGEX.test(merchant)) {
    return "merchant";
  }
  const lower = scrubbed.toLowerCase();
  if (
    lower.includes("paid at ") ||
    lower.includes("bill paid") ||
    lower.includes("recharge successful") ||
    lower.includes("order ")
  ) {
    return "merchant";
  }
  return "person";
}

export function parseUpiNotificationText(input: {
  packageName?: string;
  appId?: UpiAppId;
  title?: string;
  text: string;
  timestamp?: number;
}): ParsedUpiEvent | null {
  const appMeta = input.packageName
    ? UPI_APP_BY_PACKAGE[input.packageName]
    : input.appId
      ? UPI_APP_BY_ID[input.appId]
      : undefined;

  if (!appMeta) return null;

  const safeTitle = (input.title || "").trim();
  const safeText = (input.text || "").trim();
  const combined = `${safeTitle} ${safeText}`.replace(/\s+/g, " ").trim();
  if (!combined) return null;

  if (OTP_SECURITY_REGEX.test(combined)) return null;
  if (NON_TRANSACTION_REGEX.test(combined)) return null;

  if (appMeta.packageName === AMAZON_PACKAGE) {
    if (AMAZON_SHIPPING_REGEX.test(combined)) return null;
    if (!AMAZON_PAYMENT_KEYWORD_REGEX.test(combined)) return null;
  }

  const scrubbed = combined
    .replace(BALANCE_CLAUSE_REGEX, "")
    .replace(VPA_REGEX, " ")
    .replace(ACCOUNT_REGEX, " ")
    .replace(UTR_REF_REGEX, " ")
    .replace(LONG_DIGITS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!scrubbed) return null;

  const amountMatch = AMOUNT_REGEX.exec(scrubbed);
  if (!amountMatch) return null;
  const amount = Math.round(Number.parseFloat(amountMatch[1].replace(/,/g, "")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) return null;

  let type: "expense" | "income" | null = null;
  if (INCOME_REGEX.test(scrubbed)) {
    type = "income";
  } else if (EXPENSE_REGEX.test(scrubbed)) {
    type = "expense";
  }
  if (!type) return null;

  const bodyScrubbed = safeText
    .replace(BALANCE_CLAUSE_REGEX, "")
    .replace(VPA_REGEX, " ")
    .replace(ACCOUNT_REGEX, " ")
    .replace(UTR_REF_REGEX, " ")
    .replace(LONG_DIGITS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  const merchant =
    extractCounterparty(scrubbed, safeTitle, bodyScrubbed, type) ||
    (type === "income" ? "UPI Transfer Received" : "UPI Payment");

  const partyType = classifyPartyType(merchant, scrubbed);
  const timestamp = input.timestamp && input.timestamp > 0 ? input.timestamp : Date.now();
  const bucket = Math.floor(timestamp / DEDUPE_BUCKET_MS);
  const fingerprint = computeSimpleStableHash(
    `${appMeta.packageName}|${type}|${amount.toFixed(2)}|${merchant.toLowerCase()}|${bucket}`,
  );

  return {
    amount,
    type,
    merchant,
    partyType,
    upiAppId: appMeta.id,
    upiAppLabel: appMeta.label,
    upiPackage: appMeta.packageName,
    timestamp,
    fingerprint,
  };
}

const EXPENSE_CATEGORY_RULES: Array<{ categoryId: string; regex: RegExp }> = [
  {
    categoryId: "food",
    regex: /\b(swiggy|zomato|eatsure|blinkit|zepto|instamart|bigbasket|dmart|grocery|groceries|supermarket|restaurant|cafe|coffee|chai|tea|starbucks|dominos|pizza|burger|kfc|mcdonalds|biryani|bakery|food|foods|dining|hotel|mess|canteen|juice|sweet)\b/i,
  },
  {
    categoryId: "transport",
    regex: /\b(uber|ola|rapido|namma\s*yatri|irctc|railway|train|metro|redbus|bus|makemytrip|goibibo|indigo|air\s*india|vistara|flight|airline|petrol|diesel|fuel|hpcl|bpcl|iocl|shell|fastag|toll|parking|cab|auto|travel|travels|motors)\b/i,
  },
  {
    categoryId: "shopping",
    regex: /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance\s*digital|tata\s*cliq|decathlon|ikea|lenskart|westside|zudio|pantaloons|store|mart|mall|retail|shop|shopping|apparel|fashion|electronics)\b/i,
  },
  {
    categoryId: "bills",
    regex: /\b(jio|airtel|vodafone|vi\s*prepaid|bsnl|act\s*fibernet|broadband|wifi|internet|electricity|bescom|msedcl|tata\s*power|adani\s*electricity|gas|indane|hp\s*gas|water|rent|maintenance|insurance|lic|cred|credit\s*card|bill|bills|recharge|postpaid|prepaid|dth|telecom|utility|utilities|tax)\b/i,
  },
  {
    categoryId: "entertainment",
    regex: /\b(netflix|spotify|hotstar|disney|prime\s*video|youtube|sonyliv|zee5|bookmyshow|pvr|inox|cinema|cinemas|movie|movies|theatre|theater|gaming|steam|playstation|xbox|concert|event|club|pub|bar)\b/i,
  },
  {
    categoryId: "health",
    regex: /\b(apollo|pharmeasy|1mg|netmeds|medplus|pharmacy|medical|chemist|medicine|hospital|clinic|doctor|diagnostic|diagnostics|lab|labs|dental|optical|health|fitness|gym|cult\.?fit|yoga|wellness)\b/i,
  },
];

export function suggestCategoryForUpi(
  merchant: string,
  type: "expense" | "income",
  partyType: "merchant" | "person",
  customCategories: Category[] = CATEGORIES,
): { category: string; icon: string; color: string } {
  const lower = (merchant || "").toLowerCase();

  if (type === "income") {
    if (partyType === "person") {
      const peer = INCOME_CATEGORIES.find((c) => c.id === "peer-transfer")!;
      return { category: peer.name, icon: peer.icon, color: peer.color };
    }
    if (/\b(salary|payroll|stipend)\b/i.test(lower)) {
      const sal = INCOME_CATEGORIES.find((c) => c.id === "salary")!;
      return { category: sal.name, icon: sal.icon, color: sal.color };
    }
    if (/\b(dividend|interest|mutual\s*fund|zerodha|groww|upstox)\b/i.test(lower)) {
      const inv = INCOME_CATEGORIES.find((c) => c.id === "investment")!;
      return { category: inv.name, icon: inv.icon, color: inv.color };
    }
    if (/\b(bonus|incentive|reward)\b/i.test(lower)) {
      const bonus = INCOME_CATEGORIES.find((c) => c.id === "bonus")!;
      return { category: bonus.name, icon: bonus.icon, color: bonus.color };
    }
    const other = INCOME_CATEGORIES.find((c) => c.id === "other-income")!;
    return { category: other.name, icon: other.icon, color: other.color };
  }

  // Expense: match user-defined custom category names first if merchant includes the name
  const defaultIds = new Set(CATEGORIES.map((c) => c.id));
  for (const cat of customCategories) {
    if (defaultIds.has(cat.id)) continue;
    const catName = cat.name.trim().toLowerCase();
    if (catName.length >= 3 && lower.includes(catName)) {
      return { category: cat.name, icon: cat.icon, color: cat.color };
    }
  }

  // Peer-to-peer transfer expense
  if (partyType === "person") {
    const p2p =
      customCategories.find((c) => c.id === "transfers") ||
      CATEGORIES.find((c) => c.id === "transfers")!;
    return { category: p2p.name, icon: p2p.icon, color: p2p.color };
  }

  // Merchant keyword rules
  for (const rule of EXPENSE_CATEGORY_RULES) {
    if (rule.regex.test(lower)) {
      const matched =
        customCategories.find((c) => c.id === rule.categoryId) ||
        CATEGORIES.find((c) => c.id === rule.categoryId);
      if (matched) {
        return { category: matched.name, icon: matched.icon, color: matched.color };
      }
    }
  }

  const fallback =
    customCategories.find((c) => c.id === "shopping") ||
    CATEGORIES.find((c) => c.id === "shopping")!;
  return { category: fallback.name, icon: fallback.icon, color: fallback.color };
}
