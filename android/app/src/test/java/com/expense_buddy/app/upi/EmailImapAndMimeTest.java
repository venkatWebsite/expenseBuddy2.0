package com.expense_buddy.app.upi;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.Test;

public class EmailImapAndMimeTest {

    private static String literalFetch(int seq, String prefix, String payload) {
        byte[] bytes = payload.getBytes(StandardCharsets.ISO_8859_1);
        return "* " + seq + " FETCH (" + prefix + "{" + bytes.length + "}\r\n" + payload + ")\r\n";
    }

    @Test
    public void normalizesPasswordsForGmailAndOthers() {
        assertEquals("abcdefghijklmnop", EmailImapClient.normalizePassword("abcd efgh ijkl mnop", "imap.gmail.com"));
        assertEquals("my pass", EmailImapClient.normalizePassword("  my pass  ", "imap.mail.yahoo.com"));
    }

    @Test
    public void decodesRfc2047AndMultipartMimeSkippingAttachments() {
        String encoded = "=?UTF-8?B?"
                + Base64.getEncoder().encodeToString("You paid ₹120 to Chai Point".getBytes(StandardCharsets.UTF_8))
                + "?=";
        assertEquals("You paid ₹120 to Chai Point", EmailMimeExtractor.decodeHeaderValue(encoded));

        String rawMultipart = "From: HDFC Bank <alerts@hdfcbank.net>\r\n"
                + "Content-Type: multipart/mixed; boundary=\"B1\"\r\n"
                + "\r\n"
                + "--B1\r\n"
                + "Content-Type: text/html; charset=UTF-8\r\n"
                + "Content-Transfer-Encoding: quoted-printable\r\n"
                + "\r\n"
                + "<p>Rs.120.00 debited from account **1234 to VPA tea@okicici CHAI POINT on 02=2D01=2D27</p>\r\n"
                + "--B1\r\n"
                + "Content-Type: text/plain; charset=UTF-8; name=\"decoy.txt\"\r\n"
                + "Content-Disposition: attachment; filename=\"decoy.txt\"\r\n"
                + "\r\n"
                + "Paid Rs.99999.00 decoy\r\n"
                + "--B1--\r\n";
        String plain = EmailMimeExtractor.extractPlainText(rawMultipart);
        assertTrue(plain.contains("Rs.120.00 debited"));
        assertTrue(plain.contains("CHAI POINT"));
        assertFalse(plain.contains("99999"));

        assertTrue(EmailMimeExtractor.parseEmailTimestamp("Sat, 02 Jan 2027 10:30:00 IST", null) > 0L);
    }

    @Test
    public void enforcesStrictVerifiedSenderHeaders() {
        assertTrue(EmailMimeExtractor.isVerifiedPaymentEmailHeader(
                "HDFC Alerts <alerts@hdfc.bank.in>", "UPI Transaction Alert"));
        assertTrue(EmailMimeExtractor.isVerifiedPaymentEmailHeader(
                "Google Pay <payments-noreply@google.com>", "You paid ₹80 to Chai"));
        assertFalse(EmailMimeExtractor.isVerifiedPaymentEmailHeader(
                "Friend <friend@gmail.com>", "HDFC Bank paid ₹200"));
        assertFalse(EmailMimeExtractor.isVerifiedPaymentEmailHeader(
                "Google <no-reply@accounts.google.com>", "Security sign-in alert"));
    }

    @Test
    public void parsesBankAndGooglePayAlertsWithoutVpaLabelHijack() {
        UpiNotificationParser.ParsedUpiNotification hdfc = UpiNotificationParser.parseEmailAlert(
                "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
                "View: Account update for your HDFC Bank A/c",
                "Rs.120.00 has been debited from account **1234 to VPA tea@paytm CHAI POINT on 02-01-27. Ref 700123456789",
                1_700_000_000_000L);
        assertNotNull(hdfc);
        assertEquals(120.0, hdfc.amount, 0.001);
        assertEquals("expense", hdfc.type);
        assertEquals("HDFC Bank Email", hdfc.upiAppLabel);
        assertEquals("CHAI POINT", hdfc.merchant);

        UpiNotificationParser.ParsedUpiNotification gpay = UpiNotificationParser.parseEmailAlert(
                "Google Pay <payments-noreply@google.com>",
                "You paid ₹65.00 to Zomato",
                "You paid ₹65.00 to Zomato. Transaction ID: 402398765432",
                1_700_000_000_000L);
        assertNotNull(gpay);
        assertEquals(65.0, gpay.amount, 0.001);
        assertEquals("Google Pay Email", gpay.upiAppLabel);
        assertEquals("Zomato", gpay.merchant);

        assertNull(UpiNotificationParser.parseEmailAlert(
                "Amit <amit@gmail.com>",
                "Lunch",
                "I went to HDFC Bank and paid ₹200 for coffee",
                1_700_000_000_000L));
        assertNull(UpiNotificationParser.parse(
                "com.google.android.gm",
                "Amit",
                "I went to HDFC Bank and paid ₹200 for coffee",
                1_700_000_000_000L));
    }

