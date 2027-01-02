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

export type AlertSourceKind = "upi_app" | "bank_app" | "bank_email" | "bank_sms_alert";
export type AlertSourceId = UpiAppId | "bank_app" | "bank_email" | "bank_sms_alert";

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

export const SMS_APP_NAMES: string[] = [
  "Google Messages",
  "Samsung Messages",
  "Messages",
  "OnePlus Messages",
  "Xiaomi Messages",
  "OPPO Messages",
  "ColorOS Messages",
  "Vivo Messages",
];

const SMS_APP_PACKAGES = new Set([
  "com.google.android.apps.messaging",
  "com.samsung.android.messaging",
  "com.android.mms",
  "com.oneplus.mms",
  "com.miui.mms",
  "com.oplus.mms",
  "com.coloros.mms",
  "com.vivo.message",
]);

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

export interface UpiParseDiagnosis {
  parsed: ParsedUpiEvent | null;
  reason: string;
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
  /(?:\b(?:you\s+(?:paid|sent|transferred)|(?:paid|sent|transferred)\s+(?:₹|rs\.?|inr\.?)|has\s+been\s+(?:debited|credited)|is\s+(?:debited|credited)|debited\s+(?:from|by|for|with|to|on|at|₹|rs\.?|inr\.?)|credited\s+(?:to|by|with|from|on|at|₹|rs\.?|inr\.?)|payment\s+(?:successful|completed|done|received)|money\s+(?:sent|received|transfer))\b|(?:₹|rs\.?|inr\.?)\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s+(?:paid|sent|debited|credited|received|transferred)\b)/i;

const EMAIL_FOOTER_REGEX =
  /(?:if\s+you\s+(?:have\s+not|haven't|did\s+not|didn't)\s+(?:authori[sz]e|perform|initiate|make|request|recogni[sz]e)\w*\b|if\s+this\s+(?:transaction|txn|payment)\s+(?:was|is)\s+not\b|if\s+not\s+(?:done\s+by\s+)?(?:u|you)\b|call\s+[+\d\s\-]{6,}\s+if\s+not\b|not\s+(?:done\s+by\s+)?you\?\s*call\b|in\s+case\s+(?:of\s+(?:a\s+)?failed|you\s+(?:have|did)\s+not)\b|never\s+ask(?:\s+you)?\s+for\b|\bimportant\s+security\s+(?:tip|notice|advisory)\b|\bbeware\s+of\s+(?:fraud|phishing)\b|\bsafe\s+banking\s+tips?\b|sms\s+block\b|this\s+is\s+(?:an?\s+)?(?:auto[\s-]?generated|system[\s-]?generated)\s+(?:e-?mail|alert|message)\b|please\s+do\s+not\s+reply\b|click\s+here\s+to\s+unsubscribe\b|\bto\s+unsubscribe\b|\bwarm\s+regards\b|\bbest\s+regards\b|\bregards\s*,|\bsincerely\s*,|\bthank\s+you\s+for\s+banking\s+with\b|\bteam\s+[a-z][a-z\s]{1,30}\bbank\b|\bdisclaimer\s*:).*$/i;

// Trailing bank security boilerplate stripped ONLY when a confirmed debit/credit lead precedes it
// and no OTP/security keyword appears before it.
const SECURITY_DISCLAIMER_TAIL_REGEX =
  /(?:please\s+)?(?:never|do\s+not)\s+share\s+(?:your\s+|any\s+)?(?:otp|mpin|upi\s*pin|pin|cvv|password|passcode|card\s*details|bank\s*details|account\s*details)\b.*$/i;

const PHONE_NUMBER_SENDER_REGEX = /^\+?\d[\d\s\-()]{6,}$/;
const DLT_PROMO_SENDER_REGEX = /^[A-Z0-9]{2}-[A-Z0-9]{4,10}-P$/i;
const DLT_TRANSACTIONAL_HEADER_REGEX = /^[A-Z0-9]{2}-[A-Z0-9]{3,10}(?:-[STG])?$/i;
const VERIFIED_BANK_SMS_SENDER_REGEX =
  /(?:^|\b)(?:[A-Z0-9]{2}-)?(?:HDFCBK|HDFCBN|HDFCCC|ICICIB|ICICIC|SBIINB|SBIUPI|SBIPSG|CBSSBI|ATMSBI|SBICRD|SBIBNK|SBIYNO|AXISBK|AXISBN|KOTAKB|KMBANK|IDFCFB|IDFCBK|IDFCBN|IDFC|INDUSB|CANBNK|BOBTXN|BOBSMS|BOBCRD|BOBBNK|PNBSMS|PNBBNK|PNBUPI|FEDBNK|YESBNK|YESCRD|AUBANK|AUBNK|RBLBNK|RBLCRD|UNIONB|UBIN|INDBNK|INDNBK|BOIIND|BKOFIN|CENTBK|UCOBNK|IOBCHN|SIBSMS|SIBBNK|KVBANK|KVBSMS|KTKBNK|KBLBNK|CUBANK|CUBSMS|BANDHN|BNDHNB|SCBANK|SCBIND|HSBCIN|HSBCBK|DBSBNK|DIGIBK|AIRBNK|APBANK|PAYTMB|PYTMBK|IPPBMS|MAHABK|BOMBNK|JIOBNK|DCBBK|TMBBNK|CSBBNK|JKBNK|PSBBNK|EQUITB|UJJIVN|ONECARD|AMEXIN|GPAY|PHONPE|PYTM|BHIM|CRED|JUPITR|FIMONY|SLICE|MOBIKW)(?:-[STG])?(?:\b|$)/i;

const VERIFIED_BANK_ALERT_REGEX =
  /(?:\.bank\.in\b|hdfc\s*bank|hdfcbank|hdfc\.bank\.in|instaalerts?|icici\s*bank|icicibank|state\s*bank\s*of\s*india|\bsbi\b|sbi\.co\.in|axis\s*bank|axisbank|kotak(?:\s*mahindra)?\s*bank|kotak\s*811|kotak\.com|idfc\s*first|idfcfirstbank|idfcbk|idfcbn|indusind|canara\s*bank|canarabank|bank\s*of\s*baroda|bob\s*world|bankofbaroda|punjab\s*national\s*bank|\bpnb\b|pnbindia|federal\s*bank|federalbank|yes\s*bank|yesbank|au\s*(?:small\s*finance\s*)?bank|aubank|rbl\s*bank|rblbank|union\s*bank|indian\s*bank|bank\s*of\s*india|bank\s*of\s*maharashtra|mahabk|jio\s*payments\s*bank|equitas|ujjivan|dcb\s*bank|tamilnad\s*mercantile|csb\s*bank|central\s*bank|uco\s*bank|indian\s*overseas|\biob\b|south\s*indian\s*bank|karur\s*vysya|karnataka\s*bank|city\s*union\s*bank|bandhan\s*bank|standard\s*chartered|hsbc|dbs\s*bank|airtel\s*payments\s*bank|paytm\s*payments\s*bank|india\s*post\s*payments\s*bank|sbi\s*card|onecard|american\s*express|amex|google\s*pay|\bgpay\b|googlepay-noreply|payments-noreply@google\.com|phonepe\.com|\bphonepe\b|paytm\.com|\bpaytm\b|amazon\s*pay|amazonpay\.in|cred\.club|\bcred\b|npci\.org\.in|\bbhim\b|jupiter\.money|epifi\.com|fi\s*money|sliceit\.com|mobikwik\.com|navi\.com)/i;

const BANK_TXN_CONTEXT_REGEX =
  /(?:\b(?:a\/c|acct|account|vpa|rrn|utr|txn\s*ref|transaction\s*ref|beneficiary|payee|upi\s*(?:ref|txn|transaction|id|payment|transfer)|transaction\s*id|info\s*:|instaalert|transaction\s*alert|debit\s*alert|credit\s*alert|trf\s+to|you\s+paid|you\s+sent|paid\s+you|sent\s+you|money\s+sent|money\s+transfer|payment\s+receipt|payment\s+successful|payment\s+completed|imps|neft|rtgs)\b|\bref(?:\s*no\.?)?\s*[:#-]?\s*[a-z0-9]{6,}\b|\bupi\s*[:/]|ending\s*(?:with|in)?\s*[x*\d]+|debited\s*(?:from|by|for|with|to|on|at|₹|rs\.?|inr\.?)|credited\s*(?:to|with|by|from|on|at|₹|rs\.?|inr\.?)|card\s*(?:ending|xx|\*\*|no))/i;

const AMAZON_SHIPPING_REGEX =
  /\b(shipped|delivered|out\s*for\s*delivery|arriving|dispatched|order\s*confirmed|package|tracking|expected\s*by)\b/i;

const AMAZON_PAYMENT_KEYWORD_REGEX =
  /\b(amazon\s*pay|upi|paid|debited|received|credited|refund|refunded)\b/i;

const BALANCE_CLAUSE_REGEX =
  /(?:avl\.?\s*bal(?:ance)?|avail(?:able)?\.?\s*bal(?:ance)?|a\/c\s*bal(?:ance)?|bal(?:ance)?\s*(?:is|:)).*$/i;

const AMOUNT_REGEX = /(?:₹|rs\.?\s*:?|inr\.?\s*:?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i;
const AMOUNT_SUFFIX_REGEX = /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|rs\.?\s*:?|inr\.?\s*:?)\b/i;
const AMOUNT_VERB_FALLBACK_REGEX =
  /\b(?:debited|credited|debit\s+of|credit\s+of|sent|paid)\s+(?:by|for|with|of)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b(?!\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\/|-|:))/i;

// 4-tier ordered classification: explicit income lead -> explicit debit lead -> income -> expense
// Handles both "Rahul paid you ₹500" (income) and "ICICI Acct debited for Rs 500; RAHUL credited" (expense).
const EXPLICIT_INCOME_LEAD_REGEX =
  /\b(paid\s+you|sent\s+you|transferred\s+you|received\s+from|money\s+received|payment\s+received|successfully\s+received|added\s+to\s+your|refund|refunded|cashback\s+credited|cashback\s+received|got\s+(?:₹|rs\.?|inr\.?))\b/i;

const EXPLICIT_DEBIT_LEAD_REGEX =
  /(?:\b(?:a\/c|acct|account)\b.{0,40}\b(?:is\s+|has\s+been\s+)?debited\b|\bdebited\s+(?:from|by|for|with|to|₹|rs\.?|inr\.?)\b|\bhas\s+been\s+debited\b|\bis\s+debited\b|\bdebit\s+(?:of|by)\b|\bsent\s+(?:₹|rs\.?|inr\.?)\b|\byou\s+(?:paid|sent|transferred)\b)/i;

const INCOME_REGEX =
  /\b(paid\s+you|sent\s+you|transferred\s+you|received|credited|credit\s+of|money\s+received|payment\s+received|successfully\s+received|added\s+to\s+your|refund|refunded|cashback\s+credited|cashback\s+received|got\s+(?:₹|rs\.?|inr))\b/i;

const EXPENSE_REGEX =
  /\b(paid|sent|debited|debit\s+(?:of|by)|deducted|withdrawn|spent|transferred|charged|bill\s+paid|recharge\s+successful|money\s+transfer|transfer\s+(?:of|to)|payment\s+(?:of|successful|completed|done|sent|made|to)|upi\s+payment|you\s+paid|you\s+sent|you\s+transferred|money\s+sent|sent\s+money|paid\s+successfully|successfully\s+(?:paid|sent|transferred)|auto[\s-]?paid|trf\s+to)\b/i;

// UPI slash info pattern (e.g. "Info: UPI/P2M/700123456789/SWIGGY" or "Info: UPI/ZOMATO.")
const UPI_SLASH_INFO_REGEX =
  /\b(?:info\s*[:-]?\s*)?upi\/(?:(?:p2m|p2p|p2a|dr|cr|[\d\s]+)\/)*([A-Za-z][A-Za-z0-9 .&'-]{1,48}?)(?:\s+(?:on|via|using|through|ref|utr|upi|avl|avail|bal)\b|[.;,/!]|$)/i;

const INCOME_PARTY_REGEXES = [
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+(?:paid|sent|transferred)\s+you\b/i,
  /\b(?:sender(?:\s*name)?|remitter(?:\s*name)?|payer(?:\s*name)?|received\s+from|credited\s+by|from)\s*[:-]\s*([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|to|for|at|ref|utr|rrn|upi|in|with|transaction|txn|date|time|amount|balance|avl|avail|available|a\/c|account)\b|[.,!;:\n]|$)/i,
  /\b(?:from|by)\s*:?\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|to|for|at|ref|utr|upi|in|with|transaction|txn)\b|[.,!;:\-]|$)/i,
  /^([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)\s+refunded\b/i,
];

const EXPENSE_PARTY_REGEXES = [
  /(?:;|,)\s*([A-Za-z][A-Za-z0-9 .&'-]{1,48}?)\s+credited\b/i,
  /\b(?:beneficiary(?:\s*name)?|merchant(?:\s*name)?|payee(?:\s*name)?|receiver(?:\s*name)?|paid\s+to|sent\s+to|transferred\s+to|credited\s+to|towards|remarks?|description|narration)\s*[:-]\s*([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|from|for|ref|utr|rrn|upi|in|with|is|was|successful|completed|done|transaction|txn|date|time|amount|balance|avl|avail|available|a\/c|account)\b|[.,!;:\n]|$)/i,
  /\b(?:to|at)\s*:?\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|from|for|ref|utr|upi|in|with|is|was|successful|completed|done|transaction|txn)\b|[.,!;:\-]|$)/i,
  /\b(?:paid|sent|transferred)\s+([A-Za-z][A-Za-z0-9 .&'-]{1,48}?)\s+(?:₹|rs\.?|inr)\b/i,
  /\bfor\s+([A-Za-z][A-Za-z0-9 .&'-]{1,60}?)(?:\s+(?:on|via|using|through|ref|utr|upi|transaction|txn)\b|[.,!;:]|$)/i,
];

const VPA_REGEX = /\b(?:vpa\s+)?[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+/gi;
const ACCOUNT_REGEX = /\b(?:a\/c|acct|account)\s*(?:no\.?|number)?\s*[:#-]?\s*[x*\d]+\b/gi;
const MASKED_ACCT_REGEX = /(?:\*{2,}|(?:\bxx+))\d{2,6}\b/gi;
const UTR_REF_REGEX = /\b(?:utr|rrn|ref(?:erence)?(?:\s*no\.?)?|txn\s*id|upi\s*ref)\s*[:#-]?\s*[a-z0-9]+\b/gi;
const LONG_DIGITS_REGEX = /\b\d{10,}\b/g;

const NON_MEANINGFUL_PARTY_REGEX =
  /^(?:you|your|your\s+account|your\s+a\s+c|account|savings\s+account|current\s+account|bank\s+account|upi\s+transaction|debit|credit|na|nil|none|idfc\s*first\s*bank|bank|upi|vpa|google\s*pay|phonepe|paytm|bhim|cred|amazon\s*pay|money|payment|rs|inr|₹|successful|successfully|completed|done|transfer|upi\s+payment|bank\s+transfer|money\s+transfer|merchant|wallet|hdfc\s*bank|icici\s*bank|sbi|axis\s*bank|kotak\s*bank|gmail|outlook|mail|alert|instaalerts|customer|dear\s+customer)$/i;

const MERCHANT_HINT_REGEX =
  /\b(pvt|ltd|llp|inc|corp|store|mart|supermarket|grocery|groceries|foods?|restaurant|cafe|coffee|chai|tea|bakery|kitchen|biryani|pizza|burger|hotel|resorts?|pharmacy|medical|chemist|hospital|clinic|diagnostics|labs?|services?|solutions?|technologies|tech|traders|enterprises|motors|fuels?|petrol|diesel|telecom|broadband|electricity|power|gas|water|airlines?|railways?|metro|cabs?|travels?|cinema|cinemas|movies?|theater|theatre|subscription|studios?|swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|dominos|kfc|mcdonalds|starbucks|chai\s*point|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance|tata|jio|airtel|vodafone|bsnl|bescom|netflix|spotify|hotstar|prime|bookmyshow|apollo|pharmeasy|1mg|medplus|cult\.?fit|cred|bill|recharge)\b/i;

const BANK_NAME_RULES: Array<[RegExp, string]> = [
  [/hdfc|hdfcbk|hdfcbn|hdfccc|instaalert/i, "HDFC Bank"],
  [/icici|icicib|icicic/i, "ICICI Bank"],
  [/state\s*bank\s*of\s*india|\bsbi\s*card|sbicrd/i, "SBI Card"],
  [/state\s*bank|\bsbi\b|sbiinb|sbiupi|sbipsg|cbssbi|atmsbi|sbibnk|sbiyno/i, "SBI"],
  [/axis\s*bank|axisbank|axisbk|axisbn/i, "Axis Bank"],
  [/kotak|kotakb|kmbank/i, "Kotak Bank"],
  [/idfc|idfcfb|idfcbk|idfcbn/i, "IDFC FIRST Bank"],
  [/indusind|indusb/i, "IndusInd Bank"],
  [/canara|canbnk/i, "Canara Bank"],
  [/baroda|bob\s*world|bobtxn|bobsms|bobcrd|bobbnk/i, "Bank of Baroda"],
  [/punjab\s*national|\bpnb\b|pnbsms|pnbbnk|pnbupi/i, "PNB"],
  [/federal\s*bank|federalbank|fedbnk/i, "Federal Bank"],
  [/yes\s*bank|yesbank|yesbnk|yescrd/i, "YES Bank"],
  [/au\s*(?:small\s*finance\s*)?bank|aubank|aubnk/i, "AU Bank"],
  [/rbl\s*bank|rblbank|rblbnk|rblcrd/i, "RBL Bank"],
  [/union\s*bank|unionb|\bubin\b/i, "Union Bank"],
  [/indian\s*bank|indbnk|indnbk/i, "Indian Bank"],
  [/bank\s*of\s*india|boiind|bkofin/i, "Bank of India"],
  [/bank\s*of\s*maharashtra|mahabk|bombnk/i, "Bank of Maharashtra"],
  [/jio\s*payments\s*bank|jiobnk/i, "Jio Payments Bank"],
  [/equitas|equitb/i, "Equitas Bank"],
  [/ujjivan|ujjivn/i, "Ujjivan Bank"],
  [/dcb\s*bank|dcbbk/i, "DCB Bank"],
  [/central\s*bank|centbk/i, "Central Bank"],
  [/uco\s*bank|ucobnk/i, "UCO Bank"],
  [/indian\s*overseas|\biob\b|iobchn/i, "IOB"],
  [/bandhan|bndhnb/i, "Bandhan Bank"],
  [/standard\s*chartered|scbank|scbind/i, "Standard Chartered"],
  [/hsbc|hsbcin|hsbcbk/i, "HSBC"],
  [/dbs\s*bank|dbsbnk|digibk/i, "DBS Bank"],
  [/onecard/i, "OneCard"],
  [/american\s*express|amex|amexin/i, "Amex"],
  [/airtel\s*payments\s*bank|airbnk|apbank/i, "Airtel Payments Bank"],
  [/india\s*post\s*payments\s*bank|ippbms/i, "IPPB"],
  [/google\s*pay|\bgpay\b|googlepay|payments-noreply@google\.com/i, "Google Pay"],
  [/phonepe|phonpe/i, "PhonePe"],
  [/paytm\s*payments\s*bank|paytmb|pytmbk/i, "Paytm Payments Bank"],
  [/paytm|pytm/i, "Paytm"],
  [/amazon\s*pay|amazonpay/i, "Amazon Pay"],
  [/cred\.club|\bcred\b/i, "CRED"],
  [/npci\.org\.in|\bbhim\b/i, "BHIM"],
  [/jupiter\.money|\bjupiter\b|jupitr/i, "Jupiter"],
  [/epifi\.com|fi\s*money|fimony/i, "Fi Money"],
  [/sliceit\.com|\bslice\b/i, "Slice"],
  [/mobikwik|mobikw/i, "MobiKwik"],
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

  // Skip raw title fallback for bank apps, SMS senders, & email clients so headers aren't used as merchants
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
    if (SMS_APP_PACKAGES.has(input.packageName)) {
      return {
        id: "bank_sms_alert",
        label: "Bank SMS",
        packageName: input.packageName,
        sourceKind: "bank_sms_alert",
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
  if (input.appId === "bank_sms_alert") {
    return {
      id: "bank_sms_alert",
      label: "Bank SMS",
      packageName: "com.google.android.apps.messaging",
      sourceKind: "bank_sms_alert",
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

function stripBankFooter(text: string): string {
  if (!text) return "";
  let result = text;
  const footerMatch = EMAIL_FOOTER_REGEX.exec(result);
  if (footerMatch && footerMatch.index > 0) {
    const prefix = result.slice(0, footerMatch.index).trim();
    if (prefix.length >= 20 && !OTP_SECURITY_REGEX.test(prefix)) {
      result = prefix;
    }
  }
  const secMatch = SECURITY_DISCLAIMER_TAIL_REGEX.exec(result);
  if (secMatch && secMatch.index > 0) {
    const prefix = result.slice(0, secMatch.index).trim();
    if (
      prefix.length >= 20 &&
      CONFIRMED_TXN_LEAD_REGEX.test(prefix) &&
      !OTP_SECURITY_REGEX.test(prefix)
    ) {
      result = prefix;
    }
  }
  return result;
}

export function diagnoseUpiNotificationText(input: {
  packageName?: string;
  appId?: AlertSourceId;
  title?: string;
  text: string;
  timestamp?: number;
}): UpiParseDiagnosis {
  const sourceMeta = resolveSourceMeta(input);
  if (!sourceMeta) {
    return { parsed: null, reason: "Blocked: App is not in the allowlist" };
  }

  const safeTitle = normalizeWhitespace(input.title || "");
  const safeText = normalizeWhitespace(input.text || "");
  const combined = normalizeWhitespace(`${safeTitle} ${safeText}`);
  if (!combined) {
    return { parsed: null, reason: "No notification text provided" };
  }

  // Hard security/OTP check on title/subject first (always rejects OTP subjects)
  if (OTP_SECURITY_REGEX.test(safeTitle)) {
    return { parsed: null, reason: "Blocked: OTP / security alert" };
  }

  // Strip standard bank email/SMS disclaimers/footers BEFORE OTP and non-transaction checks
  // so footers like "Never share your OTP, CVV or UPI PIN" never drop real debit/credit alerts.
  let effectiveText = safeText;
  let effectiveCombined = combined;
  if (sourceMeta.sourceKind === "bank_email" || sourceMeta.sourceKind === "bank_sms_alert") {
    effectiveText = stripBankFooter(safeText);
    const rebuiltCombined = normalizeWhitespace(`${safeTitle} ${effectiveText}`);
    const strippedCombined = stripBankFooter(combined);
    effectiveCombined =
      strippedCombined.length < rebuiltCombined.length ? strippedCombined : rebuiltCombined;
  }

  // Hard security/OTP check (runs on effectiveCombined so real OTPs are always rejected)
  if (OTP_SECURITY_REGEX.test(effectiveCombined)) {
    return { parsed: null, reason: "Blocked: OTP / security alert" };
  }

  if (HARD_REJECT_REGEX.test(effectiveCombined)) {
    return { parsed: null, reason: "Blocked: Failed, pending, request, or statement alert" };
  }
  const promoMatch = PROMO_REGEX.exec(effectiveCombined);
  if (promoMatch) {
    const hasConfirmedLead = CONFIRMED_TXN_LEAD_REGEX.test(effectiveCombined);
    if (!hasConfirmedLead || promoMatch.index < 35) {
      return { parsed: null, reason: "Blocked: Promotional or offer message" };
    }
  }

  let resolvedLabel = sourceMeta.label;
  if (sourceMeta.sourceKind === "bank_email") {
    if (!VERIFIED_BANK_ALERT_REGEX.test(combined)) {
      return { parsed: null, reason: "Blocked: Not a verified Indian bank or UPI email sender" };
    }
    if (!BANK_TXN_CONTEXT_REGEX.test(effectiveCombined)) {
      return { parsed: null, reason: "Blocked: Missing bank transaction context" };
    }
    const detectedBank = detectBankName(safeTitle, redactInlinePii(combined));
    resolvedLabel = detectedBank ? `${detectedBank} Email` : "Bank Email";
  } else if (sourceMeta.sourceKind === "bank_sms_alert") {
    if (safeTitle) {
      if (PHONE_NUMBER_SENDER_REGEX.test(safeTitle)) {
        return { parsed: null, reason: "Blocked: Personal phone number sender" };
      }
      if (DLT_PROMO_SENDER_REGEX.test(safeTitle)) {
        return { parsed: null, reason: "Blocked: Promotional DLT (-P) SMS sender" };
      }
      const knownBankSender =
        VERIFIED_BANK_SMS_SENDER_REGEX.test(safeTitle) ||
        VERIFIED_BANK_ALERT_REGEX.test(safeTitle);
      const dltHeaderWithBankBody =
        DLT_TRANSACTIONAL_HEADER_REGEX.test(safeTitle) &&
        VERIFIED_BANK_ALERT_REGEX.test(safeText);
      if (!knownBankSender && !dltHeaderWithBankBody) {
        return { parsed: null, reason: "Blocked: Not a verified bank SMS sender ID" };
      }
    } else if (input.packageName) {
      return { parsed: null, reason: "Blocked: Missing verified bank SMS sender ID" };
    } else if (
      !VERIFIED_BANK_ALERT_REGEX.test(combined) &&
      !VERIFIED_BANK_SMS_SENDER_REGEX.test(combined)
    ) {
      return { parsed: null, reason: "Blocked: Not a verified Indian bank SMS alert" };
    }

    if (!BANK_TXN_CONTEXT_REGEX.test(effectiveCombined)) {
      return { parsed: null, reason: "Blocked: Missing bank transaction context" };
    }
    const detectedBank = detectBankName(safeTitle, redactInlinePii(combined));
    resolvedLabel = detectedBank ? `${detectedBank} SMS` : "Bank SMS";
  } else if (sourceMeta.sourceKind === "bank_app" && resolvedLabel === "Bank App") {
    const detectedBank = detectBankName(safeTitle, redactInlinePii(effectiveCombined));
    if (detectedBank) resolvedLabel = detectedBank;
  }

  if (sourceMeta.packageName === AMAZON_PACKAGE) {
    if (AMAZON_SHIPPING_REGEX.test(effectiveCombined)) {
      return { parsed: null, reason: "Blocked: Amazon shipping notification" };
    }
    if (!AMAZON_PAYMENT_KEYWORD_REGEX.test(effectiveCombined)) {
      return { parsed: null, reason: "Blocked: Not an Amazon Pay payment alert" };
    }
  }

  const scrubbed = redactInlinePii(effectiveCombined.replace(BALANCE_CLAUSE_REGEX, ""));
  if (!scrubbed) {
    return { parsed: null, reason: "No usable text after redaction" };
  }

  const amountMatch =
    AMOUNT_REGEX.exec(scrubbed) ||
    AMOUNT_SUFFIX_REGEX.exec(scrubbed) ||
    (sourceMeta.sourceKind !== "upi_app" ? AMOUNT_VERB_FALLBACK_REGEX.exec(scrubbed) : null);
  if (!amountMatch) {
    return { parsed: null, reason: "No amount found" };
  }
  const amount = Math.round(Number.parseFloat(amountMatch[1].replace(/,/g, "")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    return { parsed: null, reason: "Amount out of valid range" };
  }

  let type: "expense" | "income" | null = null;
  if (EXPLICIT_INCOME_LEAD_REGEX.test(scrubbed)) {
    type = "income";
  } else if (EXPLICIT_DEBIT_LEAD_REGEX.test(scrubbed)) {
    type = "expense";
  } else if (INCOME_REGEX.test(scrubbed)) {
    type = "income";
  } else if (EXPENSE_REGEX.test(scrubbed)) {
    type = "expense";
  }
  if (!type) {
    return { parsed: null, reason: "No completed debit/credit verb found" };
  }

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
    reason: `Matched ${resolvedLabel} (${type})`,
    parsed: {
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
    },
  };
}

export function parseUpiNotificationText(input: {
  packageName?: string;
  appId?: AlertSourceId;
  title?: string;
  text: string;
  timestamp?: number;
}): ParsedUpiEvent | null {
  return diagnoseUpiNotificationText(input).parsed;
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
