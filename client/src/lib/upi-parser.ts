import { CATEGORIES, INCOME_CATEGORIES } from "./mock-data";
import { isVerifiedPaymentEmailHeader } from "../../../shared/email-mime";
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

export type AlertSourceKind = "upi_app" | "bank_app" | "bank_email";
export type AlertSourceId = UpiAppId | "bank_app" | "bank_email";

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

export const BANK_APP_NAMES: string[] = [
  "HDFC Bank",
  "ICICI Bank",
  "SBI",
  "Axis Bank",
  "Kotak Bank",
  "IDFC FIRST Bank",
  "IndusInd Bank",
  "Canara Bank",
  "Bank of Baroda",
  "PNB",
  "Federal Bank",
  "YES Bank",
  "AU Bank",
  "RBL Bank",
];

export const EMAIL_ALERT_APP_NAMES: string[] = [
  "Gmail",
  "Outlook",
  "Samsung Email",
  "Yahoo Mail",
];

const BANK_APP_BY_PACKAGE: Record<string, string> = {
  "com.hdfcbank.android.now": "HDFC Bank",
  "com.snapwork.hdfc": "HDFC Bank",
  "com.enstage.wibmo.hdfc": "HDFC PayZapp",
  "com.csam.icici.bank.imobile": "ICICI Bank",
  "com.sbi.lotusintouch": "SBI",
  "com.sbi.SBIFreedomPlus": "SBI",
  "com.sbi.upi": "BHIM SBI Pay",
  "com.axis.mobile": "Axis Bank",
  "com.upi.axispay": "Axis Pay",
  "com.kotak.bank.mobile": "Kotak Bank",
  "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge": "Kotak 811",
  "com.msf.kbank.mobile": "Kotak Bank",
  "com.idfcfirstbank.optimus": "IDFC FIRST Bank",
  "com.indusind.indie": "IndusInd Bank",
  "com.canarabank.mobility": "Canara Bank",
  "com.bankofbaroda.bobworlddmb": "Bank of Baroda",
  "com.bankofbaroda.mconnect": "Bank of Baroda",
  "com.Version1": "PNB",
  "com.fedmobile": "Federal Bank",
  "in.irisbyyes.app": "YES Bank",
  "com.ausmallfinancebank.amb": "AU Bank",
  "com.rblbank.mobank": "RBL Bank",
};

const EMAIL_APP_PACKAGES = new Set([
  "com.google.android.gm",
  "com.microsoft.office.outlook",
  "com.samsung.android.email.provider",
  "com.yahoo.mobile.client.android.mail",
]);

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
  upiAppId: AlertSourceId;
  upiAppLabel: string;
  upiPackage: string;
  sourceKind: AlertSourceKind;
  timestamp: number;
  fingerprint: string;
  crossSourceKey: string;
}

const MAX_AMOUNT = 10_000_000;
const DEDUPE_BUCKET_MS = 120_000;

const OTP_SECURITY_REGEX =
  /\b(otp|one[\s-]?time[\s-]?pass(word|code)?|verification\s*code|passcode|mpin|upi\s*pin|cvv|pin\s*reset|login\s*alert|sign[\s-]?in|security\s*code|do\s*not\s*share)\b/i;

const HARD_REJECT_REGEX =
  /\b(failed|declined|unsuccessful|rejected|expired|cancelled|canceled|requested|requesting|collect\s*request|pay\s*request|autopay\s*setup|mandate\s*created|pending\s*approval|will\s+be\s+(?:auto[\s-]?)?debited|statement\s*(?:is\s*)?ready|e-?statement|monthly\s*statement|bill\s*(?:is\s*)?generated|minimum\s*due|total\s*due|payment\s*due|due\s*date|credit\s*limit|pre-?approved|loan\s*offer|apply\s*now|kyc\s*(?:update|pending|reminder)|emi\s*reminder|due\s*soon)\b/i;

const PROMO_REGEX =
  /\b(cashback\s*offer|scratch\s*card|win\s*up\s*to|get\s*up\s*to|earn\s*cashback|win\s*cashback|offers?|voucher|coupon|reminder)\b/i;

