import React, { useState, useEffect, useMemo } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import TransactionCard from "@/components/transaction-card";
import {
  getTransactions,
  getProfile,
  getCustomCategories,
  TRANSACTIONS_UPDATED_EVENT,
} from "@/lib/storage";
import { Transaction } from "@/lib/mock-data";
import { getIconComponent } from "@/lib/icons";
import { cn, formatCurrency, parseMonthKey } from "@/lib/utils";
import {
  buildSpendingBarData,
  filterTransactionsByPeriod,
  getAvailableMonths,
  getAvailableYears,
  getPeriodDisplayMeta,
  type PeriodScope,
} from "@/lib/period-filter";
import {
  exportTransactionsToCsv,
  exportTransactionsToPdf,
} from "@/lib/export";
import {
  PieChart as PieIcon,
  TrendingUp,
  BarChart3,
  Download,
  FileText,
  Loader2,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { format } from "date-fns";
import { motion } from "framer-motion";
import { toast } from "sonner";

const CATEGORY_COLORS = [
  "#10B981", "#0EA5E9", "#F59E0B", "#F43F5E", "#14B8A6", "#F97316",
  "#0284C7", "#EAB308", "#EC4899", "#22C55E", "#64748B", "#06B6D4",
];

export default function Stats() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [view, setView] = useState<"pie" | "bar">("pie");
  const [tab, setTab] = useState<"breakdown" | "history">("breakdown");
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [periodScope, setPeriodScope] = useState<PeriodScope>("month");
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [selectedYear, setSelectedYear] = useState(format(new Date(), "yyyy"));
  const [isExporting, setIsExporting] = useState<"csv" | "pdf" | null>(null);

  useEffect(() => {
    const refresh = () => {
      const sorted = [...getTransactions()].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
      setTransactions(sorted);
    };
    refresh();
    window.addEventListener(TRANSACTIONS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(TRANSACTIONS_UPDATED_EVENT, refresh);
  }, []);

  const profile = getProfile();
  const currency = profile?.currency || "₹";

  const availableMonths = useMemo(() => getAvailableMonths(transactions), [transactions]);
  const availableYears = useMemo(() => getAvailableYears(transactions), [transactions]);

  const periodTransactions = useMemo(
    () => filterTransactionsByPeriod(transactions, periodScope, selectedMonth, selectedYear),
    [transactions, periodScope, selectedMonth, selectedYear],
  );

  const periodMeta = useMemo(
    () => getPeriodDisplayMeta(periodScope, selectedMonth, selectedYear, transactions),
    [periodScope, selectedMonth, selectedYear, transactions],
  );

  const expenses = useMemo(
    () => periodTransactions.filter((t) => t.type === "expense"),
    [periodTransactions],
  );
  const incomeTransactions = useMemo(
    () => periodTransactions.filter((t) => t.type === "income"),
    [periodTransactions],
  );

  const totalExpense = useMemo(
    () => expenses.reduce((acc, t) => acc + t.amount, 0),
    [expenses],
  );
  const income = useMemo(
    () => incomeTransactions.reduce((acc, t) => acc + t.amount, 0),
    [incomeTransactions],
  );
  const totalBalance = income - totalExpense;
  const savingsRate = income > 0 ? Math.round(((income - totalExpense) / income) * 100) : null;

  const customCats = useMemo(() => getCustomCategories(), []);
  const computeCategoryTotals = (expenseList: Transaction[]) => {
    const totals = new Map<string, { name: string; value: number; icon: string }>();

    for (const tx of expenseList) {
      const existing = totals.get(tx.category);
      if (existing) {
        existing.value += tx.amount;
      } else {
        const matchedCat = customCats.find((c) => c.name === tx.category);
        totals.set(tx.category, {
          name: tx.category,
          value: tx.amount,
          icon: matchedCat?.icon || tx.icon || "Tag",
        });
      }
    }

    return Array.from(totals.values())
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value)
      .map((item, index) => ({
        ...item,
        color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
      }));
  };

  const categoryTotals = useMemo(
    () => computeCategoryTotals(expenses),
    [expenses, customCats],
  );

  const barResult = useMemo(
    () =>
      buildSpendingBarData(
        expenses,
        categoryTotals,
        periodScope,
        selectedMonth,
        selectedYear,
      ),
    [expenses, categoryTotals, periodScope, selectedMonth, selectedYear],
  );

  const handleScopeChange = (nextScope: PeriodScope) => {
    if (nextScope === "month" && periodScope === "year") {
      const newestInYear = availableMonths.find((m) => m.startsWith(`${selectedYear}-`));
      if (newestInYear) setSelectedMonth(newestInYear);
    }
    setPeriodScope(nextScope);
  };

  const handleMonthChange = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    const yr = nextMonth.slice(0, 4);
    if (yr) setSelectedYear(yr);
  };

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    toast.success("Transaction deleted");
  };

  const handleExportCSV = async () => {
    if (periodTransactions.length === 0) {
      toast.info(`No transactions to export for ${periodMeta.fullLabel}`);
      return;
    }

    setIsExporting("csv");
    try {
      const result = await exportTransactionsToCsv(periodTransactions, periodMeta.exportLabel);
      toast.success(
        result === "shared"
          ? "CSV ready — choose Save to Files or Share"
          : "CSV downloaded",
      );
    } catch (err) {
      console.error("[Export CSV] Error:", err);
      toast.error("Failed to export CSV. Please try again.");
    } finally {
      setIsExporting(null);
    }
  };

  const handleExportPDF = async () => {
    if (periodTransactions.length === 0) {
      toast.info(`No transactions to export for ${periodMeta.fullLabel}`);
      return;
    }

    setIsExporting("pdf");
    try {
      const result = await exportTransactionsToPdf({
        transactions: periodTransactions,
        categoryTotals,
        profile,
        periodLabel: periodMeta.fullLabel,
        income,
        totalExpense,
        totalBalance,
      });
      toast.success(
        result === "shared"
          ? "PDF ready — choose Save to Files or Share"
          : "PDF downloaded",
      );
    } catch (err) {
      console.error("[Export PDF] Error:", err);
      toast.error("Failed to export PDF. Please try again.");
    } finally {
      setIsExporting(null);
    }
  };

  return (
    <>
      <MobileContainer>
        <header className="mb-5 pt-2 space-y-3">
          {/* Row 1: Title + Export & Chart Toggle */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-2xl font-bold font-heading truncate">Analytics</h2>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isExporting !== null}
                onClick={handleExportCSV}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary/10 text-[10px] font-bold text-primary uppercase tracking-wider hover:bg-primary/15 transition-colors disabled:opacity-50"
              >
                {isExporting === "csv" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                CSV
              </button>
              <button
                type="button"
                disabled={isExporting !== null}
                onClick={handleExportPDF}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary/10 text-[10px] font-bold text-primary uppercase tracking-wider hover:bg-primary/15 transition-colors disabled:opacity-50"
              >
                {isExporting === "pdf" ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <FileText className="w-3 h-3" />
                )}
                PDF
              </button>
              <div className="flex bg-secondary/50 p-0.5 rounded-xl border border-border/50">
                <button
                  type="button"
                  aria-label="Pie chart view"
                  onClick={() => setView("pie")}
                  className={cn(
                    "p-1.5 rounded-lg transition-all",
                    view === "pie" ? "bg-background shadow-sm text-primary" : "text-muted-foreground",
                  )}
                >
                  <PieIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Bar chart view"
                  onClick={() => setView("bar")}
                  className={cn(
                    "p-1.5 rounded-lg transition-all",
                    view === "bar" ? "bg-background shadow-sm text-primary" : "text-muted-foreground",
                  )}
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Month | Year | All Period Bar */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Analytics time range"
              className="flex bg-secondary/60 p-1 rounded-xl border border-border/50"
            >
              {(["month", "year", "all"] as const).map((scope) => (
                <button
                  key={scope}
                  role="tab"
                  type="button"
                  aria-selected={periodScope === scope}
                  onClick={() => handleScopeChange(scope)}
                  className={cn(
                    "px-3 py-1 rounded-lg text-[11px] font-bold capitalize transition-all",
                    periodScope === scope
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {scope}
                </button>
              ))}
            </div>

            <div className="shrink-0">
              {periodScope === "month" ? (
                <select
                  aria-label="Select month"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="bg-card border border-border/70 rounded-xl px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/20 shadow-sm"
                >
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {format(parseMonthKey(m), "MMM yyyy")}
                    </option>
                  ))}
                </select>
              ) : periodScope === "year" ? (
                <select
                  aria-label="Select year"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-card border border-border/70 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/20 shadow-sm"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-secondary/50 border border-border/50 text-xs font-bold text-foreground">
                  {periodMeta.shortBadge}
                </span>
              )}
            </div>
          </div>
        </header>

        {periodTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center opacity-60">
            <TrendingUp className="w-16 h-16 mb-4 text-muted-foreground stroke-[1]" />
            <p className="text-sm font-medium">
              {periodMeta.emptyText}
              <br />
              Add some data to see the magic.
            </p>
          </div>
        ) : (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-3 gap-2.5 mb-6">
              <div className="bg-card rounded-2xl p-3.5 border border-border/50">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  Income
                </p>
                <p className="money text-sm font-bold text-emerald-500 truncate">
                  {formatCurrency(income, currency)}
                </p>
              </div>
              <div className="bg-card rounded-2xl p-3.5 border border-border/50">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  Expense
                </p>
                <p className="money text-sm font-bold text-rose-500 truncate">
                  {formatCurrency(totalExpense, currency)}
                </p>
              </div>
              <div className="bg-card rounded-2xl p-3.5 border border-border/50">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  {savingsRate !== null ? "Saved" : "Net"}
                </p>
                <p
                  className={cn(
                    "money text-sm font-bold truncate",
                    totalBalance >= 0 ? "text-foreground" : "text-rose-500",
                  )}
                >
                  {savingsRate !== null ? `${savingsRate}%` : formatCurrency(totalBalance, currency)}
                </p>
              </div>
            </div>

            {/* Chart Card */}
            <div className="bg-background rounded-[32px] p-6 shadow-sm border border-border/50 mb-6">
              <div className="flex items-center justify-between gap-2 mb-6">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em] mb-1">
                    {periodMeta.spendingTitle}
                  </p>
                  <h3 className="money text-2xl font-bold font-heading truncate">
                    {formatCurrency(totalExpense, currency)}
                  </h3>
                </div>
                <div className="px-3 py-1 bg-rose-500/10 text-rose-500 rounded-lg text-[10px] font-bold uppercase shrink-0">
                  {periodMeta.shortBadge}
                </div>
              </div>

              {expenses.length === 0 ? (
                <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
                  No expenses recorded for {periodMeta.fullLabel}.
                </div>
              ) : (
                <div className="h-[240px] w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    {view === "pie" ? (
                      <PieChart>
                        <Pie
                          data={categoryTotals}
                          cx="50%"
                          cy="50%"
                          innerRadius={70}
                          outerRadius={95}
                          paddingAngle={categoryTotals.length > 1 ? 5 : 0}
                          dataKey="value"
                          stroke="none"
                          animationDuration={350}
                        >
                          {categoryTotals.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number, name: string) => [
                            formatCurrency(value, currency, { showDecimals: true }),
                            name,
                          ]}
                          contentStyle={{
                            borderRadius: "16px",
                            border: "none",
                            boxShadow: "0 10px 25px rgba(0,0,0,0.1)",
                          }}
                        />
                      </PieChart>
                    ) : (
                      <BarChart data={barResult.data}>
                        <CartesianGrid
                          vertical={false}
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.5}
                        />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          ticks={barResult.ticks}
                          interval={barResult.ticks ? 0 : "preserveStartEnd"}
                          tick={{
                            fontSize: 9.5,
                            fontWeight: 600,
                            fill: "hsl(var(--muted-foreground))",
                          }}
                        />
                        <YAxis hide />
                        <Tooltip
                          cursor={{ fill: "hsl(var(--secondary))", opacity: 0.4 }}
                          contentStyle={{
                            borderRadius: "16px",
                            border: "none",
                            boxShadow: "0 10px 25px rgba(0,0,0,0.1)",
                          }}
                          formatter={(value: number) => [
                            formatCurrency(value, currency, { showDecimals: true }),
                            "Spent",
                          ]}
                        />
                        <Bar
                          dataKey="amount"
                          radius={[6, 6, 0, 0]}
                          barSize={periodScope === "month" ? 10 : 16}
                          animationDuration={350}
                        >
                          {barResult.data.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Tab Switcher */}
            <div className="flex bg-secondary/50 p-1 rounded-2xl border border-border/50 mb-5">
              <button
                type="button"
                onClick={() => setTab("breakdown")}
                className={cn(
                  "flex-1 py-2 text-xs font-bold rounded-xl transition-all",
                  tab === "breakdown"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
              >
                Breakdown ({categoryTotals.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("history")}
                className={cn(
                  "flex-1 py-2 text-xs font-bold rounded-xl transition-all",
                  tab === "history"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground",
                )}
              >
                All Transactions ({periodTransactions.length})
              </button>
            </div>

            {tab === "breakdown" ? (
              <div className="space-y-4">
                {categoryTotals.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground py-8">
                    No expense categories to display.
                  </p>
                ) : (
                  categoryTotals.map((cat, i) => {
                    const Icon = getIconComponent(cat.icon);
                    const percent = totalExpense > 0 ? (cat.value / totalExpense) * 100 : 0;

                    return (
                      <motion.div
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.05 }}
                        key={cat.name}
                        className="flex items-center gap-4 p-5 bg-card rounded-[24px] border border-border/40 shadow-sm"
                      >
                        <div
                          className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm"
                          style={{ backgroundColor: `${cat.color}20`, color: cat.color }}
                        >
                          <Icon className="w-5 h-5" />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-center gap-2 mb-1.5">
                            <span className="font-bold text-sm truncate">{cat.name}</span>
                            <span className="money font-bold text-sm shrink-0">
                              {formatCurrency(cat.value, currency)}{" "}
                              <span className="text-[10px] font-medium text-muted-foreground">
                                ({Math.round(percent)}%)
                              </span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-secondary/50 rounded-full overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${percent}%` }}
                              className="h-full rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                          </div>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            ) : (
              <div>
                {periodTransactions.map((tx, i) => (
                  <TransactionCard
                    key={tx.id}
                    transaction={tx}
                    index={i}
                    swipedId={swipedId}
                    onSwipe={setSwipedId}
                    onDelete={handleDeleteTransaction}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </MobileContainer>
      <BottomNav />
    </>
  );
}
