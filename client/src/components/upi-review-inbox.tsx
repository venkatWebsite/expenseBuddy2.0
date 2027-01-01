import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, CheckCheck, Pencil, X } from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import UpiLogo from "./upi-logo";
import {
  approveAllPendingUpiDrafts,
  approvePendingUpiDraft,
  dismissPendingUpiDraft,
  type PendingUpiTransaction,
} from "@/lib/upi-storage";
import { cn, formatCurrency } from "@/lib/utils";
import { getProfile, getTransactions } from "@/lib/storage";
import { computeUpiExpenseSpend } from "@/lib/upi-storage";

interface UpiReviewInboxProps {
  drafts: PendingUpiTransaction[];
  currency: string;
}

function checkSpendLimitAfterApprove(addedAmount: number) {
  const profile = getProfile();
  if (!profile?.upiSpendLimit || profile.notificationsEnabled === false) return;
  const period = profile.upiSpendLimitPeriod || "monthly";
  const spent = computeUpiExpenseSpend(getTransactions(), period);
  const prev = spent - addedAmount;
  const limit = profile.upiSpendLimit;
  const curr = profile.currency || "₹";
  if (spent > limit && prev <= limit) {
    toast.warning(
      `UPI ${period} limit exceeded: ${formatCurrency(spent, curr)} / ${formatCurrency(limit, curr)}`,
    );
  }
}

export default function UpiReviewInbox({ drafts, currency }: UpiReviewInboxProps) {
  const [, setLocation] = useLocation();

  if (drafts.length === 0) return null;

  const handleApprove = (draft: PendingUpiTransaction) => {
    const saved = approvePendingUpiDraft(draft.id);
    if (saved) {
      toast.success(`Saved ${draft.category}: ${formatCurrency(draft.amount, currency)}`);
      if (draft.type === "expense") {
        checkSpendLimitAfterApprove(draft.amount);
      }
    }
  };

  const handleApproveAll = () => {
    const addedExpense = drafts
      .filter((d) => d.type === "expense")
      .reduce((sum, d) => sum + d.amount, 0);
    const saved = approveAllPendingUpiDrafts();
    if (saved.length > 0) {
      toast.success(`Approved ${saved.length} UPI transaction${saved.length === 1 ? "" : "s"}`);
      if (addedExpense > 0) {
        checkSpendLimitAfterApprove(addedExpense);
      }
    }
  };

  const handleDismiss = (id: string) => {
    dismissPendingUpiDraft(id);
    toast.info("Dismissed detected payment");
  };

  return (
    <section
      aria-label="Detected UPI payments awaiting review"
      className="mb-6 rounded-2xl bg-card border border-primary/25 p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
            {drafts.length}
          </span>
          <h3 className="text-sm font-bold font-heading truncate">
            UPI Payments to Review
          </h3>
        </div>
        {drafts.length > 1 && (
          <button
            type="button"
            onClick={handleApproveAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/12 text-primary text-[11px] font-bold hover:bg-primary/20 transition-colors shrink-0"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Approve All
          </button>
        )}
      </div>

      <div className="space-y-2.5">
        <AnimatePresence mode="popLayout">
          {drafts.map((draft) => (
            <motion.div
              key={draft.id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              className="rounded-xl bg-secondary/45 border border-border/60 p-3 flex items-center gap-3"
            >
              <UpiLogo appId={draft.upiAppId} size={32} />

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-foreground truncate">
                    {draft.merchant}
                  </p>
                  <p
                    className={cn(
                      "money text-xs font-bold shrink-0",
                      draft.type === "income"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-foreground",
                    )}
                  >
                    {draft.type === "income" ? "+" : "-"}
                    {formatCurrency(draft.amount, currency)}
                  </p>
                </div>

                <div className="flex items-center flex-wrap gap-1.5 mt-1">
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-accent text-accent-foreground">
                    {draft.category}
                  </span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-background text-muted-foreground border border-border/50">
                    {draft.partyType === "merchant" ? "Merchant" : "P2P"} · {draft.upiApp}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 mt-2">
                  <button
                    type="button"
                    onClick={() => handleApprove(draft)}
                    aria-label={`Approve ${draft.merchant}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold active:scale-95 transition-all"
                  >
                    <Check className="w-3 h-3" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation(`/add?draftId=${encodeURIComponent(draft.id)}`)}
                    aria-label={`Edit ${draft.merchant}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-background border border-border text-foreground text-[11px] font-semibold hover:bg-secondary active:scale-95 transition-all"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismiss(draft.id)}
                    aria-label={`Dismiss ${draft.merchant}`}
                    className="ml-auto inline-flex items-center justify-center w-7 h-7 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
