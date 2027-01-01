package com.expense_buddy.app.upi;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java stateless parser for UPI payment notifications (both merchant and peer-to-peer).
 * Uses only java.* APIs so it can be unit-tested directly on the JVM without Android mocks.
 *
 * Security guarantees:
 * - Rejects OTP/PIN/security/login alerts immediately before extraction.
 * - Rejects failed, declined, pending collect requests, mandates, and promotional notifications.
 * - Strips balance clauses (Avl Bal / Available Balance) so balances are never logged as spends.
 * - Redacts VPAs, 10+ digit phone/account/UTR numbers, and bank account suffixes from counterparty text.
 * - Never stores or returns the raw notification text.
 */
public final class UpiNotificationParser {

    public static final class ParsedUpiNotification {
        public final double amount;
        public final String type; // "expense" or "income"
        public final String merchant; // sanitized merchant or peer name
        public final String partyType; // "merchant" or "person"
        public final String upiAppId;
        public final String upiAppLabel;
        public final String upiPackage;
        public final long timestamp;
        public final String fingerprint;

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
            this.amount = amount;
            this.type = type;
            this.merchant = merchant;
            this.partyType = partyType;
            this.upiAppId = upiAppId;
            this.upiAppLabel = upiAppLabel;
            this.upiPackage = upiPackage;
            this.timestamp = timestamp;
            this.fingerprint = fingerprint;
        }
    }

    private static final double MAX_AMOUNT = 10_000_000.0;
    private static final long DEDUPE_BUCKET_MS = 120_000L; // 2-minute bucket

    private static final Pattern OTP_SECURITY_PATTERN = Pattern.compile(
            "\\b(otp|one[\\s-]?time[\\s-]?pass(word|code)?|verification\\s*code|passcode|mpin|upi\\s*pin|cvv|pin\\s*reset|login\\s*alert|sign[\\s-]?in|security\\s*code|do\\s*not\\s*share)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern NON_TRANSACTION_PATTERN = Pattern.compile(
            "\\b(failed|declined|unsuccessful|rejected|expired|cancelled|canceled|requested|requesting|collect\\s*request|pay\\s*request|cashback\\s*offer|scratch\\s*card|win\\s*up\\s*to|get\\s*up\\s*to|earn\\s*cashback|win\\s*cashback|offer|voucher|coupon|reminder|due\\s*soon|autopay\\s*setup|mandate\\s*created|pending\\s*approval)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern AMAZON_SHIPPING_PATTERN = Pattern.compile(
            "\\b(shipped|delivered|out\\s*for\\s*delivery|arriving|dispatched|order\\s*confirmed|package|tracking|expected\\s*by)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern AMAZON_PAYMENT_KEYWORD_PATTERN = Pattern.compile(
            "\\b(amazon\\s*pay|upi|paid|debited|received|credited|refund|refunded)\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern BALANCE_CLAUSE_PATTERN = Pattern.compile(
            "(?i)(?:avl\\.?\\s*bal(?:ance)?|available\\s*bal(?:ance)?|a/c\\s*bal(?:ance)?|bal(?:ance)?\\s*(?:is|:)).*$");

    private static final Pattern AMOUNT_PATTERN = Pattern.compile(
            "(?i)(?:₹|rs\\.?|inr)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)");

    // Check income patterns before expense so "Rahul paid you ₹500" classifies as income.
    private static final Pattern INCOME_PATTERN = Pattern.compile(
            "\\b(paid\\s+you|sent\\s+you|transferred\\s+you|received|credited|refund|refunded|cashback\\s+credited|cashback\\s+received|got\\s+(?:₹|rs\\.?|inr))\\b",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern EXPENSE_PATTERN = Pattern.compile(
            "\\b(paid|sent|debited|spent|transferred|charged|bill\\s+paid|recharge\\s+successful|payment\\s+of|you\\s+paid|you\\s+sent|money\\s+sent|auto[\\s-]?paid)\\b",
            Pattern.CASE_INSENSITIVE);

    // Counterparty extraction patterns (ordered from most specific to fallback)
    private static final Pattern[] INCOME_PARTY_PATTERNS = new Pattern[] {
            Pattern.compile("^([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)\\s+(?:paid|sent|transferred)\\s+you\\b", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\b(?:from|by)\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|to|for|at|ref|utr|upi|in|with|\\.|,|!|\\-)|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("^([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)\\s+refunded\\b", Pattern.CASE_INSENSITIVE)
    };

    private static final Pattern[] EXPENSE_PARTY_PATTERNS = new Pattern[] {
            Pattern.compile("\\b(?:to|at)\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|from|for|ref|utr|upi|in|with|is|was|successful|completed|\\.|,|!|\\-)|$)", Pattern.CASE_INSENSITIVE),
            Pattern.compile("\\bfor\\s+([A-Za-z][A-Za-z0-9 .&'\\-]{1,60}?)(?:\\s+(?:on|via|using|through|ref|utr|upi|\\.|,|!)|$)", Pattern.CASE_INSENSITIVE)
    };

    // PII redaction patterns
    private static final Pattern VPA_PATTERN = Pattern.compile("[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+");
    private static final Pattern ACCOUNT_PATTERN = Pattern.compile(
            "(?i)\\b(?:a/c|acct|account)\\s*(?:no\\.?|number)?\\s*[:#-]?\\s*[x*\\d]+\\b");
    private static final Pattern UTR_REF_PATTERN = Pattern.compile(
            "(?i)\\b(?:utr|ref(?:erence)?|txn\\s*id|upi\\s*ref)\\s*[:#-]?\\s*[a-z0-9]+\\b");
    private static final Pattern LONG_DIGITS_PATTERN = Pattern.compile("\\b\\d{10,}\\b");
    private static final Pattern NON_MEANINGFUL_PARTY_PATTERN = Pattern.compile(
            "^(?:you|your|account|bank|upi|google\\s*pay|phonepe|paytm|bhim|cred|amazon\\s*pay|money|payment|rs|inr|₹|successful|completed|wallet)$",
            Pattern.CASE_INSENSITIVE);

    private static final Pattern MERCHANT_HINT_PATTERN = Pattern.compile(
            "\\b(pvt|ltd|llp|inc|corp|store|mart|supermarket|grocery|groceries|foods?|restaurant|cafe|coffee|bakery|kitchen|biryani|pizza|burger|hotel|resorts?|pharmacy|medical|chemist|hospital|clinic|diagnostics|labs?|services?|solutions?|technologies|tech|traders|enterprises|motors|fuels?|petrol|diesel|telecom|broadband|electricity|power|gas|water|airlines?|railways?|metro|cabs?|travels?|cinema|cinemas|movies?|theater|theatre|subscription|studios?|swiggy|zomato|blinkit|zepto|instamart|bigbasket|dmart|dominos|kfc|mcdonalds|starbucks|uber|ola|rapido|irctc|makemytrip|goibibo|redbus|amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance|tata|jio|airtel|vodafone|bsnl|bescom|netflix|spotify|hotstar|prime|bookmyshow|apollo|pharmeasy|1mg|medplus|cult\\.?fit|cred|bill|recharge)\\b",
            Pattern.CASE_INSENSITIVE);

    private UpiNotificationParser() {}

    public static ParsedUpiNotification parse(String packageName, String title, String text, long timestamp) {
        UpiAppRegistry.UpiAppInfo appInfo = UpiAppRegistry.getByPackage(packageName);
        if (appInfo == null) return null;

        String safeTitle = title == null ? "" : title.trim();
        String safeText = text == null ? "" : text.trim();
        String combined = (safeTitle + " " + safeText).replaceAll("\\s+", " ").trim();
        if (combined.isEmpty()) return null;

        // 1) Hard security/OTP and non-transaction rejection FIRST
        if (OTP_SECURITY_PATTERN.matcher(combined).find()) return null;
        if (NON_TRANSACTION_PATTERN.matcher(combined).find()) return null;

        // 2) Amazon Shopping shares package with Amazon Pay — strictly filter out shipping updates
        if (UpiAppRegistry.AMAZON_PACKAGE.equals(packageName)) {
            if (AMAZON_SHIPPING_PATTERN.matcher(combined).find()) return null;
            if (!AMAZON_PAYMENT_KEYWORD_PATTERN.matcher(combined).find()) return null;
        }

        // 3) Strip trailing balance clauses and PII tokens before extraction
        String scrubbed = redactInlinePii(BALANCE_CLAUSE_PATTERN.matcher(combined).replaceAll(""));
        if (scrubbed.isEmpty()) return null;

        // 4) Extract amount
        Matcher amountMatcher = AMOUNT_PATTERN.matcher(scrubbed);
        if (!amountMatcher.find()) return null;
        double amount;
        try {
            amount = Double.parseDouble(amountMatcher.group(1).replace(",", ""));
        } catch (NumberFormatException e) {
            return null;
        }
        if (Double.isNaN(amount) || Double.isInfinite(amount) || amount <= 0.0 || amount > MAX_AMOUNT) {
            return null;
        }
        amount = Math.round(amount * 100.0) / 100.0;

        // 5) Classify direction (check income first so "Rahul paid you ₹500" -> income)
        String type = null;
        if (INCOME_PATTERN.matcher(scrubbed).find()) {
            type = "income";
        } else if (EXPENSE_PATTERN.matcher(scrubbed).find()) {
            type = "expense";
        }
        if (type == null) return null;

        // 6) Extract and PII-redact counterparty/merchant name (supports both merchant & P2P)
        String bodyScrubbed = redactInlinePii(BALANCE_CLAUSE_PATTERN.matcher(safeText).replaceAll(""));
        String merchant = extractCounterparty(scrubbed, safeTitle, bodyScrubbed, type);
        if (merchant.isEmpty()) {
            merchant = "income".equals(type) ? "UPI Transfer Received" : "UPI Payment";
        }

        // 7) Classify party type (merchant vs peer-to-peer person)
        String partyType = classifyPartyType(merchant, scrubbed);

        // 8) Deterministic 2-minute bucket SHA-256 fingerprint for deduplication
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

        return new ParsedUpiNotification(
                amount,
                type,
                merchant,
                partyType,
                appInfo.id,
                appInfo.label,
                packageName,
                timestamp,
                fingerprint);
    }

    private static String extractCounterparty(String scrubbed, String title, String bodyScrubbed, String type) {
        String titleClean = BALANCE_CLAUSE_PATTERN.matcher(title == null ? "" : title).replaceAll("").trim();
        Pattern[] patterns = "income".equals(type) ? INCOME_PARTY_PATTERNS : EXPENSE_PARTY_PATTERNS;

        String[] sources = bodyScrubbed.isEmpty() ? new String[] { scrubbed } : new String[] { bodyScrubbed, titleClean, scrubbed };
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

        // Fallback: check title for simple P2P titles like "Rahul Sharma" or "Swiggy"
        if (!titleClean.isEmpty()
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
        if (merchant.equals("UPI Transfer Received") || merchant.equals("UPI Payment")) {
            return "person";
        }
        if (MERCHANT_HINT_PATTERN.matcher(merchant).find()) {
            return "merchant";
        }
        if (fullScrubbed.toLowerCase(Locale.US).contains("paid at ")
                || fullScrubbed.toLowerCase(Locale.US).contains("bill paid")
                || fullScrubbed.toLowerCase(Locale.US).contains("recharge successful")
                || fullScrubbed.toLowerCase(Locale.US).contains("order ")) {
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
