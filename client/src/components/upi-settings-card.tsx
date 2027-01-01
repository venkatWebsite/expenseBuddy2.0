import React, { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Landmark,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import UpiLogo from "./upi-logo";
import UpiConsentDialog from "./upi-consent-dialog";
import {
  UPI_APPS,
  parseUpiNotificationText,
  type AlertSourceId,
  type UpiAppId,
} from "@/lib/upi-parser";
import {
  DEFAULT_ENABLED_UPI_APP_IDS,
  getUpiSettings,
  saveUpiSettings,
  type UpiSettings,
} from "@/lib/upi-storage";
import {
  drainNativeUpiQueue,
  getNativeUpiStatus,
  openAndroidNotificationSettings,
  processDetectedUpiEvent,
  syncNativeUpiConfig,
  type NativeUpiStatus,
} from "@/lib/upi-bridge";
import { cn } from "@/lib/utils";

interface UpiSettingsCardProps {
  currency: string;
  upiSpendLimit: string;
  upiSpendLimitPeriod: "weekly" | "monthly";
  onUpiSpendLimitChange: (val: string) => void;
  onUpiSpendLimitPeriodChange: (period: "weekly" | "monthly") => void;
}

export default function UpiSettingsCard({
  currency,
  upiSpendLimit,
  upiSpendLimitPeriod,
  onUpiSpendLimitChange,
  onUpiSpendLimitPeriodChange,
}: UpiSettingsCardProps) {
  const isNative = Capacitor.isNativePlatform();
  const [settings, setSettings] = useState<UpiSettings>(() => getUpiSettings());
  const [nativeStatus, setNativeStatus] = useState<NativeUpiStatus | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [showMoreApps, setShowMoreApps] = useState(false);
  const [showPasteTool, setShowPasteTool] = useState(false);
  const [pasteAppId, setPasteAppId] = useState<AlertSourceId>("google_pay");
  const [pasteText, setPasteText] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshStatus = async () => {
    setIsRefreshing(true);
    try {
      const status = await getNativeUpiStatus();
      setNativeStatus(status);
      if (isNative) {
        const drained = await drainNativeUpiQueue();
        if (drained > 0) {
          toast.success(`Imported ${drained} new payment${drained === 1 ? "" : "s"}`);
        }
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    refreshStatus();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshStatus();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const persistSettings = async (next: UpiSettings) => {
    setSettings(next);
    saveUpiSettings(next);
    const synced = await syncNativeUpiConfig(next);
    if (synced) setNativeStatus(synced);
  };

  const handleMasterToggle = async () => {
    if (!isNative) {
      toast.info(
        "Automatic real-time notification tracking works on the Android app. Use Quick Parse below to test or log UPI and bank email alerts on the web.",
      );
      return;
    }

    if (settings.enabled) {
      await persistSettings({ ...settings, enabled: false });
      toast.info("UPI auto-tracking turned off");
      return;
    }

    if (!nativeStatus?.permissionGranted || !settings.consentAcceptedAt) {
      setShowConsent(true);
      return;
    }

    await persistSettings({ ...settings, enabled: true });
    toast.success("UPI auto-tracking enabled");
  };

  const handleConsentAgree = async () => {
    setShowConsent(false);
    const next: UpiSettings = {
      ...settings,
      enabled: true,
      consentAcceptedAt: new Date().toISOString(),
    };
    await persistSettings(next);
    if (!nativeStatus?.permissionGranted) {
      const opened = await openAndroidNotificationSettings();
      if (opened) {
        toast.info("Toggle Expense Buddy ON under Notification Access, then return.");
      } else {
        toast.error("Please enable Notification Access in Android Settings → Apps → Expense Buddy.");
      }
    } else {
      toast.success("UPI auto-tracking is now active");
    }
  };

  const handleConsentDecline = () => {
    setShowConsent(false);
    toast.info("Skipped — you can enable UPI tracking anytime later.");
  };

  const handleToggleApp = async (appId: UpiAppId) => {
    const exists = settings.enabledAppIds.includes(appId);
    const nextIds = exists
      ? settings.enabledAppIds.filter((id) => id !== appId)
      : [...settings.enabledAppIds, appId];

    if (nextIds.length === 0) {
      toast.error("Keep at least one UPI app selected");
      return;
    }
    await persistSettings({ ...settings, enabledAppIds: nextIds });
  };

  const handleToggleFallback = async (field: "trackBankEmails" | "trackBankApps") => {
    const nextVal = !settings[field];
    await persistSettings({ ...settings, [field]: nextVal });
    const label = field === "trackBankEmails" ? "Bank Email Alerts" : "Bank App Alerts";
    toast.info(`${label} ${nextVal ? "enabled" : "turned off"}`);
  };

  const handleQuickParse = () => {
    const raw = pasteText.trim();
    if (!raw) return;

    const parsed = parseUpiNotificationText({
      appId: pasteAppId,
      text: raw,
    });

    if (!parsed) {
      toast.error(
        pasteAppId === "bank_email"
          ? "No verified Indian bank alert found (personal emails, statements, OTPs, offers & failed alerts are automatically blocked)."
          : "No valid completed payment found (OTPs, PINs, failed alerts, offers & collect requests are automatically blocked).",
      );
      return;
    }

    const outcome = processDetectedUpiEvent(parsed, { sourceMode: "paste" });
    if (outcome === "skipped") {
      toast.info(
        parsed.type === "income" && !settings.trackIncome
          ? "Skipped — Income tracking is turned off (Expenses Only mode)."
          : "Duplicate payment ignored.",
      );
      return;
    }

    setPasteText("");
    toast.success(
      outcome === "saved"
        ? `Auto-saved ${parsed.partyType === "merchant" ? "merchant" : "P2P"} ${parsed.type}: ${parsed.merchant} (${parsed.upiAppLabel})`
        : `Sent to Review Inbox on Home: ${parsed.merchant} (${parsed.upiAppLabel})`,
    );
  };

  const statusBadge = !isNative
    ? { label: "Android Only", className: "bg-secondary text-muted-foreground" }
    : settings.enabled && nativeStatus?.permissionGranted
      ? { label: "Active", className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" }
      : settings.enabled && !nativeStatus?.permissionGranted
        ? { label: "Needs Access", className: "bg-amber-500/15 text-amber-600 dark:text-amber-400" }
        : { label: "Off", className: "bg-secondary text-muted-foreground" };

  const primaryIdSet = new Set<UpiAppId>(DEFAULT_ENABLED_UPI_APP_IDS);
  const primaryApps = DEFAULT_ENABLED_UPI_APP_IDS.map((id) =>
    UPI_APPS.find((app) => app.id === id),
  ).filter((app): app is (typeof UPI_APPS)[number] => Boolean(app));
  const otherApps = UPI_APPS.filter((app) => !primaryIdSet.has(app.id));
  const activeOtherCount = otherApps.filter((app) =>
    settings.enabledAppIds.includes(app.id),
  ).length;

  return (
    <>
      <section className="bg-card rounded-[28px] p-6 shadow-sm border border-border/70 space-y-5">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold font-heading">UPI Auto-Tracking</h3>
                <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full", statusBadge.className)}>
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                Optional, 100% on-device tracking for merchant &amp; peer-to-peer UPI alerts.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isNative && settings.enabled}
            aria-label="Toggle optional UPI auto-tracking"
            onClick={handleMasterToggle}
            className={cn(
              "w-11 h-6 rounded-full relative transition-colors shrink-0 mt-1",
              isNative && settings.enabled ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
            )}
          >
            <span
              className={cn(
                "absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-sm",
                isNative && settings.enabled ? "right-1" : "left-1",
              )}
            />
          </button>
        </div>

        {/* Android Permission Banner when enabled but access missing */}
        {isNative && settings.enabled && !nativeStatus?.permissionGranted && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 flex items-center justify-between gap-3">
            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium leading-snug">
              Notification Access is required to detect payment alerts in real time.
            </p>
            <button
              type="button"
              onClick={() => setShowConsent(true)}
              className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-[11px] font-bold shrink-0"
            >
              Grant
            </button>
          </div>
        )}

        {/* Privacy Assurance Strip */}
        <div className="space-y-1.5">
          <div className="rounded-2xl bg-secondary/45 border border-border/60 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground min-w-0">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">No SMS · No OTPs · No Cloud Upload</span>
            </div>
            {isNative && (
              <button
                type="button"
                onClick={refreshStatus}
                disabled={isRefreshing}
                aria-label="Refresh UPI listener status"
                className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />
              </button>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed px-1">
            Reads UPI app alerts directly. Enable Bank Email Alerts below for guaranteed ≤ ₹500
            coverage under Jan 2027 RBI rules.
          </p>
        </div>

        {/* Capture Mode & Transaction Types */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5">
              When a payment is detected
            </label>
            <div className="grid grid-cols-2 gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border/50">
              <button
                type="button"
                onClick={() => persistSettings({ ...settings, autoSave: false })}
                className={cn(
                  "py-2 rounded-lg text-[11px] font-bold transition-all",
                  !settings.autoSave
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Review Inbox
              </button>
              <button
                type="button"
                onClick={() => persistSettings({ ...settings, autoSave: true })}
                className={cn(
                  "py-2 rounded-lg text-[11px] font-bold transition-all",
                  settings.autoSave
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Auto-Save
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5">
              Transaction Types
            </label>
            <div className="grid grid-cols-2 gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border/50">
              <button
                type="button"
                onClick={() => persistSettings({ ...settings, trackIncome: true })}
                className={cn(
                  "py-2 rounded-lg text-[11px] font-bold transition-all",
                  settings.trackIncome
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Expenses &amp; Income
              </button>
              <button
                type="button"
                onClick={() => persistSettings({ ...settings, trackIncome: false })}
                className={cn(
                  "py-2 rounded-lg text-[11px] font-bold transition-all",
                  !settings.trackIncome
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Expenses Only
              </button>
            </div>
          </div>

          {/* Weekly / Monthly UPI Spend Limit */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="upi-spend-limit"
                className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider ml-0.5"
              >
                UPI Spend Limit (Optional)
              </label>
              <div className="flex bg-secondary/60 p-0.5 rounded-lg border border-border/50">
                {(["weekly", "monthly"] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => onUpiSpendLimitPeriodChange(period)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[10px] font-bold capitalize transition-all",
                      upiSpendLimitPeriod === period
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {period}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <Wallet className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 pointer-events-none" />
              <input
                id="upi-spend-limit"
                type="number"
                min="1"
                step="any"
                inputMode="decimal"
                value={upiSpendLimit}
                onChange={(e) => onUpiSpendLimitChange(e.target.value)}
                placeholder={`e.g. ${upiSpendLimitPeriod === "weekly" ? "3000" : "15000"} (${currency})`}
                className="money w-full bg-secondary/35 border border-transparent focus:border-primary/30 rounded-xl p-3 pl-10 text-sm font-bold outline-none transition-all"
              />
            </div>
            <p className="text-[10px] text-muted-foreground ml-0.5">
              Tap <strong>Save Changes</strong> above to update your {upiSpendLimitPeriod} UPI limit.
            </p>
          </div>
        </div>

        {/* Default Top-3 UPI Apps + Collapsible Remaining 10 Apps */}
        <div className="border-t border-border/60 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground">
              Supported UPI Apps ({settings.enabledAppIds.length}/{UPI_APPS.length})
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {primaryApps.map((app) => {
              const enabled = settings.enabledAppIds.includes(app.id);
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => handleToggleApp(app.id)}
                  aria-pressed={enabled}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-center transition-all active:scale-[0.98]",
                    enabled
                      ? "bg-accent/60 border-primary/35 text-foreground"
                      : "bg-secondary/30 border-border/40 text-muted-foreground opacity-65",
                  )}
                >
                  <UpiLogo appId={app.id} size={28} />
                  <div className="min-w-0 w-full">
                    <p className="text-[11px] font-bold truncate leading-tight">{app.label}</p>
                    <p className="text-[9px] text-muted-foreground leading-tight mt-0.5">
                      {enabled ? "Tracked" : "Paused"}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowMoreApps((prev) => !prev)}
            aria-expanded={showMoreApps}
            className="w-full flex items-center justify-between rounded-xl bg-secondary/40 hover:bg-secondary/65 border border-border/50 px-3 py-2 text-[11px] font-bold text-foreground transition-colors"
          >
            <span className="flex items-center gap-2">
              <span>More UPI Apps</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-background/80 text-muted-foreground border border-border/40">
                {activeOtherCount > 0
                  ? `${activeOtherCount}/${otherApps.length} active`
                  : `${otherApps.length} more`}
              </span>
            </span>
            {showMoreApps ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showMoreApps && (
            <div className="grid grid-cols-2 gap-2">
              {otherApps.map((app) => {
                const enabled = settings.enabledAppIds.includes(app.id);
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleToggleApp(app.id)}
                    aria-pressed={enabled}
                    className={cn(
                      "flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all active:scale-[0.98]",
                      enabled
                        ? "bg-accent/60 border-primary/35 text-foreground"
                        : "bg-secondary/30 border-border/40 text-muted-foreground opacity-65",
                    )}
                  >
                    <UpiLogo appId={app.id} size={26} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold truncate leading-tight">{app.label}</p>
                      <p className="text-[9px] text-muted-foreground leading-tight mt-0.5">
                        {enabled ? "Tracked" : "Paused"}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Opt-In RBI ≤ ₹500 Fallback: Bank Email Alerts & Bank App Alerts */}
        <div className="border-t border-border/60 pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">
              All Payments Including ≤ ₹500 (RBI Fallback)
            </span>
            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
              Opt-in
            </span>
          </div>

          <div className="space-y-2">
            <div className="rounded-xl bg-secondary/35 border border-border/50 p-3 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-teal-500/12 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0 mt-0.5">
                  <MailCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-foreground leading-tight">
                    Bank Email Alerts
                  </p>
                  <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">
                    Gmail, Outlook, Samsung, Yahoo · Verified bank alerts only (personal emails
                    ignored)
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.trackBankEmails}
                aria-label="Toggle opt-in Bank Email Alerts for payments under ₹500"
                onClick={() => handleToggleFallback("trackBankEmails")}
                className={cn(
                  "w-10 h-5.5 rounded-full relative transition-colors shrink-0",
                  settings.trackBankEmails ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 w-4.5 h-4.5 bg-white rounded-full transition-all shadow-sm",
                    settings.trackBankEmails ? "right-0.5" : "left-0.5",
                  )}
                />
              </button>
            </div>

            <div className="rounded-xl bg-secondary/35 border border-border/50 p-3 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Landmark className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-foreground leading-tight">
                    Bank App Alerts
                  </p>
                  <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">
                    HDFC, ICICI, SBI, Axis, Kotak, IDFC, Canara, BOB &amp; 6 more banks
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.trackBankApps}
                aria-label="Toggle opt-in Indian Bank App Alerts"
                onClick={() => handleToggleFallback("trackBankApps")}
                className={cn(
                  "w-10 h-5.5 rounded-full relative transition-colors shrink-0",
                  settings.trackBankApps ? "bg-primary" : "bg-zinc-300 dark:bg-zinc-700",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 w-4.5 h-4.5 bg-white rounded-full transition-all shadow-sm",
                    settings.trackBankApps ? "right-0.5" : "left-0.5",
                  )}
                />
              </button>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed px-0.5">
            Auto-deduped across sources within 2 minutes so UPI app and bank email alerts never
            double-count.
          </p>
        </div>

        {/* Local Quick Parse Tool (works on Web & Android without Notification Access) */}
        <div className="border-t border-border/60 pt-4">
          <button
            type="button"
            onClick={() => setShowPasteTool((prev) => !prev)}
            className="w-full flex items-center justify-between text-xs font-bold text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <ClipboardPaste className="w-3.5 h-3.5 text-primary" />
              Quick Parse UPI Text (Local Test / Log)
            </span>
            {showPasteTool ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showPasteTool && (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <UpiLogo appId={pasteAppId} size={28} />
                <select
                  aria-label="Select alert source for pasted text"
                  value={pasteAppId}
                  onChange={(e) => setPasteAppId(e.target.value as AlertSourceId)}
                  className="flex-1 bg-secondary/45 border border-border/60 rounded-xl px-3 py-2 text-xs font-semibold outline-none"
                >
                  {UPI_APPS.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.label}
                    </option>
                  ))}
                  <option value="bank_email">Bank Email Alert (≤ ₹500 RBI)</option>
                  <option value="bank_app">Bank App Alert</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={
                  pasteAppId === "bank_email"
                    ? 'e.g. "HDFC Bank InstaAlerts: Rs.120.00 debited from account **1234 to VPA tea@okicici CHAI POINT"'
                    : 'e.g. "Paid ₹350 to Swiggy" or "Rahul Sharma paid you ₹500"'
                }
                className="w-full bg-secondary/35 border border-border/60 rounded-xl p-3 text-xs outline-none focus:border-primary/40 resize-none"
              />
              <button
                type="button"
                disabled={!pasteText.trim()}
                onClick={handleQuickParse}
                className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold active:scale-[0.98] transition-all disabled:opacity-45"
              >
                Detect &amp; Categorize Locally
              </button>
            </div>
          )}
        </div>
      </section>

      <UpiConsentDialog
        open={showConsent}
        onAgree={handleConsentAgree}
        onDecline={handleConsentDecline}
      />
    </>
  );
}
