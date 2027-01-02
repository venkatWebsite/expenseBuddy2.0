import React, { useState, useEffect, useMemo } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import TransactionCard from "@/components/transaction-card";
import UserAvatar from "@/components/user-avatar";
import UpiReviewInbox from "@/components/upi-review-inbox";
import {
  TRANSACTIONS_UPDATED_EVENT,
  getTransactions,
  getProfile,
} from "@/lib/storage";
import {
  UPI_UPDATED_EVENT,
  computeUpiExpenseSpend,
  getPendingUpiDrafts,
  getUpiSettings,
  type PendingUpiTransaction,
} from "@/lib/upi-storage";
import { EMAIL_SYNC_UPDATED_EVENT, getEmailSyncStatus } from "@/lib/email-sync";
import { syncAllUpiTransactions } from "@/lib/upi-sync";
import { Capacitor } from "@capacitor/core";
import { Transaction } from "@/lib/mock-data";
import { formatCurrency, parseMonthKey, cn } from "@/lib/utils";
import {
  computeCarryForwardBalance,
  filterTransactionsByPeriod,
  getAvailableMonths,
  getAvailableYears,
  getPeriodDisplayMeta,
  type PeriodScope,
} from "@/lib/period-filter";
import {
  Bell,
  Mail,
  TrendingUp,
  TrendingDown,
  PlusCircle,
  UserCircle,
  AlertTriangle,
  Search,
  X,
  Smartphone,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useLocation } from "wouter";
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
  const [, setLocation] = useLocation();
  const isNative = Capacitor.isNativePlatform();
  const [greeting] = useState(getGreeting);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pendingDrafts, setPendingDrafts] = useState<PendingUpiTransaction[]>([]);
  const [periodScope, setPeriodScope] = useState<PeriodScope>("month");
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [selectedYear, setSelectedYear] = useState(format(new Date(), "yyyy"));
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<"all" | "income" | "expense">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [upiAutoEnabled, setUpiAutoEnabled] = useState(() => getUpiSettings().enabled);
  const [isSyncingUpi, setIsSyncingUpi] = useState(false);
  const profile = getProfile();
  const currency = profile?.currency || "₹";
  const notificationsEnabled = profile?.notificationsEnabled ?? true;
  const monthlyBudget = profile?.monthlyBudget;
  const upiSpendLimit = profile?.upiSpendLimit;
  const upiSpendLimitPeriod = profile?.upiSpendLimitPeriod || "monthly";

  const refreshTransactions = () => {
    const tx = getTransactions();
    const sortedTx = [...tx].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    setTransactions(sortedTx);
  };

  const refreshDrafts = () => {
    setPendingDrafts(getPendingUpiDrafts());
    setUpiAutoEnabled(getUpiSettings().enabled);
  };

  const refreshEmailStatus = () => {
    getEmailSyncStatus()
      .then((s) => setEmailVerified(Boolean(s.linked && s.verified && !s.needsReauth)))
      .catch(() => setEmailVerified(false));
  };

  useEffect(() => {
    refreshTransactions();
    refreshDrafts();
    refreshEmailStatus();

    window.addEventListener(TRANSACTIONS_UPDATED_EVENT, refreshTransactions);
    window.addEventListener(UPI_UPDATED_EVENT, refreshDrafts);
    window.addEventListener(EMAIL_SYNC_UPDATED_EVENT, refreshEmailStatus);
    return () => {
      window.removeEventListener(TRANSACTIONS_UPDATED_EVENT, refreshTransactions);
      window.removeEventListener(UPI_UPDATED_EVENT, refreshDrafts);
      window.removeEventListener(EMAIL_SYNC_UPDATED_EVENT, refreshEmailStatus);
    };
  }, []);

  const handleQuickUpiSync = async () => {
    if (!upiAutoEnabled && !emailVerified) {
      toast.info(
        isNative
          ? "Turn on UPI Auto-Tracking or connect Gmail SSO to sync payments."
          : "Open Sync & UPI to test live Bank SMS alerts & ≤ ₹500 email sync locally.",
      );
      setLocation("/profile?tab=sync");
      return;
    }
    setIsSyncingUpi(true);
    try {
      const res = await syncAllUpiTransactions();
      if (res.emailAttempted && res.emailSummary && !res.emailSummary.ok) {
        toast.error(res.emailSummary.error || "Email sync failed.");
      } else if (res.totalNewPayments > 0) {
        toast.success(
          `Synced ${res.totalNewPayments} new payment${res.totalNewPayments === 1 ? "" : "s"}`,
        );
      } else if (isNative && res.nativeStatus && !res.nativeStatus.permissionGranted) {
        toast.warning("Grant Notification Access in Sync & UPI to detect live alerts.");
      } else if (isNative && !res.emailAttempted) {
        toast.info(
          "No new notifications. Connect Gmail SSO in Sync & UPI to fetch ₹100–₹500 emails when SMS/email alerts are off.",
        );
      } else {
        toast.info("All caught up — no new UPI payments found.");
      }
    } finally {
      setIsSyncingUpi(false);
    }
  };

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    toast.success("Transaction deleted");
  };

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

  const startingBalance = useMemo(
    () => computeCarryForwardBalance(transactions, periodScope, selectedMonth, selectedYear),
    [transactions, periodScope, selectedMonth, selectedYear],
  );

  const income = useMemo(
    () =>
      periodTransactions
        .filter((t) => t.type === "income")
        .reduce((acc, t) => acc + t.amount, 0),
    [periodTransactions],
  );

  const expense = useMemo(
    () =>
      periodTransactions
        .filter((t) => t.type === "expense")
        .reduce((acc, t) => acc + t.amount, 0),
    [periodTransactions],
  );

  const upiSpent = useMemo(
    () => computeUpiExpenseSpend(transactions, upiSpendLimitPeriod),
    [transactions, upiSpendLimitPeriod],
  );

  const filteredTransactions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return periodTransactions.filter((t) => {
      if (filterType !== "all" && t.type !== filterType) return false;
      if (!query) return true;
      return (
        t.category.toLowerCase().includes(query) ||
        (t.note || "").toLowerCase().includes(query) ||
        (t.upiApp || "").toLowerCase().includes(query)
      );
    });
  }, [periodTransactions, filterType, searchQuery]);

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

  // include carry-forward from previous periods (0 for All)
  const totalBalance = startingBalance + income - expense;
  const overBudget = Boolean(periodScope === "month" && monthlyBudget && expense > monthlyBudget);
  const overUpiLimit = Boolean(upiSpendLimit && upiSpent > upiSpendLimit);
  const overIncome = expense > income && income > 0;
  const showWarning = notificationsEnabled && (overBudget || overUpiLimit || overIncome);
  const budgetProgress = monthlyBudget ? Math.min((expense / monthlyBudget) * 100, 100) : 0;
  const upiLimitProgress = upiSpendLimit ? Math.min((upiSpent / upiSpendLimit) * 100, 100) : 0;

  const warningMessage = useMemo(() => {
    if (overUpiLimit && upiSpendLimit) {
      return `UPI ${upiSpendLimitPeriod} limit alert: You've spent ${formatCurrency(upiSpent, currency)} of your ${formatCurrency(upiSpendLimit, currency)} limit.`;
    }
    if (overBudget && monthlyBudget) {
      return `Budget alert: You've spent ${formatCurrency(expense, currency)} of your ${formatCurrency(monthlyBudget, currency)} monthly budget.`;
    }
    const scopeText =
      periodScope === "month"
        ? "this month"
        : periodScope === "year"
          ? `in ${selectedYear}`
          : "overall";
    return `Warning: Your expenses (${formatCurrency(expense, currency)}) have exceeded your income (${formatCurrency(income, currency)}) ${scopeText}.`;
  }, [overUpiLimit, upiSpendLimit, upiSpendLimitPeriod, upiSpent, overBudget, monthlyBudget, expense, income, currency, periodScope, selectedYear]);

  const handleBellClick = () => {
    if (!notificationsEnabled) {
      toast.info("Alerts are muted. Enable Budget & UPI Alerts in Profile.");
      return;
    }
    if (overUpiLimit && upiSpendLimit) {
      toast.warning(
        `UPI ${upiSpendLimitPeriod} limit exceeded by ${formatCurrency(upiSpent - upiSpendLimit, currency)}`,
      );
    } else if (overBudget && monthlyBudget) {
      toast.warning(
        `Monthly budget exceeded by ${formatCurrency(expense - monthlyBudget, currency)}`,
      );
    } else if (overIncome) {
      toast.warning(
        `Expenses exceed income by ${formatCurrency(expense - income, currency)}`,
      );
    } else if (pendingDrafts.length > 0) {
      toast.info(
        `${pendingDrafts.length} detected UPI payment${pendingDrafts.length === 1 ? "" : "s"} waiting for review`,
      );
    } else if (upiSpendLimit) {
      toast.success(
        `${formatCurrency(upiSpendLimit - upiSpent, currency)} remaining in your ${upiSpendLimitPeriod} UPI limit`,
      );
    } else if (monthlyBudget) {
      toast.success(
        `${formatCurrency(monthlyBudget - expense, currency)} remaining in your monthly budget`,
      );
    } else {
      toast.info("You're all caught up! No budget or UPI alerts.");
    }
  };

  return (
    <>
      <MobileContainer>
        {/* Overbudget / UPI Limit / Over-income Alert */}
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
                <p className="text-xs font-bold leading-tight">{warningMessage}</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Header Row 1: Avatar & Full Truncated Profile Name + Action Icons (Zero Overlap) */}
        <header className="flex items-center justify-between gap-2.5 mb-3 pt-2">
          <Link href="/profile" className="flex items-center gap-3 min-w-0 flex-1 group">
            <div className="relative shrink-0">
              <UserAvatar
                name={profile?.name}
                avatarDataUrl={profile?.avatarDataUrl}
                className="transition-transform group-active:scale-95"
              />
              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-emerald-500 border-2 border-background rounded-full" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-muted-foreground font-medium leading-tight truncate">
                {greeting}
              </p>
              <h2 className="text-base font-bold font-heading leading-tight truncate">
                {profile?.name || "User"}
              </h2>
            </div>
          </Link>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/profile?tab=sync"
              aria-label="Email UPI Sync"
              className="relative w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary/70 transition-all active:scale-95 shadow-sm"
            >
              <Mail className="w-4 h-4" />
              {emailVerified && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-card" />
              )}
            </Link>
            <button
              type="button"
              onClick={handleBellClick}
              aria-label="View alerts"
              className="relative w-9 h-9 rounded-xl bg-card border border-border flex items-center justify-center text-foreground hover:bg-secondary/70 transition-all active:scale-95 shadow-sm"
            >
              <Bell className="w-4 h-4" />
              {(showWarning || pendingDrafts.length > 0) && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-card" />
              )}
            </button>
          </div>
        </header>

        {/* Header Row 2: Period Filter Bar (Month | Year | All) */}
        <div className="flex items-center justify-between gap-2 mb-5">
          <div
            role="tablist"
            aria-label="Home time range"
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
                className="bg-card border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/25 shadow-sm"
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
                className="bg-card border border-border rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/25 shadow-sm"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-secondary/50 border border-border/50 text-xs font-semibold text-foreground">
                {periodMeta.shortBadge}
              </span>
            )}
          </div>
        </div>

        {/* Balance Card — Tactile Obsidian/Themed Fintech Surface */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="balance-hero relative overflow-hidden rounded-[28px] p-6 text-white mb-6 border border-white/10"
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

            {periodScope === "month" && monthlyBudget && (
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

        {/* One-Tap UPI Sync Bar */}
        <section
          aria-label="UPI sync controls"
          className="mb-5 rounded-2xl bg-card border border-border/70 px-3.5 py-3 shadow-sm flex items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground leading-tight">UPI Sync</p>
              <p className="text-[10px] text-muted-foreground truncate leading-tight mt-0.5">
                {!isNative && !emailVerified
                  ? "Test Live Sync & UPI"
                  : emailVerified && upiAutoEnabled
                    ? "Auto-Sync 12h · Live + Gmail"
                    : emailVerified
                      ? "Auto-Sync 12h · Gmail SSO"
                      : upiAutoEnabled
                        ? "Live alerts · Link Gmail"
                        : "Set up UPI & Gmail SSO"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isSyncingUpi}
              onClick={handleQuickUpiSync}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary text-primary-foreground text-[11px] font-bold shadow-sm active:scale-95 transition-all disabled:opacity-65"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", isSyncingUpi && "animate-spin")} />
              <span>{isSyncingUpi ? "Syncing..." : "Sync UPI"}</span>
            </button>
            <Link
              href="/profile?tab=sync"
              aria-label="UPI Sync settings"
              className="w-8 h-8 rounded-xl bg-secondary/60 border border-border/50 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>

        {/* Weekly / Monthly UPI Spend Limit Progress Card */}
        {upiSpendLimit && (
          <Link href="/profile" className="block mb-6">
            <div className="rounded-2xl bg-card border border-border/70 p-4 shadow-sm hover:border-primary/30 transition-colors">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Smartphone className="w-3.5 h-3.5 text-primary" />
                  <span className="capitalize">{upiSpendLimitPeriod} UPI Limit</span>
                </div>
                <span
                  className={cn(
                    "money text-xs font-bold",
                    overUpiLimit
                      ? "text-rose-500"
                      : upiLimitProgress >= 80
                        ? "text-amber-500"
                        : "text-primary",
                  )}
                >
                  {formatCurrency(upiSpent, currency)} / {formatCurrency(upiSpendLimit, currency)}
                </span>
              </div>
              <div className="h-2 w-full bg-secondary rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${upiLimitProgress}%` }}
                  className={cn(
                    "h-full rounded-full transition-colors",
                    overUpiLimit
                      ? "bg-rose-500"
                      : upiLimitProgress >= 80
                        ? "bg-amber-500"
                        : "bg-primary",
                  )}
                />
              </div>
            </div>
          </Link>
        )}

        {/* Detected UPI Payments Review Inbox */}
        <UpiReviewInbox drafts={pendingDrafts} currency={currency} />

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
        {periodTransactions.length > 0 && (
          <div className="space-y-3 mb-5">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search category, note, or UPI app..."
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
            {periodTransactions.length === 0 ? (
              <motion.div
                key="empty-period"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-4 text-center"
              >
                <div className="w-16 h-16 bg-secondary/50 rounded-full flex items-center justify-center mb-3">
                  <PlusCircle className="w-8 h-8 text-muted-foreground/40 stroke-[1]" />
                </div>
                <p className="text-muted-foreground font-medium text-sm">
                  {periodMeta.emptyText}
                  <br />
                  <span className="text-xs opacity-60">Add some spends to get started.</span>
                </p>
                <Link href="/add">
                  <button
                    type="button"
                    className="mt-3 px-8 py-3 bg-primary text-primary-foreground rounded-xl font-bold shadow-lg shadow-primary/20 active:scale-95 transition-all"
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
