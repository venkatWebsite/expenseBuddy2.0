import {
  eachDayOfInterval,
  endOfMonth,
  format,
  isSameDay,
  startOfMonth,
} from "date-fns";
import type { Transaction } from "./mock-data";
import { parseMonthKey } from "./utils";

export type PeriodScope = "month" | "year" | "all";

export interface PeriodDisplayMeta {
  shortBadge: string;
  fullLabel: string;
  exportLabel: string;
  spendingTitle: string;
  emptyText: string;
}

export interface SpendingBarDatum {
  label: string;
  amount: number;
  color: string;
}

export interface SpendingBarResult {
  data: SpendingBarDatum[];
  ticks?: string[];
}

const MONTH_SHORT_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function getAvailableMonths(
  transactions: Transaction[],
  referenceDate: Date = new Date(),
): string[] {
  const set = new Set(transactions.map((t) => format(new Date(t.date), "yyyy-MM")));
  set.add(format(referenceDate, "yyyy-MM"));
  return Array.from(set).sort().reverse();
}

export function getAvailableYears(
  transactions: Transaction[],
  referenceDate: Date = new Date(),
): string[] {
  const set = new Set(transactions.map((t) => format(new Date(t.date), "yyyy")));
  set.add(format(referenceDate, "yyyy"));
  return Array.from(set).sort().reverse();
}

export function filterTransactionsByPeriod(
  transactions: Transaction[],
  scope: PeriodScope,
  selectedMonth: string,
  selectedYear: string,
): Transaction[] {
  if (scope === "all") return transactions;
  if (scope === "year") {
    return transactions.filter((t) => format(new Date(t.date), "yyyy") === selectedYear);
  }
  return transactions.filter((t) => format(new Date(t.date), "yyyy-MM") === selectedMonth);
}

export function computeCarryForwardBalance(
  transactions: Transaction[],
  scope: PeriodScope,
  selectedMonth: string,
  selectedYear: string,
): number {
  if (scope === "all") return 0;
  const cutoff =
    scope === "year"
      ? new Date(Number(selectedYear), 0, 1)
      : parseMonthKey(selectedMonth);
  return transactions
    .filter((t) => new Date(t.date) < cutoff)
    .reduce((acc, t) => acc + (t.type === "income" ? t.amount : -t.amount), 0);
}

export function getPeriodDisplayMeta(
  scope: PeriodScope,
  selectedMonth: string,
  selectedYear: string,
  transactions: Transaction[],
): PeriodDisplayMeta {
  if (scope === "month") {
    const d = parseMonthKey(selectedMonth);
    const shortBadge = format(d, "MMM yyyy");
    const fullLabel = format(d, "MMMM yyyy");
    return {
      shortBadge,
      fullLabel,
      exportLabel: format(d, "MMMM_yyyy"),
      spendingTitle: "Monthly Spending",
      emptyText: `No transactions for ${fullLabel}.`,
    };
  }
  if (scope === "year") {
    return {
      shortBadge: selectedYear,
      fullLabel: `Year ${selectedYear}`,
      exportLabel: `Year_${selectedYear}`,
      spendingTitle: "Yearly Spending",
      emptyText: `No transactions for ${selectedYear}.`,
    };
  }

  const years = Array.from(
    new Set(transactions.map((t) => format(new Date(t.date), "yyyy"))),
  ).sort();
  const shortBadge =
    years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : "All Time";
  return {
    shortBadge,
    fullLabel: "All Time",
    exportLabel: "All_Time",
    spendingTitle: "Total Spending",
    emptyText: "No transactions recorded yet.",
  };
}

function getDominantColor(
  txs: Transaction[],
  categoryTotals: Array<{ name: string; color: string }>,
): string {
  if (txs.length === 0) return "#CBD5E1";
  const byCat = new Map<string, number>();
  for (const tx of txs) {
    byCat.set(tx.category, (byCat.get(tx.category) || 0) + tx.amount);
  }
  let topCat = txs[0].category;
  let topVal = -1;
  byCat.forEach((val, cat) => {
    if (val > topVal) {
      topVal = val;
      topCat = cat;
    }
  });
  return categoryTotals.find((c) => c.name === topCat)?.color || "#CBD5E1";
}

