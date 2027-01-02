import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Transaction } from "../mock-data";
import {
  buildSpendingBarData,
  computeCarryForwardBalance,
  filterTransactionsByPeriod,
  getAvailableMonths,
  getAvailableYears,
  getPeriodDisplayMeta,
} from "../period-filter";
import { AUTO_SYNC_INTERVAL_MS, shouldRunAutoSync } from "../upi-sync";

const SAMPLE_TX: Transaction[] = [
  {
    id: "t1",
    amount: 5000,
    category: "Salary",
    note: "Dec bonus",
    date: "2026-12-10T12:00:00.000Z",
    type: "income",
    icon: "Briefcase",
    color: "#10B981",
  },
  {
    id: "t2",
    amount: 450,
    category: "Food & Dining",
    note: "Swiggy",
    date: "2026-12-20T12:00:00.000Z",
    type: "expense",
    icon: "Utensils",
    color: "#F97316",
  },
  {
    id: "t3",
    amount: 1000,
    category: "Salary",
    note: "Refund",
    date: "2027-01-02T12:00:00.000Z",
    type: "income",
    icon: "Briefcase",
    color: "#10B981",
  },
  {
    id: "t4",
    amount: 200,
    category: "Food & Dining",
    note: "Chai Point",
    date: "2027-01-02T12:00:00.000Z",
    type: "expense",
    icon: "Utensils",
    color: "#F97316",
  },
];

describe("period-filter helpers", () => {
  it("filters transactions accurately by month, year, and all", () => {
    assert.deepEqual(
      filterTransactionsByPeriod(SAMPLE_TX, "month", "2027-01", "2027").map((t) => t.id),
      ["t3", "t4"],
    );
    assert.deepEqual(
      filterTransactionsByPeriod(SAMPLE_TX, "year", "2027-01", "2026").map((t) => t.id),
      ["t1", "t2"],
    );
    assert.deepEqual(
      filterTransactionsByPeriod(SAMPLE_TX, "all", "2027-01", "2027").map((t) => t.id),
      ["t1", "t2", "t3", "t4"],
    );
  });

  it("computes available months/years and period metadata", () => {
    const ref = new Date("2027-01-02T12:00:00.000Z");
    assert.deepEqual(getAvailableMonths(SAMPLE_TX, ref), ["2027-01", "2026-12"]);
    assert.deepEqual(getAvailableYears(SAMPLE_TX, ref), ["2027", "2026"]);
    assert.equal(
      getPeriodDisplayMeta("all", "2027-01", "2027", SAMPLE_TX).shortBadge,
      "2026–2027",
    );
    assert.equal(
      getPeriodDisplayMeta("year", "2027-01", "2027", SAMPLE_TX).fullLabel,
      "Year 2027",
    );
    assert.equal(
      getPeriodDisplayMeta("month", "2027-01", "2027", SAMPLE_TX).spendingTitle,
      "Monthly Spending",
    );
  });

  it("computes carry-forward balance for month, year, and returns 0 for all", () => {
    assert.equal(
      computeCarryForwardBalance(SAMPLE_TX, "month", "2027-01", "2027"),
      4550,
    );
    assert.equal(
      computeCarryForwardBalance(SAMPLE_TX, "year", "2027-01", "2027"),
      4550,
    );
    assert.equal(
      computeCarryForwardBalance(SAMPLE_TX, "year", "2026-12", "2026"),
      0,
    );
    assert.equal(
      computeCarryForwardBalance(SAMPLE_TX, "all", "2027-01", "2027"),
      0,
    );
  });

  it("builds bar chart data for month (daily), year (12 months), and all (single & multi-year)", () => {
    const categories = [{ name: "Food & Dining", color: "#F97316" }];
    const ref = new Date("2027-01-02T12:00:00.000Z");

    const monthExpenses = SAMPLE_TX.filter((t) => t.id === "t4");
    const monthBars = buildSpendingBarData(monthExpenses, categories, "month", "2027-01", "2027", ref);
    assert.equal(monthBars.data.length, 31);
    assert.equal(monthBars.data[1].label, "2");
    assert.equal(monthBars.data[1].amount, 200);
    assert.equal(monthBars.data[1].color, "#F97316");

    const yearBars = buildSpendingBarData(monthExpenses, categories, "year", "2027-01", "2027", ref);
    assert.equal(yearBars.data.length, 12);
    assert.equal(yearBars.data[0].label, "Jan");
    assert.equal(yearBars.data[0].amount, 200);
    assert.equal(yearBars.data[11].label, "Dec");
    assert.equal(yearBars.data[11].amount, 0);

    const allSingleYear = buildSpendingBarData(monthExpenses, categories, "all", "2027-01", "2027", ref);
    assert.equal(allSingleYear.data.length, 12);
    assert.equal(allSingleYear.data[0].label, "Jan");
    assert.equal(allSingleYear.data[0].amount, 200);

    const allMultiYear = buildSpendingBarData(
      SAMPLE_TX.filter((t) => t.type === "expense"),
      categories,
      "all",
      "2027-01",
      "2027",
      ref,
    );
    assert.equal(allMultiYear.data.length, 2);
    assert.equal(allMultiYear.data[0].label, "Dec 26");
    assert.equal(allMultiYear.data[0].amount, 450);
    assert.equal(allMultiYear.data[1].label, "Jan 27");
    assert.equal(allMultiYear.data[1].amount, 200);
  });
});

describe("shouldRunAutoSync", () => {
  it("runs when never synced, skips before 12h, and runs at or after 12h", () => {
    const now = 1_700_000_000_000;
    assert.equal(shouldRunAutoSync(undefined, now), true);
    assert.equal(shouldRunAutoSync(0, now), true);
    assert.equal(shouldRunAutoSync(now - 6 * 60 * 60 * 1000, now), false);
    assert.equal(shouldRunAutoSync(now - AUTO_SYNC_INTERVAL_MS + 1, now), false);
    assert.equal(shouldRunAutoSync(now - AUTO_SYNC_INTERVAL_MS, now), true);
    assert.equal(shouldRunAutoSync(now - 13 * 60 * 60 * 1000, now), true);
  });
});