const CONFIRMED_TXN_LEAD_REGEX =
  /(?:\b(?:you\s+(?:paid|sent|transferred)|(?:paid|sent|transferred)\s+(?:₹|rs\.?|inr)|has\s+been\s+(?:debited|credited)|is\s+(?:debited|credited)|debited\s+(?:from|by|for|with)|credited\s+(?:to|by|with)|payment\s+(?:successful|completed|done|received)|money\s+(?:sent|received|transfer))\b|(?:₹|rs\.?|inr)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+(?:paid|sent|debited|credited|received|transferred)\b)/i;

const EMAIL_FOOTER_REGEX =
  /(?:if\s+you\s+(?:have\s+not|did\s+not)\s+(?:authori[sz]e|perform|initiate|make)\b|this\s+is\s+(?:an?\s+)?(?:auto[\s-]?generated|system[\s-]?generated)\s+(?:e-?mail|alert|message)\b|please\s+do\s+not\s+reply\b|click\s+here\s+to\s+unsubscribe\b|\bto\s+unsubscribe\b|\bwarm\s+regards\b|\bbest\s+regards\b|\bdisclaimer\s*:).*$/i;

const VERIFIED_BANK_ALERT_REGEX =
  /(?:\.bank\.in\b|hdfc\s*bank|hdfcbank|hdfc\.bank\.in|instaalerts?|icici\s*bank|icicibank|state\s*bank\s*of\s*india|\bsbi\b|sbi\.co\.in|axis\s*bank|axisbank|kotak(?:\s*mahindra)?\s*bank|kotak\s*811|kotak\.com|idfc\s*first|idfcfirstbank|indusind|canara\s*bank|canarabank|bank\s*of\s*baroda|bob\s*world|bankofbaroda|punjab\s*national\s*bank|\bpnb\b|pnbindia|federal\s*bank|federalbank|yes\s*bank|yesbank|au\s*(?:small\s*finance\s*)?bank|aubank|rbl\s*bank|rblbank|union\s*bank|indian\s*bank|bank\s*of\s*india|central\s*bank|uco\s*bank|indian\s*overseas|\biob\b|south\s*indian\s*bank|karur\s*vysya|karnataka\s*bank|city\s*union\s*bank|bandhan\s*bank|standard\s*chartered|hsbc|dbs\s*bank|airtel\s*payments\s*bank|paytm\s*payments\s*bank|india\s*post\s*payments\s*bank|sbi\s*card|onecard|american\s*express|amex|google\s*pay|\bgpay\b|googlepay-noreply|payments-noreply@google\.com|phonepe\.com|\bphonepe\b|paytm\.com|\bpaytm\b|amazon\s*pay|amazonpay\.in|cred\.club|\bcred\b|npci\.org\.in|\bbhim\b|jupiter\.money|epifi\.com|fi\s*money|sliceit\.com|mobikwik\.com|navi\.com)/i;

const BANK_TXN_CONTEXT_REGEX =
  /(?:\b(?:a\/c|acct|account|vpa|upi\s*(?:ref|txn|transaction|id|payment|transfer)|transaction\s*id|info\s*:|instaalert|transaction\s*alert|trf\s+to|you\s+paid|you\s+sent|paid\s+you|sent\s+you|money\s+sent|money\s+transfer|payment\s+receipt|payment\s+successful|payment\s+completed|imps|neft|rtgs)\b|upi\/|ending\s*(?:with|in)?\s*[x*\d]+|debited\s*(?:from|by|for|with)|credited\s*(?:to|with|by)|card\s*(?:ending|xx|\*\*|no))/i;

const AMAZON_SHIPPING_REGEX =
  /\b(shipped|delivered|out\s*for\s*delivery|arriving|dispatched|order\s*confirmed|package|tracking|expected\s*by)\b/i;

const AMAZON_PAYMENT_KEYWORD_REGEX =
  /\b(amazon\s*pay|upi|paid|debited|received|credited|refund|refunded)\b/i;

const BALANCE_CLAUSE_REGEX =
  /(?:avl\.?\s*bal(?:ance)?|available\s*bal(?:ance)?|a\/c\s*bal(?:ance)?|bal(?:ance)?\s*(?:is|:)).*$/i;

