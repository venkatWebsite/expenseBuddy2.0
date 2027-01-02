package com.expense_buddy.app.upi;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * On-device, read-only Gmail REST API client for passwordless Google SSO email alert sync.
 *
 * Security & privacy guarantees:
 * - Uses strictly https://www.googleapis.com/auth/gmail.readonly.
 * - Connects exclusively to https://gmail.googleapis.com/gmail/v1/users/me.
 * - Header-first filtering: fetches format=metadata (From, Subject, Date) first and skips
 *   every personal/consumer email BEFORE fetching format=full.
 * - Never stores or logs OAuth tokens or raw email content.
 * - API 24+ safe (no java.time.*, no java.util.Base64, no Charset overload on URLEncoder).
 */
public final class GmailApiClient {

    public static final String GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
    private static final String API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 15_000;
    private static final int MAX_LIST_IDS = 150;
    private static final int MAX_METADATA_CHECKS = 120;
    private static final int MAX_FULL_FETCHES = 80;
    private static final int MAX_RESPONSE_BYTES = 1_048_576; // 1 MB guard per API call
    private static final long CLOCK_SKEW_GRACE_MS = 300_000L; // 5-min grace for fresh alerts

    public static final class ProfileResult {
        public final boolean ok;
        public final int httpStatus;
        public final String emailAddress;
        public final int totalMessages;
        public final String error;

        public ProfileResult(boolean ok, int httpStatus, String emailAddress, int totalMessages, String error) {
            this.ok = ok;
            this.httpStatus = httpStatus;
            this.emailAddress = emailAddress;
            this.totalMessages = totalMessages;
            this.error = error;
        }
    }

    public static final class MessageHeaders {
        public final String id;
        public final String from;
        public final String subject;
        public final String dateHeader;
        public final long internalDateMs;

        public MessageHeaders(String id, String from, String subject, String dateHeader, long internalDateMs) {
            this.id = id;
            this.from = from;
            this.subject = subject;
            this.dateHeader = dateHeader;
            this.internalDateMs = internalDateMs;
        }
    }

    public static final class FetchResult {
        public final boolean ok;
        public final int httpStatus;
        public final int scannedInRange;
        public final int verifiedBankCount;
        public final int matchedAlerts;
        public final List<UpiNotificationParser.ParsedUpiNotification> items;
        public final String error;

        public FetchResult(
                boolean ok,
                int httpStatus,
                int scannedInRange,
                int matchedAlerts,
                List<UpiNotificationParser.ParsedUpiNotification> items,
                String error) {
            this(ok, httpStatus, scannedInRange, matchedAlerts, matchedAlerts, items, error);
        }

        public FetchResult(
                boolean ok,
                int httpStatus,
                int scannedInRange,
                int verifiedBankCount,
                int matchedAlerts,
                List<UpiNotificationParser.ParsedUpiNotification> items,
                String error) {
            this.ok = ok;
            this.httpStatus = httpStatus;
            this.scannedInRange = scannedInRange;
            this.verifiedBankCount = verifiedBankCount;
            this.matchedAlerts = matchedAlerts;
            this.items = items;
            this.error = error;
        }
    }

    private static final class HttpResult {
        final int statusCode;
        final String body;

        HttpResult(int statusCode, String body) {
            this.statusCode = statusCode;
            this.body = body;
        }
    }

    private GmailApiClient() {}

    public static String decodeBase64Url(String input) {
        if (input == null || input.isEmpty()) return "";
        String normalized = input.replace('-', '+').replace('_', '/').replaceAll("\\s+", "");
        int rem = normalized.length() % 4;
        if (rem == 2) {
            normalized = normalized + "==";
        } else if (rem == 3) {
            normalized = normalized + "=";
        }
        byte[] decoded = EmailMimeExtractor.decodeBase64(normalized);
        return new String(decoded, StandardCharsets.UTF_8);
    }

