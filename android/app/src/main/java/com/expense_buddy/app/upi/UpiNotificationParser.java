package com.expense_buddy.app.upi;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java stateless parser for:
 * - Dedicated UPI app payment notifications (merchant & peer-to-peer).
 * - Opt-in Indian bank app transaction alerts (RBI <= ₹500 fallback).
 * - Opt-in bank alert emails from verified Indian banks (personal emails dropped immediately).
 * - Opt-in bank SMS notifications via NotificationListenerService ONLY (zero READ_SMS permission;
 *   strictly gated by verified DLT transactional bank sender IDs, dropping phone numbers,
 *   -P promo senders, and OTPs immediately in memory).
 *
 * Uses only java.* APIs so it can be unit-tested directly on the JVM without Android mocks.
 *
 * Security guarantees:
 * - Rejects OTP/PIN/security/login alerts, statements, due-date reminders, and marketing emails.
 * - Drops any email notification not matching BOTH a verified Indian bank sender/name AND
 *   banking transaction context.
 * - Drops any SMS notification from phone numbers, personal contacts, or -P promo senders.
 * - Strips balance clauses, VPAs, 10+ digit phone/account/UTR numbers, and masked account suffixes
 *   BEFORE counterparty extraction.
 * - Never stores or returns raw notification text.
 */
public final class UpiNotificationParser {

    public static final class ParsedUpiNotification {
        public final double amount;
        public final String type; // "expense" or "income"
        public final String merchant; // sanitized merchant or peer name
        public final String partyType; // "merchant" or "person"
        public final String upiAppId; // upi app id, "bank_app", "bank_email", or "bank_sms_alert"
        public final String upiAppLabel; // display label e.g. "Google Pay", "HDFC Bank Email", "SBI SMS"
        public final String upiPackage;
        public final String sourceKind; // "upi_app", "bank_app", "bank_email", or "bank_sms_alert"
        public final long timestamp;
        public final String fingerprint;
        public final String crossSourceKey; // "<type>|<amount>" for cross-source dedupe

        public ParsedUpiNotification(
                double amount,
                String type,
                String merchant,
                String partyType,
                String upiAppId,
                String upiAppLabel,
                String upiPackage,
                long timestamp,
                String fingerprint) {
            this(
                    amount,
                    type,
                    merchant,
                    partyType,
                    upiAppId,
                    upiAppLabel,
                    upiPackage,
                    "upi_app",
                    timestamp,
                    fingerprint,
                    String.format(Locale.US, "%s|%.2f", type, amount));
        }

        public ParsedUpiNotification(
                double amount,
                String type,
                String merchant,
                String partyType,
                String upiAppId,
                String upiAppLabel,
                String upiPackage,
                String sourceKind,
                long timestamp,
                String fingerprint,
                String crossSourceKey) {
            this.amount = amount;
            this.type = type;
            this.merchant = merchant;
            this.partyType = partyType;
            this.upiAppId = upiAppId;
            this.upiAppLabel = upiAppLabel;
            this.upiPackage = upiPackage;
            this.sourceKind = sourceKind;
            this.timestamp = timestamp;
            this.fingerprint = fingerprint;
            this.crossSourceKey = crossSourceKey;
        }
    }

    public static final class ParseDiagnostic {
        public final ParsedUpiNotification parsed;
        public final String diagCode; // "captured", "not_allowlisted", "otp_or_promo", "sender_unverified", "no_bank_context", "no_amount", "no_verb"

        public ParseDiagnostic(ParsedUpiNotification parsed, String diagCode) {
            this.parsed = parsed;
            this.diagCode = diagCode;
        }
    }

    private static final double MAX_AMOUNT = 10_000_000.0;
    private static final long DEDUPE_BUCKET_MS = 120_000L; // 2-minute bucket

    private static final Pattern OTP_SECURITY_PATTERN = Pattern.compile(
            "\\b(otp|one[\\s-]?time[\\s-]?pass(word|code)?|verification\\s*code|passcode|mpin|upi\\s*pin|cvv|pin\\s*reset|login\\s*alert|sign[\\s-]?in|security\\s*code|do\\s*not\\s*share)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern HARD_REJECT_PATTERN = Pattern.compile(
            "\\b(failed|declined|unsuccessful|rejected|expired|cancelled|canceled|requested|requesting|collect\\s*request|pay\\s*request|autopay\\s*setup|mandate\\s*created|pending\\s*approval|will\\s+be\\s+(?:auto[\\s-]?)?debited|statement\\s*(?:is\\s*)?ready|e-?statement|monthly\\s*statement|bill\\s*(?:is\\s*)?generated|minimum\\s*due|total\\s*due|payment\\s*due|due\\s*date|credit\\s*limit|pre-?approved|loan\\s*offer|apply\\s*now|kyc\\s*(?:update|pending|reminder)|emi\\s*reminder|due\\s*soon)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern PROMO_PATTERN = Pattern.compile(
            "\\b(cashback\\s*offer|scratch\\s*card|win\\s*up\\s*to|get\\s*up\\s*to|earn\\s*cashback|win\\s*cashback|offers?|voucher|coupon|reminder)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern CONFIRMED_TXN_LEAD_PATTERN = Pattern.compile(
            "(?i)(?:\\b(?:you\\s+(?:paid|sent|transferred)|(?:paid|sent|transferred)\\s+(?:₹|rs\\.?|inr\\.?)|has\\s+been\\s+(?:debited|credited)|is\\s+(?:debited|credited)|debited\\s+(?:from|by|for|with|to|on|at|₹|rs\\.?|inr\\.?)|credited\\s+(?:to|by|with|from|on|at|₹|rs\\.?|inr\\.?)|payment\\s+(?:successful|completed|done|received)|money\\s+(?:sent|received|transfer))\\b|(?:₹|rs\\.?|inr\\.?)\\s*[0-9][0-9,]*(?:\\.[0-9]{1,2})?\\s+(?:paid|sent|debited|credited|received|transferred)\\b)");

