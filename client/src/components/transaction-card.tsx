import React, { useRef } from "react";
import { Transaction } from "@/lib/mock-data";
import { getProfile, deleteTransaction } from "@/lib/storage";
import { getIconComponent } from "@/lib/icons";
import UpiLogo from "@/components/upi-logo";
import { cn, formatCurrency } from "@/lib/utils";
import { format } from "date-fns";
import { motion, useMotionValue, useTransform, animate, type PanInfo } from "framer-motion";
import { useLocation } from "wouter";
import { Trash2, Edit2 } from "lucide-react";

interface TransactionCardProps {
  transaction: Transaction;
  index: number;
  swipedId: string | null;
  onSwipe: (id: string | null) => void;
  onDelete?: (id: string) => void;
}

export default function TransactionCard({
  transaction,
  index,
  swipedId,
  onSwipe,
  onDelete,
}: TransactionCardProps) {
  const [, setLocation] = useLocation();
  const [showConfirm, setShowConfirm] = React.useState(false);
  const didDragRef = useRef(false);
  const IconComponent = getIconComponent(transaction.icon);
  const profile = getProfile();
  const currency = profile?.currency || "₹";

  const x = useMotionValue(0);

  // Opacity controls: reveal action label quickly while dragging
  const deleteOpacity = useTransform(x, [-90, -16], [1, 0]);
  const editOpacity = useTransform(x, [16, 90], [0, 1]);

  // Auto-reset when another item is swiped
  React.useEffect(() => {
    if (swipedId !== transaction.id && x.get() !== 0) {
      setShowConfirm(false);
      x.stop();
      animate(x, 0, { type: "spring", stiffness: 300, damping: 30 });
    }
  }, [swipedId, transaction.id, x]);

  const handleDragStart = () => {
    didDragRef.current = false;
    onSwipe(transaction.id);
  };

  const handleDrag = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (Math.abs(info.offset.x) > 8) {
      didDragRef.current = true;
    }
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const threshold = 96;
    if (info.offset.x < -threshold) {
      setShowConfirm(true);
      animate(x, -threshold, { type: "spring", stiffness: 300, damping: 30 });
    } else if (info.offset.x > threshold) {
      animate(x, 0, { type: "spring", stiffness: 300, damping: 30 });
      setLocation(`/add/${transaction.id}`);
    } else {
      animate(x, 0, { type: "spring", stiffness: 300, damping: 30 });
      setTimeout(() => onSwipe(null), 200);
    }
  };

  const handleCardClick = () => {
    if (didDragRef.current || showConfirm) {
      didDragRef.current = false;
      return;
    }
    setLocation(`/add/${transaction.id}`);
  };

  const confirmDelete = () => {
    deleteTransaction(transaction.id);
    onSwipe(null);
    if (onDelete) {
      onDelete(transaction.id);
    }
  };

  const cancelDelete = () => {
    setShowConfirm(false);
    animate(x, 0, { type: "spring", stiffness: 300, damping: 30 });
    onSwipe(null);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginBottom: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.25), duration: 0.2 }}
      className="relative mb-4 overflow-hidden rounded-3xl"
    >
      {/* Background Actions */}
      <div className="absolute inset-0 flex items-center justify-between px-6 bg-secondary/40 pointer-events-none">
        <motion.div style={{ opacity: editOpacity }} className="flex items-center gap-2 text-emerald-500 font-bold text-sm">
          <Edit2 className="w-4 h-4" />
          <span>Edit</span>
        </motion.div>
        <motion.div style={{ opacity: deleteOpacity }} className="flex items-center gap-2 text-rose-500 font-bold text-sm">
          <span>Delete</span>
          <Trash2 className="w-4 h-4" />
        </motion.div>
      </div>

      {/* Confirmation Overlay */}
      {showConfirm && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-rose-500 backdrop-blur-md px-4 animate-in fade-in zoom-in duration-200 rounded-[inherit]">
          <div className="flex flex-col items-center gap-1.5 text-white text-center w-full">
            <p className="font-bold text-[13px] leading-tight mb-1">Delete this transaction?</p>
            <div className="flex gap-3 w-full max-w-[200px] justify-center">
              <button
                type="button"
                onClick={cancelDelete}
                className="flex-1 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="flex-1 py-2 rounded-xl bg-white text-rose-500 hover:bg-zinc-100 text-[11px] font-bold transition-colors shadow-lg whitespace-nowrap"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <motion.div
        drag="x"
        dragConstraints={{ left: -140, right: 140 }}
        dragElastic={0.08}
        style={{ x }}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        onClick={handleCardClick}
        className="relative z-10 group flex items-center gap-3.5 p-4 bg-card rounded-2xl border border-border/70 shadow-sm active:scale-[0.985] transition-all hover:border-primary/25 cursor-pointer touch-pan-y"
        data-testid={`transaction-card-${transaction.id}`}
      >
        <div
          className={cn(
            "w-11 h-11 rounded-xl flex items-center justify-center shrink-0",
            transaction.color,
          )}
        >
          <IconComponent className="w-5 h-5" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="font-semibold text-sm text-foreground truncate leading-snug">
              {transaction.category}
            </h3>
            {transaction.source === "upi" && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-secondary/80 border border-border/60 text-[9px] font-bold text-muted-foreground shrink-0">
                <UpiLogo appId={transaction.upiAppId} size={13} className="rounded-[3px]" />
                <span>{transaction.upiApp || "UPI"}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground font-normal truncate">
            {transaction.note}
          </p>
        </div>

        <div className="text-right shrink-0">
          <p
            className={cn(
              "money font-bold font-heading text-sm",
              transaction.type === "income" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground",
            )}
          >
            {transaction.type === "income" ? "+" : "-"}
            {formatCurrency(transaction.amount, currency)}
          </p>
          <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
            {format(new Date(transaction.date), "MMM d")}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