function buildTwelveMonthBars(
  expenses: Transaction[],
  categoryTotals: Array<{ name: string; color: string }>,
  yearNum: number,
): SpendingBarResult {
  const data = MONTH_SHORT_LABELS.map((label, monthIdx) => {
    const bucket = expenses.filter((t) => {
      const d = new Date(t.date);
      return d.getFullYear() === yearNum && d.getMonth() === monthIdx;
    });
    const amount = bucket.reduce((acc, t) => acc + t.amount, 0);
    return {
      label,
      amount,
      color: getDominantColor(bucket, categoryTotals),
    };
  });
  return { data, ticks: [...MONTH_SHORT_LABELS] };
}

export function buildSpendingBarData(
  expenses: Transaction[],
  categoryTotals: Array<{ name: string; color: string }>,
  scope: PeriodScope,
  selectedMonth: string,
  selectedYear: string,
  referenceDate: Date = new Date(),
): SpendingBarResult {
  if (scope === "month") {
    const baseDate = parseMonthKey(selectedMonth);
    const days = eachDayOfInterval({
      start: startOfMonth(baseDate),
      end: endOfMonth(baseDate),
    });
    const data = days.map((day) => {
      const dayExpenses = expenses.filter((t) => isSameDay(new Date(t.date), day));
      const amount = dayExpenses.reduce((acc, t) => acc + t.amount, 0);
      return {
        label: format(day, "d"),
        amount,
        color: getDominantColor(dayExpenses, categoryTotals),
      };
    });
    return {
      data,
      ticks: ["1", "5", "10", "15", "20", "25", String(days.length)],
    };
  }

  if (scope === "year") {
    const yearNum = Number(selectedYear) || referenceDate.getFullYear();
    return buildTwelveMonthBars(expenses, categoryTotals, yearNum);
  }

  // scope === "all"
  const years = Array.from(
    new Set(expenses.map((t) => new Date(t.date).getFullYear())),
  ).sort((a, b) => a - b);

  if (years.length === 0) {
    return buildTwelveMonthBars(expenses, categoryTotals, referenceDate.getFullYear());
  }
  if (years.length === 1) {
    return buildTwelveMonthBars(expenses, categoryTotals, years[0]);
  }

  // Multi-year span: group by MMM yy if <= 18 months apart, otherwise by year
  const dates = expenses.map((t) => new Date(t.date)).sort((a, b) => a.getTime() - b.getTime());
  const first = dates[0];
  const last = dates[dates.length - 1];
  const monthSpan =
    (last.getFullYear() - first.getFullYear()) * 12 + (last.getMonth() - first.getMonth()) + 1;

  if (monthSpan <= 18) {
    const data: SpendingBarDatum[] = [];
    const cursor = new Date(first.getFullYear(), first.getMonth(), 1);
    const endKey = last.getFullYear() * 12 + last.getMonth();
    while (cursor.getFullYear() * 12 + cursor.getMonth() <= endKey) {
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const bucket = expenses.filter((t) => {
        const d = new Date(t.date);
        return d.getFullYear() === y && d.getMonth() === m;
      });
      data.push({
        label: format(cursor, "MMM yy"),
        amount: bucket.reduce((acc, t) => acc + t.amount, 0),
        color: getDominantColor(bucket, categoryTotals),
      });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return { data };
  }

  const minYear = years[0];
  const maxYear = years[years.length - 1];
  const data: SpendingBarDatum[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    const bucket = expenses.filter((t) => new Date(t.date).getFullYear() === y);
    data.push({
      label: String(y),
      amount: bucket.reduce((acc, t) => acc + t.amount, 0),
      color: getDominantColor(bucket, categoryTotals),
    });
  }
  return { data };
}