    private static final Pattern EMAIL_FOOTER_PATTERN = Pattern.compile(
            "(?i)(?:if\\s+you\\s+(?:have\\s+not|haven't|did\\s+not|didn't)\\s+(?:authori[sz]e|perform|initiate|make|request|recogni[sz]e)\\w*\\b"
                    + "|if\\s+this\\s+(?:transaction|txn|payment)\\s+(?:was|is)\\s+not\\b"
                    + "|if\\s+not\\s+(?:done\\s+by\\s+)?(?:u|you)\\b"
                    + "|call\\s+[+\\d\\s\\-]{6,}\\s+if\\s+not\\b"
                    + "|not\\s+(?:done\\s+by\\s+)?you\\?\\s*call\\b"
                    + "|in\\s+case\\s+(?:of\\s+(?:a\\s+)?failed|you\\s+(?:have|did)\\s+not)\\b"
                    + "|never\\s+ask(?:\\s+you)?\\s+for\\b"
                    + "|\\bimportant\\s+security\\s+(?:tip|notice|advisory)\\b"
                    + "|\\bbeware\\s+of\\s+(?:fraud|phishing)\\b"
                    + "|\\bsafe\\s+banking\\s+tips?\\b"
                    + "|sms\\s+block\\b"
                    + "|this\\s+is\\s+(?:an?\\s+)?(?:auto[\\s-]?generated|system[\\s-]?generated)\\s+(?:e-?mail|alert|message)\\b"
                    + "|please\\s+do\\s+not\\s+reply\\b|click\\s+here\\s+to\\s+unsubscribe\\b|\\bto\\s+unsubscribe\\b"
                    + "|\\bwarm\\s+regards\\b|\\bbest\\s+regards\\b|\\bregards\\s*,|\\bsincerely\\s*,"
                    + "|\\bthank\\s+you\\s+for\\s+banking\\s+with\\b"
                    + "|\\bteam\\s+[a-z][a-z\\s]{1,30}\\bbank\\b|\\bdisclaimer\\s*:).*$");

    // Trailing bank security boilerplate (e.g. "Never share your OTP, MPIN, UPI PIN or CVV")
    // stripped ONLY when a confirmed debit/credit lead precedes it and no OTP word precedes it.
    private static final Pattern SECURITY_DISCLAIMER_TAIL_PATTERN = Pattern.compile(
            "(?i)(?:please\\s+)?(?:never|do\\s+not)\\s+share\\s+(?:your\\s+|any\\s+)?(?:otp|mpin|upi\\s*pin|pin|cvv|password|passcode|card\\s*details|bank\\s*details|account\\s*details)\\b.*$");

    private static final Pattern PHONE_NUMBER_SENDER_PATTERN = Pattern.compile(
            "^\\+?\\d[\\d\\s\\-()]{6,}$");

    private static final Pattern DLT_PROMO_SENDER_PATTERN = Pattern.compile(
            "(?i)^[A-Z0-9]{2}-[A-Z0-9]{4,10}-P$");

    // Matches official TRAI DLT transactional/service/gov headers (never phone numbers, spaces, or -P promos)
    private static final Pattern DLT_TRANSACTIONAL_HEADER_PATTERN = Pattern.compile(
            "(?i)^[A-Z0-9]{2}-[A-Z0-9]{3,10}(?:-[STG])?$");

    private static final Pattern VERIFIED_BANK_SMS_SENDER_PATTERN = Pattern.compile(
            "(?i)(?:^|\\b)(?:[A-Z0-9]{2}-)?(?:HDFCBK|HDFCBN|HDFCCC|ICICIB|ICICIC|SBIINB|SBIUPI|SBIPSG|CBSSBI|ATMSBI|SBICRD|SBIBNK|SBIYNO|AXISBK|AXISBN|KOTAKB|KMBANK|IDFCFB|IDFCBK|IDFCBN|IDFC|INDUSB|CANBNK|BOBTXN|BOBSMS|BOBCRD|BOBBNK|PNBSMS|PNBBNK|PNBUPI|FEDBNK|YESBNK|YESCRD|AUBANK|AUBNK|RBLBNK|RBLCRD|UNIONB|UBIN|INDBNK|INDNBK|BOIIND|BKOFIN|CENTBK|UCOBNK|IOBCHN|SIBSMS|SIBBNK|KVBANK|KVBSMS|KTKBNK|KBLBNK|CUBANK|CUBSMS|BANDHN|BNDHNB|SCBANK|SCBIND|HSBCIN|HSBCBK|DBSBNK|DIGIBK|AIRBNK|APBANK|PAYTMB|PYTMBK|IPPBMS|MAHABK|BOMBNK|JIOBNK|DCBBK|TMBBNK|CSBBNK|JKBNK|PSBBNK|EQUITB|UJJIVN|ONECARD|AMEXIN|GPAY|PHONPE|PYTM|BHIM|CRED|JUPITR|FIMONY|SLICE|MOBIKW)(?:-[STG])?(?:\\b|$)");

