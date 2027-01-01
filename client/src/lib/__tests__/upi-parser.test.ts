import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  UPI_APPS,
  parseUpiNotificationText,
  suggestCategoryForUpi,
} from "../upi-parser";
import { computeUpiExpenseSpend } from "../upi-storage";
import type { Transaction } from "../mock-data";

describe("UPI Notification Parser", () => {
  it("contains all 13 dedicated UPI apps and excludes SMS/chat apps", () => {
    assert.equal(UPI_APPS.length, 13);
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

  it("generates stable dedupe fingerprints within 2-minute buckets", () => {
    const base = 1_700_000_040_000;
    const a = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹100 to Uber", timestamp: base });
    const b = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹100 to Uber", timestamp: base + 5_000 });
    const c = parseUpiNotificationText({ appId: "google_pay", text: "Paid ₹100 to Uber", timestamp: base + 240_000 });
    assert.ok(a && b && c);
    assert.equal(a.fingerprint, b.fingerprint);
    assert.notEqual(a.fingerprint, c.fingerprint);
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
});
