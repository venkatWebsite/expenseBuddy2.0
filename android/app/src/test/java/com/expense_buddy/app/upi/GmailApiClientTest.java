package com.expense_buddy.app.upi;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class GmailApiClientTest {

    private static String b64Url(String text) {
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    public void decodesBase64UrlIncludingUtf8RupeeSymbol() {
        String original = "You paid ₹500.00 to Rahul Sharma";
        assertEquals(original, GmailApiClient.decodeBase64Url(b64Url(original)));
    }

    @Test
    public void buildsSearchQueryWithEpochBoundsAndBankFilters() {
        String q = GmailApiClient.buildSearchQuery(1_700_000_000_000L, 1_700_086_400_000L);
        assertTrue(q.contains("after:1699996400"));
        assertTrue(q.contains("before:1700090000"));
        assertTrue(q.contains("UPI"));
        assertTrue(q.contains("HDFC"));
        assertTrue(q.contains("InstaAlert"));
    }

    @Test
    public void parsesProfileJson() {
        GmailApiClient.ProfileResult res = GmailApiClient.parseProfileJson(
                "{\"emailAddress\":\"venkat@gmail.com\",\"messagesTotal\":1425}", 200);
        assertTrue(res.ok);
        assertEquals("venkat@gmail.com", res.emailAddress);
        assertEquals(1425, res.totalMessages);
    }

    @Test
    public void extractsMultipartPlainTextFallsBackToHtmlAndSkipsAttachments() throws Exception {
        JSONObject plainPart = new JSONObject()
                .put("mimeType", "text/plain")
                .put("filename", "")
                .put("body", new JSONObject().put("data", b64Url("Rs.500.00 debited from account **1234 to RAHUL SHARMA")));
        JSONObject attachmentPart = new JSONObject()
                .put("mimeType", "text/plain")
                .put("filename", "statement.txt")
                .put("body", new JSONObject().put("data", b64Url("Paid Rs.99999.00 decoy attachment")));
        JSONObject multipart = new JSONObject()
                .put("mimeType", "multipart/mixed")
                .put("parts", new JSONArray().put(plainPart).put(attachmentPart));

        String extracted = GmailApiClient.extractPayloadPlainText(multipart, "fallback snippet");
        assertTrue(extracted.contains("Rs.500.00 debited"));
        assertFalse(extracted.contains("99999"));

        JSONObject htmlOnly = new JSONObject()
                .put("mimeType", "text/html")
                .put("filename", "")
                .put("body", new JSONObject().put("data", b64Url("<div>Paid ₹120.00 to Chai Point</div>")));
        String fromHtml = GmailApiClient.extractPayloadPlainText(htmlOnly, "snippet");
        assertTrue(fromHtml.contains("Paid ₹120.00 to Chai Point"));
    }

    @Test
    public void parsesHdfcFiveHundredP2pEmailWithFooterAndDropsPersonalMail() throws Exception {
        long ts = 1_700_000_050_000L;
        JSONObject bankMsg = new JSONObject()
                .put("id", "msg_bank_1")
                .put("internalDate", String.valueOf(ts))
                .put("snippet", "Rs.500.00 debited")
                .put("payload", new JSONObject()
                        .put("mimeType", "text/plain")
                        .put("headers", new JSONArray()
                                .put(new JSONObject().put("name", "From").put("value", "HDFC Bank InstaAlerts <alerts@hdfcbank.net>"))
                                .put(new JSONObject().put("name", "Subject").put("value", "View: Account update for your HDFC Bank A/c"))
                                .put(new JSONObject().put("name", "Date").put("value", "Sat, 02 Jan 2027 10:00:00 +0530")))
                        .put("body", new JSONObject().put("data", b64Url(
                                "Dear Customer, Rs.500.00 has been debited from account **1234 to VPA rahul@okaxis RAHUL SHARMA on 02-01-27. If you did not perform this transaction or it failed please report immediately. Click here to unsubscribe."))));

        UpiNotificationParser.ParsedUpiNotification parsed =
                GmailApiClient.parseFullMessageJson(bankMsg.toString(), ts - 60_000L, ts + 60_000L);
        assertNotNull(parsed);
        assertEquals(500.0, parsed.amount, 0.001);
        assertEquals("expense", parsed.type);
        assertEquals("RAHUL SHARMA", parsed.merchant);
        assertEquals("HDFC Bank Email", parsed.upiAppLabel);
        assertEquals("bank_email", parsed.sourceKind);

        JSONObject personalMsg = new JSONObject()
                .put("id", "msg_personal_1")
                .put("internalDate", String.valueOf(ts))
                .put("payload", new JSONObject()
                        .put("mimeType", "text/plain")
                        .put("headers", new JSONArray()
                                .put(new JSONObject().put("name", "From").put("value", "Rahul Sharma <rahul@gmail.com>"))
                                .put(new JSONObject().put("name", "Subject").put("value", "HDFC Bank Rs.500 paid")))
                        .put("body", new JSONObject().put("data", b64Url("Hey I paid ₹500 to your HDFC Bank account"))));

        assertNull(GmailApiClient.parseFullMessageJson(personalMsg.toString(), ts - 60_000L, ts + 60_000L));
    }

    @Test
    public void fallsBackToHtmlWhenPlainTextPartIsBoilerplate() throws Exception {
        JSONObject boilerplatePlain = new JSONObject()
                .put("mimeType", "text/plain")
                .put("filename", "")
                .put("body", new JSONObject().put("data", b64Url("Please view this email in an HTML compatible email client.")));
        JSONObject htmlPart = new JSONObject()
                .put("mimeType", "text/html")
                .put("filename", "")
                .put("body", new JSONObject().put("data", b64Url("<div>Rs.100.00 has been debited from account **1234 to VPA chai@okicici CHAI POINT</div>")));
        JSONObject multipart = new JSONObject()
                .put("mimeType", "multipart/alternative")
                .put("parts", new JSONArray().put(boilerplatePlain).put(htmlPart));

        String extracted = GmailApiClient.extractPayloadPlainText(multipart, "fallback");
        assertTrue(extracted.contains("Rs.100.00 has been debited"));
        assertTrue(extracted.contains("CHAI POINT"));
    }

    @Test
    public void tracksVerifiedBankCountAndAppliesClockSkewGraceWindow() throws Exception {
        GmailApiClient.FetchResult explicit = new GmailApiClient.FetchResult(
                true, 200, 9, 3, 1, java.util.Collections.emptyList(), null);
        assertEquals(9, explicit.scannedInRange);
        assertEquals(3, explicit.verifiedBankCount);
        assertEquals(1, explicit.matchedAlerts);

        GmailApiClient.FetchResult legacy = new GmailApiClient.FetchResult(
                true, 200, 5, 2, java.util.Collections.emptyList(), null);
        assertEquals(2, legacy.verifiedBankCount);

        long endMs = 1_700_000_000_000L;
        long slightlyAheadTs = endMs + 120_000L; // +2 min within 5 min clock-skew grace
        JSONObject idfcMsg = new JSONObject()
                .put("id", "msg_skew_1")
                .put("internalDate", String.valueOf(slightlyAheadTs))
                .put("payload", new JSONObject()
                        .put("mimeType", "text/plain")
                        .put("headers", new JSONArray()
                                .put(new JSONObject().put("name", "From").put("value", "IDFC FIRST Bank <alerts@idfcfirstbank.com>"))
                                .put(new JSONObject().put("name", "Subject").put("value", "Transaction Alert")))
                        .put("body", new JSONObject().put("data", b64Url(
                                "Your A/c XX7195 debited by Rs. 199.00. Beneficiary: SWIGGY. IDFC FIRST Bank will never ask for OTP or MPIN."))));

        UpiNotificationParser.ParsedUpiNotification parsed =
                GmailApiClient.parseFullMessageJson(idfcMsg.toString(), endMs - 86_400_000L, endMs);
        assertNotNull(parsed);
        assertEquals(199.0, parsed.amount, 0.001);
        assertEquals("SWIGGY", parsed.merchant);
        assertEquals("IDFC FIRST Bank Email", parsed.upiAppLabel);

        long wayAheadTs = endMs + 600_000L; // +10 min outside grace window
        JSONObject farFutureMsg = new JSONObject(idfcMsg.toString())
                .put("internalDate", String.valueOf(wayAheadTs));
        assertNull(GmailApiClient.parseFullMessageJson(farFutureMsg.toString(), endMs - 86_400_000L, endMs));
    }
}
