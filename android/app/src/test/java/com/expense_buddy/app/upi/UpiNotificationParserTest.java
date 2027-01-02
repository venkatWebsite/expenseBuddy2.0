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
    private static final String GMAIL = "com.google.android.gm";
    private static final String OUTLOOK = "com.microsoft.office.outlook";
    private static final String SAMSUNG_MAIL = "com.samsung.android.email.provider";
    private static final String YAHOO_MAIL = "com.yahoo.mobile.client.android.mail";
    private static final String HDFC_APP = "com.hdfcbank.android.now";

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
        assertEquals("upi_app", res.sourceKind);
        assertEquals("expense|250.50", res.crossSourceKey);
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
    public void parsesVerifiedBankEmailAlertsUnderFiveHundred() {
        UpiNotificationParser.ParsedUpiNotification hdfc =
                UpiNotificationParser.parse(
                        GMAIL,
                        "HDFC Bank InstaAlerts",
                        "Rs.120.00 has been debited from account **1234 to VPA tea@okicici CHAI POINT on 01-01-27. Ref 700123456789",
                        1_700_000_000_000L);
        assertNotNull(hdfc);
        assertEquals(120.0, hdfc.amount, 0.001);
        assertEquals("expense", hdfc.type);
        assertEquals("CHAI POINT", hdfc.merchant);
        assertEquals("HDFC Bank Email", hdfc.upiAppLabel);
        assertEquals("bank_email", hdfc.sourceKind);
        assertFalse(hdfc.merchant.contains("@"));
        assertFalse(hdfc.merchant.contains("1234"));
        assertFalse(hdfc.merchant.contains("700123456789"));

        UpiNotificationParser.ParsedUpiNotification icici =
                UpiNotificationParser.parse(
                        GMAIL,
                        "ICICI Bank",
                        "Acct XX1234 debited for Rs.85.00; Info: UPI/ZOMATO. Avl Bal INR 12,450.00",
                        1_700_000_000_000L);
        assertNotNull(icici);
        assertEquals(85.0, icici.amount, 0.001);
        assertEquals("ZOMATO", icici.merchant);
        assertEquals("ICICI Bank Email", icici.upiAppLabel);

        UpiNotificationParser.ParsedUpiNotification axis =
                UpiNotificationParser.parse(
                        OUTLOOK,
                        "Axis Bank",
                        "Your A/c XX5678 is debited by INR 45.00. Info: UPI/P2M/700123456789/SWIGGY",
                        1_700_000_000_000L);
        assertNotNull(axis);
        assertEquals(45.0, axis.amount, 0.001);
        assertEquals("SWIGGY", axis.merchant);
        assertEquals("merchant", axis.partyType);

        UpiNotificationParser.ParsedUpiNotification sbi =
                UpiNotificationParser.parse(
                        SAMSUNG_MAIL,
                        "SBI Alert",
                        "Your A/c XX1234 is debited by Rs.250.00 on 01Jan27 trf to RAHUL SHARMA Refno 700123456789",
                        1_700_000_000_000L);
        assertNotNull(sbi);
        assertEquals(250.0, sbi.amount, 0.001);
        assertEquals("RAHUL SHARMA", sbi.merchant);
        assertEquals("person", sbi.partyType);

        UpiNotificationParser.ParsedUpiNotification credit =
                UpiNotificationParser.parse(
                        YAHOO_MAIL,
                        "HDFC Bank InstaAlerts",
                        "Rs.300.00 has been credited to account **1234 by VPA priya@okaxis PRIYA VERMA on 01-01-27",
                        1_700_000_000_000L);
        assertNotNull(credit);
        assertEquals(300.0, credit.amount, 0.001);
        assertEquals("income", credit.type);
        assertEquals("PRIYA VERMA", credit.merchant);
    }

    @Test
    public void parsesBankAppPushNotifications() {
        UpiNotificationParser.ParsedUpiNotification bankPush =
                UpiNotificationParser.parse(
                        HDFC_APP,
                        "HDFC Bank",
                        "Rs.180.00 spent on account **1234 at STARBUCKS on 01-01-27",
                        1_700_000_000_000L);
        assertNotNull(bankPush);
        assertEquals(180.0, bankPush.amount, 0.001);
        assertEquals("expense", bankPush.type);
        assertEquals("STARBUCKS", bankPush.merchant);
        assertEquals("bank_app", bankPush.sourceKind);
        assertEquals("HDFC Bank", bankPush.upiAppLabel);
    }

    @Test
    public void rejectsPersonalEmailsStatementsAndBankOtps() {
        assertNull(UpiNotificationParser.parse(GMAIL, "Rahul Sharma", "Hey, I paid ₹200 for lunch today", 1000L));
        assertNull(UpiNotificationParser.parse(GMAIL, "Amit", "I went to HDFC Bank and paid ₹200 for coffee", 1000L));
        assertNull(UpiNotificationParser.parse(GMAIL, "HDFC Bank", "Your monthly e-statement for account **1234 is ready. Total due Rs. 4,500", 1000L));
        assertNull(UpiNotificationParser.parse(GMAIL, "HDFC Bank InstaAlerts", "Your OTP for INR 250.00 transaction is 654321", 1000L));
    }

    @Test
    public void generatesStableDedupeFingerprintAndCrossSourceKey() {
        long base = 1_700_000_040_000L;
        UpiNotificationParser.ParsedUpiNotification a =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹250 to Swiggy", base);
        UpiNotificationParser.ParsedUpiNotification b =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹250 to Swiggy", base + 5_000L);
        UpiNotificationParser.ParsedUpiNotification c =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹250 to Swiggy", base + 240_000L);
        UpiNotificationParser.ParsedUpiNotification email =
                UpiNotificationParser.parse(
                        GMAIL,
                        "HDFC Bank InstaAlerts",
                        "Rs.250.00 debited from account **1234 to VPA swiggy@axisbank SWIGGY on 01-01-27",
                        base + 10_000L);
        assertNotNull(a);
        assertNotNull(b);
        assertNotNull(c);
        assertNotNull(email);
        assertEquals(a.fingerprint, b.fingerprint);
        assertNotEquals(a.fingerprint, c.fingerprint);
        assertEquals(a.crossSourceKey, email.crossSourceKey);
        assertNotEquals(a.sourceKind, email.sourceKind);
    }

    @Test
    public void supportsAllAllowlistsAndDefaultsToTopThreeUpiApps() {
        assertEquals(13, UpiAppRegistry.getAll().size());
        assertEquals(3, UpiAppRegistry.getDefaultPackages().size());
        assertTrue(UpiAppRegistry.getDefaultPackages().contains(GPAY));
        assertTrue(UpiAppRegistry.getDefaultPackages().contains(PHONEPE));
        assertTrue(UpiAppRegistry.getDefaultPackages().contains(PAYTM));
        assertFalse(UpiAppRegistry.getDefaultPackages().contains(BHIM));
        assertFalse(UpiAppRegistry.getDefaultPackages().contains(CRED));
        assertEquals(22, UpiAppRegistry.getAllBankApps().size());
        assertEquals(4, UpiAppRegistry.getAllEmailApps().size());
        assertTrue(UpiAppRegistry.isBankApp(HDFC_APP));
        assertTrue(UpiAppRegistry.isBankApp("com.enstage.wibmo.hdfc"));
        assertTrue(UpiAppRegistry.isBankApp("com.sbi.upi"));
        assertTrue(UpiAppRegistry.isBankApp("com.upi.axispay"));
        assertTrue(UpiAppRegistry.isEmailApp(GMAIL));
        assertFalse(UpiAppRegistry.isAllowlisted("com.whatsapp"));
        assertFalse(UpiAppRegistry.isAllowlisted("com.google.android.apps.messaging"));
        assertFalse(UpiAppRegistry.isBankApp("com.whatsapp"));
        assertFalse(UpiAppRegistry.isEmailApp("com.whatsapp"));
    }

    @Test
    public void parsesSmallTransactionsUnderOrEqualFiveHundred() {
        UpiNotificationParser.ParsedUpiNotification small =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹25 to Chai Point", 1_700_000_000_000L);
        assertNotNull(small);
        assertEquals(25.0, small.amount, 0.001);
        assertEquals("expense", small.type);

        UpiNotificationParser.ParsedUpiNotification boundary =
                UpiNotificationParser.parse(PHONEPE, "PhonePe", "Paid ₹500 to Swiggy", 1_700_000_000_000L);
        assertNotNull(boundary);
        assertEquals(500.0, boundary.amount, 0.001);
        assertEquals("expense", boundary.type);
    }

    @Test
    public void parsesV24P2pVariantsNbspSuffixTeasersAndEmailFooters() {
        UpiNotificationParser.ParsedUpiNotification nbsp =
                UpiNotificationParser.parse(GPAY, "Google Pay", "You paid ₹\u00A0500.00 to Rahul Sharma", 1_700_000_000_000L);
        assertNotNull(nbsp);
        assertEquals(500.0, nbsp.amount, 0.001);
        assertEquals("Rahul Sharma", nbsp.merchant);
        assertEquals("person", nbsp.partyType);

        UpiNotificationParser.ParsedUpiNotification suffix =
                UpiNotificationParser.parse(PHONEPE, "PhonePe", "Sent 500 Rs to Priya Verma", 1_700_000_000_000L);
        assertNotNull(suffix);
        assertEquals(500.0, suffix.amount, 0.001);
        assertEquals("Priya Verma", suffix.merchant);

        UpiNotificationParser.ParsedUpiNotification transfer =
                UpiNotificationParser.parse(PAYTM, "Paytm", "Money transfer of ₹500 to Rahul Sharma successful", 1_700_000_000_000L);
        assertNotNull(transfer);
        assertEquals(500.0, transfer.amount, 0.001);
        assertEquals("Rahul Sharma", transfer.merchant);

        UpiNotificationParser.ParsedUpiNotification paySuccess =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Payment successful: ₹500 to Priya Verma", 1_700_000_000_000L);
        assertNotNull(paySuccess);
        assertEquals(500.0, paySuccess.amount, 0.001);
        assertEquals("Priya Verma", paySuccess.merchant);

        UpiNotificationParser.ParsedUpiNotification directName =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid Rahul Sharma ₹500", 1_700_000_000_000L);
        assertNotNull(directName);
        assertEquals(500.0, directName.amount, 0.001);
        assertEquals("Rahul Sharma", directName.merchant);

        UpiNotificationParser.ParsedUpiNotification withColon =
                UpiNotificationParser.parse(PHONEPE, "PhonePe", "Sent ₹500 to: Vikram Singh", 1_700_000_000_000L);
        assertNotNull(withColon);
        assertEquals(500.0, withColon.amount, 0.001);
        assertEquals("Vikram Singh", withColon.merchant);

        UpiNotificationParser.ParsedUpiNotification withTrailingScratch =
                UpiNotificationParser.parse(GPAY, "Google Pay", "Paid ₹500 to Rahul Sharma! Tap to unlock a scratch card", 1_700_000_000_000L);
        assertNotNull(withTrailingScratch);
        assertEquals(500.0, withTrailingScratch.amount, 0.001);
        assertEquals("Rahul Sharma", withTrailingScratch.merchant);

        assertNull(UpiNotificationParser.parse(GPAY, "Reward", "You unlocked a scratch card! Win up to ₹500 cashback offer", 1000L));

        UpiNotificationParser.ParsedUpiNotification hdfcFooter =
                UpiNotificationParser.parse(
                        GMAIL,
                        "HDFC Bank InstaAlerts",
                        "Dear Customer, Rs.500.00 has been debited from account **1234 to VPA rahul@okaxis RAHUL SHARMA on 02-01-27. If you did not perform this transaction or it failed please report. Click here to unsubscribe from offers.",
                        1_700_000_000_000L);
        assertNotNull(hdfcFooter);
        assertEquals(500.0, hdfcFooter.amount, 0.001);
        assertEquals("RAHUL SHARMA", hdfcFooter.merchant);
        assertEquals("HDFC Bank Email", hdfcFooter.upiAppLabel);
    }

    @Test
    public void parsesVerifiedBankSmsAlertsAndRejectsUnsafeSenders() {
        String gMsg = "com.google.android.apps.messaging";
        String sMsg = "com.samsung.android.messaging";
        assertTrue(UpiAppRegistry.isSmsApp(gMsg));
        assertTrue(UpiAppRegistry.isSmsApp(sMsg));
        assertFalse(UpiAppRegistry.isAllowlisted(gMsg));
        assertFalse(UpiAppRegistry.isSmsApp("com.whatsapp"));

        UpiNotificationParser.ParsedUpiNotification sbiDebit =
                UpiNotificationParser.parse(
                        gMsg,
                        "AD-SBIUPI-S",
                        "Dear UPI user A/C X6299 debited by 500.00 on date 02Jan27 trf to RAHUL SHARMA Refno 700123456789",
                        1_700_000_000_000L);
        assertNotNull(sbiDebit);
        assertEquals(500.0, sbiDebit.amount, 0.001);
        assertEquals("expense", sbiDebit.type);
        assertEquals("RAHUL SHARMA", sbiDebit.merchant);
        assertEquals("person", sbiDebit.partyType);
        assertEquals("SBI SMS", sbiDebit.upiAppLabel);
        assertEquals("bank_sms_alert", sbiDebit.sourceKind);

        UpiNotificationParser.ParsedUpiNotification sbiCredit =
                UpiNotificationParser.parse(
                        sMsg,
                        "VM-SBIINB",
                        "Dear SBI User, your A/c X6299-credited by 500.0 on 02Jan27 transfer from PRIYA VERMA",
                        1_700_000_000_000L);
        assertNotNull(sbiCredit);
        assertEquals(500.0, sbiCredit.amount, 0.001);
        assertEquals("income", sbiCredit.type);
        assertEquals("PRIYA VERMA", sbiCredit.merchant);

        UpiNotificationParser.ParsedUpiNotification iciciDebit =
                UpiNotificationParser.parse(
                        gMsg,
                        "JD-ICICIB-S",
                        "ICICI Bank Acct XX123 debited for Rs 500.00 on 02-Jan-27; RAHUL SHARMA credited. UPI:700123456789.",
                        1_700_000_000_000L);
        assertNotNull(iciciDebit);
        assertEquals(500.0, iciciDebit.amount, 0.001);
        assertEquals("expense", iciciDebit.type);
        assertEquals("RAHUL SHARMA", iciciDebit.merchant);
        assertEquals("ICICI Bank SMS", iciciDebit.upiAppLabel);

        UpiNotificationParser.ParsedUpiNotification hdfcSms =
                UpiNotificationParser.parse(
                        gMsg,
                        "VK-HDFCBK-S",
                        "Sent Rs.500.00 From HDFC Bank A/C *1234 To RAHUL SHARMA On 02/01/27 Ref 700123456789 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808",
                        1_700_000_000_000L);
        assertNotNull(hdfcSms);
        assertEquals(500.0, hdfcSms.amount, 0.001);
        assertEquals("expense", hdfcSms.type);
        assertEquals("RAHUL SHARMA", hdfcSms.merchant);
        assertEquals("HDFC Bank SMS", hdfcSms.upiAppLabel);

        UpiNotificationParser.ParsedUpiNotification canaraSms =
                UpiNotificationParser.parse(
                        gMsg,
                        "AX-CANBNK-S",
                        "Rs.120.00 debited from A/C XX9988 to CHAI POINT on 02-01-27 Ref 700123456700. Avail.bal Rs.14,500.00",
                        1_700_000_000_000L);
        assertNotNull(canaraSms);
        assertEquals(120.0, canaraSms.amount, 0.001);
        assertEquals("CHAI POINT", canaraSms.merchant);
        assertEquals("Canara Bank SMS", canaraSms.upiAppLabel);

        // Strict rejections
        assertNull(UpiNotificationParser.parse(gMsg, "+91 98765 43210", "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul", 1000L));
        assertNull(UpiNotificationParser.parse(gMsg, "Rahul Sharma", "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul", 1000L));
        assertNull(UpiNotificationParser.parse(gMsg, "AD-HDFCBK-P", "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul", 1000L));
        assertNull(UpiNotificationParser.parse(gMsg, "AD-HDFCBK-S", "Your OTP for Rs.500 is 654321", 1000L));
        assertNull(UpiNotificationParser.parse(gMsg, "", "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul", 1000L));
        assertNull(UpiNotificationParser.parse("com.whatsapp", "AD-HDFCBK-S", "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul", 1000L));
    }

    @Test
    public void parsesIdfcBankSmsDltFallbackAndDiagnostics() {
        String gMsg = "com.google.android.apps.messaging";

        UpiNotificationParser.ParseDiagnostic idfcDiag =
                UpiNotificationParser.parseWithDiagnostic(
                        gMsg,
                        "AD-IDFCBK-S",
                        "Your A/c XX7195 debited by Rs. 100.00 on 02/01/27; VEN-KATARAMANAN P credited. RRN 676233869135. Available balance Rs. 68,171.66. Team IDFC FIRST Bank",
                        1_700_000_000_000L);
        assertEquals("captured", idfcDiag.diagCode);
        assertNotNull(idfcDiag.parsed);
        assertEquals(100.0, idfcDiag.parsed.amount, 0.001);
        assertEquals("expense", idfcDiag.parsed.type);
        assertEquals("VEN-KATARAMANAN P", idfcDiag.parsed.merchant);
        assertEquals("person", idfcDiag.parsed.partyType);
        assertEquals("IDFC FIRST Bank SMS", idfcDiag.parsed.upiAppLabel);
        assertEquals("bank_sms_alert", idfcDiag.parsed.sourceKind);

        UpiNotificationParser.ParseDiagnostic dltFallbackDiag =
                UpiNotificationParser.parseWithDiagnostic(
                        gMsg,
                        "AX-NEWBNK-S",
                        "Your A/c XX4321 debited by Rs. 250.00 on 02/01/27; CHAI POINT credited. RRN 123456789012. Team Bank of Maharashtra",
                        1_700_000_000_000L);
        assertEquals("captured", dltFallbackDiag.diagCode);
        assertNotNull(dltFallbackDiag.parsed);
        assertEquals(250.0, dltFallbackDiag.parsed.amount, 0.001);
        assertEquals("expense", dltFallbackDiag.parsed.type);
        assertEquals("CHAI POINT", dltFallbackDiag.parsed.merchant);
        assertEquals("Bank of Maharashtra SMS", dltFallbackDiag.parsed.upiAppLabel);
        assertEquals("bank_sms_alert", dltFallbackDiag.parsed.sourceKind);

        UpiNotificationParser.ParseDiagnostic zomatoDiag =
                UpiNotificationParser.parseWithDiagnostic(
                        gMsg,
                        "AD-ZOMATO-S",
                        "Rs.500.00 debited from your wallet on 02/01/27. Ref 123456789012.",
                        1_700_000_000_000L);
        assertNull(zomatoDiag.parsed);
        assertEquals("sender_unverified", zomatoDiag.diagCode);

        UpiNotificationParser.ParseDiagnostic otpDiag =
                UpiNotificationParser.parseWithDiagnostic(
                        gMsg,
                        "AD-IDFCBK-S",
                        "Your OTP for Rs.500.00 txn is 654321. Do not share.",
                        1_700_000_000_000L);
        assertNull(otpDiag.parsed);
        assertEquals("otp_or_promo", otpDiag.diagCode);
    }

    @Test
    public void parsesDebitEmailAlertsWithSecurityFootersAndRejectsRealOtps() {
        UpiNotificationParser.ParsedUpiNotification debitWithOtpFooter =
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "Account Alert: Debit Transaction",
                        "Dear Customer, Your A/c XX1234 has been debited by INR 500.00 on 02-01-2027 towards UPI/P2M/700123456789/Swiggy. Updated Balance: INR 12,345.00. If you have not authorized this transaction, please report immediately. Do not share your OTP, MPIN, UPI PIN or CVV with anyone.",
                        1_700_000_000_000L);
        assertNotNull(debitWithOtpFooter);
        assertEquals(500.0, debitWithOtpFooter.amount, 0.001);
        assertEquals("expense", debitWithOtpFooter.type);
        assertEquals("Swiggy", debitWithOtpFooter.merchant);

        UpiNotificationParser.ParsedUpiNotification debitOnlyNeverShare =
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <noreply@sample.bank.in>",
                        "Debit Alert",
                        "Dear Customer, Rs.250.00 has been debited from account XX1234 to VPA tea@okaxis on 02-01-27. Never share your OTP, CVV, PIN or password with anyone.",
                        1_700_000_000_000L);
        assertNotNull(debitOnlyNeverShare);
        assertEquals(250.0, debitOnlyNeverShare.amount, 0.001);
        assertEquals("expense", debitOnlyNeverShare.type);

        UpiNotificationParser.ParsedUpiNotification debitInrDot =
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "Transaction Alert",
                        "Dear Customer, INR. 300.00 has been debited from A/c no. XX1234 on 02-01-27. Info: UPI/P2M/700123456789/Uber. If this transaction was not requested by you, call 18001234567.",
                        1_700_000_000_000L);
        assertNotNull(debitInrDot);
        assertEquals(300.0, debitInrDot.amount, 0.001);
        assertEquals("expense", debitInrDot.type);
        assertEquals("Uber", debitInrDot.merchant);

        UpiNotificationParser.ParsedUpiNotification debitFailedDisclaimer =
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "Debit Alert",
                        "Your A/c XX1234 has been debited by INR 450.00 on 02-01-27 Ref 700123456789. In case of failed transaction, money will be reversed in 3-5 working days.",
                        1_700_000_000_000L);
        assertNotNull(debitFailedDisclaimer);
        assertEquals(450.0, debitFailedDisclaimer.amount, 0.001);
        assertEquals("expense", debitFailedDisclaimer.type);

        UpiNotificationParser.ParsedUpiNotification creditWithOtpFooter =
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "Credit Alert",
                        "Dear Customer, Your A/c XX1234 has been credited with INR 500.00 on 02-01-27. Never share your OTP or PIN with anyone.",
                        1_700_000_000_000L);
        assertNotNull(creditWithOtpFooter);
        assertEquals(500.0, creditWithOtpFooter.amount, 0.001);
        assertEquals("income", creditWithOtpFooter.type);

        // Real OTP emails and real failed alerts must still be rejected
        assertNull(
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "OTP for your transaction",
                        "Your OTP for UPI transaction of Rs. 500.00 is 123456. Do not share this OTP with anyone.",
                        1_700_000_000_000L));
        assertNull(
                UpiNotificationParser.parseEmailAlert(
                        "Alerts <alerts@sample.bank.in>",
                        "Transaction Failed",
                        "Dear Customer, Your UPI transaction of INR 500.00 has failed.",
                        1_700_000_000_000L));
    }

    @Test
    public void parsesBankEmailDisclaimersAndHtmlTablePayeesWhileRejectingRealOtps() {
        UpiNotificationParser.ParsedUpiNotification withDisclaimer =
                UpiNotificationParser.parse(
                        GMAIL,
                        "IDFC FIRST Bank",
                        "Dear Customer, your A/c XX7195 is debited by Rs. 150.00 on 02/01/27 to SWIGGY. Ref 676233869136. Important Security Tip: IDFC FIRST Bank will never ask for OTP/CVV/MPIN, do not share. Apply now for pre-approved loan. Team IDFC FIRST Bank",
                        1_700_000_000_000L);
        assertNotNull(withDisclaimer);
        assertEquals(150.0, withDisclaimer.amount, 0.001);
        assertEquals("expense", withDisclaimer.type);
        assertEquals("SWIGGY", withDisclaimer.merchant);
        assertEquals("IDFC FIRST Bank Email", withDisclaimer.upiAppLabel);
        assertEquals("bank_email", withDisclaimer.sourceKind);

        UpiNotificationParser.ParsedUpiNotification htmlTableBeneficiary =
                UpiNotificationParser.parse(
                        GMAIL,
                        "IDFC FIRST Bank Transaction Alert",
                        "Transaction Alert Amount: Rs. 250.00 Account: XX7195 Debited Beneficiary: VEN-KATARAMANAN P UTR: 676233869199 Important Security Notice: IDFC FIRST Bank will never ask for OTP or MPIN.",
                        1_700_000_000_000L);
        assertNotNull(htmlTableBeneficiary);
        assertEquals(250.0, htmlTableBeneficiary.amount, 0.001);
        assertEquals("VEN-KATARAMANAN P", htmlTableBeneficiary.merchant);
        assertNotEquals("Bank Payment", htmlTableBeneficiary.merchant);
        assertEquals("IDFC FIRST Bank Email", htmlTableBeneficiary.upiAppLabel);

        UpiNotificationParser.ParsedUpiNotification htmlTableMerchant =
                UpiNotificationParser.parse(
                        GMAIL,
                        "IDFC FIRST Bank Transaction Alert",
                        "Your account XX7195 is debited. Amount: Rs. 320.00 Merchant: SWIGGY Txn Ref: 676233869200. Regards, Team IDFC FIRST Bank",
                        1_700_000_000_000L);
        assertNotNull(htmlTableMerchant);
        assertEquals(320.0, htmlTableMerchant.amount, 0.001);
        assertEquals("SWIGGY", htmlTableMerchant.merchant);

        assertNull(
                UpiNotificationParser.parse(
                        GMAIL,
                        "OTP for UPI transaction",
                        "Your OTP for Rs. 500 is 654321. Do not share with anyone.",
                        1_700_000_000_000L));
    }
}