const AMOUNT_REGEX = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
const AMOUNT_SUFFIX_REGEX = /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|rs\.?|inr)\b/i;

// Income MUST be tested before expense so P2P "Rahul paid you ₹500" classifies as income.
const INCOME_REGEX =
  /\b(paid\s+you|sent\s+you|transferred\s+you|received|credited|credit\s+of|money\s+received|payment\s+received|successfully\s+received|added\s+to\s+your|refund|refunded|cashback\s+credited|cashback\s+received|got\s+(?:₹|rs\.?|inr))\b/i;

const EXPENSE_REGEX =
  /\b(paid|sent|debited|debit\s+of|deducted|withdrawn|spent|transferred|charged|bill\s+paid|recharge\s+successful|money\s+transfer|transfer\s+(?:of|to)|payment\s+(?:of|successful|completed|done|sent|made|to)|upi\s+payment|you\s+paid|you\s+sent|you\s+transferred|money\s+sent|sent\s+money|paid\s+successfully|successfully\s+(?:paid|sent|transferred)|auto[\s-]?paid|trf\s+to)\b/i;

// UPI slash info pattern (e.g. "Info: UPI/P2M/700123456789/SWIGGY" or "Info: UPI/ZOMATO.")
const UPI_SLASH_INFO_REGEX =
  /\b(?:info\s*[:-]?\s*)?upi\/(?:(?:p2m|p2p|p2a|dr|cr|[\d\s]+)\/)*([A-Za-z][A-Za-z0-9 .&'-]{1,48}?)(?:\s+(?:on|via|using|through|ref|utr|upi|avl|bal)\b|[.;,/!]|$)/i;

const INCOME_PARTY_REGEXES = [
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+(?:paid|sent|transferred)\s+you\b/i,
  /\b(?:from|by)\s*:?\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|to|for|at|ref|utr|upi|in|with|transaction|txn)\b|[.,!;:\-]|$)/i,
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+refunded\b/i,
];

const EXPENSE_PARTY_REGEXES = [
  /\b(?:to|at)\s*:?\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|from|for|ref|utr|upi|in|with|is|was|successful|completed|done|transaction|txn)\b|[.,!;:\-]|$)/i,
  /\b(?:paid|sent|transferred)\s+([A-Za-z][A-Za-z0-9 .&'-]{1,48}?)\s+(?:₹|rs\.?|inr)\b/i,
  /\bfor\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|ref|utr|upi|transaction|txn)\b|[.,!;:]|$)/i,
];

