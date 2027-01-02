package com.expense_buddy.app.upi;

import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java MIME / RFC 2047 / RFC 2822 extractor and strict payment-sender header filter.
 * API 24+ safe (uses only java.* without java.time.* or java.util.Base64).
 */
public final class EmailMimeExtractor {

    public static final class ParsedHeaders {
        public final String from;
        public final String subject;
        public final String dateHeader;
        public final String contentType;
        public final String transferEncoding;
        public final long timestampMs;

        public ParsedHeaders(
                String from,
                String subject,
                String dateHeader,
                String contentType,
                String transferEncoding,
                long timestampMs) {
            this.from = from;
            this.subject = subject;
            this.dateHeader = dateHeader;
            this.contentType = contentType;
            this.transferEncoding = transferEncoding;
            this.timestampMs = timestampMs;
        }
    }

    private static final int[] B64_TABLE = new int[128];
    static {
        for (int i = 0; i < B64_TABLE.length; i++) B64_TABLE[i] = -1;
        String alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for (int i = 0; i < alpha.length(); i++) B64_TABLE[alpha.charAt(i)] = i;
    }

    private static final Pattern HEADER_UNFOLD_PATTERN = Pattern.compile("\\r?\\n[ \\t]+");
    private static final Pattern ENCODED_WORD_PATTERN =
            Pattern.compile("=\\?([^?\\s]+)\\?([BbQq])\\?([^?\\s]*)\\?=");
    private static final Pattern ADJACENT_WORDS_PATTERN =
            Pattern.compile("(\\?=)[ \\t\\r\\n]+(=\\?)");
    private static final Pattern EMAIL_DOMAIN_PATTERN =
            Pattern.compile("[a-zA-Z0-9._%+\\-]+@([a-zA-Z0-9.\\-]+)");
    private static final Pattern BOUNDARY_PATTERN =
            Pattern.compile("boundary\\s*=\\s*(?:\"([^\"]+)\"|([^;\\s]+))", Pattern.CASE_INSENSITIVE);
    private static final Pattern CHARSET_PATTERN =
            Pattern.compile("charset\\s*=\\s*(?:\"([^\"]+)\"|([^;\\s]+))", Pattern.CASE_INSENSITIVE);
    private static final Pattern STYLE_SCRIPT_PATTERN =
            Pattern.compile("(?is)<(style|script)[^>]*>.*?</\\1>");
    private static final Pattern HTML_BLOCK_BREAK_PATTERN =
            Pattern.compile("(?i)</?(?:br|p|div|tr|td|li|h[1-6])[^>]*>");
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("<[^>]+>");
    private static final Pattern DATE_COMMENT_PATTERN = Pattern.compile("\\s*\\([^)]*\\)\\s*$");
    private static final Pattern DATE_TZ_ABBR_PATTERN = Pattern.compile("\\s+(UTC|GMT|IST)$", Pattern.CASE_INSENSITIVE);

    private static final String[] CONSUMER_WEBMAIL_DOMAINS = new String[] {
            "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "ymail.com",
            "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com",
            "aol.com", "proton.me", "protonmail.com", "zohomail.in", "zohomail.com", "zoho.com",
            "zoho.in", "rediffmail.com", "gmx.com", "mail.com"
    };

    private static final Pattern BANK_SENDER_DOMAIN_PATTERN = Pattern.compile(
            "(?i)(?:\\.bank\\.in$|hdfcbank|icicibank|sbi\\.co\\.in|sbi\\.bank\\.in|statebank|sbicard|axisbank|kotak|idfcfirstbank|idfcfirst|idfcbank|indusind|canarabank|bankofbaroda|bobfinancial|pnb\\.co\\.in|pnbindia|federalbank|yesbank|aubank|rblbank|unionbankofindia|indianbank|bankofindia|mahabank|bankofmaharashtra|jiopaymentsbank|equitasbank|ujjivan|dcbbank|tmbnet|csb\\.co\\.in|jkbank|psbindia|centralbank|ucobank|iob\\.in|southindianbank|kvbmail|ktkbank|cityunionbank|bandhanbank|\\bsc\\.com$|hsbc|dbs\\.com|airtelbank|paytmbank|ippbonline|getonecard|aexp\\.com|americanexpress)");

