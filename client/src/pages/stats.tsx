import React, { useState, useEffect, useMemo } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import BottomNav from "@/components/ui/bottom-nav";
import TransactionCard from "@/components/transaction-card";
import { getTransactions, getProfile, getCustomCategories } from "@/lib/storage";
import { Transaction } from "@/lib/mock-data";
import { getIconComponent } from "@/lib/icons";
import {
  cn,
  escapeCsvCell,
  formatCurrency,
  parseMonthKey,
} from "@/lib/utils";
import {
  PieChart as PieIcon,
  TrendingUp,
  BarChart3,
  Download,
  FileText,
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
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameDay,
} from "date-fns";
import { motion } from "framer-motion";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { toast } from "sonner";

const CATEGORY_COLORS = [
  "#F97316", "#3B82F6", "#EC4899", "#EAB308", "#A855F7", "#22C55E",
  "#06B6D4", "#EF4444", "#8B5CF6", "#F43F5E", "#10B981", "#6366F1",
];

export default function Stats() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [view, setView] = useState<"pie" | "bar">("pie");
  const [tab, setTab] = useState<"breakdown" | "history">("breakdown");
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));

  useEffect(() => {
    const sorted = [...getTransactions()].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    setTransactions(sorted);
  }, []);

  const profile = getProfile();
  const currency = profile?.currency || "₹";

  const monthTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => format(new Date(t.date), "yyyy-MM") === selectedMonth,
      ),
    [transactions, selectedMonth],
  );

  const expenses = useMemo(
    () => monthTransactions.filter((t) => t.type === "expense"),
    [monthTransactions],
  );
  const incomeTransactions = useMemo(
    () => monthTransactions.filter((t) => t.type === "income"),
    [monthTransactions],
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

  const availableMonths = useMemo(() => {
    const set = new Set(transactions.map((t) => format(new Date(t.date), "yyyy-MM")));
    set.add(format(new Date(), "yyyy-MM"));
    return Array.from(set).sort().reverse();
  }, [transactions]);

  // Aggregate expenses by category, including any categories not present in customCats
  const customCats = useMemo(() => getCustomCategories(), []);
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, { name: string; value: number; icon: string }>();

    for (const tx of expenses) {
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
  }, [expenses, customCats]);

  // Bar Chart Data (Daily for selected month, local timezone)
  const barData = useMemo(() => {
    const baseDate = parseMonthKey(selectedMonth);
    const daysInMonth = eachDayOfInterval({
      start: startOfMonth(baseDate),
      end: endOfMonth(baseDate),
    });

    return daysInMonth.map((day) => {
      const dayExpenses = expenses.filter((t) => isSameDay(new Date(t.date), day));
      const amount = dayExpenses.reduce((acc, t) => acc + t.amount, 0);
      const mainCatName = dayExpenses[0]?.category ?? null;
      const color =
        categoryTotals.find((c) => c.name === mainCatName)?.color || "#CBD5E1";

      return {
        day: format(day, "d"),
        amount,
        color,
      };
    });
  }, [selectedMonth, expenses, categoryTotals]);

  const handleDeleteTransaction = (id: string) => {
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    toast.success("Transaction deleted");
  };

  const handleExportCSV = () => {
    if (monthTransactions.length === 0) {
      toast.info("No transactions to export for this month");
      return;
    }

    const headers = ["Date", "Type", "Category", "Amount", "Note"];
    const rows = monthTransactions.map((t) => [
      escapeCsvCell(format(new Date(t.date), "yyyy-MM-dd")),
      escapeCsvCell(t.type),
      escapeCsvCell(t.category),
      escapeCsvCell(t.amount.toFixed(2)),
      escapeCsvCell(t.note || ""),
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `expenses_${selectedMonth}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("CSV exported");
  };

  const handleExportPDF = () => {
    if (monthTransactions.length === 0) {
      toast.info("No transactions to export for this month");
      return;
    }

    const doc = new jsPDF();
    const monthName = format(parseMonthKey(selectedMonth), "MMMM yyyy");
    const safeCurrency = currency === "₹" ? "Rs." : currency;
    const safeUserName = (profile?.name || "User").replace(/[^a-zA-Z0-9_-]/g, "_");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(24, 24, 27);
    doc.text("EXPENSE REPORT", 14, 22);

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 100, 100);
    doc.text(`Prepared for: ${profile?.name || "User"}`, 14, 28);
    doc.text(`Period: ${monthName}`, 14, 33);
    doc.text(`Generated on: ${format(new Date(), "PPP p")}`, 14, 38);

    // Summary Box
    doc.setDrawColor(235, 235, 235);
    doc.setFillColor(250, 250, 250);
    doc.roundedRect(14, 45, 182, 35, 3, 3, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(24, 24, 27);
    doc.text("Financial Summary", 20, 52);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("Total Income:", 20, 60);
    doc.text(`${safeCurrency} ${income.toLocaleString()}`, 190, 60, { align: "right" });

    doc.text("Total Expenses:", 20, 66);
    doc.text(`${safeCurrency} ${totalExpense.toLocaleString()}`, 190, 66, { align: "right" });

    doc.setFont("helvetica", "bold");
    doc.text("Net Balance:", 20, 74);
    doc.text(`${safeCurrency} ${totalBalance.toLocaleString()}`, 190, 74, { align: "right" });

    let currentY = 90;

    if (totalExpense > 0) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.setTextColor(24, 24, 27);
      doc.text("Expense Breakdown by Category", 14, currentY);
      currentY += 10;

      categoryTotals.forEach((cat) => {
        const barMaxWidth = 110;
        const barWidth = Math.max((cat.value / totalExpense) * barMaxWidth, 2);
        const hex = cat.color;
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);

        doc.setFillColor(r, g, b);
        doc.rect(14, currentY, barWidth, 6, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(24, 24, 27);
        const pct = Math.round((cat.value / totalExpense) * 100);
        doc.text(
          `${cat.name}: ${safeCurrency} ${cat.value.toLocaleString()} (${pct}%)`,
          14 + barWidth + 3,
          currentY + 4.5,
        );
        currentY += 10;

        if (currentY > 270) {
          doc.addPage();
          currentY = 20;
        }
      });
      currentY += 5;
    }

    const tableData = monthTransactions.map((t) => [
      format(new Date(t.date), "dd MMM yyyy"),
      t.category,
      t.note || "-",
      t.type.toUpperCase(),
      `${safeCurrency} ${t.amount.toLocaleString()}`,
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [["Date", "Category", "Note", "Type", "Amount"]],
      body: tableData,
      theme: "grid",
      headStyles: { fillColor: [24, 24, 27], fontStyle: "bold" },
      styles: { font: "helvetica", fontSize: 9 },
      didDrawPage: (data) => {
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(
          `Page ${data.pageNumber}`,
          doc.internal.pageSize.width / 2,
          doc.internal.pageSize.height - 10,
          { align: "center" },
        );
        doc.text("Expense Buddy", 14, doc.internal.pageSize.height - 10);
      },
    });

    doc.save(`Expense_Report_${safeUserName}_${monthName.replace(" ", "_")}.pdf`);
    toast.success("PDF exported");
  };

  return (
    <>
      <MobileContainer>
        <header className="flex items-center justify-between mb-6 pt-4">
          <div className="flex flex-col">
            <h2 className="text-2xl font-bold font-heading">Analytics</h2>
            <div className="flex gap-3 mt-1">
              <button
                type="button"
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 text-[10px] font-bold text-primary uppercase tracking-wider hover:opacity-80 transition-opacity"
              >
                <Download className="w-3 h-3" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportPDF}
                className="flex items-center gap-1.5 text-[10px] font-bold text-primary uppercase tracking-wider hover:opacity-80 transition-opacity"
              >
                <FileText className="w-3 h-3" />
                PDF
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-secondary/50 border border-border/50 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {format(parseMonthKey(m), "MMM yyyy")}
                </option>
              ))}
            </select>
            <div className="flex bg-secondary/50 p-1 rounded-xl border border-border/50">
              <button
                type="button"
                aria-label="Pie chart view"
                onClick={() => setView("pie")}
                className={cn(
                  "p-2 rounded-lg transition-all",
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
                  "p-2 rounded-lg transition-all",
                  view === "bar" ? "bg-background shadow-sm text-primary" : "text-muted-foreground",
                )}
              >
                <BarChart3 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {monthTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center opacity-60">
            <TrendingUp className="w-16 h-16 mb-4 text-muted-foreground stroke-[1]" />
            <p className="text-sm font-medium">
              No transactions for {format(parseMonthKey(selectedMonth), "MMMM yyyy")}.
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
                <p className="text-sm font-bold text-emerald-500 truncate">
                  {formatCurrency(income, currency)}
                </p>
              </div>
              <div className="bg-card rounded-2xl p-3.5 border border-border/50">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  Expense
                </p>
                <p className="text-sm font-bold text-rose-500 truncate">
                  {formatCurrency(totalExpense, currency)}
                </p>
              </div>
              <div className="bg-card rounded-2xl p-3.5 border border-border/50">
                <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                  {savingsRate !== null ? "Saved" : "Net"}
                </p>
                <p
                  className={cn(
                    "text-sm font-bold truncate",
                    totalBalance >= 0 ? "text-foreground" : "text-rose-500",
                  )}
                >
                  {savingsRate !== null ? `${savingsRate}%` : formatCurrency(totalBalance, currency)}
                </p>
              </div>
            </div>

            {/* Chart Card */}
            <div className="bg-background rounded-[32px] p-6 shadow-sm border border-border/50 mb-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em] mb-1">
                    Monthly Spending
                  </p>
                  <h3 className="text-2xl font-bold font-heading">
                    {formatCurrency(totalExpense, currency)}
                  </h3>
                </div>
                <div className="px-3 py-1 bg-rose-500/10 text-rose-500 rounded-lg text-[10px] font-bold uppercase">
                  {format(parseMonthKey(selectedMonth), "MMM yyyy")}
                </div>
              </div>

              {expenses.length === 0 ? (
                <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">
                  No expenses recorded in this month.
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
                          paddingAngle={5}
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
                      <BarChart data={barData}>
                        <CartesianGrid
                          vertical={false}
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.5}
                        />
                        <XAxis
                          dataKey="day"
                          axisLine={false}
                          tickLine={false}
                          ticks={["1", "5", "10", "15", "20", "25", String(barData.length)]}
                          tick={{
                            fontSize: 10,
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
                          barSize={10}
                          animationDuration={350}
                        >
                          {barData.map((entry, index) => (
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
                All Transactions ({monthTransactions.length})
              </button>
            </div>

            {tab === "breakdown" ? (
              <div className="space-y-4 pb-20">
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
                            <span className="font-bold text-sm shrink-0">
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
              <div className="pb-20">
                {monthTransactions.map((tx, i) => (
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