const VPA_REGEX = /\b(?:vpa\s+)?[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+/gi;
const ACCOUNT_REGEX = /\b(?:a\/c|acct|account)\s*(?:no\.?|number)?\s*[:#-]?\s*[x*\d]+\b/gi;
const MASKED_ACCT_REGEX = /(?:\*{2,}|(?:\bxx+))\d{2,6}\b/gi;
const UTR_REF_REGEX = /\b(?:utr|ref(?:erence)?(?:\s*no\.?)?|txn\s*id|upi\s*ref)\s*[:#-]?\s*[a-z0-9]+\b/gi;
const LONG_DIGITS_REGEX = /\b\d{10,}\b/g;

const NON_MEANINGFUL_PARTY_REGEX =
  /^(?:you|your|your\s+account|your\s+a\s+c|account|bank|upi|vpa|google\s*pay|phonepe|paytm|bhim|cred|amazon\s*pay|money|payment|rs|inr|₹|successful|successfully|completed|done|transfer|upi\s+payment|bank\s+transfer|money\s+transfer|merchant|wallet|hdfc\s*bank|icici\s*bank|sbi|axis\s*bank|kotak\s*bank|gmail|outlook|mail|alert|instaalerts|customer|dear\s+customer)$/i;

const MERCHANT_HINT_REGEX =
  /\b(pvt|ltd|llp|inc|corp|store|mart|supermarket|grocery|groceries|foods?|restaurant|cafe|coffee|chai|tea|bakery|kitchen|biryani|pizza|burger|hotel|resorts?|pharmacy|medical|chemist|hospital|clinic|diagnostics|labs?|services?|solutions?|technologies|tech|traders|enterprises|motors|fuels?|petrol|diesel|telecom|broadband|electricity|power|gas|water|airlines?|railways?|metro|cabs?|travels?|cinema|cinemas|movies?|theater|theatre|subscription|studios?|swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|dominos|kfc|mcdonalds|starbucks|chai\s*point|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance|tata|jio|airtel|vodafone|bsnl|bescom|netflix|spotify|hotstar|prime|bookmyshow|apollo|pharmeasy|1mg|medplus|cult\.?fit|cred|bill|recharge)\b/i;

const BANK_NAME_RULES: Array<[RegExp, string]> = [
  [/hdfc|instaalert/i, "HDFC Bank"],
  [/icici/i, "ICICI Bank"],
  [/state\s*bank\s*of\s*india|\bsbi\s*card/i, "SBI Card"],
  [/state\s*bank|\bsbi\b/i, "SBI"],
  [/axis\s*bank|axisbank/i, "Axis Bank"],
  [/kotak/i, "Kotak Bank"],
  [/idfc/i, "IDFC FIRST Bank"],
  [/indusind/i, "IndusInd Bank"],
  [/canara/i, "Canara Bank"],
  [/baroda|bob\s*world/i, "Bank of Baroda"],
  [/punjab\s*national|\bpnb\b/i, "PNB"],
  [/federal\s*bank|federalbank/i, "Federal Bank"],
  [/yes\s*bank|yesbank/i, "YES Bank"],
  [/au\s*(?:small\s*finance\s*)?bank|aubank/i, "AU Bank"],
  [/rbl\s*bank|rblbank/i, "RBL Bank"],
  [/union\s*bank/i, "Union Bank"],
  [/indian\s*bank/i, "Indian Bank"],
  [/bank\s*of\s*india/i, "Bank of India"],
  [/bandhan/i, "Bandhan Bank"],
  [/standard\s*chartered/i, "Standard Chartered"],
  [/hsbc/i, "HSBC"],
  [/dbs\s*bank/i, "DBS Bank"],
  [/onecard/i, "OneCard"],
  [/american\s*express|amex/i, "Amex"],
  [/google\s*pay|\bgpay\b|googlepay|payments-noreply@google\.com/i, "Google Pay"],
  [/phonepe/i, "PhonePe"],
  [/paytm\s*payments\s*bank/i, "Paytm Payments Bank"],
  [/paytm/i, "Paytm"],
  [/amazon\s*pay|amazonpay/i, "Amazon Pay"],
  [/cred\.club|\bcred\b/i, "CRED"],
  [/npci\.org\.in|\bbhim\b/i, "BHIM"],
  [/jupiter\.money|\bjupiter\b/i, "Jupiter"],
  [/epifi\.com|fi\s*money/i, "Fi Money"],
  [/sliceit\.com|\bslice\b/i, "Slice"],
  [/mobikwik/i, "MobiKwik"],
  [/navi\.com|\bnavi\b/i, "Navi"],
];

function detectBankName(title: string, scrubbedCombined: string): string | null {
  if (title) {
    for (const [regex, name] of BANK_NAME_RULES) {
      if (regex.test(title)) return name;
    }
  }
  for (const [regex, name] of BANK_NAME_RULES) {
    if (regex.test(scrubbedCombined)) return name;
  }
  return null;
}

function redactInlinePii(raw: string): string {
  return raw
    .replace(VPA_REGEX, " ")
    .replace(ACCOUNT_REGEX, " ")
    .replace(MASKED_ACCT_REGEX, " ")
    .replace(UTR_REF_REGEX, " ")
    .replace(LONG_DIGITS_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizePartyName(raw: string): string {
  return redactInlinePii(raw)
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
  sourceKind: AlertSourceKind,
): string {
  const titleClean = title.replace(BALANCE_CLAUSE_REGEX, "").trim();
  const sources = bodyScrubbed ? [bodyScrubbed, titleClean, scrubbed] : [scrubbed];

  // Check UPI slash info first (e.g. "Info: UPI/P2M/700123456789/SWIGGY" or "Info: UPI/ZOMATO.")
  for (const source of sources) {
    if (!source) continue;
    const slashMatch = UPI_SLASH_INFO_REGEX.exec(source);
    if (slashMatch && slashMatch[1]) {
      const candidate = sanitizePartyName(slashMatch[1]);
      if (isValidPartyName(candidate)) return candidate;
    }
  }

  const patterns = type === "income" ? INCOME_PARTY_REGEXES : EXPENSE_PARTY_REGEXES;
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

  // Skip raw title fallback for bank apps & email clients so "HDFC Bank InstaAlerts" / "Gmail"
  // is never misclassified as a merchant name.
  if (
    sourceKind === "upi_app" &&
    titleClean &&
    !AMOUNT_REGEX.test(titleClean) &&
    titleClean.length <= 40
  ) {
    const candidate = sanitizePartyName(titleClean);
    if (isValidPartyName(candidate) && !/payment|money/i.test(candidate)) {
      return candidate;
    }
  }

  return "";
}

function classifyPartyType(merchant: string, scrubbed: string): "merchant" | "person" {
  if (
    merchant === "UPI Transfer Received" ||
    merchant === "UPI Payment" ||
    merchant === "Bank Transfer Received" ||
    merchant === "Bank Payment"
  ) {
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
    lower.includes("order ") ||
    lower.includes("upi/p2m")
  ) {
    return "merchant";
  }
  return "person";
}

interface ResolvedSourceMeta {
  id: AlertSourceId;
  label: string;
  packageName: string;
  sourceKind: AlertSourceKind;
}

function resolveSourceMeta(input: {
  packageName?: string;
  appId?: AlertSourceId;
}): ResolvedSourceMeta | null {
  if (input.packageName) {
    const upi = UPI_APP_BY_PACKAGE[input.packageName];
    if (upi) {
      return {
        id: upi.id,
        label: upi.label,
        packageName: upi.packageName,
        sourceKind: "upi_app",
      };
    }
    const bankLabel = BANK_APP_BY_PACKAGE[input.packageName];
    if (bankLabel) {
      return {
        id: "bank_app",
        label: bankLabel,
        packageName: input.packageName,
        sourceKind: "bank_app",
      };
    }
    if (EMAIL_APP_PACKAGES.has(input.packageName)) {
      return {
        id: "bank_email",
        label: "Bank Email",
        packageName: input.packageName,
        sourceKind: "bank_email",
      };
    }
    return null;
  }

  if (input.appId === "bank_email") {
    return {
      id: "bank_email",
      label: "Bank Email",
      packageName: "com.google.android.gm",
      sourceKind: "bank_email",
    };
  }
  if (input.appId === "bank_app") {
    return {
      id: "bank_app",
      label: "Bank App",
      packageName: "com.hdfcbank.android.now",
      sourceKind: "bank_app",
    };
  }
  if (input.appId) {
    const upi = UPI_APP_BY_ID[input.appId];
    if (upi) {
      return {
        id: upi.id,
        label: upi.label,
        packageName: upi.packageName,
        sourceKind: "upi_app",
      };
    }
  }
  return null;
}

export function normalizeWhitespace(raw: string): string {
  return (raw || "")
    .replace(/[\u00A0\u2007\u202F\u2009]+/g, " ")
    .replace(/[\u200B\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseUpiNotificationText(input: {
  packageName?: string;
  appId?: AlertSourceId;
  title?: string;
  text: string;
  timestamp?: number;
}): ParsedUpiEvent | null {
  const sourceMeta = resolveSourceMeta(input);
  if (!sourceMeta) return null;

  const safeTitle = normalizeWhitespace(input.title || "");
  const safeText = normalizeWhitespace(input.text || "");
  const combined = normalizeWhitespace(`${safeTitle} ${safeText}`);
  if (!combined) return null;

  // Hard security/OTP check on FULL text first so OTPs are never missed
  if (OTP_SECURITY_REGEX.test(combined)) return null;

  // Strip standard bank email disclaimers/footers before non-transaction checks
  let effectiveText = safeText;
  let effectiveCombined = combined;
  if (sourceMeta.sourceKind === "bank_email") {
    const strippedBody = safeText.replace(EMAIL_FOOTER_REGEX, "").trim();
    if (strippedBody.length >= 20) effectiveText = strippedBody;
    const strippedCombined = combined.replace(EMAIL_FOOTER_REGEX, "").trim();
    if (strippedCombined.length >= 20) effectiveCombined = strippedCombined;
  }

  if (HARD_REJECT_REGEX.test(effectiveCombined)) return null;
  const promoMatch = PROMO_REGEX.exec(effectiveCombined);
  if (promoMatch) {
    const hasConfirmedLead = CONFIRMED_TXN_LEAD_REGEX.test(effectiveCombined);
    if (!hasConfirmedLead || promoMatch.index < 35) return null;
  }

  let resolvedLabel = sourceMeta.label;
  if (sourceMeta.sourceKind === "bank_email") {
    if (!VERIFIED_BANK_ALERT_REGEX.test(effectiveCombined)) return null;
    if (!BANK_TXN_CONTEXT_REGEX.test(effectiveCombined)) return null;
    const detectedBank = detectBankName(safeTitle, redactInlinePii(effectiveCombined));
    resolvedLabel = detectedBank ? `${detectedBank} Email` : "Bank Email";
  } else if (sourceMeta.sourceKind === "bank_app" && resolvedLabel === "Bank App") {
    const detectedBank = detectBankName(safeTitle, redactInlinePii(effectiveCombined));
    if (detectedBank) resolvedLabel = detectedBank;
  }

  if (sourceMeta.packageName === AMAZON_PACKAGE) {
    if (AMAZON_SHIPPING_REGEX.test(effectiveCombined)) return null;
    if (!AMAZON_PAYMENT_KEYWORD_REGEX.test(effectiveCombined)) return null;
  }

  const scrubbed = redactInlinePii(effectiveCombined.replace(BALANCE_CLAUSE_REGEX, ""));
  if (!scrubbed) return null;

  const amountMatch = AMOUNT_REGEX.exec(scrubbed) || AMOUNT_SUFFIX_REGEX.exec(scrubbed);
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

  const bodyScrubbed = redactInlinePii(effectiveText.replace(BALANCE_CLAUSE_REGEX, ""));
  let merchant = extractCounterparty(scrubbed, safeTitle, bodyScrubbed, type, sourceMeta.sourceKind);
  if (!merchant) {
    if (sourceMeta.sourceKind !== "upi_app" && !effectiveCombined.toLowerCase().includes("upi")) {
      merchant = type === "income" ? "Bank Transfer Received" : "Bank Payment";
    } else {
      merchant = type === "income" ? "UPI Transfer Received" : "UPI Payment";
    }
  }

  const partyType = classifyPartyType(merchant, scrubbed);
  const timestamp = input.timestamp && input.timestamp > 0 ? input.timestamp : Date.now();
  const bucket = Math.floor(timestamp / DEDUPE_BUCKET_MS);
  const fingerprint = computeSimpleStableHash(
    `${sourceMeta.packageName}|${type}|${amount.toFixed(2)}|${merchant.toLowerCase()}|${bucket}`,
  );
  const crossSourceKey = `${type}|${amount.toFixed(2)}`;

  return {
    amount,
    type,
    merchant,
    partyType,
    upiAppId: sourceMeta.id,
    upiAppLabel: resolvedLabel,
    upiPackage: sourceMeta.packageName,
    sourceKind: sourceMeta.sourceKind,
    timestamp,
    fingerprint,
    crossSourceKey,
  };
}

/**
 * Parses a fetched email alert after strictly verifying the sender header belongs to a
 * verified Indian bank or official UPI app (blocking all consumer webmail senders).
 */
export function parseEmailAlertText(input: {
  from: string;
  subject: string;
  body: string;
  timestamp?: number;
}): ParsedUpiEvent | null {
  if (!isVerifiedPaymentEmailHeader(input.from, input.subject)) {
    return null;
  }
  const safeTitle = `${(input.subject || "").trim()} ${(input.from || "").trim()}`.trim();
  return parseUpiNotificationText({
    packageName: "com.google.android.gm",
    title: safeTitle,
    text: input.body || "",
    timestamp: input.timestamp,
  });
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
