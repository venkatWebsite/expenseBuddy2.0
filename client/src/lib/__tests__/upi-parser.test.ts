import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  UPI_APPS,
  BANK_APP_NAMES,
  EMAIL_ALERT_APP_NAMES,
  parseEmailAlertText,
  parseUpiNotificationText,
  suggestCategoryForUpi,
} from "../upi-parser";
import { DEFAULT_UPI_SETTINGS, computeUpiExpenseSpend } from "../upi-storage";
import type { Transaction } from "../mock-data";

describe("UPI & Bank Alert Notification Parser", () => {
  it("contains all 13 dedicated UPI apps, defaults to top 3, and disables fallbacks by default", () => {
    assert.equal(UPI_APPS.length, 13);
    assert.equal(BANK_APP_NAMES.length, 14);
    assert.equal(EMAIL_ALERT_APP_NAMES.length, 4);
    assert.deepEqual(DEFAULT_UPI_SETTINGS.enabledAppIds, ["google_pay", "phonepe", "paytm"]);
    assert.equal(DEFAULT_UPI_SETTINGS.trackBankApps, false);
    assert.equal(DEFAULT_UPI_SETTINGS.trackBankEmails, false);
    const pkgs = new Set(UPI_APPS.map((a) => a.packageName));
    assert.equal(pkgs.has("com.whatsapp"), false);
    assert.equal(pkgs.has("com.google.android.apps.messaging"), false);
    assert.equal(pkgs.has("com.google.android.apps.nbu.paisa.user"), true);
    assert.equal(pkgs.has("com.phonepe.app"), true);
    assert.equal(pkgs.has("net.one97.paytm"), true);
  });

  it("parses Google Pay merchant expense and classifies category as Food & Dining", () => {
    const parsed = parseUpiNotificationText({
      appId: "google_pay",
      title: "Google Pay",
      text: "Paid ₹350.00 to Swiggy",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(parsed);
    assert.equal(parsed.amount, 350);
    assert.equal(parsed.type, "expense");
    assert.equal(parsed.merchant, "Swiggy");
    assert.equal(parsed.partyType, "merchant");
    assert.equal(parsed.sourceKind, "upi_app");
    assert.equal(parsed.crossSourceKey, "expense|350.00");
    const cat = suggestCategoryForUpi(parsed.merchant, parsed.type, parsed.partyType);
    assert.equal(cat.category, "Food & Dining");
  });

  it("parses P2P outgoing & incoming transfers accurately", () => {
    const debit = parseUpiNotificationText({
      appId: "phonepe",
      title: "PhonePe",
      text: "Paid ₹750 to Rahul Sharma",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(debit);
    assert.equal(debit.type, "expense");
    assert.equal(debit.merchant, "Rahul Sharma");
    assert.equal(debit.partyType, "person");
    assert.equal(
      suggestCategoryForUpi(debit.merchant, debit.type, debit.partyType).category,
      "Transfers & P2P",
    );

    const credit = parseUpiNotificationText({
      appId: "google_pay",
      title: "Google Pay",
      text: "Priya Verma paid you ₹500",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(credit);
    assert.equal(credit.type, "income");
    assert.equal(credit.merchant, "Priya Verma");
    assert.equal(credit.partyType, "person");
    assert.equal(
      suggestCategoryForUpi(credit.merchant, credit.type, credit.partyType).category,
      "Peer Transfer",
    );
  });

  it("parses small transactions of ₹500 or less with no minimum floor", () => {
    const chai = parseUpiNotificationText({
      appId: "google_pay",
      title: "Google Pay",
      text: "Paid ₹40 to Chai Point",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(chai);
    assert.equal(chai.amount, 40);
    assert.equal(chai.merchant, "Chai Point");

    const boundary = parseUpiNotificationText({
      appId: "phonepe",
      title: "PhonePe",
      text: "Paid ₹500 to Swiggy",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(boundary);
    assert.equal(boundary.amount, 500);
    assert.equal(boundary.merchant, "Swiggy");
  });

  it("parses verified Indian bank email alerts for ≤ ₹500 RBI fallback", () => {
    const hdfc = parseUpiNotificationText({
      appId: "bank_email",
      text: "HDFC Bank InstaAlerts: Rs.120.00 has been debited from account **1234 to VPA tea@okicici CHAI POINT on 01-01-27. Ref 700123456789",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(hdfc);
    assert.equal(hdfc.amount, 120);
    assert.equal(hdfc.type, "expense");
    assert.equal(hdfc.merchant, "CHAI POINT");
    assert.equal(hdfc.upiAppLabel, "HDFC Bank Email");
    assert.equal(hdfc.sourceKind, "bank_email");
    assert.equal(hdfc.merchant.includes("@"), false);
    assert.equal(hdfc.merchant.includes("1234"), false);
    assert.equal(hdfc.merchant.includes("700123456789"), false);
    assert.equal(suggestCategoryForUpi(hdfc.merchant, hdfc.type, hdfc.partyType).category, "Food & Dining");

    const icici = parseUpiNotificationText({
      packageName: "com.google.android.gm",
      title: "ICICI Bank",
      text: "Acct XX1234 debited for Rs.85.00; Info: UPI/ZOMATO. Avl Bal INR 12,450.00",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(icici);
    assert.equal(icici.amount, 85);
    assert.equal(icici.merchant, "ZOMATO");
    assert.equal(icici.upiAppLabel, "ICICI Bank Email");
    assert.equal(suggestCategoryForUpi(icici.merchant, icici.type, icici.partyType).category, "Food & Dining");

    const axis = parseUpiNotificationText({
      packageName: "com.microsoft.office.outlook",
      title: "Axis Bank",
      text: "Your A/c XX5678 is debited by INR 45.00. Info: UPI/P2M/700123456789/SWIGGY",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(axis);
    assert.equal(axis.amount, 45);
    assert.equal(axis.merchant, "SWIGGY");
    assert.equal(axis.partyType, "merchant");
    assert.equal(axis.upiAppLabel, "Axis Bank Email");

    const sbi = parseUpiNotificationText({
      packageName: "com.samsung.android.email.provider",
      title: "SBI Alert",
      text: "Your A/c XX1234 is debited by Rs.250.00 on 01Jan27 trf to RAHUL SHARMA Refno 700123456789",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(sbi);
    assert.equal(sbi.amount, 250);
    assert.equal(sbi.merchant, "RAHUL SHARMA");
    assert.equal(sbi.partyType, "person");
    assert.equal(suggestCategoryForUpi(sbi.merchant, sbi.type, sbi.partyType).category, "Transfers & P2P");

    const credit = parseUpiNotificationText({
      packageName: "com.yahoo.mobile.client.android.mail",
      title: "HDFC Bank InstaAlerts",
      text: "Rs.300.00 has been credited to account **1234 by VPA priya@okaxis PRIYA VERMA on 01-01-27",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(credit);
    assert.equal(credit.amount, 300);
    assert.equal(credit.type, "income");
    assert.equal(credit.merchant, "PRIYA VERMA");
    assert.equal(suggestCategoryForUpi(credit.merchant, credit.type, credit.partyType).category, "Peer Transfer");
  });

  it("parses Indian bank app push notifications", () => {
    const bankPush = parseUpiNotificationText({
      packageName: "com.hdfcbank.android.now",
      title: "HDFC Bank",
      text: "Rs.180.00 spent on account **1234 at STARBUCKS on 01-01-27",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(bankPush);
    assert.equal(bankPush.amount, 180);
    assert.equal(bankPush.type, "expense");
    assert.equal(bankPush.merchant, "STARBUCKS");
    assert.equal(bankPush.sourceKind, "bank_app");
    assert.equal(bankPush.upiAppLabel, "HDFC Bank");
  });

  it("rejects personal emails, casual bank mentions, e-statements, and bank OTP emails", () => {
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.gm",
        title: "Rahul Sharma",
        text: "Hey, I paid ₹200 for lunch today",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.gm",
        title: "Amit",
        text: "I went to HDFC Bank and paid ₹200 for coffee",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.gm",
        title: "HDFC Bank",
        text: "Your monthly e-statement for account **1234 is ready. Total due Rs. 4,500",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.gm",
        title: "HDFC Bank InstaAlerts",
        text: "Your OTP for INR 250.00 transaction is 654321",
      }),
      null,
    );
  });

  it("strips balance clauses and parses Indian comma formatting", () => {
    const parsed = parseUpiNotificationText({
      appId: "paytm",
      title: "Paytm",
      text: "Paid Rs. 1,25,000.50 to Apollo Pharmacy. Avl Bal: Rs. 4,50,000.00",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(parsed);
    assert.equal(parsed.amount, 125000.5);
    assert.equal(parsed.merchant, "Apollo Pharmacy");
    assert.equal(parsed.partyType, "merchant");
    assert.equal(
      suggestCategoryForUpi(parsed.merchant, parsed.type, parsed.partyType).category,
      "Health & Fitness",
    );
  });

  it("auto-categorizes transport, bills, shopping, and entertainment merchants", () => {
    assert.equal(suggestCategoryForUpi("Uber India", "expense", "merchant").category, "Transportation");
    assert.equal(suggestCategoryForUpi("Jio Prepaid", "expense", "merchant").category, "Bills & Utilities");
    assert.equal(suggestCategoryForUpi("Flipkart", "expense", "merchant").category, "Shopping");
    assert.equal(suggestCategoryForUpi("BookMyShow", "expense", "merchant").category, "Entertainment");
  });

  it("rejects OTP, PIN, collect requests, failed alerts, promos, and Amazon shipping", () => {
    assert.equal(
      parseUpiNotificationText({ appId: "google_pay", text: "Your OTP for UPI login is 482910" }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({ appId: "phonepe", text: "Enter your UPI PIN to verify ₹500" }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({ appId: "paytm", text: "Amit requested ₹300 via collect request" }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({ appId: "bhim", text: "Payment of ₹450 to Zomato failed" }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({ appId: "cred", text: "Win up to ₹500 cashback offer on scratch card" }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({ appId: "amazon_pay", text: "Your package of ₹999 has been shipped" }),
      null,
    );
    assert.ok(
      parseUpiNotificationText({ appId: "amazon_pay", text: "Paid ₹499 via Amazon Pay UPI to BigBasket" }),
    );
    assert.equal(
      parseUpiNotificationText({ packageName: "com.whatsapp", text: "Paid ₹500 to Swiggy" }),
      null,
    );
  });

  it("redacts VPAs, UTR numbers, and bank account suffixes", () => {
    const parsed = parseUpiNotificationText({
      appId: "google_pay",
      text: "Paid ₹200 to Chai Point chai@okaxis UTR 402398765432 A/c XX1234",
      timestamp: 1000,
    });
    assert.ok(parsed);
    assert.equal(parsed.merchant.includes("@"), false);
    assert.equal(parsed.merchant.includes("402398765432"), false);
    assert.equal(parsed.merchant.toLowerCase().includes("xx1234"), false);
    assert.equal(parsed.merchant, "Chai Point");
  });

  it("generates stable dedupe fingerprints and matching cross-source keys", () => {
    const base = 1_700_000_040_000;
    const a = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹250 to Swiggy", timestamp: base });
    const b = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹250 to Swiggy", timestamp: base + 5_000 });
    const c = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹250 to Swiggy", timestamp: base + 240_000 });
    const email = parseUpiNotificationText({
      appId: "bank_email",
      text: "HDFC Bank InstaAlerts: Rs.250.00 debited from account **1234 to VPA swiggy@axisbank SWIGGY on 01-01-27",
      timestamp: base + 10_000,
    });
    assert.ok(a && b && c && email);
    assert.equal(a.fingerprint, b.fingerprint);
    assert.notEqual(a.fingerprint, c.fingerprint);
    assert.equal(a.crossSourceKey, email.crossSourceKey);
    assert.notEqual(a.sourceKind, email.sourceKind);
  });

  it("computes weekly (Mon-Sun) and monthly UPI expenses separately from manual entries", () => {
    const ref = new Date("2027-01-06T12:00:00Z"); // Wednesday
    const tx: Transaction[] = [
      { id: "1", amount: 300, category: "Food & Dining", note: "Swiggy", date: "2027-01-05T12:00:00Z", type: "expense", icon: "Utensils", color: "", source: "upi" },
      { id: "2", amount: 700, category: "Transfers & P2P", note: "Rahul", date: "2027-01-01T12:00:00Z", type: "expense", icon: "ArrowLeftRight", color: "", source: "upi" }, // Friday prev week, same month
      { id: "3", amount: 900, category: "Food & Dining", note: "Cash lunch", date: "2027-01-05T12:00:00Z", type: "expense", icon: "Utensils", color: "", source: "manual" },
      { id: "4", amount: 500, category: "Peer Transfer", note: "Priya", date: "2027-01-05T12:00:00Z", type: "income", icon: "Users", color: "", source: "upi" },
    ];
    assert.equal(computeUpiExpenseSpend(tx, "weekly", ref), 300);
    assert.equal(computeUpiExpenseSpend(tx, "monthly", ref), 1000);
  });

  it("handles v2.4.0 ₹500 P2P variants, NBSP, currency suffixes, trailing teasers, and bank email footers", () => {
    const nbsp = parseUpiNotificationText({
      appId: "google_pay",
      text: "You paid ₹\u00A0500.00 to Rahul Sharma",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(nbsp);
    assert.equal(nbsp.amount, 500);
    assert.equal(nbsp.merchant, "Rahul Sharma");
    assert.equal(nbsp.partyType, "person");

    const suffix = parseUpiNotificationText({
      appId: "phonepe",
      text: "Sent 500 Rs to Priya Verma",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(suffix);
    assert.equal(suffix.amount, 500);
    assert.equal(suffix.merchant, "Priya Verma");

    const transfer = parseUpiNotificationText({
      appId: "paytm",
      text: "Money transfer of ₹500 to Rahul Sharma successful",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(transfer);
    assert.equal(transfer.amount, 500);
    assert.equal(transfer.merchant, "Rahul Sharma");

    const paySuccess = parseUpiNotificationText({
      appId: "google_pay",
      text: "Payment successful: ₹500 to Priya Verma",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(paySuccess);
    assert.equal(paySuccess.amount, 500);
    assert.equal(paySuccess.merchant, "Priya Verma");

    const directName = parseUpiNotificationText({
      appId: "google_pay",
      text: "Paid Rahul Sharma ₹500",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(directName);
    assert.equal(directName.amount, 500);
    assert.equal(directName.merchant, "Rahul Sharma");

    const withColon = parseUpiNotificationText({
      appId: "phonepe",
      text: "Sent ₹500 to: Vikram Singh",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(withColon);
    assert.equal(withColon.amount, 500);
    assert.equal(withColon.merchant, "Vikram Singh");

    const withTrailingScratch = parseUpiNotificationText({
      appId: "google_pay",
      text: "Paid ₹500 to Rahul Sharma! Tap to unlock a scratch card",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(withTrailingScratch);
    assert.equal(withTrailingScratch.amount, 500);
    assert.equal(withTrailingScratch.merchant, "Rahul Sharma");

    assert.equal(
      parseUpiNotificationText({
        appId: "google_pay",
        text: "You unlocked a scratch card! Win up to ₹500 cashback offer",
      }),
      null,
    );

    const hdfcFooter = parseUpiNotificationText({
      packageName: "com.google.android.gm",
      title: "HDFC Bank InstaAlerts",
      text: "Dear Customer, Rs.500.00 has been debited from account **1234 to VPA rahul@okaxis RAHUL SHARMA on 02-01-27. If you did not perform this transaction or it failed please report. Click here to unsubscribe from offers.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(hdfcFooter);
    assert.equal(hdfcFooter.amount, 500);
    assert.equal(hdfcFooter.merchant, "RAHUL SHARMA");
    assert.equal(hdfcFooter.upiAppLabel, "HDFC Bank Email");

    const payzapp = parseUpiNotificationText({
      packageName: "com.enstage.wibmo.hdfc",
      title: "PayZapp",
      text: "Paid ₹500 to Rahul Sharma via UPI",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(payzapp);
    assert.equal(payzapp.upiAppLabel, "HDFC PayZapp");
  });

  it("defaults autoSave to true and trackBankSms to false while keeping SMS apps out of UPI_APPS", () => {
    assert.equal(DEFAULT_UPI_SETTINGS.autoSave, true);
    assert.equal(DEFAULT_UPI_SETTINGS.trackBankSms, false);
    assert.deepEqual(DEFAULT_UPI_SETTINGS.enabledAppIds, ["google_pay", "phonepe", "paytm"]);
    const pkgs = new Set(UPI_APPS.map((a) => a.packageName));
    assert.equal(pkgs.has("com.whatsapp"), false);
    assert.equal(pkgs.has("com.google.android.apps.messaging"), false);
  });

  it("parses verified DLT Bank SMS alerts including SBI currency-less, ICICI debit+credited, HDFC footer, and Canara Avail.bal", () => {
    const sbiDebit = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "AD-SBIUPI-S",
      text: "Dear UPI user A/C X6299 debited by 500.00 on date 02Jan27 trf to RAHUL SHARMA Refno 700123456789",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(sbiDebit);
    assert.equal(sbiDebit.amount, 500);
    assert.equal(sbiDebit.type, "expense");
    assert.equal(sbiDebit.merchant, "RAHUL SHARMA");
    assert.equal(sbiDebit.partyType, "person");
    assert.equal(sbiDebit.upiAppLabel, "SBI SMS");
    assert.equal(sbiDebit.sourceKind, "bank_sms_alert");
    assert.equal(
      suggestCategoryForUpi(sbiDebit.merchant, sbiDebit.type, sbiDebit.partyType).category,
      "Transfers & P2P",
    );

    const sbiCredit = parseUpiNotificationText({
      packageName: "com.samsung.android.messaging",
      title: "VM-SBIINB",
      text: "Dear SBI User, your A/c X6299-credited by 500.0 on 02Jan27 transfer from PRIYA VERMA",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(sbiCredit);
    assert.equal(sbiCredit.amount, 500);
    assert.equal(sbiCredit.type, "income");
    assert.equal(sbiCredit.merchant, "PRIYA VERMA");
    assert.equal(
      suggestCategoryForUpi(sbiCredit.merchant, sbiCredit.type, sbiCredit.partyType).category,
      "Peer Transfer",
    );

    const iciciDebit = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "JD-ICICIB-S",
      text: "ICICI Bank Acct XX123 debited for Rs 500.00 on 02-Jan-27; RAHUL SHARMA credited. UPI:700123456789.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(iciciDebit);
    assert.equal(iciciDebit.amount, 500);
    assert.equal(iciciDebit.type, "expense");
    assert.equal(iciciDebit.merchant, "RAHUL SHARMA");
    assert.equal(iciciDebit.upiAppLabel, "ICICI Bank SMS");
    assert.equal(iciciDebit.sourceKind, "bank_sms_alert");

    const hdfcSms = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "VK-HDFCBK-S",
      text: "Sent Rs.500.00 From HDFC Bank A/C *1234 To RAHUL SHARMA On 02/01/27 Ref 700123456789 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(hdfcSms);
    assert.equal(hdfcSms.amount, 500);
    assert.equal(hdfcSms.type, "expense");
    assert.equal(hdfcSms.merchant, "RAHUL SHARMA");
    assert.equal(hdfcSms.upiAppLabel, "HDFC Bank SMS");

    const canaraSms = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "AX-CANBNK-S",
      text: "Rs.120.00 debited from A/C XX9988 to CHAI POINT on 02-01-27 Ref 700123456700. Avail.bal Rs.14,500.00",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(canaraSms);
    assert.equal(canaraSms.amount, 120);
    assert.equal(canaraSms.type, "expense");
    assert.equal(canaraSms.merchant, "CHAI POINT");
    assert.equal(canaraSms.upiAppLabel, "Canara Bank SMS");
  });

  it("strictly rejects phone numbers, personal contacts, -P promos, OTPs, empty senders, and WhatsApp for SMS alerts", () => {
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "+91 98765 43210",
        text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "Rahul Sharma",
        text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "AD-HDFCBK-P",
        text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "AD-HDFCBK-S",
        text: "Your OTP for Rs.500 is 654321",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "",
        text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
      }),
      null,
    );
    assert.equal(
      parseUpiNotificationText({
        packageName: "com.whatsapp",
        title: "AD-HDFCBK-S",
        text: "Sent Rs.500.00 from HDFC Bank A/C *1234 to Rahul",
      }),
      null,
    );
  });

  it("parses real IDFC FIRST Bank SMS (AD-IDFCBK-S), TRAI DLT bank-in-body fallback, and rejects non-bank DLT headers", () => {
    const idfc = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "AD-IDFCBK-S",
      text: "Your A/c XX7195 debited by Rs. 100.00 on 02/01/27; VEN-KATARAMANAN P credited. RRN 676233869135. Available balance Rs. 68,171.66. Team IDFC FIRST Bank",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(idfc);
    assert.equal(idfc.amount, 100);
    assert.equal(idfc.type, "expense");
    assert.equal(idfc.merchant, "VEN-KATARAMANAN P");
    assert.equal(idfc.partyType, "person");
    assert.equal(idfc.upiAppLabel, "IDFC FIRST Bank SMS");
    assert.equal(idfc.sourceKind, "bank_sms_alert");
    assert.equal(
      suggestCategoryForUpi(idfc.merchant, idfc.type, idfc.partyType).category,
      "Transfers & P2P",
    );

    const dltFallback = parseUpiNotificationText({
      packageName: "com.google.android.apps.messaging",
      title: "AX-NEWBNK-S",
      text: "Your A/c XX4321 debited by Rs. 250.00 on 02/01/27; CHAI POINT credited. RRN 123456789012. Team Bank of Maharashtra",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(dltFallback);
    assert.equal(dltFallback.amount, 250);
    assert.equal(dltFallback.type, "expense");
    assert.equal(dltFallback.merchant, "CHAI POINT");
    assert.equal(dltFallback.upiAppLabel, "Bank of Maharashtra SMS");
    assert.equal(dltFallback.sourceKind, "bank_sms_alert");

    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.apps.messaging",
        title: "AD-ZOMATO-S",
        text: "Rs.500.00 debited from your wallet on 02/01/27. Ref 123456789012.",
      }),
      null,
    );
  });

  it("parses debit email alerts with security/OTP/fraud/failed footers and INR. format while rejecting real OTPs and failed alerts", () => {
    const debitWithOtpFooter = parseEmailAlertText({
      from: "Alerts <alerts@sample.bank.in>",
      subject: "Account Alert: Debit Transaction",
      body: "Dear Customer, Your A/c XX1234 has been debited by INR 500.00 on 02-01-2027 towards UPI/P2M/700123456789/Swiggy. Updated Balance: INR 12,345.00. If you have not authorized this transaction, please report immediately. Do not share your OTP, MPIN, UPI PIN or CVV with anyone.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(debitWithOtpFooter);
    assert.equal(debitWithOtpFooter.amount, 500);
    assert.equal(debitWithOtpFooter.type, "expense");
    assert.equal(debitWithOtpFooter.merchant, "Swiggy");

    const debitOnlyNeverShare = parseEmailAlertText({
      from: "Alerts <noreply@sample.bank.in>",
      subject: "Debit Alert",
      body: "Dear Customer, Rs.250.00 has been debited from account XX1234 to VPA tea@okaxis on 02-01-27. Never share your OTP, CVV, PIN or password with anyone.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(debitOnlyNeverShare);
    assert.equal(debitOnlyNeverShare.amount, 250);
    assert.equal(debitOnlyNeverShare.type, "expense");

    const debitWithNotRequestedFooter = parseEmailAlertText({
      from: "Alerts <alerts@sample.bank.in>",
      subject: "Transaction Alert",
      body: "Dear Customer, INR. 300.00 has been debited from A/c no. XX1234 on 02-01-27. Info: UPI/P2M/700123456789/Uber. If this transaction was not requested by you, call 18001234567.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(debitWithNotRequestedFooter);
    assert.equal(debitWithNotRequestedFooter.amount, 300);
    assert.equal(debitWithNotRequestedFooter.type, "expense");
    assert.equal(debitWithNotRequestedFooter.merchant, "Uber");

    const debitWithFailedDisclaimer = parseEmailAlertText({
      from: "Alerts <alerts@sample.bank.in>",
      subject: "Debit Alert",
      body: "Your A/c XX1234 has been debited by INR 450.00 on 02-01-27 Ref 700123456789. In case of failed transaction, money will be reversed in 3-5 working days.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(debitWithFailedDisclaimer);
    assert.equal(debitWithFailedDisclaimer.amount, 450);
    assert.equal(debitWithFailedDisclaimer.type, "expense");

    const creditWithOtpFooter = parseEmailAlertText({
      from: "Alerts <alerts@sample.bank.in>",
      subject: "Credit Alert",
      body: "Dear Customer, Your A/c XX1234 has been credited with INR 500.00 on 02-01-27. Never share your OTP or PIN with anyone.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(creditWithOtpFooter);
    assert.equal(creditWithOtpFooter.amount, 500);
    assert.equal(creditWithOtpFooter.type, "income");

    // Real OTP emails and real failed alerts MUST still be rejected
    assert.equal(
      parseEmailAlertText({
        from: "Alerts <alerts@sample.bank.in>",
        subject: "OTP for your transaction",
        body: "Your OTP for UPI transaction of Rs. 500.00 is 123456. Do not share this OTP with anyone.",
      }),
      null,
    );
    assert.equal(
      parseEmailAlertText({
        from: "Alerts <alerts@sample.bank.in>",
        subject: "Transaction Failed",
        body: "Dear Customer, Your UPI transaction of INR 500.00 has failed.",
      }),
      null,
    );
  });

  it("parses bank alert emails containing OTP/security disclaimer footers, extracts HTML-table payees, and still rejects real OTP emails", () => {
    const withDisclaimer = parseUpiNotificationText({
      packageName: "com.google.android.gm",
      title: "IDFC FIRST Bank",
      text: "Dear Customer, your A/c XX7195 is debited by Rs. 150.00 on 02/01/27 to SWIGGY. Ref 676233869136. Important Security Tip: IDFC FIRST Bank will never ask for OTP/CVV/MPIN, do not share. Apply now for pre-approved loan. Team IDFC FIRST Bank",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(withDisclaimer);
    assert.equal(withDisclaimer.amount, 150);
    assert.equal(withDisclaimer.type, "expense");
    assert.equal(withDisclaimer.merchant, "SWIGGY");
    assert.equal(withDisclaimer.upiAppLabel, "IDFC FIRST Bank Email");
    assert.equal(withDisclaimer.sourceKind, "bank_email");

    const htmlTableBeneficiary = parseUpiNotificationText({
      packageName: "com.google.android.gm",
      title: "IDFC FIRST Bank Transaction Alert",
      text: "Transaction Alert Amount: Rs. 250.00 Account: XX7195 Debited Beneficiary: VEN-KATARAMANAN P UTR: 676233869199 Important Security Notice: IDFC FIRST Bank will never ask for OTP or MPIN.",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(htmlTableBeneficiary);
    assert.equal(htmlTableBeneficiary.amount, 250);
    assert.equal(htmlTableBeneficiary.merchant, "VEN-KATARAMANAN P");
    assert.notEqual(htmlTableBeneficiary.merchant, "Bank Payment");
    assert.equal(htmlTableBeneficiary.upiAppLabel, "IDFC FIRST Bank Email");

    const htmlTableMerchant = parseUpiNotificationText({
      packageName: "com.google.android.gm",
      title: "IDFC FIRST Bank Transaction Alert",
      text: "Your account XX7195 is debited. Amount: Rs. 320.00 Merchant: SWIGGY Txn Ref: 676233869200. Regards, Team IDFC FIRST Bank",
      timestamp: 1_700_000_000_000,
    });
    assert.ok(htmlTableMerchant);
    assert.equal(htmlTableMerchant.amount, 320);
    assert.equal(htmlTableMerchant.merchant, "SWIGGY");

    assert.equal(
      parseUpiNotificationText({
        packageName: "com.google.android.gm",
        title: "OTP for UPI transaction",
        text: "Your OTP for Rs. 500 is 654321. Do not share with anyone.",
        timestamp: 1_700_000_000_000,
      }),
      null,
    );
  });
});
