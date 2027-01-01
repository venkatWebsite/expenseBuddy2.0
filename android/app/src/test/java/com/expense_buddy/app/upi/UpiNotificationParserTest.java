package com.expense_buddy.app.upi;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class UpiNotificationParserTest {

    private static final String GPAY = "com.google.android.apps.nbu.paisa.user";
    private static final String PHONEPE = "com.phonepe.app";
    private static final String PAYTM = "net.one97.paytm";
    private static final String BHIM = "in.org.npci.upiapp";
    private static final String CRED = "com.dreamplug.androidapp";
    private static final String AMAZON = "in.amazon.mShop.android.shopping";

    @Test
    public void parsesGooglePayMerchantExpense() {
        UpiNotificationParser.ParsedUpiNotification res =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹250.50 to Swiggy", 1_700_000_000_000L);
        assertNotNull(res);
        assertEquals(250.50, res.amount, 0.001);
        assertEquals("expense", res.type);
        assertEquals("Swiggy", res.merchant);
        assertEquals("merchant", res.partyType);
        assertEquals("google_pay", res.upiAppId);
    }

    @Test
    public void parsesPeerToPeerIncomingAndOutgoing() {
        UpiNotificationParser.ParsedUpiNotification incoming =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Rahul Sharma paid you ₹500", 1_700_000_000_000L);
        assertNotNull(incoming);
        assertEquals(500.0, incoming.amount, 0.001);
        assertEquals("income", incoming.type);
        assertEquals("Rahul Sharma", incoming.merchant);
        assertEquals("person", incoming.partyType);

        UpiNotificationParser.ParsedUpiNotification outgoing =
                UpiNotificationParser.parse(PHONEPE, "PhonePe", "Paid ₹1,250 to Priya Verma", 1_700_000_000_000L);
        assertNotNull(outgoing);
        assertEquals(1250.0, outgoing.amount, 0.001);
        assertEquals("expense", outgoing.type);
        assertEquals("Priya Verma", outgoing.merchant);
        assertEquals("person", outgoing.partyType);
    }

    @Test
    public void parsesIndianCommaFormatAndStripsBalanceClause() {
        UpiNotificationParser.ParsedUpiNotification res =
                UpiNotificationParser.parse(
                        PAYTM,
                        "Paytm",
                        "Paid Rs. 1,25,000.00 to Apollo Pharmacy. Avl Bal: Rs. 4,50,000.00",
                        1_700_000_000_000L);
        assertNotNull(res);
        assertEquals(125000.0, res.amount, 0.001);
        assertEquals("expense", res.type);
        assertEquals("Apollo Pharmacy", res.merchant);
        assertEquals("merchant", res.partyType);
    }

    @Test
    public void rejectsOtpSecurityPromoAndNonCompletedAlerts() {
        assertNull(UpiNotificationParser.parse(GPAY, "Security", "Your OTP for UPI login is 482910", 1000L));
        assertNull(UpiNotificationParser.parse(PHONEPE, "Alert", "Enter your UPI PIN to verify ₹500", 1000L));
        assertNull(UpiNotificationParser.parse(PAYTM, "Request", "Amit requested ₹300 via collect request", 1000L));
        assertNull(UpiNotificationParser.parse(BHIM, "Failed", "Payment of ₹450 to Zomato failed", 1000L));
        assertNull(UpiNotificationParser.parse(CRED, "Reward", "You unlocked a scratch card! Win up to ₹500 cashback offer", 1000L));
        assertNull(UpiNotificationParser.parse("com.whatsapp", "Mom", "Paid ₹500 to you", 1000L));
    }

    @Test
    public void filtersAmazonShippingButAllowsAmazonPay() {
        assertNull(UpiNotificationParser.parse(AMAZON, "Amazon", "Your package of ₹999 has been shipped", 1000L));
        UpiNotificationParser.ParsedUpiNotification pay =
                UpiNotificationParser.parse(AMAZON, "Amazon Pay", "Paid ₹499 via Amazon Pay UPI to BigBasket", 1000L);
        assertNotNull(pay);
        assertEquals(499.0, pay.amount, 0.001);
        assertEquals("amazon_pay", pay.upiAppId);
    }

    @Test
    public void redactsVpaAccountAndLongDigits() {
        UpiNotificationParser.ParsedUpiNotification res =
                UpiNotificationParser.parse(
                        GPAY,
                        "Google Pay",
                        "Paid ₹200 to Chai Point chai@okaxis UTR 402398765432 A/c XX1234",
                        1000L);
        assertNotNull(res);
        assertFalse(res.merchant.contains("@"));
        assertFalse(res.merchant.contains("402398765432"));
        assertFalse(res.merchant.toLowerCase().contains("xx1234"));
        assertTrue(res.merchant.contains("Chai Point"));
    }

    @Test
    public void generatesStableDedupeFingerprintWithinBucket() {
        long base = 1_700_000_040_000L;
        UpiNotificationParser.ParsedUpiNotification a =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹100 to Uber", base);
        UpiNotificationParser.ParsedUpiNotification b =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹100 to Uber", base + 5_000L);
        UpiNotificationParser.ParsedUpiNotification c =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹100 to Uber", base + 240_000L);
        assertNotNull(a);
        assertNotNull(b);
        assertNotNull(c);
        assertEquals(a.fingerprint, b.fingerprint);
        assertNotEquals(a.fingerprint, c.fingerprint);
    }

    @Test
    public void supportsAllThirteenAllowlistedApps() {
        assertEquals(13, UpiAppRegistry.getAll().size());
        assertFalse(UpiAppRegistry.isAllowlisted("com.whatsapp"));
        assertFalse(UpiAppRegistry.isAllowlisted("com.google.android.apps.messaging"));
        assertTrue(UpiAppRegistry.isAllowlisted("com.naviapp"));
        assertTrue(UpiAppRegistry.isAllowlisted("money.super.payments"));
        assertTrue(UpiAppRegistry.isAllowlisted("com.mobikwik_new"));
        assertTrue(UpiAppRegistry.isAllowlisted("money.jupiter"));
        assertTrue(UpiAppRegistry.isAllowlisted("com.epifi.paisa"));
        assertTrue(UpiAppRegistry.isAllowlisted("indwin.c3.shareapp"));
        assertTrue(UpiAppRegistry.isAllowlisted("com.fampay.in"));
    }
}