    public static String buildSearchQuery(long fromStartMs, long toEndMs) {
        long fromSec = Math.max(0L, (fromStartMs / 1000L) - 3600L);
        long toSec = Math.max(fromSec + 3600L, (toEndMs / 1000L) + 3600L);
        return "after:" + fromSec + " before:" + toSec
                + " (UPI OR debited OR credited OR paid OR sent OR transfer OR transaction"
                + " OR txn OR debit OR credit OR payment OR alert OR RRN OR UTR OR IMPS OR NEFT"
                + " OR \"A/c\" OR Rs OR INR OR Bank OR BHIM OR InstaAlert OR \"Google Pay\""
                + " OR PhonePe OR Paytm OR HDFC OR ICICI OR SBI OR Axis OR Kotak OR IDFC"
                + " OR IndusInd OR Canara OR Baroda OR PNB OR Federal OR \"YES Bank\" OR \"AU Bank\""
                + " OR RBL OR CRED OR AmazonPay OR Mahabank OR Jio OR Equitas OR Ujjivan OR DCB"
                + " OR Bandhan OR Union OR IOB OR UCO OR HSBC OR DBS OR OneCard OR Amex"
                + " OR PayZapp OR Jupiter OR Fi OR Slice OR MobiKwik OR Navi)";
    }

    public static ProfileResult parseProfileJson(String jsonBody, int httpStatus) {
        try {
            JSONObject obj = new JSONObject(jsonBody);
            String email = obj.optString("emailAddress", "").trim();
            int total = obj.optInt("messagesTotal", 0);
            if (email.isEmpty()) {
                return new ProfileResult(false, httpStatus, null, 0, "Gmail profile did not return an email address.");
            }
            return new ProfileResult(true, httpStatus, email, total, null);
        } catch (Exception e) {
            return new ProfileResult(false, httpStatus, null, 0, "Could not parse Gmail profile response.");
        }
    }

    public static MessageHeaders parseMetadataJson(String jsonBody) {
        if (jsonBody == null || jsonBody.isEmpty()) return null;
        try {
            JSONObject obj = new JSONObject(jsonBody);
            String id = obj.optString("id", "").trim();
            long internalDate = 0L;
            String rawInternal = obj.optString("internalDate", "");
            if (!rawInternal.isEmpty()) {
                try {
                    internalDate = Long.parseLong(rawInternal.trim());
                } catch (NumberFormatException ignored) {
                    internalDate = 0L;
                }
            }
            String from = "";
            String subject = "";
            String dateHeader = "";
            JSONObject payload = obj.optJSONObject("payload");
            if (payload != null) {
                JSONArray headers = payload.optJSONArray("headers");
                if (headers != null) {
                    for (int i = 0; i < headers.length(); i++) {
                        JSONObject h = headers.optJSONObject(i);
                        if (h == null) continue;
                        String name = h.optString("name", "").trim().toLowerCase(Locale.US);
                        String val = h.optString("value", "");
                        if ("from".equals(name)) {
                            from = EmailMimeExtractor.decodeHeaderValue(val);
                        } else if ("subject".equals(name)) {
                            subject = EmailMimeExtractor.decodeHeaderValue(val);
                        } else if ("date".equals(name)) {
                            dateHeader = val;
                        }
                    }
                }
            }
            if (internalDate <= 0L && !dateHeader.isEmpty()) {
                internalDate = EmailMimeExtractor.parseEmailTimestamp(dateHeader, null);
            }
            return new MessageHeaders(id, from, subject, dateHeader, internalDate);
        } catch (Exception ignored) {
            return null;
        }
    }

    public static String extractPayloadPlainText(JSONObject payload, String snippetFallback) {
        StringBuilder plain = new StringBuilder();
        StringBuilder html = new StringBuilder();
        if (payload != null) {
            collectPayloadText(payload, plain, html);
        }
        String plainStr = plain.toString().trim();
        if (!plainStr.isEmpty() && EmailMimeExtractor.hasPaymentSignal(plainStr)) {
            return plainStr;
        }
        String htmlStr = EmailMimeExtractor.stripHtml(html.toString()).trim();
        if (!htmlStr.isEmpty()) {
            return plainStr.isEmpty() ? htmlStr : (plainStr + " " + htmlStr).trim();
        }
        if (!plainStr.isEmpty()) {
            return plainStr;
        }
        return snippetFallback == null ? "" : snippetFallback.trim();
    }