    private static final Pattern VERIFIED_BANK_ALERT_PATTERN = Pattern.compile(
            "(?:\\.bank\\.in\\b|hdfc\\s*bank|hdfcbank|hdfc\\.bank\\.in|instaalerts?|icici\\s*bank|icicibank|state\\s*bank\\s*of\\s*india|\\bsbi\\b|sbi\\.co\\.in|axis\\s*bank|axisbank|kotak(?:\\s*mahindra)?\\s*bank|kotak\\s*811|kotak\\.com|idfc\\s*first|idfcfirstbank|idfcbk|idfcbn|indusind|canara\\s*bank|canarabank|bank\\s*of\\s*baroda|bob\\s*world|bankofbaroda|punjab\\s*national\\s*bank|\\bpnb\\b|pnbindia|federal\\s*bank|federalbank|yes\\s*bank|yesbank|au\\s*(?:small\\s*finance\\s*)?bank|aubank|rbl\\s*bank|rblbank|union\\s*bank|indian\\s*bank|bank\\s*of\\s*india|bank\\s*of\\s*maharashtra|mahabk|jio\\s*payments\\s*bank|equitas|ujjivan|dcb\\s*bank|tamilnad\\s*mercantile|csb\\s*bank|central\\s*bank|uco\\s*bank|indian\\s*overseas|\\biob\\b|south\\s*indian\\s*bank|karur\\s*vysya|karnataka\\s*bank|city\\s*union\\s*bank|bandhan\\s*bank|standard\\s*chartered|hsbc|dbs\\s*bank|airtel\\s*payments\\s*bank|paytm\\s*payments\\s*bank|india\\s*post\\s*payments\\s*bank|sbi\\s*card|onecard|american\\s*express|amex|google\\s*pay|\\bgpay\\b|googlepay-noreply|payments-noreply@google\\.com|phonepe\\.com|\\bphonepe\\b|paytm\\.com|\\bpaytm\\b|amazon\\s*pay|amazonpay\\.in|cred\\.club|\\bcred\\b|npci\\.org\\.in|\\bbhim\\b|jupiter\\.money|epifi\\.com|fi\\s*money|sliceit\\.com|mobikwik\\.com|navi\\.com)",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern BANK_TXN_CONTEXT_PATTERN = Pattern.compile(
            "(?i)(?:\\b(?:a/c|acct|account|vpa|rrn|utr|txn\\s*ref|transaction\\s*ref|beneficiary|payee|upi\\s*(?:ref|txn|transaction|id|payment|transfer)|transaction\\s*id|info\\s*:|instaalert|transaction\\s*alert|debit\\s*alert|credit\\s*alert|trf\\s+to|you\\s+paid|you\\s+sent|paid\\s+you|sent\\s+you|money\\s+sent|money\\s+transfer|payment\\s+receipt|payment\\s+successful|payment\\s+completed|imps|neft|rtgs)\\b|\\bref(?:\\s*no\\.?)?\\s*[:#-]?\\s*[a-z0-9]{6,}\\b|\\bupi\\s*[:/]|ending\\s*(?:with|in)?\\s*[x*\\d]+|debited\\s*(?:from|by|for|with|to|on|at|₹|rs\\.?|inr\\.?)|credited\\s*(?:to|with|by|from|on|at|₹|rs\\.?|inr\\.?)|card\\s*(?:ending|xx|\\*\\*|no))");

    private static final Pattern AMAZON_SHIPPING_PATTERN = Pattern.compile(
            "\\b(shipped|delivered|out\\s*for\\s*delivery|arriving|dispatched|order\\s*confirmed|package|tracking|expected\\s*by)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern AMAZON_PAYMENT_KEYWORD_PATTERN = Pattern.compile(
            "\\b(amazon\\s*pay|upi|paid|debited|received|credited|refund|refunded)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern BALANCE_CLAUSE_PATTERN = Pattern.compile(
            "(?i)(?:avl\\.?\\s*bal(?:ance)?|avail(?:able)?\\.?\\s*bal(?:ance)?|a/c\\s*bal(?:ance)?|bal(?:ance)?\\s*(?:is|:)).*$");

    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
            "(?i)(?:₹|rs\\.?\\s*:?|inr\\.?\\s*:?)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)");

    private static final Pattern AMOUNT_SUFFIX_PATTERN = Pattern.compile(
            "(?i)\\b([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*(?:₹|rs\\.?\\s*:?|inr\\.?\\s*:?)\\b");

    private static final Pattern AMOUNT_VERB_FALLBACK_PATTERN = Pattern.compile(
            "(?i)\\b(?:debited|credited|debit\\s+of|credit\\s+of|sent|paid)\\s+(?:by|for|with|of)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\b(?!\\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|/|\\-|:))");

