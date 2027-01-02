import React, { useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import LinkEmailDialog from "./link-email-dialog";
import {
  EMAIL_SYNC_UPDATED_EVENT,
  fetchLinkedEmailTransactions,
  getEmailSyncStatus,
  unlinkEmailAccount,
  verifyEmailConnection,
  type DateRangePreset,
  type EmailFetchSummary,
  type EmailSyncStatus,
} from "@/lib/email-sync";
import { getProfile } from "@/lib/storage";
import { cn, toLocalDateInputValue } from "@/lib/utils";

function formatShortTime(epochMs?: number): string | null {
  if (!epochMs) return null;
  try {
    return new Date(epochMs).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
}

export default function EmailSyncCard() {
  const todayStr = toLocalDateInputValue();
  const [status, setStatus] = useState<EmailSyncStatus>({ linked: false, verified: false });
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [preset, setPreset] = useState<DateRangePreset>("today");
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [isTesting, setIsTesting] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [lastSummary, setLastSummary] = useState<EmailFetchSummary | null>(null);

  const loadStatus = async () => {
    const next = await getEmailSyncStatus();
    setStatus(next);
  };

  useEffect(() => {
    loadStatus();
    const handler = () => {
      loadStatus();
    };
    window.addEventListener(EMAIL_SYNC_UPDATED_EVENT, handler);
    return () => window.removeEventListener(EMAIL_SYNC_UPDATED_EVENT, handler);
  }, []);

  const isVerifiedConnected = status.linked && status.verified && !status.needsReauth;
  const needsReverify = status.linked && (Boolean(status.needsReauth) || !status.verified);
  const profileEmail = getProfile()?.googleEmail;

  const badge = isVerifiedConnected
    ? {
        label: "Verified & Connected",
        className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
      }
    : needsReverify
      ? {
          label: "Re-verify Needed",
          className: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
        }
      : {
          label: "Not Linked",
          className: "bg-secondary text-muted-foreground",
        };

  const handleTestConnection = async () => {
    if (status.needsReauth) {
      setShowLinkDialog(true);
      return;
    }
    setIsTesting(true);
    try {
      const res = await verifyEmailConnection();
      if (res.status) setStatus(res.status);
      if (res.ok) {
        toast.success(
          typeof res.totalMessages === "number"
            ? `Connection verified (${res.totalMessages.toLocaleString()} messages in INBOX)`
            : "Email connection verified!",
        );
      } else {
        toast.error(res.error || "Connection test failed");
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleUnlink = async () => {
    await unlinkEmailAccount();
    setLastSummary(null);
    setStatus({ linked: false, verified: false });
    toast.info("Email account unlinked and credentials wiped");
  };

  const handleFetch = async () => {
    if (status.needsReauth) {
      setShowLinkDialog(true);
      return;
    }
    setIsFetching(true);
    setLastSummary(null);
    try {
      const summary = await fetchLinkedEmailTransactions({
        preset,
        fromDate,
        toDate,
      });
      setLastSummary(summary);
      if (!summary.ok) {
        toast.error(summary.error || "Failed to fetch email transactions");
      } else if (summary.importedCount > 0 || summary.queuedCount > 0) {
        const added = summary.importedCount + summary.queuedCount;
        toast.success(
          `Found ${summary.matchedAlerts} alert${summary.matchedAlerts === 1 ? "" : "s"} — ${added} new ${summary.importedCount > 0 ? "saved" : "queued for review"}`,
        );
      } else {
        toast.info(
          summary.matchedAlerts > 0
            ? `Scanned ${summary.scannedInRange} emails — all ${summary.matchedAlerts} alerts were already imported.`
            : `Scanned ${summary.scannedInRange} emails — no new UPI or bank payment alerts found.`,
        );
      }
    } finally {
      setIsFetching(false);
    }
  };

  const verifiedAtText = formatShortTime(status.verifiedAt);
  const lastSyncText = formatShortTime(status.lastSyncAt);

  return (
    <>
      <section className="bg-card rounded-[28px] p-5 shadow-sm border border-border/70 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold font-heading">Email UPI Sync (SSO)</h3>
                <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full", badge.className)}>
                  {badge.label}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                Passwordless Google SSO (read-only Gmail access) for Today or custom dates — no
                password asked, captures payments including ≤ ₹500.
              </p>
            </div>
          </div>
        </div>

        {!status.linked ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-secondary/45 border border-border/60 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-muted-foreground">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <span>No password required · Header-first filter · On-device only</span>
            </div>
            <button
              type="button"
              onClick={() => setShowLinkDialog(true)}
              className="w-full py-3 rounded-2xl bg-primary text-primary-foreground text-xs font-bold shadow-lg shadow-primary/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <Link2 className="w-4 h-4" />
              Connect Gmail with Google
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Verified Account Summary */}
            <div className="rounded-2xl bg-secondary/40 border border-border/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate flex items-center gap-1.5">
                    {isVerifiedConnected && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="truncate">{status.email}</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                    {status.authMode === "gmail_sso"
                      ? "Google SSO · Read-Only (gmail.readonly)"
                      : `${status.host || "IMAP"}:${status.port || 993} (Legacy — reconnect with SSO)`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLinkDialog(true)}
                  className="text-[10px] font-bold text-primary hover:underline shrink-0"
                >
                  {needsReverify ? "Reconnect" : "Change"}
                </button>
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                {verifiedAtText && <span>Verified: {verifiedAtText}</span>}
                {lastSyncText && (
                  <span>
                    Last fetch: {lastSyncText}
                    {typeof status.lastSyncCount === "number"
                      ? ` (${status.lastSyncCount} alert${status.lastSyncCount === 1 ? "" : "s"})`
                      : ""}
                  </span>
                )}
              </div>

              {status.lastError && (
                <p className="text-[10px] font-medium text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-2.5 py-1.5 leading-snug">
                  {status.lastError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isTesting || isFetching}
                  onClick={handleTestConnection}
                  className="flex-1 py-2 px-2.5 rounded-xl bg-card border border-border/70 text-[11px] font-semibold hover:bg-secondary/60 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", isTesting && "animate-spin")} />
                  {isTesting ? "Testing..." : "Test Connection"}
                </button>
                <button
                  type="button"
                  disabled={isTesting || isFetching}
                  onClick={handleUnlink}
                  className="py-2 px-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-semibold hover:bg-rose-500/15 transition-colors flex items-center gap-1"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  {status.authMode === "gmail_sso" ? "Unlink & Revoke" : "Unlink"}
                </button>
              </div>
            </div>

            {/* Date Range Picker */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5">
                <Calendar className="w-3 h-3" />
                Date Range
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border/50">
                {(
                  [
                    { id: "today", label: "Today" },
                    { id: "7d", label: "Last 7 Days" },
                    { id: "month", label: "This Month" },
                    { id: "custom", label: "Custom Dates" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreset(item.id)}
                    className={cn(
                      "py-1.5 px-2 rounded-lg text-[10px] font-bold transition-all",
                      preset === item.id
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {preset === "custom" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <label
                      htmlFor="email-fetch-from"
                      className="text-[10px] font-semibold text-muted-foreground ml-0.5"
                    >
                      From
                    </label>
                    <input
                      id="email-fetch-from"
                      type="date"
                      value={fromDate}
                      max={todayStr}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="w-full bg-secondary/40 border border-border/60 rounded-xl px-2.5 py-2 text-xs font-medium outline-none focus:border-primary/40"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="email-fetch-to"
                      className="text-[10px] font-semibold text-muted-foreground ml-0.5"
                    >
                      To
                    </label>
                    <input
                      id="email-fetch-to"
                      type="date"
                      value={toDate}
                      max={todayStr}
                      onChange={(e) => setToDate(e.target.value)}
                      className="w-full bg-secondary/40 border border-border/60 rounded-xl px-2.5 py-2 text-xs font-medium outline-none focus:border-primary/40"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Fetch Button */}
            <button
              type="button"
              disabled={isFetching || isTesting}
              onClick={handleFetch}
              className="w-full py-3 rounded-2xl bg-primary text-primary-foreground text-xs font-bold shadow-lg shadow-primary/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isFetching && <Loader2 className="w-4 h-4 animate-spin" />}
              {isFetching
                ? "Fetching payment alerts..."
                : needsReverify
                  ? "Re-verify to Fetch"
                  : "Fetch UPI Transactions"}
            </button>

            {lastSummary && (
              <div
                className={cn(
                  "rounded-2xl border px-3 py-2.5 text-[11px] leading-relaxed",
                  lastSummary.ok
                    ? "bg-emerald-500/8 border-emerald-500/20 text-foreground"
                    : "bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-400",
                )}
              >
                {lastSummary.ok ? (
                  <span>
                    Scanned <strong>{lastSummary.scannedInRange}</strong> emails
                    {typeof lastSummary.verifiedBankCount === "number"
                      ? ` (${lastSummary.verifiedBankCount} verified bank)`
                      : ""}{" "}
                    · Matched <strong>{lastSummary.matchedAlerts}</strong> alerts ·{" "}
                    <strong>{lastSummary.importedCount}</strong> saved ·{" "}
                    <strong>{lastSummary.queuedCount}</strong> queued ·{" "}
                    <strong>{lastSummary.duplicateCount}</strong> skipped dupes
                    {lastSummary.skippedIncomeCount > 0
                      ? ` · ${lastSummary.skippedIncomeCount} income skipped`
                      : ""}
                  </span>
                ) : (
                  <span>{lastSummary.error || "Fetch failed."}</span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <LinkEmailDialog
        open={showLinkDialog}
        initialEmail={status.email || profileEmail || ""}
        initialHost={status.host || ""}
        initialProvider={status.provider || ""}
        onClose={() => setShowLinkDialog(false)}
        onLinked={(nextStatus, totalMessages) => {
          setStatus(nextStatus);
          toast.success(
            typeof totalMessages === "number"
              ? `Gmail connected via SSO (${totalMessages.toLocaleString()} messages)`
              : "Gmail connected via Google SSO!",
          );
        }}
        onUsePushAlerts={() => {
          const el = document.getElementById("upi-live-push-section");
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          toast.info("Enable Bank Email Alerts under UPI Auto-Tracking below (Android app).");
        }}
      />
    </>
  );
}