    private static void collectPayloadText(JSONObject part, StringBuilder plain, StringBuilder html) {
        if (part == null) return;
        // Skip file attachments
        String filename = part.optString("filename", "").trim();
        if (!filename.isEmpty()) return;

        String mimeType = part.optString("mimeType", "").trim().toLowerCase(Locale.US);
        JSONObject body = part.optJSONObject("body");
        if (body != null) {
            String data = body.optString("data", "");
            if (!data.isEmpty()) {
                if (mimeType.startsWith("text/plain")) {
                    if (plain.length() > 0) plain.append(' ');
                    plain.append(decodeBase64Url(data));
                } else if (mimeType.startsWith("text/html")) {
                    if (html.length() > 0) html.append(' ');
                    html.append(decodeBase64Url(data));
                }
            }
        }

        JSONArray parts = part.optJSONArray("parts");
        if (parts != null) {
            for (int i = 0; i < parts.length(); i++) {
                collectPayloadText(parts.optJSONObject(i), plain, html);
            }
        }
    }

    public static UpiNotificationParser.ParsedUpiNotification parseFullMessageJson(
            String jsonBody, long fromStartMs, long toEndMs) {
        if (jsonBody == null || jsonBody.isEmpty()) return null;
        try {
            MessageHeaders headers = parseMetadataJson(jsonBody);
            if (headers == null) return null;
            if (headers.internalDateMs > 0L
                    && (headers.internalDateMs < fromStartMs
                    || headers.internalDateMs > toEndMs + CLOCK_SKEW_GRACE_MS)) {
                return null;
            }
            if (!EmailMimeExtractor.isVerifiedPaymentEmailHeader(headers.from, headers.subject)) {
                return null;
            }
            JSONObject obj = new JSONObject(jsonBody);
            String snippet = obj.optString("snippet", "");
            String plainText = extractPayloadPlainText(obj.optJSONObject("payload"), snippet);
            long ts = headers.internalDateMs > 0L ? headers.internalDateMs : System.currentTimeMillis();
            return UpiNotificationParser.parseEmailAlert(headers.from, headers.subject, plainText, ts);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static HttpResult executeGet(String fullUrl, String accessToken) throws IOException {
        if (!fullUrl.startsWith(API_BASE)) {
            throw new IOException("Disallowed Gmail API endpoint.");
        }
        HttpsURLConnection conn = (HttpsURLConnection) new URL(fullUrl).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
        conn.setReadTimeout(READ_TIMEOUT_MS);
        conn.setUseCaches(false);
        conn.setRequestProperty("Authorization", "Bearer " + accessToken);
        conn.setRequestProperty("Accept", "application/json");
        try {
            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            String body = readStreamLimited(stream);
            return new HttpResult(code, body);
        } finally {
            conn.disconnect();
        }
    }

    private static String readStreamLimited(InputStream stream) throws IOException {
        if (stream == null) return "";
        try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                int remaining = MAX_RESPONSE_BYTES - total;
                if (remaining <= 0) break;
                int toWrite = Math.min(n, remaining);
                out.write(buf, 0, toWrite);
                total += toWrite;
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String friendlyHttpError(int statusCode, String fallback) {
        if (statusCode == HttpURLConnection.HTTP_UNAUTHORIZED) {
            return "Gmail authorization expired. Please reconnect with Google.";
        }
        if (statusCode == HttpURLConnection.HTTP_FORBIDDEN) {
            return "Gmail API access denied. Ensure the Gmail API is enabled and read-only access was granted.";
        }
        if (statusCode == 429) {
            return "Gmail rate limit reached. Please wait a moment and try again.";
        }
        return fallback;
    }

    public static ProfileResult verifyProfile(String accessToken) {
        if (accessToken == null || accessToken.trim().isEmpty()) {
            return new ProfileResult(false, HttpURLConnection.HTTP_UNAUTHORIZED, null, 0, "Missing Gmail access token.");
        }
        try {
            HttpResult res = executeGet(API_BASE + "/profile", accessToken);
            if (res.statusCode < 200 || res.statusCode >= 300) {
                return new ProfileResult(
                        false,
                        res.statusCode,
                        null,
                        0,
                        friendlyHttpError(res.statusCode, "Could not verify Gmail profile (HTTP " + res.statusCode + ")."));
            }
            return parseProfileJson(res.body, res.statusCode);
        } catch (Exception e) {
            return new ProfileResult(false, 0, null, 0, "Network error while contacting Gmail API.");
        }
    }

    public static FetchResult fetchTransactions(String accessToken, long fromStartMs, long toEndMs) {
        List<UpiNotificationParser.ParsedUpiNotification> items = new ArrayList<>();
        if (accessToken == null || accessToken.trim().isEmpty()) {
            return new FetchResult(
                    false,
                    HttpURLConnection.HTTP_UNAUTHORIZED,
                    0,
                    0,
                    items,
                    "Missing Gmail access token.");
        }
        try {
            String encodedQ = URLEncoder.encode(buildSearchQuery(fromStartMs, toEndMs), "UTF-8");
            String listUrl = API_BASE + "/messages?maxResults=" + MAX_LIST_IDS + "&q=" + encodedQ;
            HttpResult listRes = executeGet(listUrl, accessToken);
            if (listRes.statusCode < 200 || listRes.statusCode >= 300) {
                return new FetchResult(
                        false,
                        listRes.statusCode,
                        0,
                        0,
                        items,
                        friendlyHttpError(listRes.statusCode, "Could not list Gmail messages (HTTP " + listRes.statusCode + ")."));
            }

            JSONObject listJson = new JSONObject(listRes.body);
            JSONArray messages = listJson.optJSONArray("messages");
            if (messages == null || messages.length() == 0) {
                return new FetchResult(true, listRes.statusCode, 0, 0, items, null);
            }

            int metaLimit = Math.min(messages.length(), MAX_METADATA_CHECKS);
            int scannedInRange = 0;
            List<String> verifiedIds = new ArrayList<>();

            // Stage 1: Header-first metadata filter (personal emails are dropped before body fetch)
            for (int i = 0; i < metaLimit; i++) {
                JSONObject m = messages.optJSONObject(i);
                if (m == null) continue;
                String id = m.optString("id", "").trim();
                if (id.isEmpty()) continue;

                String safeId = URLEncoder.encode(id, "UTF-8");
                String metaUrl = API_BASE + "/messages/" + safeId
                        + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date";
                HttpResult metaRes = executeGet(metaUrl, accessToken);
                if (metaRes.statusCode == HttpURLConnection.HTTP_UNAUTHORIZED) {
                    return new FetchResult(
                            false,
                            metaRes.statusCode,
                            scannedInRange,
                            0,
                            items,
                            friendlyHttpError(metaRes.statusCode, "Gmail authorization expired."));
                }
                if (metaRes.statusCode < 200 || metaRes.statusCode >= 300) continue;

                MessageHeaders headers = parseMetadataJson(metaRes.body);
                if (headers == null) continue;
                if (headers.internalDateMs > 0L
                        && (headers.internalDateMs < fromStartMs
                        || headers.internalDateMs > toEndMs + CLOCK_SKEW_GRACE_MS)) {
                    continue;
                }
                scannedInRange++;
                if (EmailMimeExtractor.isVerifiedPaymentEmailHeader(headers.from, headers.subject)) {
                    verifiedIds.add(id);
                }
            }

            // Stage 2: Fetch full content strictly for verified bank / UPI alert senders
            int fullLimit = Math.min(verifiedIds.size(), MAX_FULL_FETCHES);
            int matchedAlerts = 0;
            for (int i = 0; i < fullLimit; i++) {
                String safeId = URLEncoder.encode(verifiedIds.get(i), "UTF-8");
                String fullUrl = API_BASE + "/messages/" + safeId + "?format=full";
                HttpResult fullRes = executeGet(fullUrl, accessToken);
                if (fullRes.statusCode == HttpURLConnection.HTTP_UNAUTHORIZED) {
                    return new FetchResult(
                            false,
                            fullRes.statusCode,
                            scannedInRange,
                            verifiedIds.size(),
                            matchedAlerts,
                            items,
                            friendlyHttpError(fullRes.statusCode, "Gmail authorization expired."));
                }
                if (fullRes.statusCode < 200 || fullRes.statusCode >= 300) continue;

                UpiNotificationParser.ParsedUpiNotification parsed =
                        parseFullMessageJson(fullRes.body, fromStartMs, toEndMs);
                if (parsed != null) {
                    matchedAlerts++;
                    items.add(parsed);
                }
            }

            return new FetchResult(true, listRes.statusCode, scannedInRange, verifiedIds.size(), matchedAlerts, items, null);
        } catch (Exception e) {
            return new FetchResult(false, 0, 0, 0, items, "Network error while syncing Gmail alerts.");
        }
    }
}