    // 4-tier ordered classification: explicit income lead -> explicit debit lead -> income -> expense
    // Handles both "Rahul paid you ₹500" (income) and "ICICI Acct debited for Rs 500; RAHUL credited" (expense).
    private static final Pattern EXPLICIT_INCOME_LEAD_PATTERN = Pattern.compile(
            "\\b(paid\\s+you|sent\\s+you|transferred\\s+you|received\\s+from|money\\s+received|payment\\s+received|successfully\\s+received|added\\s+to\\s+your|refund|refunded|cashback\\s+credited|cashback\\s+received|got\\s+(?:₹|rs\\.?|inr\\.?))\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern EXPLICIT_DEBIT_LEAD_PATTERN = Pattern.compile(
            "(?i)(?:\\b(?:a/c|acct|account)\\b.{0,40}\\b(?:is\\s+|has\\s+been\\s+)?debited\\b|\\bdebited\\s+(?:from|by|for|with|to|₹|rs\\.?|inr\\.?)\\b|\\bhas\\s+been\\s+debited\\b|\\bis\\s+debited\\b|\\bdebit\\s+(?:of|by)\\b|\\bsent\\s+(?:₹|rs\\.?|inr\\.?)\\b|\\byou\\s+(?:paid|sent|transferred)\\b)");

    private static final Pattern INCOME_PATTERN = Pattern.compile(
            "\\b(paid\\s+you|sent\\s+you|transferred\\s+you|received|credited|credit\\s+of|money\\s+received|payment\\s+received|successfully\\s+received|added\\s+to\\s+your|refund|refunded|cashback\\s+credited|cashback\\s+received|got\\s+(?:₹|rs\\.?|inr))\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern EXPENSE_PATTERN = Pattern.compile(
            "\\b(paid|sent|debited|debit\\s+(?:of|by)|deducted|withdrawn|spent|transferred|charged|bill\\s+paid|recharge\\s+successful|money\\s+transfer|transfer\\s+(?:of|to)|payment\\s+(?:of|successful|completed|done|sent|made|to)|upi\\s+payment|you\\s+paid|you\\s+sent|you\\s+transferred|money\\s+sent|sent\\s+money|paid\\s+successfully|successfully\\s+(?:paid|sent|transferred)|auto[\\s-]?paid|trf\\s+to)\\b",
            Pattern.CASE_INSENSITIVE);

    // UPI slash info pattern (ICICI / Axis / HDFC bank alerts like "Info: UPI/P2M/700123456789/SWIGGY" or "UPI/ZOMATO.")
    private static final Pattern UPI_SLASH_INFO_PATTERN = Pattern.compile(
            "(?i)\\b(?:info\\s*[:\\-]?\\s*)?upi/(?:(?:p2m|p2p|p2a|dr|cr|[\\d\\s]+)/)*([A-Za-z][A-Za-z0-9 .&'\\-]{1,48}?)(?:\\s+(?:on|via|using|through|ref|utr|upi|avl|avail|bal)\\b|[.;,/!]|$)");