    @Test
    public void verifiesOverStreamsSuccessAndFailure() throws Exception {
        String okTranscript = "* OK Mock IMAP Ready\r\n"
                + "A001 OK Authenticated\r\n"
                + "* 19 EXISTS\r\n"
                + "A002 OK [READ-ONLY] EXAMINE completed\r\n"
                + "A003 OK Bye\r\n";
        ByteArrayOutputStream okOut = new ByteArrayOutputStream();
        EmailImapClient.VerifyResult ok = EmailImapClient.verifyOverStreams(
                new ByteArrayInputStream(okTranscript.getBytes(StandardCharsets.ISO_8859_1)),
                okOut,
                "me@gmail.com",
                "apppass");
        assertTrue(ok.ok);
        assertEquals(19, ok.totalMessages);
        assertTrue(okOut.toString("UTF-8").contains("EXAMINE \"INBOX\""));

        String failTranscript = "* OK Mock IMAP Ready\r\n"
                + "A001 NO [AUTHENTICATIONFAILED] Invalid credentials\r\n"
                + "A002 OK Bye\r\n";
        EmailImapClient.VerifyResult fail = EmailImapClient.verifyOverStreams(
                new ByteArrayInputStream(failTranscript.getBytes(StandardCharsets.ISO_8859_1)),
                new ByteArrayOutputStream(),
                "me@gmail.com",
                "wrong");
        assertFalse(fail.ok);
    }

    @Test
    public void fetchesOnlyVerifiedEmailsInDateWindowUsingBodyPeek() throws Exception {
        long fromStartMs = EmailMimeExtractor.parseEmailTimestamp("Sat, 02 Jan 2027 00:00:00 +0000", null);
        long toEndMs = EmailMimeExtractor.parseEmailTimestamp("Sat, 02 Jan 2027 23:59:59 +0000", null);

        String hdr1 = "From: Friend <friend@gmail.com>\r\nSubject: Hi\r\nDate: Sat, 02 Jan 2027 09:00:00 +0000\r\n\r\n";
        String hdr2 = "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>\r\nSubject: Account alert\r\nDate: Sat, 02 Jan 2027 10:15:00 +0000\r\n\r\n";
        String hdr3 = "From: HDFC Bank InstaAlerts <alerts@hdfcbank.net>\r\nSubject: Account alert\r\nDate: Thu, 31 Dec 2026 10:15:00 +0000\r\n\r\n";
        String body2 = "Content-Type: text/plain; charset=UTF-8\r\n\r\n"
                + "Rs.185.00 debited from account **4321 to VPA tea@okicici CHAI POINT on 02-01-27. Ref 700987654321";

        String transcript = "* OK Mock IMAP Ready\r\n"
                + "A001 OK Authenticated\r\n"
                + "* 3 EXISTS\r\n"
                + "A002 OK [READ-ONLY] EXAMINE completed\r\n"
                + "* SEARCH 1 2 3\r\n"
                + "A003 OK SEARCH completed\r\n"
                + literalFetch(1, "INTERNALDATE \"02-Jan-2027 09:00:00 +0000\" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ", hdr1)
                + literalFetch(2, "INTERNALDATE \"02-Jan-2027 10:15:00 +0000\" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ", hdr2)
                + literalFetch(3, "INTERNALDATE \"31-Dec-2026 10:15:00 +0000\" BODY[HEADER.FIELDS (FROM SUBJECT DATE)] ", hdr3)
                + "A004 OK FETCH completed\r\n"
                + literalFetch(2, "BODY[]<0> ", body2)
                + "A005 OK FETCH completed\r\n"
                + "A006 OK Bye\r\n";

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        EmailImapClient.FetchResult res = EmailImapClient.fetchOverStreams(
                new ByteArrayInputStream(transcript.getBytes(StandardCharsets.ISO_8859_1)),
                out,
                "me@gmail.com",
                "apppass",
                fromStartMs,
                toEndMs);

        assertEquals(2, res.scannedInRange);
        assertEquals(1, res.matchedAlerts);
        assertEquals(1, res.items.size());
        assertEquals(185.0, res.items.get(0).amount, 0.001);
        assertEquals("CHAI POINT", res.items.get(0).merchant);
        assertEquals("HDFC Bank Email", res.items.get(0).upiAppLabel);

        String sent = out.toString("UTF-8");
        assertTrue(sent.contains("EXAMINE \"INBOX\""));
        assertFalse(sent.contains("SELECT "));
        assertFalse(sent.contains("FETCH 1 "));
        assertFalse(sent.contains("FETCH 3 "));
        assertTrue(sent.contains("FETCH 2 (BODY.PEEK[]<0."));
    }
}
