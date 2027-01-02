package com.expense_buddy.app.upi;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Minimal, pure-Java, strictly read-only IMAP-over-TLS (port 993) client for fetching
 * bank & UPI payment alert emails directly on-device.
 *
 * Security guarantees:
 * - Port 993 TLS only with certificate + hostname verification.
 * - Blocks loopback, private, link-local, and multicast IPs before connecting (SSRF protection).
 * - Strictly uses EXAMINE "INBOX" (read-only) and BODY.PEEK (never alters read/unread flags).
 * - Header-first filtering: personal/consumer email bodies are NEVER fetched.
 * - API 24+ safe (no java.time.* or java.util.Base64).
 */
public final class EmailImapClient {

    public static final int IMAP_TLS_PORT = 993;
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 15_000;
    private static final int MAX_SEARCH_IDS = 250;
    private static final int MAX_BODY_FETCHES = 80;
    private static final int HEADER_BATCH_SIZE = 40;
    private static final int MAX_BODY_BYTES = 32_768;
    private static final long ONE_DAY_MS = 86_400_000L;

    private static final Pattern EXISTS_PATTERN = Pattern.compile("\\*\\s+(\\d+)\\s+EXISTS", Pattern.CASE_INSENSITIVE);
    private static final Pattern LITERAL_SIZE_PATTERN = Pattern.compile("\\{(\\d+)\\}\\s*$");
    private static final Pattern INTERNALDATE_PATTERN = Pattern.compile("INTERNALDATE\\s+\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern FETCH_SEQ_PATTERN = Pattern.compile("^\\*\\s+(\\d+)\\s+FETCH\\b", Pattern.CASE_INSENSITIVE);

    public static final class VerifyResult {
        public final boolean ok;
        public final int totalMessages;
        public final String error;

        public VerifyResult(boolean ok, int totalMessages, String error) {
            this.ok = ok;
            this.totalMessages = totalMessages;
            this.error = error;
        }
    }

    public static final class FetchResult {
        public final int scannedInRange;
        public final int matchedAlerts;
        public final List<UpiNotificationParser.ParsedUpiNotification> items;

        public FetchResult(
                int scannedInRange,
                int matchedAlerts,
                List<UpiNotificationParser.ParsedUpiNotification> items) {
            this.scannedInRange = scannedInRange;
            this.matchedAlerts = matchedAlerts;
            this.items = items;
        }
    }

    private static final class ImapMessageChunk {
        final String line;
        final List<byte[]> literals;

        ImapMessageChunk(String line, List<byte[]> literals) {
            this.line = line;
            this.literals = literals;
        }
    }

    private static final class HeaderCandidate {
        final int seqId;
        final String from;
        final String subject;
        final long timestampMs;

        HeaderCandidate(int seqId, String from, String subject, long timestampMs) {
            this.seqId = seqId;
            this.from = from;
            this.subject = subject;
            this.timestampMs = timestampMs;
        }
    }

    private EmailImapClient() {}

    public static String normalizePassword(String rawPassword, String host) {
        if (rawPassword == null) return "";
        String lowerHost = host == null ? "" : host.trim().toLowerCase(Locale.US);
        if (lowerHost.equals("imap.gmail.com") || lowerHost.equals("imap.googlemail.com")) {
            return rawPassword.replaceAll("\\s+", "");
        }
        return rawPassword.trim();
    }

    private static boolean isBlockedIp(InetAddress addr) {
        if (addr.isAnyLocalAddress()
                || addr.isLoopbackAddress()
                || addr.isLinkLocalAddress()
                || addr.isSiteLocalAddress()
                || addr.isMulticastAddress()) {
            return true;
        }
        byte[] b = addr.getAddress();
        if (addr instanceof Inet4Address && b.length == 4) {
            int o0 = b[0] & 0xFF;
            int o1 = b[1] & 0xFF;
            if (o0 == 0) return true; // 0.0.0.0/8
            if (o0 == 100 && o1 >= 64 && o1 <= 127) return true; // CGNAT 100.64.0.0/10
            if (o0 == 169 && o1 == 254) return true; // link-local / cloud metadata
            if (o0 == 192 && o1 == 0 && (b[2] & 0xFF) == 2) return true;
        } else if (addr instanceof Inet6Address && b.length == 16) {
            int o0 = b[0] & 0xFF;
            if ((o0 & 0xFE) == 0xFC) return true; // fc00::/7 ULA
            // IPv4-mapped IPv6 ::ffff:a.b.c.d
            boolean isMapped = true;
            for (int i = 0; i < 10; i++) {
                if (b[i] != 0) {
                    isMapped = false;
                    break;
                }
            }
            if (isMapped && (b[10] & 0xFF) == 0xFF && (b[11] & 0xFF) == 0xFF) {
                try {
                    byte[] v4 = new byte[] { b[12], b[13], b[14], b[15] };
                    return isBlockedIp(InetAddress.getByAddress(v4));
                } catch (Exception ignored) {
                    return true;
                }
            }
        }
        return false;
    }

    private static void validateHostAndPort(String host, int port) throws IOException {
        if (port != IMAP_TLS_PORT) {
            throw new IOException("Only secure IMAP over TLS (port 993) is permitted.");
        }
        if (host == null || host.trim().isEmpty()) {
            throw new IOException("IMAP server host is required.");
        }
        String cleanHost = host.trim().toLowerCase(Locale.US);
        if (!cleanHost.matches("^[a-z0-9.-]+$") || cleanHost.equals("localhost") || cleanHost.endsWith(".local")) {
            throw new IOException("Invalid or disallowed IMAP server host.");
        }
        InetAddress[] addrs = InetAddress.getAllByName(cleanHost);
        if (addrs == null || addrs.length == 0) {
            throw new IOException("Could not resolve IMAP server host.");
        }
        for (InetAddress addr : addrs) {
            if (isBlockedIp(addr)) {
                throw new IOException("Connection to private or local addresses is blocked.");
            }
        }
    }

    private static SSLSocket openTlsSocket(String host, int port) throws IOException {
        String cleanHost = host.trim().toLowerCase(Locale.US);
        validateHostAndPort(cleanHost, port);
        Socket raw = new Socket();
        raw.connect(new InetSocketAddress(cleanHost, port), CONNECT_TIMEOUT_MS);
        raw.setSoTimeout(READ_TIMEOUT_MS);

        SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
        SSLSocket ssl = (SSLSocket) factory.createSocket(raw, cleanHost, port, true);
        ssl.setSoTimeout(READ_TIMEOUT_MS);
        ssl.startHandshake();

        HostnameVerifier hv = HttpsURLConnection.getDefaultHostnameVerifier();
        if (!hv.verify(cleanHost, ssl.getSession())) {
            try { ssl.close(); } catch (IOException ignored) {}
            throw new IOException("TLS hostname verification failed for " + cleanHost);
        }
        return ssl;
    }

    public static VerifyResult verifyAccount(String host, int port, String email, String password) {
        String cleanPass = normalizePassword(password, host);
        SSLSocket socket = null;
        try {
            socket = openTlsSocket(host, port);
            return verifyOverStreams(socket.getInputStream(), socket.getOutputStream(), email, cleanPass);
        } catch (Exception e) {
            return new VerifyResult(false, 0, friendlyError(e));
        } finally {
            if (socket != null) {
                try { socket.close(); } catch (IOException ignored) {}
            }
        }
    }

    public static FetchResult fetchTransactions(
            String host, int port, String email, String password, long fromStartMs, long toEndMs)
            throws IOException {
        String cleanPass = normalizePassword(password, host);
        SSLSocket socket = null;
        try {
            socket = openTlsSocket(host, port);
            return fetchOverStreams(
                    socket.getInputStream(), socket.getOutputStream(), email, cleanPass, fromStartMs, toEndMs);
        } finally {
            if (socket != null) {
                try { socket.close(); } catch (IOException ignored) {}
            }
        }
    }

    static VerifyResult verifyOverStreams(
            InputStream in, OutputStream out, String email, String password) throws IOException {
        ImapSession session = new ImapSession(in, out);
        try {
            session.readGreeting();
            session.login(email, password);
            int total = session.examineInbox();
            return new VerifyResult(true, total, null);
        } catch (IOException e) {
            return new VerifyResult(false, 0, e.getMessage());
        } finally {
            session.safeLogout();
        }
    }

    static FetchResult fetchOverStreams(
            InputStream in,
            OutputStream out,
            String email,
            String password,
            long fromStartMs,
            long toEndMs)
            throws IOException {
        ImapSession session = new ImapSession(in, out);
        try {
            session.readGreeting();
            session.login(email, password);
            session.examineInbox();

            String sinceStr = formatImapDate(fromStartMs - ONE_DAY_MS);
            String beforeStr = formatImapDate(toEndMs + 2 * ONE_DAY_MS);
            List<Integer> allIds = session.searchRange(sinceStr, beforeStr);
            if (allIds.isEmpty()) {
                return new FetchResult(0, 0, new ArrayList<UpiNotificationParser.ParsedUpiNotification>());
            }

            // Take up to MAX_SEARCH_IDS newest messages
            int startIdx = Math.max(0, allIds.size() - MAX_SEARCH_IDS);
            List<Integer> recentIds = allIds.subList(startIdx, allIds.size());

            // Phase 1: Header-only fetch (FROM, SUBJECT, DATE, INTERNALDATE) — NEVER fetches personal bodies
            List<HeaderCandidate> matched = new ArrayList<>();
            int scannedInRange = 0;
            for (int i = 0; i < recentIds.size(); i += HEADER_BATCH_SIZE) {
                int end = Math.min(recentIds.size(), i + HEADER_BATCH_SIZE);
                List<Integer> batch = recentIds.subList(i, end);
                List<ImapMessageChunk> chunks = session.fetchBatch(
                        joinIds(batch),
                        "(INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])");
                for (ImapMessageChunk chunk : chunks) {
                    Matcher sm = FETCH_SEQ_PATTERN.matcher(chunk.line);
                    if (!sm.find()) continue;
                    int seqId = Integer.parseInt(sm.group(1));
                    String internalDate = null;
                    Matcher im = INTERNALDATE_PATTERN.matcher(chunk.line);
                    if (im.find()) internalDate = im.group(1);

                    String rawHdr = chunk.literals.isEmpty()
                            ? ""
                            : new String(chunk.literals.get(0), StandardCharsets.ISO_8859_1);
                    EmailMimeExtractor.ParsedHeaders hdrs = EmailMimeExtractor.parseHeaders(rawHdr, internalDate);
                    long ts = hdrs.timestampMs > 0 ? hdrs.timestampMs : 0L;
                    if (ts > 0 && (ts < fromStartMs || ts > toEndMs)) {
                        continue;
                    }
                    scannedInRange++;
                    if (EmailMimeExtractor.isVerifiedPaymentEmailHeader(hdrs.from, hdrs.subject)) {
                        matched.add(new HeaderCandidate(seqId, hdrs.from, hdrs.subject, ts));
                    }
                }
            }

            if (matched.isEmpty()) {
                return new FetchResult(scannedInRange, 0, new ArrayList<UpiNotificationParser.ParsedUpiNotification>());
            }

            // Phase 2: Read-only BODY.PEEK for verified payment sender messages ONLY (newest MAX_BODY_FETCHES)
            int bodyStart = Math.max(0, matched.size() - MAX_BODY_FETCHES);
            List<HeaderCandidate> toFetch = matched.subList(bodyStart, matched.size());
            List<UpiNotificationParser.ParsedUpiNotification> parsedList = new ArrayList<>();

            for (HeaderCandidate cand : toFetch) {
                List<ImapMessageChunk> bodyChunks = session.fetchBatch(
                        String.valueOf(cand.seqId),
                        "(BODY.PEEK[]<0." + MAX_BODY_BYTES + ">)");
                if (bodyChunks.isEmpty() || bodyChunks.get(0).literals.isEmpty()) continue;
                String rawEmail = new String(bodyChunks.get(0).literals.get(0), StandardCharsets.ISO_8859_1);
                String plainBody = EmailMimeExtractor.extractPlainText(rawEmail);
                long ts = cand.timestampMs > 0 ? cand.timestampMs : System.currentTimeMillis();
                UpiNotificationParser.ParsedUpiNotification parsed =
                        UpiNotificationParser.parseEmailAlert(cand.from, cand.subject, plainBody, ts);
                if (parsed != null) {
                    parsedList.add(parsed);
                }
            }

            return new FetchResult(scannedInRange, matched.size(), parsedList);
        } finally {
            session.safeLogout();
        }
    }

    private static String formatImapDate(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("d-MMM-yyyy", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(epochMs));
    }

    private static String joinIds(List<Integer> ids) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < ids.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(ids.get(i));
        }
        return sb.toString();
    }

    private static String friendlyError(Exception e) {
        String msg = e.getMessage();
        if (msg == null || msg.trim().isEmpty()) {
            return "Could not connect to IMAP server.";
        }
        String lower = msg.toLowerCase(Locale.US);
        if (lower.contains("authenticationfailed") || lower.contains("invalid credentials") || lower.contains("login failed")) {
            return "Login rejected — please use a valid App Password (not your normal login password).";
        }
        if (lower.contains("timed out") || lower.contains("timeout")) {
            return "Connection timed out — verify IMAP host and internet access.";
        }
        if (lower.contains("unable to resolve host") || lower.contains("unknownhost")) {
            return "Could not find IMAP server host.";
        }
        return msg;
    }

    private static final class ImapSession {
        private final InputStream in;
        private final OutputStream out;
        private int tagSeq = 0;

        ImapSession(InputStream in, OutputStream out) {
            this.in = in;
            this.out = out;
        }

        private String nextTag() {
            tagSeq += 1;
            return "A" + String.format(Locale.US, "%03d", tagSeq);
        }

        private byte[] readLineBytes() throws IOException {
            ByteArrayOutputStream buf = new ByteArrayOutputStream(128);
            int prev = -1;
            while (true) {
                int c = in.read();
                if (c < 0) {
                    if (buf.size() == 0) throw new EOFException("IMAP connection closed unexpectedly.");
                    break;
                }
                if (c == '\n') {
                    break;
                }
                if (prev == '\r') {
                    buf.write('\r');
                }
                if (c == '\r') {
                    prev = '\r';
                } else {
                    prev = c;
                    buf.write(c);
                }
            }
            return buf.toByteArray();
        }

        private byte[] readExactBytes(int count) throws IOException {
            byte[] data = new byte[count];
            int off = 0;
            while (off < count) {
                int n = in.read(data, off, count - off);
                if (n < 0) throw new EOFException("IMAP literal truncated.");
                off += n;
            }
            return data;
        }

        private void writeRaw(String s) throws IOException {
            out.write(s.getBytes(StandardCharsets.UTF_8));
            out.flush();
        }

        private boolean isSimpleQuotedSafe(String s) {
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                if (c < 32 || c > 126 || c == '"' || c == '\\') return false;
            }
            return true;
        }

        private void sendAtomOrLiteral(String value) throws IOException {
            if (isSimpleQuotedSafe(value)) {
                writeRaw("\"" + value + "\"");
                return;
            }
            byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
            writeRaw("{" + bytes.length + "}\r\n");
            // Wait for '+' continuation
            String cont = new String(readLineBytes(), StandardCharsets.ISO_8859_1);
            if (!cont.startsWith("+")) {
                throw new IOException("IMAP server rejected login input: " + cont);
            }
            out.write(bytes);
            out.flush();
        }

        void readGreeting() throws IOException {
            String greeting = new String(readLineBytes(), StandardCharsets.ISO_8859_1);
            if (!greeting.startsWith("* OK") && !greeting.startsWith("* PREAUTH")) {
                throw new IOException("Unexpected IMAP greeting: " + greeting);
            }
        }

        private List<ImapMessageChunk> readUntilTag(String tag, boolean captureLiterals) throws IOException {
            List<ImapMessageChunk> untagged = new ArrayList<>();
            while (true) {
                String line = new String(readLineBytes(), StandardCharsets.ISO_8859_1);
                if (line.startsWith(tag + " ")) {
                    if (!line.startsWith(tag + " OK")) {
                        throw new IOException(line.substring(tag.length()).trim());
                    }
                    return untagged;
                }
                List<byte[]> literals = new ArrayList<>();
                StringBuilder combined = new StringBuilder(line);
                String current = line;
                while (true) {
                    Matcher lm = LITERAL_SIZE_PATTERN.matcher(current);
                    if (!lm.find()) break;
                    int size = Integer.parseInt(lm.group(1));
                    byte[] lit = readExactBytes(size);
                    if (captureLiterals) literals.add(lit);
                    current = new String(readLineBytes(), StandardCharsets.ISO_8859_1);
                    combined.append(' ').append(current);
                }
                untagged.add(new ImapMessageChunk(combined.toString(), literals));
            }
        }

        void login(String email, String password) throws IOException {
            if (email == null || email.trim().isEmpty() || password == null || password.isEmpty()) {
                throw new IOException("Email and App Password are required.");
            }
            String tag = nextTag();
            writeRaw(tag + " LOGIN ");
            sendAtomOrLiteral(email.trim());
            writeRaw(" ");
            sendAtomOrLiteral(password);
            writeRaw("\r\n");
            readUntilTag(tag, false);
        }

        int examineInbox() throws IOException {
            String tag = nextTag();
            writeRaw(tag + " EXAMINE \"INBOX\"\r\n");
            List<ImapMessageChunk> lines = readUntilTag(tag, false);
            int total = 0;
            for (ImapMessageChunk chunk : lines) {
                Matcher em = EXISTS_PATTERN.matcher(chunk.line);
                if (em.find()) {
                    total = Integer.parseInt(em.group(1));
                }
            }
            return total;
        }

        List<Integer> searchRange(String sinceDate, String beforeDate) throws IOException {
            String tag = nextTag();
            writeRaw(tag + " SEARCH SINCE " + sinceDate + " BEFORE " + beforeDate + "\r\n");
            List<ImapMessageChunk> lines = readUntilTag(tag, false);
            List<Integer> ids = new ArrayList<>();
            for (ImapMessageChunk chunk : lines) {
                if (chunk.line.startsWith("* SEARCH")) {
                    String rest = chunk.line.substring(8).trim();
                    if (rest.isEmpty()) continue;
                    String[] parts = rest.split("\\s+");
                    for (String p : parts) {
                        try {
                            int id = Integer.parseInt(p);
                            if (id > 0) ids.add(id);
                        } catch (NumberFormatException ignored) {
                            // skip non-numeric token
                        }
                    }
                }
            }
            return ids;
        }

        List<ImapMessageChunk> fetchBatch(String seqSet, String itemsExpr) throws IOException {
            String tag = nextTag();
            writeRaw(tag + " FETCH " + seqSet + " " + itemsExpr + "\r\n");
            return readUntilTag(tag, true);
        }

        void safeLogout() {
            try {
                String tag = nextTag();
                writeRaw(tag + " LOGOUT\r\n");
                readUntilTag(tag, false);
            } catch (Exception ignored) {
                // ignore logout errors during close
            }
        }
    }
}