    // Counterparty extraction patterns (ordered from most specific to fallback)
    private static final Pattern[] INCOME_PARTY_PATTERNS = new Pattern[] {
            Pattern.compile("^([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)\\s+(?:paid|sent|transferred)\\s+you\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:sender(?:\\s*name)?|remitter(?:\\s*name)?|payer(?:\\s*name)?|received\\s+from|credited\\s+by|from)\\s*[:\\-]\\s*([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|to|for|at|ref|utr|rrn|upi|in|with|transaction|txn|date|time|amount|balance|avl|avail|available|a/c|account)\\b|[.,!;:\\n]|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:from|by)\\s*:?\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|to|for|at|ref|utr|upi|in|with|transaction|txn)\\b|[.,!;:\\-]|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("^([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)\\s+refunded\\b", Pattern.CASE_INSENSITIVE)
    };

    private static final Pattern[] EXPENSE_PARTY_PATTERNS = new Pattern[] {
            Pattern.compile("(?:;|,)\\s*([A-Za-z][A-Za-z0-9 .&'\\-]{1,48}?)\\s+credited\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:beneficiary(?:\\s*name)?|merchant(?:\\s*name)?|payee(?:\\s*name)?|receiver(?:\\s*name)?|paid\\s+to|sent\\s+to|transferred\\s+to|credited\\s+to|towards|remarks?|description|narration)\\s*[:\\-]\\s*([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|from|for|ref|utr|rrn|upi|in|with|is|was|successful|completed|done|transaction|txn|date|time|amount|balance|avl|avail|available|a/c|account)\\b|[.,!;:\\n]|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:to|at)\\s*:?\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|from|for|ref|utr|upi|in|with|is|was|successful|completed|done|transaction|txn)\\b|[.,!;:\\-]|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:paid|sent|transferred)\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,48}?)\\s+(?:₹|rs\\.?|inr)\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\bfor\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|ref|utr|upi|transaction|txn)\\b|[.,!;:]|$)", Pattern.CASE_INSENSITIVE)
    };

    // PII redaction patterns
    private static final Pattern VPA_PATTERN = Pattern.compile("(?i)\\b(?:vpa\\s+)?[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+");
    private static final Pattern ACCOUNT_PATTERN = Pattern.compile(
            "(?i)\\b(?:a/c|acct|account)\\s*(?:no\\.?|number)?\\s*[:#-]?\\s*[x*\\d]+\\b");
    private static final Pattern MASKED_ACCT_PATTERN = Pattern.compile("(?i)(?:\\*{2,}|(?:\\bxx+))\\d{2,6}\\b");
    private static final Pattern UTR_REF_PATTERN = Pattern.compile(
            "(?i)\\b(?:utr|rrn|ref(?:erence)?(?:\\s*no\\.?)?|txn\\s*id|upi\\s*ref)\\s*[:#-]?\\s*[a-z0-9]+\\b");
    private static final Pattern LONG_DIGITS_PATTERN = Pattern.compile("\\b\\d{10,}\\b");
    private static final Pattern NON_MEANINGFUL_PARTY_PATTERN = Pattern.compile(
            "^(?:you|your|your\\s+account|your\\s+a\\s+c|account|savings\\s+account|current\\s+account|bank\\s+account|upi\\s+transaction|debit|credit|na|nil|none|idfc\\s*first\\s*bank|bank|upi|vpa|google\\s*pay|phonepe|paytm|bhim|cred|amazon\\s*pay|money|payment|rs|inr|₹|successful|successfully|completed|done|transfer|upi\\s+payment|bank\\s+transfer|money\\s+transfer|merchant|wallet|hdfc\\s*bank|icici\\s*bank|sbi|axis\\s*bank|kotak\\s*bank|gmail|outlook|mail|alert|instaalerts|customer|dear\\s+customer)$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern MERCHANT_HINT_PATTERN = Pattern.compile(
            "\\b(pvt|ltd|llp|inc|corp|store|mart|supermarket|grocery|groceries|foods?|restaurant|cafe|coffee|chai|tea|bakery|kitchen|biryani|pizza|burger|hotel|resorts?|pharmacy|medical|chemist|hospital|clinic|diagnostics|labs?|services?|solutions?|technologies|tech|traders|enterprises|motors|fuels?|petrol|diesel|telecom|broadband|electricity|power|gas|water|airlines?|railways?|metro|cabs?|travels?|cinema|cinemas|movies?|theater|theatre|subscription|studios?|swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|dominos|kfc|mcdonalds|starbucks|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance|tata|jio|airtel|vodafone|bsnl|bescom|netflix|spotify|hotstar|prime|bookmyshow|apollo|pharmeasy|1mg|medplus|cult\\.?fit|cred|bill|recharge)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final String[][] BANK_NAME_PATTERNS = new String[][] {
            { "hdfc|hdfcbk|hdfcbn|hdfccc|instaalert", "HDFC Bank" },
            { "icici|icicib|icicic", "ICICI Bank" },
            { "state\\s*bank\\s*of\\s*india|\\bsbi\\s*card|sbicrd", "SBI Card" },
            { "state\\s*bank|\\bsbi\\b|sbiinb|sbiupi|sbipsg|cbssbi|atmsbi|sbibnk|sbiyno", "SBI" },
            { "axis\\s*bank|axisbank|axisbk|axisbn", "Axis Bank" },
            { "kotak|kotakb|kmbank", "Kotak Bank" },
            { "idfc|idfcfb|idfcbk|idfcbn", "IDFC FIRST Bank" },
            { "indusind|indusb", "IndusInd Bank" },
            { "canara|canbnk", "Canara Bank" },
            { "baroda|bob\\s*world|bobtxn|bobsms|bobcrd|bobbnk", "Bank of Baroda" },
            { "punjab\\s*national|\\bpnb\\b|pnbsms|pnbbnk|pnbupi", "PNB" },
            { "federal\\s*bank|federalbank|fedbnk", "Federal Bank" },
            { "yes\\s*bank|yesbank|yesbnk|yescrd", "YES Bank" },
            { "au\\s*(?:small\\s*finance\\s*)?bank|aubank|aubnk", "AU Bank" },
            { "rbl\\s*bank|rblbank|rblbnk|rblcrd", "RBL Bank" },
            { "union\\s*bank|unionb|\\bubin\\b", "Union Bank" },
            { "indian\\s*bank|indbnk|indnbk", "Indian Bank" },
            { "bank\\s*of\\s*india|boiind|bkofin", "Bank of India" },
            { "bank\\s*of\\s*maharashtra|mahabk|bombnk", "Bank of Maharashtra" },
            { "jio\\s*payments\\s*bank|jiobnk", "Jio Payments Bank" },
            { "equitas|equitb", "Equitas Bank" },
            { "ujjivan|ujjivn", "Ujjivan Bank" },
            { "dcb\\s*bank|dcbbk", "DCB Bank" },
            { "central\\s*bank|centbk", "Central Bank" },
            { "uco\\s*bank|ucobnk", "UCO Bank" },
            { "indian\\s*overseas|\\biob\\b|iobchn", "IOB" },
            { "bandhan|bndhnb", "Bandhan Bank" },
            { "standard\\s*chartered|scbank|scbind", "Standard Chartered" },
            { "hsbc|hsbcin|hsbcbk", "HSBC" },
            { "dbs\\s*bank|dbsbnk|digibk", "DBS Bank" },
            { "onecard", "OneCard" },
            { "american\\s*express|amex|amexin", "Amex" },
            { "airtel\\s*payments\\s*bank|airbnk|apbank", "Airtel Payments Bank" },
            { "india\\s*post\\s*payments\\s*bank|ippbms", "IPPB" },
            { "google\\s*pay|\\bgpay\\b|googlepay|payments-noreply@google\\.com", "Google Pay" },
            { "phonepe|phonpe", "PhonePe" },
            { "paytm\\s*payments\\s*bank|paytmb|pytmbk", "Paytm Payments Bank" },
            { "paytm|pytm", "Paytm" },
            { "amazon\\s*pay|amazonpay", "Amazon Pay" },
            { "cred\\.club|\\bcred\\b", "CRED" },
            { "npci\\.org\\.in|\\bbhim\\b", "BHIM" },
            { "jupiter\\.money|\\bjupiter\\b|jupitr", "Jupiter" },
            { "epifi\\.com|fi\\s*money|fimony", "Fi Money" },
            { "sliceit\\.com|\\bslice\\b", "Slice" },
            { "mobikwik|mobikw", "MobiKwik" },
            { "navi\\.com|\\bnavi\\b", "Navi" }
    };

    private UpiNotificationParser() {}

    /**
     * Parses a fetched email alert after strictly verifying the sender header belongs to a
     * verified Indian bank or official UPI app (blocking all consumer webmail senders).
     */
    public static ParsedUpiNotification parseEmailAlert(
            String fromHeader, String subjectHeader, String bodyPlainText, long timestampMs) {
        if (!EmailMimeExtractor.isVerifiedPaymentEmailHeader(fromHeader, subjectHeader)) {
            return null;
        }
        String safeTitle = ((subjectHeader == null ? "" : subjectHeader.trim())
                + " " + (fromHeader == null ? "" : fromHeader.trim())).trim();
        return parse("com.google.android.gm", safeTitle, bodyPlainText, timestampMs);
    }

    public static String normalizeWhitespace(String raw) {
        if (raw == null) return "";
        return raw
                .replaceAll("[\\u00A0\\u2007\\u202F\\u2009]+", " ")
                .replaceAll("[\\u200B\\uFEFF]", "")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static String stripBankFooter(String text) {
        if (text == null || text.isEmpty()) return "";
        String result = text;
        Matcher footerMatcher = EMAIL_FOOTER_PATTERN.matcher(result);
        if (footerMatcher.find()) {
            String prefix = result.substring(0, footerMatcher.start()).trim();
            // Strip "in case of failed..." only when a confirmed transaction precedes it
            if (prefix.length() >= 20 && !OTP_SECURITY_PATTERN.matcher(prefix).find()) {
                result = prefix;
            }
        }
        Matcher secMatcher = SECURITY_DISCLAIMER_TAIL_PATTERN.matcher(result);
        if (secMatcher.find()) {
            String prefix = result.substring(0, secMatcher.start()).trim();
            if (prefix.length() >= 20
                    && CONFIRMED_TXN_LEAD_PATTERN.matcher(prefix).find()
                    && !OTP_SECURITY_PATTERN.matcher(prefix).find()) {
                result = prefix;
            }
        }
        return result;
    }

    public static ParsedUpiNotification parse(String packageName, String title, String text, long timestamp) {
        return parseWithDiagnostic(packageName, title, text, timestamp).parsed;
    }

    public static ParseDiagnostic parseWithDiagnostic(
            String packageName, String title, String text, long timestamp) {
        UpiAppRegistry.UpiAppInfo appInfo = UpiAppRegistry.getAnyByPackage(packageName);
        if (appInfo == null) {
            return new ParseDiagnostic(null, "not_allowlisted");
        }

        String safeTitle = normalizeWhitespace(title);
        String safeText = normalizeWhitespace(text);
        String combined = normalizeWhitespace(safeTitle + " " + safeText);
        if (combined.isEmpty()) {
            return new ParseDiagnostic(null, "no_match");
        }

        // 1) Hard security/OTP check on title/subject first (always rejects OTP subjects)
        if (OTP_SECURITY_PATTERN.matcher(safeTitle).find()) {
            return new ParseDiagnostic(null, "otp_or_promo");
        }

        // Strip standard bank email/SMS disclaimers/footers BEFORE OTP and non-transaction checks
        // so footers like "Never share your OTP, CVV or UPI PIN" never drop real debit/credit alerts.
        String effectiveText = safeText;
        String effectiveCombined = combined;
        if ("bank_email".equals(appInfo.sourceKind) || "bank_sms_alert".equals(appInfo.sourceKind)) {
            effectiveText = stripBankFooter(safeText);
            String rebuiltCombined = normalizeWhitespace(safeTitle + " " + effectiveText);
            String strippedCombined = stripBankFooter(combined);
            effectiveCombined = strippedCombined.length() < rebuiltCombined.length()
                    ? strippedCombined
                    : rebuiltCombined;
        }

        // Hard security/OTP check (runs on effectiveCombined so real OTPs are always rejected)
        if (OTP_SECURITY_PATTERN.matcher(effectiveCombined).find()) {
            return new ParseDiagnostic(null, "otp_or_promo");
        }

        if (HARD_REJECT_PATTERN.matcher(effectiveCombined).find()) {
            return new ParseDiagnostic(null, "otp_or_promo");
        }
        Matcher promoMatcher = PROMO_PATTERN.matcher(effectiveCombined);
        if (promoMatcher.find()) {
            boolean hasConfirmedLead = CONFIRMED_TXN_LEAD_PATTERN.matcher(effectiveCombined).find();
            if (!hasConfirmedLead || promoMatcher.start() < 35) {
                return new ParseDiagnostic(null, "otp_or_promo");
            }
        }

        // 2) Strict dual gates for email & SMS notification sources
        String resolvedLabel = appInfo.label;
        if ("bank_email".equals(appInfo.sourceKind)) {
            if (!VERIFIED_BANK_ALERT_PATTERN.matcher(combined).find()) {
                return new ParseDiagnostic(null, "sender_unverified");
            }
            if (!BANK_TXN_CONTEXT_PATTERN.matcher(effectiveCombined).find()) {
                return new ParseDiagnostic(null, "no_bank_context");
            }
            String detectedBank = detectBankName(safeTitle, redactInlinePii(combined));
            resolvedLabel = detectedBank != null ? detectedBank + " Email" : "Bank Email";
        } else if ("bank_sms_alert".equals(appInfo.sourceKind)) {
            if (safeTitle.isEmpty()) {
                return new ParseDiagnostic(null, "sender_unverified");
            }
            if (PHONE_NUMBER_SENDER_PATTERN.matcher(safeTitle).matches()) {
                return new ParseDiagnostic(null, "sender_unverified");
            }
            if (DLT_PROMO_SENDER_PATTERN.matcher(safeTitle).matches()) {
                return new ParseDiagnostic(null, "sender_unverified");
            }
            boolean knownBankSender = VERIFIED_BANK_SMS_SENDER_PATTERN.matcher(safeTitle).find()
                    || VERIFIED_BANK_ALERT_PATTERN.matcher(safeTitle).find();
            boolean dltHeaderWithBankBody = DLT_TRANSACTIONAL_HEADER_PATTERN.matcher(safeTitle).matches()
                    && VERIFIED_BANK_ALERT_PATTERN.matcher(safeText).find();
            if (!knownBankSender && !dltHeaderWithBankBody) {
                return new ParseDiagnostic(null, "sender_unverified");
            }
            if (!BANK_TXN_CONTEXT_PATTERN.matcher(effectiveCombined).find()) {
                return new ParseDiagnostic(null, "no_bank_context");
            }
            String detectedBank = detectBankName(safeTitle, redactInlinePii(combined));
            resolvedLabel = detectedBank != null ? detectedBank + " SMS" : "Bank SMS";
        }

        // 3) Amazon Shopping shares package with Amazon Pay — strictly filter out shipping updates
        if (UpiAppRegistry.AMAZON_PACKAGE.equals(packageName)) {
            if (AMAZON_SHIPPING_PATTERN.matcher(effectiveCombined).find()) {
                return new ParseDiagnostic(null, "otp_or_promo");
            }
            if (!AMAZON_PAYMENT_KEYWORD_PATTERN.matcher(effectiveCombined).find()) {
                return new ParseDiagnostic(null, "no_bank_context");
            }
        }

        // 4) Strip trailing balance clauses and PII tokens before extraction
        String scrubbed = redactInlinePii(BALANCE_CLAUSE_PATTERN.matcher(effectiveCombined).replaceAll(""));
        if (scrubbed.isEmpty()) {
            return new ParseDiagnostic(null, "no_amount");
        }

        // 5) Extract amount (no minimum floor — tracks ₹1 to ₹10,000,000 including <= ₹500)
        Matcher amountMatcher = AMOUNT_PATTERN.matcher(scrubbed);
        if (!amountMatcher.find()) {
            amountMatcher = AMOUNT_SUFFIX_PATTERN.matcher(scrubbed);
            if (!amountMatcher.find()) {
                if ("upi_app".equals(appInfo.sourceKind)) {
                    return new ParseDiagnostic(null, "no_amount");
                }
                amountMatcher = AMOUNT_VERB_FALLBACK_PATTERN.matcher(scrubbed);
                if (!amountMatcher.find()) {
                    return new ParseDiagnostic(null, "no_amount");
                }
            }
        }
        double amount;
        try {
            amount = Double.parseDouble(amountMatcher.group(1).replace(",", ""));
        } catch (NumberFormatException e) {
            return new ParseDiagnostic(null, "no_amount");
        }
        if (Double.isNaN(amount) || Double.isInfinite(amount) || amount <= 0.0 || amount > MAX_AMOUNT) {
            return new ParseDiagnostic(null, "no_amount");
        }
        amount = Math.round(amount * 100.0) / 100.0;

        // 6) Classify direction (explicit income -> explicit debit -> income -> expense)
        String type = null;
        if (EXPLICIT_INCOME_LEAD_PATTERN.matcher(scrubbed).find()) {
            type = "income";
        } else if (EXPLICIT_DEBIT_LEAD_PATTERN.matcher(scrubbed).find()) {
            type = "expense";
        } else if (INCOME_PATTERN.matcher(scrubbed).find()) {
            type = "income";
        } else if (EXPENSE_PATTERN.matcher(scrubbed).find()) {
            type = "expense";
        }
        if (type == null) {
            return new ParseDiagnostic(null, "no_verb");
        }

        // 7) Extract and PII-redact counterparty/merchant name (supports both merchant & P2P)
        String bodyScrubbed = redactInlinePii(BALANCE_CLAUSE_PATTERN.matcher(effectiveText).replaceAll(""));
        String merchant = extractCounterparty(scrubbed, safeTitle, bodyScrubbed, type, appInfo.sourceKind);
        if (merchant.isEmpty()) {
            if (!"upi_app".equals(appInfo.sourceKind)) {
                if (effectiveCombined.toLowerCase(Locale.US).contains("upi")) {
                    merchant = "income".equals(type) ? "UPI Transfer Received" : "UPI Payment";
                } else {
                    merchant = "income".equals(type) ? "Bank Transfer Received" : "Bank Payment";
                }
            } else {
                merchant = "income".equals(type) ? "UPI Transfer Received" : "UPI Payment";
            }
        }

        // 8) Classify party type (merchant vs peer-to-peer person)
        String partyType = classifyPartyType(merchant, scrubbed);

        // 9) Deterministic 2-minute bucket SHA-256 fingerprint + cross-source key
        long bucket = timestamp / DEDUPE_BUCKET_MS;
        String fingerprintInput = String.format(
                Locale.US,
                "%s|%s|%.2f|%s|%d",
                packageName,
                type,
                amount,
                merchant.toLowerCase(Locale.US),
                bucket);
        String fingerprint = sha256Hex(fingerprintInput);
        String crossSourceKey = String.format(Locale.US, "%s|%.2f", type, amount);

        ParsedUpiNotification parsed = new ParsedUpiNotification(
                amount,
                type,
                merchant,
                partyType,
                appInfo.id,
                resolvedLabel,
                packageName,
                appInfo.sourceKind,
                timestamp,
                fingerprint,
                crossSourceKey);
        return new ParseDiagnostic(parsed, "captured");
    }

    private static String detectBankName(String title, String scrubbedCombined) {
        if (title != null && !title.isEmpty()) {
            for (String[] entry : BANK_NAME_PATTERNS) {
                if (Pattern.compile(entry[0], Pattern.CASE_INSENSITIVE).matcher(title).find()) {
                    return entry[1];
                }
            }
        }
        for (String[] entry : BANK_NAME_PATTERNS) {
            if (Pattern.compile(entry[0], Pattern.CASE_INSENSITIVE).matcher(scrubbedCombined).find()) {
                return entry[1];
            }
        }
        return null;
    }

    private static String extractCounterparty(
            String scrubbed,
            String title,
            String bodyScrubbed,
            String type,
            String sourceKind) {
        String titleClean = BALANCE_CLAUSE_PATTERN.matcher(title == null ? "" : title).replaceAll("").trim();
        String[] sources = bodyScrubbed.isEmpty()
                ? new String[] { scrubbed }
                : new String[] { bodyScrubbed, titleClean, scrubbed };

        // Check UPI slash info first (e.g. "Info: UPI/P2M/700123456789/SWIGGY" or "Info: UPI/ZOMATO.")
        for (String source : sources) {
            if (source == null || source.isEmpty()) continue;
            Matcher slashMatcher = UPI_SLASH_INFO_PATTERN.matcher(source);
            if (slashMatcher.find()) {
                String candidate = sanitizePartyName(slashMatcher.group(1));
                if (isValidPartyName(candidate)) {
                    return candidate;
                }
            }
        }

        Pattern[] patterns = "income".equals(type) ? INCOME_PARTY_PATTERNS : EXPENSE_PARTY_PATTERNS;
        for (String source : sources) {
            if (source == null || source.isEmpty()) continue;
            for (Pattern pattern : patterns) {
                Matcher m = pattern.matcher(source);
                if (m.find()) {
                    String candidate = sanitizePartyName(m.group(1));
                    if (isValidPartyName(candidate)) {
                        return candidate;
                    }
                }
            }
        }

        // Skip raw title fallback for bank apps & email clients so "HDFC Bank InstaAlerts" / "Gmail"
        // is never misclassified as a merchant name.
        if ("upi_app".equals(sourceKind)
                && !titleClean.isEmpty()
                && !AMOUNT_PATTERN.matcher(titleClean).find()
                && titleClean.length() <= 40) {
            String candidate = sanitizePartyName(titleClean);
            if (isValidPartyName(candidate)
                    && !candidate.toLowerCase(Locale.US).contains("payment")
                    && !candidate.toLowerCase(Locale.US).contains("money")) {
                return candidate;
            }
        }

        return "";
    }

    private static String redactInlinePii(String raw) {
        if (raw == null) return "";
        String cleaned = VPA_PATTERN.matcher(raw).replaceAll(" ");
        cleaned = ACCOUNT_PATTERN.matcher(cleaned).replaceAll(" ");
        cleaned = MASKED_ACCT_PATTERN.matcher(cleaned).replaceAll(" ");
        cleaned = UTR_REF_PATTERN.matcher(cleaned).replaceAll(" ");
        cleaned = LONG_DIGITS_PATTERN.matcher(cleaned).replaceAll(" ");
        return cleaned.replaceAll("\\s+", " ").trim();
    }

    public static String sanitizePartyName(String raw) {
        if (raw == null) return "";
        String cleaned = redactInlinePii(raw);
        cleaned = cleaned.replaceAll("[^A-Za-z0-9 .&'\\-]", " ");
        cleaned = cleaned.replaceAll("\\s+", " ").trim();
        cleaned = cleaned.replaceAll("^[.,\\-\\s]+|[.,\\-\\s]+$", "");
        if (cleaned.length() > 48) {
            cleaned = cleaned.substring(0, 48).trim();
        }
        return cleaned;
    }

    private static boolean isValidPartyName(String candidate) {
        if (candidate == null || candidate.length() < 2) return false;
        if (NON_MEANINGFUL_PARTY_PATTERN.matcher(candidate).matches()) return false;
        return !candidate.matches("^[\\d\\s]+$");
    }

    private static String classifyPartyType(String merchant, String fullScrubbed) {
        if (merchant.equals("UPI Transfer Received")
                || merchant.equals("UPI Payment")
                || merchant.equals("Bank Transfer Received")
                || merchant.equals("Bank Payment")) {
            return "person";
        }
        if (MERCHANT_HINT_PATTERN.matcher(merchant).find()) {
            return "merchant";
        }
        String lower = fullScrubbed.toLowerCase(Locale.US);
        if (lower.contains("paid at ")
                || lower.contains("bill paid")
                || lower.contains("recharge successful")
                || lower.contains("order ")
                || lower.contains("upi/p2m")) {
            return "merchant";
        }
        return "person";
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b & 0xff));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            return Integer.toHexString(input.hashCode());
        }
    }
}
