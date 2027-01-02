import React, { useState, useEffect, useMemo, useRef } from "react";
import MobileContainer from "@/components/layout/mobile-container";
import { INCOME_CATEGORIES, CATEGORIES } from "@/lib/mock-data";
import {
  saveTransaction,
  getCustomCategories,
  saveCategory,
  getProfile,
  getTransactions,
  updateTransaction,
  deleteTransaction,
  type Category,
} from "@/lib/storage";
import {
  approvePendingUpiDraft,
  getPendingUpiDraftById,
  type PendingUpiTransaction,
} from "@/lib/upi-storage";
import { detectCategoryIcon, getIconComponent } from "@/lib/icons";
import {
  cn,
  generateId,
  toLocalDateInputValue,
  toLocalNoonISO,
} from "@/lib/utils";
import { useLocation, useRoute } from "wouter";
import { ArrowLeft, Calendar, FileText, Plus, Check, Trash2, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";
import { toast } from "sonner";

const DEFAULT_EXPENSE_IDS = new Set(CATEGORIES.map((c) => c.id));

export default function AddExpense() {
  const [, params] = useRoute("/add/:id?");
  const editId = params?.id;
  const [, setLocation] = useLocation();
  const [amount, setAmount] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => toLocalDateInputValue());
  const [type, setType] = useState<"expense" | "income">("expense");
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeDraft, setActiveDraft] = useState<PendingUpiTransaction | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const customCatInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!showCustomInput) return;
    const id = window.setTimeout(() => {
      customCatInputRef.current?.focus({ preventScroll: true });
      customCatInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    return () => window.clearTimeout(id);
  }, [showCustomInput]);

  const profile = getProfile();
  const currency = profile?.currency || "₹";

  const visibleCategories = useMemo(() => {
    if (type === "income") {
      const customOnly = categories.filter((c) => !DEFAULT_EXPENSE_IDS.has(c.id));
      const existingNames = new Set(INCOME_CATEGORIES.map((c) => c.name.toLowerCase()));
      return [
        ...INCOME_CATEGORIES,
        ...customOnly.filter((c) => !existingNames.has(c.name.toLowerCase())),
      ];
    }
    return categories;
  }, [type, categories]);

  useEffect(() => {
    const cats = getCustomCategories();
    setCategories(cats);

    const searchParams = new URLSearchParams(window.location.search);
    const typeParam = searchParams.get("type");
    const draftId = searchParams.get("draftId");
    const initialType: "expense" | "income" =
      typeParam === "income" || typeParam === "expense" ? typeParam : "expense";
    setType(initialType);

    if (editId) {
      const allTx = getTransactions();
      const tx = allTx.find((t) => t.id === editId);
      if (!tx) {
        toast.error("Transaction not found");
        setLocation("/");
        return;
      }
      setAmount(tx.amount.toString());
      setNote(tx.note);
      setDate(toLocalDateInputValue(new Date(tx.date)));
      setType(tx.type);
      const pool = tx.type === "income" ? [...INCOME_CATEGORIES, ...cats] : cats;
      setSelectedCategory(pool.find((c) => c.name === tx.category)?.id || pool[0]?.id || "");
    } else if (draftId) {
      const draft = getPendingUpiDraftById(draftId);
      if (draft) {
        setActiveDraft(draft);
        setAmount(draft.amount.toString());
        setNote(draft.merchant);
        setDate(toLocalDateInputValue(new Date(draft.date)));
        setType(draft.type);
        const pool = draft.type === "income" ? [...INCOME_CATEGORIES, ...cats] : cats;
        setSelectedCategory(pool.find((c) => c.name === draft.category)?.id || pool[0]?.id || "");
      } else {
        setSelectedCategory(
          initialType === "income" ? INCOME_CATEGORIES[0].id : cats[0]?.id || "",
        );
      }
    } else {
      setSelectedCategory(
        initialType === "income" ? INCOME_CATEGORIES[0].id : cats[0]?.id || "",
      );
    }
  }, [editId, setLocation]);

  useEffect(() => {
    if (visibleCategories.length > 0 && !visibleCategories.some((c) => c.id === selectedCategory)) {
      setSelectedCategory(visibleCategories[0].id);
    }
  }, [visibleCategories, selectedCategory]);

  const handleAddCustom = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;

    const newCat: Category = {
      id: generateId(),
      name: trimmed,
      icon: detectCategoryIcon(trimmed),
      color: "bg-zinc-100 text-zinc-600",
    };

    const { saved, categories: updatedCats } = saveCategory(newCat);
    if (!saved) {
      toast.error("That category already exists");
      return;
    }

    setCategories(updatedCats);
    setSelectedCategory(newCat.id);
    setNewCatName("");
    setShowCustomInput(false);
    toast.success(`Added "${trimmed}" category`);
  };

  const handleDelete = () => {
    if (!editId) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    deleteTransaction(editId);
    toast.success("Transaction deleted");
    setLocation("/");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number.parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Please enter an amount greater than 0");
      return;
    }

    const categoryObj = visibleCategories.find((c) => c.id === selectedCategory) ||
      visibleCategories[0] || {
        name: "General",
        icon: "Tag",
        color: "bg-zinc-100 text-zinc-600",
      };

    const txData = {
      amount: Math.round(parsedAmount * 100) / 100,
      category: categoryObj.name,
      note: note.trim() || categoryObj.name,
      type,
      icon: categoryObj.icon,
      color: categoryObj.color,
      date: toLocalNoonISO(date),
    };

    if (editId) {
      updateTransaction(editId, txData);
      toast.success("Entry updated");
    } else if (activeDraft) {
      approvePendingUpiDraft(activeDraft.id, txData);
      toast.success(`UPI ${activeDraft.type === "income" ? "income" : "expense"} saved!`);
    } else {
      saveTransaction({
        id: generateId(),
        ...txData,
      });
      toast.success(type === "income" ? "Income added!" : "Expense saved!");
    }

    if (type === "income" && !editId) {
      confetti({
        particleCount: 120,
        spread: 70,
        origin: { y: 0.6 },
        colors: ["#10b981", "#34d399", "#6ee7b7"],
      });
    }

    setLocation("/");
  };

  return (
    <MobileContainer className="bg-secondary/20">
      <header className="flex items-center justify-between mb-8 pt-4">
        <button
          type="button"
          onClick={() => setLocation("/")}
          aria-label="Back"
          className="w-11 h-11 rounded-2xl bg-background border border-border flex items-center justify-center hover:bg-accent transition-all active:scale-95"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-bold font-heading">{editId ? "Edit Entry" : "New Entry"}</h2>
        {editId ? (
          <button
            type="button"
            onClick={handleDelete}
            aria-label={confirmDelete ? "Confirm delete transaction" : "Delete transaction"}
            className={cn(
              "h-11 rounded-2xl border flex items-center justify-center gap-1.5 transition-all active:scale-95 font-bold text-xs",
              confirmDelete
                ? "px-3 bg-rose-500 border-rose-500 text-white"
                : "w-11 bg-rose-500/10 border-rose-500/20 text-rose-500 hover:bg-rose-500/20",
            )}
          >
            <Trash2 className="w-4 h-4" />
            {confirmDelete && <span>Delete?</span>}
          </button>
        ) : (
          <div className="w-11" />
        )}
      </header>

      <form onSubmit={handleSubmit} className="space-y-6 pb-16">
        {/* Main Form Card */}
        <div className="bg-background rounded-[32px] p-5 sm:p-7 shadow-sm border border-border/50 space-y-6">
          {/* Amount Section */}
          <div className="flex flex-col items-center py-4 border-b border-border/50">
            <div className="flex bg-secondary/50 p-1.5 rounded-2xl border border-border/50 w-full mb-6">
              <button
                type="button"
                onClick={() => setType("expense")}
                className={cn(
                  "flex-1 py-2 text-xs font-bold rounded-xl transition-all",
                  type === "expense" ? "bg-zinc-950 text-white shadow-lg" : "text-muted-foreground",
                )}
              >
                Expense
              </button>
              <button
                type="button"
                onClick={() => setType("income")}
                className={cn(
                  "flex-1 py-2 text-xs font-bold rounded-xl transition-all",
                  type === "income" ? "bg-emerald-500 text-white shadow-lg" : "text-muted-foreground",
                )}
              >
                Income
              </button>
            </div>

            <div
              onClick={() => amountInputRef.current?.focus()}
              className="flex items-baseline justify-center text-foreground w-full cursor-text"
            >
              <span className="text-2xl font-bold text-primary mr-2">{currency}</span>
              <input
                ref={amountInputRef}
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="money text-5xl font-extrabold bg-transparent border-none outline-none w-full max-w-[260px] text-center placeholder:text-muted-foreground/25 font-heading appearance-none"
                autoFocus={!editId}
                required
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              {[100, 500, 1000, 2000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    const current = Number.parseFloat(amount) || 0;
                    setAmount(String(Math.round((current + preset) * 100) / 100));
                  }}
                  className="money px-3 py-1 rounded-full bg-secondary/70 hover:bg-accent hover:text-accent-foreground text-[11px] font-semibold text-muted-foreground transition-colors active:scale-95"
                >
                  +{currency}{preset.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Native Date Section */}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="tx-date" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1">
                Date
              </label>
              <div className="relative">
                <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                <input
                  id="tx-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full bg-secondary/30 border border-transparent focus:border-primary/20 rounded-2xl p-4 pl-11 text-sm font-bold outline-none transition-all appearance-none"
                  required
                />
              </div>
            </div>

            {/* Grid Category Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => setShowCustomInput((prev) => !prev)}
                  aria-label={showCustomInput ? "Close custom category" : "Add custom category"}
                  className="text-primary p-1 hover:bg-primary/5 rounded-full transition-colors"
                >
                  {showCustomInput ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {visibleCategories.map((cat) => {
                  const Icon = getIconComponent(cat.icon);
                  const isSelected = selectedCategory === cat.id;

                  return (
                    <motion.button
                      key={cat.id}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setSelectedCategory(cat.id)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-2 px-1.5 py-2.5 rounded-2xl border-2 transition-all duration-200 min-h-[82px]",
                        isSelected
                          ? "border-primary bg-primary/5 shadow-sm"
                          : "border-transparent bg-secondary/20 hover:bg-secondary/40",
                      )}
                    >
                      <div
                        className={cn(
                          "w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0",
                          isSelected ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground",
                        )}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className={cn(
                          "text-[9.5px] font-bold text-center leading-tight tracking-tight break-words w-full",
                          isSelected ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {cat.name}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tx-note" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-1">
                Notes
              </label>
              <div className="relative">
                <FileText className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
                <input
                  id="tx-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note..."
                  maxLength={120}
                  className="w-full bg-secondary/30 border border-transparent focus:border-primary/20 rounded-2xl p-4 pl-11 text-sm font-bold outline-none transition-all"
                />
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {showCustomInput && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-background rounded-[32px] p-6 shadow-sm border border-border/50"
            >
              <div className="flex items-center gap-3">
                <input
                  ref={customCatInputRef}
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustom();
                    }
                  }}
                  placeholder="New category name..."
                  maxLength={32}
                  className="flex-1 bg-secondary/40 p-4 rounded-2xl border-none outline-none text-sm font-bold"
                />
                <button
                  type="button"
                  onClick={handleAddCustom}
                  aria-label="Save custom category"
                  className="w-12 h-12 bg-zinc-950 text-white rounded-xl flex items-center justify-center shadow-lg active:scale-95 transition-all"
                >
                  <Check className="w-5 h-5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="submit"
          className={cn(
            "w-full text-white font-bold py-5 rounded-[24px] shadow-2xl active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-lg",
            type === "income" ? "bg-emerald-500" : "bg-zinc-950",
          )}
        >
          {editId ? "Update Entry" : "Confirm Entry"}
        </button>
      </form>
    </MobileContainer>
  );
}