    private static final Pattern UPI_APP_DOMAIN_PATTERN = Pattern.compile(
            "(?i)(?:googlepay|phonepe\\.com|phonepe\\.in|paytm\\.com|paytm\\.in|amazonpay\\.in|cred\\.club|bharatpe\\.com|npci\\.org\\.in|jupiter\\.money|epifi\\.com|sliceit\\.com|mobikwik\\.com|navi\\.com)");

    private static final Pattern GOOGLE_PAYMENT_SENDER_PATTERN = Pattern.compile(
            "(?i)(?:payments-noreply@google\\.com|noreply-googlepay@google\\.com|googlepay-noreply@google\\.com)");

    private static final Pattern GOOGLE_PAY_CONTEXT_PATTERN = Pattern.compile(
            "(?i)(?:google\\s*pay|\\bgpay\\b|upi)");

    private static final Pattern AMAZON_PAY_CONTEXT_PATTERN = Pattern.compile(
            "(?i)(?:amazon\\s*pay|\\bupi\\b|paid|debited|refund|credited)");

    private EmailMimeExtractor() {}

    public static byte[] decodeBase64(String input) {
        if (input == null || input.isEmpty()) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream((input.length() * 3) / 4 + 4);
        int buf = 0;
        int bits = 0;
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            if (c == '=') break;
            if (c >= 128) continue;
            int val = B64_TABLE[c];
            if (val < 0) continue; // ignore whitespace / non-base64 chars
            buf = (buf << 6) | val;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.write((buf >> bits) & 0xFF);
            }
        }
        return out.toByteArray();
    }

    public static String decodeQuotedPrintable(String input, Charset charset) {
        if (input == null || input.isEmpty()) return "";
        String cleaned = input.replaceAll("=\\r?\\n", "");
        Charset target = charset != null ? charset : StandardCharsets.UTF_8;
        ByteArrayOutputStream out = new ByteArrayOutputStream(cleaned.length());
        for (int i = 0; i < cleaned.length(); i++) {
            char c = cleaned.charAt(i);
            if (c == '=' && i + 2 < cleaned.length()) {
                int h1 = Character.digit(cleaned.charAt(i + 1), 16);
                int h2 = Character.digit(cleaned.charAt(i + 2), 16);
                if (h1 >= 0 && h2 >= 0) {
                    out.write((h1 << 4) | h2);
                    i += 2;
                    continue;
                }
            }
            out.write((byte) (c & 0xFF));
        }
        return new String(out.toByteArray(), target);
    }

    private static Charset resolveCharset(String name) {
        if (name == null || name.trim().isEmpty()) return StandardCharsets.UTF_8;
        try {
            return Charset.forName(name.trim());
        } catch (Exception ignored) {
            return StandardCharsets.UTF_8;
        }
    }

    public static String decodeHeaderValue(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String unfolded = HEADER_UNFOLD_PATTERN.matcher(raw).replaceAll(" ").trim();
        // Join adjacent RFC 2047 encoded words so multi-byte UTF-8 sequences stay intact
        unfolded = ADJACENT_WORDS_PATTERN.matcher(unfolded).replaceAll("$1$2");

        Matcher m = ENCODED_WORD_PATTERN.matcher(unfolded);
        StringBuffer sb = new StringBuffer();
        ByteArrayOutputStream pendingUtf8 = new ByteArrayOutputStream();
        Charset pendingCharset = null;
        int lastEnd = 0;

        while (m.find()) {
            String between = unfolded.substring(lastEnd, m.start());
            if (!between.isEmpty()) {
                flushEncodedBytes(sb, pendingUtf8, pendingCharset);
                pendingCharset = null;
                sb.append(between);
            }
            Charset cs = resolveCharset(m.group(1));
            String enc = m.group(2).toUpperCase(Locale.US);
            String payload = m.group(3);
            byte[] decoded;
            if ("B".equals(enc)) {
                decoded = decodeBase64(payload);
            } else {
                String q = payload.replace('_', ' ');
                ByteArrayOutputStream qBytes = new ByteArrayOutputStream(q.length());
                for (int i = 0; i < q.length(); i++) {
                    char ch = q.charAt(i);
                    if (ch == '=' && i + 2 < q.length()) {
                        int d1 = Character.digit(q.charAt(i + 1), 16);
                        int d2 = Character.digit(q.charAt(i + 2), 16);
                        if (d1 >= 0 && d2 >= 0) {
                            qBytes.write((d1 << 4) | d2);
                            i += 2;
                            continue;
                        }
                    }
                    qBytes.write((byte) (ch & 0xFF));
                }
                decoded = qBytes.toByteArray();
            }
            if (pendingCharset != null && !pendingCharset.equals(cs)) {
                flushEncodedBytes(sb, pendingUtf8, pendingCharset);
            }
            pendingCharset = cs;
            pendingUtf8.write(decoded, 0, decoded.length);
            lastEnd = m.end();
        }

        flushEncodedBytes(sb, pendingUtf8, pendingCharset);
        if (lastEnd < unfolded.length()) {
            sb.append(unfolded.substring(lastEnd));
        }
        return sb.toString().replaceAll("\\s+", " ").trim();
    }

    private static void flushEncodedBytes(StringBuffer sb, ByteArrayOutputStream bytes, Charset cs) {
        if (bytes.size() == 0) return;
        Charset target = cs != null ? cs : StandardCharsets.UTF_8;
        sb.append(new String(bytes.toByteArray(), target));
        bytes.reset();
    }

    public static Map<String, String> parseHeaderMap(String rawHeaders) {
        Map<String, String> map = new LinkedHashMap<>();
        if (rawHeaders == null || rawHeaders.isEmpty()) return map;
        String unfolded = HEADER_UNFOLD_PATTERN.matcher(rawHeaders).replaceAll(" ");
        String[] lines = unfolded.split("\\r?\\n");
        for (String line : lines) {
            int colon = line.indexOf(':');
            if (colon <= 0) continue;
            String key = line.substring(0, colon).trim().toLowerCase(Locale.US);
            String val = line.substring(colon + 1).trim();
            if (!map.containsKey(key)) {
                map.put(key, val);
            }
        }
        return map;
    }

    public static ParsedHeaders parseHeaders(String rawHeaders) {
        return parseHeaders(rawHeaders, null);
    }

    public static ParsedHeaders parseHeaders(String rawHeaders, String internalDate) {
        Map<String, String> map = parseHeaderMap(rawHeaders);
        String from = decodeHeaderValue(map.get("from"));
        String subject = decodeHeaderValue(map.get("subject"));
        String dateHeader = map.get("date") == null ? "" : map.get("date").trim();
        String contentType = map.get("content-type") == null ? "" : map.get("content-type").trim();
        String transferEncoding = map.get("content-transfer-encoding") == null
                ? ""
                : map.get("content-transfer-encoding").trim().toLowerCase(Locale.US);
        long ts = parseEmailTimestamp(dateHeader, internalDate);
        return new ParsedHeaders(from, subject, dateHeader, contentType, transferEncoding, ts);
    }

    public static long parseEmailTimestamp(String dateHeader, String internalDate) {
        long fromInternal = tryParseDate(internalDate, new String[] {
                "d-MMM-yyyy HH:mm:ss Z",
                "dd-MMM-yyyy HH:mm:ss Z"
        });
        if (fromInternal > 0) return fromInternal;

        if (dateHeader != null && !dateHeader.trim().isEmpty()) {
            String cleaned = DATE_COMMENT_PATTERN.matcher(dateHeader.trim()).replaceAll("");
            Matcher abbr = DATE_TZ_ABBR_PATTERN.matcher(cleaned);
            if (abbr.find()) {
                String tz = abbr.group(1).toUpperCase(Locale.US);
                cleaned = abbr.replaceAll("IST".equals(tz) ? " +0530" : " +0000");
            }
            long parsed = tryParseDate(cleaned, new String[] {
                    "EEE, d MMM yyyy HH:mm:ss Z",
                    "EEE, dd MMM yyyy HH:mm:ss Z",
                    "d MMM yyyy HH:mm:ss Z",
                    "dd MMM yyyy HH:mm:ss Z",
                    "EEE, d MMM yyyy HH:mm:ss",
                    "d MMM yyyy HH:mm:ss"
            });
            if (parsed > 0) return parsed;
        }
        return 0L;
    }

    private static long tryParseDate(String value, String[] patterns) {
        if (value == null || value.trim().isEmpty()) return 0L;
        String trimmed = value.trim();
        for (String p : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(p, Locale.US);
                sdf.setLenient(true);
                if (!p.contains("Z")) {
                    sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                }
                Date d = sdf.parse(trimmed);
                if (d != null) return d.getTime();
            } catch (ParseException ignored) {
                // try next pattern
            }
        }
        return 0L;
    }

    public static boolean isVerifiedPaymentEmailHeader(String from, String subject) {
        String safeFrom = from == null ? "" : from.trim();
        String safeSubject = subject == null ? "" : subject.trim();
        if (safeFrom.isEmpty()) return false;

        Matcher m = EMAIL_DOMAIN_PATTERN.matcher(safeFrom);
        if (!m.find()) return false;
        String domain = m.group(1).toLowerCase(Locale.US);

        // Hard consumer webmail block — personal emails are NEVER body-fetched
        for (String consumer : CONSUMER_WEBMAIL_DOMAINS) {
            if (domain.equals(consumer) || domain.endsWith("." + consumer)) {
                return false;
            }
        }

        if (BANK_SENDER_DOMAIN_PATTERN.matcher(domain).find()) {
            return true;
        }
        if (UPI_APP_DOMAIN_PATTERN.matcher(domain).find()) {
            return true;
        }
        String lowerFrom = safeFrom.toLowerCase(Locale.US);
        String combined = (safeFrom + " " + safeSubject).toLowerCase(Locale.US);
        if (GOOGLE_PAYMENT_SENDER_PATTERN.matcher(lowerFrom).find()) {
            return true;
        }
        if ((domain.equals("google.com") || domain.endsWith(".google.com"))
                && GOOGLE_PAY_CONTEXT_PATTERN.matcher(combined).find()) {
            return true;
        }
        if ((domain.equals("amazon.in") || domain.endsWith(".amazon.in"))
                && AMAZON_PAY_CONTEXT_PATTERN.matcher(combined).find()) {
            return true;
        }
        return false;
    }

    private static final Pattern PAYMENT_SIGNAL_PATTERN = Pattern.compile(
            "(?i)(?:₹|rs\\.?|inr|upi|debited|credited|paid|sent|trf|transfer|amount|txn)");

    public static boolean hasPaymentSignal(String text) {
        if (text == null || text.isEmpty()) return false;
        boolean hasDigit = false;
        for (int i = 0; i < text.length(); i++) {
            if (Character.isDigit(text.charAt(i))) {
                hasDigit = true;
                break;
            }
        }
        return hasDigit && PAYMENT_SIGNAL_PATTERN.matcher(text).find();
    }

    public static String extractPlainText(String rawRfc822) {
        if (rawRfc822 == null || rawRfc822.isEmpty()) return "";
        String[] split = splitHeadersAndBody(rawRfc822);
        Map<String, String> headers = parseHeaderMap(split[0]);
        String contentType = headers.get("content-type") == null ? "text/plain" : headers.get("content-type");
        String transferEncoding = headers.get("content-transfer-encoding") == null
                ? ""
                : headers.get("content-transfer-encoding").trim().toLowerCase(Locale.US);

        StringBuilder plain = new StringBuilder();
        StringBuilder html = new StringBuilder();
        collectTextParts(contentType, transferEncoding, split[1], plain, html, 0);

        String plainStr = plain.toString().trim();
        if (!plainStr.isEmpty() && hasPaymentSignal(plainStr)) {
            return plainStr.replaceAll("\\s+", " ").trim();
        }
        String htmlStr = stripHtml(html.toString()).trim();
        String best = !htmlStr.isEmpty()
                ? (plainStr.isEmpty() ? htmlStr : plainStr + " " + htmlStr)
                : plainStr;
        return best.replaceAll("\\s+", " ").trim();
    }

    private static String[] splitHeadersAndBody(String raw) {
        int idx = raw.indexOf("\r\n\r\n");
        if (idx >= 0) {
            return new String[] { raw.substring(0, idx), raw.substring(idx + 4) };
        }
        idx = raw.indexOf("\n\n");
        if (idx >= 0) {
            return new String[] { raw.substring(0, idx), raw.substring(idx + 2) };
        }
        return new String[] { "", raw };
    }

    private static void collectTextParts(
            String contentType,
            String transferEncoding,
            String body,
            StringBuilder plain,
            StringBuilder html,
            int depth) {
        if (body == null || body.isEmpty() || depth > 5) return;
        String lowerCt = contentType.toLowerCase(Locale.US);

        if (lowerCt.contains("multipart/")) {
            Matcher bm = BOUNDARY_PATTERN.matcher(contentType);
            if (!bm.find()) return;
            String boundary = bm.group(1) != null ? bm.group(1) : bm.group(2);
            if (boundary == null || boundary.isEmpty()) return;
            String delim = "--" + boundary;
            String[] sections = body.split(Pattern.quote(delim));
            for (int i = 1; i < sections.length; i++) {
                String section = sections[i];
                if (section.startsWith("--")) break;
                if (section.startsWith("\r\n")) section = section.substring(2);
                else if (section.startsWith("\n")) section = section.substring(1);
                String[] partSplit = splitHeadersAndBody(section);
                Map<String, String> partHeaders = parseHeaderMap(partSplit[0]);
                String partCt = partHeaders.get("content-type") == null ? "text/plain" : partHeaders.get("content-type");
                String partEnc = partHeaders.get("content-transfer-encoding") == null
                        ? ""
                        : partHeaders.get("content-transfer-encoding").trim().toLowerCase(Locale.US);
                String disp = partHeaders.get("content-disposition") == null
                        ? ""
                        : partHeaders.get("content-disposition").toLowerCase(Locale.US);
                if (disp.contains("attachment")) continue;
                collectTextParts(partCt, partEnc, partSplit[1], plain, html, depth + 1);
            }
            return;
        }

        // Skip binary/non-text parts
        if (!lowerCt.contains("text/plain") && !lowerCt.contains("text/html") && lowerCt.contains("/")) {
            return;
        }

        Charset cs = StandardCharsets.UTF_8;
        Matcher cm = CHARSET_PATTERN.matcher(contentType);
        if (cm.find()) {
            String csName = cm.group(1) != null ? cm.group(1) : cm.group(2);
            cs = resolveCharset(csName);
        }

        String decoded;
        if (transferEncoding.contains("base64")) {
            decoded = new String(decodeBase64(body), cs);
        } else if (transferEncoding.contains("quoted-printable")) {
            decoded = decodeQuotedPrintable(body, cs);
        } else {
            decoded = body;
        }

        if (lowerCt.contains("text/html")) {
            html.append(' ').append(decoded);
        } else {
            plain.append(' ').append(decoded);
        }
    }

    public static String stripHtml(String html) {
        if (html == null || html.isEmpty()) return "";
        String cleaned = STYLE_SCRIPT_PATTERN.matcher(html).replaceAll(" ");
        cleaned = HTML_BLOCK_BREAK_PATTERN.matcher(cleaned).replaceAll(" ");
        cleaned = HTML_TAG_PATTERN.matcher(cleaned).replaceAll(" ");
        cleaned = cleaned
                .replace("&#8377;", "₹")
                .replaceAll("(?i)&#x20b9;", "₹")
                .replaceAll("(?i)&inr;", "₹")
                .replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&apos;", "'");
        return cleaned.replaceAll("\\s+", " ").trim();
    }
}
