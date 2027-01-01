import React, { useState, useEffect, useMemo } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import TransactionCard from "@/components/transaction-card";
import { getTransactions, getProfile } from "@/lib/storage";
import { Transaction } from "@/lib/mock-data";
import { formatCurrency, parseMonthKey, cn } from "@/lib/utils";
import {
  Bell,
  TrendingUp,
  TrendingDown,
  PlusCircle,
  UserCircle,
  AlertTriangle,
  Search,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "wouter";
import { format } from "date-fns";
import { toast } from "sonner";

function getGreeting() {
  const hour = new Date().getHours();
  if (hour === 12) return "Good Noon,";
  if (hour >= 5 && hour < 12) return "Good Morning,";
  if (hour > 12 && hour < 18) return "Good Afternoon,";
  return "Good Evening,";
}

export default function Home() {
  const [greeting] = useState(getGreeting);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<"all" | "income" | "expense">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const profile = getProfile();
  const currency = profile?.currency || "₹";
  const notificationsEnabled = profile?.notificationsEnabled ?? true;
  const monthlyBudget = profile?.monthlyBudget;

  useEffect(() => {
    const tx = getTransactions();
    const sortedTx = [...tx].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    setTransactions(sortedTx);
  }, []);

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    toast.success("Transaction deleted");
  };

  const monthTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => format(new Date(t.date), "yyyy-MM") === selectedMonth,
      ),
    [transactions, selectedMonth],
  );

  // starting balance = cumulative net (income - expense) from all previous months (local timezone)
  const monthStart = parseMonthKey(selectedMonth);
  const startingBalance = useMemo(
    () =>
      transactions
        .filter((t) => new Date(t.date) < monthStart)
        .reduce((acc, t) => acc + (t.type === "income" ? t.amount : -t.amount), 0),
    [transactions, monthStart.getTime()],
  );

  const income = useMemo(
    () =>
      monthTransactions
        .filter((t) => t.type === "income")
        .reduce((acc, t) => acc + t.amount, 0),
    [monthTransactions],
  );

  const expense = useMemo(
    () =>
      monthTransactions
        .filter((t) => t.type === "expense")
        .reduce((acc, t) => acc + t.amount, 0),
    [monthTransactions],
  );

  const availableMonths = useMemo(() => {
    const set = new Set(transactions.map((t) => format(new Date(t.date), "yyyy-MM")));
    set.add(format(new Date(), "yyyy-MM"));
    return Array.from(set).sort().reverse();
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return monthTransactions.filter((t) => {
      if (filterType !== "all" && t.type !== filterType) return false;
      if (!query) return true;
      return (
        t.category.toLowerCase().includes(query) ||
        (t.note || "").toLowerCase().includes(query)
      );
    });
  }, [monthTransactions, filterType, searchQuery]);

  // include carry-forward from previous months
  const totalBalance = startingBalance + income - expense;
  const overBudget = Boolean(monthlyBudget && expense > monthlyBudget);
  const overIncome = expense > income && income > 0;
  const showWarning = notificationsEnabled && (overBudget || overIncome);
  const budgetProgress = monthlyBudget ? Math.min((expense / monthlyBudget) * 100, 100) : 0;

  const handleBellClick = () => {
    if (!notificationsEnabled) {
      toast.info("Alerts are muted. Enable Notifications in Profile.");
      return;
    }
    if (overBudget && monthlyBudget) {
      toast.warning(
        `Monthly budget exceeded by ${formatCurrency(expense - monthlyBudget, currency)}`,
      );
    } else if (overIncome) {
      toast.warning(
        `Expenses exceed income by ${formatCurrency(expense - income, currency)} this month`,
      );
    } else if (monthlyBudget) {
      toast.success(
        `${formatCurrency(monthlyBudget - expense, currency)} remaining in your monthly budget`,
      );
    } else {
      toast.info("You're all caught up! No budget alerts this month.");
    }
  };

  return (
    <>
      <MobileContainer>
        {/* Overbudget / Over-income Alert */}
        <AnimatePresence>
          {showWarning && (
            <motion.div
              initial={{ opacity: 0, height: 0, marginBottom: 0 }}
              animate={{ opacity: 1, height: "auto", marginBottom: 16 }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              className="overflow-hidden"
            >
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-4 flex items-center gap-3 text-rose-500">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <p className="text-xs font-bold leading-tight">
                  {overBudget && monthlyBudget
                    ? `Budget alert: You've spent ${formatCurrency(expense, currency)} of your ${formatCurrency(monthlyBudget, currency)} monthly budget.`
                    : `Warning: Your expenses (${formatCurrency(expense, currency)}) have exceeded your income (${formatCurrency(income, currency)}) for this month.`}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Header */}
        <header className="flex items-center justify-between mb-6 pt-3">
          <Link href="/profile" className="flex items-center gap-3.5 group">
            <div className="relative">
              <div className="w-11 h-11 rounded-2xl bg-primary/12 flex items-center justify-center border border-primary/20 transition-transform group-active:scale-95">
                <span className="font-bold text-primary text-base">
                  {profile?.name?.charAt(0).toUpperCase() || "U"}
                </span>
              </div>
              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-emerald-500 border-2 border-background rounded-full" />
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground font-medium leading-tight">{greeting}</p>
              <h2 className="text-base font-bold font-heading leading-tight">{profile?.name || "User"}</h2>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-card border border-border rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/25 shadow-sm"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {format(parseMonthKey(m), "MMM yyyy")}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleBellClick}
              aria-label="View alerts"
              className="relative w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary/70 transition-all active:scale-95 shadow-sm"
            >
              <Bell className="w-4 h-4" />
              {showWarning && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-card" />
              )}
            </button>
          </div>
        </header>

        {/* Balance Card — Tactile Obsidian/Emerald Fintech Surface */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="balance-hero relative overflow-hidden rounded-[28px] p-6 text-white mb-7 border border-white/10"
        >
          <div className="relative z-10">
            <div className="flex justify-between items-center mb-2">
              <p className="text-slate-300/80 text-[11px] font-semibold tracking-[0.14em] uppercase">
                Total Balance
              </p>
              <Link href="/profile" aria-label="Open profile">
                <UserCircle className="w-5 h-5 text-slate-400 cursor-pointer hover:text-white transition-colors" />
              </Link>
            </div>
            <h1 className="money text-[36px] leading-none font-extrabold font-heading mb-6 tracking-tight">
              {formatCurrency(totalBalance, currency, { showDecimals: true })}
            </h1>

            {monthlyBudget && (
              <div className="mb-5">
                <div className="flex justify-between text-[11px] font-medium text-slate-300 mb-1.5">
                  <span>Monthly Budget</span>
                  <span className={cn("money", overBudget ? "text-rose-400 font-bold" : "text-emerald-300")}>
                    {formatCurrency(expense, currency)} / {formatCurrency(monthlyBudget, currency)}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${budgetProgress}%` }}
                    className={cn(
                      "h-full rounded-full transition-colors",
                      overBudget ? "bg-rose-500" : budgetProgress > 80 ? "bg-amber-400" : "bg-emerald-400",
                    )}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Link href="/add?type=income">
                <div className="bg-white/[0.06] border border-white/10 p-3.5 rounded-2xl backdrop-blur-sm cursor-pointer hover:bg-white/[0.1] active:scale-[0.98] transition-all">
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500/20 flex items-center justify-center text-emerald-400">
                      <TrendingUp className="w-3.5 h-3.5" />
                    </div>
                    <p className="text-[11px] text-slate-300 font-medium">Income</p>
                  </div>
                  <p className="money text-base font-bold text-emerald-400">
                    {formatCurrency(income, currency)}
                  </p>
                </div>
              </Link>

              <Link href="/add?type=expense">
                <div className="bg-white/[0.06] border border-white/10 p-3.5 rounded-2xl backdrop-blur-sm cursor-pointer hover:bg-white/[0.1] active:scale-[0.98] transition-all">
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="w-6 h-6 rounded-lg bg-rose-500/20 flex items-center justify-center text-rose-400">
                      <TrendingDown className="w-3.5 h-3.5" />
                    </div>
                    <p className="text-[11px] text-slate-300 font-medium">Expenses</p>
                  </div>
                  <p className="money text-base font-bold text-rose-400">
                    {formatCurrency(expense, currency)}
                  </p>
                </div>
              </Link>
            </div>
          </div>
        </motion.div>

        {/* Section Title */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold font-heading">Recent History</h3>
          <Link href="/stats">
            <button
              type="button"
              className="text-sm font-bold text-primary hover:opacity-80 transition-opacity"
            >
              View All
            </button>
          </Link>
        </div>

        {/* Search & Filter Bar */}
        {monthTransactions.length > 0 && (
          <div className="space-y-3 mb-5">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search category or note..."
                className="w-full bg-secondary/40 border border-border/50 rounded-2xl py-2.5 pl-10 pr-9 text-xs font-medium outline-none focus:border-primary/30 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              {(["all", "expense", "income"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setFilterType(type)}
                  className={cn(
                    "px-3.5 py-1.5 rounded-xl text-[11px] font-bold capitalize transition-all border",
                    filterType === type
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-secondary/40 text-muted-foreground border-border/40 hover:bg-secondary/70",
                  )}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Transaction List with AnimatePresence */}
        <div className="space-y-0">
          <AnimatePresence mode="popLayout">
            {monthTransactions.length === 0 ? (
              <motion.div
                key="empty-month"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-8 text-center"
              >
                <div className="w-16 h-16 bg-secondary/50 rounded-full flex items-center justify-center mb-4">
                  <PlusCircle className="w-8 h-8 text-muted-foreground/40 stroke-[1]" />
                </div>
                <p className="text-muted-foreground font-medium text-sm">
                  No transactions this month.
                  <br />
                  <span className="text-xs opacity-60">Add some spends to get started.</span>
                </p>
                <Link href="/add">
                  <button
                    type="button"
                    className="mt-5 px-8 py-3 bg-primary text-primary-foreground rounded-xl font-bold shadow-lg shadow-primary/20 active:scale-95 transition-all"
                  >
                    Add Transaction
                  </button>
                </Link>
              </motion.div>
            ) : filteredTransactions.length === 0 ? (
              <motion.div
                key="empty-filter"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="py-12 text-center text-muted-foreground text-sm font-medium"
              >
                No matching transactions found.
              </motion.div>
            ) : (
              filteredTransactions.map((t, i) => (
                <TransactionCard
                  key={t.id}
                  transaction={t}
                  index={i}
                  swipedId={swipedId}
                  onSwipe={setSwipedId}
                  onDelete={handleDeleteTransaction}
                />
              ))
            )}
          </AnimatePresence>
        </div>
      </MobileContainer>

      <BottomNav />
    </>
  );
}
